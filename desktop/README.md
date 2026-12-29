# 发了么 · Windows 桌面源码 1.1.0

[返回首页](../README.md) · [Electron 主进程](app/main/electron-main.js) · [界面](app/ui) · [离线测试](tests) · [变更记录](../CHANGELOG.md)

桌面端负责账号与分组、草稿、图文和视频分发、排期、发布记录与互动。只想试用视频清单时，可直接打开仓库里的 [离线演示](../demo/README.md)。

This directory contains the Windows desktop source, platform adapters and offline tests. The ZIP does not include an installer, account data or sign-in sessions. Run the checks below from the repository root with Node.js. They use local samples and do not publish posts.

## 评审版离线检查

在仓库根目录运行 `node --test` 校验当前源码的 [评审摘要](review.sha256) 和原验收记录。评审摘要仅用于识别文件变化。下列测试使用虚构账号，浏览器依赖按文末设置。

```sh
node desktop/tests/xhs-home-identity.cjs
node desktop/tests/xhs-recovery.cjs
node desktop/tests/xhs-recovery.cjs --layouts
node desktop/tests/bili-once-ui.cjs
node desktop/tests/bili-once.cjs
node desktop/tests/bili-preview.cjs
node desktop/tests/bili-profile.cjs
node desktop/tests/bili-works.cjs
node desktop/tests/bili-visibility.cjs
node desktop/tests/bili-update.cjs
```

## 原版 1.1.0 的快照验证

以下 `verify-build.cjs` 命令只适用于原始快照（提交 `9574998`）。在评审版上执行会报告摘要不匹配。原验收结果只属于该快照。

在仓库根目录运行以下命令，已用 Node.js 24.13.0 验证。无需启动 Electron 或连接平台。

```sh
node desktop/verify-build.cjs
node desktop/tests/xhs-topics17.cjs
node desktop/tests/series-pack17.cjs
node desktop/tests/bridge17.cjs
```

第一条命令核对程序文件和测试脚本的摘要，读取已有的验收记录。其余三条实际执行话题选择、清单生成、主窗口接口和回执写盘测试。它们使用虚拟账号和模拟平台。完整测试的环境要求见文末。

本次同步的维护版本为 `53ab751`。[程序摘要](audit/accepted.sha256)对应 `app/` 下的 218 个文件，包括运行入口 [package.json](app/package.json)。保留了本机验收时的目录结构与文件内容。版本号和程序摘要可用于比对离线下载的源码。

## 开发环境

| 目录 | 用途 |
| --- | --- |
| [app/main](app/main) | Electron 主进程、本机服务、平台适配器和数据存储 |
| [app/ui](app/ui) | 工作台、账号空间、发布编辑器和发布记录 |
| [build-series.cjs](build-series.cjs) | 将本地稿件整理成图文批次清单 |
| [tests](tests) · [ux](ux) · [legacy](legacy) | 离线回归、交互检查和旧数据格式测试 |
| [audit](audit) | 本次源码快照的程序摘要和离线验收记录 |

此版本的 Windows 运行环境使用 Electron 31.7.7、puppeteer-core 24.43.1。部分浏览器操作需要本机 Chrome，媒体探测与转码依赖 ffprobe、FFmpeg。仓库不捆绑这些运行时或打包后的可执行文件。

如需研究桌面界面，请在独立的 Windows 测试环境中运行，使用空数据目录和虚拟账号。程序会访问本机服务并创建浏览器分区，默认可能找到已有的本机账号库。本版在 [Electron 入口](app/main/electron-main.js) 中为兼容性关闭了 Chromium 沙箱，调试时只使用可信的测试内容。请勿连接日常使用的浏览器配置或导入真实会话。

在独立环境的仓库根目录打开 PowerShell，以下示例将运行时和测试数据存放在仓库之外，使用单独的本机端口。安装依赖需要联网，启动桌面端也可能连接外部服务。

```powershell
$workspace = Join-Path $env:TEMP ("faleme-dev-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $workspace | Out-Null
npm install --prefix $workspace --no-save --no-package-lock electron@31.7.7 puppeteer-core@24.43.1
if ($LASTEXITCODE) { throw "Dependency installation failed" }
$env:NODE_PATH = Join-Path $workspace "node_modules"
$env:DOUYA_ALLOW_DIR_OVERRIDE = "1"
$env:DOUYA_DATA_DIR = Join-Path $workspace "data"
$env:DOUYA_PORT = "17788"
& (Join-Path $workspace "node_modules\.bin\electron.cmd") (Resolve-Path .\desktop\app).Path
```

在测试完成后从托盘菜单退出，关闭这个 PowerShell 窗口。不要向仓库或问题区上传账号库、登录状态、模型密钥、个人稿件或日志。有关第三方许可见[来源与致谢](../NOTICE.md)。

## 小红书图文批次

在桌面版「一键分发 → 图文发布 → 图文批次与进度」选择本地清单。先看账号、每篇的文案、话题、图片顺序、原创与 AI 声明，再核对时段和跳篇规则。只有在主窗口勾选、核对并通过本机确认框后，发了么才会在时段内上传和公开提交。清单文件本身不授权，也不调用旧命令服务。

每篇使用一个 UTF-8 JSON 文件。图片放在清单目录内，可以放子目录。以下仅为格式示例。

```json
{
  "account": "示例编辑室",
  "title": "手工日记",
  "description": "记录今天的编织步骤。",
  "topics": ["手工创作"],
  "collection": "",
  "ai": false,
  "original": true,
  "images": ["封面.jpg", "步骤.jpg"]
}
```

在 `desktop/` 目录用 `node build-series.cjs 输出.json 开始时间 截止时间 间隔分钟 ordered 分组或- 第一篇.json 第二篇.json` 生成清单。两个时间均用同一天的北京时间，格式为 `YYYY-MM-DDTHH:mm:ss+08:00`。按命令给出的先后顺序排列，一批同一个账号。工具只检查新稿和本地图片，遇到原提交锁、历史回执、重复稿、过期或同名输出会停止。真实账号和素材不要提交进仓库。

- `ordered` 要求按顺序执行。仅在确认各篇独立时使用 `allow-skip`。
- 指定话题未匹配、且确知没有提交时，30 秒后重新预检一次。仍不匹配时保留两次回执。允许跳篇则等待一个间隔再继续，强制顺序或多篇均失败时暂停。不会删掉或替换指定话题。
- 结果不明、身份或素材变化、触发验证、回执或进度不完整时，先查原账号的发布记录与作品管理。不要删除历史锁。程序在提交前还会复核登录、直连和时间。
- 等待期间可暂停。已经开始的提交无法保证撤回。需要恢复时从同一入口重新选择原清单，按实际回执和剩余间隔继续。程序重启、备份恢复与导入都不会自行执行旧授权。批次目录或上一级的 `STOP` 文件可拦截后续操作。时段结束后不跨日补发。

## 排期测试与完整离线回归

以下命令在 `desktop/` 目录运行。先把 `NODE_PATH` 设为含有 Playwright 的单个 `node_modules` 目录，把 `BROWSER_BIN` 设为无头 Chromium 可执行文件的完整路径。排期测试会单独查找 Playwright，在同一个 PowerShell 窗口中显式指定模块目录即可。

```powershell
$env:RESCHEDULE_PLAYWRIGHT = Join-Path $env:NODE_PATH "playwright"
node tests/reschedule17.cjs
```

完整回归还需把 `LEGACYAPP` 指向只读的 `1.1.0-preview.3` 旧版 `app/` 目录，再执行 `node verify-build.cjs --test --serial`。仓库不含旧版对照样本。没有该样本时仍可运行排期测试和本文开头的四条检查。

本次快照的 24 组基础回归和 24 组专项使用虚拟数据。真实平台登录、话题服务、上传、公开发布、消息和回执仍需单独验证。

### B 站本人数据

在账号数据里选择单个账号，打开详情并点“只读预览”。只有导航名的账号可在符合条件时用本人确认的 UID 单次预览，不会绑定。账号和作品分别手动更新，概况列出各自采集时间、有效字段数和本批排行范围。未取得的值保持为空。身份不一致、切换中或需要验证时停止。测试使用离线页面和内存存储，未验证真实登录、页面或平台返回。

### 本人统计与来源

账号数据的“读取范围”按账号列出当前入口状态。“只读预检”使用所选账号的独立分区，仅读取可辨认的本人字段。企微客户数不作粉丝数，新预览入口不会启用自动任务。部分站点依赖实际页面提供可辨认的本人资料和完整标签，仿真通过不代表实站已验证。

近 30 天净增分列平台明示值和相隔 30 天的同源精确快照差。每日快照差要求北京日期相邻。报表、模拟、来源不明、缺报及约数不填补真实日增。缺失以空白或横线表示。作品发布日期与实际日播放分开。

以下脚本使用虚构数据。浏览器依赖与前文一致，在仓库根目录逐项运行。

```sh
node desktop/tests/owner-period.cjs
node desktop/tests/owner-daily.cjs
node desktop/tests/owner-comparable.cjs
node desktop/tests/owner-coverage.cjs
node desktop/tests/owner-source.cjs
node desktop/tests/owner-counts.cjs
node desktop/tests/owner-details.cjs
node desktop/tests/owner-card.cjs
node desktop/tests/owner-widgets.cjs
node desktop/tests/owner-fields.cjs
node desktop/tests/owner-manual.cjs
node desktop/tests/owner-enrich.cjs
node desktop/tests/owner-controls.cjs
node desktop/tests/owner-scope.cjs
```
