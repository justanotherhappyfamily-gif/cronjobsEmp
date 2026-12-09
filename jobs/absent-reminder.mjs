import { checkIstWindow, escapeHtml, getEmailFlags, getIstDateString, getPortalUrl, getSupabase1, sendEmail } from '../lib/env.mjs'
import { getWeekdayCode } from '../lib/absconding-engine.mjs'

export async function run() {
  const win = checkIstWindow('absent-reminder', 9.5, 13)
  if (!win.allowed) return { skipped: win.reason, sent: 0 }

  const flags = await getEmailFlags()
  if (!flags.email_absent_reminder) {
    return { skipped: 'email_absent_reminder flag is off' }
  }

  const supabase = getSupabase1()
  const today = getIstDateString()
  const todayCode = getWeekdayCode(today)
  const portalUrl = getPortalUrl()

  const [{ data: allStaffRaw }, { data: directorRolesRaw }] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('id, full_name, display_name, email')
      .eq('is_active', true),
    supabase.from('user_roles').select('user_id').eq('role', 'director'),
  ])

  const directorIds = new Set((directorRolesRaw ?? []).map((r) => r.user_id))
  const eligible = (allStaffRaw ?? []).filter((s) => !directorIds.has(s.id) && s.email)
  if (!eligible.length) return { sent: 0 }

  const staffIds = eligible.map((s) => s.id)
  const { data: schedulesRaw } = await supabase
    .from('work_schedules')
    .select('user_id, work_days')
    .in('user_id', staffIds)

  const scheduleMap = new Map()
  for (const s of schedulesRaw ?? []) {
    scheduleMap.set(s.user_id, s.work_days ?? ['mon', 'tue', 'wed', 'thu', 'fri'])
  }

  const workingToday = eligible.filter((s) =>
    (scheduleMap.get(s.id) ?? ['mon', 'tue', 'wed', 'thu', 'fri']).includes(todayCode)
  )
  if (!workingToday.length) return { sent: 0, date: today, skipped: 'no staff working today' }

  const workingIds = workingToday.map((s) => s.id)

  const [{ data: attendanceRaw }, { data: leaveRaw }, { data: wfhRaw }, { data: holidayRaw }] =
    await Promise.all([
      supabase
        .from('attendance')
        .select('user_id, clock_in, status')
        .eq('work_date', today)
        .in('user_id', workingIds),
      supabase
        .from('leave_requests')
        .select('user_id')
        .in('status', ['pending', 'approved'])
        .lte('start_date', today)
        .gte('end_date', today)
        .in('user_id', workingIds),
      supabase.from('wfh_records').select('user_id').eq('wfh_date', today).in('user_id', workingIds),
      supabase
        .from('calendar_events')
        .select('user_id')
        .in('event_type', ['leave', 'holiday'])
        .lte('event_date', today)
        .or(`event_end_date.gte.${today},and(event_end_date.is.null,event_date.eq.${today})`)
        .in('user_id', workingIds),
    ])

  const accounted = new Set([
    ...(attendanceRaw ?? [])
      .filter((r) => r.clock_in || (r.status && r.status !== 'absent'))
      .map((r) => r.user_id),
    ...(leaveRaw ?? []).map((r) => r.user_id),
    ...(wfhRaw ?? []).map((r) => r.user_id),
    ...(holidayRaw ?? []).map((r) => r.user_id),
  ])

  let sent = 0
  for (const staff of workingToday) {
    if (accounted.has(staff.id)) continue
    const name = staff.display_name || staff.full_name || staff.email
    const res = await sendEmail({
      to: staff.email,
      subject: `Attendance Reminder — ${today}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; color: #1e293b;">
          <h3 style="margin-top: 0;">Hi ${escapeHtml(name)},</h3>
          <p>You have not clocked in or logged leave/WFH for today (${escapeHtml(today)}).</p>
          <p><a href="${escapeHtml(portalUrl)}/attendance" style="background: #2563eb; color: #fff; padding: 10px 16px; border-radius: 6px; text-decoration: none; display: inline-block;">Clock In / Open Attendance</a></p>
        </div>
      `,
    })
    if (res.success) sent++
  }

  return { date: today, checked: workingToday.length, sent }
}
