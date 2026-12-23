import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { inspect } from '../scripts/check.mjs'

function sample(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'faleme-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [name, value] of Object.entries(files)) {
    if (value === null) mkdirSync(join(dir, name))
    else writeFileSync(join(dir, name), value)
  }
  return dir
}

test('river example', () => {
  assert.deepEqual(inspect(fileURLToPath(new URL('../demo/river', import.meta.url))), {
    title: '江边的蓝调时刻', type: 'image', media: ['01-sunset.png', '02-dusk.png', '03-night.png']
  })
})
test('text and video', t => {
  assert.deepEqual(inspect(sample(t, {'稿件.txt':'标题：新店开业\r\n正文：周一见。'})), { title:'新店开业',type:'article',media:[] })
  assert.equal(inspect(sample(t, {'演示.MOV':'fixture'})).type, 'video')
})
test('numeric ordering and hidden files', t => {
  assert.deepEqual(inspect(sample(t, {'10.jpg':'a','2.jpg':'b','.DS_Store':'c'})).media, ['2.jpg','10.jpg'])
})
for (const [name, files, error] of [
  ['two manuscripts', {'1.md':'a','2.txt':'b'}, /一份正文/],
  ['mixed media', {'1.png':'a','2.mp4':'b'}, /分开/],
  ['nested folders', {'稿件':null}, /子目录/],
  ['empty text', {'post.md':' '}, /正文内容/],
  ['missing body', {'post.md':'# Launch'}, /补充正文/],
  ['oversize text', {'post.md':'x'.repeat(1048577)}, /1 MiB/],
  ['too many files', Object.fromEntries(Array.from({length:41}, (_,i)=>[i+'.jpg','a'])), /40/]
]) test(name, t => assert.throws(() => inspect(sample(t, files)), error))
