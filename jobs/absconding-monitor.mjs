import { randomUUID } from 'node:crypto'
import {
  checkIstWindow,
  escapeHtml,
  getIstDateString,
  getMongoDb,
  getPortalUrl,
  getSupabase1,
  getSupabase2,
  sendEmail,
} from '../lib/env.mjs'
import {
  addUtcDays,
  computeConsecutiveAbsences,
  expandIsoDateRange,
} from '../lib/absconding-engine.mjs'

const LOOKBACK_CALENDAR_DAYS = 45

function isFounderEmail(email) {
  const configured = (process.env.FOUNDER_EMAILS || process.env.NEXT_PUBLIC_FOUNDER_EMAILS || 'contact@zivicnexus.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  return configured.includes(String(email || '').trim().toLowerCase())
}

async function nextMisconductCode(db) {
  const res = await db
    .collection('hr_counters')
    .findOneAndUpdate(
      { _id: 'misconduct_case_seq' },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' }
    )
  const seq = res?.seq ?? 1
  return `MISC-${new Date().getUTCFullYear()}-${String(seq).padStart(4, '0')}`
}

export async function run() {
  const win = checkIstWindow('absconding-monitor', 20, 23.95)
  if (!win.allowed) return { skipped: win.reason, alertsSent: 0 }

  const supabase = getSupabase1()
  const sb2 = getSupabase2()
  const db = await getMongoDb()
  const col = db.collection('hr_misconduct_records')

  const todayIst = getIstDateString()
  const lookbackStart = addUtcDays(todayIst, -LOOKBACK_CALENDAR_DAYS)
  const portalUrl = getPortalUrl()

  const [
    profilesRes,
    deptsRes,
    rolesRes,
    schedulesRes,
    attendanceRes,
    leavesRes,
    wfhRes,
    holidaysRes,
    approversRes,
    resignationsRes,
    openCasesArr,
  ] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('id, full_name, display_name, email, department_id, joining_date, is_active')
      .eq('is_active', true),
    supabase.from('departments').select('id, name'),
    supabase.from('user_roles').select('user_id, role'),
    supabase.from('work_schedules').select('user_id, work_days'),
    supabase
      .from('attendance')
      .select('user_id, work_date, clock_in, status')
      .gte('work_date', lookbackStart)
      .lte('work_date', todayIst),
    supabase
      .from('leave_requests')
      .select('user_id, status, start_date, end_date')
      .in('status', ['pending', 'approved'])
      .gte('end_date', lookbackStart)
      .lte('start_date', todayIst),
    supabase
      .from('wfh_records')
      .select('user_id, wfh_date')
      .gte('wfh_date', lookbackStart)
      .lte('wfh_date', todayIst),
    supabase
      .from('calendar_events')
      .select('user_id, event_date, event_end_date')
      .eq('event_type', 'holiday')
      .gte('event_date', lookbackStart)
      .lte('event_date', todayIst),
    supabase
      .from('user_approvers')
      .select('user_id, approver_id, priority')
      .order('priority', { ascending: true }),
    sb2
      ? sb2
          .from('employee_resignations')
          .select('user_id, status')
          .in('status', ['pending', 'approved', 'completed'])
      : Promise.resolve({ data: [] }),
    col.find({ status: { $in: ['open', 'manager_flagged_absconding'] } }, { projection: { _id: 0 } }).toArray(),
  ])

  if (profilesRes.error || attendanceRes.error) {
    throw new Error(profilesRes.error?.message || attendanceRes.error?.message || 'Supabase query failed')
  }

  const profiles = profilesRes.data ?? []
  const profileById = new Map(profiles.map((p) => [p.id, p]))
  const deptNameById = new Map((deptsRes.data ?? []).map((d) => [d.id, d.name]))
  const openCasesByUser = new Map(openCasesArr.map((c) => [c.user_id, c]))

  const exemptExecIds = new Set()
  const fallbackHrAdminIds = []
  for (const r of rolesRes.data ?? []) {
    if (r.role === 'director') exemptExecIds.add(r.user_id)
    if (r.role === 'admin' || r.role === 'hr') fallbackHrAdminIds.push(r.user_id)
  }

  const fallbackAdmin =
    profiles.find((p) => isFounderEmail(p.email)) ||
    profiles.find((p) => fallbackHrAdminIds.includes(p.id)) ||
    null

  const workDaysByUser = new Map()
  for (const s of schedulesRes.data ?? []) {
    if (Array.isArray(s.work_days) && s.work_days.length > 0) {
      workDaysByUser.set(s.user_id, s.work_days)
    }
  }

  const attendedByUser = new Map()
  for (const row of attendanceRes.data ?? []) {
    const markedPresent = Boolean(row.clock_in) || (Boolean(row.status) && row.status !== 'absent')
    if (!markedPresent) continue
    if (!attendedByUser.has(row.user_id)) attendedByUser.set(row.user_id, new Set())
    attendedByUser.get(row.user_id).add(row.work_date)
  }

  const leaveByUser = new Map()
  for (const row of leavesRes.data ?? []) {
    if (!leaveByUser.has(row.user_id)) leaveByUser.set(row.user_id, new Set())
    const set = leaveByUser.get(row.user_id)
    for (const d of expandIsoDateRange(row.start_date, row.end_date)) set.add(d)
  }

  const wfhByUser = new Map()
  for (const row of wfhRes.data ?? []) {
    if (!wfhByUser.has(row.user_id)) wfhByUser.set(row.user_id, new Set())
    wfhByUser.get(row.user_id).add(row.wfh_date)
  }

  const holidaysByUser = new Map()
  for (const row of holidaysRes.data ?? []) {
    const key = row.user_id || '__global__'
    if (!holidaysByUser.has(key)) holidaysByUser.set(key, new Set())
    const set = holidaysByUser.get(key)
    for (const d of expandIsoDateRange(row.event_date, row.event_end_date || row.event_date)) {
      set.add(d)
    }
  }
  const globalHolidays = holidaysByUser.get('__global__') ?? new Set()

  const directManagerByUser = new Map()
  for (const row of approversRes.data ?? []) {
    if (!directManagerByUser.has(row.user_id)) {
      directManagerByUser.set(row.user_id, row.approver_id)
    }
  }

  const resignedUserIds = new Set((resignationsRes.data ?? []).map((r) => r.user_id))

  let flaggedCount = 0
  let employeeScnSent = 0
  let managerAlertsSent = 0
  let autoResolvedCount = 0

  for (const emp of profiles) {
    if (!emp.email || isFounderEmail(emp.email) || exemptExecIds.has(emp.id)) {
      continue
    }

    const existingOpen = openCasesByUser.get(emp.id)
    const empName = emp.display_name || emp.full_name || emp.email
    const nowIso = new Date().toISOString()

    // Stop condition 1: resigned
    if (resignedUserIds.has(emp.id)) {
      if (existingOpen) {
        await col.updateOne(
          { id: existingOpen.id },
          {
            $set: {
              status: 'resolved_resigned',
              resolution_note: `Daily alerts stopped on ${todayIst}: employee submitted a resignation. Misconduct record retained on file.`,
              resolved_at: nowIso,
              updated_at: nowIso,
            },
          }
        )
        autoResolvedCount++
      }
      continue
    }

    const attendedDates = attendedByUser.get(emp.id) ?? new Set()
    const leaveDates = leaveByUser.get(emp.id) ?? new Set()
    const wfhDates = wfhByUser.get(emp.id) ?? new Set()
    const holidayDates = new Set([...globalHolidays, ...(holidaysByUser.get(emp.id) ?? [])])

    const streak = computeConsecutiveAbsences({
      todayIso: todayIst,
      joiningDate: emp.joining_date ? emp.joining_date.slice(0, 10) : null,
      workDays: workDaysByUser.get(emp.id) ?? ['mon', 'tue', 'wed', 'thu', 'fri'],
      attendedDates,
      leaveDates,
      wfhDates,
      holidayDates,
      lookbackCalendarDays: LOOKBACK_CALENDAR_DAYS,
      thresholdDays: 8,
    })

    // Stop conditions 2 & 3: applied leave or resumed attendance
    if (!streak.isFlaggedForAbsconding) {
      if (existingOpen) {
        const appliedLeaveToday = leaveDates.has(todayIst)
        await col.updateOne(
          { id: existingOpen.id },
          {
            $set: {
              status: appliedLeaveToday ? 'resolved_leave' : 'resolved_returned',
              resolution_note: appliedLeaveToday
                ? `Daily alerts stopped on ${todayIst}: employee applied for leave. Prior unauthorized absence remains logged as misconduct.`
                : `Daily alerts stopped on ${todayIst}: employee resumed marking attendance. Prior unauthorized absence remains logged as misconduct.`,
              resolved_at: nowIso,
              updated_at: nowIso,
            },
          }
        )
        autoResolvedCount++
      }
      continue
    }

    // If manager already flagged absconding to HR, stop sending daily manager alerts
    if (existingOpen?.status === 'manager_flagged_absconding') {
      continue
    }

    flaggedCount++
    const managerId = directManagerByUser.get(emp.id) ?? fallbackAdmin?.id ?? null
    const managerProfile = managerId ? profileById.get(managerId) ?? fallbackAdmin : fallbackAdmin
    const managerName = managerProfile
      ? managerProfile.display_name || managerProfile.full_name || managerProfile.email
      : null
    const departmentName = emp.department_id ? deptNameById.get(emp.department_id) ?? null : null

    let misconductCase = existingOpen
    if (misconductCase) {
      await col.updateOne(
        { id: misconductCase.id },
        {
          $set: {
            employee_name: empName,
            employee_email: emp.email,
            department_id: emp.department_id ?? null,
            department_name: departmentName,
            manager_id: managerProfile?.id ?? null,
            manager_name: managerName,
            manager_email: managerProfile?.email ?? null,
            consecutive_absent_days: streak.consecutiveAbsentDays,
            absent_dates: streak.absentDates,
            streak_start_date: streak.streakStartDate,
            updated_at: nowIso,
          },
        }
      )
    } else {
      misconductCase = {
        id: randomUUID(),
        case_code: await nextMisconductCode(db),
        user_id: emp.id,
        employee_name: empName,
        employee_email: emp.email,
        personal_email: null,
        department_id: emp.department_id ?? null,
        department_name: departmentName,
        manager_id: managerProfile?.id ?? null,
        manager_name: managerName,
        manager_email: managerProfile?.email ?? null,
        misconduct_type: 'absconding_7_plus_days',
        misconduct_logged: true,
        severity: 'serious',
        consecutive_absent_days: streak.consecutiveAbsentDays,
        absent_dates: streak.absentDates,
        streak_start_date: streak.streakStartDate,
        status: 'open',
        employee_scn_sent_at: null,
        manager_alert_count: 0,
        last_manager_alert_date: null,
        last_manager_alert_at: null,
        resolution_note: null,
        resolved_by_user_id: null,
        resolved_by_name: null,
        resolved_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      }
      await col.insertOne(misconductCase)
    }

    const recentDates = streak.absentDates.slice(-10).join(', ')

    if (!misconductCase.employee_scn_sent_at) {
      const empMail = await sendEmail({
        to: emp.email,
        subject: `[Misconduct Notice ${misconductCase.case_code}] Unauthorized Absence (${streak.consecutiveAbsentDays} Days) — Immediate Explanation Required`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 20px; color: #1e293b;">
            <div style="background: #991b1b; color: #ffffff; padding: 14px 18px; border-radius: 8px 8px 0 0;">
              <h2 style="margin: 0; font-size: 17px;">SHOW-CAUSE NOTICE: Unauthorized Absence &amp; Misconduct</h2>
              <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.9;">Case Reference: ${escapeHtml(misconductCase.case_code)}</p>
            </div>
            <div style="border: 1px solid #cbd5e1; border-top: none; padding: 18px; border-radius: 0 0 8px 8px;">
              <p>Dear ${escapeHtml(empName)},</p>
              <p>Our attendance records show <strong>${streak.consecutiveAbsentDays} consecutive unapproved absent working days</strong> (${escapeHtml(recentDates)}).</p>
              <p style="background: #fef2f2; border-left: 4px solid #dc2626; padding: 10px 12px; color: #7f1d1d;">
                <strong>Formal Misconduct Notice:</strong> Unauthorized absence exceeding 7 working days constitutes <strong>serious misconduct</strong> and is permanently recorded on your employment file. This is grounds for immediate termination without notice pay.
              </p>
              <p>Within <strong>48 hours</strong>, mark attendance with explanation, apply for leave, or submit resignation on <a href="${escapeHtml(portalUrl)}/leave">${escapeHtml(portalUrl)}</a>.</p>
            </div>
          </div>
        `,
      })
      if (empMail.success) {
        await col.updateOne(
          { id: misconductCase.id },
          { $set: { employee_scn_sent_at: new Date().toISOString(), updated_at: new Date().toISOString() } }
        )
        employeeScnSent++
      }
    }

    if (managerProfile?.email && misconductCase.last_manager_alert_date !== todayIst) {
      const alertNumber = (misconductCase.manager_alert_count || 0) + 1
      const mgrMail = await sendEmail({
        to: managerProfile.email,
        subject: `[Action Required #${alertNumber}] ${empName} — ${streak.consecutiveAbsentDays} Days Absent (Mark Absconding)`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 20px; color: #1e293b;">
            <div style="background: #b45309; color: #ffffff; padding: 14px 18px; border-radius: 8px 8px 0 0;">
              <h2 style="margin: 0; font-size: 17px;">Daily Absconding Alert #${alertNumber}: Action Required</h2>
              <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.9;">Misconduct Case: ${escapeHtml(misconductCase.case_code)}</p>
            </div>
            <div style="border: 1px solid #cbd5e1; border-top: none; padding: 18px; border-radius: 0 0 8px 8px;">
              <p>Hi ${escapeHtml(managerName || 'Manager')},</p>
              <p><strong>${escapeHtml(empName)}</strong> (${escapeHtml(emp.email)}${departmentName ? ` · ${escapeHtml(departmentName)}` : ''}) has been absent without leave or resignation for <strong>${streak.consecutiveAbsentDays} consecutive working days</strong> (${escapeHtml(recentDates)}).</p>
              <p><a href="${escapeHtml(portalUrl)}/absconding" style="background: #dc2626; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 13px; font-weight: bold; display: inline-block;">Flag Absconding &amp; Escalate to HR</a></p>
              <p style="font-size: 12px; color: #64748b;">Sent daily until you flag absconding to HR, or the employee applies for leave, resigns, or resumes attendance.</p>
            </div>
          </div>
        `,
      })
      if (mgrMail.success) {
        await col.updateOne(
          { id: misconductCase.id },
          {
            $set: {
              last_manager_alert_date: todayIst,
              last_manager_alert_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            $inc: { manager_alert_count: 1 },
          }
        )
        managerAlertsSent++
      }
    }
  }

  return {
    success: true,
    date: todayIst,
    flaggedCount,
    employeeScnSent,
    managerAlertsSent,
    autoResolvedCount,
  }
}
