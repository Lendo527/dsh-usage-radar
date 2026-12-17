/**
 * Host half of the usage-radar bundle.
 *
 * Two numbers the Client cannot read on its own:
 *
 *  - whole-history token usage: only recoverable from the persisted session
 *    logs, so this half walks `$DSH_HOME/sessions/**\/session.v4.jsonl.zstd`,
 *    folds every `assistant/message` usage record, and serves the aggregate
 *    over one read-only same-origin route;
 *  - account balance: behind the Host-only `deepseekAccount` service, served
 *    over a second route and cached so several open pages share one upstream
 *    call.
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
const LOG_FILE = 'session.v4.jsonl.zstd'
const ZSTD_MAGIC = 0xfd2fb528

/** An unchanged log is re-read at most this often; a changed one is re-read at once. */
const SCAN_TTL_MS = 20_000
/** Balances move on the order of minutes, so a good read stays fresh this long. */
const BALANCE_OK_TTL_MS = 30_000
/** A failed balance read retries sooner so a signed-in user sees the figure quickly. */
const BALANCE_FAIL_TTL_MS = 5_000
/** Sent as `x-client-version`; the platform only records which client asked. */
const CLIENT_VERSION = '0.3.0-rc.2'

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
  }
}

function addUsage(totals, usage) {
  totals.inputTokens += usage.inputTokens || 0
  totals.outputTokens += usage.outputTokens || 0
  totals.totalTokens += usage.totalTokens || (usage.inputTokens || 0) + (usage.outputTokens || 0)
  totals.cacheReadTokens += usage.cacheReadTokens || 0
  totals.cacheWriteTokens += usage.cacheWriteTokens || 0
  totals.reasoningTokens += usage.reasoningTokens || 0
  totals.events += 1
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

    events += 1
    const time = typeof event.time === 'number' ? event.time : 0
    if (time > lastActivityAt) lastActivityAt = time

    const day = localDay(time)
    let dayTotals = byDay.get(day)
    if (dayTotals === undefined) {
      dayTotals = emptyTotals()
      byDay.set(day, dayTotals)
    }
    addUsage(dayTotals, usage)

    const source = event.data?.message?.source
    const provider = typeof source?.provider === 'string' ? source.provider : 'unknown'
    const model = typeof source?.model === 'string' ? source.model : 'unknown'
    const key = `${provider}/${model}`
    let modelTotals = byModel.get(key)
    if (modelTotals === undefined) {
      modelTotals = { ...emptyTotals(), provider, model }
      byModel.set(key, modelTotals)
    }
    addUsage(modelTotals, usage)
  }

  if (events === 0) return null
  return { byDay, byModel, lastActivityAt, events }
}

function mergeInto(target, source) {
  for (const [key, value] of source) {
    const existing = target.get(key)
    if (existing === undefined) {
      target.set(key, { ...value })
      continue
    }
    for (const field of [
      'inputTokens',
      'outputTokens',
      'totalTokens',
      'cacheReadTokens',
      'cacheWriteTokens',
      'reasoningTokens',
      'events',
    ]) {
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
    let lastActivityAt = 0
    let sessions = 0

    for (const entry of files.values()) {
      sessions += 1
      mergeInto(byDay, entry.byDay)
      mergeInto(byModel, entry.byModel)
      if (entry.lastActivityAt > lastActivityAt) lastActivityAt = entry.lastActivityAt
    }

    const totals = emptyTotals()
    for (const value of byModel.values()) {
      for (const field of Object.keys(totals)) totals[field] += value[field] || 0
    }

    return {
      totals,
      byDay: [...byDay]
        .map(([day, value]) => ({ day, ...value }))
        .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)),
      byModel: [...byModel.values()].sort((a, b) => b.totalTokens - a.totalTokens),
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
      files.set(entry.file, { ...aggregate, mtimeMs: entry.mtimeMs, size: entry.size })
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
