import {
  checkIstWindow,
  escapeHtml,
  getEmailFlags,
  getIstDateString,
  getSupabase1,
  getSupabase2,
  sendEmail,
} from '../lib/env.mjs'
import { addUtcDays } from '../lib/absconding-engine.mjs'

export async function run() {
  const win = checkIstWindow('birthday-reminder', 8, 12)
  if (!win.allowed) return { skipped: win.reason, sent: 0 }

  const flags = await getEmailFlags()
  if (!flags.email_birthday && !flags.email_birthday_self) {
    return { skipped: 'all birthday notifications disabled' }
  }

  const supabase = getSupabase1()
  const sb2 = getSupabase2()
  const todayIst = getIstDateString()
  const twoDaysAhead = addUtcDays(todayIst, 2)
  const [, todayM, todayD] = todayIst.split('-')
  const [, aheadM, aheadD] = twoDaysAhead.split('-')

  if (!sb2) {
    return { date: todayIst, sent: 0, skipped: 'SUPABASE_2_URL not configured' }
  }

  // Read birthdays from Supabase 2 (wspinrmafrhwpgaegqni -> employee_onboarding_profiles)
  const { data: bdayRows, error: bdayErr } = await sb2
    .from('employee_onboarding_profiles')
    .select('user_id, birthday')
    .not('birthday', 'is', null)

  if (bdayErr) {
    if (bdayErr.message?.includes('does not exist') || bdayErr.message?.includes('schema cache')) {
      return {
        date: todayIst,
        sent: 0,
        skipped: 'employee_onboarding_profiles.birthday column not configured yet in Supabase 2',
      }
    }
    throw new Error(bdayErr.message)
  }

  if (!bdayRows || bdayRows.length === 0) {
    return { date: todayIst, sent: 0 }
  }

  const { data: activeStaff, error: staffErr } = await supabase
    .from('user_profiles')
    .select('id, email, full_name, display_name')
    .eq('is_active', true)
    .not('email', 'is', null)

  if (staffErr) throw new Error(staffErr.message)

  const staffById = new Map((activeStaff ?? []).map((u) => [u.id, u]))
  const usersWithBirthdays = bdayRows
    .map((b) => {
      const profile = staffById.get(b.user_id)
      return profile ? { ...profile, birthday: b.birthday } : null
    })
    .filter(Boolean)

  const todayBirthdays = usersWithBirthdays.filter((u) => {
    const p = String(u.birthday || '').split('-')
    return p[1] === todayM && p[2] === todayD
  })
  const upcomingBirthdays = usersWithBirthdays.filter((u) => {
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
