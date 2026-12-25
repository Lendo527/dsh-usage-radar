/**
 * Usage radar — Client half.
 *
 * Four slots:
 *   - `sidebar.footer.action` renders the compact entry pinned to the bottom of
 *     the sidebar: wallet icon, current balance, today's token count and cost.
 *   - `shell.overlay` renders the floating panel the entry opens.
 *   - `conversation.chat.turnTail` renders each completed turn's estimate.
 *   - `conversation.composer.dock` renders the optional balance shortcut below
 *     the composer, ahead of the native turn stats.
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
    const TURN_ROUTE = '/plugins/usage-radar/turn'
    const TRAE_USAGE_ROUTE = '/plugins/dsh-connect-trae/usage'
    const RECHARGE_URL = 'https://platform.deepseek.com/top_up'
    const CHART_DAYS = 14
    const PANEL_WIDTH = 360
    const STALE_MS = 30_000
    /* Poll the lightweight same-origin routes so the footer stays current
       while the panel is closed. The Host caches protect upstream calls.
       Keep the cadence short so a stale-while-revalidate refresh is picked
       up on the very next poll rather than waiting out another full TTL. */
    const AUTO_REFRESH_MS = 5_000
    const PANEL_ID = 'usage-radar-panel'
    const PANEL_TITLE_ID = 'usage-radar-panel-title'
    const STYLE_ID = 'dsh-usage-radar-style'
    const COMPOSER_STORAGE_KEY = 'dsh-usage-radar.composer-balance'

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
        recharge: 'Top up',
        rechargeTitle: 'Top up your DeepSeek balance',
        totalTokens: 'Total usage',
        totalSpend: 'Total usage',
        todaySpend: 'Today usage',
        footerToday: 'Today used {usage}  · spent {cost}',
        usage: 'Usage',
        spend: 'Cost',
        avgCost: 'Avg {value}/M',
        avgCredits: 'Avg {value} credits/M',
        credits: 'Credits',
        creditsMissing: 'Credits not reported',
        costEstimateNote: 'Cost is estimated at DeepSeek official list price, including third-party channels.',
        creditEstimateNote: 'Trae credits are estimated from account usage by token share.',
        creditCoverageNote: 'Credits cover only {covered}/{total} reported steps.',
        composerBalance: 'Show in composer footer',
        composerBalanceTitle: 'Balance {value} · click to open Usage radar',
        turnEstimate: 'This turn est.',
        turnTokens: 'used {value} tok',
        turnCost: 'cost {value}',
        turnCredits: 'spent {value} credits ({provider})',
        turnCreditsMissing: 'credits not recorded ({provider})',
        breakdown: 'Usage details',
        inputTokens: 'Input',
        outputTokens: 'Output',
        cacheRead: 'Cache read',
        cacheWrite: 'Cache write',
        reasoningTokens: 'Reasoning',
        cacheHitRate: 'Cache hit rate',
        steps: 'Steps',
        sessions: 'Sessions',
        lastActivity: 'Last activity',
        today: 'Today',
        last7: 'Last 7 days',
        last30: 'Last 30 days',
        trend: 'Daily usage, last {days} days',
        trendSummary: '{days}-day total {total} · daily avg {avg}',
        peak: 'Peak {value}',
        chartHint: 'Hover or tap a bar to read a day',
        todayTag: 'Today',
        dayCost: 'Cost {value}',
        dayCredits: 'Credits {value}',
        noUsageToday: 'Nothing recorded today yet.',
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
        recharge: '充值',
        rechargeTitle: '为 DeepSeek 账户余额充值',
        totalTokens: '总消耗',
        totalSpend: '总消耗',
        todaySpend: '今日消耗',
        footerToday: '今日消耗 {usage}  花费{cost}',
        usage: '用量',
        spend: '花费',
        avgCost: '均价 {value}/百万',
        avgCredits: '均价 {value} 积分/百万',
        credits: '积分',
        creditsMissing: '积分未记账',
        costEstimateNote: '花费按 DeepSeek 官方牌价估算（含第三方渠道）。',
        creditEstimateNote: 'Trae 积分为账号累计按 Token 占比估算。',
        creditCoverageNote: '积分仅统计已上报的 {covered}/{total} 步。',
        composerBalance: '会话底部展示',
        composerBalanceTitle: '账户余额 {value} · 点击打开用量雷达',
        turnEstimate: '本轮预估',
        turnTokens: '消耗{value}tok',
        turnCost: '花费{value}',
        turnCredits: '花费{value}积分({provider})',
        turnCreditsMissing: '积分未记账({provider})',
        breakdown: '用量明细',
        inputTokens: '输入',
        outputTokens: '输出',
        cacheRead: '缓存读取',
        cacheWrite: '缓存写入',
        reasoningTokens: '推理',
        cacheHitRate: '缓存命中率',
        steps: '步数',
        sessions: '会话数',
        lastActivity: '最近活动',
        today: '今日',
        last7: '近 7 天',
        last30: '近 30 天',
        trend: '近 {days} 天每日消耗',
        trendSummary: '{days} 天合计 {total} · 日均 {avg}',
        peak: '峰值 {value}',
        chartHint: '悬停或点按柱形查看当天',
        todayTag: '今天',
        dayCost: '花费 {value}',
        dayCredits: '积分 {value}',
        noUsageToday: '今日还没有消耗记录。',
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
      if (activeLocale === 'zh') {
        if (abs >= 1e8) return `${(value / 1e8).toFixed(2)}亿`
        if (abs >= 1e4) return `${(value / 1e4).toFixed(2)}万`
        return value.toLocaleString('en-US')
      }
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
      return `${symbol}${numeric.toFixed(2)}`
    }

    /** Two-decimal CNY for per-turn and footer copy, without the estimate mark. */
    function yuanFixed(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
      return `¥${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    }

    /** One CNY figure for a cost or a cost per million tokens: always marked approximate. */
    function costCny(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      const digits = Math.abs(value) >= 1 ? 2 : 4
      return `≈¥${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: digits })}`
    }

    function creditText(value, approximate) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      const abs = Math.abs(value)
      const digits = abs >= 0.01 ? 2 : 4
      const text = value.toLocaleString('en-US', { minimumFractionDigits: abs >= 0.01 ? 2 : 0, maximumFractionDigits: digits })
      return `${approximate === true ? '≈' : ''}${text}`
    }

    function providerLabel(provider) {
      const name = String(provider ?? '')
      if (name === 'deepseek-account') return 'DeepSeek'
      if (name === 'workbuddy') return 'WorkBuddy'
      if (name === 'trae') return 'Trae'
      return name || '—'
    }

    function dayLabel(key, todayKey) {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key ?? ''))
      if (!match) return String(key ?? '')
      const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      const text = date.toLocaleDateString(activeLocale === 'zh' ? 'zh-CN' : 'en-US', {
        month: 'short',
        day: 'numeric',
      })
      return key === todayKey ? `${text} · ${t('todayTag')}` : text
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
    function readComposerPreference() {
      try {
        if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') return false
        return localStorage.getItem(COMPOSER_STORAGE_KEY) === '1'
      } catch {
        return false
      }
    }

    let state = {
      open: false,
      wide: true,
      /* Opt-in composer shortcut; remembered per browser. */
      composerBalance: readComposerPreference(),
      anchor: null,
      status: 'idle',
      summary: null,
      summaryError: null,
      balance: null,
      balanceError: null,
      /* Optional: account-level Trae credits from the Trae connector plugin. */
      traeAccountCredits: null,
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

    function setComposerBalance(enabled) {
      const next = enabled === true
      if (state.composerBalance === next) return
      setState({ composerBalance: next })
      try {
        if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
          localStorage.setItem(COMPOSER_STORAGE_KEY, next ? '1' : '0')
        }
      } catch {
        /* Private mode or a blocked storage area must not break the toggle. */
      }
    }

    const getState = () => state

    let inflight = null
    let traeFetchAt = 0

    function loadTraeCredits() {
      if (typeof fetch !== 'function') return
      if (Date.now() - traeFetchAt < 60_000) return
      traeFetchAt = Date.now()
      fetch(TRAE_USAGE_ROUTE, { credentials: 'same-origin', cache: 'no-store' })
        .then((response) => (response && response.ok ? response.json() : null))
        .then((data) => {
          const account = data?.credits
          if (account === null || account === undefined || typeof account.consumed !== 'number') return
          if (!Number.isFinite(account.consumed)) return
          setState({
            traeAccountCredits: {
              consumed: account.consumed,
              total: typeof account.total === 'number' ? account.total : null,
              available: typeof account.available === 'number' ? account.available : null,
            },
          })
        })
        .catch(() => {})
    }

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
          if (
            summary.status === 'fulfilled' &&
            summary.value?.ok === true &&
            Array.isArray(summary.value.byModel) &&
            summary.value.byModel.some((row) => row?.provider === 'trae')
          ) {
            loadTraeCredits()
          }
        })
        .finally(() => {
          inflight = null
        })
      return inflight
    }

    function toggleEntry(event, wide) {
      /* The composer balance is a shortcut to the same floating panel. Always
         anchor it to the sidebar entry so both triggers produce one position. */
      let source = event.currentTarget
      if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        const sidebarEntry = document.querySelector('.dsur-entry')
        if (sidebarEntry && typeof sidebarEntry.getBoundingClientRect === 'function') source = sidebarEntry
      }
      const rect = source.getBoundingClientRect()
      /* The entry is content-sized, so hang the panel off the sidebar column it
         sits in. Only ancestors that still look like a sidebar count: a
         full-width shell row would push the panel off-screen. */
      let columnRight = rect.right
      let node = source.parentElement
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

    function autoRefresh() {
      if (inflight !== null) return inflight
      return load(false)
    }

    /* The sidebar footer is mounted independently of the overlay panel. Keep
       its shared store warm on a timer and refresh immediately when the page
       becomes visible or regains focus, instead of waiting for the panel to
       be opened. Polling deliberately does not trust `document.visibilityState`:
       embedded/occluded windows can report `hidden` while the footer is right
       in front of the user, and the browser already throttles background timers. */
    function installAutoRefresh() {
      if (typeof window === 'undefined' || typeof window.setInterval !== 'function') return undefined
      const wake = () => {
        const pending = autoRefresh()
        if (pending && typeof pending.catch === 'function') pending.catch(() => {})
      }
      const timer = window.setInterval(wake, AUTO_REFRESH_MS)
      window.addEventListener?.('focus', wake)
      window.addEventListener?.('pageshow', wake)
      if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', wake)
      return () => {
        window.clearInterval?.(timer)
        window.removeEventListener?.('focus', wake)
        window.removeEventListener?.('pageshow', wake)
        if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', wake)
      }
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
.dsur-entry{flex:0 0 auto;display:flex;align-items:center;justify-content:flex-start;gap:6px;width:fit-content;min-width:0;max-width:100%;box-sizing:border-box;align-self:flex-start;margin:4px auto 0 0;padding:4px 7px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:background-color .12s ease,color .12s ease}
.dsur-entry:hover{background:var(--dsw-alias-bg-skeleton)}
.dsur-entry[data-wide="false"]{width:32px;height:32px;padding:0;justify-content:flex-start;position:relative;margin-left:0}
.dsur-entry__icon{flex:none;display:inline-flex;align-items:center;color:var(--dsw-alias-label-secondary)}
.dsur-entry:hover .dsur-entry__icon{color:var(--dsw-alias-label-primary)}
.dsur-entry__body{display:inline-flex;flex-direction:row;align-items:center;gap:6px;min-width:0;line-height:1.3;white-space:nowrap}
.dsur-entry__money{flex:none;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums;white-space:nowrap}
.dsur-entry__sep{flex:none;width:1px;height:10px;background:var(--dsw-alias-border-l1);opacity:.9}
.dsur-entry__meta{min-width:0;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:pre;overflow:hidden;text-overflow:ellipsis}
.dsur-entry__dot{position:absolute;top:1px;right:1px;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-chart-messages);box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1)}
.dsur-entry__dot[data-state="error"]{background:var(--dsw-alias-state-error-primary)}
.dsur-entry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsur-dock-balance{flex:none;display:inline-flex;align-items:center;height:22px;margin:0;padding:1px 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;font-weight:400;line-height:20px;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer}
.dsur-dock-balance:hover{background:var(--dsw-alias-bg-skeleton);color:var(--dsw-alias-label-primary)}
.dsur-dock-balance:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsur-dock-balance__value{display:inline-block;color:inherit}
.dsur-turn{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 0;margin-top:6px;font-size:12px;font-weight:400;line-height:1.55;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsur-turn__label,.dsur-turn__metric{white-space:pre}
.dsur-turn__label{font-weight:600}
.dsur-turn__metric--muted{opacity:.8}
.dsur-scrim{position:fixed;inset:0;z-index:998;background:transparent}
.dsur-panel{position:fixed;z-index:999;box-sizing:border-box;display:flex;flex-direction:column;width:360px;max-width:calc(100vw - 24px);border-radius:14px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);box-shadow:0 18px 48px rgba(0,0,0,.32);color:var(--dsw-alias-label-primary);font:inherit;overflow:hidden}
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
.dsur-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.dsur-card-title{margin:0 0 8px;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}
.dsur-card-head .dsur-card-title{margin:0}
.dsur-linkbtn{flex:none;display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:11px;font-weight:500;line-height:1;text-decoration:none;white-space:nowrap}
.dsur-linkbtn:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.dsur-linkbtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsur-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:8px}
.dsur-stat{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsur-stat-label{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsur-stat-value{font-size:14px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsur-stat-note{font-size:10px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsur-details{margin-top:9px;padding-top:7px;border-top:1px solid var(--dsw-alias-border-l1)}
.dsur-details > summary{cursor:pointer;font-size:11px;color:var(--dsw-alias-label-secondary);list-style:none;display:flex;align-items:center;gap:4px;user-select:none}
.dsur-details > summary::-webkit-details-marker{display:none}
.dsur-details > summary::before{content:'▸';font-size:10px;display:inline-block}
.dsur-details[open] > summary::before{content:'▾'}
.dsur-details > summary:hover{color:var(--dsw-alias-label-primary)}
.dsur-details > summary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;border-radius:4px}
.dsur-details[open] > summary{margin-bottom:8px}
.dsur-wallets{display:flex;flex-direction:column;gap:6px}
.dsur-wallet{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px}
.dsur-wallet--bonus{border-style:dashed}
.dsur-wallet-label{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dsur-wallet-value{font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
.dsur-wallet--bonus .dsur-wallet-value{color:var(--dsw-alias-state-success-primary)}
.dsur-setting{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11px;line-height:1.4;color:var(--dsw-alias-label-secondary);cursor:pointer;user-select:none}
.dsur-setting:hover{color:var(--dsw-alias-label-primary)}
.dsur-setting__text{min-width:0}
.dsur-setting input{flex:none;width:14px;height:14px;margin:0;accent-color:var(--dsw-alias-brand-primary);cursor:pointer}
.dsur-setting input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsur-notice{font-size:11px;color:var(--dsw-alias-label-secondary);word-break:break-word}
.dsur-notice.error{color:var(--dsw-alias-state-error-primary)}
.dsur-chart-summary{font-size:10px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;margin:0 0 6px;line-height:1.4}
.dsur-chart{display:flex;align-items:flex-end;gap:3px;height:62px;padding:4px 2px 0}
.dsur-bar{flex:1 1 0;min-width:0;display:block;padding:0;border:0;border-radius:3px 3px 0 0;background:var(--dsw-alias-brand-primary);opacity:.72;cursor:pointer;transition:opacity .1s ease}
.dsur-bar:hover,.dsur-bar[data-active="true"]{opacity:1}
.dsur-bar.empty{background:var(--dsw-alias-border-l1);opacity:1}
.dsur-bar:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsur-axis{display:flex;justify-content:space-between;gap:8px;margin-top:4px;font-size:10px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsur-day{display:flex;flex-wrap:wrap;align-items:baseline;gap:3px 10px;margin-top:8px;padding:6px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;font-size:11px;font-variant-numeric:tabular-nums;line-height:1.45}
.dsur-day__date{font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap}
.dsur-day__metric{color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dsur-day__metric strong{color:var(--dsw-alias-label-primary);font-weight:600}
.dsur-chart-hint{margin-top:5px;font-size:10px;color:var(--dsw-alias-label-secondary);line-height:1.4}
.dsur-models{display:flex;flex-direction:column}
.dsur-model{padding:8px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dsur-model:first-child{padding-top:0}
.dsur-model:last-child{border-bottom:0;padding-bottom:0}
.dsur-model__top{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}
.dsur-model__identity{display:flex;align-items:baseline;gap:6px;min-width:0;flex:1 1 auto}
.dsur-model__name{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.dsur-provider{flex:none;font-size:10px;line-height:15px;padding:0 5px;border-radius:4px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-skeleton);white-space:nowrap}
.dsur-model__share{flex:none;font-size:11px;font-weight:600;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums;white-space:nowrap}
.dsur-track{height:4px;border-radius:2px;background:var(--dsw-alias-border-l1);overflow:hidden;margin:5px 0 6px}
.dsur-track > i{display:block;height:100%;border-radius:2px;background:var(--dsw-alias-brand-primary)}
.dsur-model__metrics{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsur-metric{white-space:nowrap}
.dsur-metric strong{color:var(--dsw-alias-label-primary);font-weight:600}
.dsur-metric--muted{opacity:.8}
.dsur-note{margin-top:8px;font-size:10px;line-height:1.45;color:var(--dsw-alias-label-secondary);word-break:break-word}
.dsur-skeleton{height:64px;border-radius:8px;border:1px solid color-mix(in srgb, currentColor 14%, transparent);background:color-mix(in srgb, currentColor 7%, transparent);animation:dsur-pulse 1.4s ease-in-out infinite}
@keyframes dsur-pulse{0%,100%{opacity:.35}50%{opacity:1}}
@media (prefers-reduced-motion:reduce){.dsur-skeleton{animation:none}}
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
      const todayCost = typeof todayRow?.costCny === 'number' && Number.isFinite(todayRow.costCny) ? todayRow.costCny : 0

      const moneyText = wallet
        ? money(wallet.balance, wallet.currency)
        : balance?.ok === false && balance.reason === 'signed-out'
          ? t('balanceSignedOut').split('—')[0].trim()
          : snapshot.status === 'loading' || snapshot.status === 'idle'
            ? t('loading')
            : '—'
      const metaText = snapshot.summary
        ? t('footerToday', {
            usage: compact(todayTokens),
            cost: activeLocale === 'zh' ? `${todayCost.toFixed(2)}元` : money(todayCost, 'CNY'),
          })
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
              h('span', { className: 'dsur-entry__sep', 'aria-hidden': 'true' }),
              h('span', { className: 'dsur-entry__meta' }, metaText),
            )
          : todayTokens > 0 || dotState === 'error'
            ? h('span', { className: 'dsur-entry__dot', 'data-state': dotState })
            : null,
      )
    }

    /* ------------------------------------------------------------------ *
     * Conversation extensions
     * ------------------------------------------------------------------ */

    const turnCache = new Map()

    function isSeq(value) {
      return Number.isSafeInteger(value) && value >= 0
    }

    function turnCreditItems(entry, snapshot) {
      const items = []
      const missing = []
      const groups = Array.isArray(entry?.byProvider) ? entry.byProvider : []
      const summaryRows = Array.isArray(snapshot?.summary?.byModel) ? snapshot.summary.byModel : []
      const allTraeTokens = summaryRows
        .filter((row) => row?.provider === 'trae')
        .reduce((sum, row) => sum + (Number(row.totalTokens) || 0), 0)
      const account = snapshot?.traeAccountCredits
      const usableAccount =
        typeof account?.consumed === 'number' && Number.isFinite(account.consumed) && account.consumed >= 0

      for (const group of groups) {
        const provider = typeof group?.provider === 'string' ? group.provider : 'unknown'
        const label = providerLabel(provider)
        if ((Number(group?.creditEvents) || 0) > 0 && typeof group?.credits === 'number' && Number.isFinite(group.credits)) {
          items.push({
            key: `reported:${provider}`,
            text: t('turnCredits', { value: creditText(group.credits, false), provider: label }),
          })
          continue
        }
        if (provider === 'trae') {
          const turnTokens = Number(group?.totalTokens) || 0
          if (usableAccount && allTraeTokens > 0 && turnTokens > 0) {
            const estimate = (account.consumed * turnTokens) / allTraeTokens
            items.push({
              key: 'estimated:trae',
              text: t('turnCredits', { value: creditText(estimate, true), provider: label }),
              title: t('creditEstimateNote'),
            })
          } else {
            missing.push(label)
          }
        } else if (provider === 'workbuddy') {
          missing.push(label)
        }
      }
      for (const label of [...new Set(missing)]) {
        items.push({ key: `missing:${label}`, text: t('turnCreditsMissing', { provider: label }), muted: true })
      }
      return items
    }

    function TurnCostTail(props) {
      useLocale()
      const snapshot = useSnapshot()
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
      const start = props?.turn?.start?.seq
      const end = props?.turn?.end?.seq
      const valid = sessionId.length > 0 && isSeq(start) && isSeq(end) && start <= end
      const cacheKey = valid ? `${sessionId}:${start}:${end}` : ''
      const [entry, setEntry] = useState(() => (cacheKey && turnCache.has(cacheKey) ? turnCache.get(cacheKey) : null))

      useEffect(() => {
        if (!valid) {
          setEntry(null)
          return undefined
        }
        const cached = turnCache.get(cacheKey)
        if (cached !== undefined) {
          setEntry(cached)
          return undefined
        }
        setEntry(null)
        let alive = true
        let attempts = 0
        let retry = null
        const url = `${TURN_ROUTE}?sessionId=${encodeURIComponent(sessionId)}&start=${start}&end=${end}`
        const read = () => {
          readJson(url)
            .then((data) => {
              if (!alive) return
              if (data?.ok === true && data.found === true) {
                turnCache.set(cacheKey, data)
                setEntry(data)
                return
              }
              /* A just-finished turn can race the log flush; retry briefly. */
              if (attempts < 5) {
                attempts += 1
                retry = setTimeout(read, 1500)
              }
            })
            .catch(() => {
              if (!alive || attempts >= 5) return
              attempts += 1
              retry = setTimeout(read, 2000)
            })
        }
        read()
        return () => {
          alive = false
          if (retry !== null) clearTimeout(retry)
        }
      }, [valid, cacheKey, sessionId, start, end])

      if (!valid || entry === null) return null
      if (entry.sessionId !== sessionId || entry.startSeq !== start || entry.endSeq !== end) return null

      const costValue = typeof entry.costCny === 'number' && Number.isFinite(entry.costCny) ? entry.costCny : null
      const costText =
        costValue === null ? '—' : activeLocale === 'zh' ? `${yuanFixed(costValue)}元` : yuanFixed(costValue)
      const items = [
        h('span', { key: 'tokens', className: 'dsur-turn__metric' }, `  ${t('turnTokens', { value: compact(entry.totalTokens) })}`),
        h('span', { key: 'cost', className: 'dsur-turn__metric' }, `  ${t('turnCost', { value: costText })}`),
        ...turnCreditItems(entry, snapshot).map((item) =>
          h(
            'span',
            {
              key: item.key,
              className: item.muted ? 'dsur-turn__metric dsur-turn__metric--muted' : 'dsur-turn__metric',
              title: item.title,
            },
            `  ${item.text}`,
          ),
        ),
      ]
      return h(
        'div',
        {
          className: 'dsur-turn',
          title: `${t('turnEstimate')} · ${exact(entry.totalTokens)} token`,
        },
        h('span', { className: 'dsur-turn__label' }, t('turnEstimate')),
        ...items,
      )
    }

    function ComposerBalanceDock() {
      useLocale()
      const snapshot = useSnapshot()
      if (snapshot.composerBalance !== true) return null
      const wallet = mainWallet(snapshot.balance)
      if (wallet === null) return null
      const amount = money(wallet.balance, wallet.currency)
      const label = t('composerBalanceTitle', { value: amount })
      return h(
        'button',
        {
          type: 'button',
          className: 'dsur-dock-balance',
          title: label,
          'aria-label': label,
          'aria-haspopup': 'dialog',
          'aria-controls': PANEL_ID,
          'aria-expanded': snapshot.open ? 'true' : 'false',
          onClick: (event) => toggleEntry(event, true),
        },
        h('span', { className: 'dsur-dock-balance__value' }, amount),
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

    function TokenDetailGrid({ totals }) {
      const cacheHit =
        totals && (totals.inputTokens ?? 0) + (totals.cacheReadTokens ?? 0) > 0
          ? percent(totals.cacheReadTokens ?? 0, (totals.inputTokens ?? 0) + (totals.cacheReadTokens ?? 0))
          : '—'
      return h(
        'div',
        { className: 'dsur-grid' },
        h(Stat, { label: t('inputTokens'), value: compact(totals?.inputTokens), note: exact(totals?.inputTokens) }),
        h(Stat, { label: t('outputTokens'), value: compact(totals?.outputTokens), note: exact(totals?.outputTokens) }),
        h(Stat, { label: t('cacheRead'), value: compact(totals?.cacheReadTokens), note: exact(totals?.cacheReadTokens) }),
        h(Stat, { label: t('cacheHitRate'), value: cacheHit }),
        h(Stat, { label: t('cacheWrite'), value: compact(totals?.cacheWriteTokens), note: exact(totals?.cacheWriteTokens) }),
        h(Stat, {
          label: t('reasoningTokens'),
          value: compact(totals?.reasoningTokens),
          note: exact(totals?.reasoningTokens),
        }),
        h(Stat, { label: t('steps'), value: exact(totals?.events) }),
      )
    }

    function BalanceCard({ balance }) {
      const snapshot = useSnapshot()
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
                      className: isBonus(wallet, index) ? 'dsur-wallet dsur-wallet--bonus' : 'dsur-wallet',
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

      return h(
        'section',
        { className: 'dsur-card' },
        h(
          'div',
          { className: 'dsur-card-head' },
          h('h2', { className: 'dsur-card-title' }, t('balance')),
          h(
            'a',
            {
              className: 'dsur-linkbtn',
              href: RECHARGE_URL,
              target: '_blank',
              rel: 'noreferrer',
              title: t('rechargeTitle'),
            },
            t('recharge'),
          ),
        ),
        body,
        h(
          'label',
          { className: 'dsur-setting', htmlFor: 'dsur-composer-balance' },
          h('span', { className: 'dsur-setting__text' }, t('composerBalance')),
          h('input', {
            id: 'dsur-composer-balance',
            type: 'checkbox',
            checked: snapshot.composerBalance === true,
            onChange: (event) => setComposerBalance(event.target.checked === true),
          }),
        ),
      )
    }

    function TrendCard({ days, dayModels, allModels, traeAccountCredits }) {
      const byDay = new Map((Array.isArray(days) ? days : []).map((entry) => [entry.day, entry]))
      const modelsByDay = new Map()
      for (const row of Array.isArray(dayModels) ? dayModels : []) {
        const list = modelsByDay.get(row.day)
        if (list === undefined) modelsByDay.set(row.day, [row])
        else list.push(row)
      }
      const series = []
      const now = new Date()
      for (let offset = CHART_DAYS - 1; offset >= 0; offset -= 1) {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
        const key = localDay(date.getTime())
        const entry = byDay.get(key)
        const rows = modelsByDay.get(key) ?? []
        /* The same allocation as the two usage cards: Trae's account credit
           snapshot has no per-day ledger here, so keep the daily readout on
           the same estimate basis instead of showing a different total. */
        const built =
          rows.length > 0
            ? buildModelRows(rows, entry ?? { totalTokens: 0 }, { allModels, traeAccountCredits })
            : null
        const creditSum = built
          ? built.rows.reduce((sum, row) => sum + (row.hasCredits ? row.credits : 0), 0)
          : (entry?.credits ?? 0)
        const creditApprox = built ? built.rows.some((row) => row.hasCredits && row.creditApprox) : false
        series.push({
          key,
          total: entry?.totalTokens ?? 0,
          costCny: entry?.costCny ?? 0,
          credits: creditSum,
          creditApprox,
          events: entry?.events ?? 0,
        })
      }
      const peak = series.reduce((max, point) => Math.max(max, point.total), 0)
      const total = series.reduce((sum, point) => sum + point.total, 0)
      const todayKey = localDay(Date.now())
      const [active, setActive] = useState(null)
      const selectedIndex =
        typeof active === 'number' && active >= 0 && active < series.length ? active : series.length - 1
      const selected = series[selectedIndex]

      const readout = (point) => {
        const parts = [`${dayLabel(point.key, todayKey)} · ${compact(point.total)} Token`]
        if (point.costCny > 0) parts.push(costCny(point.costCny))
        if (point.credits > 0) parts.push(`${creditText(point.credits, point.creditApprox)} ${t('credits')}`)
        if (point.events > 0) parts.push(t('events', { count: exact(point.events) }))
        return parts.join(' · ')
      }

      return h(
        'section',
        { className: 'dsur-card' },
        h('h2', { className: 'dsur-card-title' }, t('trend', { days: CHART_DAYS })),
        h(
          'p',
          { className: 'dsur-chart-summary' },
          t('trendSummary', {
            days: CHART_DAYS,
            total: compact(total),
            avg: compact(Math.round(total / CHART_DAYS)),
          }),
        ),
        h(
          'div',
          { className: 'dsur-chart', role: 'group', 'aria-label': t('trend', { days: CHART_DAYS }) },
          series.map((point, index) =>
            h('button', {
              key: point.key,
              type: 'button',
              className: point.total > 0 ? 'dsur-bar' : 'dsur-bar empty',
              style: { height: peak > 0 ? `${Math.max(2, (point.total / peak) * 100)}%` : '3px' },
              'data-active': index === selectedIndex ? 'true' : 'false',
              'aria-pressed': index === selectedIndex ? 'true' : 'false',
              'aria-label': readout(point),
              title: readout(point),
              onMouseEnter: () => setActive(index),
              onFocus: () => setActive(index),
              onClick: () => setActive(index),
            }),
          ),
        ),
        h(
          'div',
          { className: 'dsur-axis' },
          h('span', null, dayLabel(series[0]?.key, '')),
          h('span', { title: `${exact(peak)} Token` }, t('peak', { value: compact(peak) })),
          h('span', null, dayLabel(series[series.length - 1]?.key, '')),
        ),
        h(
          'div',
          { className: 'dsur-day', 'aria-live': 'polite' },
          h('span', { className: 'dsur-day__date' }, dayLabel(selected.key, todayKey)),
          h(
            'span',
            { className: 'dsur-day__metric', title: `${exact(selected.total)} Token` },
            `${t('usage')} `,
            h('strong', null, compact(selected.total)),
          ),
          selected.costCny > 0
            ? h('span', { className: 'dsur-day__metric' }, t('dayCost', { value: costCny(selected.costCny) }))
            : null,
          selected.credits > 0
            ? h(
                'span',
                { className: 'dsur-day__metric' },
                t('dayCredits', { value: creditText(selected.credits, selected.creditApprox) }),
              )
            : null,
          h(
            'span',
            { className: 'dsur-day__metric' },
            t('events', { count: exact(selected.events) }),
          ),
        ),
        h('div', { className: 'dsur-chart-hint' }, t('chartHint')),
      )
    }

    /**
     * Turn a Host model bucket into one presentation row.
     *
     * DeepSeek account usage gets an estimated CNY cost. WorkBuddy carries
     * `workbuddyCredits` per response, so its credits only cover steps that
     * actually reported the field. Trae's Host log does not carry credits at
     * all; when the optional Trae account snapshot is available, its lifetime
     * consumption is spread by token share and explicitly marked approximate.
     */
    function buildModelRows(models, totals, options) {
      const rows = Array.isArray(models) ? models : []
      const allModels = Array.isArray(options?.allModels) ? options.allModels : rows
      const account = options?.traeAccountCredits ?? null
      const periodTokens = Number(totals?.totalTokens) || 0
      const allTraeTokens = allModels
        .filter((row) => row?.provider === 'trae')
        .reduce((sum, row) => sum + (Number(row.totalTokens) || 0), 0)
      const traeAccountUsable =
        account !== null &&
        account !== undefined &&
        typeof account.consumed === 'number' &&
        Number.isFinite(account.consumed) &&
        account.consumed >= 0 &&
        allTraeTokens > 0

      let coveredEvents = 0
      let totalEvents = 0
      let hasCost = false
      let hasEstimatedCredits = false
      let hasReportedCredits = false

      const decorated = rows.map((row) => {
        const provider = typeof row.provider === 'string' ? row.provider : 'unknown'
        const model = typeof row.model === 'string' ? row.model : 'unknown'
        const totalTokens = Number(row.totalTokens) || 0
        const events = Number(row.events) || 0
        const share = periodTokens > 0 ? (totalTokens / periodTokens) * 100 : 0

        const priced = Number(row.pricedEvents) || 0
        const pricedTokens = Number(row.pricedTokens) || 0
        const cost = Number(row.costCny) || 0
        const avgCost = priced > 0 && pricedTokens > 0 ? (cost * 1e6) / pricedTokens : null
        if (priced > 0) hasCost = true

        let creditValue = Number(row.credits) || 0
        let creditTokens = Number(row.creditTokens) || 0
        const creditEvents = Number(row.creditEvents) || 0
        let creditApprox = false
        let creditEstimated = false
        let hasCredits = creditEvents > 0

        if (creditEvents > 0 && !creditEstimated) {
          hasReportedCredits = true
          if (creditEvents < events) {
            coveredEvents += creditEvents
            totalEvents += events
          }
        }

        if (!hasCredits && provider === 'trae' && traeAccountUsable && totalTokens > 0) {
          creditValue = (account.consumed * totalTokens) / allTraeTokens
          creditTokens = totalTokens
          creditApprox = true
          creditEstimated = true
          hasCredits = true
          hasEstimatedCredits = true
        }

        const avgCredits = hasCredits && creditTokens > 0 ? (creditValue * 1e6) / creditTokens : null
        const creditTitle = creditEstimated
          ? t('creditEstimateNote')
          : creditEvents > 0 && creditEvents < events
            ? t('creditCoverageNote', { covered: creditEvents, total: events })
            : undefined

        return {
          key: `${provider}/${model}`,
          provider,
          model,
          totalTokens,
          events,
          share,
          hasCost: priced > 0,
          cost,
          avgCost,
          hasCredits,
          credits: creditValue,
          creditApprox,
          creditEstimated,
          creditEvents,
          avgCredits,
          creditTitle,
        }
      })

      return {
        rows: decorated,
        hasCost,
        hasEstimatedCredits,
        hasReportedCredits,
        coveredEvents,
        totalEvents,
      }
    }

    function ModelBreakdown({ models, totals, allModels, emptyText }) {
      useLocale()
      const snapshot = useSnapshot()
      const data = buildModelRows(models, totals, {
        allModels,
        traeAccountCredits: snapshot.traeAccountCredits,
      })
      if (data.rows.length === 0) return h('div', { className: 'dsur-notice' }, emptyText ?? t('noData'))

      const notes = []
      if (data.hasCost) notes.push(t('costEstimateNote'))
      if (data.hasEstimatedCredits) notes.push(t('creditEstimateNote'))
      if (data.coveredEvents > 0 && data.coveredEvents < data.totalEvents) {
        notes.push(t('creditCoverageNote', { covered: data.coveredEvents, total: data.totalEvents }))
      }

      return h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'dsur-models' },
          data.rows.map((row) =>
            h(
              'div',
              { className: 'dsur-model', key: row.key },
              h(
                'div',
                { className: 'dsur-model__top' },
                h(
                  'div',
                  { className: 'dsur-model__identity' },
                  h('span', { className: 'dsur-model__name', title: `${row.provider}/${row.model}` }, row.model),
                  h('span', { className: 'dsur-provider', title: row.provider }, providerLabel(row.provider)),
                ),
                h(
                  'span',
                  { className: 'dsur-model__share', title: `${t('share')} ${row.share.toFixed(1)}%` },
                  `${row.share.toFixed(1)}%`,
                ),
              ),
              h(
                'div',
                { className: 'dsur-track', 'aria-hidden': 'true' },
                h('i', { style: { width: row.totalTokens > 0 ? `${Math.max(row.share, 1.5)}%` : '0%' } }),
              ),
              h(
                'div',
                { className: 'dsur-model__metrics' },
                h(
                  'span',
                  { className: 'dsur-metric', title: `${t('usage')} ${exact(row.totalTokens)} Token` },
                  `${t('usage')} `,
                  h('strong', null, compact(row.totalTokens)),
                ),
                row.hasCost
                  ? h(
                      'span',
                      { className: 'dsur-metric', title: t('costEstimateNote') },
                      `${t('spend')} `,
                      h('strong', null, costCny(row.cost)),
                    )
                  : null,
                row.hasCost && row.avgCost !== null
                  ? h(
                      'span',
                      { className: 'dsur-metric', title: t('costEstimateNote') },
                      t('avgCost', { value: costCny(row.avgCost) }),
                    )
                  : null,
                row.hasCredits
                  ? h(
                      'span',
                      { className: 'dsur-metric', title: row.creditTitle },
                      `${t('credits')} `,
                      h('strong', null, creditText(row.credits, row.creditApprox)),
                    )
                  : row.provider === 'trae' || row.provider === 'workbuddy'
                    ? h('span', { className: 'dsur-metric dsur-metric--muted' }, t('creditsMissing'))
                    : null,
                row.hasCredits && row.avgCredits !== null
                  ? h(
                      'span',
                      { className: 'dsur-metric', title: row.creditTitle },
                      t('avgCredits', { value: creditText(row.avgCredits, row.creditApprox) }),
                    )
                  : null,
              ),
            ),
          ),
        ),
        notes.length > 0
          ? h(
              'div',
              { className: 'dsur-note' },
              notes.join(' '),
            )
          : null,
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
      const byDayModels = Array.isArray(summary?.byDayModels) ? summary.byDayModels : []
      const byModel = Array.isArray(summary?.byModel) ? summary.byModel : []
      const todayByModel = Array.isArray(summary?.todayByModel) ? summary.todayByModel : []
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
      const width = compactView ? Math.max(240, viewportWidth - 16) : Math.min(PANEL_WIDTH, viewportWidth - 24)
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
      const maxHeight = Math.max(200, Math.min(viewportHeight * (compactView ? 0.72 : 0.78), viewportHeight - bottom - 12))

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
                  h('h2', { className: 'dsur-card-title' }, t('totalSpend')),
                  h(ModelBreakdown, { models: byModel, totals, allModels: byModel }),
                  h(
                    'details',
                    { className: 'dsur-details' },
                    h('summary', null, t('breakdown')),
                    h(
                      'div',
                      { className: 'dsur-grid' },
                      h(Stat, { label: t('inputTokens'), value: compact(totals?.inputTokens), note: exact(totals?.inputTokens) }),
                      h(Stat, { label: t('outputTokens'), value: compact(totals?.outputTokens), note: exact(totals?.outputTokens) }),
                      h(Stat, { label: t('cacheRead'), value: compact(totals?.cacheReadTokens), note: exact(totals?.cacheReadTokens) }),
                      h(Stat, { label: t('cacheHitRate'), value: cacheHit }),
                      h(Stat, { label: t('sessions'), value: exact(summary?.sessions) }),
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
                ),
            summary === null
              ? null
              : h(
                  'section',
                  { className: 'dsur-card' },
                  h('h2', { className: 'dsur-card-title' }, t('todaySpend')),
                  h(ModelBreakdown, {
                    models: todayByModel,
                    totals: today ?? { totalTokens: 0 },
                    allModels: byModel,
                    emptyText: t('noUsageToday'),
                  }),
                  h(
                    'details',
                    { className: 'dsur-details' },
                    h('summary', null, t('breakdown')),
                    h(TokenDetailGrid, { totals: today ?? {} }),
                  ),
                ),
            summary === null
              ? null
              : h(TrendCard, {
                  days: byDay,
                  dayModels: byDayModels,
                  allModels: byModel,
                  traeAccountCredits: snapshot.traeAccountCredits,
                }),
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
      ctx.effect(installAutoRefresh, `${NS}: auto refresh`)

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

      ctx.slots.inject('conversation.chat.turnTail', () =>
        ctx.slots.register(
          { name: 'conversation.chat.turnTail', id: `${NS}-turn`, order: 20 },
          TurnCostTail,
        ),
      )

      ctx.slots.inject('conversation.composer.dock', () =>
        ctx.slots.register(
          { name: 'conversation.composer.dock', id: `${NS}-balance`, order: -10 },
          ComposerBalanceDock,
        ),
      )

      /* The footer is readable before the panel is ever opened, so warm the
         shared store at activation rather than waiting for the first click. */
      load(false).catch(() => {})
    }

    return { inject, apply }
  },
})
