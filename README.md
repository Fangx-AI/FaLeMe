<div align="center">

<h1><img src="assets/logo.png" width="46" align="absmiddle" alt="FaLeMe"> 发了么 · FaLeMe</h1>

**多账号创作者的 Windows 分发工作台**

把写好的稿子和配图一起导入，选好账号，发之前再核对一遍。

[**看图上手**](docs/start.md)　·　[**拿一份示例稿**](demo/river)　·　[**反馈问题**](https://github.com/Fangx-AI/FaLeMe/issues/new/choose)

简体中文　/　[English](README_EN.md)　/　[日本語](README_JA.md)

</div>

[![图文编辑页，左侧是按顺序导入的三张江景图和本地演练账号，右侧是标题与正文](assets/editor.png)](assets/editor.png)

*《江边的蓝调时刻》导入后的实际界面。左边核对配图顺序和账号，右边检查标题和正文。*

> **Windows 内测版 · 1.1.0-preview.3**　仓库提供示例稿、离线检查脚本和操作指南。桌面客户端暂未开放下载。画面使用本地演练账号，真实平台登录和发布尚未验证。

## 一篇图文，从文件夹到草稿箱

你写完了一篇图文，准备发到几个不同的账号。临发前又想换张封面，或是确认一下选的是主号还是小号。在发了么里，稿件和账号可以放在同一页核对。

1. **导入成稿**　把正文和图片放在同一个文件夹，在[工作台](assets/workspace.png)点「导入成稿文件夹」。确认文件清单后，稿件会存进本机草稿箱。
2. **选账号**　在图文页打开[频道管理](assets/channels.png)，选择「本地演练」。回到编辑页，检查图片下方的账号标签。
3. **接着改**　从工作台重新打开草稿，核对标题、正文和配图。切换账号前，先确认账号身份，尤其要留意同名账号。

## 没有客户端也能试

在仓库顶部点 **Code → Download ZIP**，解压后进入根目录，用 Node.js 运行下面这条命令。无需装依赖，也不用登录账号。

```sh
node scripts/check.mjs
```

<img src="demo/river/01-sunset.png" width="31%" alt="示例第一张，落日"> <img src="demo/river/02-dusk.png" width="31%" alt="示例第二张，暮色"> <img src="demo/river/03-night.png" width="31%" alt="示例第三张，夜景">

脚本会读出标题「江边的蓝调时刻」、类型 `image` 和上面三张图的文件名，依次是落日、暮色、夜景。想试自己的稿件，可以[查看文件格式与检查方法](docs/check.md)。

## 常见问题

**频道管理里列出的平台都能发吗？**

目前只验证了本地导入、草稿续编和演练账号选择。平台入口不代表已经通过登录、提交或回执验证。

**能用什么格式？**

正文用 TXT 或 Markdown。图文稿配图片，视频稿配视频，建议一篇稿件一个文件夹。完整示例见 [post.md](demo/river/post.md)。

**遇到问题怎么反馈？**

请在 [Issues](https://github.com/Fangx-AI/FaLeMe/issues) 里说明出错的步骤，也可以[提交使用建议](https://github.com/Fangx-AI/FaLeMe/issues/new/choose)。请勿上传真实账号信息、登录凭据或未公开的稿件。

[参与改进](CONTRIBUTING.md) · [MIT 许可证](LICENSE)
