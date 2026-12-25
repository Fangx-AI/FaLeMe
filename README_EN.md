<div align="center">

<h1><img src="assets/logo.png" width="48" align="absmiddle" alt="FaLeMe"> FaLeMe · 发了么</h1>

**One-click publishing across platforms**

[![Windows Preview](assets/badges/windows.svg)](docs/start.md) [![Demo Offline](assets/badges/demo.svg)](demo/README.md) [![MIT License](assets/badges/license.svg)](LICENSE)

<a href="docs/platforms.md"><img src="assets/platforms/douyin.svg" width="38" height="38" alt="Douyin" title="Douyin"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/xhs.svg" width="38" height="38" alt="RedNote" title="RedNote"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/wx-sph.svg" width="38" height="38" alt="WeChat Channels" title="WeChat Channels"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/tiktok.svg" width="38" height="38" alt="TikTok" title="TikTok"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/youtube.svg" width="38" height="38" alt="YouTube" title="YouTube"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/bilibili.svg" width="38" height="38" alt="Bilibili" title="Bilibili"></a>

[Six target platforms · Check status](docs/platforms.md)

[**Windows source**](desktop/README.md) · [**Download ZIP**](https://github.com/Fangx-AI/FaLeMe/archive/refs/heads/main.zip) · [**16s walkthrough**](demo/video/walkthrough.mp4) · [**Quick start**](demo/README.md) · [**Feedback**](https://github.com/Fangx-AI/FaLeMe/issues/new/choose)

[简体中文](README.md)　/　English　/　[日本語](README_JA.md)

</div>

[![The offline demo with a video preview, destination picker and editable title](assets/demo.png)](demo/README.md)

**Offline demo** · Extract the ZIP and open `demo/index.html` to make a checklist for your own video. No installation, login or upload.

## Features

| Feature | What you can try | Explore |
| --- | --- | --- |
| Video checklist | Preview a local video, select destinations and export a text file | [Offline demo](demo/README.md) |
| Account management | Select a practice channel and verify the account in the editor | [Channel manager](demo/guide/02-channels.png) |
| Drafts | Import copy and images together and resume a saved draft | [Editor](assets/editor.png) |
| File checks | Catch mixed media, missing content and empty files | [CLI](docs/check.md) |

**[Windows desktop source 1.1.0](desktop/README.md)** includes account management, image post batches, drafts and publication records. The recording below shows an earlier preview. Live sign-in, uploads and publication receipts remain unverified on all six target platforms. [Platform status →](docs/platforms.md)

## Quick start

### ① Try your own video

[Download the ZIP](https://github.com/Fangx-AI/FaLeMe/archive/refs/heads/main.zip), extract it and open `demo/index.html`. Choose English in the top right. Select a video and destinations, then export `FaLeMe.txt`. Each destination gets one unchecked item.

### ② Watch the desktop preview

[Play the 16-second recording](demo/video/walkthrough.mp4) · [Screenshot guide](docs/start.md) · [Sample files](demo/guide)

The recording shows an image post being imported and a local practice account selected. The ZIP includes the [desktop source](desktop/app), demo and checker. A Windows installer is not included.

<details>
<summary><b>③ For developers · Check a video folder</b></summary>

Run this command with Node.js at the repository root. No third-party dependencies are required.

```sh
node scripts/check.mjs demo/video
```

Expect type `video` and filename `walkthrough.mp4`. [Source and tests](docs/develop.md) · [File formats](docs/check.md)

</details>

## Updates

- **Desktop 1.1.0** · RedNote image batches retry topic matching once if the post was never submitted. They pause when the submission result is unclear. [Source and offline checks](desktop/README.md)
- **Offline demo** · Chinese, English and Japanese UI, local preview and checklist export. [Changelog](CHANGELOG.md)
- **Windows 1.1.0-preview.3** · Local practice covers image import, account selection and reopening drafts. [Guide](docs/start.md)

## Community

[Report a bug](https://github.com/Fangx-AI/FaLeMe/issues/new?template=bug.md) · [Request a platform](https://github.com/Fangx-AI/FaLeMe/issues/new?template=platform.md) · [Suggest a feature](https://github.com/Fangx-AI/FaLeMe/issues/new?template=idea.md) · [Contribute](CONTRIBUTING.md)

Use sample files when reporting issues. Remove account information, QR codes and private content.

[MIT license](LICENSE) · [Credits](NOTICE.md)
