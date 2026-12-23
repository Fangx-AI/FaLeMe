<div align="center">

<h1><img src="assets/logo.png" width="46" align="absmiddle" alt="FaLeMe"> FaLeMe · 发了么</h1>

**A Windows workspace for creators with multiple accounts**

Import a finished post and its images together. Review the account, copy and image order side by side before you publish.

[**Screenshot guide**](docs/start.md) · [**Sample post**](demo/river) · [**Send feedback**](https://github.com/Fangx-AI/FaLeMe/issues/new/choose)

[简体中文](README.md) / English / [日本語](README_JA.md)

</div>

[![The editor with three river illustrations, a local demo account and the imported copy](assets/editor.png)](assets/editor.png)

*The sample post in the Windows editor. The selected account is a local simulation.*

> **Windows preview · 1.1.0-preview.3**　This repository includes sample files, an offline checker and guides. The desktop client is in private testing and is unavailable for download. Live sign-in, publishing and platform confirmations remain unverified.

## Try the sample without the desktop client

From the repository root, run this command with Node.js. No packages or accounts are required.

```sh
node scripts/check.mjs
```

<img src="demo/river/01-sunset.png" width="31%" alt="Sunset"> <img src="demo/river/02-dusk.png" width="31%" alt="Dusk"> <img src="demo/river/03-night.png" width="31%" alt="Night">

Expect the title **江边的蓝调时刻**, type `image` and three filenames in the order shown above. To check your own folder, pass its path after the command. Keep one UTF-8 TXT or Markdown file alongside images or videos. Use separate folders for images and videos. The checker reads local files without sending data or creating drafts.

## In the Windows preview

1. On the [workspace](assets/workspace.png), choose **导入成稿文件夹** and select `demo/river`. Confirm the four files to save a local draft.
2. Open the account picker, choose **本地演练** in [channel management](assets/channels.png), then select the demo account in the editor. A platform icon only indicates an entry in the interface.
3. Check the three images, title and text. Stop before submitting. Reopen the draft from the workspace to review it again.

[Report an issue](https://github.com/Fangx-AI/FaLeMe/issues) without including account details, credentials or private drafts. The [full guide](docs/start.md) is in Chinese.

[Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
