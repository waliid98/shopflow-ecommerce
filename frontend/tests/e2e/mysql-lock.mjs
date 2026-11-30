import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'

export async function guardedRace(action, { fixture, tag, cwd, mode = 'lock' }) {
  const lock = spawn('php', [fixture, mode, tag], { cwd, stdio: ['pipe', 'pipe', 'inherit'] })
  const closed = once(lock, 'close')
  try {
    const lines = createInterface({ input: lock.stdout })
    try {
      let ready = false
      for await (const line of lines) {
        if (line === 'LOCKED') {
          ready = true
          break
        }
      }
      assert.ok(ready, 'Verrou de test indisponible')
    } finally {
      lines.close()
    }
    const pending = action().map((request) => {
      const state = { settled: false }
      state.promise = request.finally(() => { state.settled = true })
      state.promise.catch(() => {})
      return state
    })
    await delay(500)
    const completedWhileLocked = pending.some(({ settled }) => settled)
    lock.stdin.end()
    const responses = await Promise.all(pending.map(({ promise }) => promise))
    assert.equal(await closed.then(([code]) => code), 0)
    assert.equal(completedWhileLocked, false, 'Chaque requête doit attendre le verrou MySQL')
    return responses
  } finally {
    if (!lock.stdin.destroyed) lock.stdin.end()
    await closed
  }
}
