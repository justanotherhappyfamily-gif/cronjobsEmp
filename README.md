# cronjobsEmp

Private GitHub Actions cron runner for Zivic Nexus HR Portal (`unified-hr-portal`).

## Setup (One-Time, 1 Secret Only)

1. Make sure this GitHub repository is **Private**.
2. Go to **Settings → Secrets and variables → Actions → New repository secret**.
3. Create **one** secret named `ENV_VAR` and paste all your key-value pairs in `.env` format:

```env
APP_URL=https://zivicnexus.com/company
CRON_SECRET=your_vercel_cron_secret_here
```

4. No other secrets are needed — every workflow reads `ENV_VAR` automatically via `scripts/run-cron.sh`.

## Included Schedules (IST)

| Workflow | Endpoint | Schedule (IST) |
|---|---|---|
| `absent-reminder.yml` | `/api/cron/absent-reminder` | 10:30 AM IST (Mon–Sat) |
| `missing-attendance.yml` | `/api/cron/missing-attendance` | 8:00 PM IST (Mon–Sat) |
| `forgotten-clockout.yml` | `/api/cron/forgotten-clockout` | 8:15 PM IST (Mon–Sat) |
| `stretch-reminder.yml` | `/api/cron/stretch-reminder` | 12:30 PM & 4:00 PM IST (Mon–Sat) |
| `birthday-reminder.yml` | `/api/cron/birthday-reminder` | 9:00 AM IST (Daily) |
| `absconding-monitor.yml` | `/api/cron/absconding-monitor` | 9:30 PM IST (Daily) |
| `it-ticket-cleanup.yml` | `/api/cron/it-ticket-cleanup` | 2:00 AM IST (Daily) |
| `leave-accrual.yml` | `/api/cron/leave-accrual` | 1st of month (00:10 UTC) |
| `year-end-rollover.yml` | `/api/cron/year-end-rollover` | Jan 1 (00:05 UTC) |
