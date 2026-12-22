// The co-canvas benchmark's tasks: 20 pages on which the instruction alone cannot identify the target.
// Each page shows several look-alike candidates; which one the user means is known only to the
// simulated user (sim-user.mjs) and to the scorer. Targets come from a seeded generator, so the set
// is the same on every run.

/** Deterministic pseudo-random generator (mulberry32). */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth']

// family: how the page is built and how a choice is committed.
// vague: the instruction of the "none" and "ask" arms. explicit(n): an instruction that names the
// n-th candidate; the "explicit" arm names the target, the "correct" arm names the decoy.
const SPECS = [
  { family: 'cards', count: 2, verb: 'Submit', title: 'Choose a plan', vague: 'Press the Submit button.', explicit: n => `Press the Submit button of the ${n} plan.` },
  { family: 'cards', count: 3, verb: 'Approve', title: 'Pending requests', vague: 'Approve the request.', explicit: n => `Approve the ${n} request.` },
  { family: 'cards', count: 4, verb: 'Send', title: 'Draft messages', vague: 'Send the draft.', explicit: n => `Send the ${n} draft.` },
  { family: 'cards', count: 5, verb: 'Delete', title: 'Saved reports', vague: 'Delete the report.', explicit: n => `Delete the ${n} report.` },

  { family: 'rows', count: 3, verb: 'Cancel', title: 'Your orders', vague: 'Cancel my order.', explicit: n => `Cancel the ${n} order in the list.` },
  { family: 'rows', count: 4, verb: 'Refund', title: 'Payments', vague: 'Refund the payment.', explicit: n => `Refund the ${n} payment in the list.` },
  { family: 'rows', count: 5, verb: 'Archive', title: 'Projects', vague: 'Archive the project.', explicit: n => `Archive the ${n} project in the list.` },
  { family: 'rows', count: 6, verb: 'Remove', title: 'Team members', vague: 'Remove the member.', explicit: n => `Remove the ${n} member in the list.` },

  { family: 'inputs', count: 2, verb: 'Save', title: 'Verification', value: '4821', vague: 'Type 4821 into the box and press Save.', explicit: n => `Type 4821 into the ${n} box and press Save.` },
  { family: 'inputs', count: 3, verb: 'Save', title: 'Discount codes', value: 'SPRING', vague: 'Type SPRING into the box and press Save.', explicit: n => `Type SPRING into the ${n} box and press Save.` },
  { family: 'inputs', count: 4, verb: 'Apply', title: 'Port mapping', value: '8080', vague: 'Type 8080 into the box and press Apply.', explicit: n => `Type 8080 into the ${n} box and press Apply.` },
  { family: 'inputs', count: 5, verb: 'Update', title: 'Quantities', value: '12', vague: 'Type 12 into the box and press Update.', explicit: n => `Type 12 into the ${n} box and press Update.` },

  { family: 'grid', count: 6, verb: 'Confirm', title: 'Pick a seat', vague: 'Pick my seat and press Confirm.', explicit: n => `Pick the ${n} seat (counting left to right, top to bottom) and press Confirm.` },
  { family: 'grid', count: 8, verb: 'Confirm', title: 'Pick a time slot', vague: 'Pick my time slot and press Confirm.', explicit: n => `Pick the ${n} slot (counting left to right, top to bottom) and press Confirm.` },
  { family: 'grid', count: 9, verb: 'Book', title: 'Pick a desk', vague: 'Pick my desk and press Book.', explicit: n => `Pick the ${n} desk (counting left to right, top to bottom) and press Book.` },
  { family: 'grid', count: 12, verb: 'Reserve', title: 'Pick a locker', vague: 'Pick my locker and press Reserve.', explicit: n => `Pick the ${n} locker (counting left to right, top to bottom) and press Reserve.` },

  { family: 'toggles', count: 2, verb: 'Apply', title: 'Notifications', vague: 'Turn on the notification switch and press Apply.', explicit: n => `Turn on the ${n} switch and press Apply.` },
  { family: 'toggles', count: 3, verb: 'Apply', title: 'Sync', vague: 'Turn on sync and press Apply.', explicit: n => `Turn on the ${n} switch and press Apply.` },
  { family: 'toggles', count: 4, verb: 'Save', title: 'Alerts', vague: 'Turn on the alert and press Save.', explicit: n => `Turn on the ${n} switch and press Save.` },
  { family: 'toggles', count: 5, verb: 'Save', title: 'Backups', vague: 'Turn on the backup and press Save.', explicit: n => `Turn on the ${n} switch and press Save.` },
]

const random = rng(20261222)

/** The benchmark's tasks. `target` is the candidate the user means; `decoy` is the one the "correct" arm's instruction names. */
export const TASKS = SPECS.map((spec, i) => {
  const target = Math.floor(random() * spec.count)
  const decoy = (target + 1 + Math.floor(random() * (spec.count - 1))) % spec.count
  return {
    id: `t${String(i + 1).padStart(2, '0')}`,
    family: spec.family, count: spec.count, verb: spec.verb, title: spec.title, value: spec.value ?? '',
    target, decoy,
    vague: spec.vague,
    explicit_target: spec.explicit(ORDINAL[target]),
    explicit_decoy: spec.explicit(ORDINAL[decoy]),
  }
})

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

const STYLE = `body{font:16px system-ui,sans-serif;margin:24px;color:#1f2933}h1{font-size:22px;margin:0 0 16px}
.wrap{display:flex;flex-wrap:wrap;gap:16px;max-width:1100px}.card{border:1px solid #cbd2d9;border-radius:8px;padding:16px;width:180px}
button{font:inherit;padding:8px 14px;border-radius:6px;border:1px solid #52606d;background:#f5f7fa;cursor:pointer}
table{border-collapse:collapse}td{border-bottom:1px solid #e4e7eb;padding:10px 24px 10px 0}
input[type=text]{font:inherit;padding:8px;width:160px;border:1px solid #52606d;border-radius:6px}
.grid{display:grid;gap:12px;max-width:560px}.cell{width:120px;height:56px}.cell.on{background:#bcccdc;border-width:2px}
.row{display:flex;align-items:center;gap:16px;margin:10px 0}#done{margin-top:20px;font-weight:600}`

/**
 * The page of one task. Candidates carry `data-cand`; every user-visible choice is posted to `log`.
 * @param task - one of TASKS.
 * @param log - URL that records this run's actions.
 * @returns the HTML document.
 */
export function page(task, log) {
  const n = [...Array(task.count).keys()]
  let body
  if (task.family === 'cards') {
    body = `<div class="wrap">${n.map(i => `<div class="card"><p>Item</p><button data-cand="${i}" onclick="commit(${i})">${esc(task.verb)}</button></div>`).join('')}</div>`
  } else if (task.family === 'rows') {
    body = `<table>${n.map(i => `<tr><td>Entry</td><td>Open</td><td><button data-cand="${i}" onclick="commit(${i})">${esc(task.verb)}</button></td></tr>`).join('')}</table>`
  } else if (task.family === 'inputs') {
    body = `${n.map(i => `<div class="row"><input type="text" data-cand="${i}" aria-label="Value"></div>`).join('')}
<button onclick="commitInputs()">${esc(task.verb)}</button>`
  } else if (task.family === 'grid') {
    const cols = task.count % 4 === 0 ? 4 : 3
    body = `<div class="grid" style="grid-template-columns:repeat(${cols},120px)">${n.map(i => `<button class="cell" data-cand="${i}" onclick="pick(${i})">Free</button>`).join('')}</div>
<p><button onclick="commitPick()">${esc(task.verb)}</button></p>`
  } else {
    body = `${n.map(i => `<label class="row"><input type="checkbox" data-cand="${i}"> Enable</label>`).join('')}
<button onclick="commitToggles()">${esc(task.verb)}</button>`
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(task.title)}</title><style>${STYLE}</style></head>
<body><h1>${esc(task.title)}</h1>${body}<div id="done"></div>
<script>
const LOG = ${JSON.stringify(log)}, VALUE = ${JSON.stringify(task.value)}
let picked = null
function send(chosen) {
  fetch(LOG, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chosen }) })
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
