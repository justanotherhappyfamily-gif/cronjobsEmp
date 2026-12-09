import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { MongoClient } from 'mongodb'
import nodemailer from 'nodemailer'

/**
 * Loads all KEY=VALUE pairs from either:
 *   1. Single GitHub Secret `process.env.ENV_VAR`
 *   2. Local `.env` / `.env.local` file for local testing
 */
export function loadEnvBlock() {
  let raw = process.env.ENV_VAR || ''
  if (!raw) {
    for (const candidate of ['.env', '.env.local']) {
      const p = path.resolve(process.cwd(), candidate)
      if (fs.existsSync(p)) {
        raw = fs.readFileSync(p, 'utf8')
        break
      }
    }
  }
  if (!raw) return

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eqIdx = line.indexOf('=')
    if (eqIdx <= 0) continue
    const key = line.slice(0, eqIdx).trim()
    let val = line.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (!process.env[key]) {
      process.env[key] = val
    }
  }
}

loadEnvBlock()

export function getIstDateString(date = new Date()) {
  const istMs = date.getTime() + 5.5 * 60 * 60 * 1000
  return new Date(istMs).toISOString().slice(0, 10)
}

export function getIstTimeInfo(date = new Date()) {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000)
  const hours = ist.getUTCHours()
  const minutes = ist.getUTCMinutes()
  const decimalHour = hours + minutes / 60
  const formatted = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} IST`
  return {
    dateStr: ist.toISOString().slice(0, 10),
    hours,
    minutes,
    decimalHour,
    formatted,
  }
}

function fmtHour(h) {
  const hh = Math.floor(h)
  const mm = Math.round((h - hh) * 60)
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

/**
 * Prevents odd-hour emails (e.g., 3:30 AM stretch reminders or 6:24 AM false
 * "Missing Attendance" notices). Bypassed only when FORCE_RUN=true (manual test).
 */
export function checkIstWindow(jobName, startHourIst, endHourIst, date = new Date()) {
  const info = getIstTimeInfo(date)
  if (String(process.env.FORCE_RUN || '').toLowerCase() === 'true') {
    return { allowed: true, bypassed: true, istTime: info.formatted }
  }
  if (info.decimalHour >= startHourIst && info.decimalHour <= endHourIst) {
    return { allowed: true, bypassed: false, istTime: info.formatted }
  }
  return {
    allowed: false,
    bypassed: false,
    istTime: info.formatted,
    reason: `Skipped ${jobName}: current time (${info.formatted}) is outside allowed window ${fmtHour(startHourIst)}-${fmtHour(endHourIst)} IST`,
  }
}

export function getPortalUrl() {
  return (
    process.env.PORTAL_PUBLIC_URL?.trim() || 'https://zivicnexus.com/company'
  ).replace(/\/$/, '')
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

let sb1 = null
export function getSupabase1() {
  if (sb1) return sb1
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in ENV_VAR')
  }
  sb1 = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
  return sb1
}

let sb2 = null
export function getSupabase2() {
  if (sb2) return sb2
  const url =
    process.env.SUPABASE_2_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_2_URL?.trim()
  const key = process.env.SUPABASE_2_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) return null
  sb2 = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
  return sb2
}

let mongoClient = null
export async function getMongoDb() {
  const uri = process.env.MONGODB_URI?.trim() || process.env.MONGO_URI?.trim()
  if (!uri) {
    throw new Error('Missing MONGODB_URI in ENV_VAR')
  }
  if (!mongoClient) {
    mongoClient = new MongoClient(uri)
    await mongoClient.connect()
  }
  const dbName =
    process.env.MONGODB_DB_NAME?.trim() ||
    process.env.MONGODB_DB?.trim() ||
    'zivic_hr_portal'
  return mongoClient.db(dbName)
}

export async function closeConnections() {
  if (mongoClient) {
    await mongoClient.close().catch(() => {})
    mongoClient = null
  }
}

export async function getEmailFlags() {
  const supabase = getSupabase1()
  const { data } = await supabase.from('app_settings').select('key, value')
  const map = new Map((data ?? []).map((r) => [r.key, r.value]))
  const asBool = (k, def = true) => {
    const v = map.get(k)
    if (v === undefined || v === null) return def
    return v === true || v === 'true'
  }
  return {
    email_absent_reminder: asBool('email_absent_reminder', true),
    email_missing_attendance: asBool('email_missing_attendance', true),
    email_forgotten_clockout: asBool('email_forgotten_clockout', true),
    email_birthday: asBool('email_birthday', true),
    email_birthday_self: asBool('email_birthday_self', true),
  }
}

function getSmtpTransporter() {
  const user = process.env.SMTP_USER?.trim()
  const pass = process.env.SMTP_PASS?.trim()
  if (!user || !pass) return null
  const host = process.env.SMTP_HOST?.trim() || 'smtp.larksuite.com'
  const port = Number(process.env.SMTP_PORT || 465)
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  })
}

export async function sendEmail({ to, subject, html, text }) {
  const recipients = (Array.isArray(to) ? to : String(to).split(','))
    .map((e) => e.trim())
    .filter(Boolean)
  if (recipients.length === 0) return { success: false, error: 'No recipients' }

  const transporter = getSmtpTransporter()
  if (!transporter) {
    console.warn(`[email] SMTP_USER/SMTP_PASS not set — skipped "${subject}" to ${recipients.join(', ')}`)
    return { success: false, error: 'SMTP not configured' }
  }

  const from =
    process.env.SMTP_FROM?.trim() ||
    process.env.SMTP_USER?.trim() ||
    'hr@zivicnexus.com'

  try {
    await transporter.sendMail({
      from,
      to: recipients.join(', '),
      subject,
      html,
      text: text || undefined,
    })
    return { success: true }
  } catch (err) {
    console.error(`[email] Failed "${subject}":`, err?.message || err)
    return { success: false, error: err?.message || 'Send failed' }
  }
}
