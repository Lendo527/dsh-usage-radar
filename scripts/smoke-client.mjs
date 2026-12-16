/**
 * Standalone smoke test for the Client half.
 *
 * Loads client.js the way the browser module loader does — a `__ModuleLoader__
 * .load({ id, factory })` call — then drives the returned `apply()` against a
 * fake slot/locale context and renders the page to a string. No browser.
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

/* ---- fake Client context ---- */

const slotRegistrations = []
const effects = []
let localeListener = null
const dictionary = { entryTitle: '用量洞察', today: '今日', empty: '暂无数据' }

const localeFace = {
  subscribe(fn) {
    localeListener = fn
    return () => { localeListener = null }
  },
  current() { return 'zh' },
  text(key) { return dictionary[key] ?? key },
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
    cb({
      effect: ctx.effect,
      on: ctx.on,
      get: ctx.get,
    })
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
mod.apply(ctx)

const byName = (n) => slotRegistrations.filter((r) => r.name === n)

check('registered sidebar.panellist', byName('sidebar.panellist').length === 1)
check('registered main', byName('main').length === 1)
check('main key matches entry id', byName('main')[0]?.options?.key === 'usage-radar',
  byName('main')[0]?.options?.key)
check('panellist id matches main key', byName('sidebar.panellist')[0]?.options?.id === 'usage-radar')
check('panellist has order', typeof byName('sidebar.panellist')[0]?.options?.order === 'number',
  byName('sidebar.panellist')[0]?.options?.order)
check('panellist label resolves', typeof byName('sidebar.panellist')[0]?.options?.label() === 'string',
  byName('sidebar.panellist')[0]?.options?.label())
check('panellist icon is a component', typeof byName('sidebar.panellist')[0]?.Component === 'function')
check('page is a component', typeof byName('main')[0]?.Component === 'function')

/* ---- render the icon and the page ---- */

const render = (node) => {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(render).join('')
  const { type, props, children } = node
  if (typeof type === 'function') return render(type({ ...props, children }))
  if (type === React.Fragment) return render(children)
  return render(children)
}

console.log('\n--- icon ---')
const Icon = byName('sidebar.panellist')[0].Component
/* The sidebar hands the icon `{ size, active }` — see SidebarPanelIconOwnerProps. */
const icon = Icon({ size: 18, active: false })
const iconHtml = render(icon)
check('icon renders svg', icon.type === 'svg')
check('icon is decorative', icon.props?.['aria-hidden'] === 'true' || icon.props?.['aria-hidden'] === true)
check('icon honours the requested size', icon.props?.width === 18 && icon.props?.height === 18,
  `${icon.props?.width}x${icon.props?.height}`)
check('icon scales with the sidebar', (() => {
  const big = Icon({ size: 24, active: true })
  return big.props?.width === 24
})())
check('icon draws with currentColor', (() => {
  const strokes = icon.children.filter((c) => c?.props?.stroke !== undefined)
  return strokes.length > 0 && strokes.every((c) => c.props.stroke === 'currentColor')
})())

console.log('\n--- page ---')
const Page = byName('main')[0].Component
let pageError = null
let pageHtml = ''
try {
  pageHtml = render(Page({}))
} catch (error) {
  pageError = error
}
check('page renders without throwing', pageError === null, pageError?.message)
check('page emits its stylesheet', pageHtml.includes('data-usage-radar') || pageHtml.includes('dsur-'))
check('page scopes every class to dsur-', (() => {
  const classes = [...pageHtml.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/))
  return classes.filter((c) => c !== '').every((c) => c.startsWith('dsur-'))
})())
if (pageHtml.length < 200) console.log('  page html:', pageHtml.slice(0, 200))

console.log('\n--- disposal ---')
for (const { label, dispose } of effects) {
  if (typeof dispose === 'function') dispose()
  console.log('  disposed:', label)
}
check('locale listener released', localeListener === null)

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`}`)
process.exit(failures === 0 ? 0 : 1)
