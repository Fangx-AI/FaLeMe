'use strict'
// Exercise the actual embedded login handlers with a virtual clock and an in-memory page.
// No Electron, network, cookies, account store or user profile. REVIEWAPP may point to a packaged app.
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const {EventEmitter} = require('node:events')
const app = process.env.REVIEWAPP || path.resolve(__dirname, '../app')
const src = fs.readFileSync(path.join(app, 'main/electron-main.js'), 'utf8').replace(/\r/g, '')
function slice(start, end) {
  const i = src.indexOf(start), j = src.indexOf(end, i + start.length)
  assert(i >= 0 && j > i, start)
  return src.slice(i, j)
}
const handlers = [
  slice('function partitionFor(id)', '// Only the creator'),
  slice('const LOGIN_SCROLL', 'const tabsLifetime ='),
  slice('function restorableHome', 'function hideEmbed()'),
  slice("ipcMain.handle('embed:show'", "ipcMain.handle('embed:clear'")
].join('\n')
const entry = 'https://om.qq.com/userAuth/index'
const bounds = {x: 25, y: 60, width: 1024, height: 660}
const resized = {x: 30, y: 66, width: 940, height: 620}
const request = {
  id: 'fixture', accountId: 'fixture', viewKey: 'pop-fixture', partitionId: 'fixture',
  attemptId: 'try-1', url: entry, force: true, loginLayer: true, bounds
}
function fixture(...scenarios) {
  let now = 0, seq = 0
  const timers = new Map(), pages = new Map(), attached = [], events = [], loads = [], pending = []
  const actions = {click: 0, consent: 0}, partitions = []
  const schedule = (fn, ms) => {
    timers.set(++seq, {time: now + Number(ms), fn})
    return seq
  }
  async function tick(ms) {
    const end = now + ms
    for (let n = 0; ; n++) {
      await new Promise(resolve => setImmediate(resolve))
      const next = [...timers].sort((a, b) => a[1].time - b[1].time)[0]
      if (!next || next[1].time > end) break
      assert(n < 2000, 'timer loop')
      timers.delete(next[0])
      now = next[1].time
      next[1].fn()
    }
    now = end
  }

  // A QR canvas or a choice of login methods can already be usable without #lv2LoginModal.
  const button = {
    style: {}, scrollIntoView() {}, click() { actions.click++ },
    getBoundingClientRect() { return {top: 120, left: 100, right: 330, bottom: 350, width: 230, height: 230} }
  }
  const agreement = {
    value: false, get checked() { return this.value },
    set checked(v) { this.value = v; if (v) actions.consent++ }
  }
  const doc = {
    title: '模拟页面', readyState: 'complete',
    body: {classList: {contains() { return false }}, children: [button], innerText: '登录方式', textContent: '登录方式'},
    getElementById(id) { return id === 'lv2AgreeCheckbox' && loads.at(-1) === 'choices' ? agreement : null },
    querySelector(sel) {
      if (sel.includes('#app')) return button
      if (sel.includes('data-way') && loads.at(-1) === 'choices') return button
      if (sel.includes('canvas') && loads.at(-1) === 'qr') return button
      return null
    },
    querySelectorAll(sel) { return sel.includes('canvas') && loads.at(-1) === 'qr' ? [button] : [] }
  }
  const win = {
    document: doc, innerWidth: bounds.width, innerHeight: bounds.height,
    getComputedStyle() { return {display: 'block', visibility: 'visible', opacity: '1'} }
  }
  const page = vm.createContext({window: win, document: doc, location: new URL(entry)})
  class WebContents extends EventEmitter {
    session = {protocol: {handle() {}}}
    url = ''
    isLoading() { return !!this.busy }
    getURL() { return this.url }
    isDestroyed() { return !!this.destroyed }
    destroy() { this.destroyed = true; this.emit('destroyed') }
    setUserAgent() {}
    setWindowOpenHandler(fn) { this.open = fn }
    stop() { this.busy = false }
    async executeJavaScript(js) { return vm.runInContext(js, page, {timeout: 500}) }
    async loadURL(url) {
      const scenario = scenarios.shift()
      loads.push(scenario)
      assert.equal(url, entry)
      this.busy = true
      if (scenario === 'hang') return new Promise((resolve, reject) => pending.push(reject))
      this.url = url
      this.emit('did-navigate', {}, url)
      this.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', url, false)
      if (scenario === 'error') {
        this.busy = false
        this.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', url, true)
        throw Error('ERR_NAME_NOT_RESOLVED')
      }
      this.emit('dom-ready')
      if (scenario === 'slow') return new Promise(() => {})
      this.busy = false
      this.emit('did-finish-load')
    }
  }
  class View {
    webContents = new WebContents()
    constructor({webPreferences}) { partitions.push(webPreferences.partition) }
    setBounds(box) { this.box = box }
    getBounds() { return this.box }
  }
  const ctx = vm.createContext({
    URL, Response, Date: class extends Date { static now() { return now } },
    setTimeout: schedule, clearTimeout: id => timers.delete(id),
    BrowserView: View, WebContentsView: View,
    embedWin: {
      getContentSize() { return [1420, 940] }, contentView: {}, isDestroyed: () => false,
      getBrowserViews() { return [...attached] }, addBrowserView(v) { attached.push(v) },
      removeBrowserView(v) { const i = attached.indexOf(v); if (i !== -1) attached.splice(i, 1) },
      setTopBrowserView() {}, webContents: {send(kind, payload) { events.push({time: now, kind, id: payload.id, attemptId: payload.attemptId}) }}
    },
    CHROME_UA: 'offline', tabsLifetime: {cancel() {}, touch() {}, closed() {}, hidden() {}},
    embedViews: pages, ipcMain: {handle(name, fn) { ctx[name] = fn }},
    articleBusy: false, applyAccountSession: async () => {
      if (scenarios[0] === 'suspended') return new Promise(resolve => schedule(resolve, 14000))
    }, embedActive: null, emitEmbedUrl() {}, pokeOpenProfile() {}
  })
  vm.runInContext(handlers, ctx)
  const view = () => pages.get(request.viewKey)
  return {
    tick, actions, loads, events, partitions,
    show: (extra = {}) => ctx['embed:show'](null, {...request, ...extra}),
    resize: () => ctx['embed:show'](null, {...request, force: false, bounds: resized}),
    close: () => ctx['embed:hideLogin'](),
    visible: () => !!view() && attached.includes(view()) && view().box?.y >= 0,
    box: () => ({...view()?.box}),
    fail: () => events.filter(e => e.kind === 'embed:fail'),
    ready: () => events.filter(e => e.kind === 'embed:ready'),
    rejectOldLoad: () => pending.shift()(Error('ERR_CONNECTION_RESET'))
  }
}

const tests = []
function test(name, run) { tests.push({name, run}) }
for (const mode of ['qr', 'choices', 'slow']) {
  test(mode + ' visible at dom-ready and still usable after resize', async () => {
    const m = fixture(mode)
    m.show()
    await m.tick(300)
    const first = m.visible() && m.ready().length > 0
    m.resize()
    await m.tick(29700)
    assert.deepEqual(m.actions, {click: 0, consent: 0}, 'must not click a login choice or accept terms')
    assert(first, 'official page still hidden at dom-ready')
    assert(m.visible(), 'official page hidden after resize')
    assert.deepEqual(m.box(), resized)
    assert.deepEqual(m.loads, [mode])
    assert.equal(m.ready().length, 1)
    assert.equal(m.ready()[0].attemptId, request.attemptId)
    assert.equal(m.fail().length, 0)
  })
}
test('main-frame error and rejected loadURL notify once, resize preserves error, explicit retry succeeds', async () => {
  const m = fixture('error', 'qr')
  m.show()
  await m.tick(300)
  assert.equal(m.fail().length, 1, 'duplicate error from did-fail-load and loadURL')
  assert(!m.visible(), 'view obscures error message')
  m.resize()
  await m.tick(15000)
  assert.deepEqual(m.loads, ['error'])
  assert.equal(m.fail().length, 1)
  assert(!m.visible(), 'resize covered the retry action')
  m.show()
  await m.tick(15000)
  assert.deepEqual(m.loads, ['error', 'qr'])
  assert(m.visible() && m.ready().length > 0)
  assert.equal(m.fail().length, 1)
})
test('12s timeout includes connection setup and cannot be postponed by resizing', async () => {
  const m = fixture('hang', 'qr')
  m.show()
  await m.tick(8000)
  m.resize()
  await m.tick(3999)
  assert.equal(m.fail().length, 0)
  await m.tick(1)
  assert.equal(m.fail().length, 1, '12s deadline missed')
  assert.equal(m.fail()[0].attemptId, request.attemptId)
  assert(!m.visible(), 'timeout covered by the login view')
  m.resize()
  await m.tick(300)
  assert(!m.visible())
  assert.deepEqual(m.loads, ['hang'])
  await m.close()
  m.show({attemptId: 'try-2'})
  await m.tick(300)
  m.rejectOldLoad()
  await m.tick(30000)
  assert.deepEqual(m.loads, ['hang', 'qr'])
  assert.deepEqual(m.partitions, ['persist:acct-fixture', 'persist:acct-fixture'])
  assert.deepEqual(m.ready().map(e => [e.id, e.attemptId]), [['fixture', 'try-2']])
  assert.equal(m.fail().length, 1, 'old load failed after successful retry')
  assert(m.visible() && m.ready().length > 0)
})
test('closing and reopening the same account ignores late errors from the closed window', async () => {
  const m = fixture('hang', 'qr')
  m.show()
  await m.tick(300)
  await m.close()
  m.show()
  await m.tick(300)
  m.rejectOldLoad()
  await m.tick(30000)
  assert.equal(m.fail().length, 0, 'stale failure after close')
  assert(m.visible() && m.ready().length > 0)
  const count = m.events.length
  await m.close()
  await m.tick(30000)
  assert.equal(m.events.length, count)
})
test('late session setup cannot cover the timeout message or start navigation', async () => {
  const m = fixture('suspended')
  m.show()
  await m.tick(15000)
  assert.deepEqual(m.fail().map(e => e.time), [12000])
  assert(!m.visible())
  assert.deepEqual(m.loads, [])
})
async function main() {
  for (const {name, run} of tests) {
    try { await run(); console.log('PASS', name) }
    catch (error) { console.error('FAIL', name, error.message); process.exitCode = 1 }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
