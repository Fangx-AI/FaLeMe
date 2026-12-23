import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspect } from '../scripts/check.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const text = name => readFileSync(resolve(root, name), 'utf8')

test('all localized homepages expose the same demo, platform status and support', () => {
  const icons = readdirSync(resolve(root, 'assets/platforms')).filter(name => name.endsWith('.svg'))
  assert.equal(icons.length, 6)
  for (const file of ['README.md', 'README_EN.md', 'README_JA.md']) {
    const md = text(file)
    const intro = md.split('</div>')[0]
    assert.match(intro, /<\/h1>\s+\*\*[^\n]+\*\*\s+\[!\[/)
    for (const entry of [...icons, 'docs/platforms.md', 'demo/README.md', 'demo/video/walkthrough.mp4', 'issues/new/choose']) {
      assert.ok(intro.includes(entry), file + ' missing ' + entry)
    }
    const iconRows = intro.split('\n').filter(line => line.includes('assets/platforms/'))
    assert.equal(iconRows.length, 1, 'Keep the six platform icons together in GitHub Markdown')
    assert.ok(md.includes('assets/demo.png'))
    assert.ok(md.includes('CHANGELOG.md'))
  }
})

test('local Markdown links, images and issue templates resolve', () => {
  for (const file of readdirSync(root, { recursive: true }).filter(f => f.endsWith('.md'))) {
    for (const [, url] of text(file).matchAll(/(?:\]\(|(?:href|src)=")([^"\s)]+)/g)) {
      if (url.includes('/issues/new?template=')) {
        const template = new URL(url).searchParams.get('template')
        assert.ok(existsSync(resolve(root, '.github/ISSUE_TEMPLATE', template)), template)
      }
      if (/^https:\/\//.test(url)) continue
      const target = resolve(root, dirname(file), url.split('#')[0])
      assert.ok(existsSync(target), file + ' links to ' + url)
    }
  }
})

test('bundled video is a valid input folder for the offline checker', () => {
  const result=inspect(resolve(root, 'demo/video'))
  assert.equal(result.type, 'video')
  assert.deepEqual(result.media, ['walkthrough.mp4'])
  assert.equal(readFileSync(resolve(root, 'demo/video/walkthrough.mp4')).toString('ascii',4,8),'ftyp')
})
