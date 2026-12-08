import { escapeHtml, getEmailFlags, getIstDateString, getSupabase1, sendEmail } from '../lib/env.mjs'
import { addUtcDays } from '../lib/absconding-engine.mjs'

export async function run() {
  const flags = await getEmailFlags()
  if (!flags.email_birthday && !flags.email_birthday_self) {
    return { skipped: 'all birthday notifications disabled' }
  }

  const supabase = getSupabase1()
  const todayIst = getIstDateString()
  const twoDaysAhead = addUtcDays(todayIst, 2)
  const [, todayM, todayD] = todayIst.split('-')
  const [, aheadM, aheadD] = twoDaysAhead.split('-')

  const { data: users, error } = await supabase
    .from('user_profiles')
    .select('id, email, full_name, display_name, birthday')
    .eq('is_active', true)
    .not('birthday', 'is', null)

  if (error) {
    if (error.message?.includes('does not exist')) {
      return { date: todayIst, sent: 0, skipped: 'user_profiles.birthday column not configured yet' }
    }
    throw new Error(error.message)
  }

  const todayBirthdays = (users ?? []).filter((u) => {
    const p = String(u.birthday || '').split('-')
    return p[1] === todayM && p[2] === todayD
  })
  const upcomingBirthdays = (users ?? []).filter((u) => {
    const p = String(u.birthday || '').split('-')
    return p[1] === aheadM && p[2] === aheadD
  })

  if (todayBirthdays.length === 0 && upcomingBirthdays.length === 0) {
    return { date: todayIst, sent: 0 }
  }

  let sent = 0

  if (flags.email_birthday_self) {
    for (const u of todayBirthdays) {
      if (!u.email) continue
      const name = u.display_name || u.full_name || 'Colleague'
      const res = await sendEmail({
        to: u.email,
        subject: `Happy Birthday, ${name}!`,
        html: `<p>Wishing you a very Happy Birthday, <strong>${escapeHtml(name)}</strong>! From everyone at Zivic Nexus.</p>`,
      })
      if (res.success) sent++
    }
  }

  if (flags.email_birthday && upcomingBirthdays.length > 0) {
    const { data: activeStaff } = await supabase
      .from('user_profiles')
      .select('id, email')
      .eq('is_active', true)
      .not('email', 'is', null)

    for (const b of upcomingBirthdays) {
      const bName = b.display_name || b.full_name || 'A colleague'
      const others = (activeStaff ?? []).filter((s) => s.id !== b.id && s.email).map((s) => s.email)
      if (others.length === 0) continue
      const res = await sendEmail({
        to: others,
        subject: `Upcoming Birthday Reminder: ${bName} on ${aheadD}/${aheadM}`,
        html: `<p>Heads up! <strong>${escapeHtml(bName)}</strong>'s birthday is coming up in 2 days (${aheadD}/${aheadM}).</p>`,
      })
      if (res.success) sent++
    }
  }

  return { date: todayIst, sent }
}
