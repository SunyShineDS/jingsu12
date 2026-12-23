# 劲塑 12 · 运营与远程维护

- 线上：<https://sunyshineds.github.io/jingsu12/>
- 仓库：<https://github.com/SunyShineDS/jingsu12>
- 本地目录：`C:\Users\sunny\Workplace\对话_健身建议依据\male-shape\`
- 独立于 `qingying28`：不要改对方仓库或本地 `app/`。

## 日常改内容：只改 `content.json`

不需要改代码或重新发布。GitHub 网页打开 `content.json` → 编辑 → 提交；用户下次打开自动拉取新内容（离线时用缓存）。

- 改公告：`"notice": "文字"` 或 `{"text":"…","label":"查看","url":"…"}`；取消设 `null`
- 改动作/组次/要点/替代：`workouts.A/B/C.exercises[]`
- 改视频：`videos[]` 里的 `bvid` / `title` / `owner` / `duration`
- 改阶段参数：`phases[]`（`weeks`、`setsMain`、`setsAccessory`、`rir`、`note`）
- 改每日安排：`schedule`（键为 JavaScript 的星期：0=周日，1=周一 … 6=周六）
- 改饮食：`nutrition`
- 改常见问题：`faq`
- 改完把 `version` 加一（例如 `2026-12-22.2`）

校验：必须是合法 JSON（不能有注释、结尾不能多逗号）。

## 改代码 / 图标 / 视频封面

1. 修改文件。
2. 把 `sw.js` 的 `CACHE = 'jingsu12-vN'` 版本号加一（同时把 `app.js` 里的 `CACHE_NAME` 改成同一个值）。
3. 如果新增了图标等静态文件，把它加进 `sw.js` 的 `ASSETS` 和 `app.js` 的 `ASSETS`。
4. 提交到 `main`，GitHub Pages 自动部署。
5. 用户重新打开即可；已打开的页面顶部会提示“新版本已就绪 → 立即刷新”。

## 数据与同源注意

- 数据键：`jingsu12.v1`（打卡/训练组/指标）、`jingsu12.backups.v1`（最近 5 份）、`jingsu12.content.v1`（内容缓存）、`jingsu12.ui.v1`（当前页签/训练位置，同日有效）
- 缓存名：`jingsu12-v5`，只删除 `jingsu12-` 前缀旧缓存
- 性能策略：页面先用本机 `jingsu12.content.v1` 立即渲染，`content.json` 5 秒超时后台更新；不会因为 GitHub Pages 慢而卡在加载页
- 训练恢复：当前动作序号会存 `jingsu12.ui.v1`；iOS 切后台/刷新后自动回到训练模式；组次输入在 160ms 内落盘
- GitHub Pages 项目站在同一个源 `sunyshineds.github.io` 下，`localStorage` 按源共享，所以**绝不能**使用 `qingying28` 的键名或缓存名
- 注意：`qingying28` 旧版 service worker 在激活时会删除该源下所有非自身的缓存，可能清掉 `jingsu12-*` 缓存；本应用每次联网打开都会重新写入自己的缓存（`warmCache`），数据（localStorage）不受影响。若需要完全隔离离线缓存，可考虑把本应用部署到独立域名/Netlify/Cloudflare Pages。

## 回滚

- 内容改坏：GitHub 上回退该次 `content.json` 提交
- 代码发坏：`git revert` 或 GitHub Revert，重新部署
- 紧急停公告：`notice` 改回 `null`
- 数据损坏：用户端“我的 → 恢复备份”或导入之前导出的 JSON

## 视频链接

所有 `bvid` 已逐个调用 B 站 `view` 接口核验可访问（2026-12-22）。B 站视频可能下架；失效时替换 `bvid` 或删除该条 `videos`，不改代码。应用使用 B 站官方嵌入播放器 `https://player.bilibili.com/player.html?bvid=...` 在站内播放，并提供“在 B 站打开”外链兜底；不下载、不二次上传；视频版权归原作者。
