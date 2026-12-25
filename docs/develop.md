# 开发与验证 · Development

[首页](../README.md) · [贡献指南](../CONTRIBUTING.md) · [素材来源](../NOTICE.md)

## Windows 桌面源码

[桌面版 1.1.0](../desktop/README.md) 包含 Electron 主进程、用户界面和离线测试。用 Node.js 在仓库根目录运行 `node desktop/verify-build.cjs` 可校验本次源码快照。完整回归还需要独立的浏览器环境和旧版本对照样本。

## 本地运行

离线演示由原生 HTML、CSS 和 JavaScript 构成。完整解压仓库后打开 [demo/index.html](../demo/index.html)，无需安装依赖。使用浏览器打开本地文件，GitHub 的源码页只显示代码。

命令行工具使用 Node.js 内置模块。在仓库根目录执行以下命令，已用 Node.js 24.13.0 验证。

```sh
node scripts/check.mjs demo/video
node scripts/check.mjs demo/guide
node --test
```

视频示例输出类型 `video`，媒体文件为 `walkthrough.mp4`。图文示例输出类型 `image`，工作台截图排在频道管理截图之前。检查逻辑见 [check.mjs](../scripts/check.mjs)，完整格式见[文件规则](check.md)。

## 项目目录

| 位置 | 内容 |
| --- | --- |
| [desktop](../desktop) | Windows 桌面程序、图文批次清单工具及测试 |
| [demo](../demo) | 浏览器示例、演练录屏、两份成稿 |
| [scripts](../scripts) | 离线文件检查命令 |
| [test](../test) | 文件规则、文档与示例回归测试 |
| [assets](../assets) | 界面实拍、图标、徽章 |
| [docs](../docs) | 平台状态、使用指南和开发说明 |

## 演示验收

切换三种语言，核对导出文件中勾选的平台和数量。取消全部选择、将标题改为空白或选择损坏的视频时，应禁止导出。恢复示例后应能再次播放，填写标题并选择平台后应能导出。整个过程不需要网络请求、账号或密钥。

## Development notes

Open the extracted demo directly in a browser. Run the commands above from the repository root. The [desktop source](../desktop/README.md) includes the Electron app and platform adapters. Run `node desktop/verify-build.cjs` to check the snapshot. The ZIP also contains the offline demo and file checker. The demo must run without sending the selected file to a server.
