# cronjobsEmp

Standalone GitHub Actions cron jobs for Zivic Nexus HR Portal (`unified-hr-portal`).

**Connects directly to Supabase, MongoDB, and Lark Mail SMTP** — no Vercel/HTTP API calls, no 403/proxy issues, and no serverless timeouts.

## Setup (One-Time, 1 Secret Only)

1. Keep this GitHub repository **Private**.
2. Go to **Settings → Secrets and variables → Actions → New repository secret**.
3. Create **one** secret named `ENV_VAR` and paste your entire `.env` / `.env.local` contents into it (see [.env.example](.env.example)).

## Included Schedules (IST)

| Workflow | Script | Schedule (IST) |
|---|---|---|
| `absconding-monitor.yml` | `jobs/absconding-monitor.mjs` | 9:30 PM IST (Daily) |
| `absent-reminder.yml` | `jobs/absent-reminder.mjs` | 10:30 AM IST (Mon–Sat) |
| `missing-attendance.yml` | `jobs/missing-attendance.mjs` | 8:00 PM IST (Mon–Sat) |
| `forgotten-clockout.yml` | `jobs/forgotten-clockout.mjs` | 8:15 PM IST (Mon–Sat) |
| `stretch-reminder.yml` | `jobs/stretch-reminder.mjs` | 12:30 PM & 4:00 PM IST (Mon–Sat) |
| `birthday-reminder.yml` | `jobs/birthday-reminder.mjs` | 9:00 AM IST (Daily) |
| `it-ticket-cleanup.yml` | `jobs/it-ticket-cleanup.mjs` | 2:00 AM IST (Daily) |
| `leave-accrual.yml` | `jobs/leave-accrual.mjs` | 1st of month (`00:10 UTC`) |
| `year-end-rollover.yml` | `jobs/year-end-rollover.mjs` | Jan 1 (`00:05 UTC`) |
