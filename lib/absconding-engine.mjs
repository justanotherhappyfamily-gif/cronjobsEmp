const DAY_CODES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

export function addUtcDays(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return dt.toISOString().slice(0, 10)
}

export function getWeekdayCode(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return DAY_CODES[dt.getUTCDay()]
}

export function expandIsoDateRange(startIso, endIso) {
  if (!startIso || !endIso || endIso < startIso) return []
  const out = []
  let cursor = startIso
  let guard = 0
  while (cursor <= endIso && guard < 366) {
    out.push(cursor)
    cursor = addUtcDays(cursor, 1)
    guard++
  }
  return out
}

export function computeConsecutiveAbsences({
  todayIso,
  joiningDate = null,
  workDays,
  attendedDates,
  leaveDates,
  wfhDates,
  holidayDates,
  lookbackCalendarDays = 45,
  thresholdDays = 8,
}) {
  const activeWorkDays = new Set(
    (workDays && workDays.length > 0 ? workDays : ['mon', 'tue', 'wed', 'thu', 'fri']).map((d) =>
      d.toLowerCase()
    )
  )

  const minDate = addUtcDays(todayIso, -Math.max(1, lookbackCalendarDays))
  const lowerBound = joiningDate && joiningDate > minDate ? joiningDate : minDate

  const absentDatesDesc = []
  let cursor = todayIso
  let guard = 0

  while (cursor >= lowerBound && guard <= lookbackCalendarDays + 1) {
    guard++
    const dayCode = getWeekdayCode(cursor)
    if (!activeWorkDays.has(dayCode) || holidayDates.has(cursor)) {
      cursor = addUtcDays(cursor, -1)
      continue
    }
    if (attendedDates.has(cursor) || leaveDates.has(cursor) || wfhDates.has(cursor)) {
      break
    }
    absentDatesDesc.push(cursor)
    cursor = addUtcDays(cursor, -1)
  }

  const absentDates = absentDatesDesc.reverse()
  return {
    consecutiveAbsentDays: absentDates.length,
    absentDates,
    streakStartDate: absentDates[0] ?? null,
    isFlaggedForAbsconding: absentDates.length >= thresholdDays,
  }
}
