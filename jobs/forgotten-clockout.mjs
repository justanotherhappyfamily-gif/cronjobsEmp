import { checkIstWindow, escapeHtml, getEmailFlags, getIstDateString, getSupabase1, sendEmail } from '../lib/env.mjs'

export async function run() {
  const win = checkIstWindow('forgotten-clockout', 19.5, 23.5)
  if (!win.allowed) return { skipped: win.reason, sent: 0 }

  const flags = await getEmailFlags()
  if (!flags.email_forgotten_clockout) {
    return { skipped: 'email_forgotten_clockout flag is off' }
  }

  const supabase = getSupabase1()
  const today = getIstDateString()

  const { data: recordsRaw, error } = await supabase
    .from('attendance')
    .select('id, user_id, clock_in, user_profiles!attendance_user_id_fkey(full_name, email)')
    .eq('work_date', today)
    .not('clock_in', 'is', null)
    .is('clock_out', null)

  if (error) throw new Error(error.message)
  if (!recordsRaw || recordsRaw.length === 0) return { date: today, sent: 0 }

  const userIds = recordsRaw.map((r) => r.user_id)
  const { data: alreadyNotified } = await supabase
    .from('forgotten_clockout_alerts')
    .select('user_id')
    .eq('work_date', today)
    .in('user_id', userIds)

  const notifiedSet = new Set((alreadyNotified ?? []).map((r) => r.user_id))
  const receptionEmail = process.env.RECEPTION_NOTIFY_EMAIL?.trim()

  let sent = 0
  const newAlerts = []

  for (const rec of recordsRaw) {
    if (notifiedSet.has(rec.user_id)) continue
    const profile = rec.user_profiles
    if (!profile?.email) continue
    const name = profile.full_name || profile.email
    const clockInIst = new Date(rec.clock_in).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    })

    const res = await sendEmail({
      to: receptionEmail ? [profile.email, receptionEmail] : profile.email,
      subject: `Forgotten Clock-Out Reminder — ${today}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; color: #1e293b;">
          <h3 style="margin-top: 0;">Hi ${escapeHtml(name)},</h3>
          <p>You clocked in at <strong>${escapeHtml(clockInIst)} IST</strong> on ${escapeHtml(today)}, but haven't clocked out yet.</p>
          <p>Please clock out on the portal or submit an attendance correction.</p>
        </div>
      `,
    })
    if (res.success) {
      newAlerts.push({ user_id: rec.user_id, work_date: today })
      sent++
    }
  }

  if (newAlerts.length > 0) {
    await supabase.from('forgotten_clockout_alerts').insert(newAlerts)
  }

  return { date: today, sent }
}
