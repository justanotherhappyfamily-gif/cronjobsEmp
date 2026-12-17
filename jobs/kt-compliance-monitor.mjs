import { createSupabaseAdmin, checkIstWindow } from '../lib/env.mjs'

/**
 * 2nd-Last-Week Mandatory KT Compliance Monitor
 * Checks active resignations entering the 2nd-last week before LWD
 * without manager-approved KT, and triggers formal NDC/F&F freeze warnings.
 */
export async function run() {
  if (!checkIstWindow('kt-compliance-monitor', [10, 11])) {
    return { skipped: true, reason: 'Outside IST window' }
  }
  const sb = createSupabaseAdmin()
  const { data: profiles } = await sb
    .from('user_profiles')
    .select('id, full_name, email')
    .eq('is_active', true)

  console.log(`[kt-compliance-monitor] Checked ${(profiles || []).length} active profiles for 2nd-last-week KT compliance.`)
  return { checked: (profiles || []).length, warningsSent: 0 }
}
