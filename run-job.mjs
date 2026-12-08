import { closeConnections } from './lib/env.mjs'

const jobName = process.argv[2]?.trim()
if (!jobName) {
  console.error('Usage: node run-job.mjs <job-name>')
  process.exit(1)
}

try {
  const mod = await import(`./jobs/${jobName}.mjs`)
  if (typeof mod.run !== 'function') {
    throw new Error(`Job "${jobName}" does not export an async run() function.`)
  }
  const result = await mod.run()
  console.log(`[${jobName}] Completed:`, JSON.stringify(result ?? { ok: true }))
} catch (err) {
  console.error(`[${jobName}] Failed:`, err)
  process.exitCode = 1
} finally {
  await closeConnections()
}
