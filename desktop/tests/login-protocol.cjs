'use strict'
// No Electron startup or real account data. Exercise the production view factory.
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const {EventEmitter} = require('node:events')
const src = fs.readFileSync(path.join(process.env.REVIEWAPP||path.resolve(__dirname,'../app'),'main/electron-main.js'), 'utf8').replace(/\r/g, '')
function slice(start, end) {
  const i = src.indexOf(start), j = src.indexOf(end, i + start.length)
  assert(i >= 0 && j > i, start)
  return src.slice(i, j)
}
const sessions = new Map()
class Page {
  constructor({webPreferences: {partition}}) {
    if (!sessions.has(partition)) {
      const handlers = new Map()
      sessions.set(partition, {handlers, protocol: {handle(scheme, cb) {
        assert(!handlers.has(scheme), 'duplicate protocol handler')
        handlers.set(scheme, cb)
      }}})
    }
    this.webContents = Object.assign(new EventEmitter(), {
      session: sessions.get(partition), loaded: [], setUserAgent() {}, isDestroyed: () => false,
      getURL() { return this.loaded.at(-1) || '' }, isLoading: () => false,
      setWindowOpenHandler(fn) { this.open = fn },
      async loadURL(url) { this.loaded.push(url) }
    })
  }
}
const ctx = vm.createContext({
  URL, Response, BrowserView: Page, WebContentsView: Page,
  embedWin: {contentView: {}, isDestroyed: () => false, getBrowserViews() {return []}},
  CHROME_UA: 'fixture', tabsLifetime: {cancel() {}}, embedViews: new Map(), ipcMain: {
    handle(name, fn) { ctx[name] = fn }
  }, articleBusy: false, attachedPages: () => [], mountPage() {}, clipBounds: b => b,
  restorableHome: () => '', applyAccountSession: async () => {}, embedActive: null,
  isToutiaoIntroUrl: () => false, loggedInUrl: () => false
})
ctx.tabsLifetime.touch = () => {}
vm.runInContext([
  slice('function partitionFor(id)', 'function isAuthUrl('),
  slice('function detachAccount(bv)', 'function hideEmbed()'),
  slice("ipcMain.handle('embed:show'", "ipcMain.handle('embed:clear'")
].join('\n'), ctx)
const probe = 'bitbrowser://probe'
const http = 'https://example.invalid/login?next=bitbrowser%3A'
const failures = []
async function check() {
  for (const [key, id] of [['pop-A','A'], ['A','A'], ['pop-B','B']]) {
    const v = ctx.ensureEmbedView(key, id, id)
    assert.equal(v, ctx.ensureEmbedView(key, id, id))
    const wc = v.webContents
    for (const event of ['will-navigate','will-frame-navigate','will-redirect']) {
      for (const url of [probe, 'BItBrowser:probe', http, 'about:blank', 'blob:https://example.invalid/x']) {
        let prevented = false
        const e = {preventDefault() { prevented = true }}
        if (event === 'will-frame-navigate') wc.emit(event, e, {url, isMainFrame:false})
        else if (event === 'will-redirect') wc.emit(event, Object.assign(e, {url}))
        else wc.emit(event, e, url)
        if (prevented !== /^bitbrowser:/i.test(url)) failures.push(event)
      }
    }
    const intercept = wc.session.handlers.get('bitbrowser')
    if (!intercept) failures.push('session protocol')
    else assert.equal((await intercept({url:probe})).status, 204)
    assert.equal(wc.open({url:probe}).action, 'deny')
    assert.equal(wc.open({url:http}).action, 'deny')
    assert.deepEqual(wc.loaded, [http])
  }
  assert.equal(sessions.size, 2)
  assert.notEqual(sessions.get('persist:acct-A'), sessions.get('persist:acct-B'))
  const pop = ctx.embedViews.get('pop-A')
  ctx.attachedPages = () => [pop]
  pop.setBounds = () => {}
  for (const name of ['embed:nav','embed:show']) {
    const req = {id:'pop-A', accountId:'A', url:probe, force:true, bounds:{width:900,height:650}}
    const r = await ctx[name](null, req)
    if (r.ok !== false || !r.blockedProtocol) failures.push(name)
  }
  assert.deepEqual([...new Set(failures)], [])
  console.log('Login protocol guard passed (mocked navigation, partitions, popup and IPC).')
}
check().catch(err => { console.error(err); process.exitCode = 1 })
