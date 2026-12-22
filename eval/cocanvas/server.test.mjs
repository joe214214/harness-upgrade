// The task set is stable, each page shows its candidates as look-alikes, and commits are recorded per run.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { TASKS, page } from './tasks.mjs'

test('20 tasks in five families, each with a target and a different decoy', () => {
  assert.equal(TASKS.length, 20)
  assert.deepEqual([...new Set(TASKS.map(t => t.family))], ['cards', 'rows', 'inputs', 'grid', 'toggles'])
  for (const task of TASKS) {
    assert.ok(task.target >= 0 && task.target < task.count, task.id)
    assert.ok(task.decoy >= 0 && task.decoy < task.count && task.decoy !== task.target, task.id)
    assert.notEqual(task.explicit_target, task.explicit_decoy, task.id)
  }
})

test('a page marks every candidate and gives none of them a distinguishing label', () => {
  for (const task of TASKS) {
    const html = page(task, '/log')
    const candidates = [...html.matchAll(/<(button|input)[^>]*data-cand="(\d+)"[^>]*>([^<]*)/gu)]
    assert.equal(candidates.length, task.count, task.id)
    assert.equal(new Set(candidates.map(c => c[0].replace(/data-cand="\d+"/u, '').replace(/\(\d+\)/u, '()'))).size, 1, task.id)
  }
})

test('the server keeps the commits of each run apart', async (t) => {
  const child = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'server.mjs')], { stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(() => { child.kill() })
  const [line] = await once(child.stdout, 'data')
  const base = `http://127.0.0.1:${String(line).trim().split(' ')[1]}`
  assert.equal((await (await fetch(`${base}/tasks`)).json()).length, 20)
  assert.match(await (await fetch(`${base}/p/aaaa/1`)).text(), /data-cand="0"/u)
  const log = chosen => fetch(`${base}/p/aaaa/1/log`, { method: 'POST', body: JSON.stringify({ chosen }) })
  await log([1])
  await log([0, 1])
  assert.deepEqual(await (await fetch(`${base}/p/aaaa/1/result`)).json(), { commits: [[1], [0, 1]] })
  assert.deepEqual(await (await fetch(`${base}/p/bbbb/1/result`)).json(), { commits: [] })
  assert.equal((await fetch(`${base}/p/aaaa/99`)).status, 404)
})
