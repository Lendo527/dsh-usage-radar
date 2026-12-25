# 用量雷达 / Usage radar

在 DeepSeek Harness 左侧栏底部新增一个入口：一行显示 **钱包图标 + 账户余额 + 今日消耗与估算花费**，点开后浮出面板，把余额、总消耗、今日消耗、用量明细和近 14 天走势放在一起看；每个对话轮次尾部还会显示本轮预估，输入框底部可选显示余额快捷入口。

- **入口贴左、单行读数**：`sidebar.footer.action` 槽位里 `align-self:flex-start`，图标、两位小数余额、今日消耗与花费横排成一行，例如 `¥73.77 今日消耗 4.70亿  花费242.83元`（用量与花费之间是两个真实空格，不是会被折叠的单个空白）；侧栏收窄成图标栏时只留状态点。入口激活后每 5 秒在后台自动刷新，面板关着也会更新；不依赖 `document.visibilityState`，页面隐藏或窗口被遮挡时仍持续轮询（由浏览器自身节流），重新可见、页面恢复或窗口重新获得焦点时立即补刷。
- **总消耗按模型拆分**：每个模型给用量、费用或积分、平均每百万 Token 费用或积分，以及用量占比条。
  - **花费**：DeepSeek 模型统一按官方人民币牌价估算（区分高峰/空闲时段），**包含 WorkBuddy / Trae 等第三方渠道**，显示金额与 `均价 ¥/百万`；非 DeepSeek 定价表之外的模型不臆造价钱。
  - **WorkBuddy**：读取每条 assistant 消息里的 `usage.workbuddyCredits`，在花费之外显示积分消耗与 `均价 积分/百万`。
  - **Trae**：会话日志本身不记录积分。若本机装了 `dsh-connect-trae`，可选读取其只读用量快照里的账号累计消耗，按 Token 占比分摊到模型并带 `≈` 标记；没装时显示「积分未记账」，不猜数。
- **今日消耗**：紧跟在总消耗下方，用同样的模型拆分口径展示今天的数据，卡片末尾也有自己的「用量明细」。
- **每个轮次尾部本轮预估**：`conversation.chat.turnTail` 在回复底部显示 `本轮预估  消耗3679.23万tok  花费¥11.66元  花费420.27积分(WorkBuddy)`，各段之间保留两个真实空格，用量段内不留空格。金额固定两位小数；WorkBuddy 用该轮日志上报的 `workbuddyCredits`；Trae 按当前账号累计积分与全局 Token 占比估算并标 `≈`；未上报积分的第三方轮次明确显示 `积分未记账(渠道)`。若本机装了 `dsh-cost-meter`，逐轮路由会选读其 `getTurnCost()` 的原生 CNY 估算（带 `costSource: cost-meter`），可覆盖它已定价的非 DeepSeek 模型；服务缺失、未命中或失败时回退本地 DeepSeek 牌价，不阻塞轮次行。
- **会话输入框底部余额（可选）**：余额卡片「赠送额度」下方新增「会话底部展示」勾选框。开启后在 `conversation.composer.dock` 最左、原生「轮次」统计之前显示同字号同颜色的余额金额（两位小数），点击同样调起悬浮窗；弹出位置固定沿用侧栏底部入口的锚点（同一左边距与底边距），不跟随输入框或触发器移动。偏好保存在本浏览器 `localStorage` 的 `dsh-usage-radar.composer-balance`，默认关闭。
- **近 14 天每日消耗**：悬停、聚焦或点按任意柱形，下方读数会显示当天用量（中文用 `万 / 亿`，英文用 `K / M / B`）、花费或积分、步数；顶部给 14 天合计与日均。
- **账户余额**：走宿主 `deepseekAccount` 服务，同一张卡片标题右侧有「充值」按钮，跳到 `platform.deepseek.com/top_up`；未登录时给提示而不是空白。
- **可折叠明细**：输入、输出、缓存读取、缓存命中率、会话数、近 7 天 / 近 30 天和最近活动仍保留在「用量明细」里，默认收起，不挤占主视图。

## 数据口径与限制

| 指标 | 来源 | 说明 |
| --- | --- | --- |
| Token 用量 | `$DSH_HOME/sessions/**/session.v4.jsonl.zstd` 的 `assistant/message.usage` | 本机全部会话汇总；不采集任何上传 |
| 估算花费 | 官方人民币牌价（元 / 百万 Token），按模型名应用于所有渠道 | Flash：空闲 0.02 / 1 / 4，高峰 0.15 时段翻倍；Pro：0.15 / 4.5 / 13.5。工作日 UTC 01–04、06–10 按高峰，周末空闲；覆盖 DeepSeek 模型在官方账户、WorkBuddy、Trae 的用量，未定价模型不估算；未处理中国公众假期，也未计入折扣、赠送额度或平台实际账单。面板明细标 `≈`，逐轮与页脚统一两位小数 |
| WorkBuddy 积分 | 每条 `usage.workbuddyCredits` | 只有上报了该字段的步才计积分；早期日志没有该字段，界面给覆盖步数说明。均价只除以这些已上报请求的 Token |
| Trae 积分 | 可选：`/plugins/dsh-connect-trae/usage` 的 `credits.consumed` | 会话日志无逐步积分。账号累计消耗按登录日志内的 Token 占比分摊，今日也按同一比例估算，界面统一标 `≈` 并注明并非逐步账单；未安装 Trae 插件则显示未记账 |

余额 20 秒成功缓存 / 5 秒失败缓存，过期后先返回上一份已知结果再后台刷新；用量扫描 10 秒 TTL，过期后同样先返回上一份已知结果再后台扫描，日志变化立即重读。Client 每 5 秒自动拉取一次同源快照，不因页面报告隐藏而暂停，同一时刻只有一个在途请求。

## 安装

```bash
# 从本地目录（开发时）
dsh plugin --profile desktop add /path/to/dsh-usage-radar

# 从 npm
dsh plugin --profile desktop add dsh-usage-radar
```

或在 Web UI 的插件市场里搜索 `dsh-usage-radar` 安装。装好后左侧栏**底部靠左**会出现一行入口；点开面板后 Esc、点遮罩、点关闭都能收起。

兼容 DSH `0.3.0-rc.2` 起的 `0.3.x` 与 `0.4.0-alpha.1` 起的 `0.4.x`；0.4 系列已在 `0.4.0-alpha.1` 实测侧栏、浮层、输入框底部余额与轮次尾部四个槽位，以及余额和用量只读路由。

## 两个半边

| 半边 | 文件 | 做什么 |
| --- | --- | --- |
| Host | `index.js` | 扫描会话日志汇总用量、按模型/按天费用与积分，并保留逐条用量记录；注册只读同源路由 `/plugins/usage-radar/summary`、`/plugins/usage-radar/balance`、`/plugins/usage-radar/turn` |
| Client | `client.js` | 注册 `sidebar.footer.action` 入口、`shell.overlay` 面板、`conversation.chat.turnTail` 轮次预估与 `conversation.composer.dock` 可选余额；读取 Trae 用量快照；样式表注入后随卸载移除 |

bundle 插件不能给 Client 新增 Remote capability，所以 Host 的数值走 `webServer` 只读路由交给前端。

## 会话日志为什么需要手写 zstd 帧扫描

会话日志是**多帧拼接**的 zstd 容器，`zlib.zstdDecompress` 只解第一帧就停，会静默丢掉后面所有会话内容。`index.js` 里的 `scanZstdFrames()` 逐帧走帧表再解码，末帧被截断时保留已解出的部分。

## 配置

无需 Host 配置。所有路由只读，没有写操作；充值跳转由浏览器打开官方页面。「会话底部展示」只是浏览器本地偏好，不写日志或账户。

## 许可

MIT。见 [LICENSE](LICENSE)。

## 开发

```bash
node scripts/smoke-host.mjs ./index.js      # Host：假 Cordis 上下文，路由 + 失败分支 + 费用/积分汇总不变量 + 临时日志逐轮 seq 区间
node scripts/smoke-client.mjs ./client.js   # Client：四个槽位、单行入口、面板、今日明细、底部余额开关与逐轮预估
```

两个脚本都不需要 DSH 进程或浏览器，退出码非 0 即失败。Host 冒烟在系统临时目录写入一份 zstd 会话日志，校验 `/turn` 只看请求的 seq 区间、跨渠道估算花费与 WorkBuddy 积分，并覆盖非法参数、越界序号、未知会话和 405；同时用假 `costMeter` 验证安装时的覆盖、入参范围和抛错回退，并断言余额请求携带的客户端版本为 `0.4.0-alpha.1`。Client 冒烟用假 `fetch` 喂 DeepSeek / WorkBuddy / Trae fixture，断言两位小数余额、页脚双空格、今日用量明细、底部余额默认关闭/勾选持久化/点击回调、侧栏与会话入口共用同一浮层坐标、逐轮双空格文案与缓存、Trae 估算和未记账分支，并驱动假计时器与可见性事件验证页脚在面板关闭时自动刷新、新鲜快照也会按周期轮询、页面报告隐藏时仍更新页脚、重新可见立即补刷与卸载清理，最后卸载清理。

## 发布

```bash
# 需要 PAT（classic 勾 repo，或 fine-grained 勾
# Administration:write + Contents:write）
GITHUB_TOKEN=ghp_xxx node scripts/publish.mjs

# 只看它会做什么
GITHUB_TOKEN=ghp_xxx node scripts/publish.mjs --dry-run
```

脚本会建 `Lendo527/dsh-usage-radar`、推 `master`、打 `dsh-plugin` topic；推完立即把 token 从 remote URL 里抹掉，不落盘。随后到 [dsh.so/submit](https://dsh.so/submit) 粘贴仓库 URL，跑完检查提交审核。仓库名必须保持 `dsh-usage-radar`。

每次改动验证后同时更新两端：

```bash
git push origin master
npm publish --access public   # 先确认 npm whoami 已登录；已发布版本号必须递增
```

发布后用 `git ls-remote origin refs/heads/master` 与 `npm view dsh-usage-radar version` 核对远端提交和 npm 最新版本。
