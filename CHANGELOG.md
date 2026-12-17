# Changelog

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
