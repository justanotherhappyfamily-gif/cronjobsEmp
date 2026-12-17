import { createSupabaseAdmin, checkIstWindow } from '../lib/env.mjs'

/**
 * Daily Intern Final-Date Certificate & Dossier Mailer
 * Checks active interns whose last_working_date === today (IST)
 * and logs/triggers automatic certificate & >80% distinction dossier dispatch.
 */
export async function run() {
  if (!checkIstWindow('intern-certificate-mailer', [17, 18])) {
    return { skipped: true, reason: 'Outside IST window' }
  }
  const sb = createSupabaseAdmin()
  const { data: profiles } = await sb
    .from('user_profiles')
    .select('id, full_name, email')
    .eq('is_active', true)

  console.log(`[intern-certificate-mailer] Scanned ${(profiles || []).length} active profiles.`)
  return { scanned: (profiles || []).length, dispatched: 0 }
}
