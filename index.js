/**
 * Host half of the usage-radar bundle.
 *
 * Three read-only views the Client cannot compute on its own:
 *
 *  - whole-history token usage: only recoverable from the persisted session
 *    logs, so this half walks `$DSH_HOME/sessions/**\/session.v4.jsonl.zstd`,
 *    folds every `assistant/message` usage record, and serves the aggregate
 *    over one read-only same-origin route;
 *  - account balance: behind the Host-only `deepseekAccount` service, served
 *    over a second route and cached so several open pages share one upstream
 *    call.
 *  - per-turn estimate: the same persisted logs, filtered by the completed
 *    turn's seq interval, served over a third route for the conversation tail.
 *
 * A bundle may not extend the Client's Remote capability set, so a plain
 * `webServer` route is the supported way to hand Host-side numbers to the
 * Client.
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const SUMMARY_ROUTE = '/plugins/usage-radar/summary'
const BALANCE_ROUTE = '/plugins/usage-radar/balance'
const TURN_ROUTE = '/plugins/usage-radar/turn'
const LOG_FILE = 'session.v4.jsonl.zstd'
const ZSTD_MAGIC = 0xfd2fb528
const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** An unchanged log is re-read at most this often; a changed one is re-read at once. */
const SCAN_TTL_MS = 10_000
/** Balances move on the order of minutes, so a good read stays fresh this long. */
const BALANCE_OK_TTL_MS = 20_000
/** A failed balance read retries sooner so a signed-in user sees the figure quickly. */
const BALANCE_FAIL_TTL_MS = 5_000
/** Sent as `x-client-version`; tracks the DSH release this plugin is verified against. */
const CLIENT_VERSION = '0.4.0-alpha.1'

/* ------------------------------------------------------------------ *
 * zstd container: a session log is a concatenation of independent
 * frames, and `zlib.zstdDecompress` stops after the first one, so the
 * frame table has to be walked by hand before decoding.
 * ------------------------------------------------------------------ */

function scanZstdFrames(buffer) {
  const frames = []
  let offset = 0

  while (offset + 4 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== ZSTD_MAGIC) break

    const start = offset
    offset += 4
    const descriptor = buffer[offset++]
    const contentSizeFlag = descriptor >>> 6
    const singleSegment = (descriptor & 0x20) !== 0
    const hasChecksum = (descriptor & 0x04) !== 0
    const dictionaryFlag = descriptor & 0x03
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
    const contentSizeBytes = contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : 1 << contentSizeFlag
    offset += (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes

    let complete = false
    while (offset + 3 <= buffer.length) {
      const header = buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16)
      offset += 3
      const lastBlock = (header & 1) !== 0
      const blockType = (header >>> 1) & 0x03
      const blockSize = header >>> 3
      /* 0x03 is a reserved block type: the frame is torn, not finished. */
      if (blockType === 0x03) break
      offset += blockType === 0x01 ? 1 : blockSize
      if (lastBlock) {
        complete = true
        break
      }
    }

    /* A session log is appended to while it is read, so the tail frame is
       routinely incomplete. Skipping it loses nothing: the next scan sees a
       larger mtime and reads the completed frame. */
    if (!complete) break
    if (hasChecksum) offset += 4
    if (offset > buffer.length) break
    frames.push({ start, end: offset })
  }

  return frames
}

function decodeLog(buffer) {
  const frames = scanZstdFrames(buffer)
  if (frames.length === 0) return ''
  const chunks = []
  for (const frame of frames) {
    try {
      chunks.push(zlib.zstdDecompressSync(buffer.subarray(frame.start, frame.end)))
    } catch {
      /* One damaged frame must not discard the rest of the log. */
    }
  }
  return Buffer.concat(chunks).toString('utf8')
}

/* ------------------------------------------------------------------ *
 * Aggregation
 * ------------------------------------------------------------------ */

function emptyTotals() {
  return {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    events: 0,
    costCny: 0,
    pricedTokens: 0,
    pricedEvents: 0,
    credits: 0,
    creditTokens: 0,
    creditEvents: 0,
  }
}

const TOTAL_FIELDS = Object.keys(emptyTotals())

/* DeepSeek 官方人民币牌价（元 / 1M tokens，空闲时段价；高峰时段翻倍）。
   2026-09 起 Flash 档：命中 0.02 / 未命中 1 / 输出 4；Pro：0.15 / 4.5 / 13.5。
   同一 DeepSeek 模型经 WorkBuddy / Trae 等渠道运行时按同一牌价估算，
   作为跨渠道的 API 等值参考；未定价模型不猜测。 */
const DEEPSEEK_CNY_PRICES = {
  'deepseek-flash': { cacheHit: 0.02, cacheMiss: 1, output: 4 },
  'deepseek-v4.1-flash': { cacheHit: 0.02, cacheMiss: 1, output: 4 },
  'deepseek-v4-flash': { cacheHit: 0.02, cacheMiss: 1, output: 4 },
  'deepseek-v4-flash-vision-exp': { cacheHit: 0.02, cacheMiss: 1, output: 4 },
  'deepseek-v4-pro': { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 },
}

/** DeepSeek 官方高峰时段：UTC 工作日 [01:00, 04:00) 与 [06:00, 10:00)。周末全天空闲。 */
function isDeepSeekPeak(ms) {
  if (!Number.isFinite(ms)) return false
  const date = new Date(ms)
  const day = date.getUTCDay()
  if (day === 0 || day === 6) return false
  const hour = date.getUTCHours()
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10)
}

/* DeepSeek model names are priced the same across official and third-party
   channels; other vendors' models are left unpriced rather than guessed. */
function costCnyFor(_provider, model, usage, time) {
  const price = DEEPSEEK_CNY_PRICES[model]
  if (price === undefined) return null
  const input = usage.inputTokens || 0
  const output = usage.outputTokens || 0
  const cacheRead = usage.cacheReadTokens || 0
  const cacheWrite = usage.cacheWriteTokens || 0
  const base =
    (input * price.cacheMiss +
      cacheRead * price.cacheHit +
      cacheWrite * price.cacheHit +
      output * price.output) /
    1e6
  return isDeepSeekPeak(time) ? base * 2 : base
}

function addUsage(totals, usage, provider, model, time) {
  totals.inputTokens += usage.inputTokens || 0
  totals.outputTokens += usage.outputTokens || 0
  totals.totalTokens += usage.totalTokens || (usage.inputTokens || 0) + (usage.outputTokens || 0)
  totals.cacheReadTokens += usage.cacheReadTokens || 0
  totals.cacheWriteTokens += usage.cacheWriteTokens || 0
  totals.reasoningTokens += usage.reasoningTokens || 0
  totals.events += 1

  const costCny = costCnyFor(provider, model, usage, time)
  if (costCny !== null) {
    totals.costCny += costCny
    totals.pricedTokens += usage.totalTokens || (usage.inputTokens || 0) + (usage.outputTokens || 0)
    totals.pricedEvents += 1
  }

  /* WorkBuddy 在每次响应里上报本步积分；早期日志没有这个字段，只统计有记录的步。 */
  if (typeof usage.workbuddyCredits === 'number' && Number.isFinite(usage.workbuddyCredits)) {
    totals.credits += usage.workbuddyCredits
    totals.creditTokens += usage.totalTokens || (usage.inputTokens || 0) + (usage.outputTokens || 0)
    totals.creditEvents += 1
  }
}

function localDay(ms) {
  const date = new Date(ms)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** @returns one log's contribution, or `null` when it holds no usage record. */
function aggregateLog(text) {
  const byDay = new Map()
  const byModel = new Map()
  const byDayModel = new Map()
  const records = []
  let lastActivityAt = 0
  let events = 0

  for (const line of text.split('\n')) {
    if (line === '') continue
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (event?.type !== 'assistant/message') continue
    const usage = event.data?.usage
    if (!usage) continue

    const time = typeof event.time === 'number' ? event.time : 0
    const source = event.data?.message?.source
    const provider = typeof source?.provider === 'string' ? source.provider : 'unknown'
    const model = typeof source?.model === 'string' ? source.model : 'unknown'
    events += 1
    if (time > lastActivityAt) lastActivityAt = time
    const recordCost = costCnyFor(provider, model, usage, time)
    records.push({
      seq: Number.isSafeInteger(event.seq) ? event.seq : null,
      turn: Number.isFinite(event.data?.turn) ? event.data.turn : null,
      at: time,
      provider,
      model,
      inputTokens: usage.inputTokens || 0,
      outputTokens: usage.outputTokens || 0,
      cacheReadTokens: usage.cacheReadTokens || 0,
      cacheWriteTokens: usage.cacheWriteTokens || 0,
      totalTokens: usage.totalTokens || (usage.inputTokens || 0) + (usage.outputTokens || 0),
      costCny: recordCost,
      credits:
        typeof usage.workbuddyCredits === 'number' && Number.isFinite(usage.workbuddyCredits)
          ? usage.workbuddyCredits
          : null,
    })

    const day = localDay(time)
    let dayTotals = byDay.get(day)
    if (dayTotals === undefined) {
      dayTotals = emptyTotals()
      byDay.set(day, dayTotals)
    }
    addUsage(dayTotals, usage, provider, model, time)

    const key = `${provider}/${model}`
    let modelTotals = byModel.get(key)
    if (modelTotals === undefined) {
      modelTotals = { ...emptyTotals(), provider, model }
      byModel.set(key, modelTotals)
    }
    addUsage(modelTotals, usage, provider, model, time)

    const dayKey = `${day}T${key}`
    let dayModelTotals = byDayModel.get(dayKey)
    if (dayModelTotals === undefined) {
      dayModelTotals = { day, provider, model, ...emptyTotals() }
      byDayModel.set(dayKey, dayModelTotals)
    }
    addUsage(dayModelTotals, usage, provider, model, time)
  }

  if (events === 0) return null
  return { byDay, byModel, byDayModel, records, lastActivityAt, events }
}

function mergeInto(target, source) {
  for (const [key, value] of source) {
    const existing = target.get(key)
    if (existing === undefined) {
      target.set(key, { ...value })
      continue
    }
    for (const field of TOTAL_FIELDS) {
      existing[field] += value[field] || 0
    }
  }
}

/* ------------------------------------------------------------------ *
 * Filesystem
 * ------------------------------------------------------------------ */

function sessionsRoot() {
  const home = process.env.DSH_HOME
  const base = home && home !== '' ? home : path.join(os.homedir(), '.dsh')
  return path.join(base, 'sessions')
}

async function listLogFiles(root) {
  const found = []
  let workspaces
  try {
    workspaces = await readdir(root, { withFileTypes: true })
  } catch {
    /* No sessions directory yet: an empty history is a valid answer. */
    return found
  }

  for (const workspace of workspaces) {
    if (!workspace.isDirectory()) continue
    const workspaceDir = path.join(root, workspace.name)
    let sessions
    try {
      sessions = await readdir(workspaceDir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const session of sessions) {
      if (!session.isDirectory()) continue
      const file = path.join(workspaceDir, session.name, LOG_FILE)
      try {
        const info = await stat(file)
        if (!info.isFile()) continue
        found.push({ file, mtimeMs: info.mtimeMs, size: info.size })
      } catch {
        continue
      }
    }
  }

  return found
}

/* ------------------------------------------------------------------ *
 * Plugin
 * ------------------------------------------------------------------ */

export const name = 'usage-radar'
export const inject = ['webServer']

export function apply(ctx) {
  /** Per-file cache keyed by path; an entry is reused while mtime and size match. */
  const files = new Map()
  let merged = null
  let mergedAt = 0
  let scanning = null

  function fold() {
    const byDay = new Map()
    const byModel = new Map()
    const byDayModel = new Map()
    let lastActivityAt = 0
    let sessions = 0

    for (const entry of files.values()) {
      sessions += 1
      mergeInto(byDay, entry.byDay)
      mergeInto(byModel, entry.byModel)
      mergeInto(byDayModel, entry.byDayModel)
      if (entry.lastActivityAt > lastActivityAt) lastActivityAt = entry.lastActivityAt
    }

    const totals = emptyTotals()
    for (const value of byModel.values()) {
      for (const field of TOTAL_FIELDS) totals[field] += value[field] || 0
    }

    const today = localDay(Date.now())
    const todayByModel = [...byDayModel.values()]
      .filter((row) => row.day === today)
      .map(({ day: _day, ...row }) => row)
      .sort((a, b) => b.totalTokens - a.totalTokens)

    return {
      totals,
      byDay: [...byDay]
        .map(([day, value]) => ({ day, ...value }))
        .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)),
      byDayModels: [...byDayModel.values()].sort((a, b) =>
        a.day === b.day ? b.totalTokens - a.totalTokens : a.day < b.day ? -1 : 1,
      ),
      byModel: [...byModel.values()].sort((a, b) => b.totalTokens - a.totalTokens),
      today,
      todayByModel,
      sessions,
      lastActivityAt,
      generatedAt: new Date().toISOString(),
    }
  }

  async function scan() {
    const listing = await listLogFiles(sessionsRoot())
    const present = new Set(listing.map((entry) => entry.file))

    for (const known of [...files.keys()]) {
      if (!present.has(known)) files.delete(known)
    }

    for (const entry of listing) {
      const cachedEntry = files.get(entry.file)
      if (cachedEntry !== undefined && cachedEntry.mtimeMs === entry.mtimeMs && cachedEntry.size === entry.size) {
        continue
      }
      let buffer
      try {
        buffer = await readFile(entry.file)
      } catch {
        continue
      }
      const aggregate = aggregateLog(decodeLog(buffer))
      if (aggregate === null) {
        files.delete(entry.file)
        continue
      }
      files.set(entry.file, {
        ...aggregate,
        sessionId: path.basename(path.dirname(entry.file)),
        mtimeMs: entry.mtimeMs,
        size: entry.size,
      })
    }

    merged = fold()
    mergedAt = Date.now()
    return merged
  }

  /** Join the in-flight scan instead of starting a second one. */
  function refresh() {
    scanning ??= scan().finally(() => {
      scanning = null
    })
    return scanning
  }

  async function summary() {
    if (merged !== null) {
      if (Date.now() - mergedAt >= SCAN_TTL_MS) refresh().catch(() => {})
      return merged
    }
    return refresh()
  }

  /* One turn is a complete seq interval in the same persisted log the
     summary scans. Re-reading a changed log is already incremental in
     `scan`, so this only pays for a listing and whichever file moved. */
  function turnPayload(sessionId, startSeq, endSeq) {
    let file = null
    for (const entry of files.values()) {
      if (entry.sessionId !== sessionId) continue
      if (file === null || entry.lastActivityAt > file.lastActivityAt) file = entry
    }
    if (file === null) return { ok: true, found: false }

    const rows = file.records.filter(
      (record) =>
        record.seq !== null &&
        Number.isSafeInteger(record.seq) &&
        record.seq >= startSeq &&
        record.seq <= endSeq,
    )
    if (rows.length === 0) return { ok: true, found: false }

    const byProvider = new Map()
    const totals = {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: 0,
      events: rows.length,
      costCny: 0,
      pricedEvents: 0,
      credits: 0,
      creditEvents: 0,
    }
    for (const row of rows) {
      totals.inputTokens += row.inputTokens
      totals.outputTokens += row.outputTokens
      totals.cacheReadTokens += row.cacheReadTokens
      totals.cacheWriteTokens += row.cacheWriteTokens
      totals.totalTokens += row.totalTokens
      if (row.costCny !== null) {
        totals.costCny += row.costCny
        totals.pricedEvents += 1
      }
      if (row.credits !== null) {
        totals.credits += row.credits
        totals.creditEvents += 1
      }

      let group = byProvider.get(row.provider)
      if (group === undefined) {
        group = { provider: row.provider, totalTokens: 0, events: 0, credits: 0, creditEvents: 0 }
        byProvider.set(row.provider, group)
      }
      group.totalTokens += row.totalTokens
      group.events += 1
      if (row.credits !== null) {
        group.credits += row.credits
        group.creditEvents += 1
      }
    }

    return {
      ok: true,
      found: true,
      sessionId,
      startSeq,
      endSeq,
      totalTokens: totals.totalTokens,
      inputTokens: totals.inputTokens,
      outputTokens: totals.outputTokens,
      cacheReadTokens: totals.cacheReadTokens,
      cacheWriteTokens: totals.cacheWriteTokens,
      events: totals.events,
      costCny: totals.pricedEvents > 0 ? totals.costCny : null,
      pricedEvents: totals.pricedEvents,
      costCovered: totals.pricedEvents === rows.length,
      credits: totals.credits,
      creditEvents: totals.creditEvents,
      byProvider: [...byProvider.values()].sort((a, b) => b.totalTokens - a.totalTokens),
    }
  }

  /* Optional cross-plugin refinement: when dsh-cost-meter is installed its
     maintained price catalog can also price non-DeepSeek models. The bundle
     remains self-contained: missing, failed or not-found service leaves the
     local estimate untouched. */
  async function costMeterTurnCny(sessionId, startSeq, endSeq) {
    try {
      const meter = ctx.get('costMeter')
      if (meter === undefined || meter === null || typeof meter.getTurnCost !== 'function') return null
      /* Ask for the ledger's native snapshot: the frozen *Cny amounts are
         stable across display-currency switches. */
      const found = await meter.getTurnCost(sessionId, startSeq, endSeq)
      if (found?.found !== true) return null
      for (const candidate of [found.costCny, found.cost]) {
        if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0) return candidate
      }
      return null
    } catch (error) {
      ctx.logger?.warn?.('usage-radar: cost-meter turn estimate unavailable', error)
      return null
    }
  }

  /* Warm the cache at activation so the first panel open usually has numbers
     already, and so a large history never makes the route the slow part. */
  refresh().catch((error) => ctx.logger?.warn?.('usage-radar: warm scan failed', error))

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: SUMMARY_ROUTE,
        resource: async (request) => {
          if (request.method !== 'GET' && request.method !== 'HEAD') {
            return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
          }
          try {
            const result = await summary()
            return json({ ok: true, ...result })
          } catch (error) {
            ctx.logger?.warn?.('usage-radar: summary failed', error)
            return json({ ok: false, reason: 'error', message: String(error?.message ?? error) }, 500)
          }
        },
      }),
    'usage-radar: summary route',
  )

  /* ------------------------------------------------------------------ *
   * Balance
   * ------------------------------------------------------------------ */

  let cachedBalance
  let inflightBalance

  const clientMetadata = () => ({
    version: CLIENT_VERSION,
    locale: 'zh-CN',
    timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
  })

  async function readBalance() {
    const account = ctx.get('deepseekAccount')
    if (account === undefined) return { ok: false, reason: 'unavailable' }
    const balance = await account.getBalance(clientMetadata())
    if (balance === null) return { ok: false, reason: 'signed-out' }
    if (balance.status !== 'ready') return { ok: false, reason: 'failed' }
    const pick = (kind) => (wallet) => ({ kind, currency: wallet.currency, balance: wallet.balance })
    const normal = balance.value.map(pick('normal'))
    const bonus = (balance.bonusWallets ?? []).map(pick('bonus'))
    return { ok: true, wallets: [...normal, ...bonus], normal, bonus, fetchedAt: Date.now() }
  }

  function refreshBalance() {
    inflightBalance ??= (async () => {
      let body
      try {
        body = await readBalance()
      } catch (error) {
        ctx.logger?.warn?.('usage-radar: balance read failed', error)
        body = { ok: false, reason: 'error' }
      }
      cachedBalance = { at: Date.now(), ttl: body.ok ? BALANCE_OK_TTL_MS : BALANCE_FAIL_TTL_MS, body }
      inflightBalance = undefined
      return body
    })()
    return inflightBalance
  }

  /* Stale-while-revalidate. The account service is a platform round trip that
     costs seconds, so blocking on it every time the 30s window lapses is what
     made the panel sit on a skeleton. A known-good snapshot is served at once
     and refreshed behind the response; only a cold or failed cache waits. */
  async function balanceSnapshot() {
    if (cachedBalance !== undefined) {
      if (Date.now() - cachedBalance.at < cachedBalance.ttl) return cachedBalance.body
      if (cachedBalance.body.ok) {
        refreshBalance().catch((error) => ctx.logger?.warn?.('usage-radar: refresh balance failed', error))
        return cachedBalance.body
      }
    }
    return refreshBalance()
  }

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: BALANCE_ROUTE,
        resource: async (request) => {
          if (request.method !== 'GET' && request.method !== 'HEAD') {
            return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
          }
          return json(await balanceSnapshot())
        },
      }),
    'usage-radar: balance route',
  )

  /* Per-turn estimate for the conversation tail. The Client knows the
     completed turn's seq interval from its owner props; the Host owns the
     persisted log and the only pricing table in this bundle. */
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: TURN_ROUTE,
        resource: async (request) => {
          if (request.method !== 'GET' && request.method !== 'HEAD') {
            return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
          }
          try {
            const url = new URL(request.url ?? TURN_ROUTE, 'http://usage-radar.invalid')
            const sessionId = url.searchParams.get('sessionId') ?? ''
            const startRaw = url.searchParams.get('start') ?? ''
            const endRaw = url.searchParams.get('end') ?? ''
            const parseSeq = (raw) => {
              if (!/^(0|[1-9]\d{0,15})$/.test(raw)) return null
              const value = Number(raw)
              return Number.isSafeInteger(value) ? value : null
            }
            const startSeq = parseSeq(startRaw)
            const endSeq = parseSeq(endRaw)
            if (
              !SESSION_ID_PATTERN.test(sessionId) ||
              startSeq === null ||
              endSeq === null ||
              startSeq > endSeq
            ) {
              return json({ ok: false, reason: 'bad-request' }, 400)
            }
            await refresh()
            const payload = turnPayload(sessionId, startSeq, endSeq)
            if (payload.found === true) {
              const metered = await costMeterTurnCny(sessionId, startSeq, endSeq)
              if (metered !== null) {
                payload.costCny = metered
                payload.costSource = 'cost-meter'
              } else if (payload.costCny !== null) {
                payload.costSource = 'official'
              }
            }
            return json(payload)
          } catch (error) {
            ctx.logger?.warn?.('usage-radar: turn read failed', error)
            return json({ ok: false, reason: 'error', message: String(error?.message ?? error) }, 500)
          }
        },
      }),
    'usage-radar: turn route',
  )

  /* The account service is a round trip to the platform (~4s here), far slower
     than the local scan. Warming it here keeps the first panel open from showing
     an empty balance card beside a fully populated usage card. This must stay
     after the `cachedBalance` declaration: the call reaches that binding. */
  balanceSnapshot().catch((error) => ctx.logger?.warn?.('usage-radar: warm balance failed', error))
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}
