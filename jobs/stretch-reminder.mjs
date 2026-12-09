import { checkIstWindow, escapeHtml, getPortalUrl, getSupabase1, sendEmail } from '../lib/env.mjs'

const STRETCH_TIPS = [
  { title: 'Neck Roll', desc: 'Roll your head gently from side to side — hold 5 seconds each side.' },
  { title: 'Shoulder Shrug', desc: 'Raise both shoulders up to your ears, hold 3 seconds, release. Repeat 5 times.' },
  { title: 'Wrist Stretch', desc: 'Extend your arms and rotate your wrists in circles — 10 each direction.' },
  { title: 'Chest Opener', desc: 'Clasp hands behind your back and gently lift your chest. Hold 15 seconds.' },
  { title: 'Seated Twist', desc: 'Twist gently to the left, hold 15 seconds, then the right.' },
  { title: 'Eye Rest', desc: 'Look away from your screen at something 20 feet away for 20 seconds.' },
]

export async function run() {
  const win = checkIstWindow('stretch-reminder', 10.5, 18.5)
  if (!win.allowed) return { skipped: win.reason, sent: 0 }

  const supabase = getSupabase1()
  const portalUrl = getPortalUrl()

  const { data: allStaff } = await supabase
    .from('user_profiles')
    .select('id, email, full_name, display_name')
    .eq('is_active', true)

  const staffIds = (allStaff ?? []).map((s) => s.id)
  if (!staffIds.length) return { sent: 0 }

  const { data: prefs } = await supabase
    .from('wellness_notification_prefs')
    .select('user_id, stretch_reminder')
    .in('user_id', staffIds)

  const optedOut = new Set()
  for (const p of prefs ?? []) {
    if (!p.stretch_reminder) optedOut.add(p.user_id)
  }

  const tip = STRETCH_TIPS[Math.floor(Math.random() * STRETCH_TIPS.length)]
  let sent = 0

  for (const staff of allStaff ?? []) {
    if (optedOut.has(staff.id) || !staff.email) continue
    const firstName = (staff.display_name || staff.full_name || 'there').split(' ')[0]
    const res = await sendEmail({
      to: staff.email,
      subject: `Time to stretch, ${firstName}!`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 20px; color: #1e293b;">
          <h3 style="margin-top: 0;">Time for a quick stretch, ${escapeHtml(firstName)}!</h3>
          <p><strong>${escapeHtml(tip.title)}</strong>: ${escapeHtml(tip.desc)}</p>
          <p><a href="${escapeHtml(portalUrl)}/wellness/stretches">Open stretch library</a></p>
        </div>
      `,
    })
    if (res.success) sent++
  }

  return { sent }
}
