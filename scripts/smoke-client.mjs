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
check('panel links to the usage page', collect(open, (n) => typeof n.props?.href === 'string' && n.props.href.includes('deepseek.com')).length > 0)

console.log('\n--- disposal ---')
for (const { label, dispose } of effects) {
  if (typeof dispose === 'function') dispose()
  console.log('  disposed:', label)
}
check('locale listener released', localeListener === null)

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`}`)
process.exit(failures === 0 ? 0 : 1)
