'use strict';
// Chrome / Edge 探测与「每账号一个浏览器 profile」启动器
// 用 Chrome 的 --user-data-dir 隔离不同账号。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { PROFILE_DIR, appendLog, DATA_DIR } = require('./store');

const CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  process.env.LOCALAPPDATA + '\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];

let cached = null;

function findChrome(preferred) {
  if (preferred && fs.existsSync(preferred)) return preferred;
  if (cached && fs.existsSync(cached)) return cached;
  for (const p of CANDIDATES) {
    if (p && fs.existsSync(p)) { cached = p; return p; }
  }
  // 兜底：注册表 App Paths
  try {
    const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe', '/ve'], { encoding: 'utf8' });
    const m = out.match(/REG_SZ\s+(.+?)\s*$/m);
    if (m && fs.existsSync(m[1].trim())) { cached = m[1].trim(); return cached; }
  } catch (e) { /* ignore */ }
  return null;
}

function chromeVersion(exe) {
  // On Windows --version can open a browser. Use the installed application directory.
  if (process.platform === 'win32') {
    try {
      const dir = path.dirname(exe);
      const dll = /^msedge\.exe$/i.test(path.basename(exe)) ? 'msedge.dll' : 'chrome.dll';
      const installed = fs.readdirSync(dir).filter(v => /^\d+\.\d+\.\d+\.\d+$/.test(v) && fs.existsSync(path.join(dir,v,dll)));
      return installed.length === 1 ? installed[0] : 'unknown (mtime ' + fs.statSync(exe).mtime.toISOString().slice(0,10) + ')';
    } catch { return 'unknown'; }
  }
  try {
    const out = execFileSync(exe, ['--version'], { encoding: 'utf8', timeout: 15000 });
    return (out.match(/(\d+\.\d+\.\d+\.\d+)/) || [])[1] || out.trim();
  } catch (e) {
    try {
      const st = fs.statSync(exe);
      return 'unknown (mtime ' + st.mtime.toISOString().slice(0, 10) + ')';
    } catch (e2) { return 'unknown'; }
  }
}

function profileDirFor(account) {
  const dir = path.join(PROFILE_DIR, 'acct-' + account.id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

let puppeteer = null;
function getPuppeteer() {
  if (!puppeteer) puppeteer = require('puppeteer-core');
  return puppeteer;
}

/**
 * 用账号自己的 profile 启动一个 Chrome。
 * 同一个 profile 同时只能被一个 Chrome 占用，所以发布是串行的。
 */
// 上次被强杀留下的档案锁，启动前清掉（Windows 上 puppeteer 只看 lockfile）
function cleanupProfileLocks(dir) {
  for (const n of ['lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    try { fs.unlinkSync(path.join(dir, n)); } catch (e) {}
  }
}

// 杀掉还占着这个档案目录的 chrome / msedge（profile 锁被活进程占着时，清 lockfile 也没用）
function killProfileProcesses(dir) {
  if (!dir || process.platform !== 'win32') return 0;
  try {
    const { execSync } = require('child_process');
    const literal = String(dir).replace(/'/g, "''");
    const ps = [
      "$ErrorActionPreference='SilentlyContinue'",
      "$needle='" + literal + "'.ToLower()",
      "$n=0",
      "$ps=Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='msedge.exe'\"",
      "foreach($x in $ps){ if($x.CommandLine -and $x.CommandLine.ToLower().Contains($needle)){ Stop-Process -Id $x.ProcessId -Force; $n++ } }",
      "[Console]::Out.Write($n)",
    ].join('; ');
    const b64 = Buffer.from(ps, 'utf16le').toString('base64');
    const out = execSync('powershell.exe -NoProfile -NonInteractive -EncodedCommand ' + b64, { encoding: 'utf8', timeout: 30000 });
    return Number(String(out).trim()) || 0;
  } catch (e) { return 0; }
}
async function launchForAccount(account, settings, opts = {}) {
  const exe = findChrome(settings && settings.chromePath);
  if (!exe) throw new Error('没找到 Chrome / Edge，请安装 Chrome 或在设置里填 chrome.exe 路径');
  const userDataDir = profileDirFor(account);
  cleanupProfileLocks(userDataDir);
  const args = [
    '--no-first-run',
      '--disable-crash-reporter',
      '--disable-breakpad',
    '--no-default-browser-check',
    '--disable-blink-features=AutomationControlled',
    '--disable-features=Translate,OptimizationHints',
    '--window-size=1360,900'
  ];
  args.push('--no-proxy-server');
  if(account.platform==='demo')args.push('--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
  const headless = opts.headless === true;
  const launchOnce = (extraArgs) => getPuppeteer().launch({
    executablePath: exe,
    userDataDir,
    headless,
    args: args.concat(extraArgs || []),
    defaultViewport: headless ? { width: 1360, height: 900 } : null,
    ignoreDefaultArgs: ['--enable-automation'],
    env: browserEnv(),
    protocolTimeout: 180000
  });

  let browser;
  try {
    browser = await launchOnce([]);
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (!/Failed to launch|2147483651|0x80000003/i.test(msg)) throw e;
    appendLog({ level: 'warn', msg: '浏览器启动失败，改用 --no-sandbox 重试：' + msg.split('\n')[0], accountId: account.id });
    browser = await launchOnce(['--no-sandbox']);
  }
  appendLog({ level: 'debug', msg: 'chrome 已启动', accountId: account.id, headless, profile: userDataDir, proxy: '(直连)' });
  return browser;
}

// Chrome 的沙箱初始化要求 TEMP 可写，否则进程直接以 0x80000003 退出。
// exe 外壳里已经处理过这件事；puppeteer 起的 Chrome 也要补上。
function chromeTmpDir() {
  const dir = path.join(DATA_DIR, 'tmp');
  const list = [dir, path.join(require('os').tmpdir(), 'douya-chrome-tmp')];
  for (const d of list) {
    try {
      fs.mkdirSync(d, { recursive: true });
      const probe = path.join(d, '.probe');
      fs.writeFileSync(probe, '1');
      fs.unlinkSync(probe);
      return d;
    } catch (e) { /* 换下一个 */ }
  }
  return null;
}

function browserEnv() {
  const tmp = chromeTmpDir();
  if (!tmp) return undefined;
  return Object.assign({}, process.env, { TMP: tmp, TEMP: tmp });
}

async function cookiesOf(page, urls) {
  try {
    return await page.cookies(...(urls && urls.length ? urls : []));
  } catch (e) {
    return [];
  }
}

async function hasCookie(page, names, urls) {
  const list = await cookiesOf(page, urls);
  const set = new Set(list.map((c) => c.name));
  const want = Array.isArray(names) ? names : [];
  const hit = want.filter((n) => set.has(n));
  return { ok: hit.length > 0, hit, all: list.map((c) => c.name) };
}

module.exports = { cleanupProfileLocks, killProfileProcesses, findChrome, chromeVersion, profileDirFor, launchForAccount, cookiesOf, hasCookie, getPuppeteer, browserEnv };
