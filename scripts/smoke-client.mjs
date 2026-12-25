/**
 * Standalone smoke test for the Client half.
 *
 * Loads client.js the way the browser module loader does — a `__ModuleLoader__
 * .load({ id, factory })` call — then drives the returned `apply()` against a
 * fake slot/locale context and renders both slot components to a string. No
 * browser.
 *
 *   node scripts/smoke-client.mjs ./client.js
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

let factory
const registered = []
const windowListeners = new Map()
const intervals = new Map()
let nextIntervalId = 1

const addListener = (map, name, fn) => {
  const listeners = map.get(name) ?? new Set()
  listeners.add(fn)
  map.set(name, listeners)
}
const removeListener = (map, name, fn) => {
  map.get(name)?.delete(fn)
}

globalThis.window = {
  __ModuleLoader__: {
    load({ id, factory: make }) {
      registered.push(id)
      factory = make
    },
  },
  addEventListener(name, fn) { addListener(windowListeners, name, fn) },
  removeEventListener(name, fn) { removeListener(windowListeners, name, fn) },
  setTimeout() { return 0 },
  clearTimeout() {},
  setInterval(fn, ms) {
    const id = nextIntervalId++
    intervals.set(id, { fn, ms })
    return id
  },
  clearInterval(id) { intervals.delete(id) },
  innerWidth: 1280,
  innerHeight: 800,
}

const file = process.argv[2] ?? './client.js'
await import(pathToFileURL(file).href)

if (factory === undefined) {
  console.error('FAIL  client.js never called window.__ModuleLoader__.load')
  process.exit(1)
}
console.log('loader id =', registered[0])

const stored = new Map()
globalThis.localStorage = {
  getItem(key) { return stored.has(key) ? stored.get(key) : null },
  setItem(key, value) { stored.set(key, String(value)) },
  removeItem(key) { stored.delete(key) },
}

/* A React stand-in: enough of createElement to build and render a tree. */
let hookCtx = null
const depsChanged = (previous, next) => {
  if (!Array.isArray(previous) || !Array.isArray(next) || previous.length !== next.length) return true
  return next.some((value, index) => !Object.is(value, previous[index]))
}
const React = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children: children.flat() }
  },
  Fragment: Symbol('Fragment'),
  useEffect(fn, deps) {
    if (hookCtx === null) return
    const index = hookCtx.cursor++
    const slot = hookCtx.slots[index] ?? (hookCtx.slots[index] = { deps: undefined, cleanup: null })
    if (slot.mounted === true && !depsChanged(slot.deps, deps)) return
    slot.mounted = true
    slot.deps = deps
    hookCtx.pending.push(() => {
      if (typeof slot.cleanup === 'function') slot.cleanup()
      slot.cleanup = fn()
    })
  },
  useState(initial) {
    const value = typeof initial === 'function' ? initial() : initial
    if (hookCtx === null) return [value, () => {}]
    const ctx = hookCtx
    const index = hookCtx.cursor++
    if (!(index in hookCtx.slots)) hookCtx.slots[index] = value
    const set = (next) => {
      const previous = ctx.slots[index]
      const resolved = typeof next === 'function' ? next(previous) : next
      if (Object.is(resolved, previous)) return
      ctx.slots[index] = resolved
      ctx.rerender()
    }
    return [hookCtx.slots[index], set]
  },
  useMemo(fn, deps) {
    if (hookCtx === null) return fn()
    const index = hookCtx.cursor++
    const slot = hookCtx.slots[index]
    if (slot !== undefined && !depsChanged(slot.deps, deps)) return slot.value
    const value = fn()
    hookCtx.slots[index] = { value, deps }
    return value
  },
  useRef(value) {
    if (hookCtx === null) return { current: value }
    const index = hookCtx.cursor++
    if (!(index in hookCtx.slots)) hookCtx.slots[index] = { current: value }
    return hookCtx.slots[index]
  },
  useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
}

const requireShim = (name) => {
  if (name === 'react') return React
  throw new Error(`unexpected require(${JSON.stringify(name)})`)
}

const mod = factory(requireShim)
console.log('inject   =', JSON.stringify(mod.inject))

/* ---- fixture served through the Host routes ---- */

const dayKey = (offset) => {
  const now = new Date()
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const todayKey = dayKey(0)
const byDay = Array.from({ length: 14 }, (_, index) => {
  const offset = 13 - index
  const day = dayKey(offset)
  if (offset === 0) {
    return {
      day, inputTokens: 4_000_000, outputTokens: 700_000, totalTokens: 140_000_000,
      cacheReadTokens: 135_300_000, cacheWriteTokens: 0, reasoningTokens: 0, events: 10,
      costCny: 12, pricedTokens: 100_000_000, pricedEvents: 5, credits: 30, creditTokens: 50_000_000, creditEvents: 2,
    }
  }
  return {
    day, inputTokens: 1_000_000, outputTokens: 200_000, totalTokens: 30_000_000 + index * 1_000_000,
    cacheReadTokens: 28_800_000, cacheWriteTokens: 0, reasoningTokens: 0, events: 2,
    costCny: 0, pricedTokens: 0, pricedEvents: 0, credits: 0, creditTokens: 0, creditEvents: 0,
  }
})
const summaryBody = {
  ok: true,
  sessions: 3,
  lastActivityAt: Date.now(),
  today: byDay[13],
  totals: {
    inputTokens: 15_000_000, outputTokens: 3_000_000, totalTokens: 1_000_000_000,
    cacheReadTokens: 982_000_000, cacheWriteTokens: 0, reasoningTokens: 0, events: 45,
    costCny: 20.5, pricedTokens: 500_000_000, pricedEvents: 30,
    credits: 120, creditTokens: 100_000_000, creditEvents: 6,
  },
  byDay,
  byModel: [
    {
      provider: 'deepseek-account', model: 'deepseek-flash', totalTokens: 500_000_000,
      inputTokens: 30_000_000, outputTokens: 5_000_000, cacheReadTokens: 465_000_000,
      cacheWriteTokens: 0, reasoningTokens: 0, events: 30,
      costCny: 20.5, pricedTokens: 500_000_000, pricedEvents: 30,
      credits: 0, creditTokens: 0, creditEvents: 0,
    },
    {
      provider: 'workbuddy', model: 'deepseek-v4.1-flash', totalTokens: 300_000_000,
      inputTokens: 10_000_000, outputTokens: 2_000_000, cacheReadTokens: 288_000_000,
      cacheWriteTokens: 0, reasoningTokens: 0, events: 10,
      costCny: 0, pricedTokens: 0, pricedEvents: 0,
      credits: 120, creditTokens: 100_000_000, creditEvents: 6,
    },
    {
      provider: 'trae', model: 'deepseek-v4.1-flash', totalTokens: 200_000_000,
      inputTokens: 5_000_000, outputTokens: 1_000_000, cacheReadTokens: 194_000_000,
      cacheWriteTokens: 0, reasoningTokens: 0, events: 5,
      costCny: 0, pricedTokens: 0, pricedEvents: 0,
      credits: 0, creditTokens: 0, creditEvents: 0,
    },
  ],
  todayByModel: [
    {
      provider: 'workbuddy', model: 'deepseek-v4.1-flash', totalTokens: 60_000_000,
      inputTokens: 2_000_000, outputTokens: 300_000, cacheReadTokens: 57_700_000,
      cacheWriteTokens: 0, reasoningTokens: 0, events: 2,
      costCny: 0, pricedTokens: 0, pricedEvents: 0,
      credits: 30, creditTokens: 50_000_000, creditEvents: 2,
    },
    {
      provider: 'trae', model: 'deepseek-v4.1-flash', totalTokens: 40_000_000,
      inputTokens: 1_000_000, outputTokens: 200_000, cacheReadTokens: 38_800_000,
      cacheWriteTokens: 0, reasoningTokens: 0, events: 2,
      costCny: 0, pricedTokens: 0, pricedEvents: 0,
      credits: 0, creditTokens: 0, creditEvents: 0,
    },
  ],
}
summaryBody.byDayModels = summaryBody.todayByModel.map((row) => ({ day: todayKey, ...row }))
const balanceBody = {
  ok: true,
  wallets: [
    { kind: 'normal', currency: 'CNY', balance: '40.62' },
    { kind: 'bonus', currency: 'CNY', balance: '8.00' },
  ],
  normal: [{ kind: 'normal', currency: 'CNY', balance: '40.62' }],
  bonus: [{ kind: 'bonus', currency: 'CNY', balance: '8.00' }],
  fetchedAt: Date.now(),
}
const turnFetches = []
const routeFetches = { summary: 0, balance: 0 }
globalThis.fetch = async (url) => {
  const path = String(url)
  let body = null
  if (path === '/plugins/usage-radar/summary') {
    routeFetches.summary += 1
    body = summaryBody
  } else if (path === '/plugins/usage-radar/balance') {
    routeFetches.balance += 1
    body = balanceBody
  }
  else if (path === '/plugins/dsh-connect-trae/usage') body = { credits: { total: 9000, consumed: 8945.68, available: 54.32 } }
  else if (path.startsWith('/plugins/usage-radar/turn?')) {
    turnFetches.push(path)
    const query = new URL(path, 'http://fixture.invalid').searchParams
    const start = Number(query.get('start'))
    if (start === 40) {
      body = {
        ok: true, found: true, sessionId: query.get('sessionId'), startSeq: start, endSeq: Number(query.get('end')),
        totalTokens: 3_000_000, events: 10, costCny: 1.0, pricedEvents: 10, costCovered: true,
        credits: 0, creditEvents: 0,
        byProvider: [{ provider: 'workbuddy', totalTokens: 3_000_000, events: 10, credits: 0, creditEvents: 0 }],
      }
    } else {
      body = {
        ok: true, found: true, sessionId: query.get('sessionId'), startSeq: start, endSeq: Number(query.get('end')),
        totalTokens: 12_478_998, events: 68, costCny: 4.84, pricedEvents: 68, costCovered: true,
        credits: 175.65, creditEvents: 64,
        byProvider: [
          { provider: 'workbuddy', totalTokens: 12_000_000, events: 64, credits: 175.65, creditEvents: 64 },
          { provider: 'trae', totalTokens: 478_998, events: 4, credits: 0, creditEvents: 0 },
        ],
      }
    }
  }
  if (body === null) return { ok: false, status: 404, async json() { return {} } }
  return { ok: true, status: 200, async json() { return JSON.parse(JSON.stringify(body)) } }
}

/* ---- fake Client context ---- */

const slotRegistrations = []
const effects = []
let localeListener = null

const localeFace = {
  subscribe(fn) {
    localeListener = fn
    return () => { localeListener = null }
  },
  getSnapshot() { return { active: 'zh' } },
}

const ctx = {
  effect(fn, label) {
    effects.push({ label, dispose: fn() })
    return () => {}
  },
  on() { return () => {} },
  get(name) {
    if (name === 'locale') return localeFace
    if (name === 'layout') return { selectPanel() {} }
    return undefined
  },
  inject(deps, cb) {
    cb({ effect: ctx.effect, on: ctx.on, get: ctx.get })
  },
  slots: {
    inject(name, cb) { cb() },
    register(options, Component) {
      slotRegistrations.push({ name: options.name, options, Component })
      return () => {}
    },
  },
}

let failures = 0
const check = (label, condition, detail) => {
  if (condition) console.log(`  PASS  ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  else { failures += 1; console.log(`  FAIL  ${label}${detail === undefined ? '' : ` — ${detail}`}`) }
}

console.log('\n--- apply ---')
let styleNode = null
let sidebarEntryElement = null
const documentListeners = new Map()
globalThis.document = {
  getElementById() { return null },
  querySelector(selector) { return selector === '.dsur-entry' ? sidebarEntryElement : null },
  createElement() {
    styleNode = { id: '', textContent: '', removed: false, remove() { this.removed = true } }
    return styleNode
  },
  head: { appendChild() {} },
  visibilityState: 'visible',
  addEventListener(name, fn) { addListener(documentListeners, name, fn) },
  removeEventListener(name, fn) { removeListener(documentListeners, name, fn) },
}
mod.apply(ctx)

const byName = (n) => slotRegistrations.filter((r) => r.name === n)

console.log('\n--- auto refresh ---')
const refreshTimer = [...intervals.values()][0]
check('apply installs one background refresh timer', intervals.size === 1 && refreshTimer?.ms === 5_000,
  [...intervals.values()].map((timer) => timer.ms).join(', '))
check('focus, pageshow and visibility change listeners are registered',
  windowListeners.get('focus')?.size === 1 && windowListeners.get('pageshow')?.size === 1 &&
    documentListeners.get('visibilitychange')?.size === 1)

/* The reference plugin pins its entry to the sidebar footer and floats the
   panel over the shell. The page slot is deliberately NOT used: an extra
   sidebar.panellist row is the bug this rewrite fixes. */
check('registered sidebar.footer.action', byName('sidebar.footer.action').length === 1)
check('registered shell.overlay', byName('shell.overlay').length === 1)
check('did NOT register sidebar.panellist', byName('sidebar.panellist').length === 0)
check('did NOT register a main page', byName('main').length === 0)
check('registered the per-turn tail slot', byName('conversation.chat.turnTail').length === 1)
check('registered the composer dock slot', byName('conversation.composer.dock').length === 1)
check('composer dock renders ahead of the native turn stats',
  byName('conversation.composer.dock')[0]?.options?.order < 0,
  byName('conversation.composer.dock')[0]?.options?.order)
check('per-turn and composer ids are namespaced',
  byName('conversation.chat.turnTail')[0]?.options?.id?.startsWith('usage-radar') &&
    byName('conversation.composer.dock')[0]?.options?.id?.startsWith('usage-radar'))
check('footer id is the namespace', byName('sidebar.footer.action')[0]?.options?.id === 'usage-radar',
  byName('sidebar.footer.action')[0]?.options?.id)
check('footer has order', typeof byName('sidebar.footer.action')[0]?.options?.order === 'number',
  byName('sidebar.footer.action')[0]?.options?.order)
check('footer label resolves', typeof byName('sidebar.footer.action')[0]?.options?.label() === 'string',
  byName('sidebar.footer.action')[0]?.options?.label())
check('footer component is a function', typeof byName('sidebar.footer.action')[0]?.Component === 'function')
check('overlay component is a function', typeof byName('shell.overlay')[0]?.Component === 'function')
check('overlay id is distinct from footer id',
  byName('shell.overlay')[0]?.options?.id !== byName('sidebar.footer.action')[0]?.options?.id,
  byName('shell.overlay')[0]?.options?.id)
check('footer CSS pins the entry to the left', /\.dsur-entry\{[^}]*align-self:flex-start/.test(styleNode?.textContent ?? ''))
check('footer body is a single horizontal row', /\.dsur-entry__body\{[^}]*flex-direction:row/.test(styleNode?.textContent ?? ''))
check('composer balance CSS matches the 12px secondary stat line',
  /\.dsur-dock-balance\{[^}]*font-size:12px/.test(styleNode?.textContent ?? '') &&
    /\.dsur-dock-balance\{[^}]*color:var\(--dsw-alias-label-secondary\)/.test(styleNode?.textContent ?? ''))

/* ---- render ---- */

const render = (node) => {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(render).join('')
  const { type, props, children } = node
  if (typeof type === 'function') return render(type({ ...props, children }))
  if (type === React.Fragment) return render(children)
  return render(children)
}

/* Walk the element tree, expanding function components so predicates see the
   host elements they return (`svg`, `button`, ...) rather than the wrapper. */
const collect = (node, predicate, out = [], depth = 0) => {
  if (node === null || node === undefined || typeof node !== 'object' || depth > 40) return out
  if (Array.isArray(node)) { for (const item of node) collect(item, predicate, out, depth + 1); return out }
  const { type, props, children } = node
  if (typeof type === 'function') {
    collect(type({ ...props, children }), predicate, out, depth + 1)
    return out
  }
  if (predicate(node)) out.push(node)
  collect(children, predicate, out, depth + 1)
  return out
}

/* Every class the tree actually asks for, ignoring the render() string pass. */
const classNames = (node) => collect(node, (n) => typeof n.props?.className === 'string')
  .flatMap((n) => n.props.className.split(/\s+/))
  .filter(Boolean)

console.log('\n--- footer entry ---')
const Footer = byName('sidebar.footer.action')[0].Component

let footerError = null
let footer = null
try {
  footer = Footer({ wide: true })
} catch (error) {
  footerError = error
}
check('footer renders without throwing', footerError === null, footerError?.message)
check('footer is a button', footer?.type === 'button', footer?.type)
check('footer is a dialog trigger', footer?.props?.['aria-haspopup'] === 'dialog')
check('footer is collapsed by default', footer?.props?.['aria-expanded'] === 'false')
check('footer carries a tooltip title', typeof footer?.props?.title === 'string' && footer.props.title.length > 0)
check('footer is wide by default', footer?.props?.['data-wide'] === 'true')

const footerHtml = render(footer)
check('footer shows a wallet icon', collect(footer, (n) => n.type === 'svg').length > 0)
const footerBody = collect(footer, (n) => n.props?.className === 'dsur-entry__body')[0]
check('footer keeps icon, balance and today usage in one body', footer?.children?.length === 2 && footerBody !== undefined)
check('footer body has balance, separator and today usage',
  footerBody?.children?.map((n) => n.props?.className).join(' ') === 'dsur-entry__money dsur-entry__sep dsur-entry__meta')
check('footer scopes every class to dsur-', (() => {
  const classes = classNames(footer)
  return classes.length > 0 && classes.every((c) => c.startsWith('dsur-'))
})(), classNames(footer).join(' '))

console.log('\n--- footer collapsed (rail) ---')
let railError = null
let rail = null
try {
  rail = Footer({ wide: false })
} catch (error) {
  railError = error
}
check('rail renders without throwing', railError === null, railError?.message)
check('rail is narrow', rail?.props?.['data-wide'] === 'false')

console.log('\n--- overlay panel ---')
const Panel = byName('shell.overlay')[0].Component

let closedError = null
let closed = null
try {
  closed = Panel({})
} catch (error) {
  closedError = error
}
check('panel renders closed without throwing', closedError === null, closedError?.message)
check('panel renders nothing while closed', closed === null || closed === undefined, String(closed))

/* Force the shared store open. The Client half keeps its state in a module
   scope, so this is the only handle the smoke test has on it. */
console.log('\n--- panel open ---')
const entryEl = {
  getBoundingClientRect: () => ({ left: 8, right: 240, top: 700, bottom: 732, width: 232 }),
  parentElement: null,
  focus() {},
}
sidebarEntryElement = entryEl
let openError = null
let open = null
try {
  /* toggleEntry is driven by the real DOM event; emulate the minimum shape it
     reads, then re-render. `getBoundingClientRect` returns a fixed rect. */
  Footer({ wide: true }).props.onClick({ currentTarget: entryEl })
  await new Promise((resolve) => setTimeout(resolve, 25))
  const loadedFooterHtml = render(Footer({ wide: true }))
  check('footer reads a two-decimal balance and widely spaced today usage + cost inline',
    loadedFooterHtml.includes('¥40.62') &&
      loadedFooterHtml.includes('今日消耗 1.40亿  花费12.00元') &&
      !loadedFooterHtml.includes('¥40.6200'),
    loadedFooterHtml)
  open = Panel({})
} catch (error) {
  openError = error
}
/* The panel returns a Fragment: a scrim plus the dialog section. */
const dialog = collect(open, (n) => n.props?.role === 'dialog')[0]
const sidebarAnchorStyle = dialog?.props?.style
check('panel opens without throwing', openError === null, openError?.message)
check('panel renders a dialog', dialog !== undefined, dialog?.type)
check('panel is labelled', typeof dialog?.props?.['aria-labelledby'] === 'string', dialog?.props?.['aria-labelledby'])
check('panel positions itself', typeof dialog?.props?.style?.left === 'string' && typeof dialog?.props?.style?.bottom === 'string',
  `${dialog?.props?.style?.left} / ${dialog?.props?.style?.bottom}`)
check('panel is a fixed overlay', collect(open, (n) => n.props?.className === 'dsur-scrim').length === 1)

const openHtml = render(open)
check('panel scopes every class to dsur-', (() => {
  const classes = classNames(open)
  return classes.length > 0 && classes.every((c) => c.startsWith('dsur-'))
})(), classNames(open).join(' '))
check('panel offers a refresh control', collect(open, (n) => n.props?.title === '刷新' || n.props?.title === 'Refresh').length > 0)
check('panel offers a close control', collect(open, (n) => n.props?.title === '关闭' || n.props?.title === 'Close').length > 0)
const links = collect(open, (n) => n.type === 'a')
check('panel has a recharge link', links.some((n) => n.props?.href === 'https://platform.deepseek.com/top_up'))
check('panel drops the open usage page button', !links.some((n) => String(n.props?.href ?? '').includes('/usage')))
check('panel shows the renamed total and today cards', openHtml.includes('总消耗') && openHtml.includes('今日消耗'))
check('balance card shows two decimals and no four-decimal remainder',
  openHtml.includes('¥40.62') && openHtml.includes('¥8.00') && !openHtml.includes('40.6200'))
const settingLabel = collect(open, (n) => n.props?.className === 'dsur-setting')[0]
const settingToggle = collect(open, (n) => n.props?.id === 'dsur-composer-balance')[0]
check('balance card adds the composer footer toggle under the granted credit',
  settingLabel !== undefined &&
    settingLabel.children?.some((child) => child.props?.className === 'dsur-setting__text' && render(child) === '会话底部展示') &&
    settingToggle?.props?.type === 'checkbox' &&
    settingToggle?.props?.checked === false,
  settingLabel ? render(settingLabel) : 'missing')
check('panel groups rows by model for both periods', collect(open, (n) => n.props?.className === 'dsur-model').length === 5)
check('DeepSeek row shows cost and per-million average', openHtml.includes('≈¥20.50') && openHtml.includes('均价 ≈¥0.041/百万'), openHtml)
check('WorkBuddy rows show recorded credits', openHtml.includes('积分') && openHtml.includes('120.00') && openHtml.includes('30.00'))
check('Trae rows show the marked account-credit estimate', openHtml.includes('≈8,945.68') && openHtml.includes('估算'))
check('cost and credit estimates carry notes',
  openHtml.includes('官方牌价估算（含第三方渠道）') && openHtml.includes('按 Token 占比估算'))
const details = collect(open, (n) => n.type === 'details')
check('panel keeps detailed token breakdown collapsible for both total and today',
  openHtml.includes('用量明细') && details.length === 2, `${details.length} details`)
const todayDetails = details[1] ? render(details[1]) : ''
check('today details show input, output, cache, reasoning and steps',
  todayDetails.includes('输入') && todayDetails.includes('输出') && todayDetails.includes('缓存读取') &&
    todayDetails.includes('缓存命中率') && todayDetails.includes('缓存写入') &&
    todayDetails.includes('推理') && todayDetails.includes('步数') && todayDetails.includes('10'),
  todayDetails)
const bars = collect(open, (n) => n.props?.className === 'dsur-bar' || n.props?.className === 'dsur-bar empty')
check('trend renders 14 interactive bar buttons', bars.length === 14 && bars.every((n) => n.type === 'button'), bars.length)
const dayDetail = collect(open, (n) => n.props?.className === 'dsur-day')[0]
const dayDetailText = dayDetail ? render(dayDetail) : ''
check('trend day readout uses readable units and money/credits',
  dayDetailText.includes('1.40亿') && dayDetailText.includes('花费 ≈¥12.00') && dayDetailText.includes('积分 ≈1,819.14') && !dayDetailText.includes('140000000'),
  dayDetailText)

console.log('\n--- composer balance toggle ---')
const Dock = byName('conversation.composer.dock')[0].Component
check('composer balance is opt-in by default', Dock({}) === null)
settingToggle.props.onChange({ target: { checked: true } })
check('composer preference is persisted', stored.get('dsh-usage-radar.composer-balance') === '1',
  stored.get('dsh-usage-radar.composer-balance'))
const dock = Dock({})
const dockHtml = render(dock)
check('composer balance renders as a single two-decimal amount',
  dock?.props?.className === 'dsur-dock-balance' &&
    dock?.props?.['aria-haspopup'] === 'dialog' &&
    dockHtml === '¥40.62' &&
    String(dock?.props?.title).includes('¥40.62'),
  dockHtml)
const closeControl = collect(open, (n) => n.props?.title === '关闭')[0]
closeControl.props.onClick()
check('panel closes before testing the composer shortcut', Panel({}) === null)
const dockTarget = {
  getBoundingClientRect: () => ({ left: 529.625, right: 580.578, top: 874, bottom: 896, width: 50.953, height: 22 }),
  parentElement: null,
}
dock.props.onClick({ currentTarget: dockTarget })
const reopenedDialog = collect(Panel({}), (n) => n.props?.role === 'dialog')[0]
check('clicking the composer balance re-opens the overlay panel',
  reopenedDialog !== undefined)
check('composer balance reuses the sidebar panel position',
  reopenedDialog?.props?.style?.left === sidebarAnchorStyle?.left &&
    reopenedDialog?.props?.style?.bottom === sidebarAnchorStyle?.bottom,
  `${reopenedDialog?.props?.style?.left} / ${reopenedDialog?.props?.style?.bottom}`)
check('composer balance reflects the open state',
  Dock({})?.props?.['aria-expanded'] === 'true')
settingToggle.props.onChange({ target: { checked: false } })
check('unchecking hides the composer balance and persists the choice',
  Dock({}) === null && stored.get('dsh-usage-radar.composer-balance') === '0')

console.log('\n--- per-turn tail ---')
const TurnCostTail = byName('conversation.chat.turnTail')[0].Component
check('turn tail ignores an invalid turn range', TurnCostTail({ sessionId: 'sess-test', turn: {} }) === null)

async function mountWithHooks(Component, props) {
  const ctx = { slots: [], cursor: 0, pending: [], tree: null, rerender: null }
  const renderNow = () => {
    ctx.cursor = 0
    ctx.pending = []
    const previous = hookCtx
    hookCtx = ctx
    try {
      ctx.tree = Component(props)
    } finally {
      hookCtx = previous
    }
    const pending = ctx.pending
    ctx.pending = []
    for (const run of pending) run()
    return ctx.tree
  }
  ctx.rerender = renderNow
  renderNow()
  await new Promise((resolve) => setTimeout(resolve, 10))
  return {
    get tree() { return ctx.tree },
    unmount() {
      for (const slot of ctx.slots) {
        if (typeof slot?.cleanup === 'function') slot.cleanup()
        if (slot !== null && typeof slot === 'object') slot.cleanup = null
      }
    },
  }
}

const turnProps = { sessionId: 'sess-test', turn: { start: { seq: 10 }, end: { seq: 20 } } }
const firstTurn = await mountWithHooks(TurnCostTail, turnProps)
const firstTurnHtml = render(firstTurn.tree)
check('turn tail renders the estimate row',
  firstTurn.tree?.props?.className === 'dsur-turn' &&
    firstTurnHtml.includes('本轮预估') &&
    firstTurnHtml.includes('本轮预估  消耗1247.90万tok  花费¥4.84元') &&
    firstTurnHtml.includes('  花费175.65积分(WorkBuddy)') &&
    firstTurnHtml.includes('  花费≈21.42积分(Trae)'),
  firstTurnHtml)
check('turn tail includes reported WorkBuddy credits with provider name',
  firstTurnHtml.includes('花费175.65积分(WorkBuddy)'), firstTurnHtml)
check('turn tail adds the Trae credit estimate for a third-party turn group',
  firstTurnHtml.includes('积分(Trae)') && firstTurnHtml.includes('花费≈'), firstTurnHtml)
check('turn tail exposes exact token count in its tooltip',
  String(firstTurn.tree?.props?.title).includes('12,478,998'), firstTurn.tree?.props?.title)
check('turn tail asks the Host with session and seq range',
  turnFetches.length === 1 &&
    turnFetches[0].includes('sessionId=sess-test') &&
    turnFetches[0].includes('start=10') &&
    turnFetches[0].includes('end=20'),
  turnFetches.join(', '))

const cachedTurn = await mountWithHooks(TurnCostTail, turnProps)
check('turn tail reuses the cached completed-turn estimate',
  turnFetches.length === 1 && render(cachedTurn.tree) === firstTurnHtml)

const missingCreditProps = { sessionId: 'sess-test', turn: { start: { seq: 40 }, end: { seq: 45 } } }
const missingCredit = await mountWithHooks(TurnCostTail, missingCreditProps)
const missingHtml = render(missingCredit.tree)
check('turn tail names unreported third-party credits instead of inventing a number',
  missingHtml.includes('  积分未记账(WorkBuddy)') && !missingHtml.includes('积分(Trae)'), missingHtml)
firstTurn.unmount()
cachedTurn.unmount()
missingCredit.unmount()

console.log('\n--- auto refresh behaviour ---')
const autoCloseControl = collect(Panel({}), (n) => n.props?.title === '关闭')[0]
autoCloseControl?.props?.onClick()
check('panel is closed before the background refresh checks', Panel({}) === null)
await new Promise((resolve) => setTimeout(resolve, 25))

const realNow = Date.now
let clockOffset = 0
Date.now = () => realNow() + clockOffset
try {
  const beforeAuto = { ...routeFetches }
  summaryBody.byDay[13].totalTokens = 150_000_000
  summaryBody.byDay[13].costCny = 13.37
  balanceBody.wallets[0].balance = '77.77'
  balanceBody.normal[0].balance = '77.77'

  clockOffset = 5_001
  if (typeof refreshTimer?.fn === 'function') await refreshTimer.fn()
  await new Promise((resolve) => setTimeout(resolve, 25))
  check('timer refreshes both summary and balance without opening the panel',
    routeFetches.summary === beforeAuto.summary + 1 && routeFetches.balance === beforeAuto.balance + 1,
    `${routeFetches.summary - beforeAuto.summary} summary / ${routeFetches.balance - beforeAuto.balance} balance`)
  const autoFooter = render(Footer({ wide: true }))
  check('closed footer shows updated balance, today usage and cost from the timer',
    autoFooter.includes('¥77.77') && autoFooter.includes('今日消耗 1.50亿  花费13.37元'), autoFooter)

  const afterFirstTick = { ...routeFetches }
  if (typeof refreshTimer?.fn === 'function') await refreshTimer.fn()
  await new Promise((resolve) => setTimeout(resolve, 25))
  check('every tick polls again even when the previous snapshot is still fresh',
    routeFetches.summary === afterFirstTick.summary + 1 && routeFetches.balance === afterFirstTick.balance + 1)

  const afterFreshTick = { ...routeFetches }
  summaryBody.byDay[13].totalTokens = 170_000_000
  summaryBody.byDay[13].costCny = 15.67
  balanceBody.wallets[0].balance = '66.66'
  balanceBody.normal[0].balance = '66.66'
  clockOffset = 30_000
  document.visibilityState = 'hidden'
  if (typeof refreshTimer?.fn === 'function') await refreshTimer.fn()
  await new Promise((resolve) => setTimeout(resolve, 25))
  const hiddenFooter = render(Footer({ wide: true }))
  check('hidden pages keep polling and update the closed footer',
    routeFetches.summary === afterFreshTick.summary + 1 && routeFetches.balance === afterFreshTick.balance + 1 &&
      hiddenFooter.includes('¥66.66') && hiddenFooter.includes('今日消耗 1.70亿  花费15.67元'),
    hiddenFooter)

  const afterHiddenTick = { ...routeFetches }
  summaryBody.byDay[13].totalTokens = 160_000_000
  summaryBody.byDay[13].costCny = 14.56
  balanceBody.wallets[0].balance = '55.55'
  balanceBody.normal[0].balance = '55.55'
  document.visibilityState = 'visible'
  for (const listener of documentListeners.get('visibilitychange') ?? []) listener()
  await new Promise((resolve) => setTimeout(resolve, 25))
  const resumedFooter = render(Footer({ wide: true }))
  check('becoming visible refreshes immediately without waiting for the next tick',
    routeFetches.summary === afterHiddenTick.summary + 1 && routeFetches.balance === afterHiddenTick.balance + 1 &&
      resumedFooter.includes('¥55.55') && resumedFooter.includes('今日消耗 1.60亿  花费14.56元'),
    resumedFooter)
} finally {
  Date.now = realNow
  document.visibilityState = 'visible'
}

console.log('\n--- disposal ---')
for (const { label, dispose } of effects) {
  if (typeof dispose === 'function') dispose()
  console.log('  disposed:', label)
}
check('stylesheet removed on disposal', styleNode?.removed === true)
check('locale listener released', localeListener === null)
check('background refresh timer cleared on disposal', intervals.size === 0)
check('focus, pageshow and visibility listeners released on disposal',
  (windowListeners.get('focus')?.size ?? 0) === 0 && (windowListeners.get('pageshow')?.size ?? 0) === 0 &&
    (documentListeners.get('visibilitychange')?.size ?? 0) === 0)

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`}`)
process.exit(failures === 0 ? 0 : 1)
