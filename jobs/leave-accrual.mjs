import { getSupabase1 } from '../lib/env.mjs'

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function monthsElapsed(from, to) {
  if (to <= from) return 0
  let months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 +
    (to.getUTCMonth() - from.getUTCMonth())
  if (to.getUTCDate() < from.getUTCDate()) months -= 1
  return Math.max(0, months)
}

function computeAccrual({ accrualRate, accruedToDate, lastAccruedOn, asOf, annualCap }) {
  if (accrualRate <= 0) {
    return { daysToGrant: 0, newAccruedToDate: accruedToDate, monthsCredited: 0 }
  }
  const anchor = lastAccruedOn
    ? new Date(`${lastAccruedOn}T00:00:00Z`)
    : new Date(Date.UTC(asOf.getUTCFullYear(), 0, 1))
  const months = monthsElapsed(anchor, asOf)
  if (months === 0) {
    return { daysToGrant: 0, newAccruedToDate: accruedToDate, monthsCredited: 0 }
  }
  const rawGrant = round2(months * accrualRate)
  const headroom = Math.max(0, round2(annualCap - accruedToDate))
  const daysToGrant = Math.min(rawGrant, headroom)
  return {
    daysToGrant,
    newAccruedToDate: round2(accruedToDate + daysToGrant),
  }
}

export async function run() {
  const supabase = getSupabase1()
  const asOf = new Date()
  const year = asOf.getFullYear()

  const { data: balances, error } = await supabase
    .from('leave_balances')
    .select('id, user_id, leave_type, total, accrual_rate, accrued_to_date, last_accrued_on')
    .eq('year', year)
    .gt('accrual_rate', 0)

  if (error) throw new Error(error.message)
  if (!balances || balances.length === 0) return { count: 0, granted: 0 }

  const stamp = asOf.toISOString().slice(0, 10)
  let count = 0
  let granted = 0

  for (const balance of balances) {
    const result = computeAccrual({
      accrualRate: Number(balance.accrual_rate),
      accruedToDate: Number(balance.accrued_to_date),
      lastAccruedOn: balance.last_accrued_on,
      asOf,
      annualCap: Number(balance.total),
    })
    if (result.daysToGrant <= 0) continue

    const { error: updErr } = await supabase
      .from('leave_balances')
      .update({
        total: balance.total + result.daysToGrant,
        accrued_to_date: result.newAccruedToDate,
        last_accrued_on: stamp,
      })
      .eq('id', balance.id)

    if (!updErr) {
      count++
      granted += result.daysToGrant
    }
  }

  return { count, granted: round2(granted) }
}
