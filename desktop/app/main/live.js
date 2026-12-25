'use strict';
// 多开面板：每个账号一个常驻浏览器会话，把画面以 MJPEG 推给面板，输入事件回灌
const path = require('path');
const fs = require('fs');
const { getPuppeteer } = require('./chrome');
const { findChrome, killProfileProcesses, hasCookie } = require('./chrome');
const { db, PROFILE_DIR, appendLog, save } = require('./store');
const platforms = require('./platforms');

const VIEW_W = 1280;
const VIEW_H = 800;

const sessions = new Map(); // accountId -> session

function publicInfo(s) {
  return {
    accountId: s.accountId,
    url: s.url,
    title: s.title,
    running: true,
    viewers: s.listeners.size,
    width: VIEW_W,
    height: VIEW_H,
    frameAt: s.frameAt || null,
    needLogin: /login|passport|signin/i.test(String(s.url || '')),
  };
}

function pushState(s) {
  const running = sessions.has(s.accountId);
  if (typeof global.__douyaEmit === 'function') global.__douyaEmit({ type: 'live', info: running ? publicInfo(s) : { accountId: s.accountId, running: false } });
}

async function applyFingerprint(s, acc) {
  try {
    const fp = (acc && acc.fingerprint) || null;
    if (!s.page) return;
    if (fp && fp.ua) await s.page.setUserAgent(String(fp.ua));
    if (fp && fp.timezone) await s.page.emulateTimezone(String(fp.timezone));
    if (fp && fp.viewport && fp.viewport.width && fp.viewport.height) {
      await s.page.setViewport({ width: Number(fp.viewport.width), height: Number(fp.viewport.height) });
    }
    if (fp && fp.locale !== undefined) {
      await s.page.evaluateOnNewDocument((loc) => {
        try { Object.defineProperty(navigator, 'language', { get: () => loc }); } catch (e) {}
      }, String(fp.locale || 'zh-CN'));
    }
    const seedStr = String((acc && acc.id) || s.accountId || 'seed');
    let seed = 2166136261;
    for (let i = 0; i < seedStr.length; i++) seed = (seed ^ seedStr.charCodeAt(i)) * 16777619 >>> 0;
    await s.page.evaluateOnNewDocument((seedNum) => {
      try {
        const rnd = (i) => {
          let x = (seedNum + i * 2654435761) >>> 0;
          x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0;
          return (x % 7) / 255;
        };
        const orig = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function () {
          try {
            const ctx = this.getContext('2d');
            if (ctx && this.width && this.height) {
              const d = ctx.getImageData(0, 0, Math.min(6, this.width), Math.min(6, this.height));
              for (let i = 0; i < d.data.length; i += 4) { d.data[i] = Math.max(0, Math.min(255, d.data[i] + Math.round(rnd(i) * 255))); }
              ctx.putImageData(d, 0, 0);
            }
          } catch (e) {}
          return orig.apply(this, arguments);
        };
        const gp = WebGLRenderingContext.prototype.getParameter;
        WebGLRenderingContext.prototype.getParameter = function (p) {
          if (p === 37445) return 'Google Inc. (Douya ' + (seedNum % 97) + ')';
          if (p === 37446) return 'ANGLE (Douya ' + (seedNum % 97) + ')';
          return gp.apply(this, arguments);
        };
        const gp2 = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype.getParameter;
        if (gp2) {
          WebGL2RenderingContext.prototype.getParameter = function (p) {
            if (p === 37445) return 'Google Inc. (Douya ' + (seedNum % 97) + ')';
            if (p === 37446) return 'ANGLE (Douya ' + (seedNum % 97) + ')';
            return gp2.apply(this, arguments);
          };
        }
      } catch (e) {}
    }, seed);
    s.__fpApplied = true;
  } catch (e) { /* 指纹失败不阻塞开窗 */ }
}

async function ensurePage(s) {
  const pages = await s.browser.pages();
  const page = pages[0] || (await s.browser.newPage());
  if (!page.viewport()) await page.setViewport({ width: VIEW_W, height: VIEW_H });
  s.page = page;

  try { const __acc = s.account || null; if (__acc) await applyFingerprint(s, __acc); } catch (e) {}
  page.on('framenavigated', async (frame) => {
    if (frame !== page.mainFrame()) return;
    s.url = page.url();
    try { s.title = await page.title(); } catch (e) { s.title = ''; }
    pushState(s);
  });
  page.on('load', () => { pushState(s); });
  return page;
}

// 画面采集：定时截图（比 screencast 稳，静态页也会持续刷新），有输入时立刻补一帧
function publishFrame(s) {
  if (!s.frame) return;
  for (const res of s.listeners) {
    try {
      res.write('--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ' + s.frame.length + '\r\n\r\n');
      res.write(s.frame);
      res.write('\r\n');
    } catch (e) {
      s.listeners.delete(res);
    }
  }
}

async function capture(s) {
  if (!s.page || s.dead || s.capturing) return;
  const _frameDelay = Number(process.env.DOUYA_LIVE_FRAME_DELAY_MS || 0);
  if (_frameDelay > 0 && !s.seq) {
    if (!s._delayBase) s._delayBase = Date.now();
    if (Date.now() - s._delayBase < _frameDelay) return;
  }
  s.capturing = true;
  s.captureStarted = Date.now();
  try {
    const buf = await Promise.race([
      s.page.screenshot({ type: 'jpeg', quality: 60, captureBeyondViewport: false, timeout: 5000 }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('截图超时')), 6000)),
    ]);
    s.frame = buf;
    s.seq = (s.seq || 0) + 1;
    s.frameAt = new Date().toISOString();
    publishFrame(s);
  } catch (e) {
    // CDP_CAPTURE_FALLBACK：部分 Chrome/无头组合下 page.screenshot 会一直超时，改用 CDP 直接取图
    try {
      if (s.page && !s.page.isClosed()) {
        if (!s._cdp) s._cdp = await s.page.createCDPSession();
        await s.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 120)))).catch(() => {});
        const shot = await s._cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 60, fromSurface: true });
        if (shot && shot.data) {
          s.frame = Buffer.from(shot.data, 'base64');
          s.seq = (s.seq || 0) + 1;
          s.frameAt = new Date().toISOString();
          publishFrame(s);
          return;
        }
      }
    } catch (e2) {
      if (!s.dead && !s.cdpWarned) { s.cdpWarned = true; appendLog({ level: 'warn', msg: 'CDP 取图也失败：' + e2.message, accountId: s.accountId }); }
    }
    if (!s.dead && !s.captureWarned) { s.captureWarned = true; appendLog({ level: 'warn', msg: '截图失败：' + e.message, accountId: s.accountId }); }
  } finally {
    s.capturing = false;
  }
}

function captureIntervalMs(s) {
  if (s.listeners && s.listeners.size > 0) return 260;
  if (s.lastInputAt && Date.now() - s.lastInputAt < 15000) return 320;
  if (s.lastUiPoll && Date.now() - s.lastUiPoll < 12000) return 400;
  return 1000;
}

function pumpFrames(s) {
  const tick = () => {
    if (s.dead) return;
    // 看门狗：上一次截图挂了就强制复位，别把整条循环卡死
    if (s.capturing && s.captureStarted && Date.now() - s.captureStarted > 8000) s.capturing = false;
    capture(s).then(() => { if (!s.dead) s.timer = setTimeout(tick, captureIntervalMs(s)); });
  };
  if (s.timer) clearTimeout(s.timer);
  tick();
}

function startScreencast(s) {
  pumpFrames(s);
}

async function start(accountId) {
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error('账号不存在');
  if (sessions.has(accountId)) {
    const cur = sessions.get(accountId);
    // 会话还在、浏览器还连着就直接复用，避免同一个档案起第二个浏览器
    if (cur && cur.browser && typeof cur.browser.isConnected === 'function' && cur.browser.isConnected()) {
      return publicInfo(cur);
    }
    sessions.delete(accountId);
  }

  const exe = findChrome(db.settings.chromePath);
  if (!exe) throw new Error('没找到 Chrome/Edge，先在「环境」里指定浏览器路径');
  const profile = path.join(PROFILE_DIR, 'acct-' + account.id);
  fs.mkdirSync(profile, { recursive: true });

  // 独立窗口开着时，同一个档案起不了第二个浏览器，先把它关掉
  if (windows.has(accountId)) {
    try { await windows.get(accountId).browser.close(); } catch (e) { /* ignore */ }
    windows.delete(accountId);
    appendLog({ level: 'info', msg: '已关闭独立窗口，改为面板内会话：' + (account.name || accountId) });
  }

  // 档案目录写不进去的话（权限受限），Chrome 起不来只会报「already running」，先自己查清楚
  try {
    const probe = path.join(profile, '.write-probe');
    fs.writeFileSync(probe, String(Date.now()));
    fs.unlinkSync(probe);
  } catch (e) {
    throw new Error('浏览器档案目录不可写（权限不足）：' + profile + ' —— ' + e.message);
  }

  const args = [
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-blink-features=AutomationControlled',
    '--lang=zh-CN',
  ];
  args.push('--no-proxy-server');

  const launch = () => getPuppeteer().launch({
    executablePath: exe,
    userDataDir: profile,
    headless: true,
    args,
    defaultViewport: { width: VIEW_W, height: VIEW_H },
    ignoreDefaultArgs: ['--enable-automation'],
  });

  let browser;
  try {
    browser = await launch();
  } catch (e) {
    if (!/already running|正在使用|Singleton/i.test(e.message || '')) throw e;
    // 上一次被强杀会留下 lockfile/SingletonLock（puppeteer 在 Windows 上只认 lockfile）；
    // 也可能锁还被活进程占着，删不掉 —— 隔一会儿多试几次，别一失败就报给用户
    let lastErr = e;
    for (let attempt = 0; attempt < 4; attempt++) {
      for (const f of ['lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
        try { fs.unlinkSync(path.join(profile, f)); } catch (err) { /* 删不掉说明还被占用，交给下面的等待 */ }
      }
      const killed = attempt > 0 ? killProfileProcesses(profile) : 0;
      if (killed) {
        appendLog({ level: 'warn', msg: '档案被残留浏览器占用，已结束 ' + killed + ' 个进程后重试：' + path.basename(profile) });
      }
      await new Promise((res) => setTimeout(res, 600 + attempt * 900));
      try {
        browser = await launch();
        lastErr = null;
        break;
      } catch (err2) {
        lastErr = err2;
        if (!/already running|正在使用|Singleton/i.test(err2.message || '')) break;
      }
    }
    if (lastErr) throw lastErr;
  }

  const s = {
    accountId,
    account, // 指纹用
    browser,
    page: null,
    cdp: null,
    url: '',
    title: '',
    frame: null,
    frameAt: null,
    listeners: new Set(),
    timer: null,
    capturing: false,
    dead: false,
    startedAt: new Date().toISOString(),
  };
  sessions.set(accountId, s);

  browser.on('disconnected', () => {
    sessions.delete(accountId);
    for (const res of s.listeners) { try { res.end(); } catch (e) { /* ignore */ } }
    s.listeners.clear();
    if (typeof global.__douyaEmit === 'function') global.__douyaEmit({ type: 'live', info: { accountId, running: false } });
    appendLog({ level: 'info', msg: '会话已关闭：' + account.name, accountId });
  });

  const page = await ensurePage(s);
  const adapter = platforms.get(account.platform);
  // 起完浏览器必须把页面打开到该去的地方：只 start 不 goto 会停在 about:blank，
  // 拿到的一直是同一张白图（本轮就用本地演练站点复现过：url=about:blank、正文长度 0）
  const startUrl = (account.loginState === 'ok') ? (adapter.homeUrl || adapter.loginUrl) : (adapter.loginUrl || adapter.homeUrl);
  try {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
    s.url = page.url();
  } catch (e) {
    appendLog({ level: 'warn', msg: '打开页面失败（' + startUrl + '）：' + (e && e.message || e), accountId });
  }
  const home = adapter.homeUrl || 'https://www.baidu.com';
  // 先返回、后在后台加载：面板要的是"马上有画面"，不是等整页资源
  startScreencast(s);
  page.goto(home, { waitUntil: 'domcontentloaded', timeout: 20000 }).then(() => {
    s.url = page.url();
    return page.title().then((t) => { s.title = t; }).catch(() => {});
  }).catch((e) => {
    appendLog({ level: 'warn', msg: '打开首页失败：' + e.message, accountId: s.accountId });
  });
  if (s.url == null) s.url = home;
  await capture(s).catch(() => {});
  appendLog({ level: 'info', msg: '会话已启动：' + account.name, accountId });
  return publicInfo(s);
}

async function stop(accountId) {
  const s = sessions.get(accountId);
  if (!s) return { ok: true };
  s.dead = true;
  if (s.timer) { clearTimeout(s.timer); s.timer = null; }
  try { await s.browser.close(); } catch (e) { /* ignore */ }
  sessions.delete(accountId);
  return { ok: true };
}

async function goto(accountId, url) {
  const s = sessions.get(accountId);
  if (!s) throw new Error('会话没在运行');
  await s.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  s.url = s.page.url();
  try { s.title = await s.page.title(); } catch (e) { s.title = ''; }
  await capture(s);
  return publicInfo(s);
}

async function reload(accountId) {
  const s = sessions.get(accountId);
  if (!s) throw new Error('会话没在运行');
  await s.page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  return publicInfo(s);
}

async function back(accountId) {
  const s = sessions.get(accountId);
  if (!s) throw new Error('会话没在运行');
  await s.page.goBack({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
  return publicInfo(s);
}

async function ensureCdp(s) {
  if (s.cdp) return s.cdp;
  s.cdp = await (s.page.createCDPSession ? s.page.createCDPSession() : s.page.target().createCDPSession());
  return s.cdp;
}

// 输入事件：坐标为 0~1 相对比例
async function input(accountId, ev) {
  const s = sessions.get(accountId);
  if (!s || !s.page || s.dead) return { ok: false, reason: '会话没在运行' };
  s.lastInputAt = Date.now();
  const cdp = await ensureCdp(s);
  const x = Math.max(0, Math.min(1, Number(ev.x) || 0)) * VIEW_W;
  const y = Math.max(0, Math.min(1, Number(ev.y) || 0)) * VIEW_H;
  const type = ev.type;

  if (type === 'mouseMove') {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
  } else if (type === 'mouseDown' || type === 'mouseUp') {
    const button = ev.button || 'left';
    await cdp.send('Input.dispatchMouseEvent', {
      type: type === 'mouseDown' ? 'mousePressed' : 'mouseReleased',
      x, y, button, buttons: type === 'mouseDown' ? 1 : 0, clickCount: 1,
    });
  } else if (type === 'wheel') {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: Number(ev.deltaY) || 0 });
  } else if (type === 'text') {
    await cdp.send('Input.insertText', { text: String(ev.text || '') });
  } else if (type === 'key') {
    const key = String(ev.key || '');
    const map = {
      Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
      Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
      Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
      Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
      ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
      ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
      ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
      ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
    };
    const info = map[key];
    if (!info) return { ok: false, reason: '不支持这个键' };
    await cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, info));
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: info.key, code: info.code, windowsVirtualKeyCode: info.windowsVirtualKeyCode });
  } else {
    return { ok: false, reason: '未知事件' };
  }
  // 操作完立刻补一帧，点一下马上能看到反应
  setTimeout(() => capture(s), 60);
  return { ok: true };
}

// 打开「登录窗口」：给用户一个正常的浏览器窗口，自己扫码/输验证码登录。
// 登录完不用点任何东西：面板会周期读 cookie，命中就把账号标成已登录。
async function loginWindow(accountId) {
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error('账号不存在');
  const adapter = require('./platforms').get(account.platform);
  // 直接开登录页，不要先走 home 再跳（两次整页加载会多等十几秒）
  const target = adapter.loginUrl || adapter.homeUrl;
  // 先把能立刻判断的错误挡在前面（找不到浏览器/平台不支持），避免"点了没反应"
  const exe = findChrome(db.settings.chromePath);
  if (!exe) throw new Error('没找到 Chrome/Edge，先在「环境」里指定浏览器路径');
  if (!adapter) throw new Error('不支持的平台：' + account.platform);
  // Chrome 冷启动要 8–15 秒，这里不阻塞按钮：立刻返回，窗口在后台起来
  const task = openWindow(accountId, target).then((res) => {
    const rec = windows.get(accountId);
    if (rec) {
      rec.url = (rec.page && rec.page.url && rec.page.url()) || target;
      try { rec.page.bringToFront(); } catch (e) { /* ignore */ }
    }
    appendLog({ level: 'info', msg: '登录窗口已就绪：' + (account.name || accountId) + ' · ' + (res && res.url || target) });
    return res;
  }).catch((e) => {
    appendLog({ level: 'error', msg: '打开登录窗口失败：' + (account.name || accountId) + ' · ' + e.message });
    return { ok: false, message: e.message };
  });
  pendingLogins.set(accountId, task);
  task.then(() => pendingLogins.delete(accountId), () => pendingLogins.delete(accountId));
  return { ok: true, accountId, url: target, mode: 'window', pending: true };
}

// 点完「登录」后前端来问一句：窗口起来没
async function loginWindowState(accountId) {
  const rec = windows.get(accountId);
  if (rec) return { ok: true, ready: true, url: rec.url };
  const t = pendingLogins.get(accountId);
  if (t) return { ok: true, ready: false, pending: true };
  return { ok: true, ready: false, pending: false };
}

// 在独立窗口里打开这个账号的网页（调试用：用户想「看见网页在跑」）
const windows = new Map();
const pendingLogins = new Map();

async function openWindow(accountId, startUrl) {
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error('账号不存在');
  const exe = findChrome(db.settings.chromePath);
  if (!exe) throw new Error('没找到 Chrome/Edge，先在「环境」里指定浏览器路径');
  const adapter = require('./platforms').get(account.platform);
  if (!adapter) throw new Error('不支持的平台：' + account.platform);
  if (sessions.has(accountId)) await stop(accountId);
  const profile = path.join(PROFILE_DIR, 'acct-' + account.id);
  fs.mkdirSync(profile, { recursive: true });
  const args = [
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-blink-features=AutomationControlled',
    '--no-first-run',
    '--no-default-browser-check',
    '--lang=zh-CN',
    '--window-size=1360,900',
    '--window-position=80,40',
    '--start-maximized',
  ];
  const tmpDir = path.join(PROFILE_DIR, '..', 'tmp');
  try { fs.mkdirSync(tmpDir, { recursive: true }); } catch (e) { /* ignore */ }
  args.push('--no-proxy-server');
  const prev = windows.get(accountId);
  if (prev) {
    try { await prev.browser.close(); } catch (e) { /* ignore */ }
    windows.delete(accountId);
  }
  const _t0 = Date.now();
  const browser = await getPuppeteer().launch({
    executablePath: exe,
    userDataDir: profile,
    headless: false,
    args,
    defaultViewport: null,
    env: Object.assign({}, process.env, { TMP: tmpDir, TEMP: tmpDir }),
    ignoreDefaultArgs: ['--enable-automation'],
  });
  const _t1 = Date.now();
  const page = (await browser.pages())[0] || (await browser.newPage());
  const url = startUrl || adapter.homeUrl;
  try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { /* 让窗口先出来 */ }
  appendLog({ level: 'info', msg: '开窗耗时 launch=' + (_t1 - _t0) + 'ms 导航=' + (Date.now() - _t1) + 'ms · ' + (account.name || accountId) });
  const rec = { accountId, browser, page, url: page.url() || url, at: new Date().toISOString() };
  windows.set(accountId, rec);
  armLoginPersist(account, page, browser);
  // 顶到最前：窗口常被主窗口挡住，这里再主动激活一次
  try { await page.bringToFront(); } catch (e) { /* ignore */ }
  if (process.platform === 'win32') {
    try {
      const { execFile } = require('child_process');
      const ps = [
        '-NoProfile', '-Command',
        "$p = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -match '创作|抖音|小红书' } | Select-Object -First 1; if ($p) { (New-Object -ComObject WScript.Shell).AppActivate($p.Id) | Out-Null }",
      ];
      execFile('powershell.exe', ps, { windowsHide: true }, () => {});
    } catch (e) { /* ignore */ }
  }

  browser.on('disconnected', () => { windows.delete(accountId); });
  appendLog({ level: 'info', msg: '已在独立窗口打开：' + (account.name || accountId) + ' · ' + rec.url });
  return { ok: true, accountId, url: rec.url, title: await page.title().catch(() => '') };
}

function profilePath(accountId) {
  return path.join(PROFILE_DIR, 'acct-' + accountId);
}

function persistLogin(accountId) {
  const a = db.accounts.find((x) => x.id === accountId);
  const dir = profilePath(accountId);
  if (!a || a.loginRequired || a.identityMismatch || a.platformUid || a.uid || a.loginState === 'ok') return false;
  if (!fs.existsSync(dir)) return false;
  a.loginState = 'ok';
  a.lastLoginAt = new Date().toISOString();
  save();
  appendLog({ level: 'info', msg: '登录已保存 · ' + (a.name || a.id), accountId: a.id, profile: dir });
  if (typeof global.__douyaEmit === 'function') {
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
  }
  return true;
}

async function probePageLogin(account, page) {
  if (account.loginRequired) return {hit:[],url:''};
  const adapter = platforms.get(account.platform);
  if (!adapter || !page || !(adapter.cookieKeys || []).length) return { hit: [], url: '' };
  let origin = '';
  try { origin = new URL(adapter.homeUrl).origin; } catch (e) { /* 没有可解析的首页 */ }
  const info = await hasCookie(page, adapter.cookieKeys, origin ? [origin] : []);
  let url = '';
  try { url = page.url() || ''; } catch (e) { url = ''; }
  const stillLogin = /login|passport|sso/i.test(url);
  if (info.ok && !stillLogin) persistLogin(account.id);
  return { hit: info.hit || [], url };
}

function armLoginPersist(account, page, browser) {
  if (!account || !page || !browser) return;
  const timer = setInterval(() => {
    probePageLogin(account, page).catch(() => {});
  }, 3000);
  const stop = () => clearInterval(timer);
  browser.once('disconnected', stop);
  probePageLogin(account, page).catch(() => {});
}

async function inspectAccountLogin(accountId) {
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error('账号不存在');
  const profileDir = profilePath(account.id);
  const win = windows.get(accountId);
  const sess = sessions.get(accountId);
  const page = (win && win.page) || (sess && sess.page) || null;
  let hit = [];
  let url = '';
  if (page) {
    const probed = await probePageLogin(account, page);
    hit = probed.hit;
    url = probed.url;
  }
  const fresh = db.accounts.find((a) => a.id === accountId) || account;
  return {
    open: !!page,
    hit: fresh.loginRequired ? [] : hit,
    url: fresh.loginRequired ? '' : url,
    saved: !fresh.loginRequired && fresh.loginState === 'ok' && fs.existsSync(profileDir),
    profileDir,
  };
}

async function closeAllBrowsers() {
  for (const id of Array.from(windows.keys())) {
    const rec = windows.get(id);
    try { if (rec && rec.browser) await rec.browser.close(); } catch (e) { /* 窗口已关 */ }
    windows.delete(id);
  }
  await stopAll();
}

async function closeWindow(accountId) {
  const rec = windows.get(accountId);
  if (!rec) return { ok: false, message: '没有打开的独立窗口' };
  try { await rec.browser.close(); } catch (e) { /* ignore */ }
  windows.delete(accountId);
  return { ok: true };
}

function windowsList() {
  return Array.from(windows.values()).map((w) => ({ accountId: w.accountId, url: w.url, at: w.at }));
}

async function evaluate(accountId, expression) {
  const s = sessions.get(accountId);
  if (!s || !s.page) throw new Error('会话没在运行');
  const out = await s.page.evaluate((code) => {
    // eslint-disable-next-line no-eval
    const r = eval(code);
    return typeof r === 'object' ? JSON.stringify(r) : String(r);
  }, String(expression || ''));
  return { ok: true, result: out };
}

// 最新一帧的序号与数据，供前端按需拉取（比 multipart 更稳）
function frameSeq(accountId) {
  const s = sessions.get(accountId);
  if (s) s.lastUiPoll = Date.now();
  return s ? (s.seq || 0) : 0;
}

function latestFrame(accountId) {
  const s = sessions.get(accountId);
  return s && s.frame ? s.frame : null;
}

function debug(accountId) {
  const s = sessions.get(accountId);
  if (!s) return { running: false };
  return {
    running: true,
    hasPage: !!s.page,
    hasTimer: !!s.timer,
    capturing: !!s.capturing,
    dead: !!s.dead,
    seq: s.seq || 0,
    listeners: s.listeners.size,
    frameBytes: s.frame ? s.frame.length : 0,
    captureWarned: !!s.captureWarned,
    url: s.url,
  };
}

function attach(accountId, res) {
  const s = sessions.get(accountId);
  if (!s) return false;
  res.writeHead(200, {
    'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Connection: 'keep-alive',
    Pragma: 'no-cache',
  });
  if (s.frame) {
    res.write('--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ' + s.frame.length + '\r\n\r\n');
    res.write(s.frame);
    res.write('\r\n');
  }
  s.listeners.add(res);
  res.on('close', () => s.listeners.delete(res));
  return true;
}

function pageOf(accountId) {
  const s1 = sessions.get(accountId);
  return s1 ? s1.page : null;
}

function list() {
  return Array.from(sessions.values()).map(publicInfo);
}

async function stopAll() {
  for (const id of Array.from(sessions.keys())) await stop(id);
}


async function clickQr(accountId) {
  const s = sessions.get(accountId);
  if (!s || !s.page) return { ok: false, error: '会话没起来' };
  const sels = ['[class*=qr-switch]','[class*=switch-qr]','.qr-tab','[class*=qrcode] img','img[class*=qr]','[title*=二维码]','[aria-label*=二维码]'];
  for (const sel of sels) {
    try { const h = await s.page.$(sel); if (h) { await h.click({ timeout: 1500 }); return { ok: true, selector: sel }; } } catch (e) {}
  }
  // 退一步：按文字找「扫码/二维码」
  try {
    const h = await s.page.evaluateHandle(() => {
      const all = Array.from(document.querySelectorAll('div,span,a,button'));
      return all.find((n) => /扫码登录|二维码登录|扫码/.test((n.textContent || '').trim()) && (n.textContent || '').trim().length <= 12) || null;
    });
    const el = h.asElement();
    if (el) { await el.click({ timeout: 1500 }); return { ok: true, selector: 'text-扫码' }; }
  } catch (e) {}
  return { ok: false, error: '没找到二维码切换入口' };
}

module.exports = {
  clickQr, start, stop, list, pageOf, goto, reload, back, input, attach, evaluate, frameSeq, latestFrame, debug, stopAll, openWindow, closeWindow, closeAllBrowsers, inspectAccountLogin, loginWindow, loginWindowState, windowsList, sessions, windows };
// 「登录」是异步开窗：这里记住还在起来的任务，前端可轮询 ready
