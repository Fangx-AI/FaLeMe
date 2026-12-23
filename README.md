<div align="center">

<h1><img src="assets/logo.png" width="46" align="absmiddle" alt="FaLeMe"> 发了么 · FaLeMe</h1>

**多账号创作者的 Windows 分发工作台**

把写好的稿子和配图一起导入，选好账号，发之前再核对一遍。

[**看图上手**](docs/start.md)　·　[**拿一份示例稿**](demo/guide)　·　[**反馈问题**](https://github.com/Fangx-AI/FaLeMe/issues/new/choose)

简体中文　/　[English](README_EN.md)　/　[日本語](README_JA.md)

</div>

[![发了么频道管理，左侧管理分组，右侧选择平台，左下角可进入本地演练](demo/guide/02-channels.png)](demo/guide/02-channels.png)

*频道管理实拍。图标代表平台入口，本次只选用了左下角的「本地演练」。*

> **Windows 内测版 · 1.1.0-preview.3**　桌面客户端暂未开放下载。真实平台的登录、发布和回执尚未验证。

## 发之前，先看清用哪个号

同时运营主号和小号，最怕文案改好了，账号却选错了。发了么把账号、图片和正文放在同一页，方便你在提交前逐项核对。

1. **导入一篇稿件**　在[工作台](demo/guide/01-workspace.png)选择「导入成稿文件夹」。核对文件清单后，正文和配图一起存进本机草稿箱。
2. **手动选账号**　在图文页打开频道管理，添加「本地演练」。回到编辑页，选中演练账号，检查图片下方的账号标签。
3. **核对图文**　左侧看图片顺序和账号，右侧看标题和描述。中途离开，可以从最近草稿继续编辑。

[![导入操作指南后的图文编辑页，左侧为两张产品截图和本地演练账号，右侧为标题和正文](assets/editor.png)](assets/editor.png)

*这篇图文用的就是仓库里的[示例稿](demo/guide)。账号、标题和两张截图都可以在编辑页核对。*

## 试一份自己的稿件

在仓库顶部点 **Code → Download ZIP**，解压后进入根目录。装有 Node.js 的电脑可以直接运行离线检查，无需登录账号或安装客户端。

```sh
node scripts/check.mjs
```

默认示例会列出「发了么｜第一次导入图文稿」和两张配图的文件名。把自己的成稿文件夹路径加在命令后，就能[检查文件格式与排列顺序](docs/check.md)。

## 常见问题

**能用什么格式？**

正文用 TXT 或 Markdown。图片和视频分开放，一篇稿件一个文件夹。示例正文见 [post.md](demo/guide/post.md)。

**同名账号怎么确认？**

仅凭昵称可能认错账号。如果无法确认身份，请先到平台核对，暂缓提交。

**遇到问题怎么反馈？**

请在 [Issues](https://github.com/Fangx-AI/FaLeMe/issues) 里说明出错的步骤，也可以[提交使用建议](https://github.com/Fangx-AI/FaLeMe/issues/new/choose)。请勿上传真实账号信息、登录凭据或未公开的稿件。

[参与改进](CONTRIBUTING.md) · [MIT 许可证](LICENSE)
