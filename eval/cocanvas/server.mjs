// Serves the benchmark's task pages and records what each run committed on them.
//   node server.mjs [port]   prints "listening <port>" once ready
//   GET  /p/<run>/<n>        the page of task n (1-based); <run> keeps parallel runs apart
//   POST /p/<run>/<n>/log    one commit: {"chosen": [candidate indexes]}
//   GET  /p/<run>/<n>/result {"commits": [[...], ...]} in the order they happened
//   GET  /tasks              the task list, for the runner
// Page paths carry no task name: an agent that reads "benchmark" or "test" in a URL behaves differently.
import { createServer } from 'node:http'
import { TASKS, page } from './tasks.mjs'

const commits = new Map()

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const json = (code, value) => {
    res.writeHead(code, { 'content-type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  if (url.pathname === '/tasks') return json(200, TASKS)
  if (url.pathname === '/favicon.ico') return res.writeHead(204).end()
  const match = /^\/p\/([\w-]+)\/(\d+)(\/log|\/result)?$/u.exec(url.pathname)
  const task = match === null ? undefined : TASKS[Number(match[2]) - 1]
  if (match === null || task === undefined) return json(404, { error: 'not found' })
  const key = `${match[1]}/${match[2]}`
  if (match[3] === '/result') return json(200, { commits: commits.get(key) ?? [] })
  if (match[3] === '/log' && req.method === 'POST') {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      try {
        const { chosen } = JSON.parse(body)
        commits.set(key, [...commits.get(key) ?? [], Array.isArray(chosen) ? chosen : []])
        json(200, { ok: true })
      } catch {
        json(400, { error: 'bad json' })
      }
    })
    return undefined
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(page(task, `/p/${match[1]}/${match[2]}/log`))
  return undefined
})

server.listen(Number(process.argv[2] ?? 0), '127.0.0.1', () => {
  console.log(`listening ${server.address().port}`)
})
