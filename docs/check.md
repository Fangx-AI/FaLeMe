# 在本机检查一份成稿

[返回首页](../README.md) · [查看检查脚本](../scripts/check.mjs) · [桌面版图文指南](start.md)

在装有 Node.js 的电脑上解压仓库，在根目录打开终端。脚本使用 Node.js 内置模块，已在 Node.js 24.13.0 上运行。

```sh
node scripts/check.mjs demo/river
```

示例的输出如下。

```json
{
  "title": "江边的蓝调时刻",
  "type": "image",
  "media": [
    "01-sunset.png",
    "02-dusk.png",
    "03-night.png"
  ]
}
```

把路径换成自己的成稿目录即可。路径有空格时请加引号。

```sh
node scripts/check.mjs "D:/稿件/周末散步"
```

## 文件怎么放

- 一篇稿件放一层，最多 40 个文件，包含正文。脚本跳过以点开头的文件和常见系统文件，拒绝子目录、符号链接及空文件。
- 正文最多一份，使用 UTF-8 编码的 TXT 或 Markdown，最大 1 MiB。标题可写成 `# 周末散步` 或 `标题：周末散步`，没有显式标题时采用文件夹名。
- 图片支持 PNG、JPEG、JPG、WebP 和 GIF。视频支持 MP4、M4V、MOV、AVI、MKV 和 WebM。图片与视频分开放。使用数字前缀控制顺序。
- 仅有正文时类型为 `article`，带图时为 `image`，带视频时为 `video`。

脚本读取正文和文件信息，输出标题、稿件类型、媒体文件名。检查失败会给出原因并返回非零退出码。脚本不联网、不写入草稿箱，也不检查媒体能否解码、平台字数限制或账号状态。
