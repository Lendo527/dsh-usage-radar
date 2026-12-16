/**
 * Standalone smoke test for the Host half.
 *
 * Loads index.js against a fake Cordis context, then invokes the two
 * registered webServer resources the way the Client will and prints what
 * comes back. No DSH process, no browser.
 *
 *   node scripts/smoke-host.mjs ./index.js
 */
import { pathToFileURL } from 'node:url'

const resources = new Map()
const disposers = []

/** Mirrors the shape `deepseekAccount.getBalance()` resolves to. */
const READY_BALANCE = {
  status: 'ready',
  value: [
    { currency: 'CNY', balance: '40.62' },
    { currency: 'USD', balance: '1.25' },
  ],
  bonusWallets: [{ currency: 'CNY', balance: '8.00' }],
}

const ctx = {
  effect(factory, label) {
    const dispose = factory()
    if (typeof dispose === 'function') disposers.push({ label, dispose })
    return () => {}
  },
  get(name) {
    if (name === 'deepseekAccount') {
      return { async getBalance() { return READY_BALANCE } }
    }
    return undefined
  },
  logger: { info() {}, warn() {}, error() {} },
  webServer: {
    register({ kind, path, resource }) {
      if (kind !== 'exact') throw new Error(`unexpected route kind: ${kind}`)
      resources.set(path, resource)
      return () => resources.delete(path)
    },
  },
}

const mod = await import(pathToFileURL(process.argv[2] ?? './index.js').href)
console.log('name   =', mod.name)
console.log('inject =', JSON.stringify(mod.inject))

mod.apply(ctx)
console.log('routes =', [...resources.keys()].join(', '))

const call = async (path, method = 'GET') => {
  const res = await resources.get(path)({ method, url: path, headers: {} })
  /* The handler returns a real `Response`; read it directly so a null body
     (the 405 guard) comes back as an empty string rather than "[object Response]". */
  const text = res instanceof Response ? await res.text() : await new Response(res.body ?? res).text()
  let body = null
  try { body = JSON.parse(text) } catch { body = text }
  return { status: res.status ?? res.statusCode, body }
}

let failures = 0
const check = (label, condition, detail) => {
  if (condition) {
    console.log(`  PASS  ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  } else {
    failures += 1
    console.log(`  FAIL  ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  }
}

const SUMMARY = '/plugins/usage-radar/summary'
const BALANCE = '/plugins/usage-radar/balance'

console.log('\n--- GET /summary ---')
{
  const { status, body } = await call(SUMMARY)
  check('status 200', status === 200, status)
  check('ok flag', body?.ok === true)
  check('scanned sessions > 0', body?.sessions > 0, body?.sessions)
  check('totals present', typeof body?.totals?.totalTokens === 'number', body?.totals?.totalTokens)
  check('byDay is array', Array.isArray(body?.byDay), `${body?.byDay?.length} days`)
  check('byModel is array', Array.isArray(body?.byModel), `${body?.byModel?.length} models`)
  check('byDay sorted ascending', (() => {
    const days = (body?.byDay ?? []).map((d) => d.day)
    return days.every((d, i) => i === 0 || days[i - 1] <= d)
  })())
  check('byModel sorted desc', (() => {
    const t = (body?.byModel ?? []).map((m) => m.totalTokens)
    return t.every((v, i) => i === 0 || t[i - 1] >= v)
  })())
  const sum = (body?.byModel ?? []).reduce((n, m) => n + m.totalTokens, 0)
  check('byModel sums to totals', sum === body?.totals?.totalTokens, `${sum} vs ${body?.totals?.totalTokens}`)
  check('model keys unique per provider', (() => {
    const keys = (body?.byModel ?? []).map((m) => `${m.provider}/${m.model}`)
    return new Set(keys).size === keys.length
  })())
  if (body?.byModel?.length) {
    console.log('  models:', body.byModel.slice(0, 4).map((m) => `${m.provider}/${m.model}=${m.totalTokens}`).join(', '))
  }
  if (body?.byDay?.length) {
    console.log('  last day:', JSON.stringify(body.byDay.at(-1)))
  }
}

console.log('\n--- GET /balance ---')
{
  const { status, body } = await call(BALANCE)
  check('status 200', status === 200, status)
  check('ok flag', body?.ok === true, JSON.stringify(body))
  check('wallets merged', Array.isArray(body?.wallets) && body.wallets.length === 3, JSON.stringify(body?.wallets))
  check('bonus split out', Array.isArray(body?.bonus) && body.bonus.length === 1)
}

console.log('\n--- method guard ---')
for (const [label, path] of [['summary', SUMMARY], ['balance', BALANCE]]) {
  const { status, body } = await call(path, 'POST')
  check(`${label} rejects POST with 405`, status === 405, status)
  check(`${label} POST body empty`, body === '', JSON.stringify(body))
}

console.log('\n--- HEAD allowed ---')
{
  const res = await resources.get(SUMMARY)({ method: 'HEAD', url: SUMMARY, headers: {} })
  check('HEAD not 405', (res.status ?? res.statusCode) === 200, res.status ?? res.statusCode)
}

console.log('\n--- disposal ---')
for (const { label, dispose } of disposers) {
  dispose()
  console.log('  disposed:', label)
}
check('routes removed on dispose', resources.size === 0, `${resources.size} left`)

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`}`)
process.exit(failures === 0 ? 0 : 1)
