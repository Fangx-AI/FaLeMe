import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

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

test('review sources are pinned separately from the 1.1.0 acceptance evidence', () => {
  const hash = createHash('sha256')
  for (const file of readdirSync(resolve(desktop, 'app'), { recursive: true }).sort()) {
    const path = resolve(desktop, 'app', file)
    if (statSync(path).isFile()) hash.update(file.replaceAll('/', '\\')).update(readFileSync(path))
  }
  assert.equal(hash.digest('hex'), read('desktop/review.sha256').trim())

  // The archived build verifier is itself pinned by this report. Keep both intact.
  const report = readFileSync(resolve(desktop, 'audit/final.json'))
  assert.equal(createHash('sha256').update(report).digest('hex'), '111a45b5ee60417c689b56d06f698b8764bfd5f50f9ac9e7942f3c3b9604cdaf')
  const record = JSON.parse(report)
  assert.equal(record.digest, read('desktop/audit/accepted.sha256').trim())
  for (const [file, expected] of Object.entries({ ...record.recovery.scripts, ...record.login.tests })) {
    const bytes = readFileSync(resolve(desktop, file))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, file)
  }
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
