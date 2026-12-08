import { getSupabase1 } from '../lib/env.mjs'

export async function run() {
  const supabase = getSupabase1()
  const now = new Date()
  const fromYear = now.getFullYear() - 1
  const toYear = now.getFullYear()

  const [{ data: balances, error: balErr }, { data: existingToYearRows }] = await Promise.all([
    supabase
      .from('leave_balances')
      .select('user_id, total, used')
      .eq('leave_type', 'annual')
      .eq('year', fromYear),
    supabase
      .from('leave_balances')
      .select('user_id, used')
      .eq('leave_type', 'annual')
      .eq('year', toYear),
  ])

  if (balErr || !balances || balances.length === 0) {
    return { count: 0, fromYear, toYear }
  }

  const existingUsedMap = new Map(
    (existingToYearRows ?? []).map((r) => [r.user_id, Number(r.used ?? 0)])
  )

  let count = 0
  for (const b of balances) {
    const { error } = await supabase.from('leave_balances').upsert(
      {
        user_id: b.user_id,
        leave_type: 'annual',
        year: toYear,
        total: Number(b.total ?? 0),
        used: existingUsedMap.get(b.user_id) ?? 0,
      },
      { onConflict: 'user_id,leave_type,year' }
    )
    if (!error) count++
  }

  return { count, fromYear, toYear }
}
