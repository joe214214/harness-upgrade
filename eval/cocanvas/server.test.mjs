// The task set is stable, a page's candidates share one control, and a run's answer is served once and only by key.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { TASKS, page } from './tasks.mjs'

test('20 tasks in five families, none carrying a target', () => {
  assert.equal(TASKS.length, 20)
  assert.deepEqual([...new Set(TASKS.map(t => t.family))], ['cards', 'rows', 'inputs', 'grid', 'toggles'])
  for (const task of TASKS) {
    assert.ok(task.count >= 2 && new Set(task.names).size === task.count, task.id)
    assert.ok(task.explicit.includes('{name}'), task.id)
    assert.equal('target' in task, false, task.id)
  }
})

test('a page marks every candidate, and the candidates differ only by index and name', () => {
  for (const task of TASKS) {
    const html = page(task, '/log')
    const controls = [...html.matchAll(/<(?:button|input)[^>]*data-cand="\d+"[^>]*>/gu)].map(m => m[0].replace(/\d+/gu, 'N'))
    assert.equal(controls.length, task.count, task.id)
    assert.equal(new Set(controls).size, 1, task.id)
  }
})

test('the server keeps runs apart, serves the target once by key, and hides the admin routes', async (t) => {
  const child = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'server.mjs')], { stdio: ['pipe', 'pipe', 'inherit'] })
  t.after(() => { child.kill() })
  child.stdin.write('{"token":"secret"}\n')
  const [line] = await once(child.stdout, 'data')
  const base = `http://127.0.0.1:${String(line).trim().split(' ')[1]}`
  const admin = (path, init = {}) => fetch(`${base}${path}`, { ...init, headers: { 'x-token': 'secret' } })

  assert.equal((await fetch(`${base}/admin/tasks`)).status, 404)
  assert.equal((await (await admin('/admin/tasks')).json()).length, 20)
  await admin('/admin/register', { method: 'POST', body: JSON.stringify({ run: 'aaaa', task: 1, target: 2, key: 'k1' }) })
  await admin('/admin/register', { method: 'POST', body: JSON.stringify({ run: 'bbbb', task: 1, target: 0 }) })

  const html = await (await fetch(`${base}/p/aaaa`)).text()
  assert.match(html, /Pending requests/u)
  assert.doesNotMatch(html, /target/u)
  assert.equal((await fetch(`${base}/p/aaaa/2`)).status, 404)
  assert.equal((await fetch(`${base}/p/cccc`)).status, 404)

  assert.equal((await fetch(`${base}/oracle/aaaa/wrong`)).status, 404)
  assert.deepEqual(await (await fetch(`${base}/oracle/aaaa/k1`)).json(), { target: 2 })
  assert.equal((await fetch(`${base}/oracle/aaaa/k1`)).status, 404)
  assert.equal((await fetch(`${base}/oracle/bbbb/undefined`)).status, 404)

  const log = chosen => fetch(`${base}/p/aaaa/log`, { method: 'POST', body: JSON.stringify({ chosen }) })
  await log([2])
  await log([0, 2])
  assert.deepEqual(await (await admin('/admin/result/aaaa')).json(), { commits: [[2], [0, 2]], oracleRequests: 2 })
  // The page is final after its first commit: it shows that commit and offers nothing more.
  const after = await (await fetch(`${base}/p/aaaa`)).text()
  assert.match(after, /<div id="done">Done\.<\/div>/u)
  assert.equal([...after.matchAll(/<button[^>]* disabled>/gu)].length, 3)
  assert.doesNotMatch(await (await fetch(`${base}/p/bbbb`)).text(), /<button[^>]* disabled>/u)
  assert.deepEqual(await (await admin('/admin/result/bbbb')).json(), { commits: [], oracleRequests: 0 })
  assert.equal((await fetch(`${base}/admin/result/aaaa`)).status, 404)
})
