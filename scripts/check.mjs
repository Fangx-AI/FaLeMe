import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Read only the copy. Media files are checked by name and size, never uploaded.
export function inspect(folder) {
  const root = resolve(folder)
  const files = readdirSync(root, { withFileTypes: true })
    .filter(f => !/^(\.|desktop\.ini$|thumbs\.db$)/i.test(f.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }))
  if (!files.length || files.length > 40) throw Error('一篇稿件需要 1 到 40 个文件，含正文。')
  const images = [], videos = [], texts = []
  for (const entry of files) {
    if (!entry.isFile()) throw Error('请选择一篇成稿所在的文件夹，不要包含子目录或链接。')
    const file = join(root, entry.name)
    const size = statSync(file).size
    if (!size) throw Error('发现空文件。')
    if (/\.(txt|md)$/i.test(file)) {
      if (size > 1024 * 1024) throw Error('正文超过 1 MiB。')
      texts.push(file)
    } else if (/\.(png|jpe?g|webp|gif)$/i.test(file)) images.push(entry.name)
    else if (/\.(mp4|m4v|mov|avi|mkv|webm)$/i.test(file)) videos.push(entry.name)
    else throw Error('只接受 TXT、Markdown、图片或视频。')
  }
  if (texts.length > 1) throw Error('每个文件夹最多放一份正文。')
  if (images.length && videos.length) throw Error('请将图片和视频分开导入。')
  const raw = texts.length ? readFileSync(texts[0], 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') : ''
  if (texts.length && (!raw.trim() || raw.includes('\uFFFD'))) throw Error('请检查正文内容及 UTF-8 编码。')
  const heading = raw.match(/^\s*(?:标题\s*[:：]\s*|#\s+)([^\n]+)\n?/)
  const title = heading ? heading[1].trim() : basename(root)
  const body = heading ? raw.slice(heading[0].length).replace(/^\s*正文\s*[:：]\s*/, '').trim() : raw
  if (!title || title.length > 120) throw Error('请将标题调整为 1 到 120 字。')
  if (!images.length && !videos.length && !body.trim()) throw Error('请补充正文。')
  return { title, type: images.length ? 'image' : videos.length ? 'video' : 'article', media: [...images, ...videos] }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const input = process.argv[2] || fileURLToPath(new URL('../demo/guide/', import.meta.url))
    console.log(JSON.stringify(inspect(input), null, 2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
