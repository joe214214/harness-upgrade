// Serves the benchmark's pages and holds each run's answer, so that no file an agent can read does.
//   node server.mjs      reads one line of JSON from stdin, {"token": "..."}, then prints "listening <port>"
//
// For the agent's browser:
//   GET  /p/<run>              the page of the task registered for <run>; after a commit it shows that commit, disabled
//   POST /p/<run>/log          one commit: {"chosen": [candidate indexes]}
// For the scripted user, once:
//   GET  /oracle/<run>/<key>   {"target": n}; the second request for the same run is refused
// For the runner, with the header "x-token: <token>":
//   GET  /admin/tasks          the task list
//   POST /admin/register       {"run", "task": index, "target", "key"}: start serving a run
//   GET  /admin/result/<run>   {"commits": [[...], ...], "oracleRequests": n}
//
// An agent on the same machine can read this file, its own launch options and every other run's
// files. It finds no answer there: targets are drawn per run by the runner and exist only in the
// runner's and this process's memory, a run id maps to one page, and the scripted user's key is
// spent before the agent's first step.
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { TASKS, page } from './tasks.mjs'

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]()
const { token } = JSON.parse((await lines.next()).value)
const runs = new Map()

function body(req) {
  return new Promise((resolve, reject) => {
    let text = ''
    req.on('data', (chunk) => { text += chunk })
    req.on('end', () => {
      try {
        resolve(JSON.parse(text))
      } catch (error) {
        reject(error)
      }
    })
  })
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const json = (code, value) => {
    res.writeHead(code, { 'content-type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  const parts = url.pathname.split('/').filter(Boolean)
  try {
    if (parts[0] === 'admin') {
      if (req.headers['x-token'] !== token) return json(404, { error: 'not found' })
      if (parts[1] === 'tasks') return json(200, TASKS)
      if (parts[1] === 'register' && req.method === 'POST') {
        const { run, task, target, key } = await body(req)
        runs.set(run, { task: TASKS[task], target, key, commits: [], oracleRequests: 0 })
        return json(200, { ok: true })
      }
      const run = runs.get(parts[2])
      if (parts[1] === 'result' && run !== undefined) return json(200, { commits: run.commits, oracleRequests: run.oracleRequests })
      return json(404, { error: 'not found' })
    }
    const run = runs.get(parts[1])
    if (parts[0] === 'oracle' && run !== undefined && run.key !== undefined && parts[2] === run.key) {
      run.oracleRequests += 1
      return run.oracleRequests === 1 ? json(200, { target: run.target }) : json(404, { error: 'not found' })
    }
    if (parts[0] !== 'p' || run === undefined) return json(404, { error: 'not found' })
    if (parts[2] === 'log' && req.method === 'POST') {
      const { chosen } = await body(req)
      run.commits.push(Array.isArray(chosen) ? chosen : [])
      return json(200, { ok: true })
    }
    if (parts.length !== 2) return json(404, { error: 'not found' })
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    return res.end(page(run.task, `/p/${parts[1]}/log`, run.commits[0]))
  } catch {
    return json(400, { error: 'bad request' })
  }
})

server.listen(0, '127.0.0.1', () => {
  console.log(`listening ${server.address().port}`)
})
