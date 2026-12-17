import { checkIstWindow, escapeHtml, getPortalUrl, getSupabase1, sendEmail } from '../lib/env.mjs'

const DEFAULT_INDIAN_HOLIDAYS = {
  2026: [
    { event_date: '2026-01-26', title: 'Republic Day' },
    { event_date: '2026-03-04', title: 'Holi' },
    { event_date: '2026-03-21', title: 'Eid-ul-Fitr' },
    { event_date: '2026-08-15', title: 'Independence Day' },
    { event_date: '2026-08-28', title: 'Raksha Bandhan' },
    { event_date: '2026-10-02', title: 'Gandhi Jayanti' },
    { event_date: '2026-10-20', title: 'Dussehra (Vijayadashami)' },
    { event_date: '2026-11-08', title: 'Diwali (Deepavali)' },
    { event_date: '2026-11-09', title: 'Govardhan Puja / Diwali Holiday' },
    { event_date: '2026-12-25', title: 'Christmas Day' },
  ],
  2027: [
    { event_date: '2027-01-26', title: 'Republic Day' },
    { event_date: '2027-03-10', title: 'Eid-ul-Fitr' },
    { event_date: '2027-03-22', title: 'Holi' },
    { event_date: '2027-08-15', title: 'Independence Day' },
    { event_date: '2027-08-17', title: 'Raksha Bandhan' },
    { event_date: '2027-10-02', title: 'Gandhi Jayanti' },
    { event_date: '2027-10-09', title: 'Dussehra (Vijayadashami)' },
    { event_date: '2027-10-29', title: 'Diwali (Deepavali)' },
    { event_date: '2027-12-25', title: 'Christmas Day' },
  ],
  2028: [
    { event_date: '2028-01-26', title: 'Republic Day' },
    { event_date: '2028-02-27', title: 'Eid-ul-Fitr' },
    { event_date: '2028-03-11', title: 'Holi' },
    { event_date: '2028-08-05', title: 'Raksha Bandhan' },
    { event_date: '2028-08-15', title: 'Independence Day' },
    { event_date: '2028-09-27', title: 'Dussehra (Vijayadashami)' },
    { event_date: '2028-10-02', title: 'Gandhi Jayanti' },
    { event_date: '2028-10-17', title: 'Diwali (Deepavali)' },
    { event_date: '2028-12-25', title: 'Christmas Day' },
  ],
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function fmtDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1))
  const day = dt.toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' })
  return {
    label: `${String(d || 1).padStart(2, '0')} ${MONTHS[(m || 1) - 1] || ''} ${y}`,
    day,
  }
}

export async function run() {
  const win = checkIstWindow('annual-holiday-calendar', 7.5, 13.5)
  if (!win.allowed) return { skipped: win.reason, sent: 0 }

  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000)
  const targetYear = Number(process.env.TARGET_YEAR) || istNow.getUTCFullYear()
  const supabase = getSupabase1()
  const portalUrl = getPortalUrl()

  // 1. Fetch Admin/Founder-configured company holidays for targetYear
  const { data: dbHolidays } = await supabase
    .from('calendar_events')
    .select('title, description, event_date, event_end_date')
    .eq('event_type', 'holiday')
    .eq('is_company_wide', true)
    .gte('event_date', `${targetYear}-01-01`)
    .lte('event_date', `${targetYear}-12-31`)
    .order('event_date', { ascending: true })

  const holidays =
    Array.isArray(dbHolidays) && dbHolidays.length > 0
      ? dbHolidays
      : DEFAULT_INDIAN_HOLIDAYS[targetYear] || [
          { event_date: `${targetYear}-01-26`, title: 'Republic Day' },
          { event_date: `${targetYear}-08-15`, title: 'Independence Day' },
          { event_date: `${targetYear}-10-02`, title: 'Gandhi Jayanti' },
          { event_date: `${targetYear}-12-25`, title: 'Christmas Day' },
        ]

  // 2. Fetch all active employees
  const { data: staff, error: staffErr } = await supabase
    .from('user_profiles')
    .select('id, email, full_name, display_name')
    .eq('is_active', true)

  if (staffErr) throw new Error(staffErr.message)
  if (!staff || staff.length === 0) return { year: targetYear, sent: 0 }

  const rowsHtml = holidays
    .map((h, idx) => {
      const start = fmtDate(h.event_date)
      const end = h.event_end_date && h.event_end_date > h.event_date ? fmtDate(h.event_end_date) : null
      const dateRange = end ? `${start.label} – ${end.label}` : start.label
      const dayLabel = end ? `${start.day.slice(0, 3)} – ${end.day.slice(0, 3)}` : start.day
      const bg = idx % 2 === 1 ? '#f8fafc' : '#ffffff'
      return `
        <tr style="background:${bg};border-bottom:1px solid #e2e8f0;">
          <td style="padding:10px 12px;font-size:13px;font-weight:700;color:#0f172a;white-space:nowrap;">${escapeHtml(dateRange)}</td>
          <td style="padding:10px 12px;font-size:12.5px;color:#475569;white-space:nowrap;">${escapeHtml(dayLabel)}</td>
          <td style="padding:10px 12px;font-size:13px;font-weight:600;color:#c2410c;">
            ${escapeHtml(h.title)}
            ${h.description ? `<div style="font-size:11.5px;font-weight:400;color:#64748b;margin-top:2px;">${escapeHtml(h.description)}</div>` : ''}
          </td>
        </tr>
      `
    })
    .join('')

  let sent = 0
  for (const emp of staff) {
    if (!emp.email) continue
    const firstName = (emp.display_name || emp.full_name || 'Team Member').trim().split(' ')[0]
    const subject = `Zivic Nexus Official Holiday Calendar ${targetYear} (${holidays.length} Paid Festive & National Holidays)`
    const html = `
      <div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;background:#ffffff;color:#0f172a;">
        <div style="background:#0f172a;padding:24px 28px;border-bottom:4px solid #ea580c;">
          <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;color:#fb923c;text-transform:uppercase;">ZIVIC NEXUS · HR OPERATIONS</div>
          <h1 style="margin:6px 0 4px;font-size:22px;color:#ffffff;">Official Holiday Calendar ${targetYear}</h1>
          <p style="margin:0;font-size:13px;color:#cbd5e1;">Dedicated Annual Festive &amp; National Holiday Schedule</p>
        </div>
        <div style="padding:24px 28px;">
          <p style="margin:0 0 12px;font-size:14.5px;">Dear <strong>${escapeHtml(firstName)}</strong>,</p>
          <p style="margin:0 0 16px;font-size:13.5px;line-height:1.65;color:#334155;">
            Happy New Year ${targetYear}! Here is your official <strong>Zivic Nexus Holiday Calendar for ${targetYear}</strong> (${holidays.length} paid festive &amp; national holidays).
          </p>
          <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-left:4px solid #10b981;border-radius:8px;padding:12px 14px;margin:0 0 20px;font-size:12.5px;line-height:1.6;color:#065f46;">
            <strong>Separate From Your Leave Balance:</strong> All festive &amp; national holidays below are 100% paid company holidays and are <strong>NOT counted or deducted</strong> from your personal leave allowance.
          </div>
          <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #e2e8f0;">
            <thead>
              <tr style="background:#0f172a;color:#ffffff;text-align:left;">
                <th style="padding:10px 12px;font-size:11.5px;text-transform:uppercase;">Date</th>
                <th style="padding:10px 12px;font-size:11.5px;text-transform:uppercase;">Day</th>
                <th style="padding:10px 12px;font-size:11.5px;text-transform:uppercase;">Holiday / Occasion</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <p style="margin:20px 0 0;font-size:12.5px;color:#475569;">
            View live holidays and download the printable PDF anytime on the portal:
            <a href="${escapeHtml(portalUrl)}/calendar" style="color:#ea580c;font-weight:700;">Open Company Calendar →</a>
          </p>
        </div>
      </div>
    `
    const res = await sendEmail({ to: emp.email, subject, html })
    if (res.success) sent++
  }

  return { year: targetYear, holidaysCount: holidays.length, sent }
}
