import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = fileURLToPath(new URL('../', import.meta.url))
const desktop = resolve(root, 'desktop')
const read = f => readFileSync(resolve(root, f), 'utf8')

test('all three homepages point to the desktop source and guide', () => {
  for (const f of ['README.md', 'README_EN.md', 'README_JA.md']) {
    const text = read(f)
    assert.ok(text.split('</div>')[0].includes('(desktop/README.md)'), f)
    assert.ok(text.includes('(desktop/app)'), f)
  }
})

test('the distributed desktop snapshot matches its recorded build and tests', () => {
  const p = spawnSync(process.execPath, ['verify-build.cjs'], {
    cwd: desktop, encoding: 'utf8', windowsHide: true, timeout: 60000
  })
  assert.equal(p.status, 0, p.stderr || p.error?.message)
  const digest = read('desktop/audit/accepted.sha256').trim()
  assert.match(digest, /^[0-9a-f]{64}$/)
  assert.ok(p.stdout.includes(digest))
  const app = JSON.parse(read('desktop/app/package.json'))
  assert.equal(app.version, JSON.parse(read('desktop/audit/final.json')).version)
  assert.ok(read('desktop/app/' + app.main).length)
})

test('the desktop package contains program files, with runtime data kept outside the tree', () => {
  assert.deepEqual(readdirSync(resolve(desktop, 'app')).sort(), ['main', 'package.json', 'ui'])
  const files = readdirSync(resolve(desktop, 'app'), { recursive: true })
  const blocked = /(^|[\\/])(?:\.env(?:\..*)?|Partitions|Cookies|Login Data|Local State|node_modules|douya-data\.json.*|xhs-series-state\.json.*|[^\\/]+\.(?:log|pem|pfx|bak|key))$/i
  assert.deepEqual(files.filter(f => blocked.test(f)), [])
})
