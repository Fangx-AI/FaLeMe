<div align="center">

<h1><img src="assets/logo.png" width="48" align="absmiddle" alt="FaLeMe"> 发了么 · FaLeMe</h1>

**一键多平台分发**

[![Windows Preview](assets/badges/windows.svg)](docs/start.md) [![Demo Offline](assets/badges/demo.svg)](demo/README.md) [![MIT License](assets/badges/license.svg)](LICENSE)

<a href="docs/platforms.md"><img src="assets/platforms/douyin.svg" width="38" height="38" alt="抖音" title="抖音"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/xhs.svg" width="38" height="38" alt="小红书" title="小红书"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/wx-sph.svg" width="38" height="38" alt="视频号" title="视频号"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/tiktok.svg" width="38" height="38" alt="TikTok" title="TikTok"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/youtube.svg" width="38" height="38" alt="YouTube" title="YouTube"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/bilibili.svg" width="38" height="38" alt="Bilibili" title="Bilibili"></a>

[6 个目标平台 · 查看接入进度](docs/platforms.md)

[**Windows 源码**](desktop/README.md) · [**下载 ZIP**](https://github.com/Fangx-AI/FaLeMe/archive/refs/heads/main.zip) · [**看 16 秒录屏**](demo/video/walkthrough.mp4) · [**快速开始**](demo/README.md) · [**反馈**](https://github.com/Fangx-AI/FaLeMe/issues/new/choose)

简体中文　/　[English](README_EN.md)　/　[日本語](README_JA.md)

</div>

[![视频分发清单实拍，左侧播放客户端录屏，右侧选择目标平台、编辑标题并导出清单](assets/demo.png)](demo/README.md)

**离线演示**　用自己的视频生成分发清单。无需安装或登录，视频留在本机。

## 核心功能

| 功能 | 现在能做什么 | 入口 |
| --- | --- | --- |
| 视频分发清单 | 预览本机视频，选择多个目标平台，导出待发布清单 | [离线演示](demo/README.md) |
| 多账号管理 | 从频道管理选择账号，在编辑页核对所选账号 | [频道实拍](demo/guide/02-channels.png) |
| 成稿导入 | 把正文和配图一起导入，从草稿箱继续编辑 | [图文实拍](assets/editor.png) |
| 文件检查 | 检查正文、媒体类型和文件顺序，找出空文件或混放的素材 | [命令行工具](docs/check.md) |

**[Windows 桌面源码 1.1.0](desktop/README.md)** 已包含账号管理、图文批次、草稿和发布记录。下方录屏展示的是早期预览版。六个平台的真实登录、上传和发布回执尚未验证。[查看各平台进度 →](docs/platforms.md)

## 快速开始

### ① 试一条视频

[下载 ZIP](https://github.com/Fangx-AI/FaLeMe/archive/refs/heads/main.zip)，完整解压后打开 `demo/index.html`。播放示例或选择本机视频，勾选目标平台，点击「导出清单」。打开 `FaLeMe.txt`，每个目标平台对应一个待办项。

### ② 看客户端演示

[播放 16 秒录屏](demo/video/walkthrough.mp4) · [分步图解](docs/start.md) · [示例稿](demo/guide)

录屏从导入图文开始，展示如何添加并选中本地演练账号。ZIP 包含[桌面源码](desktop/app)、离线演示和检查工具，未附安装程序。

<details>
<summary><b>③ 开发者入口 · 检查一份视频稿</b></summary>

在项目根目录用 Node.js 运行以下命令，无需安装第三方依赖。

```sh
node scripts/check.mjs demo/video
```

示例会读出类型 `video` 和文件名 `walkthrough.mp4`。[源码与测试](docs/develop.md) · [文件格式](docs/check.md)

</details>

## 最新动态

- **桌面版 1.1.0**　小红书图文批次在指定话题未匹配且确认未提交时会自动重检一次。回执不明时暂停。[源码与离线验证](desktop/README.md)
- **离线演示**　新增中英日三语界面、本机视频预览和清单导出。[更新记录](CHANGELOG.md)
- **Windows 1.1.0-preview.3**　已演练图文导入、选账号和草稿续编。[查看演练步骤](docs/start.md)

## 社区与支持

[报告问题](https://github.com/Fangx-AI/FaLeMe/issues/new?template=bug.md) · [提出平台需求](https://github.com/Fangx-AI/FaLeMe/issues/new?template=platform.md) · [建议新功能](https://github.com/Fangx-AI/FaLeMe/issues/new?template=idea.md) · [参与贡献](CONTRIBUTING.md)

反馈时请使用示例稿，隐去账号、二维码和未公开内容。

[MIT 许可证](LICENSE) · [素材来源与致谢](NOTICE.md)
