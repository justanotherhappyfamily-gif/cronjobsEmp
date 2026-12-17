import { checkIstWindow } from '../lib/env.mjs'

/**
 * Monthly Attendance Bitmap Rollup & SB1 Pruner (runs on 2nd of every month)
 * Packs SB1 attendance rows older than 60 days into 31-byte monthly bitmaps
 * in MongoDB and prunes the archived daily rows from Supabase 1.
 */
export async function run() {
  if (!checkIstWindow('attendance-rollup', [2, 3, 4])) {
    return { skipped: true, reason: 'Outside IST window' }
  }
  const appUrl = (process.env.HR_PORTAL_URL || 'https://hroperation-cyan.vercel.app').replace(/\/+$/, '')
  const cronSecret = process.env.CRON_SECRET?.trim() || ''
  const res = await fetch(`${appUrl}/api/cron/attendance-rollup`, {
    headers: { Authorization: `Bearer ${cronSecret}` },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(`attendance-rollup failed (${res.status}): ${JSON.stringify(data)}`)
  }
  console.log('[attendance-rollup] Completed:', data)
  return data
}
