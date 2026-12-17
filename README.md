# 用量雷达 / Usage radar

在 DeepSeek Harness 左侧栏新增一个入口：点开后是一页**用量雷达**，把本机全部会话的 Token 用量和 DeepSeek 账户余额放在一起看。

- **汇总而非单会话**：扫描 `$DSH_HOME/sessions/**/session.v4.jsonl.zstd`，把每个会话里 `assistant/message` 的 `usage` 折进同一个账本。
- **今日 / 近 7 天 / 近 30 天**：侧栏入口和页面顶部都给这三个口径，不用自己算。
- **近 30 天走势**：按天柱状图，悬停显示当天精确值。
- **按模型分组**：每个模型的总量、输入 / 输出 / 缓存读取拆分和占比。
- **缓存命中率**：`cacheRead / (input + cacheRead)`，判断缓存到底有没有在省钱。
- **账户余额**：走宿主侧的 `deepseekAccount` 服务，和「设置 → 账户」同一个接口；未登录时给提示而不是空白。
- **一键打开官方用量页**：直接跳到 `platform.deepseek.com/usage`。

数据全部留在本机：用量是本机日志的汇总，余额是宿主代问平台接口，插件自身不上传任何内容。

## 安装

```bash
# 从本地目录（开发时）
dsh plugin --profile desktop add /path/to/dsh-usage-radar

# 从 npm
dsh plugin --profile desktop add dsh-usage-radar
```

或在 Web UI 的插件市场里搜索 `dsh-usage-radar` 安装。装好后左侧栏会出现柱状图图标，点开即用。

## 两个半边

| 半边 | 文件 | 做什么 |
| --- | --- | --- |
| Host | `index.js` | 扫描会话日志汇总用量；注册两条只读同源路由 `/plugins/usage-radar/summary`、`/plugins/usage-radar/balance`；余额带 30 秒成功缓存 / 5 秒失败缓存 |
| Client | `client.js` | 注册 `sidebar.panellist` 入口 + `main` 页面 + `usage-radar` 命令；组件内自带样式表 |

bundle 插件不能给 Client 新增 Remote capability，所以 Host 的数值走 `webServer` 只读路由交给前端——这是受支持的做法。

## 会话日志为什么需要手写 zstd 帧扫描

会话日志是**多帧拼接**的 zstd 容器，`zlib.zstdDecompress` 只解第一帧就停，会静默丢掉后面所有会话内容。`index.js` 里的 `scanZstdFrames()` 逐帧走帧表再解码，末帧被截断时保留已解出的部分。

## 配置

无需配置。刷新节奏是内置的：页面打开时 30 秒一次，余额 60 秒一次；Host 侧扫描另有 20 秒 TTL，日志没变就不重复读。

## 许可

MIT。见 [LICENSE](LICENSE)。

## 开发

```bash
node scripts/smoke-host.mjs ./index.js    # Host：假 Cordis 上下文，跑两条路由 + 全部余额失败分支
node scripts/smoke-client.mjs ./client.js # Client：假模块表，检查 slot 注册、图标、页面渲染与卸载
```

两个脚本都不需要 DSH 进程或浏览器，退出码非 0 即失败。

## 发布

```bash
# 1. 建远端仓库并推送（需要 PAT：classic 勾 repo，或 fine-grained 勾
#    Administration:write + Contents:write）
GITHUB_TOKEN=ghp_xxx node scripts/publish.mjs

# 只想看它会做什么
GITHUB_TOKEN=ghp_xxx node scripts/publish.mjs --dry-run
```

脚本会建 `Lendo527/dsh-usage-radar`、推 `master`、打 `dsh-plugin` topic；推完立即把 token 从 remote URL 里抹掉，不落盘。

然后到 [dsh.so/submit](https://dsh.so/submit) 粘贴仓库 URL，跑完检查提交审核。仓库名必须保持 `dsh-usage-radar`——dsh.so 要求仓库名 slug 化后等于插件 id。

