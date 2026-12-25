<div align="center">

<h1><img src="assets/home/faleme.svg" width="100%" alt="发了么 · FaLeMe"></h1>

**一键多平台分发**

[![下载项目 ZIP](assets/home/download.svg)](https://github.com/Fangx-AI/FaLeMe/archive/refs/heads/main.zip)&nbsp;&nbsp;[![观看 16 秒早期演练录屏](assets/home/watch.svg)](demo/video/walkthrough.mp4)

[离线演示](demo/README.md)仅预览视频和导出清单<br>
[Windows 1.1.0 源码](desktop/README.md) · ZIP 不含安装程序

<a href="docs/platforms.md"><img src="assets/platforms/douyin.svg" width="34" height="34" alt="抖音" title="抖音"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/xhs.svg" width="34" height="34" alt="小红书" title="小红书"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/wx-sph.svg" width="34" height="34" alt="微信视频号" title="微信视频号"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/tiktok.svg" width="34" height="34" alt="TikTok" title="TikTok"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/youtube.svg" width="34" height="34" alt="YouTube" title="YouTube"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/bilibili.svg" width="34" height="34" alt="哔哩哔哩" title="哔哩哔哩"></a>

[接入进度](docs/platforms.md) · 登录、实发和回执未验证

<sub>简体中文　/　<a href="README_EN.md">English</a>　/　<a href="README_JA.md">日本語</a>　　·　　<a href="https://github.com/Fangx-AI/FaLeMe/issues/new/choose">问题反馈</a></sub>

</div>

## <img src="assets/home/parcel.svg" width="32" align="absmiddle" alt=""> 这条视频发去哪儿？

在发了么 FaLeMe 里勾选抖音和小红书，导出的清单就有两行待办。你在各平台发布后，可以逐行打勾。

1. **打开示例。** [下载 ZIP](https://github.com/Fangx-AI/FaLeMe/archive/refs/heads/main.zip) 并完整解压，用 Chrome 或 Edge 打开本机的 `demo/index.html`。
2. **选视频和平台。** 播放自带的示例，或点「选择本机视频」。勾选目标平台，核对视频标题。
3. **点「导出清单」。** 在下载目录打开 `FaLeMe.txt`，每个选中的平台都应有一行 `[ ]` 待办。

[![离线演示实拍，左侧预览本机视频，右侧勾选抖音和小红书、填写标题并导出清单](assets/demo.png)](demo/README.md)

演示无需登录，不会上传视频或发帖。清单会写入标题和文件名，分享前请先核对。

## <img src="assets/home/compass.svg" width="32" align="absmiddle" alt=""> 六个平台的接入进度

离线清单可选全部六个平台。下表记录了 [Windows 1.1.0-preview.3](docs/platforms.md) 中找到的入口。六个平台的真实账号登录、上传、公开发布和平台回执均未验证。

| 目标平台 | 早期桌面入口 |
| --- | --- |
| 抖音、小红书 | 可设置视频排期 |
| 微信视频号 | 视频专用核对 |
| 哔哩哔哩 | 账号管理 |
| TikTok、YouTube | 未找到视频发布入口 |

<details>
<summary><b>看早期桌面实拍</b> · 导入图文、选择演练账号、核对草稿</summary>

[16 秒录屏](demo/video/walkthrough.mp4)和以下实拍均来自早期预览版。演练使用本地频道，停在编辑页，未提交稿件。

[![早期图文编辑页，演练账号、两张配图、标题和正文已就位](assets/editor.png)](docs/start.md)

[图文示例稿](demo/guide) · [频道管理实拍](demo/guide/02-channels.png) · [逐步图解](docs/start.md)

</details>

## <img src="assets/home/terminal.svg" width="32" align="absmiddle" alt=""> 从源码开始

[Windows 桌面端 1.1.0](desktop/app) 包含账号分组、草稿、图文批次、排期和发布记录。用 Node.js 在仓库根目录执行以下命令即可开始检查，无需安装依赖或启动客户端。

```sh
node scripts/check.mjs demo/video
node desktop/verify-build.cjs
node --test
```

第一条应识别出 `video` 和 `walkthrough.mp4`。第二条校验桌面源码快照，第三条运行仓库测试。桌面端的独立测试和运行环境见[开发与验证说明](desktop/README.md)。

| 想改什么 | 从这里读起 |
| --- | --- |
| 视频预览和清单导出 | [页面](demo/index.html) · [选择与导出逻辑](demo/demo.js) |
| 成稿文件检查 | [文件规则](docs/check.md) · [检查脚本](scripts/check.mjs) |
| 桌面工作台和发布流程 | [用户界面](desktop/app/ui) · [主进程与平台适配器](desktop/app/main) |
| 图文批次 | [清单生成工具](desktop/build-series.cjs) · [离线测试](desktop/tests) |

## <img src="assets/home/mail.svg" width="32" align="absmiddle" alt=""> 反馈与贡献

[报告问题](https://github.com/Fangx-AI/FaLeMe/issues/new?template=bug.md) · [提出平台需求](https://github.com/Fangx-AI/FaLeMe/issues/new?template=platform.md) · [建议新功能](https://github.com/Fangx-AI/FaLeMe/issues/new?template=idea.md)

请用[示例稿](demo/guide)复现问题，写明版本、步骤、预期和实际结果。截图请遮住账号、二维码和未公开的稿件。

[贡献指南](CONTRIBUTING.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE) · [素材来源与致谢](NOTICE.md)
