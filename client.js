window.__ModuleLoader__.load({
  id: 'dsh-usage-radar',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement

    const NS = 'usage-radar'
    const SUMMARY_ROUTE = '/plugins/usage-radar/summary'
    const BALANCE_ROUTE = '/plugins/usage-radar/balance'
    const REFRESH_OPEN_MS = 30_000
    const USAGE_PAGE = 'https://platform.deepseek.com/usage'
    const CHART_DAYS = 30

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
        empty: 'Run a turn and this page fills in.',
      },
      zh: {
        entryTitle: '用量雷达',
        title: '用量雷达',
        subtitle: '汇总全部会话的 Token 用量与账户余额。',
        refresh: '刷新',
        refreshing: '读取中…',
        updated: '更新于 {time}',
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
      if (typeof iso !== 'string') return '—'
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

    /* ------------------------------------------------------------------ *
     * Data
     * ------------------------------------------------------------------ */

    async function readJson(url) {
      const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return await response.json()
    }

    function useSummary() {
      const [state, setState] = React.useState({ status: 'loading', data: null, error: null })
      const [tick, setTick] = React.useState(0)
      const alive = React.useRef(true)

      React.useEffect(() => {
        alive.current = true
        return () => {
          alive.current = false
        }
      }, [])

      React.useEffect(() => {
        let cancelled = false
        setState((previous) => ({ ...previous, status: previous.data ? 'refreshing' : 'loading', error: null }))
        readJson(SUMMARY_ROUTE)
          .then((body) => {
            if (cancelled || !alive.current) return
            if (body?.ok !== true) throw new Error(body?.message ?? body?.reason ?? 'unknown')
            setState({ status: 'ready', data: body, error: null })
          })
          .catch((error) => {
            if (cancelled || !alive.current) return
            setState((previous) => ({ status: 'error', data: previous.data, error: String(error?.message ?? error) }))
          })
        return () => {
          cancelled = true
        }
      }, [tick])

      React.useEffect(() => {
        const timer = setInterval(() => setTick((value) => value + 1), REFRESH_OPEN_MS)
        return () => clearInterval(timer)
      }, [])

      return { ...state, refresh: () => setTick((value) => value + 1) }
    }

    function useBalance() {
      const [state, setState] = React.useState({ status: 'loading', data: null })
      const [tick, setTick] = React.useState(0)

      React.useEffect(() => {
        let cancelled = false
        readJson(BALANCE_ROUTE)
          .then((body) => {
            if (cancelled) return
            setState({ status: 'ready', data: body })
          })
          .catch(() => {
            if (cancelled) return
            setState({ status: 'error', data: { ok: false, reason: 'error' } })
          })
        return () => {
          cancelled = true
        }
      }, [tick])

      React.useEffect(() => {
        const timer = setInterval(() => setTick((value) => value + 1), REFRESH_OPEN_MS * 2)
        return () => clearInterval(timer)
      }, [])

      return state
    }

    /* ------------------------------------------------------------------ *
     * Styles
     * ------------------------------------------------------------------ */

    const CSS = `
.dsur-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 24px clamp(16px, 4vw, 40px) 48px;
  /* The slot wrapper uses display:contents, so this element is a flex child of
     the host's main panel. Without its own scroller the panel clips the page and
     the lower cards can never be reached. */
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  box-sizing: border-box;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 13px;
  line-height: 1.55;
}
.dsur-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}
.dsur-head-text { flex: 1 1 240px; min-width: 0; }
.dsur-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.01em;
}
.dsur-subtitle {
  margin: 4px 0 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
}
.dsur-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.dsur-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  cursor: pointer;
  text-decoration: none;
  white-space: nowrap;
}
.dsur-button:hover { border-color: var(--dsw-alias-border-l2); }
.dsur-button[disabled] { opacity: 0.55; cursor: default; }
.dsur-stamp {
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dsur-card {
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
  padding: 14px 16px;
}
.dsur-card-title {
  margin: 0 0 10px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--dsw-alias-label-secondary);
}
.dsur-grid {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
}
.dsur-stat {
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--dsw-alias-bg-layer-2);
  min-width: 0;
}
.dsur-stat-label {
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsur-stat-value {
  margin-top: 2px;
  font-size: 19px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
}
.dsur-stat-note {
  margin-top: 1px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
}
.dsur-wallets {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.dsur-wallet {
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  padding: 10px 14px;
  background: var(--dsw-alias-bg-layer-2);
  min-width: 128px;
}
.dsur-wallet.bonus { border-style: dashed; }
.dsur-wallet-label {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
}
.dsur-wallet-value {
  font-size: 22px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-brand-primary);
}
.dsur-wallet.bonus .dsur-wallet-value { color: var(--dsw-alias-state-success-primary); }
.dsur-notice {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
}
.dsur-notice.error { color: var(--dsw-alias-state-error-primary); }
.dsur-chart {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 96px;
  padding-top: 4px;
}
.dsur-bar {
  flex: 1 1 0;
  min-width: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--dsw-alias-brand-primary);
  opacity: 0.75;
  position: relative;
}
.dsur-bar:hover { opacity: 1; }
.dsur-bar.empty { background: var(--dsw-alias-border-l1); opacity: 1; }
.dsur-axis {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-size: 10px;
  color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
}
.dsur-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.dsur-table th {
  text-align: left;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  padding: 0 8px 6px 0;
  white-space: nowrap;
}
.dsur-table td {
  padding: 6px 8px 6px 0;
  border-top: 1px solid var(--dsw-alias-border-l1);
  font-variant-numeric: tabular-nums;
  vertical-align: middle;
}
.dsur-table td.num, .dsur-table th.num { text-align: right; }
.dsur-model-name {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  word-break: break-all;
}
.dsur-provider {
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
}
.dsur-track {
  height: 5px;
  border-radius: 3px;
  background: var(--dsw-alias-border-l1);
  overflow: hidden;
  min-width: 48px;
}
.dsur-track > i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--dsw-alias-brand-primary);
}
.dsur-skeleton {
  height: 72px;
  border-radius: 8px;
  /* bg-layer-2 equals the card surface in the light theme, so a token-only fill
     is invisible there. Mixing currentColor keeps one rule readable in both. */
  border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
  background: color-mix(in srgb, currentColor 7%, transparent);
  animation: dsur-pulse 1.4s ease-in-out infinite;
}
@keyframes dsur-pulse { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .dsur-skeleton { animation: none; }
}
`

    /* ------------------------------------------------------------------ *
     * Icons
     * ------------------------------------------------------------------ */

    /**
     * Component-local stylesheet. The Client exposes no global style service,
     * so the rules ride the component tree: React unmounts the element with
     * the page, which is exactly the disposal lifetime the styles need.
     */
    function StyleTag() {
      return h('style', { 'data-usage-radar': '' }, CSS)
    }

    function PanelIcon(props) {
      const size = typeof props === 'number' ? props : (props?.size ?? 18)
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          'aria-hidden': 'true',
          style: { display: 'block' },
        },
        h('path', {
          d: 'M4 19V9.5M9.3 19V5M14.7 19v-6.5M20 19V8',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
        }),
        h('path', { d: 'M3 21h18', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', opacity: 0.55 }),
      )
    }

    /* ------------------------------------------------------------------ *
     * Pieces
     * ------------------------------------------------------------------ */

    function Stat(props) {
      return h(
        'div',
        { className: 'dsur-stat' },
        h('div', { className: 'dsur-stat-label', title: props.label }, props.label),
        h('div', { className: 'dsur-stat-value' }, props.value),
        props.note ? h('div', { className: 'dsur-stat-note' }, props.note) : null,
      )
    }

    function BalanceCard(props) {
      const balance = props.balance
      let body

      if (balance.status === 'loading') {
        body = h('div', { className: 'dsur-skeleton' })
      } else if (balance.data?.ok === true) {
        const wallets = Array.isArray(balance.data.wallets) ? balance.data.wallets : []
        // The host concatenates normal wallets then bonus wallets, so the normal
        // length is an exact split point. Older hosts omit `kind`; fall back to it
        // rather than comparing object identity, which never matches after JSON.
        const normalCount = Array.isArray(balance.data.normal) ? balance.data.normal.length : wallets.length
        const isBonus = (wallet, index) =>
          wallet.kind === undefined ? index >= normalCount : wallet.kind === 'bonus'
        body = h(
          'div',
          { className: 'dsur-wallets' },
          wallets.map((wallet, index) =>
            h(
              'div',
              {
                key: `${wallet.kind ?? 'x'}-${wallet.currency ?? 'x'}-${index}`,
                className: isBonus(wallet, index) ? 'dsur-wallet bonus' : 'dsur-wallet',
              },
              h(
                'div',
                { className: 'dsur-wallet-label' },
                isBonus(wallet, index) ? t('balanceBonus') : t('balanceNormal'),
              ),
              h('div', { className: 'dsur-wallet-value' }, money(wallet.balance, wallet.currency)),
            ),
          ),
        )
        if (wallets.length === 0) body = h('div', { className: 'dsur-notice' }, t('balanceFailed'))
      } else {
        const reason = balance.data?.reason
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
        h('h2', { className: 'dsur-card-title' }, t('balance')),
        body,
      )
    }

    function TrendCard(props) {
      const days = props.days
      const byDay = new Map(days.map((entry) => [entry.day, entry]))
      const series = []
      const today = new Date()
      for (let offset = CHART_DAYS - 1; offset >= 0; offset -= 1) {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset)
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

    function ModelTable(props) {
      const models = props.models
      const total = props.total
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
            h('th', { className: 'num' }, t('inputTokens')),
            h('th', { className: 'num' }, t('outputTokens')),
            h('th', { className: 'num' }, t('cacheRead')),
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
                h('div', { className: 'dsur-model-name' }, model.model),
                h('div', { className: 'dsur-provider' }, model.provider),
              ),
              h('td', { className: 'num', title: exact(model.totalTokens) }, compact(model.totalTokens)),
              h('td', { className: 'num' }, compact(model.inputTokens)),
              h('td', { className: 'num' }, compact(model.outputTokens)),
              h('td', { className: 'num' }, compact(model.cacheReadTokens)),
              h(
                'td',
                { className: 'num' },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'flex-end' } },
                  h('div', { className: 'dsur-track', style: { flex: '1 1 48px', maxWidth: '64px' } },
                    h('i', { style: { width: `${Math.max(share, 0.6)}%` } })),
                  h('span', { style: { minWidth: '40px' } }, `${share.toFixed(1)}%`),
                ),
              ),
            )
          }),
        ),
      )
    }

    /* ------------------------------------------------------------------ *
     * Page
     * ------------------------------------------------------------------ */

    function UsagePage() {
      const summary = useSummary()
      const balance = useBalance()
      const [, forceRender] = React.useState(0)

      React.useEffect(() => {
        const listener = () => forceRender((value) => value + 1)
        localeListeners.add(listener)
        return () => {
          localeListeners.delete(listener)
        }
      }, [])

      const data = summary.data
      const totals = data?.totals ?? null
      const byDay = Array.isArray(data?.byDay) ? data.byDay : []
      const byModel = Array.isArray(data?.byModel) ? data.byModel : []
      const todayKey = localDay(Date.now())
      const today = byDay.find((entry) => entry.day === todayKey)
      const last7 = byDay.filter((entry) => entry.day >= localDay(Date.now() - 6 * 86_400_000))
      const last30 = byDay.filter((entry) => entry.day >= localDay(Date.now() - 29 * 86_400_000))
      const sum = (rows) => rows.reduce((acc, row) => acc + (row.totalTokens ?? 0), 0)
      const cacheHit = totals && totals.inputTokens + totals.cacheReadTokens > 0
        ? percent(totals.cacheReadTokens, totals.inputTokens + totals.cacheReadTokens)
        : '—'

      return h(
        'div',
        { className: 'dsur-page' },
        h(StyleTag, null),
        h(
          'header',
          { className: 'dsur-head' },
          h(
            'div',
            { className: 'dsur-head-text' },
            h('h1', { className: 'dsur-title' }, t('title')),
            h('p', { className: 'dsur-subtitle' }, t('subtitle')),
          ),
          h(
            'div',
            { className: 'dsur-head-actions' },
            data ? h('span', { className: 'dsur-stamp' }, t('updated', { time: clockText(data.generatedAt) })) : null,
            h(
              'button',
              {
                type: 'button',
                className: 'dsur-button',
                onClick: () => {
                  summary.refresh()
                  forceRender((value) => value + 1)
                },
                disabled: summary.status === 'refreshing' || summary.status === 'loading',
              },
              summary.status === 'refreshing' || summary.status === 'loading' ? t('refreshing') : t('refresh'),
            ),
            h('a', { className: 'dsur-button', href: USAGE_PAGE, target: '_blank', rel: 'noreferrer' }, t('openUsage')),
          ),
        ),

        summary.status === 'error'
          ? h('div', { className: 'dsur-notice error' }, t('loadFailed', { message: summary.error ?? 'unknown' }))
          : null,

        h(BalanceCard, { balance }),

        summary.status === 'loading' && data === null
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
                h(Stat, { label: t('sessions'), value: exact(data?.sessions) }),
                h(Stat, { label: t('today'), value: compact(today?.totalTokens ?? 0), note: exact(today?.totalTokens ?? 0) }),
                h(Stat, { label: t('last7'), value: compact(sum(last7)), note: exact(sum(last7)) }),
                h(Stat, { label: t('last30'), value: compact(sum(last30)), note: exact(sum(last30)) }),
                h(Stat, { label: t('lastActivity'), value: dayText(data?.lastActivityAt) }),
              ),
            ),

        data === null ? null : h(TrendCard, { days: byDay }),

        data === null
          ? null
          : h(
              'section',
              { className: 'dsur-card' },
              h('h2', { className: 'dsur-card-title' }, t('byModel')),
              h(ModelTable, { models: byModel, total: totals?.totalTokens ?? 0 }),
            ),

        data !== null && byModel.length === 0 ? h('div', { className: 'dsur-notice' }, t('empty')) : null,
      )
    }

    /* ------------------------------------------------------------------ *
     * Plugin
     * ------------------------------------------------------------------ */

    const inject = ['slots']

    function apply(ctx) {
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
        }, 'usage-radar: locale')
      })

      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          {
            name: 'sidebar.panellist',
            id: 'usage-radar',
            order: 35,
            label: () => t('entryTitle'),
          },
          PanelIcon,
        ),
      )

      ctx.slots.inject('main', () =>
        ctx.slots.register({ name: 'main', key: 'usage-radar' }, UsagePage),
      )

      ctx.effect(() => {
        const commands = ctx.get('commandUi')
        if (commands === undefined || typeof commands.register !== 'function') return () => {}
        const dispose = commands.register({
          name: 'usage-radar',
          description: () => t('entryTitle'),
          available: () => true,
          ui: {
            kind: 'action',
            run: () => {
              try {
                ctx.get('layout')?.selectPanel?.('usage-radar')
              } catch {}
            },
          },
        })
        return () => dispose()
      }, 'usage-radar: open command')
    }

    return { inject, apply }
  },
})
