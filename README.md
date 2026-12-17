# 用量雷达 / Usage radar

在 DeepSeek Harness 左侧栏底部新增一个入口：一行显示 **钱包图标 + 账户余额 + 今日用量**，点开后浮出面板，把余额、总消耗、今日消耗和近 14 天走势放在一起看。

- **入口贴左、单行读数**：`sidebar.footer.action` 槽位里 `align-self:flex-start`，图标、余额、今日用量横排而不是两行堆叠；侧栏收窄成图标栏时只留状态点。
- **总消耗按模型拆分**：每个模型给用量、费用或积分、平均每百万 Token 费用或积分，以及用量占比条。
  - **DeepSeek 官方账户**：按 DeepSeek 官方人民币牌价估算花费（区分高峰/空闲时段），显示金额与 `均价 ¥/百万`。
  - **WorkBuddy**：读取每条 assistant 消息里的 `usage.workbuddyCredits`，显示积分消耗与 `均价 积分/百万`。
  - **Trae**：会话日志本身不记录积分。若本机装了 `dsh-connect-trae`，可选读取其只读用量快照里的账号累计消耗，按 Token 占比分摊到模型并带 `≈` 标记；没装时显示「积分未记账」，不猜数。
- **今日消耗**：紧跟在总消耗下方，用同样的模型拆分口径展示今天的数据。
- **近 14 天每日消耗**：悬停、聚焦或点按任意柱形，下方读数会显示当天用量（中文用 `万 / 亿`，英文用 `K / M / B`）、花费或积分、步数；顶部给 14 天合计与日均。
- **账户余额**：走宿主 `deepseekAccount` 服务，同一张卡片标题右侧有「充值」按钮，跳到 `platform.deepseek.com/top_up`；未登录时给提示而不是空白。
- **可折叠明细**：输入、输出、缓存读取、缓存命中率、会话数、近 7 天 / 近 30 天和最近活动仍保留在「用量明细」里，默认收起，不挤占主视图。

## 数据口径与限制

| 指标 | 来源 | 说明 |
| --- | --- | --- |
| Token 用量 | `$DSH_HOME/sessions/**/session.v4.jsonl.zstd` 的 `assistant/message.usage` | 本机全部会话汇总；不采集任何上传 |
| DeepSeek 花费 | 官方人民币牌价（元 / 百万 Token） | Flash：空闲 0.02 / 1 / 4，高峰 0.15 时段翻倍；Pro：0.15 / 4.5 / 13.5。工作日 UTC 01–04、06–10 按高峰，周末空闲；未处理中国公众假期，也未计入折扣、赠送额度或平台实际账单，界面统一标 `≈` |
| WorkBuddy 积分 | 每条 `usage.workbuddyCredits` | 只有上报了该字段的步才计积分；早期日志没有该字段，界面给覆盖步数说明。均价只除以这些已上报请求的 Token |
| Trae 积分 | 可选：`/plugins/dsh-connect-trae/usage` 的 `credits.consumed` | 会话日志无逐步积分。账号累计消耗按登录日志内的 Token 占比分摊，今日也按同一比例估算，界面统一标 `≈` 并注明并非逐步账单；未安装 Trae 插件则显示未记账 |

余额 30 秒成功缓存 / 5 秒失败缓存，过期后先返回上一份已知结果再后台刷新；用量扫描 20 秒 TTL，日志变化立即重读。

## 安装

```bash
# 从本地目录（开发时）
dsh plugin --profile desktop add /path/to/dsh-usage-radar

# 从 npm
dsh plugin --profile desktop add dsh-usage-radar
```

或在 Web UI 的插件市场里搜索 `dsh-usage-radar` 安装。装好后左侧栏**底部靠左**会出现一行入口；点开面板后 Esc、点遮罩、点关闭都能收起。

## 两个半边

| 半边 | 文件 | 做什么 |
| --- | --- | --- |
| Host | `index.js` | 扫描会话日志汇总用量、按模型/按天费用与积分；注册两条只读同源路由 `/plugins/usage-radar/summary`、`/plugins/usage-radar/balance` |
| Client | `client.js` | 注册 `sidebar.footer.action` 入口与 `shell.overlay` 浮层面板；可选读取 Trae 用量快照；样式表注入后随卸载移除 |

bundle 插件不能给 Client 新增 Remote capability，所以 Host 的数值走 `webServer` 只读路由交给前端。

## 会话日志为什么需要手写 zstd 帧扫描

会话日志是**多帧拼接**的 zstd 容器，`zlib.zstdDecompress` 只解第一帧就停，会静默丢掉后面所有会话内容。`index.js` 里的 `scanZstdFrames()` 逐帧走帧表再解码，末帧被截断时保留已解出的部分。

## 配置

无需配置。所有路由只读，没有写操作；充值跳转由浏览器打开官方页面。

## 许可

MIT。见 [LICENSE](LICENSE)。

## 开发

```bash
node scripts/smoke-host.mjs ./index.js      # Host：假 Cordis 上下文，路由 + 失败分支 + 费用/积分汇总不变量
node scripts/smoke-client.mjs ./client.js   # Client：槽位注册、单行入口、面板、趋势读数、积分估算与卸载
```

两个脚本都不需要 DSH 进程或浏览器，退出码非 0 即失败。Client 冒烟会用假 `fetch` 喂一份含 DeepSeek / WorkBuddy / Trae 的摘要与 Trae 账号积分快照，断言入口是单行、总消耗与今日消耗按模型分组、充值链接存在、旧的打开用量页按钮已移除、14 根柱可交互且日读数是换算后的单位。

## 发布

```bash
# 需要 PAT（classic 勾 repo，或 fine-grained 勾
# Administration:write + Contents:write）
GITHUB_TOKEN=ghp_xxx node scripts/publish.mjs

# 只看它会做什么
GITHUB_TOKEN=ghp_xxx node scripts/publish.mjs --dry-run
```

脚本会建 `Lendo527/dsh-usage-radar`、推 `master`、打 `dsh-plugin` topic；推完立即把 token 从 remote URL 里抹掉，不落盘。随后到 [dsh.so/submit](https://dsh.so/submit) 粘贴仓库 URL，跑完检查提交审核。仓库名必须保持 `dsh-usage-radar`。
