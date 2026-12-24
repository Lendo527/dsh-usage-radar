# Changelog

## 0.4.3

- **DSH 0.4 兼容**：`engines.dsh` 与 `dsh.compatibility.dsh` 扩为 `>=0.3.0-rc.2 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`，保留对 `0.3.0-rc.2` 起的 `0.3.x` 支持，并允许 `0.4.0-alpha.1` 起的 `0.4.x`；`dsh.compatibility.dshReleases` 记录 `0.4.0-alpha.1` 为 `compatible`。
- **客户端版本对齐**：余额请求的 `AccountClientMetadata.version`（`x-client-version`）由 `0.3.0-rc.2` 更新为实测的 `0.4.0-alpha.1`，不再上报过期的宿主版本；Host 冒烟增加对该字段及 locale / timezoneOffset 的断言。
- **0.4.0 运行时核对**：确认 `sidebar.footer.action`、`shell.overlay`、`conversation.composer.dock`、`conversation.chat.turnTail` 四个槽位与 `webServer.register` / `deepseekAccount.getBalance` / `costMeter` 可选降级在 0.4.0-alpha.1 上按原契约工作；纯 Web 的 Client 注册方式与 `session.v4.jsonl.zstd` 日志格式未变。
- README 补充兼容范围与本版实测说明。

## 0.4.2

- **轮次尾部紧凑读数**：中文用量段去掉空格，显示 `本轮预估  消耗3679.23万tok  花费¥11.66元  花费420.27积分(WorkBuddy)`；各组之间仍保留两个真实空格。

## 0.4.1

- **页脚读数留白**：左下角改为 `今日消耗 4.70亿  花费242.83元`，用量与花费之间保留两个真实空格，并由 `white-space: pre` 渲染，避免被 HTML 折叠成一个空格。
- **浮层固定沿用侧栏锚点**：会话输入框底部的余额快捷入口只复开同一个面板，锚点始终取侧栏 `sidebar.footer.action` 入口，不再贴着输入框换位置。
- **轮次尾部文案对齐**：统一为 `本轮预估  消耗 3679.23万 tok  花费¥11.66元  花费420.27积分(WorkBuddy)`；`token` 简写为 `tok`，第三方渠道括号改为半角，各组之间保留双空格；Trae 估算仍带 `≈`，未上报积分仍明确显示 `积分未记账(渠道)`。
- **同时发布 GitHub 与 npm**：版本升到 `0.4.1`，每次改动验证后推送 `master` 并执行 `npm publish`。

## 0.4.0

- **页脚实时读数**：左下余额统一保留两位小数；今日读数改为 `今日：消耗… 花费…元`，其中花费按 DeepSeek 模型牌价估算并覆盖官方账户、WorkBuddy、Trae 等第三方渠道。面板中的总消耗/今日消耗、总均价与 14 天读数同步到同一估算口径，脚注改为「含第三方渠道」。
- **每个轮次尾部的本轮预估**：新增 Host 只读路由 `/plugins/usage-radar/turn`，按会话与 `startSeq..endSeq` 增量读取持久化日志（只看请求区间内的用量记录），返回该轮 token、估算 ¥ 花费和分渠道上报积分；Client 注册 `conversation.chat.turnTail`，在回复底部显示 `本轮预估 消耗…token 花费¥…元 花费…积分（WorkBuddy）`。金额固定两位小数；WorkBuddy 用实际 `workbuddyCredits`，Trae 按账号累计积分占比估算并带 `≈`，无上报时显示「积分未记账」而非填零。刚完成的轮次若日志尚未落盘会短时重试；完成的轮次按会话+序号区间缓存；接口拒绝非法 sessionId / 负序号 / 逆序区间并仅允许 GET/HEAD。若装了 `dsh-cost-meter`，可选调用其 `getTurnCost()` 取原生 `costCny` 作为额外汇总口径（可覆盖它定价的非 DeepSeek 模型），失败时静默回退本地 DeepSeek 牌价。
- **会话输入框底部余额快捷入口**：`BalanceCard` 在赠送额度下方新增「会话底部展示」复选框，偏好写入当前浏览器的 `localStorage`（默认关闭）。开启后注册 `conversation.composer.dock`（order -10），原生「轮次 / 步数」统计之前显示同字号、同次要文本颜色的两位小数余额；点击复用悬浮窗开关，不会新增页面或跳转。
- **今日消耗也带用量明细**：在今日消耗卡片末尾新增默认折叠的「用量明细」，给出输入、输出、缓存读取、缓存命中率、缓存写入、推理与步数，和总量明细采用同一可读单位与精确值。
- **测试与发布文本**：Host 冒烟增加临时 zstd 夹具验证逐轮路由的 seq 过滤、计价/积分与错误分支；Client 冒烟补齐四槽位、两位小数、页脚文案、今日明细、底部余额开关持久化与点击联动、逐轮预估/Trae 估算/未记账分支；README、locale 说明与包版本同步到 0.4.0。

## 0.3.0

- **入口改为靠左单行**：`sidebar.footer.action` 不再被父容器居中；钱包图标、账户余额、今日用量横排，窄栏仍只留状态点。
- **总 Token 改名总消耗，按模型拆分**：每个模型显示用量、花费或积分消耗、每百万 Token 均价、用量占比条。DeepSeek 官方账户按官方人民币牌价估算 CNY 花费（区分 UTC 工作日高峰与周末空闲）；WorkBuddy 读取每条 `usage.workbuddyCredits` 并注明上报覆盖步数；Trae 日志不记积分，可选读取 Trae 连接器账号累计积分并按 Token 占比估算，带 `≈` 标注；没装连接器时明确显示「积分未记账」。
- **新增今日消耗**：紧跟总消耗下方，同样按模型拆分，Host 新增 `todayByModel` 与按天/按模型的 `byDayModels`，`byDay` / `byModel` 增加 `costCny`、`credits` 与各自计价/积分的 Token 覆盖字段。
- **移除「打开用量页」按钮**：面板不再挂 `platform.deepseek.com/usage` 的 CTA。
- **账户余额标题右侧新增充值**：跳转 `platform.deepseek.com/top_up`。
- **重做近 14 天走势**：悬停、聚焦或点按柱形，下方读数显示当天用量（中文万/亿、英文 K/M/B）、估算花费或积分（与今日消耗同口径，包含 Trae 估算并标 `≈`）、步数；顶部给 14 天合计与日均，峰值写法本地化。
- **可读性优化**：把输入/输出/缓存读取/命中率/会话数/近 7 天/近 30 天/最近活动收进默认折叠的「用量明细」，面板内容仍是滚动容器；所有类名保持 `dsur-` 前缀；费用、积分与估算口径在行内和脚注标明。
- 测试：Host 冒烟增加费用/积分/今日分模型守恒断言；Client 冒烟用含三家模型的 fixture 验证单行入口、总消耗/今日消耗行、充值链接、移除旧 CTA、14 根可交互柱与当日可读读数、可选 Trae 账号积分估算。

## 0.2.0

- **入口改到侧栏底部**：不再占用左上角的插件位（原来会多出一行），改为 `sidebar.footer.action` 槽位，和参考插件一样固定在左下角。侧栏收窄时只剩一个状态点。
- **入口直接显示读数**：底部那一行同时给账户余额和今日 Token，不用点开就知道今天烧了多少。
- **点开是浮层面板**：`shell.overlay` 上的 `position: fixed` 面板，贴着入口所在那一列的右侧展开；视口不够宽时回落到入口上方，窄屏下铺满底部。Esc / 点遮罩 / 再点入口都能关。
- 面板内部改为滚动容器，内容再长也不会把面板顶出视口。
- 两个槽位是各自独立的挂载点，状态改用模块级 store 共享（`useSyncExternalStore`），入口和面板永远看到同一份快照。

## 0.1.1

- 余额缓存改为 stale-while-revalidate：缓存过期时先返回上一份已知good快照、后台再刷新，面板不再卡在余额骨架屏上。

## 0.1.0

首个版本。

- 左侧栏新增「用量雷达」入口，点开是整页视图。
- 汇总 `$DSH_HOME/sessions/**/session.v4.jsonl.zstd` 中全部会话的 Token 用量：输入、输出、缓存读取、缓存写入、总 Token。
- 今日 / 近 7 天 / 近 30 天三个口径，侧栏与页面顶部同步展示。
- 近 30 天按天柱状走势，悬停显示当天精确数值。
- 按模型分组的用量表：总量、输入 / 输出 / 缓存读取拆分与占比。
- 缓存命中率 `cacheRead / (input + cacheRead)`。
- 账户余额卡片，走宿主 `deepseekAccount` 服务；未登录时给提示而非空白。
- 一键跳转 `platform.deepseek.com/usage`。
- 自带 zstd 多帧扫描器，避免 `zlib.zstdDecompress` 只解首帧导致的数据缺失。
