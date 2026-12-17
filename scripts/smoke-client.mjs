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

globalThis.window = {
  __ModuleLoader__: {
    load({ id, factory: make }) {
      registered.push(id)
      factory = make
    },
  },
  addEventListener() {},
  removeEventListener() {},
  setTimeout() { return 0 },
  clearTimeout() {},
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

/* A React stand-in: enough of createElement to build and render a tree. */
const React = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children: children.flat() }
  },
  Fragment: Symbol('Fragment'),
  useEffect() {},
  useState(initial) {
    return [typeof initial === 'function' ? initial() : initial, () => {}]
  },
  useMemo(fn) { return fn() },
  useRef(value) { return { current: value } },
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
globalThis.fetch = async (url) => {
  const path = String(url)
  let body = null
  if (path === '/plugins/usage-radar/summary') body = summaryBody
  else if (path === '/plugins/usage-radar/balance') body = balanceBody
  else if (path === '/plugins/dsh-connect-trae/usage') body = { credits: { total: 9000, consumed: 8945.68, available: 54.32 } }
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
globalThis.document = {
  getElementById() { return null },
  createElement() {
    styleNode = { id: '', textContent: '', removed: false, remove() { this.removed = true } }
    return styleNode
  },
  head: { appendChild() {} },
}
mod.apply(ctx)

const byName = (n) => slotRegistrations.filter((r) => r.name === n)

/* The reference plugin pins its entry to the sidebar footer and floats the
   panel over the shell. The page slot is deliberately NOT used: an extra
   sidebar.panellist row is the bug this rewrite fixes. */
check('registered sidebar.footer.action', byName('sidebar.footer.action').length === 1)
check('registered shell.overlay', byName('shell.overlay').length === 1)
check('did NOT register sidebar.panellist', byName('sidebar.panellist').length === 0)
check('did NOT register a main page', byName('main').length === 0)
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
let openError = null
let open = null
try {
  /* toggleEntry is driven by the real DOM event; emulate the minimum shape it
     reads, then re-render. `getBoundingClientRect` returns a fixed rect. */
  const entryEl = {
    getBoundingClientRect: () => ({ left: 8, right: 240, top: 700, bottom: 732, width: 232 }),
    parentElement: null,
    focus() {},
  }
  Footer({ wide: true }).props.onClick({ currentTarget: entryEl })
  await new Promise((resolve) => setTimeout(resolve, 25))
  const loadedFooterHtml = render(Footer({ wide: true }))
  check('footer reads balance and today usage inline',
    loadedFooterHtml.includes('¥40.62') && loadedFooterHtml.includes('今日') && loadedFooterHtml.includes('1.40亿'),
    loadedFooterHtml)
  open = Panel({})
} catch (error) {
  openError = error
}
/* The panel returns a Fragment: a scrim plus the dialog section. */
const dialog = collect(open, (n) => n.props?.role === 'dialog')[0]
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
check('panel groups rows by model for both periods', collect(open, (n) => n.props?.className === 'dsur-model').length === 5)
check('DeepSeek row shows cost and per-million average', openHtml.includes('≈¥20.50') && openHtml.includes('均价 ≈¥0.041/百万'), openHtml)
check('WorkBuddy rows show recorded credits', openHtml.includes('积分') && openHtml.includes('120.00') && openHtml.includes('30.00'))
check('Trae rows show the marked account-credit estimate', openHtml.includes('≈8,945.68') && openHtml.includes('估算'))
check('cost and credit estimates carry notes', openHtml.includes('官方牌价估算') && openHtml.includes('按 Token 占比估算'))
check('panel keeps detailed token breakdown collapsible', openHtml.includes('用量明细') && collect(open, (n) => n.type === 'details').length === 1)
const bars = collect(open, (n) => n.props?.className === 'dsur-bar' || n.props?.className === 'dsur-bar empty')
check('trend renders 14 interactive bar buttons', bars.length === 14 && bars.every((n) => n.type === 'button'), bars.length)
const dayDetail = collect(open, (n) => n.props?.className === 'dsur-day')[0]
const dayDetailText = dayDetail ? render(dayDetail) : ''
check('trend day readout uses readable units and money/credits',
  dayDetailText.includes('1.40亿') && dayDetailText.includes('花费 ≈¥12.00') && dayDetailText.includes('积分 ≈1,819.14') && !dayDetailText.includes('140000000'),
  dayDetailText)

console.log('\n--- disposal ---')
for (const { label, dispose } of effects) {
  if (typeof dispose === 'function') dispose()
  console.log('  disposed:', label)
}
check('stylesheet removed on disposal', styleNode?.removed === true)
check('locale listener released', localeListener === null)

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`}`)
process.exit(failures === 0 ? 0 : 1)
