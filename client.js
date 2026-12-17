/**
 * Usage radar — Client half.
 *
 * Two slots, exactly like the reference balance widget:
 *   - `sidebar.footer.action` renders the compact entry pinned to the bottom of
 *     the sidebar: wallet icon, current balance, today's token count.
 *   - `shell.overlay` renders the floating panel the entry opens.
 *
 * The Client exposes no global style service, so the stylesheet is appended to
 * `document.head` from an effect and removed on disposal.
 */
window.__ModuleLoader__.load({
  id: 'dsh-usage-radar',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    const NS = 'usage-radar'
    const SUMMARY_ROUTE = '/plugins/usage-radar/summary'
    const BALANCE_ROUTE = '/plugins/usage-radar/balance'
    const USAGE_PAGE = 'https://platform.deepseek.com/usage'
    const CHART_DAYS = 14
    const STALE_MS = 30_000
    const PANEL_ID = 'usage-radar-panel'
    const PANEL_TITLE_ID = 'usage-radar-panel-title'
    const STYLE_ID = 'dsh-usage-radar-style'

    /* ------------------------------------------------------------------ *
     * Copy
     * ------------------------------------------------------------------ */

    const DICTS = {
      en: {
        entryTitle: 'Usage radar',
        title: 'Usage radar',
        subtitle: 'Token usage across every session, and the account balance.',
        refresh: 'Refresh',
        refreshing: 'Reading…',
        updated: 'Updated {time}',
        close: 'Close',
        loading: 'Reading…',
        failed: 'Read failed',
        stale: ' · stale',
        balance: 'Account balance',
        balanceSignedOut: 'Not signed in — sign in to read the balance.',
        balanceUnavailable: 'Balance service unavailable in this build.',
        balanceFailed: 'Balance read failed.',
        balanceBonus: 'Granted credit',
        balanceNormal: 'Balance',
        openUsage: 'Open usage page',
        totalTokens: 'Total tokens',
        inputTokens: 'Input',
        outputTokens: 'Output',
        cacheRead: 'Cache read',
        cacheHitRate: 'Cache hit rate',
        sessions: 'Sessions',
        lastActivity: 'Last activity',
        today: 'Today',
        last7: 'Last 7 days',
        last30: 'Last 30 days',
        trend: 'Daily total, last {days} days',
        byModel: 'By model',
        model: 'Model',
        share: 'Share',
        noData: 'No usage recorded yet.',
        loadFailed: 'Could not read usage: {message}',
        events: '{count} steps',
        empty: 'Run a turn and this panel fills in.',
      },
      zh: {
        entryTitle: '用量雷达',
        title: '用量雷达',
        subtitle: '汇总全部会话的 Token 用量与账户余额。',
        refresh: '刷新',
        refreshing: '读取中…',
        updated: '更新于 {time}',
        close: '关闭',
        loading: '读取中…',
        failed: '读取失败',
        stale: ' · 数据已过期',
        balance: '账户余额',
        balanceSignedOut: '未登录——登录后即可显示余额。',
        balanceUnavailable: '当前版本没有提供余额服务。',
        balanceFailed: '余额读取失败。',
        balanceBonus: '赠送额度',
        balanceNormal: '余额',
        openUsage: '打开用量页',
        totalTokens: '总 Token',
        inputTokens: '输入',
        outputTokens: '输出',
        cacheRead: '缓存读取',
        cacheHitRate: '缓存命中率',
        sessions: '会话数',
        lastActivity: '最近活动',
        today: '今日',
        last7: '近 7 天',
        last30: '近 30 天',
        trend: '近 {days} 天每日总量',
        byModel: '按模型',
        model: '模型',
        share: '占比',
        noData: '还没有记录到用量。',
        loadFailed: '读取用量失败：{message}',
        events: '{count} 步',
        empty: '跑一轮对话，这里就会有数据。',
      },
    }

    let localeFace = null
    let activeLocale = 'en'
    const localeListeners = new Set()

    function localeId(value) {
      return String(value ?? '').trim().toLowerCase().split(/[-_]/)[0]
    }

    function resolveLocale() {
      const snapshot = localeFace?.getSnapshot?.() ?? localeFace?.getLocale?.()
      const browser = typeof navigator === 'undefined' ? '' : navigator.languages?.[0] || navigator.language
      return localeId(snapshot?.active) || localeId(browser) || 'en'
    }

    function notifyLocale() {
      activeLocale = resolveLocale()
      for (const listener of localeListeners) listener()
    }

    function t(key, params) {
      const dict = DICTS[activeLocale] ?? DICTS.en
      const template = dict[key] ?? DICTS.en[key] ?? key
      if (params === undefined) return template
      return template.replace(/\{(\w+)\}/g, (whole, name) => (params[name] === undefined ? whole : String(params[name])))
    }

    /* ------------------------------------------------------------------ *
     * Formatting
     * ------------------------------------------------------------------ */

    function compact(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      const abs = Math.abs(value)
      if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`
      if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
      if (abs >= 1e4) return `${(value / 1e3).toFixed(1)}K`
      return value.toLocaleString('en-US')
    }

    function exact(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('en-US') : '—'
    }

    function percent(part, whole) {
      if (typeof part !== 'number' || typeof whole !== 'number' || whole <= 0) return '—'
      return `${((part / whole) * 100).toFixed(1)}%`
    }

    function localDay(ms) {
      const date = new Date(ms)
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')
      return `${date.getFullYear()}-${month}-${day}`
    }

    function clockText(iso) {
      if (typeof iso !== 'number' && typeof iso !== 'string') return '—'
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return '—'
      return date.toLocaleTimeString(activeLocale === 'zh' ? 'zh-CN' : 'en-US', {
        hour: '2-digit',
        minute: '2-digit',
      })
    }

    function dayText(ms) {
      if (typeof ms !== 'number' || ms <= 0) return '—'
      return new Date(ms).toLocaleString(activeLocale === 'zh' ? 'zh-CN' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    }

    function money(amount, currency) {
      const symbol = currency === 'CNY' ? '¥' : currency === 'USD' ? '$' : ''
      const numeric = typeof amount === 'number' ? amount : Number(amount)
      if (!Number.isFinite(numeric)) return `${symbol}—`
      const fixed = Math.abs(numeric) >= 100 ? numeric.toFixed(2) : numeric.toFixed(4)
      return `${symbol}${fixed}`
    }

    function mainWallet(balance) {
      if (!balance || balance.ok !== true) return null
      const normal = Array.isArray(balance.normal) ? balance.normal : null
      if (normal && normal.length > 0) return normal[0]
      const wallets = Array.isArray(balance.wallets) ? balance.wallets : []
      const first = wallets.find((wallet) => wallet.kind !== 'bonus')
      return first ?? wallets[0] ?? null
    }

    /* ------------------------------------------------------------------ *
     * Data
     * ------------------------------------------------------------------ */

    async function readJson(url) {
      const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return await response.json()
    }

    /* ------------------------------------------------------------------ *
     * Shared store — the footer entry and the overlay panel are two slots,
     * so they cannot share React state through a parent.
     * ------------------------------------------------------------------ */

    let clientCtx = null
    let state = {
      open: false,
      wide: true,
      anchor: null,
      status: 'idle',
      summary: null,
      summaryError: null,
      balance: null,
      balanceError: null,
      updatedAt: 0,
    }
    const listeners = new Set()

    function setState(patch) {
      state = { ...state, ...patch }
      for (const listener of [...listeners]) listener()
    }

    function subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }

    const getState = () => state

    let inflight = null

    function load(force) {
      if (inflight !== null && force !== true) return inflight
      setState({ status: 'loading' })
      inflight = Promise.allSettled([readJson(SUMMARY_ROUTE), readJson(BALANCE_ROUTE)])
        .then(([summary, balance]) => {
          const patch = { status: 'ready', updatedAt: Date.now() }
          if (summary.status === 'fulfilled' && summary.value?.ok === true) {
            patch.summary = summary.value
            patch.summaryError = null
          } else {
            const reason =
              summary.status === 'rejected' ? summary.reason : new Error(summary.value?.message ?? 'unknown')
            patch.summaryError = String(reason?.message ?? reason)
          }
          if (balance.status === 'fulfilled') {
            patch.balance = balance.value
            patch.balanceError = null
          } else {
            patch.balanceError = String(balance.reason?.message ?? balance.reason)
          }
          setState(patch)
        })
        .finally(() => {
          inflight = null
        })
      return inflight
    }

    function toggleEntry(event, wide) {
      const rect = event.currentTarget.getBoundingClientRect()
      /* The entry is content-sized, so hang the panel off the sidebar column it
         sits in. Only ancestors that still look like a sidebar count: a
         full-width shell row would push the panel off-screen. */
      let columnRight = rect.right
      let node = event.currentTarget.parentElement
      for (let depth = 0; node && depth < 8; depth += 1) {
        const bounds = node.getBoundingClientRect()
        if (bounds.width > 520) break
        if (bounds.right > columnRight + 16) {
          columnRight = bounds.right
          break
        }
        node = node.parentElement
      }
      const next = !state.open
      setState({
        open: next,
        wide,
        anchor: next
          ? { left: rect.left, right: columnRight, top: rect.top, bottom: rect.bottom, width: rect.width }
          : state.anchor,
      })
      if (next) load(Date.now() - state.updatedAt > STALE_MS)
    }

    const nativeSyncExternalStore = React.useSyncExternalStore

    function useSyncExternalStoreFallback(subscribeToStore, getSnapshot) {
      const [value, setValue] = useState(getSnapshot)
      useEffect(() => {
        const check = () => setValue(getSnapshot())
        check()
        return subscribeToStore(check)
      }, [subscribeToStore, getSnapshot])
      return value
    }

    const useStore =
      typeof nativeSyncExternalStore === 'function' ? nativeSyncExternalStore : useSyncExternalStoreFallback

    function useSnapshot() {
      return useStore(subscribe, getState)
    }

    function useLocale() {
      const [, force] = useState(0)
      useEffect(() => {
        const listener = () => force((value) => value + 1)
        localeListeners.add(listener)
        return () => {
          localeListeners.delete(listener)
        }
      }, [])
    }

    /* ------------------------------------------------------------------ *
     * Styles
     * ------------------------------------------------------------------ */

    const CSS = `
.dsur-entry{flex:0 1 auto;display:flex;align-items:center;gap:8px;min-width:0;max-width:100%;box-sizing:border-box;margin-top:4px;padding:4px 8px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:background-color .12s ease,color .12s ease}
.dsur-entry:hover{background:var(--dsw-alias-bg-skeleton)}
.dsur-entry[data-wide="false"]{width:32px;height:32px;padding:0;justify-content:center;position:relative}
.dsur-entry__icon{flex:none;display:inline-flex;align-items:center;color:var(--dsw-alias-label-secondary)}
.dsur-entry:hover .dsur-entry__icon{color:var(--dsw-alias-label-primary)}
.dsur-entry__body{display:flex;flex-direction:column;min-width:0;line-height:1.3}
.dsur-entry__money{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsur-entry__meta{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsur-entry__dot{position:absolute;top:1px;right:1px;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-chart-messages);box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1)}
.dsur-entry__dot[data-state="error"]{background:var(--dsw-alias-state-error-primary)}
.dsur-entry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsur-scrim{position:fixed;inset:0;z-index:998;background:transparent}
.dsur-panel{position:fixed;z-index:999;box-sizing:border-box;display:flex;flex-direction:column;width:336px;max-width:calc(100vw - 24px);border-radius:14px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);box-shadow:0 18px 48px rgba(0,0,0,.32);color:var(--dsw-alias-label-primary);font:inherit;overflow:hidden}
.dsur-panel:focus{outline:none}
.dsur-panel:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsur-panel__head{display:flex;align-items:center;gap:6px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.dsur-panel__title{margin:0;font-size:13px;font-weight:600;flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsur-panel__time{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap;flex:none}
.dsur-panel__body{overflow-y:auto;overflow-x:hidden;padding:12px;display:flex;flex-direction:column;gap:12px;min-height:0}
.dsur-iconbtn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dsur-iconbtn:hover{background:var(--dsw-alias-bg-skeleton);color:var(--dsw-alias-label-primary)}
.dsur-iconbtn[data-busy="true"]{opacity:.5;pointer-events:none}
.dsur-iconbtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsur-card{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);padding:10px 12px}
.dsur-card-title{margin:0 0 8px;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}
.dsur-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:8px}
.dsur-stat{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsur-stat-label{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsur-stat-value{font-size:14px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsur-stat-note{font-size:10px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsur-wallets{display:flex;flex-direction:column;gap:6px}
.dsur-wallet{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px}
.dsur-wallet.bonus{border-style:dashed}
.dsur-wallet-label{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dsur-wallet-value{font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
.dsur-wallet.bonus .dsur-wallet-value{color:var(--dsw-alias-state-success-primary)}
.dsur-notice{font-size:11px;color:var(--dsw-alias-label-secondary);word-break:break-word}
.dsur-notice.error{color:var(--dsw-alias-state-error-primary)}
.dsur-chart{display:flex;align-items:flex-end;gap:2px;height:56px;padding-top:4px}
.dsur-bar{flex:1 1 0;min-width:0;border-radius:2px 2px 0 0;background:var(--dsw-alias-brand-primary);opacity:.85}
.dsur-bar:hover{opacity:1}
.dsur-bar.empty{background:var(--dsw-alias-border-l1);opacity:1}
.dsur-axis{display:flex;justify-content:space-between;gap:8px;margin-top:4px;font-size:10px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsur-table{width:100%;border-collapse:collapse;font-size:11px}
.dsur-table th{text-align:left;font-weight:500;color:var(--dsw-alias-label-secondary);padding:2px 4px;border-bottom:1px solid var(--dsw-alias-border-l1);white-space:nowrap}
.dsur-table td{padding:4px;border-bottom:1px solid var(--dsw-alias-border-l1);font-variant-numeric:tabular-nums}
.dsur-table tr:last-child td{border-bottom:0}
.dsur-table td.num,.dsur-table th.num{text-align:right}
.dsur-model-name{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:120px}
.dsur-provider{font-size:10px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:120px}
.dsur-track{height:4px;border-radius:2px;background:var(--dsw-alias-border-l1);overflow:hidden}
.dsur-track > i{display:block;height:100%;border-radius:2px;background:var(--dsw-alias-brand-primary)}
.dsur-skeleton{height:64px;border-radius:8px;border:1px solid color-mix(in srgb, currentColor 14%, transparent);background:color-mix(in srgb, currentColor 7%, transparent);animation:dsur-pulse 1.4s ease-in-out infinite}
@keyframes dsur-pulse{0%,100%{opacity:.35}50%{opacity:1}}
@media (prefers-reduced-motion:reduce){.dsur-skeleton{animation:none}}
.dsur-cta{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:11px;text-decoration:none;white-space:nowrap;cursor:pointer}
.dsur-cta:hover{border-color:var(--dsw-alias-border-l2)}
`

    function installStyles() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.getElementById(STYLE_ID)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    /* ------------------------------------------------------------------ *
     * Icons
     * ------------------------------------------------------------------ */

    function Svg({ size = 16, children, ...rest }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          'aria-hidden': 'true',
          style: { display: 'block' },
          ...rest,
        },
        children,
      )
    }

    function WalletIcon({ size = 16 }) {
      return h(
        Svg,
        { size },
        h('path', {
          d: 'M3 8.5A2.5 2.5 0 0 1 5.5 6H18a2 2 0 0 1 2 2v1',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
        }),
        h('path', {
          d: 'M3 8.5V17a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
        }),
        h('path', {
          d: 'M21 9v5h-4.2a2.5 2.5 0 0 1 0-5H21Z',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinejoin: 'round',
        }),
      )
    }

    function RefreshIcon() {
      return h(
        Svg,
        null,
        h('path', {
          d: 'M20 12a8 8 0 1 1-2.34-5.66',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
        }),
        h('path', { d: 'M20 4v4h-4', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function CloseIcon() {
      return h(
        Svg,
        null,
        h('path', { d: 'M6 6l12 12M18 6L6 18', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' }),
      )
    }

    /* ------------------------------------------------------------------ *
     * Footer entry
     * ------------------------------------------------------------------ */

    function FooterAction(props) {
      useLocale()
      const snapshot = useSnapshot()
      const wide = props?.wide !== false
      const balance = snapshot.balance
      const wallet = mainWallet(balance)
      /* The Host payload carries `byDay` rows, not a ready-made `today` field. */
      const todayKey = localDay(Date.now())
      const todayRow = Array.isArray(snapshot.summary?.byDay)
        ? snapshot.summary.byDay.find((entry) => entry.day === todayKey)
        : undefined
      const todayTokens = todayRow?.totalTokens ?? 0

      const moneyText = wallet
        ? money(wallet.balance, wallet.currency)
        : balance?.ok === false && balance.reason === 'signed-out'
          ? t('balanceSignedOut').split('—')[0].trim()
          : snapshot.status === 'loading' || snapshot.status === 'idle'
            ? t('loading')
            : '—'
      const metaText = snapshot.summary
        ? `${t('today')} ${compact(todayTokens)}`
        : snapshot.status === 'loading'
          ? t('loading')
          : snapshot.summaryError
            ? t('failed')
            : '—'
      const dotState = snapshot.summaryError || balance?.ok === false ? 'error' : 'ok'

      const title = [
        t('entryTitle'),
        wallet ? `${t('balance')} ${money(wallet.balance, wallet.currency)}` : null,
        snapshot.summary ? `${t('totalTokens')} ${exact(snapshot.summary.totals?.totalTokens ?? 0)}` : null,
      ]
        .filter(Boolean)
        .join('\n')

      return h(
        'button',
        {
          type: 'button',
          className: 'dsur-entry',
          'data-wide': wide ? 'true' : 'false',
          title,
          'aria-label': `${t('entryTitle')} ${moneyText} ${metaText}`,
          'aria-haspopup': 'dialog',
          'aria-controls': PANEL_ID,
          'aria-expanded': snapshot.open ? 'true' : 'false',
          onClick: (event) => toggleEntry(event, wide),
        },
        h('span', { className: 'dsur-entry__icon' }, h(WalletIcon, { size: wide ? 16 : 18 })),
        wide
          ? h(
              'span',
              { className: 'dsur-entry__body' },
              h('span', { className: 'dsur-entry__money' }, moneyText),
              h('span', { className: 'dsur-entry__meta' }, metaText),
            )
          : todayTokens > 0 || dotState === 'error'
            ? h('span', { className: 'dsur-entry__dot', 'data-state': dotState })
            : null,
      )
    }

    /* ------------------------------------------------------------------ *
     * Panel pieces
     * ------------------------------------------------------------------ */

    function Stat({ label, value, note }) {
      return h(
        'div',
        { className: 'dsur-stat' },
        h('div', { className: 'dsur-stat-label', title: label }, label),
        h('div', { className: 'dsur-stat-value', title: note }, value),
        note ? h('div', { className: 'dsur-stat-note' }, note) : null,
      )
    }

    function BalanceCard({ balance }) {
      let body

      if (!balance) {
        body = h('div', { className: 'dsur-skeleton' })
      } else if (balance.ok === true) {
        const wallets = Array.isArray(balance.wallets) ? balance.wallets : []
        const normalCount = Array.isArray(balance.normal) ? balance.normal.length : wallets.length
        const isBonus = (wallet, index) => (wallet.kind === undefined ? index >= normalCount : wallet.kind === 'bonus')
        body =
          wallets.length === 0
            ? h('div', { className: 'dsur-notice' }, t('balanceFailed'))
            : h(
                'div',
                { className: 'dsur-wallets' },
                wallets.map((wallet, index) =>
                  h(
                    'div',
                    {
                      key: `${wallet.kind ?? 'x'}-${wallet.currency ?? 'x'}-${index}`,
                      className: isBonus(wallet, index) ? 'dsur-wallet bonus' : 'dsur-wallet',
                    },
                    h('span', { className: 'dsur-wallet-label' }, isBonus(wallet, index) ? t('balanceBonus') : t('balanceNormal')),
                    h('span', { className: 'dsur-wallet-value' }, money(wallet.balance, wallet.currency)),
                  ),
                ),
              )
      } else {
        const reason = balance.reason
        const text =
          reason === 'signed-out'
            ? t('balanceSignedOut')
            : reason === 'unavailable'
              ? t('balanceUnavailable')
              : t('balanceFailed')
        body = h('div', { className: 'dsur-notice error' }, text)
      }

      return h('section', { className: 'dsur-card' }, h('h2', { className: 'dsur-card-title' }, t('balance')), body)
    }

    function TrendCard({ days }) {
      const byDay = new Map((Array.isArray(days) ? days : []).map((entry) => [entry.day, entry]))
      const series = []
      const now = new Date()
      for (let offset = CHART_DAYS - 1; offset >= 0; offset -= 1) {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
        const key = localDay(date.getTime())
        const entry = byDay.get(key)
        series.push({ key, total: entry?.totalTokens ?? 0 })
      }
      const peak = series.reduce((max, point) => Math.max(max, point.total), 0)

      return h(
        'section',
        { className: 'dsur-card' },
        h('h2', { className: 'dsur-card-title' }, t('trend', { days: CHART_DAYS })),
        h(
          'div',
          { className: 'dsur-chart' },
          series.map((point) =>
            h('div', {
              key: point.key,
              className: point.total > 0 ? 'dsur-bar' : 'dsur-bar empty',
              style: { height: peak > 0 ? `${Math.max(2, (point.total / peak) * 100)}%` : '2px' },
              title: `${point.key} · ${exact(point.total)}`,
            }),
          ),
        ),
        h(
          'div',
          { className: 'dsur-axis' },
          h('span', null, series[0]?.key ?? ''),
          h('span', null, `peak ${compact(peak)}`),
          h('span', null, series[series.length - 1]?.key ?? ''),
        ),
      )
    }

    function ModelTable({ models, total }) {
      if (models.length === 0) return h('div', { className: 'dsur-notice' }, t('noData'))

      return h(
        'table',
        { className: 'dsur-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, t('model')),
            h('th', { className: 'num' }, t('totalTokens')),
            h('th', { className: 'num' }, t('share')),
          ),
        ),
        h(
          'tbody',
          null,
          models.map((model) => {
            const share = total > 0 ? (model.totalTokens / total) * 100 : 0
            return h(
              'tr',
              { key: `${model.provider}/${model.model}` },
              h(
                'td',
                null,
                h('div', { className: 'dsur-model-name', title: model.model }, model.model),
                h('div', { className: 'dsur-provider', title: model.provider }, model.provider),
              ),
              h('td', { className: 'num', title: exact(model.totalTokens) }, compact(model.totalTokens)),
              h(
                'td',
                { className: 'num' },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'flex-end' } },
                  h('div', { className: 'dsur-track', style: { flex: '1 1 32px', maxWidth: '48px' } }, h('i', { style: { width: `${Math.max(share, 0.6)}%` } })),
                  h('span', { style: { minWidth: '34px' } }, `${share.toFixed(1)}%`),
                ),
              ),
            )
          }),
        ),
      )
    }

    /* ------------------------------------------------------------------ *
     * Panel
     * ------------------------------------------------------------------ */

    function Panel() {
      useLocale()
      const snapshot = useSnapshot()
      const panelRef = React.useRef(null)

      useEffect(() => {
        if (!snapshot.open) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape') setState({ open: false })
        }
        window.addEventListener('keydown', onKey)
        const timer = window.setTimeout(() => {
          panelRef.current?.focus?.()
        }, 0)
        return () => {
          window.removeEventListener('keydown', onKey)
          window.clearTimeout(timer)
        }
      }, [snapshot.open])

      if (!snapshot.open) return null

      const summary = snapshot.summary
      const totals = summary?.totals ?? null
      const byDay = Array.isArray(summary?.byDay) ? summary.byDay : []
      const byModel = Array.isArray(summary?.byModel) ? summary.byModel : []
      const todayKey = localDay(Date.now())
      const today = byDay.find((entry) => entry.day === todayKey)
      const sum = (rows) => rows.reduce((acc, row) => acc + (row.totalTokens ?? 0), 0)
      const cacheHit =
        totals && totals.inputTokens + totals.cacheReadTokens > 0
          ? percent(totals.cacheReadTokens, totals.inputTokens + totals.cacheReadTokens)
          : '—'

      const anchor = snapshot.anchor
      const viewportWidth = typeof window === 'undefined' ? 1280 : window.innerWidth || 1280
      const viewportHeight = typeof window === 'undefined' ? 800 : window.innerHeight || 800
      const compactView = viewportWidth < 760
      const width = compactView ? Math.max(240, viewportWidth - 16) : Math.min(336, viewportWidth - 24)
      const gutters = 8
      const beside = anchor ? anchor.right + gutters : gutters
      const above = anchor ? Math.max(gutters, viewportHeight - anchor.top + gutters) : 72
      const besideFits = beside + width + gutters <= viewportWidth
      const left = compactView
        ? gutters
        : besideFits
          ? beside
          : Math.max(gutters, Math.min(anchor ? anchor.left : 12, viewportWidth - width - gutters))
      const bottom = compactView ? gutters : above
      const maxHeight = Math.max(200, Math.min(viewportHeight * (compactView ? 0.62 : 0.72), viewportHeight - bottom - 12))

      const busy = snapshot.status === 'loading'

      return h(
        React.Fragment,
        null,
        h('div', { className: 'dsur-scrim', onPointerDown: () => setState({ open: false }) }),
        h(
          'section',
          {
            id: PANEL_ID,
            ref: panelRef,
            className: 'dsur-panel',
            role: 'dialog',
            tabIndex: -1,
            'aria-modal': 'true',
            'aria-labelledby': PANEL_TITLE_ID,
            style: { left: `${left}px`, bottom: `${bottom}px`, width: `${width}px`, maxHeight: `${maxHeight}px` },
          },
          h(
            'header',
            { className: 'dsur-panel__head' },
            h('h2', { className: 'dsur-panel__title', id: PANEL_TITLE_ID }, t('title')),
            h(
              'span',
              { className: 'dsur-panel__time' },
              snapshot.updatedAt ? clockText(snapshot.updatedAt) : '',
              snapshot.updatedAt && (snapshot.summaryError || snapshot.balanceError) ? t('stale') : '',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsur-iconbtn',
                title: t('refresh'),
                'aria-label': t('refresh'),
                'data-busy': busy ? 'true' : 'false',
                onClick: () => load(true),
              },
              h(RefreshIcon),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsur-iconbtn',
                title: t('close'),
                'aria-label': t('close'),
                onClick: () => setState({ open: false }),
              },
              h(CloseIcon),
            ),
          ),
          h(
            'div',
            { className: 'dsur-panel__body' },
            snapshot.summaryError
              ? h('div', { className: 'dsur-notice error', role: 'status' }, t('loadFailed', { message: snapshot.summaryError }))
              : null,
            h(BalanceCard, { balance: snapshot.balance }),
            summary === null
              ? h('section', { className: 'dsur-card' }, h('div', { className: 'dsur-skeleton' }))
              : h(
                  'section',
                  { className: 'dsur-card' },
                  h('h2', { className: 'dsur-card-title' }, t('totalTokens')),
                  h(
                    'div',
                    { className: 'dsur-grid' },
                    h(Stat, { label: t('totalTokens'), value: compact(totals?.totalTokens), note: exact(totals?.totalTokens) }),
                    h(Stat, { label: t('inputTokens'), value: compact(totals?.inputTokens), note: exact(totals?.inputTokens) }),
                    h(Stat, { label: t('outputTokens'), value: compact(totals?.outputTokens), note: exact(totals?.outputTokens) }),
                    h(Stat, { label: t('cacheRead'), value: compact(totals?.cacheReadTokens), note: exact(totals?.cacheReadTokens) }),
                    h(Stat, { label: t('cacheHitRate'), value: cacheHit }),
                    h(Stat, { label: t('sessions'), value: exact(summary?.sessions) }),
                    h(Stat, { label: t('today'), value: compact(today?.totalTokens ?? 0), note: exact(today?.totalTokens ?? 0) }),
                    h(Stat, {
                      label: t('last7'),
                      value: compact(sum(byDay.filter((entry) => entry.day >= localDay(Date.now() - 6 * 86_400_000)))),
                    }),
                    h(Stat, {
                      label: t('last30'),
                      value: compact(sum(byDay.filter((entry) => entry.day >= localDay(Date.now() - 29 * 86_400_000)))),
                    }),
                    h(Stat, { label: t('lastActivity'), value: dayText(summary?.lastActivityAt) }),
                  ),
                ),
            summary === null ? null : h(TrendCard, { days: byDay }),
            summary === null
              ? null
              : h(
                  'section',
                  { className: 'dsur-card' },
                  h('h2', { className: 'dsur-card-title' }, t('byModel')),
                  h(ModelTable, { models: byModel, total: totals?.totalTokens ?? 0 }),
                ),
            summary !== null && byModel.length === 0 ? h('div', { className: 'dsur-notice' }, t('empty')) : null,
            h(
              'a',
              { className: 'dsur-cta', href: USAGE_PAGE, target: '_blank', rel: 'noreferrer' },
              t('openUsage'),
            ),
          ),
        ),
      )
    }

    /* ------------------------------------------------------------------ *
     * Plugin
     * ------------------------------------------------------------------ */

    const inject = ['slots']

    function apply(ctx) {
      clientCtx = ctx

      ctx.effect(installStyles, `${NS}: styles`)

      ctx.inject(['locale'], (sctx) => {
        sctx.effect(() => {
          const face = sctx.get('locale')
          localeFace = face
          const unsubscribe =
            typeof face?.subscribe === 'function' ? face.subscribe(notifyLocale) : sctx.on('locale/change', notifyLocale)
          notifyLocale()
          return () => {
            unsubscribe?.()
            if (localeFace === face) {
              localeFace = null
              notifyLocale()
            }
          }
        }, `${NS}: locale`)
      })

      ctx.slots.inject('sidebar.footer.action', () =>
        ctx.slots.register(
          {
            name: 'sidebar.footer.action',
            id: NS,
            order: 40,
            label: () => t('entryTitle'),
          },
          FooterAction,
        ),
      )

      ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register({ name: 'shell.overlay', id: `${NS}-panel`, order: 40 }, Panel),
      )
    }

    return { inject, apply }
  },
})
