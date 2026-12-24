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
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { zstdCompressSync } from 'node:zlib'

/** Mirrors the shape `deepseekAccount.getBalance()` resolves to. */
const READY_BALANCE = {
  status: 'ready',
  value: [
    { currency: 'CNY', balance: '40.62' },
    { currency: 'USD', balance: '1.25' },
  ],
  bonusWallets: [{ currency: 'CNY', balance: '8.00' }],
}

/**
 * Builds one isolated Cordis context. Each call gets its own resource map and
 * its own `apply` scope, so the module-level caches inside `apply` (the scan TTL
 * and the balance TTL) never leak between scenarios. `account` decides what the
 * `deepseekAccount` service looks like in that scenario.
 */
function makeContext({ account } = {}) {
  const resources = new Map()
  const disposers = []
  const ctx = {
    effect(factory, label) {
      const dispose = factory()
      if (typeof dispose === 'function') disposers.push({ label, dispose })
      return () => {}
    },
    get(name) {
      if (name === 'deepseekAccount') return account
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
  return { ctx, resources, disposers }
}

const readyAccount = { async getBalance() { return READY_BALANCE } }
const { ctx, resources, disposers } = makeContext({ account: readyAccount })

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
  check('byDayModels is array', Array.isArray(body?.byDayModels), `${body?.byDayModels?.length} day-model rows`)
  check('byDayModels token totals match byModel per provider',
    (() => {
      const totals = new Map()
      for (const row of body?.byDayModels ?? []) {
        const key = `${row.provider}/${row.model}`
        totals.set(key, (totals.get(key) ?? 0) + row.totalTokens)
      }
      return (body?.byModel ?? []).every((row) => totals.get(`${row.provider}/${row.model}`) === row.totalTokens)
    })())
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
  check('totals carry cost and credits fields',
    typeof body?.totals?.costCny === 'number' &&
      typeof body?.totals?.credits === 'number' &&
      typeof body?.totals?.pricedTokens === 'number' &&
      typeof body?.totals?.creditTokens === 'number')
  check('byModel cost sums to totals cost',
    Math.abs((body?.byModel ?? []).reduce((n, m) => n + (m.costCny ?? 0), 0) - body.totals.costCny) < 1e-6)
  check('byModel credits sums to totals credits',
    Math.abs((body?.byModel ?? []).reduce((n, m) => n + (m.credits ?? 0), 0) - body.totals.credits) < 1e-6)
  check('todayByModel is an array', Array.isArray(body?.todayByModel), `${body?.todayByModel?.length} models`)
  check('todayByModel sorted desc', (() => {
    const t = (body?.todayByModel ?? []).map((m) => m.totalTokens)
    return t.every((v, i) => i === 0 || t[i - 1] >= v)
  })())
  const todayRow = (body?.byDay ?? []).find((day) => day.day === body?.today)
  check('todayByModel sums to the today row',
    (body?.todayByModel ?? []).reduce((n, m) => n + m.totalTokens, 0) === (todayRow?.totalTokens ?? 0))
  check('todayByModel cost sums to the today row',
    Math.abs((body?.todayByModel ?? []).reduce((n, m) => n + (m.costCny ?? 0), 0) - (todayRow?.costCny ?? 0)) < 1e-6)
  check('todayByModel credits sum to the today row',
    Math.abs((body?.todayByModel ?? []).reduce((n, m) => n + (m.credits ?? 0), 0) - (todayRow?.credits ?? 0)) < 1e-6)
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

/* The three non-ready balance branches are the ones a user actually hits, and
   none of them is reachable through the success fixture above. Each scenario
   gets a fresh context so the balance TTL cache cannot answer for the wrong one. */
console.log('\n--- balance failure branches ---')
for (const [label, account, expected] of [
  ['service missing', undefined, 'unavailable'],
  ['signed out', { async getBalance() { return null } }, 'signed-out'],
  ['not ready', { async getBalance() { return { status: 'error' } } }, 'failed'],
]) {
  const scenario = makeContext({ account })
  mod.apply(scenario.ctx)
  const { status, body } = await (async () => {
    const res = await scenario.resources.get(BALANCE)({ method: 'GET', url: BALANCE, headers: {} })
    const text = res instanceof Response ? await res.text() : ''
    return { status: res.status ?? res.statusCode, body: JSON.parse(text) }
  })()
  check(`${label} → 200`, status === 200, status)
  check(`${label} → ok:false`, body?.ok === false, JSON.stringify(body))
  check(`${label} → reason ${expected}`, body?.reason === expected, body?.reason)
  check(`${label} → no wallets leak`, body?.wallets === undefined, JSON.stringify(body?.wallets))
  for (const { dispose } of scenario.disposers) dispose()
}

/* A throwing account must not surface as an unhandled rejection: the route has
   to answer with a body the Client can render. */
console.log('\n--- balance throws ---')
{
  const scenario = makeContext({ account: { async getBalance() { throw new Error('boom') } } })
  mod.apply(scenario.ctx)
  const res = await scenario.resources.get(BALANCE)({ method: 'GET', url: BALANCE, headers: {} })
  const text = res instanceof Response ? await res.text() : ''
  const body = JSON.parse(text)
  check('throwing account → 200', (res.status ?? res.statusCode) === 200, res.status ?? res.statusCode)
  check('throwing account → ok:false', body?.ok === false, JSON.stringify(body))
  check('throwing account → reason error', body?.reason === 'error', body?.reason)
  for (const { dispose } of scenario.disposers) dispose()
}

/* The account round trip dominates the first open, so activation warms it. The
   observable claim is not "a call happened" but "the route did not pay for it":
   after the warm-up settles, one route call must not add a second upstream call. */
console.log('\n--- balance warm-up ---')
{
  let calls = 0
  let lastMetadata
  const scenario = makeContext({
    account: {
      async getBalance(metadata) {
        calls += 1
        lastMetadata = metadata
        return READY_BALANCE
      },
    },
  })
  mod.apply(scenario.ctx)
  await new Promise((resolve) => setTimeout(resolve, 20))
  const warmed = calls
  check('activation warms the balance once', warmed === 1, `${warmed} upstream call(s)`)

  const { body } = await (async () => {
    const res = await scenario.resources.get(BALANCE)({ method: 'GET', url: BALANCE, headers: {} })
    const text = res instanceof Response ? await res.text() : ''
    return { body: JSON.parse(text) }
  })()
  check('route reuses the warmed value', calls === 1, `${calls} upstream call(s)`)
  check('warmed value is the ready payload', body?.ok === true, JSON.stringify(body?.reason))
  check('balance metadata reports the DSH 0.4 client version', lastMetadata?.version === '0.4.0-alpha.1', lastMetadata?.version)
  check('balance metadata carries locale and timezone offset', lastMetadata?.locale === 'zh-CN' && Number.isFinite(lastMetadata?.timezoneOffsetSeconds), JSON.stringify(lastMetadata))
  for (const { dispose } of scenario.disposers) dispose()
}

console.log('\n--- balance stale-while-revalidate ---')
{
  /* The account service is slow, so a lapsed cache must not block the panel.
     After the 30s window a known-good snapshot is served immediately and the
     refresh runs behind it; the next read sees the new number. */
  let calls = 0
  let pay = '10.00'
  const scenario = makeContext({
    account: {
      async getBalance() {
        calls += 1
        return { ...READY_BALANCE, value: [{ currency: 'CNY', balance: pay }] }
      },
    },
  })
  mod.apply(scenario.ctx)
  await new Promise((resolve) => setTimeout(resolve, 20))
  const read = async () => {
    const res = await scenario.resources.get(BALANCE)({ method: 'GET', url: BALANCE, headers: {} })
    return JSON.parse(await res.text())
  }
  const first = await read()
  check('cold read returns the warmed value', first?.wallets?.[0]?.balance === '10.00', JSON.stringify(first?.wallets))
  check('cold read did not re-hit upstream', calls === 1, `${calls} upstream call(s)`)

  pay = '77.00'
  const realNow = Date.now
  Date.now = () => realNow() + 31_000
  try {
    const stale = await read()
    check('lapsed cache still answers immediately', stale?.wallets?.[0]?.balance === '10.00', JSON.stringify(stale?.wallets))
    check('lapsed cache refreshes behind the response', calls === 2, `${calls} upstream call(s)`)
    await new Promise((resolve) => setTimeout(resolve, 20))
    const fresh = await read()
    check('next read sees the refreshed value', fresh?.wallets?.[0]?.balance === '77.00', JSON.stringify(fresh?.wallets))
  } finally {
    Date.now = realNow
  }
  for (const { dispose } of scenario.disposers) dispose()
}

console.log('\n--- per-turn estimate route (fixture log) ---')
{
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'usage-radar-turn-'))
  const previousHome = process.env.DSH_HOME
  const sessionId = 'session-fixture-turn-1'
  try {
    const dir = path.join(tmp, 'sessions', '--fixture-workspace--', sessionId)
    mkdirSync(dir, { recursive: true })
    const at = Date.UTC(2026, 11, 16, 12, 0, 0)
    const events = [
      { type: 'turn/start', seq: 0, time: at, data: { turn: 1 } },
      {
        type: 'assistant/message', seq: 2, time: at,
        data: {
          turn: 1, message: { role: 'assistant', source: { provider: 'deepseek-account', model: 'deepseek-flash' } },
          usage: { inputTokens: 1_000_000, outputTokens: 1_000_000, totalTokens: 2_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 },
        },
      },
      {
        type: 'assistant/message', seq: 3, time: at,
        data: {
          turn: 1, message: { role: 'assistant', source: { provider: 'workbuddy', model: 'deepseek-v4.1-flash' } },
          usage: { inputTokens: 1_000_000, outputTokens: 1_000_000, totalTokens: 2_000_000, cacheReadTokens: 0, workbuddyCredits: 12.5 },
        },
      },
      { type: 'turn/end', seq: 5, time: at, data: { turn: 1, reason: { kind: 'completed' } } },
    ]
    writeFileSync(
      path.join(dir, 'session.v4.jsonl.zstd'),
      zstdCompressSync(Buffer.from(events.map((event) => JSON.stringify(event)).join('\n') + '\n')),
    )
    process.env.DSH_HOME = tmp
    const scenario = makeContext({ account: { async getBalance() { return READY_BALANCE } } })
    mod.apply(scenario.ctx)
    const callPath = async (fullPath, method = 'GET') => {
      const url = new URL(fullPath, 'http://fixture.invalid')
      const resource = scenario.resources.get(url.pathname)
      const res = await resource({ method, url: fullPath, headers: {} })
      const text = await res.text()
      let body = null
      try { body = JSON.parse(text) } catch { body = text }
      return { status: res.status, body }
    }

    const summary = await callPath('/plugins/usage-radar/summary')
    check('fixture summary 200', summary.status === 200 && summary.body?.ok === true, summary.status)
    check('fixture summary sees one session', summary.body?.sessions === 1, summary.body?.sessions)
    check('fixture totals include both providers', summary.body?.totals?.totalTokens === 4_000_000 && summary.body?.totals?.events === 2,
      `${summary.body?.totals?.totalTokens} / ${summary.body?.totals?.events}`)
    check('cost estimates include third-party DeepSeek channels',
      Math.abs((summary.body?.totals?.costCny ?? 0) - 10) < 1e-9 && summary.body?.totals?.pricedEvents === 2,
      JSON.stringify({ costCny: summary.body?.totals?.costCny, pricedEvents: summary.body?.totals?.pricedEvents }))
    check('WorkBuddy credit reported in totals', Math.abs((summary.body?.totals?.credits ?? 0) - 12.5) < 1e-9,
      summary.body?.totals?.credits)
    check('per-provider model rows carry cost and credits',
      summary.body?.byModel?.length === 2 &&
        summary.body.byModel.every((row) => Math.abs(row.costCny - 5) < 1e-9) &&
        summary.body.byModel.some((row) => row.provider === 'workbuddy' && row.credits === 12.5),
      JSON.stringify(summary.body?.byModel?.map((row) => [row.provider, row.costCny, row.credits])))

    const turn = await callPath(`/plugins/usage-radar/turn?sessionId=${sessionId}&start=1&end=4`)
    check('turn route 200 and found', turn.status === 200 && turn.body?.ok === true && turn.body?.found === true,
      JSON.stringify(turn.body).slice(0, 260))
    check('turn totals exclude events outside the seq range', turn.body?.totalTokens === 4_000_000 && turn.body?.events === 2,
      `${turn.body?.totalTokens} / ${turn.body?.events}`)
    check('turn cost is two-decimal ready and priced across providers',
      Math.abs((turn.body?.costCny ?? 0) - 10) < 1e-9 && turn.body?.pricedEvents === 2 && turn.body?.costCovered === true,
      JSON.stringify({ costCny: turn.body?.costCny, pricedEvents: turn.body?.pricedEvents, covered: turn.body?.costCovered }))
    check('turn credits are reported per provider',
      Math.abs((turn.body?.credits ?? 0) - 12.5) < 1e-9 && turn.body?.creditEvents === 1 &&
        turn.body?.byProvider?.some((row) => row.provider === 'workbuddy' && row.creditEvents === 1 && row.credits === 12.5),
      JSON.stringify(turn.body?.byProvider))
    check('without cost-meter the local estimate is marked official',
      turn.body?.costSource === 'official' && Math.abs(turn.body?.costCny - 10) < 1e-9,
      `${turn.body?.costSource} ${turn.body?.costCny}`)

    const normalGet = scenario.ctx.get
    const meterCalls = []
    scenario.ctx.get = (serviceName) => {
      if (serviceName !== 'costMeter') return normalGet(serviceName)
      return {
        async getTurnCost(id, start, end) {
          meterCalls.push([id, start, end])
          return { found: true, cost: 0.18, costCny: 1.23 }
        },
      }
    }
    const metered = await callPath(`/plugins/usage-radar/turn?sessionId=${sessionId}&start=1&end=4`)
    check('installed cost-meter refines a turn estimate without changing token/credit data',
      metered.body?.costSource === 'cost-meter' &&
        Math.abs(metered.body?.costCny - 1.23) < 1e-9 &&
        metered.body?.totalTokens === 4_000_000 &&
        metered.body?.credits === 12.5 &&
        meterCalls.length === 1 && meterCalls[0][0] === sessionId && meterCalls[0][1] === 1 && meterCalls[0][2] === 4,
      JSON.stringify({ costSource: metered.body?.costSource, costCny: metered.body?.costCny, meterCalls }))
    scenario.ctx.get = (serviceName) => {
      if (serviceName !== 'costMeter') return normalGet(serviceName)
      return { async getTurnCost() { throw new Error('meter unavailable') } }
    }
    const fallback = await callPath(`/plugins/usage-radar/turn?sessionId=${sessionId}&start=1&end=4`)
    check('cost-meter failure falls back to the local estimate',
      fallback.status === 200 && fallback.body?.costSource === 'official' && Math.abs(fallback.body?.costCny - 10) < 1e-9,
      `${fallback.status} ${fallback.body?.costSource} ${fallback.body?.costCny}`)
    scenario.ctx.get = normalGet

    const lastStep = await callPath(`/plugins/usage-radar/turn?sessionId=${sessionId}&start=3&end=4`)
    check('narrow seq range selects only the later step',
      lastStep.body?.totalTokens === 2_000_000 && lastStep.body?.events === 1 && lastStep.body?.credits === 12.5,
      JSON.stringify(lastStep.body).slice(0, 260))

    const missing = await callPath('/plugins/usage-radar/turn?sessionId=missing-session&start=0&end=5')
    check('unknown session is a clean not-found', missing.status === 200 && missing.body?.ok === true && missing.body?.found === false,
      JSON.stringify(missing.body))

    for (const [label, query] of [
      ['missing session', '?start=0&end=5'],
      ['path-shaped session', '?sessionId=..%2Fescape&start=0&end=5'],
      ['negative seq', `?sessionId=${sessionId}&start=-1&end=5`],
      ['reversed seq range', `?sessionId=${sessionId}&start=5&end=1`],
      ['non-integer seq', `?sessionId=${sessionId}&start=1.5&end=5`],
    ]) {
      const res = await callPath(`/plugins/usage-radar/turn${query}`)
      check(`turn rejects ${label} with 400`, res.status === 400 && res.body?.reason === 'bad-request',
        `${res.status} ${JSON.stringify(res.body)}`)
    }
    const refused = await callPath(`/plugins/usage-radar/turn?sessionId=${sessionId}&start=0&end=5`, 'POST')
    check('turn rejects POST with 405', refused.status === 405 && refused.body === '', `${refused.status}`)

    for (const { dispose } of scenario.disposers) dispose()
    check('fixture routes removed on dispose', scenario.resources.size === 0, `${scenario.resources.size} left`)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(tmp, { recursive: true, force: true })
  }
}

console.log('\n--- disposal ---')
for (const { label, dispose } of disposers) {
  dispose()
  console.log('  disposed:', label)
}
check('routes removed on dispose', resources.size === 0, `${resources.size} left`)

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`}`)
process.exit(failures === 0 ? 0 : 1)
