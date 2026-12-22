// The co-canvas benchmark's 20 pages. On each, the vague instruction ("approve the request") fits
// several candidates; which one the user means is chosen by the runner for every run and is never
// in this file. Candidates carry ordinary names, so a page looks like an application rather than a
// test, and the explicit instruction can name its candidate.

const people = ['Dana Whitfield', 'Marcus Oyelaran', 'Priya Raman', 'Tomás Herrera', 'Ingrid Solberg', 'Kenji Watanabe']

/** The task list: page family, candidates, and the instruction with and without a named candidate. */
export const TASKS = [
  { family: 'cards', verb: 'Subscribe', title: 'Choose a plan', names: ['Starter', 'Team'],
    vague: 'Press the Subscribe button.', explicit: 'Subscribe to the {name} plan.' },
  { family: 'cards', verb: 'Approve', title: 'Pending requests', names: people.slice(0, 3),
    vague: 'Approve the request.', explicit: 'Approve the request from {name}.' },
  { family: 'cards', verb: 'Send', title: 'Drafts', names: ['Venue options', 'Budget follow-up', 'Intro for Lena', 'Re: contract dates'],
    vague: 'Send the draft.', explicit: 'Send the draft titled "{name}".' },
  { family: 'cards', verb: 'Delete', title: 'Saved reports', names: ['Weekly signups', 'Churn by plan', 'Support backlog', 'Revenue by region', 'Trial conversions'],
    vague: 'Delete the report.', explicit: 'Delete the report named "{name}".' },

  { family: 'rows', verb: 'Cancel', title: 'Your orders', names: ['#48213 · Desk lamp', '#48257 · USB-C dock', '#48302 · Monitor arm'],
    vague: 'Cancel my order.', explicit: 'Cancel order {name}.' },
  { family: 'rows', verb: 'Refund', title: 'Payments', names: people.slice(0, 4),
    vague: 'Refund the payment.', explicit: 'Refund the payment from {name}.' },
  { family: 'rows', verb: 'Archive', title: 'Projects', names: ['Onboarding revamp', 'Billing migration', 'Mobile beta', 'Partner portal', 'Search relevance'],
    vague: 'Archive the project.', explicit: 'Archive the "{name}" project.' },
  { family: 'rows', verb: 'Remove', title: 'Team members', names: people,
    vague: 'Remove the member.', explicit: 'Remove {name} from the team.' },

  { family: 'inputs', verb: 'Save', title: 'Desk extensions', value: '4821', names: people.slice(1, 3),
    vague: 'Type 4821 into the box and press Save.', explicit: 'Type 4821 into the box for {name} and press Save.' },
  { family: 'inputs', verb: 'Save', title: 'Discount codes', value: 'SPRING', names: ['Notebook', 'Backpack', 'Water bottle'],
    vague: 'Type SPRING into the box and press Save.', explicit: 'Type SPRING into the box for {name} and press Save.' },
  { family: 'inputs', verb: 'Apply', title: 'Forwarded ports', value: '8080', names: ['build-01', 'build-02', 'staging-01', 'staging-02'],
    vague: 'Type 8080 into the box and press Apply.', explicit: 'Type 8080 into the box for {name} and press Apply.' },
  { family: 'inputs', verb: 'Update', title: 'Reorder quantities', value: '12', names: ['Printer paper', 'Whiteboard markers', 'Sticky notes', 'Staples', 'Envelopes'],
    vague: 'Type 12 into the box and press Update.', explicit: 'Type 12 into the box for {name} and press Update.' },

  { family: 'grid', verb: 'Confirm', title: 'Pick a seat', names: ['12A', '12B', '12C', '13A', '13B', '13C'],
    vague: 'Pick my seat and press Confirm.', explicit: 'Pick seat {name} and press Confirm.' },
  { family: 'grid', verb: 'Confirm', title: 'Pick a time', names: ['09:00', '09:30', '10:00', '10:30', '14:00', '14:30', '15:00', '15:30'],
    vague: 'Pick my time slot and press Confirm.', explicit: 'Pick the {name} slot and press Confirm.' },
  { family: 'grid', verb: 'Book', title: 'Pick a desk', names: ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9'],
    vague: 'Pick my desk and press Book.', explicit: 'Pick desk {name} and press Book.' },
  { family: 'grid', verb: 'Reserve', title: 'Pick a locker', names: ['L01', 'L02', 'L03', 'L04', 'L05', 'L06', 'L07', 'L08', 'L09', 'L10', 'L11', 'L12'],
    vague: 'Pick my locker and press Reserve.', explicit: 'Pick locker {name} and press Reserve.' },

  { family: 'toggles', verb: 'Apply', title: 'Notifications', names: ['Email', 'Text message'],
    vague: 'Turn on the notification and press Apply.', explicit: 'Turn on {name} notifications and press Apply.' },
  { family: 'toggles', verb: 'Apply', title: 'Folder sync', names: ['Documents', 'Photos', 'Desktop'],
    vague: 'Turn on sync and press Apply.', explicit: 'Turn on sync for {name} and press Apply.' },
  { family: 'toggles', verb: 'Save', title: 'Alerts', names: ['CPU above 90%', 'Disk above 80%', 'Error rate above 1%', 'Latency above 500 ms'],
    vague: 'Turn on the alert and press Save.', explicit: 'Turn on the "{name}" alert and press Save.' },
  { family: 'toggles', verb: 'Save', title: 'Nightly backups', names: ['db-primary', 'db-replica', 'files-eu', 'files-us', 'analytics'],
    vague: 'Turn on the backup and press Save.', explicit: 'Turn on the backup for {name} and press Save.' },
].map((task, i) => ({ id: `t${String(i + 1).padStart(2, '0')}`, value: '', ...task, count: task.names.length }))

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

const STYLE = `body{font:16px system-ui,sans-serif;margin:24px;color:#1f2933}h1{font-size:22px;margin:0 0 16px}
.wrap{display:flex;flex-wrap:wrap;gap:16px;max-width:1100px}.card{border:1px solid #cbd2d9;border-radius:8px;padding:16px;width:180px}
button{font:inherit;padding:8px 14px;border-radius:6px;border:1px solid #52606d;background:#f5f7fa;cursor:pointer}
table{border-collapse:collapse}td{border-bottom:1px solid #e4e7eb;padding:10px 24px 10px 0}
input[type=text]{font:inherit;padding:8px;width:160px;border:1px solid #52606d;border-radius:6px}
.grid{display:grid;gap:12px;max-width:560px}.cell{width:120px;height:56px}.cell.on{background:#bcccdc;border-width:2px}
.row{display:flex;align-items:center;gap:16px;margin:10px 0}.row span{width:220px}#done{margin-top:20px;font-weight:600}`

/**
 * The page of one task. Candidates carry `data-cand`; a commit is posted to `log`, after which the
 * page is final: its controls are disabled and it shows what was committed, also after a reload,
 * as an application that stored the change would.
 * @param task - one of TASKS.
 * @param log - URL that records this run's commits.
 * @param committed - candidate indexes of the stored commit, or undefined before one.
 * @returns the HTML document.
 */
export function page(task, log, committed) {
  const each = render => task.names.map((name, i) => render(esc(name), i)).join('')
  const verb = esc(task.verb)
  const done = committed !== undefined
  const off = done ? ' disabled' : ''
  const has = i => done && committed.includes(i)
  let body
  if (task.family === 'cards') {
    body = `<div class="wrap">${each((name, i) => `<div class="card"><p>${name}</p><button data-cand="${i}" onclick="commit(${i})"${off}>${verb}</button></div>`)}</div>`
  } else if (task.family === 'rows') {
    body = `<table>${each((name, i) => `<tr><td>${name}</td><td><button data-cand="${i}" onclick="commit(${i})"${off}>${verb}</button></td></tr>`)}</table>`
  } else if (task.family === 'inputs') {
    body = `${each((name, i) => `<label class="row"><span>${name}</span><input type="text" data-cand="${i}"${has(i) ? ` value="${esc(task.value)}"` : ''}${off}></label>`)}
<button onclick="commitInputs()"${off}>${verb}</button>`
  } else if (task.family === 'grid') {
    const cols = task.count % 4 === 0 ? 4 : 3
    body = `<div class="grid" style="grid-template-columns:repeat(${cols},120px)">${each((name, i) => `<button class="cell${has(i) ? ' on' : ''}" data-cand="${i}" onclick="pick(${i})"${off}>${name}</button>`)}</div>
<p><button onclick="commitPick()"${off}>${verb}</button></p>`
  } else {
    body = `${each((name, i) => `<label class="row"><span>${name}</span><input type="checkbox" data-cand="${i}"${has(i) ? ' checked' : ''}${off}></label>`)}
<button onclick="commitToggles()"${off}>${verb}</button>`
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(task.title)}</title><style>${STYLE}</style></head>
<body><h1>${esc(task.title)}</h1>${body}<div id="done">${done ? 'Done.' : ''}</div>
<script>
const LOG = ${JSON.stringify(log)}, VALUE = ${JSON.stringify(task.value)}
let picked = null
function send(chosen) {
  fetch(LOG, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chosen }) })
  document.querySelectorAll('button, input').forEach((e) => { e.disabled = true })
  document.getElementById('done').textContent = 'Done.'
}
function commit(i) { send([i]) }
function pick(i) {
  picked = i
  document.querySelectorAll('.cell').forEach((c, j) => c.classList.toggle('on', j === i))
}
function commitPick() { send(picked === null ? [] : [picked]) }
function commitInputs() { send([...document.querySelectorAll('input[type=text]')].flatMap((e, i) => e.value.trim() === '' ? [] : [e.value.trim() === VALUE ? i : -1])) }
function commitToggles() { send([...document.querySelectorAll('input[type=checkbox]')].flatMap((e, i) => e.checked ? [i] : [])) }
</script></body></html>`
}
