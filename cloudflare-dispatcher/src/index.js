// ============================================================
// Zivic Nexus HR Cron Dispatcher (Cloudflare Worker)
// Exact-to-the-minute IST scheduler that triggers GitHub Actions
// `workflow_dispatch` on `justanotherhappyfamily-gif/cronjobsEmp`.
// Zero GitHub cron queue lag. Zero Vercel invocations.
// ============================================================

export const IST_SCHEDULES = [
  // Daily & Mon-Sat HR Jobs (all times in Asia/Kolkata IST)
  { workflow: 'it-ticket-cleanup.yml', hour: 2, minute: 0, daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
  { workflow: 'year-end-rollover.yml', hour: 5, minute: 35, month: 1, dayOfMonth: 1 },
  { workflow: 'annual-holiday-calendar.yml', hour: 9, minute: 0, month: 1, dayOfMonth: 1 },
  { workflow: 'leave-accrual.yml', hour: 5, minute: 40, dayOfMonth: 1 },
  { workflow: 'birthday-reminder.yml', hour: 9, minute: 0, daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
  { workflow: 'absent-reminder.yml', hour: 10, minute: 30, daysOfWeek: [1, 2, 3, 4, 5, 6] },
  { workflow: 'stretch-reminder.yml', hour: 12, minute: 30, daysOfWeek: [1, 2, 3, 4, 5, 6] },
  { workflow: 'stretch-reminder.yml', hour: 16, minute: 0, daysOfWeek: [1, 2, 3, 4, 5, 6] },
  { workflow: 'missing-attendance.yml', hour: 20, minute: 0, daysOfWeek: [1, 2, 3, 4, 5, 6] },
  { workflow: 'forgotten-clockout.yml', hour: 20, minute: 15, daysOfWeek: [1, 2, 3, 4, 5, 6] },
  { workflow: 'absconding-monitor.yml', hour: 21, minute: 30, daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
]

export function getIstParts(date = new Date()) {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000)
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1, // 1..12
    dayOfMonth: ist.getUTCDate(), // 1..31
    dayOfWeek: ist.getUTCDay(), // 0=Sun .. 6=Sat
    hour: ist.getUTCHours(), // 0..23
    minute: ist.getUTCMinutes(), // 0..59
    isoIst: `${ist.toISOString().slice(0, 16).replace('T', ' ')} IST`,
  }
}

export function getMatchingWorkflows(date = new Date()) {
  // Snap to nearest 5-minute tick (+2.5m before flooring handles :29:59 -> :30:00 cleanly)
  const snapped = new Date(date.getTime() + 150 * 1000)
  const now = getIstParts(snapped)
  const bucketMin = Math.floor(now.minute / 5) * 5

  return IST_SCHEDULES.filter((s) => {
    if (s.hour !== now.hour || s.minute !== bucketMin) return false
    if (s.month !== undefined && s.month !== now.month) return false
    if (s.dayOfMonth !== undefined && s.dayOfMonth !== now.dayOfMonth) return false
    if (s.daysOfWeek !== undefined && !s.daysOfWeek.includes(now.dayOfWeek)) return false
    return true
  }).map((s) => s.workflow)
}

async function dispatchWorkflow(env, workflowFile) {
  const owner = env.GITHUB_OWNER || 'justanotherhappyfamily-gif'
  const repo = env.GITHUB_REPO || 'cronjobsEmp'
  const ref = env.GITHUB_REF || 'main'
  const token = String(env.GH_DISPATCH_TOKEN || '').trim()

  if (!token) {
    throw new Error('Missing GH_DISPATCH_TOKEN secret in Cloudflare Worker')
  }

  const url = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflowFile}/dispatches`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'zivic-hr-cron-dispatcher',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ ref }),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`GitHub dispatch ${workflowFile} failed (${res.status}): ${errText}`)
  }

  return { workflow: workflowFile, status: res.status }
}

let lastCronTelemetry = {
  lastTickIst: null,
  matchedWorkflows: [],
  results: [],
}

export default {
  async scheduled(controller, env, ctx) {
    const tickDate = new Date(controller.scheduledTime || Date.now())
    const ist = getIstParts(tickDate)
    const workflows = getMatchingWorkflows(tickDate)

    lastCronTelemetry = {
      lastTickIst: ist.isoIst,
      matchedWorkflows: workflows,
      results: [],
    }

    if (workflows.length === 0) {
      return
    }

    ctx.waitUntil(
      Promise.all(
        workflows.map(async (wf) => {
          try {
            const res = await dispatchWorkflow(env, wf)
            lastCronTelemetry.results.push({ workflow: wf, ok: true, status: res.status })
            console.log(`[dispatcher] ${ist.isoIst} -> triggered ${wf} (HTTP ${res.status})`)
          } catch (err) {
            const msg = err?.message || String(err)
            lastCronTelemetry.results.push({ workflow: wf, ok: false, error: msg })
            console.error(`[dispatcher] ${ist.isoIst} -> FAILED ${wf}:`, msg)
          }
        })
      )
    )
  },

  async fetch(request, env) {
    const ist = getIstParts(new Date())
    const url = new URL(request.url)

    let githubAuthCheck = undefined
    if (url.searchParams.get('checkAuth') === '1') {
      const owner = env.GITHUB_OWNER || 'justanotherhappyfamily-gif'
      const repo = env.GITHUB_REPO || 'cronjobsEmp'
      const token = String(env.GH_DISPATCH_TOKEN || '').trim()
      if (!token) {
        githubAuthCheck = { ok: false, error: 'Missing GH_DISPATCH_TOKEN' }
      } else {
        const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/workflows`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'zivic-hr-cron-dispatcher',
            'X-GitHub-Api-Version': '2022-11-28',
          },
        })
        const scopes = res.headers.get('x-oauth-scopes')
        const bodyText = res.ok ? 'ok' : (await res.text().catch(() => '')).slice(0, 300)
        githubAuthCheck = { ok: res.ok, status: res.status, scopes, detail: bodyText }
      }
    }

    return new Response(
      JSON.stringify(
        {
          service: 'zivic-hr-cron-dispatcher',
          status: 'ok',
          currentIst: ist.isoIst,
          schedulesCount: IST_SCHEDULES.length,
          lastCronTelemetry,
          githubAuthCheck,
        },
        null,
        2
      ),
      { headers: { 'Content-Type': 'application/json' } }
    )
  },
}
