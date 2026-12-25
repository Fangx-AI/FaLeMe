'use strict'
// Run node tests/login-feedback.cjs with Playwright and a headless Chromium.
// REVIEWAPP can point to another app tree. UI assets are the only inputs from it.
// All requests are fulfilled in memory, including a deliberately stale account snapshot.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { isDeepStrictEqual } = require('node:util')
const { chromium } = require('playwright')
const root = path.resolve(process.env.REVIEWAPP || path.join(__dirname, '..', 'app'), 'ui')
const origin = 'http://127.0.0.1:19033'
const groups = ['野外', '日常']
const accounts = [
  ['forest', 'netease', '森林观鸟', '野外'], ['shore', 'netease', '江边日出', '野外'],
  ['press', 'om', '社区简报', '日常'], ['desk', 'baijiahao', '旅行笔记', '日常']
].map(([id, platform, name, group]) => ({
  id, platform, name, loginNickname: name, groups: [group],
  loginState: 'ok', health: { ok: true }, lastLoginAt: '2026-12-20T00:00:00Z'
}))
const memberships = accounts.map(a => [a.id, a.groups])
const neHome = 'https://mp.163.com/subscribe_v4/index.html#/home'
const login = 'https://mp.163.com/login.html?url=' + encodeURIComponent(neHome)
const omEntry = 'https://om.qq.com/userAuth/index'
const homes = { forest: neHome, shore: neHome, press: 'https://om.qq.com/main', desk: 'https://baijiahao.baidu.com/builder/rc/home' }
const changes = {
  'accounts.list': accounts, 'drafts.list': [], 'tasks.list': [], 'live.list': [], 'envs.list': [],
  'settings.get': { groups, autoClick: false }, 'health.list': { items: [] }, info: { platforms: [] }
}
const snapshot = {
  'shell.snapshot': { versions: { data: 1 }, changes },
  'groups.list': { names: groups, groups: groups.map(name => ({ name, ids: accounts.filter(a => a.groups.includes(name)).map(a => a.id) })) },
  ...changes
}
const cache = new Map()
const log = { checks: 0, failed: [], errors: [], calls: [], external: [], assets: {}, scenarios: {} }
const hash = b => crypto.createHash('sha256').update(b).digest('hex')
function eq(name, got, want) {
  log.checks++
  if (!isDeepStrictEqual(got, want)) log.failed.push({ name, got, want })
}

async function serve(route) {
  const u = new URL(route.request().url())
  if (u.origin !== origin) {
    log.external.push(u.hostname)
    return route.abort()
  }
  if (u.pathname === '/api/rpc') {
    const { method, params } = route.request().postDataJSON()
    log.calls.push(method)
    const data = method === 'accounts.loginEntry' ? { url: params.id === 'press' ? omEntry : login } : snapshot[method] || []
    return route.fulfill({ json: { ok: true, data } })
  }
  const uri = u.pathname === '/' ? '/ui/index.html' : decodeURIComponent(u.pathname)
  if (!uri.startsWith('/ui/')) return route.fulfill({ status: 204 })
  const file = path.resolve(root, uri.slice(4))
  const contentType = {
    '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png',
    '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp'
  }[path.extname(uri)]
  if (!file.startsWith(root + path.sep) || !contentType || !fs.existsSync(file)) return route.fulfill({ status: 204 })
  const body = cache.get(file) || fs.readFileSync(file)
  cache.set(file, body)
  log.assets[uri] = hash(body)
  return route.fulfill({ contentType, body })
}

async function setup(ctx) {
  await ctx.route('**/*', serve)
  await ctx.addInitScript(homes => {
    window.EventSource = window.WebSocket = class { addEventListener() {} close() {} }
    const ok = async () => ({ ok: true })
    const qa = window.qa = { urls: { ...homes }, shows: [], hides: 0 }
    window.dyWin = { isElectron: true, embed: {
      onUrl: f => qa.url = f, onFail: f => qa.fail = f, onReady: f => qa.ready = f, onResize: f => qa.resize = f,
      hide: ok, hideLogin: async () => { qa.hides++; return { ok: true } }, releaseTab: ok, nav: ok,
      show: async p => {
        qa.shows.push({ ...p, time: Date.now() })
        if (qa.hold && p.viewKey && p.force) {
          qa.hold = false
          return new Promise(resolve => { qa.release = resolve })
        }
        return { ok: true, url: p.viewKey ? 'about:blank' : qa.urls[p.id] || p.url }
      }
    } }
  }, homes)
  const p = await ctx.newPage()
  p.setDefaultTimeout(6000)
  p.on('pageerror', e => log.errors.push(e.stack?.slice(0, 480) || e.message))
  await p.goto(origin + '/#/panel', { timeout: 20000 })
  await p.waitForSelector('.rail-row:visible')
  return p
}
async function select(p, id) {
  await p.locator('.rail-row[data-acc="' + id + '"] .rr-name-t').first().click()
  await p.waitForFunction(id => DY.state.panelSel === id && qa.shows.some(s => s.id === id), id)
  await p.waitForTimeout(100)
}
async function read(p) {
  return p.evaluate(() => {
    const text = (sel, root = document) => root.querySelector(sel)?.innerText?.trim() || ''
    return {
      selected: DY.state.panelSel, header: text('.live-pane.sel .live-name .tag:last-child'),
      rail: Object.fromEntries([...document.querySelectorAll('.rail-row')].map(el => [el.dataset.acc, text('.fm-status', el)])),
      redirected: document.querySelector('input.url-text')?.value.startsWith('https://mp.163.com/login.html?'),
      groups: DY.state.accounts.map(a => [a.id, a.groups])
    }
  })
}
async function sendUrl(p, id, url, flags = {}) {
  await p.evaluate(({ id, url, flags }) => {
    if (!flags.loginLayer) qa.urls[id] = url
    qa.url({ id, url, loggedIn: false, identityVerified: false, identityMismatch: false, identityUnverified: false,
      nickname: '', loginNickname: '', avatar: '', ...flags })
  }, { id, url, flags })
  await p.waitForTimeout(160)
}

async function netease(p, o) {
  await select(p, 'forest')
  o.before = await read(p)
  eq('initial rail', o.before.rail.forest, '已登录')
  eq('initial header', o.before.header, '已登录')
  await sendUrl(p, 'forest', login)
  o.login = await read(p)
  eq('official login shown', o.login.redirected, true)
  eq('login rail', o.login.rail.forest, '需登录')
  eq('login header', o.login.header, '需登录')
  eq('same-platform neighbour', o.login.rail.shore, '已登录')
  eq('all groups intact', o.login.groups, memberships)
  await select(p, 'shore')
  o.switched = await read(p)
  eq('second header', o.switched.header, '已登录')
  await p.evaluate(() => DY.refresh())
  await p.locator('#winTabs [data-acc=forest] .at-nm').first().click()
  await p.waitForTimeout(180)
  o.back = await read(p)
  eq('return selection', o.back.selected, 'forest')
  eq('return rail', o.back.rail.forest, '需登录')
  eq('return header', o.back.header, '需登录')
  eq('return groups', o.back.groups, memberships)
}

async function scopedEvents(p, o) {
  await select(p, 'shore')
  for (const [label, url, flags] of [
    ['foreign host', 'https://mp.163.com.example.invalid/login.html'],
    ['foreign redirect', 'https://example.invalid/?next=' + login],
    ['nested path', neHome + '?next=' + encodeURIComponent(login)],
    ['popup URL', login, { loginLayer: true }]
  ]) {
    await sendUrl(p, 'shore', url, flags)
    const s = await read(p)
    eq(label + ' preserves header', s.header, '已登录')
    eq(label + ' preserves rail', s.rail.shore, '已登录')
  }
  await select(p, 'forest')
  await select(p, 'shore')
  await sendUrl(p, 'forest', login)
  o.background = await read(p)
  eq('background rail', o.background.rail.forest, '需登录')
  eq('other title', o.background.header, '已登录')
  eq('other account', o.background.selected, 'shore')
  eq('other address', o.background.redirected, false)
}

async function popup(p) {
  return p.evaluate(() => {
    const root = document.querySelector('#login-pop')
    const launches = qa.shows.filter(s => s.viewKey && s.force)
    const last = launches.at(-1) || {}
    const buttons = [...root.querySelectorAll('button')].filter(b => b.offsetWidth).map(b => b.innerText.trim())
    return {
      open: !root.classList.contains('hidden'), text: root.querySelector('.login-host')?.innerText.trim(),
      retry: buttons.filter(b => b === '重新加载').length, attempts: launches.length, hides: qa.hides,
      attemptId: last.attemptId, target: [last.id, last.accountId, last.partitionId, last.viewKey, last.url]
    }
  })
}
const target = ['press', 'press', 'press', 'pop-press', omEntry]
async function openPopup(p, hold = false) {
  await p.clock.install()
  await select(p, 'press')
  await p.evaluate(hold => { qa.hold = hold }, hold)
  await p.locator('.live-pane.sel .space-relogin').click()
  await p.waitForFunction(() => qa.shows.some(s => s.viewKey === 'pop-press' && s.force))
  const state = await popup(p)
  eq('initial popup target', state.target, target)
  eq('initial popup visible', state.open, true)
  eq('initial retry absent', state.retry, 0)
  return state
}
async function signal(p, event, attempt, id = 'press') {
  await p.evaluate(({ event, attemptId, id }) => {
    qa[event]({ id, attemptId, loginLayer: true, message: '登录页没有打开 ERR_TIMED_OUT' })
  }, { event, attemptId: attempt.attemptId, id })
  await p.waitForTimeout(70)
}
async function cancel(p, o) {
  await p.keyboard.press('Escape')
  await p.waitForTimeout(120)
  o.closed = await popup(p)
  eq('escape closes popup', o.closed.open, false)
  await signal(p, 'ready', o.closed)
  await signal(p, 'fail', o.closed)
  await p.clock.fastForward(18000)
  o.late = await popup(p)
  eq('late events keep popup closed', o.late.open, false)
  eq('late events do not launch login', o.late.attempts, o.closed.attempts)
  eq('cancel preserves all accounts and groups', (await read(p)).groups, memberships)
}

async function retry(p, o) {
  await p.locator('#login-pop').getByRole('button', { name: '重新加载', exact: true }).click()
  await p.waitForFunction(() => qa.shows.filter(s => s.viewKey && s.force).length >= 2)
  o.second = await popup(p)
  eq('retry only once', o.second.attempts, 2)
  eq('retry same account and partition', o.second.target, target)
  eq('retry has distinct ids', !!o.initial.attemptId && !!o.second.attemptId && o.second.attemptId !== o.initial.attemptId, true)
  eq('retry is loading', o.second.retry === 0 && !!o.second.text, true)
  await signal(p, 'ready', o.initial)
  eq('old ready cannot clear retry', (await popup(p)).text, o.second.text)
  await signal(p, 'fail', o.initial)
  eq('old failure cannot replace retry', (await popup(p)).text, o.second.text)
  await signal(p, 'fail', o.second, 'shore')
  eq('foreign failure cannot replace retry', (await popup(p)).text, o.second.text)
  await sendUrl(p, 'press', homes.press, {
    loginLayer: true, attemptId: o.initial.attemptId, loggedIn: true,
    nickname: '社区简报', loginNickname: '社区简报', identityVerified: true
  })
  eq('old login success cannot dismiss retry', (await popup(p)).open, true)
  await signal(p, 'ready', o.second)
  await p.clock.fastForward(22000)
  o.ready = await popup(p)
  eq('ready clears loading', o.ready.text, '')
  eq('ready cancels timeout', o.ready.retry, 0)
  eq('ready keeps page open', o.ready.open, true)
  eq('no automatic reload', o.ready.attempts, 2)
}

async function failure(p, o) {
  o.initial = await openPopup(p)
  await signal(p, 'fail', o.initial)
  o.failed = await popup(p)
  eq('load failure retry', o.failed.retry, 1)
  eq('failure leaves loading', o.failed.text !== o.initial.text, true)
  if (o.failed.retry) await retry(p, o)
  await p.locator('#login-pop .login-x').click()
  eq('close after failure or retry', (await popup(p)).open, false)
  eq('retained accounts', (await read(p)).groups, memberships)
}
async function waitForDeadline(p, o, hold) {
  o.initial = await openPopup(p, hold)
  const elapsed = await p.evaluate(() => Date.now() - qa.shows.find(s => s.viewKey && s.force).time)
  await p.clock.fastForward(Math.max(1, 13500 - elapsed))
  o.waiting = await popup(p)
  eq('not timed out at 13.5s', o.waiting.retry, 0)
  await p.clock.fastForward(1800)
  o.timeout = await popup(p)
  eq('popup remains visible', o.timeout.open, true)
  eq('15s deadline shows retry', o.timeout.retry, 1)
  eq('15s deadline ends loading', o.timeout.text !== o.initial.text, true)
  eq('no automatic retry', o.timeout.attempts, 1)
}
async function noCallback(p, o) {
  await waitForDeadline(p, o, false)
  await cancel(p, o)
}
async function slowBridge(p, o) {
  await waitForDeadline(p, o, true)
  if (o.timeout.retry) await retry(p, o)
  await p.evaluate(() => qa.release({ ok: false, error: '迟到的打开结果' }))
  await p.waitForTimeout(120)
  if (o.ready) eq('old bridge completion ignored', (await popup(p)).text, o.ready.text)
  await cancel(p, o)
}
async function normalReady(p, o) {
  o.initial = await openPopup(p)
  await signal(p, 'ready', o.initial)
  await p.clock.fastForward(30000)
  o.ready = await popup(p)
  eq('normal ready clears loading', o.ready.text, '')
  eq('normal ready does not time out', o.ready.retry, 0)
  eq('normal ready does not reload', o.ready.attempts, 1)
  await cancel(p, o)
}

async function transitions(p, o) {
 await select(p,'forest')
 await sendUrl(p,'forest',login)
 const ok={loggedIn:true,nickname:'森林观鸟',loginNickname:'森林观鸟',identityVerified:true}
 await sendUrl(p,'forest',login,ok)
 o.stale = await read(p)
 eq('stale login page remains expired',o.stale.header,'需登录')
 await sendUrl(p,'forest',neHome)
 eq('home without confirmation remains expired',(await read(p)).rail.forest,'需登录')
 await sendUrl(p,'forest',neHome,ok)
 await p.waitForTimeout(200)
 o.recovered = await read(p)
 eq('verified account header restored',o.recovered.header,'已登录')
 eq('verified account rail restored',o.recovered.rail.forest,'已登录')
 eq('account memberships intact',o.recovered.groups,memberships)
 await p.locator('.live-pane.sel .space-relogin').click()
 await p.waitForFunction(()=>qa.shows.some(s=>s.viewKey==='pop-forest'))
 await sendUrl(p,'forest',login,{loginLayer:true,attemptId:1})
 o.overlay = await read(p)
 eq('real login window does not change account status',o.overlay.rail.forest,'已登录')
 eq('real login window does not change underlying url',o.overlay.redirected,false)
 await p.keyboard.press('Escape')
 await p.waitForTimeout(160)
 eq('manual close preserves status',(await read(p)).header,'已登录')
}
async function afterReady(p,o) {
 o.initial = await openPopup(p)
 await signal(p,'ready',o.initial)
 await signal(p,'ready',o.initial)
 eq('only one refresh control',await p.locator('#login-pop .login-reload:visible').count(),1)
 await p.locator('#login-pop .login-reload').click()
 await p.waitForFunction(()=>qa.shows.filter(s=>s.viewKey&&s.force).length===2)
 o.reopened=await popup(p)
 eq('still same partition',o.reopened.target,target)
 await signal(p,'ready',o.initial)
 await signal(p,'fail',o.initial)
 eq('old refresh events cannot override loading',(await popup(p)).text,o.reopened.text)
 await signal(p,'ready',o.reopened)
 await cancel(p,o)
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_BIN, headless: true,
    args: ['--no-proxy-server', '--disable-background-networking', '--disable-extensions', '--host-resolver-rules=MAP * ~NOTFOUND']
  })
  try {
    for (const fn of process.argv.includes('--transitions') ? [transitions, afterReady] : [netease, scopedEvents, failure, noCallback, slowBridge, normalReady]) {
      const ctx = await browser.newContext({ viewport: { width: 1360, height: 820 }, locale: 'zh-CN', serviceWorkers: 'block' })
      const obs = log.scenarios[fn.name] = {}
      try { await fn(await setup(ctx), obs) }
      catch (e) { log.errors.push(fn.name + ' ' + String(e.stack || e).slice(0, 760)) }
      finally { await ctx.close() }
    }
  } finally { await browser.close() }
  eq('stable UI files', [...cache].filter(([k, v]) => !fs.readFileSync(k).equals(v)).length, 0)
  eq('no outside page', log.external, [])
  eq('no account changes', log.calls.filter(m => /save|publish|remove|clear|\.add|update|finishLogin|abandon/.test(m)), [])
}
run().catch(e => log.errors.push(String(e.stack || e))).finally(() => {
  log.tag = hash(JSON.stringify(Object.entries(log.assets).sort())).slice(0, 12)
  if (process.env.LOGIN_FEEDBACK_REPORT) fs.writeFileSync(process.env.LOGIN_FEEDBACK_REPORT, JSON.stringify(log, null, 2) + '\n')
  console.log(JSON.stringify({ tag: log.tag, checks: log.checks, errors: log.errors, failed: log.failed }))
  if (log.errors.length || log.failed.length) process.exitCode = 1
})
