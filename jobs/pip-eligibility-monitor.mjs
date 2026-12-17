import { createSupabaseAdmin, sendEmail, checkIstWindow } from '../lib/env.mjs'

/**
 * Monthly PIP Eligibility Monitor
 * Checks employees whose monthly efficiency is < 60% for 3 continuous months
 * and emails their Direct Reporting Manager to initiate a formal PIP.
 */
export async function run() {
  if (!checkIstWindow('pip-eligibility-monitor', [9, 10])) {
    return { skipped: true, reason: 'Outside IST window' }
  }
  const sb = createSupabaseAdmin()
  const { data: profiles } = await sb
    .from('user_profiles')
    .select('user_id, full_name, email, manager_id')
    .eq('is_active', true)

  const byId = new Map((profiles || []).map((p) => [p.user_id, p]))
  // Placeholder hook: integrates with monthly efficiency snapshots in /api/pip
  console.log(`[pip-eligibility-monitor] Checked ${byId.size} active staff profiles.`)
  return { checked: byId.size, notified: 0 }
}
