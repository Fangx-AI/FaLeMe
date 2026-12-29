// Electron 外壳：无边框自绘窗口 + 单实例 + 内置 Node 后端
// 说明：本机必须在 setPath('userData') 指向可写目录后再建窗口，
// 否则 Electron 会以 0xC0000005 在启动早期崩溃（已实测）。
const path = require('path');
const fs = require('fs');
const BOOT_T0 = Date.now();
function bootMs() { return Date.now() - BOOT_T0; }
function bootLog(tag) {
  const line = new Date().toISOString() + ' ' + tag + ' +' + bootMs() + 'ms';
  try {
    const dir = path.join(userDataDir, 'logs');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'boot.log'), line + '\r\n');
  } catch (e) { /* 记不下来不影响启动 */ }
  console.log(line);
}

const { app, BrowserWindow, BrowserView, WebContentsView, ipcMain, shell, session, net, Tray, Menu, nativeImage } = require('electron');
require('./publish-direct').setup(app);
const articlePublish = require('./article-publish');

let dataRoot;
try{dataRoot=require('./data-location').dir;}catch(e){require('electron').dialog.showErrorBox('发了么 数据目录不可用',e.message);process.exit(1);}
if (!process.env.DOUYA_RELAUNCHED && !process.argv.some((a) => a.indexOf('--no-sandbox') === 0)) {
  try {
    const { spawn } = require('child_process');
    const goodUd = path.join(dataRoot,'electron');
    try { fs.mkdirSync(goodUd, { recursive: true }); } catch (e) {}
    const dropGpu = /^(--disable-gpu|--disable-software-rasterizer)(=|$)/;
    const args = process.argv.slice(1).filter((a) => !dropGpu.test(String(a || ''))).concat([
      '--no-sandbox',
      '--user-data-dir=' + goodUd,
    ]);
    spawn(process.execPath, args, { detached: true, stdio: 'ignore', env: Object.assign({}, process.env, { DOUYA_RELAUNCHED: '1' }) }).unref();
    process.exit(0);
  } catch (e) { /* 起不来就继续走默认路径 */ }
}
const PORT = Number(process.env.DOUYA_PORT||7788);
const APP_NAME = '发了么';

app.setName(APP_NAME);
function cliUserData() {
  const argv = process.argv;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.indexOf('--user-data-dir=') !== 0) continue;
    let value = a.slice('--user-data-dir='.length).replace(/^"|"$/g, '');
    let best = value && fs.existsSync(value) ? value : '';
    const extra = [];
    for (let j = i + 1; j < argv.length; j++) {
      if (String(argv[j]).indexOf('--') === 0) break;
      extra.push(argv[j]);
      const joined = [value].concat(extra).join(' ');
      if (fs.existsSync(joined)) best = joined;
    }
    return best || value;
  }
  return '';
}
const cliUD = cliUserData();
const userDataDir = cliUD || path.join(dataRoot,'electron');
fs.mkdirSync(userDataDir,{recursive:true});
console.log('USERDATA ' + userDataDir + ' cli=' + !!cliUD);
app.setPath('userData', userDataDir);
app.setPath('sessionData', userDataDir);
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('high-dpi-support', '1');

let srvEarly = null;
let win = null;
let serverStarted = false;
let actualPort = 0;
let tray = null;
let quitting = false;

// 在 app ready 之前就把 http 服务模块 require 进来（纯 node，不依赖窗口），
// 这样它和 Chromium 初始化并行，省掉建窗后才开始加载的 700ms。
const gotLock=app.requestSingleInstanceLock();
if(gotLock){
  try{srvEarly=require(path.join(__dirname,'server.js'));bootLog('SERVER_PRELOADED');}
  catch(e){bootLog('SERVER_PRELOAD_FAIL '+e.message);require('electron').dialog.showErrorBox('发了么 无法启动',e.message);app.exit(1);}
}

function startServer() {
  if (serverStarted) return;
  serverStarted = true;
  try {
    const srv = srvEarly || require(path.join(__dirname, 'server.js'));
    if (srv && srv.server) {
      srv.server.on('error', (e) => console.log('SERVER_ERR ' + e.message));
      const takePort = () => {
        const addr = srv.server.address();
        if (addr && addr.port) { actualPort = addr.port; bootLog('SERVER_PORT ' + actualPort); }
      };
      if (srv.server.listening) takePort(); else srv.server.once('listening', takePort);
      console.log('SERVER_IMPORTED');
    }
  } catch (e) {
    console.log('SERVER_FAIL ' + e.message);
  }
}

const embedViews = new Map();
let embedWin = null;
let embedActive = null;
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
function lookupEnv(accountId) {
  let store;
  try { store = require('./store'); } catch (e) { return null; }
  const list = (store.db && store.db.environments) || [];
  const id = String(accountId || '');
  return list.find((env) => env && Array.isArray(env.accountIds) && env.accountIds.indexOf(id) >= 0) || null;
}
async function applyCdpFingerprint(view, fp) {
  if (!view || !view.webContents || view.webContents.isDestroyed()) return;
  const tz = String((fp && fp.timezone) || '').trim();
  const locale = String((fp && fp.locale) || '').trim();
  const width = Number(fp && fp.width);
  const height = Number(fp && fp.height);
  const hasSize = Number.isFinite(width) && Number.isFinite(height) && width >= 320 && height >= 320;
  const dbg = view.webContents.debugger;
  if (!tz && !locale && !hasSize) {
    if (dbg.isAttached()) {
      try { await dbg.sendCommand('Emulation.clearDeviceMetricsOverride'); } catch (e) {}
    }
    return;
  }
  try {
    if (!dbg.isAttached()) dbg.attach('1.3');
    if (tz) await dbg.sendCommand('Emulation.setTimezoneOverride', { timezoneId: tz });
    if (locale) {
      try { await dbg.sendCommand('Emulation.setLocaleOverride', { locale }); } catch (e) {}
    }
    if (hasSize) {
      await dbg.sendCommand('Emulation.setDeviceMetricsOverride', {
        width: Math.round(width),
        height: Math.round(height),
        deviceScaleFactor: 1,
        mobile: false,
      });
    } else {
      try { await dbg.sendCommand('Emulation.clearDeviceMetricsOverride'); } catch (e) {}
    }
  } catch (e) { /* 设不上就只留在环境档案里 */ }
}
async function applyAccountSession(accountId, view) {
  const part = partitionFor(accountId);
  const ses = session.fromPartition(part);
  const env = lookupEnv(accountId);
  const fp = (env && env.fingerprint) || {};
  await require('./publish-direct').configureBrowsing(ses);
  const ua = String(fp.ua || '').trim() || CHROME_UA;
  const locale = String(fp.locale || '').trim();
  try {
    if (locale) ses.setUserAgent(ua, locale);
    else ses.setUserAgent(ua);
  } catch (e) {
    try { ses.setUserAgent(ua); } catch (e2) {}
  }
  if (view && view.webContents && !view.webContents.isDestroyed()) {
    try { view.webContents.setUserAgent(ua); } catch (e) {}
    await applyCdpFingerprint(view, fp);
  }
}

function partitionFor(id) {
  const safe = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  return 'persist:acct-' + (safe || 'unknown');
}
function pageUrl(url) {
  try { return new URL(url); } catch (e) { return null; }
}
function isAuthUrl(url) {
  const u = pageUrl(url);
  if (!u) return true;
  const host = u.hostname.toLowerCase();
  const path = u.pathname || '/';
  const hash = u.hash || '';
  if (/passport\.|sso\./i.test(host)) return true;
  if (/\/(login|passport|signin|sign_in|sign-in|loginpage|userauth)(\/|$|\.)/i.test(path)) return true;
  if (/login\.html$/i.test(path) || /\/login\/?$/i.test(path)) return true;
  if (/login|signin|sign_in/i.test(hash)) return true;
  return false;
}
function loggedInUrl(url) {
  const u = pageUrl(url);
  if (!u || u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  const path = u.pathname || '/';
  const hash = u.hash || '';
  // 创作者路径只说明到了后台域名。选择页和已登录首页是同一条地址，不能单凭路径算登录。
  if (host === 'creator.douyin.com') return /^\/creator-micro\//.test(path);
  if (isAuthUrl(url)) return false;
  if (host === 'weibo.com' || host === 'www.weibo.com' || host === 'me.weibo.com') {
    if (/signin|login/i.test(path + hash)) return false;
    return true;
  }
  if (host === 'zhihu.com' || host === 'www.zhihu.com') {
    if (/signin|signup|login/i.test(path + hash)) return false;
    return true;
  }
  if (/^(mp\.weixin\.qq\.com|member\.bilibili\.com|channels\.weixin\.qq\.com|work\.weixin\.qq\.com|cp\.kuaishou\.com|om\.qq\.com|mp\.toutiao\.com|mp\.sohu\.com|www\.jianshu\.com|jianshu\.com|mp\.yiche\.com|mp\.163\.com|mp\.dayu\.com|mp\.yidianzixun\.com|mp\.xueqiu\.com|creator\.xiaohongshu\.com)$/.test(host)) return true;
  if ((!path || path === '/') && /^#\/[A-Za-z]/.test(hash) && !/login|signin/i.test(hash)) return true;
  if (!path || path === '/') return false;
  return true;
}
// Only the creator's own visible account navigation on the top-level Weibo
// page is eligible. Feed links, avatars, cookies and arbitrary frame data are not IDs.
function readWeiboUid(name) {
  try {
    const origins=['https://weibo.com','https://www.weibo.com','https://me.weibo.com'];
    if (!name || window!==window.top || !origins.includes(location.origin)) return '';
    const anchors=[...document.querySelectorAll('.woo-tab-nav a[title][href*="/u/"]')]
      .filter(a=>a.getClientRects().length&&getComputedStyle(a).visibility==='visible'&&Number(getComputedStyle(a).opacity)>0&&!a.closest('[hidden],[aria-hidden=true]'));
    if (anchors.length!==1 || anchors[0].title.trim()!==name.trim()) return '';
    const target=new URL(anchors[0].href);
    if (!origins.includes(target.origin)||target.username||target.password) return '';
    return target.pathname.match(/^\/u\/([1-9]\d{0,23})\/?$/)?.[1]||'';
  } catch { return ''; }
}
// Serialized into the creator's main document. Do not infer identity from the
// presence of statistics, suggested authors, cached markup or the page URL.
function readXhsOwner(bad, picOf, boxOk) {
  const none = {name:'', avatar:'', confident:false, visibleName:false};
  if (window !== window.top || location.origin !== 'https://creator.xiaohongshu.com') return none;
  const visible = el => {
    if (!el || el.closest('[hidden],[inert],[aria-hidden="true"]') ||
        (el.checkVisibility && !el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))) return false;
    const b = el.getBoundingClientRect();
    return b.width>0 && b.height>0 && b.bottom>0 && b.right>0 && b.top<innerHeight && b.left<innerWidth;
  };
  const excluded = 'article,aside,footer,[data-owner="other"],.activity-item,.user-feed,.peer-card,[role="dialog"],[role="listitem"],[contenteditable]:not([contenteditable=false]),' +
    '.note-card,.note-item,.note-list,.feed-item,.feed-list,[class*="comment" i],[class*="recommend" i],[class*="message" i],.notice-list,.notification';
  const clean = el => String(el.innerText || '').replace(/[\u200b\ufeff]/g,'').trim().normalize('NFC');
  for (const node of document.querySelectorAll('dialog[open],[role="dialog"],[aria-modal=true],.d-modal,.d-dialog,.login-box,.login-container,.login-modal,.login-mask,.captcha,.captcha-container,.yidun_popup,input[type=password],iframe[src*="passport"],iframe[src*="captcha"]')) {
    if (visible(node)) return none;
  }
  // A page can retain a previous user's header under a login layer. A note
  // title about logging in is not such a layer.
  const statusLabels=[];
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  for (let n=walker.nextNode(); n; n=walker.nextNode()) {
    const text=n.nodeValue.trim();
    if (!/^(?:账号状态正常|切换中|正在切换账号|账号切换中|安全验证|请完成验证|登录|立即登录|去登录|重新登录|短信登录|扫码登录|验证码登录|请先登录|请完成安全验证|登录已失效|登录已过期)$/.test(text)) continue;
    const el=n.parentElement;
    if (!el || el.closest(excluded+',script,style,template') || !visible(el)) continue;
    if (text==='账号状态正常') {
      if (clean(el)==='账号状态正常') statusLabels.push(el);
    } else if (!/^(?:登录|立即登录|去登录|重新登录)$/.test(text) ||
               el.closest('button,[role=button],a,form,header,[role=banner],.login-btn')) return none;
  }
  const names=new Map();
  function take(el, parent) {
    if (!visible(el) || el.closest(excluded)) return;
    // A partial nickname can match a different account. Reject the whole
    // candidate if any non-empty part is concealed, even inside a visible span.
    const parts=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    for(let n=parts.nextNode();n;n=parts.nextNode()){
      if(!n.data.trim()) continue;
      const part=n.parentElement;
      if(!visible(part)||part.closest(excluded))return;
      const style=getComputedStyle(part);
      if([style.color,style.webkitTextFillColor].some(c=>/^rgba\([^)]*,\s*0\)$/.test(c)))return;
      const range=document.createRange();
      range.selectNodeContents(n);
      const box=range.getBoundingClientRect();
      if(!box.width||!box.height||box.bottom<=0||box.right<=0||box.top>=innerHeight||box.left>=innerWidth)return;
    }
    const value=clean(el);
    if (bad(value) || /[\r\n]|账号状态|小红书账号|获赞与收藏|关注数|粉丝数/.test(value)) return;
    names.set(value,parent);
  }
  const head='header,[role=banner],.header,.creator-header,.header-container,.header-right,.top-bar,.topbar,.user-menu';
  const card='.creator-info,.user-info,.account-info,.account-card,.creator-card,.profile-card';
  for (const el of document.querySelectorAll('.name-box,.account-name,.user-name,.nickname,.nick-name,.user-nickname,.name')) {
    const root=el.closest(head+','+card);
    if (root) {
      if (!el.matches('.name') || root.matches(card)) take(el,root);
    } else if (el.matches('.name-box') && !el.closest('main,[role=main]') &&
               el.getBoundingClientRect().top<=120 && el.parentElement?.querySelector('img,[class*="avatar" i]')) {
      take(el,el.parentElement);
    }
  }
  // Some builds use generated classes. Only the name immediately next to an
  // account status marker inside the same labelled personal card is eligible.
  if (/^\/(?:new|creator)\/home\/?$/.test(location.pathname)) {
    for (const status of statusLabels) {
      let line=status;
      for(let depth=0; depth<3 && !line.previousElementSibling && line.parentElement &&
          clean(line.parentElement)==='账号状态正常'; depth++) line=line.parentElement;
      const name=line.previousElementSibling;
      if (!name || name.childElementCount>2 || name.querySelector('button,input,article,[role="dialog"]')) continue;
      let root=line.parentElement;
      for(let i=0; i<5 && root && root!==document.body && !root.matches('main,[role=main]');i++,root=root.parentElement) {
        const text=clean(root);
        if(text.length>460 || root.querySelector('article,aside,.note-card,.comment-list')) break;
        if(/小红书账号\s*[:：]/.test(text) && text.includes('关注数') && text.includes('粉丝数')) {
          take(name,root);
          break;
        }
      }
    }
  }
  if (names.size!==1) return none;
  const [name,root]=names.entries().next().value;
  // The first image in the header may be a brand mark or a notification.
  // Preserve the saved avatar unless there is a single visible owner avatar.
  const avatars=[...root.querySelectorAll('img[class*="avatar" i],[class*="avatar" i] img')].filter(
    el=>!el.closest(excluded) && visible(el) && boxOk(el));
  return {name,avatar:avatars.length===1?picOf(avatars[0]):'',confident:true,visibleName:true};
}
const PROFILE_SCRIPT = `(() => {
  try {
    const menu = {'首页':1,'数据中心':1,'作品发布':1,'内容管理':1,'收入变现':1,'创作服务':1,'智能创作':1,'通知':1,'消息':1,'发布':1,'设置':1,'创作者中心':1,'抖音创作者中心':1,'作品管理':1,'评论管理':1,'私信':1,'粉丝':1,'关注':1,'获赞':1,'登录':1,'扫码':1,'扫码登录':1,'去登录':1,'已登录':1,'待登录':1,'创作灵感':1,'互动管理':1,'小红书':1,'抖音':1,'快手':1,'哔哩哔哩':1,'微博':1,'知乎':1,'充钻石':1,'钻石':1,'AI分身':1,'随变':1,'世界书':1,'造世界':1,'AI工坊':1,'切换':1,'退出账号':1,'百家号':1,'暂无昵称':1,'暂无昵称佩戴':1,'当前等级':1,'百家号设置':1};
    const bad = (raw) => {
      const s = String(raw || '').replace(/[\\u200b\\ufeff]/g, '').trim();
      if (!s || s.length < 2 || s.length > 24) return true;
      const flat = s.replace(/\\s+/g, '');
      if (menu[s] || menu[flat]) return true;
      const core = flat.replace(/[-—–－]/g, '');
      if (/^昨日/.test(core) || /^(粉丝数|总阅读|总阅读量|累计收益|开始创作|主页|创作)$/.test(core)) return true;
      if (flat.indexOf('充钻石') >= 0 || flat.indexOf('切换') >= 0 || flat.indexOf('退出账号') >= 0 || flat.indexOf('暂无昵称') >= 0) return true;
      if (/登录|扫码|验证码|首页|数据中心|作品发布|内容管理|创作服务|创作者中心|创作者的|我是创作者|我是MCN机构|MCN机构|^创作者$|一站式|创作与服务|服务平台|通知|消息|抖音号|粉丝|获赞|关注|智能创作|AI分身|随变|世界书|造世界|AI工坊|钻石|百家号|小红书|^抖音$|^发布$|^设置$/.test(s)) return true;
      if (/创作者/.test(s) && /平台|服务|一站/.test(s)) return true;
      if (/^(小红书|抖音|快手|微博|知乎|哔哩哔哩)\d+号?$/.test(s)) return true;
      if (/^[\\d\\s.+-]+$/.test(s)) return true;
      if (/1\\d{10}/.test(s)) return true;
      return false;
    };
    const abs = (raw) => {
      const s = String(raw || '').trim();
      if (!s || /^data:/i.test(s) || /^blob:/i.test(s)) return '';
      if (/logo|icon|sprite/i.test(s)) return '';
      try {
        const u = new URL(s, document.baseURI || location.href);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
        return u.href.slice(0, 2000);
      } catch (e) { return ''; }
    };
    const boxOk = (el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24 || r.width > 160 || r.height > 160) return false;
      const ratio = r.width / r.height;
      return ratio >= 0.72 && ratio <= 1.35;
    };
    const picOf = (el) => {
      if (!el) return '';
      const tag = String(el.tagName || '').toUpperCase();
      if (tag === 'IMG') return abs(el.currentSrc || el.src || el.getAttribute('src') || '');
      let bg = '';
      try { bg = getComputedStyle(el).backgroundImage || ''; } catch (e) { bg = ''; }
      const m = /url\\((['"]?)(https?:[^'")]+)\\1\\)/i.exec(bg);
      return m ? abs(m[2]) : '';
    };
    const nearestPic = (root) => {
      if (!root || !root.querySelectorAll) return '';
      const nodes = root.querySelectorAll('img, [class*="avatar"], [class*="Avatar"]');
      for (const node of nodes) {
        const img = String(node.tagName || '').toUpperCase() === 'IMG' ? node : (node.querySelector ? (node.querySelector('img') || node) : node);
        if (!boxOk(img) && !boxOk(node)) continue;
        const u = picOf(img) || picOf(node);
        if (u) return u;
      }
      return '';
    };
    let name = '';
    let avatar = '';
    let confident = false;
    let host = null;
    let hostText = '';
    const pageText = String((document.body && document.body.innerText) || '').slice(0, 6000);
    const onXhs = location.origin === 'https://creator.xiaohongshu.com';
    const onDouyin = String(location.hostname || '') === 'creator.douyin.com';
    const onBjh = String(location.hostname || '') === 'baijiahao.baidu.com';
    const onWeibo = /(^|\\.)weibo\\.com$/.test(String(location.hostname || '')) && String(location.hostname || '').indexOf('passport') < 0;
    const onZhihu = /(^|\\.)zhihu\\.com$/.test(String(location.hostname || '')) && String(location.pathname || '').indexOf('signin') < 0 && String(location.pathname || '').indexOf('signup') < 0;
    const onToutiao = String(location.hostname || '') === 'mp.toutiao.com' && String(location.pathname || '').indexOf('login') < 0;
    const onCard = !onToutiao && /mp\\.sohu\\.com|mp\\.weixin\\.qq\\.com|member\\.bilibili\\.com|channels\\.weixin\\.qq\\.com|work\\.weixin\\.qq\\.com|cp\\.kuaishou\\.com|om\\.qq\\.com|mp\\.yiche\\.com|mp\\.163\\.com|mp\\.dayu\\.com|yidianzixun\\.com|mp\\.xueqiu\\.com|jianshu\\.com|creator\\.xiaohongshu\\.com/.test(String(location.hostname || '')) && !/login|signin|sign_in|sign-in|passport/i.test(String(location.pathname || '') + String(location.hash || ''));
    const chooser = (pageText.indexOf('我是创作者') >= 0 && pageText.indexOf('我是MCN机构') >= 0) || pageText.indexOf('扫码登录') >= 0 || pageText.indexOf('验证码登录') >= 0;
    if (onXhs) return onCard ? (${readXhsOwner.toString()})(bad,picOf,boxOk) : {name:'',confident:false};
    if (onDouyin && chooser && pageText.indexOf('抖音号') < 0) return { name: '', avatar: '', confident: false };
    const clipNick = (raw) => {
      const s = String(raw || '').trim().split(/[|｜]/)[0].trim();
      if (!s || bad(s) || /作品|播放|点赞|评论|收藏|转发|标题/.test(s)) return '';
      return s;
    };
    const lineBeforeId = (text) => {
      const lines = String(text || '').split(/\\n/);
      for (let i = 0; i < lines.length; i++) {
        const at = lines[i].indexOf('抖音号');
        if (at <= 0) continue;
        const parts = lines[i].slice(0, at).split(/[|｜]/).map((x) => x.trim()).filter(Boolean);
        const got = clipNick(parts.length ? parts[parts.length - 1] : '');
        if (got) return got;
      }
      return '';
    };
    if (onDouyin) {
      const pool = [];
      const collect = (root) => {
        if (!root || !root.querySelectorAll) return;
        const list = root.querySelectorAll('*');
        for (const node of list) {
          pool.push(node);
          if (node.shadowRoot) collect(node.shadowRoot);
        }
      };
      collect(document);
      const frames = document.querySelectorAll('iframe');
      for (const frame of frames) {
        try { if (frame.contentDocument) collect(frame.contentDocument); } catch (e) {}
      }
      const avatars = [];
      const idNodes = [];
      for (const el of pool) {
        if (!el || !el.getBoundingClientRect) continue;
        const r = el.getBoundingClientRect();
        const u = picOf(el);
        if (u && boxOk(el) && r.top >= 0 && r.top <= 720) avatars.push({ u: u, r: r });
        const t = String(el.innerText || '').trim();
        if (!t || t.indexOf('抖音号') < 0 || t.length > 500) continue;
        if (r.width < 16 || r.height < 8 || r.height > 160 || r.top < 0 || r.top > 720) continue;
        idNodes.push({ el: el, t: t, r: r });
      }
      let bestScore = 1e9;
      for (const item of idNodes) {
        const idRect = item.r;
        let pic = '';
        let avRect = null;
        let avScore = 1e9;
        for (const av of avatars) {
          const vr = av.r;
          const bandTop = Math.min(vr.top, idRect.top);
          const bandBot = Math.max(vr.bottom, idRect.bottom);
          const bandH = bandBot - bandTop;
          if (bandH > 120) continue;
          if (vr.right > idRect.left + 12) continue;
          const dx = idRect.left - vr.right;
          if (dx < -8 || dx > 380) continue;
          const score = bandH + dx;
          if (score < avScore) { avScore = score; pic = av.u; avRect = vr; }
        }
        if (!pic || !avRect) continue;
        let nick = '';
        let node = item.el;
        for (let depth = 0; depth < 4 && node && !nick; depth++) {
          const pr = node.getBoundingClientRect();
          if (depth > 0 && pr.height > 96) break;
          nick = lineBeforeId(node.innerText);
          node = node.parentElement;
        }
        if (!nick) {
          const bandTop = Math.min(avRect.top, idRect.top) - 8;
          const bandBot = Math.max(avRect.bottom, idRect.bottom) + 8;
          let bestDx = 9999;
          for (const el of pool) {
            if (!el || el === item.el) continue;
            if (el.contains && el.contains(item.el)) continue;
            const tag = String(el.tagName || '').toUpperCase();
            if (tag === 'BUTTON') continue;
            const role = el.getAttribute ? String(el.getAttribute('role') || '') : '';
            if (role === 'button' || role === 'tab') continue;
            if (el.childElementCount > 4) continue;
            const raw = String(el.innerText || '').trim().split(/\\n/)[0].trim();
            if (!raw || raw.indexOf('抖音号') >= 0) continue;
            const cut = clipNick(raw);
            if (!cut) continue;
            const kr = el.getBoundingClientRect();
            if (kr.width < 8 || kr.height < 8) continue;
            const mid = (kr.top + kr.bottom) / 2;
            if (mid < bandTop || mid > bandBot) continue;
            if (kr.left < avRect.left - 8) continue;
            const dx = idRect.left - kr.right;
            if (dx < -8 || dx > 160) continue;
            if (kr.left >= idRect.right - 4) continue;
            if (dx < bestDx) { bestDx = dx; nick = cut; }
          }
        }
        if (!nick) continue;
        const score = idRect.top * 10 + idRect.height;
        if (score < bestScore) {
          bestScore = score;
          name = nick;
          avatar = pic;
          confident = true;
        }
      }
    }
    if (onBjh) return {name:'',avatar:'',confident:false};
    if (onWeibo && !name) {
      const homeNav = pageText.indexOf('首页') >= 0;
      const deny = (raw) => {
        const s = String(raw || '').trim();
        if (!s || bad(s)) return true;
        if (/全部关注|最新微博|特别关注|好友圈|自定义分组|名人明星|^同学$|^同事$|^展开$|写微博|发微博|^热门$|^推荐$|^视频$|^消息$|我的主页|账号设置|^退出$|退出登录|^微博$|^关注$|^粉丝$|^评论$|^转发$|^赞$|^搜索$|^设置$|^会员$|切换账号/.test(s)) return true;
        return false;
      };
      const labelOf = (el) => {
        if (!el) return '';
        const bits = [];
        if (el.getAttribute) bits.push(el.getAttribute('alt') || '', el.getAttribute('title') || '', el.getAttribute('aria-label') || '');
        bits.push(String(el.innerText || '').split(/\\n/)[0] || '');
        for (const bit of bits) {
          const cut = String(bit || '').trim();
          if (!deny(cut)) return cut;
        }
        return '';
      };
      const pool = [];
      const collect = (root) => {
        if (!root || !root.querySelectorAll) return;
        const list = root.querySelectorAll('*');
        for (const node of list) {
          pool.push(node);
          if (node.shadowRoot) collect(node.shadowRoot);
        }
      };
      collect(document);
      const frames = document.querySelectorAll('iframe');
      for (const frame of frames) {
        try { if (frame.contentDocument) collect(frame.contentDocument); } catch (e) {}
      }
      const vw = window.innerWidth || 1000;
      let face = null;
      let faceLeft = -1;
      for (const el of pool) {
        if (!el || !el.getBoundingClientRect) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 22 || r.height < 22 || r.width > 72 || r.height > 72) continue;
        if (r.top < 0 || r.top > 120) continue;
        const ratio = r.width / Math.max(1, r.height);
        if (ratio < 0.7 || ratio > 1.45) continue;
        if (r.left < vw * 0.45) continue;
        if (r.left < faceLeft) continue;
        faceLeft = r.left;
        face = el;
      }
      if (homeNav && face) {
        let nick = '';
        let node = face;
        for (let depth = 0; depth < 4 && node && !nick; depth++) {
          const pr = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
          if (depth > 0 && pr && (pr.top > 140 || pr.height > 96)) break;
          nick = labelOf(node);
          node = node.parentElement;
        }
        if (!nick) {
          let menuEl = null;
          let menuScore = 1e9;
          for (const el of pool) {
            const raw = String(el.textContent || '').trim();
            if (!raw || raw.length < 4 || raw.length > 360 || raw.indexOf('退出') < 0) continue;
            const r = el.getBoundingClientRect();
            if (!r || r.width < 40 || r.height < 30 || r.top > 240) continue;
            if (r.left < vw * 0.35 && r.right < vw * 0.62) continue;
            const score = r.top + raw.length;
            if (score < menuScore) { menuScore = score; menuEl = el; }
          }
          if (menuEl && menuEl.querySelectorAll) {
            let bestTop = 1e9;
            const kids = menuEl.querySelectorAll('*');
            for (const el of kids) {
              if (!el || el.childElementCount > 2) continue;
              const line = String(el.innerText || '').trim().split(/\\n/)[0].trim();
              if (deny(line)) continue;
              const r = el.getBoundingClientRect();
              if (!r || r.width < 8 || r.height < 8) continue;
              if (r.top < bestTop) { bestTop = r.top; nick = line; }
            }
          }
        }
        if (!nick) {
          try {
            const cfg = window.$CONFIG || {};
            const user = cfg.user || {};
            nick = labelOf({ innerText: '', getAttribute: () => '', text: cfg.nick || cfg.screen_name || user.screen_name || user.nick || '' });
            const direct = String(cfg.nick || cfg.screen_name || user.screen_name || user.nick || '').trim();
            if (!deny(direct)) nick = direct;
          } catch (e) {}
        }
        if (nick && !deny(nick)) {
          name = nick;
          confident = true;
          avatar = picOf(face) || '';
        }
      }
    }
    if (onZhihu && !name) {
      const homeNav = pageText.indexOf('关注') >= 0 && pageText.indexOf('推荐') >= 0;
      const deny = (raw) => {
        const s = String(raw || '').trim();
        if (!s || bad(s)) return true;
        if (s.length > 20) return true;
        if (/[?？]/.test(s)) return true;
        if (/^(关注|推荐|热榜|知乎|知乎用户|登录|回答|提问|分享|评论|收藏|喜欢|搜索|首页|写回答|我的主页|退出|退出登录|设置|创作中心|赞同|阅读全文|热门)$/.test(s)) return true;
        return false;
      };
      const unwrap = (raw) => {
        const s = String(raw || '').trim();
        const m = /^点击打开\\s*(.+?)\\s*的主页$/.exec(s);
        if (!m) return s;
        const inner = String(m[1] || '').trim();
        if (!inner || inner === 'undefined' || inner === 'null') return '';
        return inner;
      };
      const labelOf = (el) => {
        if (!el) return '';
        const bits = [];
        if (el.getAttribute) bits.push(el.getAttribute('alt') || '', el.getAttribute('title') || '', el.getAttribute('aria-label') || '');
        String(el.innerText || '').split(/\\n/).forEach((line) => bits.push(line));
        for (const bit of bits) {
          const cut = unwrap(bit);
          if (!cut || cut.length > 20 || cut.indexOf('undefined') >= 0 || cut.indexOf('点击打开') >= 0) continue;
          if (!deny(cut)) return cut;
        }
        return '';
      };
      const pool = [];
      const collect = (root) => {
        if (!root || !root.querySelectorAll) return;
        const list = root.querySelectorAll('*');
        for (const node of list) {
          pool.push(node);
          if (node.shadowRoot) collect(node.shadowRoot);
        }
      };
      collect(document);
      const frames = document.querySelectorAll('iframe');
      for (const frame of frames) {
        try { if (frame.contentDocument) collect(frame.contentDocument); } catch (e) {}
      };
      const inQuestion = (el) => {
        let node = el;
        for (let i = 0; i < 5 && node && node !== document.body && node !== document.documentElement; i++) {
          const t = String(node.innerText || '');
          if (t.length > 80 && t.length < 900 && (t.indexOf('？') >= 0 || t.indexOf('?') >= 0)) return true;
          node = node.parentElement;
        }
        return false;
      };
      const peopleOf = (el) => {
        let node = el;
        for (let i = 0; i < 6 && node; i++) {
          const href = node.getAttribute ? String(node.getAttribute('href') || '') : '';
          if (href.indexOf('/people/') >= 0) return node;
          node = node.parentElement;
        }
        return null;
      };
      const vw = window.innerWidth || 1000;
      let face = null;
      let faceLeft = -1;
      const headerLinks = [];
      for (const el of pool) {
        if (!el || !el.getBoundingClientRect || inQuestion(el)) continue;
        const r = el.getBoundingClientRect();
        const link = peopleOf(el);
        if (link && headerLinks.indexOf(link) < 0 && r.top >= 0 && r.top <= 120 && r.height >= 8 && r.height <= 80 && r.width >= 8) headerLinks.push(link);
        const cls = String((el.className && el.className.baseVal) || el.className || '');
        const marked = cls.indexOf('profileAvatar') >= 0 || cls.indexOf('AppHeader-profile') >= 0;
        if (r.width < 24 || r.height < 24 || r.width > 64 || r.height > 64) continue;
        if (r.top < 0 || r.top > 110) continue;
        const ratio = r.width / Math.max(1, r.height);
        if (ratio < 0.7 || ratio > 1.45) continue;
        if (!marked && r.left < vw * 0.45) continue;
        if (r.left < faceLeft) continue;
        faceLeft = r.left;
        face = el;
      }
      if (homeNav && (face || headerLinks.length)) {
        let nick = '';
        const roots = [];
        if (face) roots.push(face);
        headerLinks.forEach((n) => { if (roots.indexOf(n) < 0) roots.push(n); });
        for (const root of roots) {
          if (nick) break;
          let node = root;
          for (let depth = 0; depth < 4 && node && !nick; depth++) {
            const pr = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
            if (depth > 0 && pr && (pr.top > 160 || pr.height > 88)) break;
            nick = labelOf(node);
            node = node.parentElement;
          }
        }
        if (!nick) {
          let menuEl = null;
          let menuScore = 1e9;
          for (const el of pool) {
            const raw = String(el.textContent || '').trim();
            if (!raw || raw.length < 4 || raw.length > 420 || raw.indexOf('退出') < 0) continue;
            if (inQuestion(el)) continue;
            const r = el.getBoundingClientRect();
            if (!r || r.width < 40 || r.height < 24 || r.top > 320) continue;
            const score = r.top + raw.length;
            if (score < menuScore) { menuScore = score; menuEl = el; }
          }
          if (menuEl && menuEl.querySelectorAll) {
            const kids = menuEl.querySelectorAll('*');
            let bestTop = 1e9;
            for (const el of kids) {
              if (!el) continue;
              const href = el.getAttribute ? String(el.getAttribute('href') || '') : '';
              const line = String(el.innerText || '').trim().split(/\\n/)[0].trim();
              const fromPeople = href.indexOf('/people/') >= 0 && !deny(line) ? line : '';
              if (fromPeople) { nick = fromPeople; break; }
              if (el.childElementCount > 2 || deny(line)) continue;
              const r = el.getBoundingClientRect();
              if (!r || r.width < 8 || r.height < 8) continue;
              if (r.top < bestTop) { bestTop = r.top; nick = line; }
            }
          }
        }
        if (!nick) {
          try {
            const node = document.getElementById('js-initialData');
            const j = node ? JSON.parse(String(node.textContent || '')) : null;
            const user = j && j.initialState && j.initialState.common && j.initialState.common.currentUser;
            const got = unwrap(user && user.name);
            if (got && !deny(got)) nick = got;
          } catch (e) {}
        }
        if (nick && !deny(nick)) {
          name = nick;
          confident = true;
          avatar = face ? (picOf(face) || '') : '';
        }
      }
    }
    if (onToutiao && !name) {
      const nodes = document.querySelectorAll('body *');
      let dayEl = null;
      for (const el of nodes) {
        if (!el || el.childElementCount > 2) continue;
        const t = String(el.innerText || '').replace(/\\s+/g, '');
        if (/^在头条创作的第\\d+天$/.test(t)) { dayEl = el; break; }
      }
      if (dayEl) {
        let box = dayEl;
        for (let depth = 0; depth < 5 && box.parentElement; depth++) {
          const pr = box.parentElement.getBoundingClientRect();
          if (pr.height > 150 || pr.width > 560) break;
          box = box.parentElement;
        }
        const lines = String(box.innerText || '').split(/\\n/).map((x) => x.trim()).filter(Boolean);
        let nick = '';
        for (const line of lines) {
          if (/在头条创作的第/.test(line)) continue;
          if (bad(line)) continue;
          nick = line;
          break;
        }
        if (nick) { name = nick; confident = true; avatar = nearestPic(box); }
      }
    }
    // The generic counter heuristic strips trailing digits. Bilibili nicknames can end in digits.
    if (location.origin === 'https://member.bilibili.com') {
      if (!onCard || window !== window.top) return { name: '', confident: false };
      const cards = '.user-info,.user-card,.account-info,.account-card,.up-info,.up-card,.creator-info,.creator-card,.profile-card,.user-panel,.header-user,.header-avatar,.userInfo,.userCard,.home-user-info,.home-user,.userinfo,[aria-label="当前账号"],[aria-label="我的账号"]';
      const fields = '.user-name,.user_name,.username,.userName,.nick-name,.nickname,.nickName,.account-name,.up-name,.creator-name,.user-info-name,.user-info__name';
      // Same content boundaries as the serialized account reader in bili-profile.
      const content = '[data-owner="other"],nav,[role="navigation"],aside,[class*="activity" i],[class*="latest" i],[class*="recent" i],' +
        'article,.article-card,.video-card,.archive-card,.archive-item,.video-item,.article-item,' +
        '.article-list_wrap,.article-list,.archive-list,.video-list,.manuscript-list,.work-list,' +
        '[class*="article-card" i],[class*="video-card" i],[class*="archive-card" i],' +
        '[class*="article-item" i],[class*="video-item" i],[class*="archive-item" i],' +
        '.meta-title,.video-title,.article-title,.archive-title,.ad,.ads,.hot-list,.carousel,' +
        '[class*="work-item" i],[class*="manuscript-item" i],[class*="message" i],[class*="msg" i],' +
        '[class*="notice" i],[class*="inbox" i],[class*="comment" i],[class*="recommend" i],' +
        '[class*="suggest" i],[class*="rank" i],[class*="promo" i],[class*="advert" i],[class*="banner" i],' +
        '[class*="peer-" i],[class*="other-user" i],[class*="fans-list" i],[class*="follow-list" i],' +
        '[aria-label*="推荐"],[aria-label*="消息"],[aria-label*="私信"]';
      const excluded = content + ',[hidden],[aria-hidden="true"],[aria-busy="true"],[role="tooltip"],[role="listitem"],' +
        '[class*="tooltip"],[class*="skeleton"],[class*="loading"]';
      const foreign = new Set();
      const visible = el => {
        if (el.closest(excluded) || [...foreign].some(box=>box.contains(el)) ||
            ![...el.getClientRects()].some(r=>r.width>0 && r.height>0)) return false;
        for (let n=el; n; n=n.parentElement) {
          const css=getComputedStyle(n);
          if (css.visibility!=='visible' || Number(css.opacity)===0) return false;
        }
        return true;
      };
      for (const el of document.body.querySelectorAll('h1,h2,h3,h4,[role="heading"],.title,span,div')) {
        if (el.childElementCount || !/^(?:最新稿件|最新作品|近期稿件|热门活动|活动推荐|消息中心|推荐稿件)$/.test(el.textContent.trim()) || !visible(el)) continue;
        let box = el.parentElement;
        while (box && box!==document.body && box.innerText.trim()===el.textContent.trim()) box=box.parentElement;
        if (box && box!==document.body && !box.matches('main,header') &&
            !/创作经营概览|视频数据|专栏数据/.test(box.innerText)) foreign.add(box);
      }
      const ink = el => ![getComputedStyle(el).color,getComputedStyle(el).webkitTextFillColor].some(c=>c==='rgba(0, 0, 0, 0)'||c.startsWith('rgba(')&&c.endsWith(', 0)'));
      const whole = el => [el,...el.querySelectorAll('*')].every(part=>!part.textContent.trim()||visible(part)&&ink(part));
      const visibleText = (node, omit) => {
        const parts = [];
        for (const child of node.childNodes) {
          if (child.nodeType === 3) parts.push(child.nodeValue);
          else if (child.nodeType === 1 && !child.matches(omit) && visible(child))
            parts.push(visibleText(child, omit));
        }
        return parts.join(' ').trim();
      };
      const screen = visibleText(document.body, content).replace(/\\s+/g, '');
      if ((screen.includes('我是创作者') && screen.includes('我是MCN机构')) ||
          /扫码登录|验证码登录|请(?:先|重新)?登录|登录(?:已)?(?:失效|过期)|安全验证|人机验证|请完成校验|请完成验证|正在切换账号|切换中/.test(screen) ||
          [...document.querySelectorAll('dialog,[role="dialog"],[aria-modal="true"],.login-panel,.login-box')].some(el=>visible(el) && /登录|验证|校验/.test(el.innerText)))
        return { name:'', confident:false };
      const found = new Set(), named = new Set(), identified = new Set(), ids = new Set();
      for (const el of document.querySelectorAll(':is('+cards+') :is('+fields+',.name),header .user-name,header .account-name,.header .user-name,.header .account-name')) {
        if (!visible(el) || el.querySelector(cards+','+excluded)) continue;
        const root = el.closest(cards);
        if (el.matches('.name') && !el.matches(fields) && root &&
            [...root.querySelectorAll(fields)].some(e=>visible(e) && e.closest(cards)===root)) continue;
        if (!whole(el)) return {name:'',confident:false};
        const nick = el.innerText.trim();
        if (/^(?:主站|哔哩哔哩|登录|退出登录|消息(?:中心)?|通知|私信|动态|投稿|首页|最新稿件|创作经营概览|视频数据|专栏数据|成为UP主的第\\d+天)(?:[（(]?\\d+\\+?[）)]?)?$/i.test(nick.replace(/\\s/g,''))) continue;
        if (bad(nick) || /[\\r\\n]|(?:…|\\.{3})$|^(加载中|未知用户|昵称|用户名|账号|我的主页|个人空间|我的空间|创作中心|null|undefined|N\\/A)$/i.test(nick)) return { name:'', confident:false };
        found.add(nick);
        if (root) named.add(root);
      }
      if (found.size !== 1) return { name:'', confident:false };
      // A visible number can reject an ambiguous login but cannot supply a nickname.
      for (const root of document.querySelectorAll(cards)) {
        if (!visible(root)) continue;
        const remember = id => { ids.add(id); identified.add(root); };
        for (const a of root.querySelectorAll('a[href]')) {
          if (!visible(a) || a.closest(cards)!==root || a.querySelector(cards)) continue;
          const m=a.getAttribute('href').trim().match(/^(?:https:)?\\/\\/space\\.bilibili\\.com\\/([1-9]\\d*)\\/?(?:[?#].*)?$/i);
          if (m) remember(m[1]);
        }
        const text=visibleText(root, cards+','+fields+',.name');
        for (const m of text.matchAll(/(?:^|\\s)UID\\s*[:：]?\\s*([1-9]\\d*)(?=\\s|$)/gi)) remember(m[1]);
      }
      const owners = [...named].filter(root=>!ids.size || identified.has(root));
      if (ids.size>1 || (ids.size && !owners.length)) return { name:'', confident:false };
      for (const root of owners) {
        for (const pic of root.querySelectorAll('img,[class*="avatar" i]')) {
          if (visible(pic) && pic.closest(cards)===root && boxOk(pic)) avatar=picOf(pic);
          if (avatar) break;
        }
        if (avatar) break;
      }
      return { name:[...found][0], avatar, confident:true, visibleName:true };
    }
    if (onCard && !name && !onDouyin && !onBjh && !onWeibo && !onZhihu) {
      const chrome = (raw) => {
        const s = String(raw || '').trim();
        if (!s || bad(s) || s.length > 16) return true;
        if (/[?？。！…·]/.test(s)) return true;
        if (/公告|关于|处罚|开展|百科|沙龙|广场|发布内容|创作中心|互动管理|数据分析|平台公告|精选|我的订阅|搜狐号|搜狐网|微信公众号|哔哩哔哩|视频号|企微|企鹅号|头条号|简书|易车|网易号|大鱼号|一点号|雪球|名家沙龙|活动广场|文章|阅读|订阅|粉丝|获赞|系统|根据|违规|总内容量|内容量|阅读量|播放量|^全部$|^全部\\d+$|^推荐$|^热门$|^最新$/.test(s)) return true;
        return false;
      };
      const pool = [];
      const collect = (root) => {
        if (!root || !root.querySelectorAll) return;
        const list = root.querySelectorAll('*');
        for (const node of list) {
          pool.push(node);
          if (node.shadowRoot) collect(node.shadowRoot);
          if (String(node.tagName || '').toUpperCase() === 'IFRAME') {
            try { if (node.contentDocument) collect(node.contentDocument); } catch (e) {}
          }
        }
      };
      collect(document);
      const statCount = (raw) => ['文章', '阅读', '订阅', '粉丝', '获赞'].reduce((n, w) => n + (String(raw || '').indexOf(w) >= 0 ? 1 : 0), 0);
      const firstNick = (raw) => {
        let head = String(raw || '');
        const at = head.search(/文章|阅读|订阅|粉丝|获赞|发布内容|创作中心|互动管理|数据分析|平台公告/);
        if (at > 0) head = head.slice(0, at);
        head = head.replace(/[\\d\\s,，]+$/g, '').trim();
        const lines = head.split(/\\n/).map((x) => x.trim()).filter(Boolean);
        for (let i = lines.length - 1; i >= 0; i--) {
          const line = lines[i].replace(/[\\d\\s]+$/g, '').trim();
          if (!chrome(line)) return line;
        }
        return '';
      };
      let bestText = '';
      let bestLen = 1e9;
      let bestAv = '';
      const pageLines = String((document.body && document.body.innerText) || '').split(/\\n/).map((x) => x.trim()).filter(Boolean);
      const hubAt = pageLines.findIndex((l) => l === '我的内容' || l.indexOf('我的内容') === 0);
      if (hubAt > 0) {
        for (let i = hubAt - 1; i >= 0 && hubAt - i <= 4; i--) {
          const line = pageLines[i].replace(/[\\d\\s]+$/g, '').trim();
          if (!line || chrome(line)) continue;
          bestText = line;
          break;
        }
      }
      if (!bestText) for (const el of pool) {
        if (!el) continue;
        let raw = String(el.innerText || '');
        const cut = raw.indexOf('平台公告');
        if (cut >= 0) raw = raw.slice(0, cut);
        if (raw.indexOf('公告') >= 0 || /[?？]/.test(raw)) continue;
        if (statCount(raw) < 2) continue;
        if (raw.length < 8 || raw.length > 1200) continue;
        const nick = firstNick(raw);
        if (!nick) continue;
        if (raw.length < bestLen) { bestLen = raw.length; bestText = nick; bestAv = nearestPic(el); }
      }
      if (!bestText) {
        for (const el of pool) {
          if (!el || !el.getBoundingClientRect) continue;
          const ar = el.getBoundingClientRect();
          if (ar.width < 28 || ar.height < 28 || ar.width > 96 || ar.height > 96) continue;
          if (ar.top < 0 || ar.top > 720) continue;
          const ratio = ar.width / Math.max(1, ar.height);
          if (ratio < 0.72 || ratio > 1.4) continue;
          let nick = '';
          let nickDx = 1e9;
          for (const kid of pool) {
            if (!kid || kid.childElementCount > 2) continue;
            const line = String(kid.innerText || '').trim().split(/\\n/)[0].trim();
            if (chrome(line)) continue;
            const r = kid.getBoundingClientRect();
            if (!r || r.width < 8 || r.height < 8) continue;
            const sameRow = Math.abs(((r.top + r.bottom) / 2) - ((ar.top + ar.bottom) / 2)) <= 28 && r.left >= ar.left + 8;
            const under = r.top >= ar.bottom - 6 && r.top <= ar.bottom + 42 && Math.abs(r.left - ar.left) <= 36;
            if (!sameRow && !under) continue;
            const dx = sameRow ? Math.abs(r.left - ar.right) : (r.top - ar.bottom);
            if (dx > 240) continue;
            if (dx < nickDx) { nickDx = dx; nick = line; }
          }
          if (!nick) continue;
          let near = false;
          for (const kid of pool) {
            const t = String(kid.innerText || '');
            if (statCount(t) < 1 || t.length > 80) continue;
            const r = kid.getBoundingClientRect();
            if (Math.abs(r.left - ar.left) > 300) continue;
            if (r.top < ar.top - 10 || r.top > ar.bottom + 180) continue;
            near = true;
            break;
          }
          if (!near) continue;
          bestText = nick;
          bestAv = picOf(el) || '';
          break;
        }
      }
      if (!bestText) {
        const html = String((document.documentElement && document.documentElement.innerHTML) || '');
        const found = /"(?:nickName|nickname|userName|accountName|mediaName)"\\s*:\\s*"([^"\\\\]{2,16})"/.exec(html);
        if (found && !chrome(found[1])) bestText = found[1];
      }
      if (bestText) { name = bestText; confident = true; avatar = bestAv; }
    }
    if (!onDouyin && !onBjh && !onWeibo && !onZhihu && !onCard) {
    let idEl = null;
    const nodes = document.querySelectorAll('body *');
    for (const el of nodes) {
      if (!el || el.childElementCount > 6) continue;
      const t = String(el.innerText || '').trim();
      if (!t || t.length > 90 || t.indexOf('抖音号') < 0) continue;
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.top > 340 || r.height > 72 || r.height < 8 || r.width < 24) continue;
      if (!idEl || t.length < String(idEl.innerText || '').trim().length) idEl = el;
    }
    if (idEl) {
      let box = idEl;
      for (let depth = 0; depth < 4 && box.parentElement; depth++) {
        const pr = box.parentElement.getBoundingClientRect();
        if (pr.height > 160 || pr.top > 300) break;
        box = box.parentElement;
      }
      const idRect = idEl.getBoundingClientRect();
      const before = String(idEl.innerText || '').split('抖音号')[0];
      const lines = before.split(/\\n/).map((s) => s.trim()).filter(Boolean);
      const same = (lines.length ? lines[lines.length - 1] : '').split(/[|｜]/)[0].trim();
      const titleLike = /作品|播放|点赞|评论|收藏|转发|标题/.test(same);
      if (same && !bad(same) && !titleLike) {
        name = same;
        confident = true;
        avatar = nearestPic(box);
      }
      if (!name) {
        let best = '';
        let bestGap = 999;
        const kids = box.querySelectorAll('*');
        for (const el of kids) {
          if (!el || el === idEl || (el.contains && el.contains(idEl))) continue;
          if (el.childElementCount > 3) continue;
          const line = String(el.innerText || '').trim().split(/\\n/)[0].trim();
          if (!line || line.indexOf('抖音号') >= 0 || bad(line) || /作品|播放|点赞|评论|收藏|转发|标题/.test(line)) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 8 || r.height < 8 || r.top > idRect.top + 4) continue;
          const gap = idRect.top - r.bottom;
          if (gap > 40) continue;
          if (gap < bestGap) { bestGap = gap; best = line; }
        }
        if (best) {
          name = best;
          confident = true;
          avatar = nearestPic(box);
        }
      }
    }
    }
    if (!name && !onDouyin && !onBjh && !onWeibo && !onZhihu && !onCard) {
      const sels = ['.creator-info .name','.user-info .name','.personal .name','.user-name','.nickname','[class*="nickname"]','[class*="userName"]','[class*="user-name"]','[class*="account-name"]','[class*="authorName"]'];
      for (const s of sels) {
        const nodes = document.querySelectorAll(s);
        for (const el of nodes) {
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2 || r.top > 360) continue;
          const line = String(el.innerText || el.textContent || '').trim().split(/\\n/)[0].trim();
          if (bad(line)) continue;
          name = line;
          confident = true;
          let node = el;
          for (let depth = 0; depth < 5 && node && !avatar; depth++) {
            avatar = nearestPic(node);
            node = node.parentElement;
          }
          break;
        }
        if (name) break;
      }
    }
    if (!name && !onDouyin && !onBjh && !onWeibo && !onZhihu && !onCard) {
      const pics = document.querySelectorAll('img, [class*="avatar"], [class*="Avatar"]');
      for (const el of pics) {
        const r = el.getBoundingClientRect();
        if (r.top > 320 || r.width < 8) continue;
        const u = picOf(el) || (el.querySelector ? picOf(el.querySelector('img')) : '');
        if (!u) continue;
        let node = el.parentElement;
        for (let depth = 0; depth < 4 && node && !name; depth++) {
          const lines = String(node.innerText || '').split(/\\n/).map((s) => s.trim()).filter(Boolean).slice(0, 6);
          for (const line of lines) {
            const cut = line.split(/[|｜]/)[0].trim();
            if (!bad(cut)) { name = cut; avatar = u; confident = true; break; }
          }
          node = node.parentElement;
        }
        if (name) break;
      }
    }
    const platformUid=confident ? (${readWeiboUid.toString()})(name) : '';
    return { name: name || '', avatar: avatar || '', confident: !!confident, platformUid };
  } catch (e) { return { name: '', avatar: '', confident: false }; }
})()`;
function personalName(raw) {
  let s = String(raw || '').replace(/[\u200b\ufeff]/g, '').trim();
  const m = /(?:早上好|上午好|中午好|下午好|晚上好|你好)\s*[,，]\s*([^\s,，]{1,24})/.exec(s);
  if (m) s = m[1].trim();
  return s.slice(0, 24);
}
function normalizeProfile(info,topUrl) {
  const name = personalName(info && info.name);
  let avatar = info && typeof info.avatar === 'string' ? info.avatar.trim() : '';
  if (!/^https?:\/\//i.test(avatar) || avatar.length > 2000) avatar = '';
  const platformUid=/^https:\/\/(?:(?:www|me)\.)?weibo\.com\//.test(topUrl||'') &&
    typeof info?.platformUid==='string' && /^[1-9]\d{0,23}$/.test(info.platformUid) ? info.platformUid : '';
  return {name,avatar,confident:!!(info&&info.confident&&name),
    fromMainFrame: !!topUrl && info?.visibleName === true,
    ...(platformUid?{platformUid,uidPlatform:'weibo'}:{})};
}
function frameWalk(frame, out) {
  if (!frame || out.indexOf(frame) >= 0) return;
  out.push(frame);
  const kids = frame.frames || [];
  for (let i = 0; i < kids.length; i++) frameWalk(kids[i], out);
}
async function readBjhLoginProfile(wc){
  const {menu,isMetric}=require('./bjh-identity');
  const none={name:'',avatar:'',confident:false};
  try {
    const url=wc.getURL();
    if(isAuthUrl(url))return none;
    const read=hover=>wc.mainFrame.executeJavaScript('('+menu.toString()+')('+JSON.stringify(hover)+')');
    let info=await read(false);
    if(!info.confident&&wc.__fmLoginActive&&Date.now()-(wc.__fmHoverAt||0)>6000){
      wc.__fmHoverAt=Date.now();
      await read(true);await new Promise(resolve=>setTimeout(resolve,700));
      if(wc.isDestroyed()||wc.getURL()!==url)return none;
      info=await read(false);
    }
    return info.confident&&!isMetric(info.name)&&acceptableNick(info.name)?info:none;
  }catch{return none}
}
function readVisibleProfile(wc) {
  if(wc&&!wc.isDestroyed()&&(wc.__fmNetease||hostOf(wc.getURL())==='mp.163.com'))return require('./netease-identity').identity(wc);
  if(wc&&!wc.isDestroyed()&&hostOf(wc.getURL())==='baijiahao.baidu.com')return readBjhLoginProfile(wc);
  if (!wc || wc.isDestroyed()) return Promise.resolve({ name: '', avatar: '', confident: false });
  const script = PROFILE_SCRIPT;
  const empty = { name: '', avatar: '', confident: false };
  const frames = [];
  try {
    // Embedded third-party documents cannot authenticate a creator account.
    if(hostOf(wc.getURL())==='creator.xiaohongshu.com') {
      if(!wc.mainFrame) return Promise.resolve(empty);
      frames.push(wc.mainFrame);
    } else frameWalk(wc.mainFrame, frames);
  } catch (e) { return Promise.resolve(empty); }
  const runners = (frames.length ? frames : [null]).map((frame) => {
    const run = frame && frame.executeJavaScript ? frame.executeJavaScript(script) : wc.executeJavaScript(script, true);
    return Promise.resolve(run).then((info) => normalizeProfile(info,frame&&frame===wc.mainFrame?wc.getURL():'')).catch(() => empty);
  });
  const job = Promise.all(runners).then((list) => {
    for (const info of list) {
      if (info && info.confident && acceptableNick(info.name)) return info;
    }
    return list[0] || empty;
  });
  const timeout = new Promise((resolve) => setTimeout(() => resolve(empty), 8000));
  return Promise.race([job, timeout]);
}
function readVisibleName(wc) {
  return readVisibleProfile(wc).then((p) => (p && p.name) || '').catch(() => '');
}
const OPEN_BJH_MENU = `(() => {
  try {
    if (String(location.hostname || '') !== 'baijiahao.baidu.com') return false;
    const blob = String((document.documentElement && document.documentElement.textContent) || '');
    if (/(?:早上好|上午好|中午好|下午好|晚上好|你好)\\s*[,，]/.test(blob) && blob.indexOf('退出账号') >= 0) return false;
    const nodes = document.querySelectorAll('img, [class*="avatar"], [class*="Avatar"]');
    let best = null;
    let bestLeft = -1;
    for (const el of nodes) {
      if (!el || !el.getBoundingClientRect) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 18 || r.height < 18 || r.width > 72 || r.height > 72) continue;
      if (r.top < 0 || r.top > 160) continue;
      const ratio = r.width / r.height;
      if (ratio < 0.72 || ratio > 1.4) continue;
      if (r.left < bestLeft) continue;
      bestLeft = r.left;
      best = el;
    }
    if (!best) return false;
    let target = (best.closest && best.closest('button, a, [role="button"], [class*="user"], [class*="User"]')) || best;
    const label = String(target.innerText || '').replace(/\\s+/g, '');
    if (label === '切换' || label.indexOf('切换') >= 0) target = best;
    try {
      target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: window }));
      target.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, cancelable: true, view: window }));
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    } catch (e) {}
    if (target.click) target.click();
    return true;
  } catch (e) { return false; }
})()`;
const OPEN_WEIBO_MENU = `(() => {
  try {
    const host = String(location.hostname || '');
    if (!/(^|\\.)weibo\\.com$/.test(host) || host.indexOf('passport') >= 0) return false;
    const blob = String((document.body && document.body.innerText) || '');
    if (blob.indexOf('首页') < 0) return false;
    if (blob.indexOf('退出') >= 0) return false;
    const nodes = document.querySelectorAll('img, [class*="avatar"], [class*="Avatar"]');
    let best = null;
    let bestLeft = -1;
    const vw = window.innerWidth || 1000;
    for (const el of nodes) {
      if (!el || !el.getBoundingClientRect) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 22 || r.height < 22 || r.width > 72 || r.height > 72) continue;
      if (r.top < 0 || r.top > 120) continue;
      const ratio = r.width / Math.max(1, r.height);
      if (ratio < 0.7 || ratio > 1.45) continue;
      if (r.left < vw * 0.45) continue;
      if (r.left < bestLeft) continue;
      bestLeft = r.left;
      best = el;
    }
    if (!best) return false;
    const target = (best.closest && best.closest('a, button, [role="button"]')) || best;
    try {
      target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: window }));
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    } catch (e) {}
    if (target.click) target.click();
    return true;
  } catch (e) { return false; }
})()`;
function openWeiboAccountMenu(wc) {
  if (!wc || wc.isDestroyed()) return Promise.resolve(false);
  const frames = [];
  try { frameWalk(wc.mainFrame, frames); } catch (e) {}
  return Promise.all((frames.length ? frames : []).map((frame) => {
    if (!frame || !frame.executeJavaScript) return Promise.resolve(false);
    return Promise.resolve(frame.executeJavaScript(OPEN_WEIBO_MENU)).catch(() => false);
  })).then((flags) => flags.some(Boolean));
}
const OPEN_ZHIHU_MENU = `(() => {
  try {
    const host = String(location.hostname || '');
    const path = String(location.pathname || '');
    if (!/(^|\\.)zhihu\\.com$/.test(host) || path.indexOf('signin') >= 0 || path.indexOf('signup') >= 0) return false;
    const blob = String((document.body && document.body.innerText) || '');
    if (blob.indexOf('关注') < 0 || blob.indexOf('推荐') < 0) return false;
    if (blob.indexOf('退出') >= 0) return false;
    const nodes = document.querySelectorAll('img, a[href*="/people/"], [class*="profileAvatar"], [class*="AppHeader-profile"], [class*="Avatar"]');
    let best = null;
    let bestLeft = -1;
    const vw = window.innerWidth || 1000;
    for (const el of nodes) {
      if (!el || !el.getBoundingClientRect) continue;
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.top > 120 || r.width < 16 || r.height < 16 || r.width > 80) continue;
      const cls = String((el.className && el.className.baseVal) || el.className || '');
      const marked = cls.indexOf('profileAvatar') >= 0 || cls.indexOf('AppHeader-profile') >= 0;
      if (!marked && r.left < vw * 0.45) continue;
      if (r.left < bestLeft) continue;
      bestLeft = r.left;
      best = el;
    }
    if (!best) return false;
    const target = (best.closest && best.closest('a, button, [role="button"]')) || best;
    try {
      target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: window }));
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    } catch (e) {}
    if (target.click) target.click();
    return true;
  } catch (e) { return false; }
})()`;
function openZhihuAccountMenu(wc) {
  if (!wc || wc.isDestroyed()) return Promise.resolve(false);
  const frames = [];
  try { frameWalk(wc.mainFrame, frames); } catch (e) {}
  return Promise.all((frames.length ? frames : []).map((frame) => {
    if (!frame || !frame.executeJavaScript) return Promise.resolve(false);
    return Promise.resolve(frame.executeJavaScript(OPEN_ZHIHU_MENU)).catch(() => false);
  })).then((flags) => flags.some(Boolean));
}
function openBjhAccountMenu(wc) {
  if (!wc || wc.isDestroyed()) return Promise.resolve(false);
  const frames = [];
  try { frameWalk(wc.mainFrame, frames); } catch (e) {}
  const list = frames.length ? frames : [];
  return Promise.all(list.map((frame) => {
    if (!frame || !frame.executeJavaScript) return Promise.resolve(false);
    return Promise.resolve(frame.executeJavaScript(OPEN_BJH_MENU)).catch(() => false);
  })).then((flags) => flags.some(Boolean));
}
const RESOLVE_BJH_SCRIPT = `(async () => {
  try {
    const greetRe = /(?:早上好|上午好|中午好|下午好|晚上好|你好)\\s*[,，]\\s*([^\\s,，|｜]{1,24})/;
    const uiRe = /切换|充钻石|钻石|首页|发布|登录|扫码|退出|设置|数据中心|作品发布|内容管理|百家号|小红书|抖音/;
    const phoneRe = /1\\d{10}/;
    const clean = (raw) => String(raw || '').replace(/[\\u200b\\ufeff]/g, '').trim();
    const accept = (raw) => {
      const s = clean(raw);
      if (!s || s.length < 2 || s.length > 16) return '';
      if (uiRe.test(s) || phoneRe.test(s)) return '';
      if (!/^[\\u4e00-\\u9fa5A-Za-z0-9_]+$/.test(s)) return '';
      return s;
    };
    const fromText = (text) => {
      const src = String(text || '');
      const m = greetRe.exec(src);
      if (!m) return '';
      const at = m.index;
      const around = src.slice(Math.max(0, at - 800), at + 2000);
      if (around.indexOf('退出账号') < 0 && around.indexOf('当前等级') < 0 && around.indexOf('百家号设置') < 0) return '';
      return accept(m[1]);
    };
    const pool = [];
    const collect = (root) => {
      if (!root || !root.querySelectorAll) return;
      let list = [];
      try { list = root.querySelectorAll('*'); } catch (e) { list = []; }
      for (const node of list) {
        pool.push(node);
        if (node.shadowRoot) collect(node.shadowRoot);
      }
    };
    const scan = () => {
      pool.length = 0;
      collect(document);
      const frames = document.querySelectorAll('iframe');
      for (const frame of frames) {
        try { if (frame.contentDocument) collect(frame.contentDocument); } catch (e) {}
      }
      const blob = String((document.documentElement && document.documentElement.textContent) || '');
      const direct = fromText(blob);
      if (direct) return direct;
      for (const el of pool) {
        const raw = clean(el.textContent || '');
        if (!raw || raw.length > 500) continue;
        const nick = fromText(raw);
        if (nick) return nick;
      }
      return '';
    };
    let name = scan();
    let greet = name ? 1 : 0;
    const cands = [];
    if (!name) {
      for (const el of pool) {
        if (!el || !el.getBoundingClientRect) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < 20 || r.width > 72 || r.height > 72) continue;
        if (r.top < 0 || r.top > 120) continue;
        const ratio = r.width / Math.max(1, r.height);
        if (ratio < 0.7 || ratio > 1.45) continue;
        if (r.left < 480) continue;
        cands.push({ el: el, left: r.left });
      }
      cands.sort((a, b) => b.left - a.left);
      const seen = [];
      let clicks = 0;
      for (const item of cands) {
        if (clicks >= 3) break;
        const target = (item.el.closest && item.el.closest('button, a, [role="button"]')) || item.el;
        if (seen.indexOf(target) >= 0) continue;
        const label = clean(target.innerText || '').replace(/\\s+/g, '');
        if (label.indexOf('切换') >= 0) continue;
        seen.push(target);
        clicks++;
        try {
          target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: window }));
          target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
        } catch (e) {}
        if (target.click) target.click();
        await new Promise((r) => setTimeout(r, 700));
        name = scan();
        if (name) { greet = 1; break; }
      }
    }
    const keys = [];
    if (!name) {
      const urls = ['/builder/app/appinfo', '/builder/author/basicinfo/get', '/user-ui/cms/getBaseInfo'];
      for (const u of urls) {
        if (name) break;
        try {
          const res = await fetch(u, { credentials: 'include' });
          const j = await res.json();
          const bags = [j, j && j.data, j && j.data && j.data.user, j && j.data && j.data.app, j && j.result];
          for (const bag of bags) {
            if (!bag || typeof bag !== 'object') continue;
            const ks = Object.keys(bag);
            for (const k of ks) {
              if (keys.length < 24 && keys.indexOf(k) < 0 && !/token|cookie|pass|secret|phone|mobile|session/i.test(k)) keys.push(k);
              if (!/name|nick|uname/i.test(k) || /phone|mobile|token|cookie|pass/i.test(k)) continue;
              const got = accept(bag[k]);
              if (got) { name = got; break; }
            }
            if (name) break;
          }
        } catch (e) {}
      }
    }
    return { name: name || '', greet: greet, cands: cands.length, keys: keys.join(',') };
  } catch (e) {
    return { name: '', greet: 0, cands: 0, keys: '' };
  }
})()`;
function resolveBjhNick(wc) {
  if (!wc || wc.isDestroyed()) return Promise.resolve('');
  const frames = [];
  try { frameWalk(wc.mainFrame, frames); } catch (e) {}
  const list = frames.length ? frames : [];
  const runs = list.map((frame) => {
    if (!frame || !frame.executeJavaScript) return Promise.resolve(null);
    return Promise.race([
      Promise.resolve(frame.executeJavaScript(RESOLVE_BJH_SCRIPT)).catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), 12000)),
    ]);
  });
  return Promise.all(runs).then((rows) => {
    const hit = rows.find((row) => row && acceptBjhPersonal(row.name));
    return hit ? acceptBjhPersonal(hit.name) : '';
  });
}
function readBjhNameFromSession(accountId) {
  return new Promise((resolve) => {
    let ses;
    try { ses = session.fromPartition(partitionFor(accountId)); } catch (e) { return resolve(''); }
    const req = net.request({
      url: 'https://baijiahao.baidu.com/builder/app/appinfo',
      session: ses,
      method: 'GET',
    });
    const chunks = [];
    let size = 0;
    const finish = (name) => resolve(acceptBjhPersonal(name));
    const timer = setTimeout(() => { try { req.abort(); } catch (e) {} finish(''); }, 8000);
    req.on('response', (res) => {
      res.on('data', (c) => {
        size += c.length;
        if (size < 400000) chunks.push(c);
      });
      res.on('end', () => {
        clearTimeout(timer);
        try {
          const j = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const data = (j && j.data) || {};
          finish(data.name || data.app_name || data.uname || '');
        } catch (e) { finish(''); }
      });
    });
    req.on('error', () => { clearTimeout(timer); finish(''); });
    try { req.end(); } catch (e) { clearTimeout(timer); finish(''); }
  });
}
function acceptBjhPersonal(raw) {
  const s = personalName(raw);
  if (!s || !acceptableNick(s)) return '';
  if (/切换|充钻石|退出账号|百家号|小红书|抖音/.test(s)) return '';
  if (/1\d{10}/.test(s)) return '';
  return s;
}
function persistEmbedProfile(id, profile, allowRecovery=false) {
  const srv = srvEarly;
  if (!srv || typeof srv.embedLoginResult !== 'function') return {ok:false};
  try { return srv.embedLoginResult(id,profile || {},allowRecovery); } catch (e) { return {ok:false}; }
}
function acceptableNick(name) {
  const s = String(name || '').replace(/[\u200b\ufeff]/g, '').trim();
  if (!s || s.length > 24) return false;
  const flat = s.replace(/\s+/g, '');
  if (flat.indexOf('充钻石') >= 0 || flat.indexOf('切换') >= 0 || flat.indexOf('退出账号') >= 0) return false;
  if (/^(切换|充钻石|钻石|首页|发布|登录|扫码|退出账号|设置|数据中心|作品发布|内容管理|百家号|小红书|抖音)$/.test(flat)) return false;
  if (/^(发布|钻石|首页|登录|扫码|智能创作|AI分身|随变|世界书|造世界|AI工坊|数据中心|作品发布|内容管理)$/.test(flat)) return false;
  if (/待登录|未命名|登录|扫码|验证码|首页|数据中心|作品发布|内容管理|创作服务|创作者中心|创作者的|我是创作者|我是MCN机构|MCN机构|^创作者$|一站式|创作与服务|服务平台|智能创作|AI分身|随变|世界书|造世界|AI工坊|钻石/.test(s)) return false;
  if (/创作者/.test(s) && /平台|服务|一站/.test(s)) return false;
  if (/^(小红书|抖音|快手|微博|知乎|哔哩哔哩|微信公众号|微信视频号|企微|百家号|企鹅号|头条号|搜狐号|简书号|易车号|网易号|大鱼号|一点号|雪球号)(\d+号?|号)$/.test(s)) return false;
  if (/系统将|根据|公告|违规|开展|搜狐网|总内容量|内容量/.test(flat)) return false;
  const core = flat.replace(/[-—–－]/g, '');
  if (/^昨日/.test(core) || /^(粉丝数|总阅读|总阅读量|累计收益|开始创作|主页|创作)$/.test(core)) return false;
  if (/^(首页|全部关注|最新微博|特别关注|好友圈|自定义分组|名人明星|同学|同事|展开|微博|热门|推荐|视频|消息|写微博|发微博|我的主页|账号设置|退出|退出登录|切换账号|关注|热榜|知乎|写回答|发布内容|创作中心|互动管理|数据分析|平台公告|精选|我的订阅|搜狐号|微信公众号|哔哩哔哩|视频号|企微|快手|企鹅号|头条号|简书号|易车号|网易号|大鱼号|一点号|雪球号|搜狐|名家沙龙|活动广场|搜狐号百科|全部|全部0|最新)$/.test(flat)) return false;
  if (/[?？]/.test(s)) return false;
  return true;
}
function sessionLoggedIn(url, profile) {
  if (!url || url === 'about:blank' || isAuthUrl(url) || !loggedInUrl(url)) return false;
  if (!profile || !profile.confident || !profile.name) return false;
  return acceptableNick(profile.name);
}
// Only outstanding reads are held. An account can have a tab and a login
// window at once; a newer redirect invalidates older reads in both.
const readingProfile = new Map();
function emitEmbedUrl(id, wc) {
  if (!wc || wc.isDestroyed() || !embedWin || embedWin.isDestroyed()) return;
  let url = '';
  try { url = wc.getURL() || ''; } catch (e) { return; }
  // Only a saved account's own top-level tab can establish session loss.
  // A generic loggedIn:false is also sent while a healthy page is loading.
  const loginLayer=!!(wc.__fmLoginActive || wc.__fmLoginSource);
  const location=pageUrl(url);
  const loginPage=wc.__fmAccountTab && !loginLayer && !location?.username && !location?.password && (
    (location?.origin==='https://mp.163.com' && location.pathname==='/login.html') ||
    (location?.origin==='https://creator.xiaohongshu.com' && /^\/login\/?$/.test(location.pathname)));
  // Scheduled profile reads can outlive a successful sign-in in a separate popup.
  // Consume the redirect once per document, not once per poll.
  if (!loginPage) wc.__fmReportedLogin=false;
  let loginRequired=false;
  if (loginPage && !wc.__fmReportedLogin) {
    for (const [target,job] of readingProfile) if (job.id===id) readingProfile.delete(target);
    try { loginRequired=!!srvEarly?.noteLoginPage?.(id,url); }
    catch { loginRequired=true; }
    wc.__fmReportedLogin=loginRequired;
  }
  const send = (profile) => {
    if(wc.__fmLoginFailed)return;
    if(wc.isDestroyed()||wc.getURL()!==url)return;
    const nickname = (profile && profile.name) || '';
    const avatar = (profile && profile.avatar) || '';
    const result=sessionLoggedIn(url,profile)
      ? persistEmbedProfile(id,{name:nickname,avatar,platformUid:profile.platformUid,uidPlatform:profile.uidPlatform,
          confident:profile.confident,creatorPage:profile.fromMainFrame && (wc.__fmAccountTab || wc.__fmLoginSource===id) ? url : ''
        },wc.__fmLoginSource===id)
      : {ok:false};
    const loggedIn=result.ok===true;
    try { embedWin.webContents.send('embed:url', {
      id,url,loggedIn,loginLayer,loginRequired,attemptId:wc.__fmAttemptId,identityMismatch:!!result.identityMismatch,
      identityUnverified:!!result.identityUnverified,identityVerified:result.identityVerified===true,
      loginNickname:loggedIn?result.loginNickname:'',nickname:loggedIn?nickname:'',avatar:loggedIn?avatar:''
    }); } catch (e) {}
  };
  // 地址打开创作者路径还不算登录。读到合格昵称才通知界面。
  send({ name: '', avatar: '', confident: false });
  if (loginPage || (isAuthUrl(url) && !loggedInUrl(url))) return;
  const prior = readingProfile.get(wc);
  const doc = wc.__fmDocument;
  if (prior?.url === url && prior.id === id && prior.doc === doc && Date.now() - prior.since < 1500) return prior.done;
  const attempt = { id, url, doc, since:Date.now() };
  readingProfile.set(wc,attempt);
  attempt.done=readVisibleProfile(wc).then(profile => {
    if (readingProfile.get(wc) === attempt && wc.__fmDocument === doc) send(profile || {});
  }).catch(() => {}).finally(() => {
    if (readingProfile.get(wc) === attempt) readingProfile.delete(wc);
  });
  return attempt.done;
}
const profilePokeAt = new Map();
function pokeOpenProfile(id, view) {
  const wc = view && view.webContents;
  if (!wc || wc.isDestroyed()) return;
  let url = '';
  try { url = wc.getURL() || ''; } catch (e) { return; }
  if (!loggedInUrl(url)) {
    const u = pageUrl(url);
    if (!u || u.hostname.toLowerCase() === 'creator.douyin.com' || isAuthUrl(url)) return;
  }
  const key = String(id) + '|' + url;
  const now = Date.now();
  if (profilePokeAt.size > 128) {
    for (const [k,t] of profilePokeAt) if(now-t>=8000)profilePokeAt.delete(k);
  }
  if (now - (profilePokeAt.get(key) || 0) < 8000) return;
  profilePokeAt.set(key, now);
  const visible = () => !wc.isDestroyed() && view.webContents === wc && embedWin && !embedWin.isDestroyed() &&
    attachedPages().includes(view) && wc.getURL()===url;
  const check = () => { if(visible()) emitEmbedUrl(id,wc); };
  check();
  setTimeout(() => check(), 1200);
  setTimeout(() => check(), 2800);
  const host = pageUrl(url);
  const hostName = host ? host.hostname.toLowerCase() : '';
  if (hostName === 'creator.douyin.com' || hostName === 'baijiahao.baidu.com' || hostName === 'weibo.com' || hostName === 'www.weibo.com' || hostName === 'me.weibo.com' || hostName === 'zhihu.com' || hostName === 'www.zhihu.com') {
    const late = (ms) => setTimeout(() => {
      if (!visible()) return;
      if (hostName === 'baijiahao.baidu.com') {
        openBjhAccountMenu(wc).then(() => setTimeout(() => check(), 700)).catch(() => check());
        return;
      }
      if (hostName === 'weibo.com' || hostName === 'www.weibo.com' || hostName === 'me.weibo.com') {
        openWeiboAccountMenu(wc).then(() => setTimeout(() => check(), 800)).catch(() => check());
        return;
      }
      if (hostName === 'zhihu.com' || hostName === 'www.zhihu.com') {
        openZhihuAccountMenu(wc).then(() => setTimeout(() => check(), 800)).catch(() => check());
        return;
      }
      check();
    }, ms);
    late(6000);
    late(11000);
  }
}
const LOGIN_SCROLL = `(() => {
  try {
    const vw = window.innerWidth || 800;
    const vh = window.innerHeight || 600;
    const mostlyIn = (el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 180 || r.height < 120) return false;
      const visW = Math.min(r.right, vw) - Math.max(r.left, 0);
      const visH = Math.min(r.bottom, vh) - Math.max(r.top, 0);
      return visW > r.width * 0.72 && visH > r.height * 0.72;
    };
    const pin = (el) => {
      el.style.position = 'fixed';
      el.style.left = '50%';
      el.style.top = '50%';
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      el.style.margin = '0';
      el.style.transform = 'translate(-50%, -50%)';
      el.style.zIndex = '100000';
    };
    const place = (el) => {
      if (!el || !el.getBoundingClientRect || mostlyIn(el)) return false;
      const before = el.getBoundingClientRect();
      if (before.width < 180 || before.height < 120 || before.width > 760 || before.height > 860) return false;
      try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (err) {}
      if (mostlyIn(el)) return true;
      const r = el.getBoundingClientRect();
      const dx = (r.left + r.width / 2) - (vw / 2);
      const dy = (r.top + r.height / 2) - (vh / 2);
      try { window.scrollBy(dx, dy); } catch (err) {}
      if (mostlyIn(el)) return true;
      pin(el);
      return true;
    };
    const named = document.getElementById('loginWrap') || document.querySelector('.login-box, #login-URS-iframe');
    if (named) {
      const box = (named.closest && named.closest('#loginWrap, .login-box')) || named;
      if (mostlyIn(box)) return false;
      if (place(box)) return true;
    }
    const hints = ['扫码登录', '账号登录', '手机号登录', '邮箱登录', '密码登录', '验证码登录'];
    const nodes = document.querySelectorAll('input, iframe, form, div, section');
    let best = null;
    let bestArea = 1e15;
    for (const el of nodes) {
      if (!el || !el.getBoundingClientRect) continue;
      const tag = String(el.tagName || '').toUpperCase();
      let hit = false;
      if (tag === 'INPUT') {
        const ty = String(el.getAttribute('type') || '').toLowerCase();
        const ph = String(el.getAttribute('placeholder') || '');
        if (ty === 'password' || ph.indexOf('手机') >= 0 || ph.indexOf('验证码') >= 0 || ph.indexOf('密码') >= 0) hit = true;
      } else if (tag === 'IFRAME') {
        const id = String(el.id || '') + ' ' + String(el.className || '');
        if (/login|urs/i.test(id)) hit = true;
      } else {
        if (el.childElementCount > 8) continue;
        const t = String(el.innerText || '').replace(/\\s+/g, '');
        if (!t || t.length > 24) continue;
        if (t.indexOf('查看更多') >= 0) continue;
        for (const h of hints) { if (t.indexOf(h) >= 0) { hit = true; break; } }
      }
      if (!hit) continue;
      let box = el;
      for (let d = 0; d < 6 && box.parentElement; d++) {
        const pr = box.parentElement.getBoundingClientRect();
        if (pr.width > 720 || pr.height > 820 || pr.width < 8) break;
        box = box.parentElement;
      }
      const br = box.getBoundingClientRect();
      if (br.width < 200 || br.height < 140 || br.width > 720 || br.height > 820) continue;
      const area = br.width * br.height;
      if (area < bestArea) { bestArea = area; best = box; }
    }
    if (!best || mostlyIn(best)) return false;
    return place(best);
  } catch (e) { return false; }
})()`;
// 引导页（头条那种笔记本图，或只有「登录」入口的空页）没有输入框时，跟着该页自己的登录入口走。
const LOGIN_STEP = `(() => {
  try {
    const visible = (el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) return false;
      const s = window.getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity || 1) !== 0;
    };
    const fields = document.querySelectorAll('input[type="password"], input[type="tel"], input[name="username"], input[placeholder*="手机"], input[placeholder*="验证码"], canvas');
    for (const el of fields) { if (visible(el)) return { kind: 'form' }; }
    const pics = document.querySelectorAll('img');
    for (const el of pics) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 90 || r.height < 90 || r.width > 360 || r.height > 360) continue;
      if (Math.abs(r.width - r.height) > 40) continue;
      const hint = (String(el.className || '') + ' ' + String(el.alt || '') + ' ' + String(el.id || '')).toLowerCase();
      if (hint.indexOf('qr') >= 0 || hint.indexOf('scan') >= 0 || hint.indexOf('code') >= 0 || hint.indexOf('二维码') >= 0) return { kind: 'form' };
    }
    const intro = !!(document.querySelector('#pagelet-intro') || (document.body && document.body.classList.contains('body_intro')));
    const nodes = Array.from(document.querySelectorAll('a, button')).filter(visible);
    const textOf = (el) => String(el.innerText || '').replace(/\\s+/g, '').trim();
    const login = nodes.find((el) => {
      const t = textOf(el);
      if (t !== '登录' && t !== '扫码登录') return false;
      if (String(el.tagName || '').toUpperCase() === 'BUTTON' && String(el.getAttribute('type') || '').toLowerCase() === 'submit') return false;
      return true;
    });
    let href = '';
    if (login && String(login.tagName || '').toUpperCase() === 'A' && login.href && /^https:\\/\\//i.test(String(login.href))) href = String(login.href);
    if (!href && intro) {
      const a = document.querySelector('a.intro-btn.login') || document.querySelector('a.intro-btn');
      if (a && a.href && /^https:\\/\\//i.test(String(a.href))) href = String(a.href);
    }
    if (href) return { kind: 'href', href: href, intro: intro };
    if (login) { login.click(); return { kind: 'clicked', intro: intro }; }
    return { kind: intro ? 'intro' : 'plain' };
  } catch (e) { return { kind: 'plain' }; }
})()`;
function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; }
}
function pathOf(url) {
  try { return new URL(url).pathname || ''; } catch (e) { return ''; }
}
function isToutiaoIntroUrl(url) {
  return /mp\.toutiao\.com$/i.test(hostOf(url)) && /\/login\/?$/i.test(pathOf(url));
}
function introHostOk(href) {
  const host = hostOf(href);
  return /(^|\.)toutiao\.com$/i.test(host) || /(^|\.)snssdk\.com$/i.test(host) || /(^|\.)toutiaoapi\.com$/i.test(host);
}
function loginHostOk(fromUrl, href) {
  const a = hostOf(fromUrl);
  const b = hostOf(href);
  if (!a || !b) return false;
  if (a === b) return true;
  const tail = (h) => h.split('.').slice(-2).join('.');
  if (tail(a) && tail(a) === tail(b)) return true;
  if (/toutiao\.com$/i.test(a) && introHostOk(href)) return true;
  return false;
}
function clipBounds(b) {
  const [ww, wh] = embedWin.getContentSize();
  const x = Math.max(0, Math.min(Math.max(0, ww - 1), Math.round(Number(b.x) || 0)));
  const y = Math.max(0, Math.min(Math.max(0, wh - 1), Math.round(Number(b.y) || 0)));
  const width = Math.max(1, Math.min(Math.max(1, ww - x), Math.round(Number(b.width) || 1)));
  const height = Math.max(1, Math.min(Math.max(1, wh - y), Math.round(Number(b.height) || 1)));
  return { x, y, width, height };
}
function parkLogin(view, b) {
  const width = Math.max(320, Math.round(Number(b && b.width) || 720));
  const height = Math.max(240, Math.round(Number(b && b.height) || 512));
  try { view.setBounds({ x: 0, y: -3200, width, height }); } catch (e) {}
}
function reflowLogin(view) {
  if (!view || view.__douyaHoldIntro) return;
  const apply = () => {
    if (!view || view.__douyaHoldIntro || !view.__douyaWantBounds) return;
    if (!embedWin || embedWin.isDestroyed() || !attachedPages().includes(view)) return;
    try { view.setBounds(view.__douyaWantBounds); } catch (e) {}
    try {
      if (embedWin && !embedWin.isDestroyed() && typeof embedWin.setTopBrowserView === 'function') embedWin.setTopBrowserView(view);
    } catch (e) {}
  };
  apply();
  setTimeout(apply, 60);
  setTimeout(apply, 280);
}
function isAbortedLoad(err) {
  const msg = String((err && err.message) || err || '');
  const code = Number(err && (err.errno != null ? err.errno : err.code));
  return code === -3 || /ERR_ABORTED|\(-3\)/.test(msg);
}
function notifyLoginFail(view, message) {
  if (!view || !view.__douyaLogin || view.webContents.__fmLoginFailed) return;
  view.webContents.__fmLoginFailed=true;
  view.__douyaWatch=null;
  view.__douyaHoldIntro = true;
  parkLogin(view, view.__douyaWantBounds);
  const text = String(message || '登录页没有打开').replace(/\s+/g, ' ').slice(0, 160);
  try {
    if (embedWin && !embedWin.isDestroyed()) embedWin.webContents.send('embed:fail', { id: view.__douyaAccountId || '', attemptId:view.webContents.__fmAttemptId, message: text });
  } catch (e) {}
}
function notifyLoginReady(view) {
  try {
    if (embedWin && !embedWin.isDestroyed()) embedWin.webContents.send('embed:ready', { id: view.__douyaAccountId || '', attemptId:view.webContents.__fmAttemptId });
  } catch (e) {}
}
function revealLogin(view) {
  if (!view || !view.__douyaLogin || view.webContents.__fmLoginFailed) return;
  if (view.__fmPenguin) {
    if (!view.__fmAwaitingDom || !/^https?:\/\//i.test(view.webContents.getURL())) return;
    view.__fmAwaitingDom=false;
    view.__douyaWatch=null;
  }
  view.__douyaHoldIntro = false;
  reflowLogin(view);
  notifyLoginReady(view);
}
function armLoginWatch(view) {
  if (!view) return;
  const token = Symbol();
  view.__douyaWatch = token;
  setTimeout(() => {
    if (!view.__douyaLogin || view.__douyaWatch !== token) return;
    let url = '';
    try { url = view.webContents && !view.webContents.isDestroyed() ? (view.webContents.getURL() || '') : ''; } catch (e) { url = ''; }
    if (view.__fmAwaitingDom || !url || url === 'about:blank' || view.__douyaHoldIntro || isToutiaoIntroUrl(url)) {
      if (view.__fmPenguin) {
        notifyLoginFail(view, '企鹅号页面加载超时，请检查网络后重新加载。');
        try { view.webContents.stop(); } catch {}
        return;
      }
      notifyLoginFail(view, '登录页没有打开：页面没有进入登录框');
    }
  }, 12000);
}
async function leaveIntroOrReveal(view) {
  if (!view || !view.__douyaLogin) return;
  const wc = view.webContents;
  if (!wc || wc.isDestroyed()) return;
  let step = null;
  try { step = await wc.executeJavaScript(LOGIN_STEP, true); } catch (e) { step = null; }
  if (!step || typeof step !== 'object') step = { kind: 'plain' };
  if (step.kind === 'form') { revealLogin(view); return; }
  const hops = view.__douyaIntroHop || 0;
  const href = String(step.href || '');
  let cur = '';
  try { cur = wc.getURL() || ''; } catch (e) { cur = ''; }
  if (step.kind === 'href' && /^https:\/\//i.test(href) && href !== cur && hops < 2 && loginHostOk(cur, href)) {
    view.__douyaIntroHop = hops + 1;
    view.__douyaHoldIntro = true;
    parkLogin(view, view.__douyaWantBounds);
    try { await wc.loadURL(href); } catch (e) {
      if (isAbortedLoad(e)) {
        setTimeout(() => leaveIntroOrReveal(view), 400);
        return;
      }
      notifyLoginFail(view, '登录页没有打开：' + String((e && e.message) || e).slice(0, 100));
    }
    return;
  }
  if (step.kind === 'clicked' && hops < 2) {
    view.__douyaIntroHop = hops + 1;
    view.__douyaHoldIntro = true;
    parkLogin(view, view.__douyaWantBounds);
    setTimeout(() => leaveIntroOrReveal(view), 800);
    return;
  }
  if (step.kind === 'intro' || step.intro || isToutiaoIntroUrl(cur)) {
    notifyLoginFail(view, '登录页没有打开：官方页停在引导图，没有进入登录框');
    return;
  }
  revealLogin(view);
}
const tabsLifetime = require('./tab-lifetime').createTabLifetime({
  views:embedViews,
  protectedView:(id,view)=>articleBusy || embedActive===id || !embedWin ||
    embedWin.isDestroyed() || attachedPages().includes(view)
});
function restorableHome(key, p) {
  if (p.force || p.loginLayer || key!==String(p.accountId||p.id) || key!==String(p.partitionId||p.id)) return '';
  try {
    const a=require('./store').db.accounts.find(x=>String(x.id)===key);
    if(!a || a.loginState!=='ok')return '';
    const home=require('./platforms').get(a.platform).homeUrl;
    return home && home===p.url && home.startsWith('https://') ? home : '';
  } catch {return ''}
}
// Re-adding a legacy BrowserView creates another owner-window close listener in Electron 31.
const mountedPages=new Map();
function attachedPages(){
  return [...embedWin.getBrowserViews(), ...Array.from(mountedPages.keys()).filter(v=>mountedPages.get(v))];
}
function mountPage(view) {
  if(!view.__fmNative)return embedWin.addBrowserView(view);
  if(mountedPages.has(view)){
    view.setVisible(true);
    mountedPages.delete(view);
  }else{
    view.setVisible(false);
    embedWin.contentView.addChildView(view);
    view.setVisible(true);
  }
  mountedPages.set(view,true);
  if(mountedPages.size>4){
    for(const [old,visible] of mountedPages){
      if(!visible)unmountPage(old);
      if(mountedPages.size<=4)break;
    }
  }
}
function unmountPage(view){
  if(!mountedPages.has(view))return;
  if(embedWin && !embedWin.isDestroyed())embedWin.contentView.removeChildView(view);
  mountedPages.delete(view);
}
function detachAccount(bv) {
  if(bv.__fmNative){
    bv.setVisible(false);
    if(mountedPages.has(bv))mountedPages.set(bv,false);
  }else embedWin.removeBrowserView(bv);
  tabsLifetime.hidden(bv.__fmTabKey,bv);
}
// Keep bitbrowser: probes in the account partition; never launch an OS handler.
// Do not change the direct-network filter or grant unrelated browser permissions.
const guardedEmbedSessions = new WeakSet();
function isBitBrowserUrl(value) {
  return typeof value === 'string' && pageUrl(value)?.protocol === 'bitbrowser:';
}
function guardEmbedProtocol(wc) {
  const ses = wc.session;
  if (!guardedEmbedSessions.has(ses)) {
    ses.protocol.handle('bitbrowser', () => new Response(null, {status:204}));
    guardedEmbedSessions.add(ses);
  }
  const preventProbe = (event, details) => {
    const url = typeof details === 'string' ? details : details?.url || event.url;
    if (isBitBrowserUrl(url)) event.preventDefault();
  };
  wc.on('will-frame-navigate', preventProbe);
  wc.on('will-navigate', preventProbe);
  wc.on('will-redirect', preventProbe);
}
function ensureEmbedView(id, partitionId, notifyId) {
  const key = String(id);
  const part = String(partitionId || id);
  const who = String(notifyId || id);
  tabsLifetime.cancel(key);
  const prev = embedViews.get(key);
  if (prev && prev.webContents && !prev.webContents.isDestroyed()) return prev;
  const native = key===part && !/^(pop-|artpub-|tab-)/.test(key) && typeof WebContentsView==='function' && !!embedWin?.contentView;
  const Page=native ? WebContentsView : BrowserView;
  const view = new Page({
    webPreferences: {
      partition: partitionFor(part),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  guardEmbedProtocol(view.webContents);
  try { view.webContents.setUserAgent(CHROME_UA); } catch (e) {}
  view.webContents.setWindowOpenHandler(({ url }) => {
    if (url && /^https?:/i.test(url)) view.webContents.loadURL(url).catch(() => {});
    return { action: 'deny' };
  });
  view.__fmNative=native;
  view.__fmTabKey=key;
  view.webContents.on('before-input-event',(_event,input)=>{
    if(input.type==='keyDown' && (input.key?.length===1 || input.isComposing || ['Backspace','Delete','Enter'].includes(input.key)))view.__fmInput=true;
  });
  const wc = view.webContents;
  const timers = new Set();
  let stopped = false;
  function live() {
    return !stopped && !!wc && !wc.isDestroyed() && view.webContents === wc;
  }
  function cancelChecks() {
    for (const handle of timers) clearTimeout(handle);
    timers.clear();
  }
  function later(ms, run) {
    const handle = setTimeout(() => {
      if (!timers.delete(handle)) return;
      if (live()) run();
    }, ms);
    timers.add(handle);
  }
  view.stopProfileChecks = () => {
    stopped = true;
    view.__douyaWatch = null;
    view.__douyaLogin = false;
    cancelChecks();
  };
  wc.once('destroyed', view.stopProfileChecks);
  const announce = () => {
    if (!live()) return;
    cancelChecks();
    emitEmbedUrl(who, wc);
    if (view.__douyaLogin && !wc.__fmNetease && !view.__fmPenguin) {
      [700, 1600, 3200, 5600].forEach(ms => later(ms, () => {
        if (view.__douyaLogin) wc.executeJavaScript(LOGIN_SCROLL, true).catch(() => {});
      }));
    }
    for(const ms of [1200,2800,6000,11000,20000]) later(ms, () => {
      if(view.__douyaLogin || embedActive===key) emitEmbedUrl(who,wc);
    });
    if(view.__douyaLogin && (wc.__fmNetease || hostOf(wc.getURL()) === 'baijiahao.baidu.com')){
      let attempts = 0;
      function poll() {
        if (!view.__douyaLogin || embedActive !== key || ++attempts > 40) return;
        emitEmbedUrl(who, wc);
        if (live()) later(3000, poll);
      }
      later(3000, poll);
    }
  };
  // Show the official page as soon as its DOM exists. Never choose a
  // sign-in method or accept terms on the user's behalf.
  wc.on('dom-ready', () => {
    if (live() && view.__fmPenguin) revealLogin(view);
  });
  view.webContents.on('did-navigate', () => {
    wc.__fmReportedLogin=false;
    wc.__fmDocument=(wc.__fmDocument||0)+1;
    announce();
  });
  view.webContents.on('did-navigate-in-page', announce);
  view.webContents.on('did-finish-load', () => {
    if (!live()) return;
    announce();
    if (view.__douyaLogin) {
      if(view.webContents.__fmNetease || view.__fmPenguin)revealLogin(view);
      else leaveIntroOrReveal(view);
    }
  });
  view.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    if (!isMainFrame || Number(code) === -3) return;
    if (!view.__douyaLogin) return;
    notifyLoginFail(view, '登录页没有打开：' + String(desc || ('错误 ' + code)).replace(/\s+/g, ' ').slice(0, 100));
  });
  wc.once('destroyed',()=>{
    try {unmountPage(view)} catch {mountedPages.delete(view)}
    tabsLifetime.closed(key,view);
  });
  embedViews.set(key, view);
  return view;
}
function hideEmbed() {
  if (!embedWin || embedWin.isDestroyed()) return;
  const list = typeof embedWin.getBrowserViews === 'function' ? attachedPages() : [];
  list.forEach((bv) => { try { detachAccount(bv); } catch (e) {} });
  embedActive = null;
}
function showArticleView(view) {
  if (!view || !embedWin || embedWin.isDestroyed()) return;
  if (!view.webContents || view.webContents.isDestroyed()) return;
  const b = view.__douyaWantBounds;
  if (!b) return;
  try {
    const list = typeof embedWin.getBrowserViews === 'function' ? attachedPages() : [];
    if (list.indexOf(view) < 0) mountPage(view);
  } catch (e) {}
  try { view.setBounds(b); } catch (e) {}
  try { if (typeof embedWin.setTopBrowserView === 'function') embedWin.setTopBrowserView(view); } catch (e) {}
}
function hideEmbedUnlessArticle(force) {
  if (force || !embedWin || embedWin.isDestroyed() || typeof embedWin.getBrowserViews !== 'function') {
    hideEmbed();
    return;
  }
  const list = attachedPages();
  const keep = list.filter((bv) => bv && bv.__douyaArticle && bv.webContents && !bv.webContents.isDestroyed());
  if (!keep.length) {
    hideEmbed();
    return;
  }
  list.forEach((bv) => {
    if (!bv || !bv.__douyaArticle) {
      try { detachAccount(bv); } catch (e) {}
    }
  });
  keep.forEach((bv) => showArticleView(bv));
}
let articleBusy = false;
let articleCancel = false;
function setupEmbed(win) {
  require('./bridge-desktop').attach({win,port:()=>actualPort||PORT,partitionFor,otherBusy:()=>articleBusy||require('./dual-desktop').busy()||require('./bjh-desktop').busy()||require('./sohu-desktop').busy()});
  require('./bjh-desktop').attach({win,port:()=>actualPort||PORT,partitionFor,otherBusy:()=>articleBusy||require("./bridge-desktop").busy()||require("./dual-desktop").busy()||require("./sohu-desktop").busy()});
  require('./sohu-desktop').attach({win,port:()=>actualPort||PORT,partitionFor,otherBusy:()=>articleBusy||require("./bridge-desktop").busy()||require("./dual-desktop").busy()||require("./bjh-desktop").busy()});
  require('./dual-desktop').attach({win,port:()=>actualPort||PORT,partitionFor,otherBusy:()=>articleBusy||require("./bridge-desktop").busy()||require('./bjh-desktop').busy()||require('./sohu-desktop').busy()});
  embedWin = win;
  win.once('closed',()=>{
    mountedPages.clear();
    for(const [key,view] of embedViews){
      if(!view.__fmNative)continue;
      try {if(!view.webContents.isDestroyed())view.webContents.close()}catch{}
      tabsLifetime.closed(key,view);
    }
  });
  ipcMain.handle('embed:publishArticle', async (_e, payload) => {
    const p = payload || {};
    if (articleBusy||require("./bridge-desktop").busy()||require('./dual-desktop').busy()||require('./bjh-desktop').busy()||require('./sohu-desktop').busy()) return { ok: false, stop: true, message: '正在发布，请稍候' };
    const accountId = String(p.accountId || '');
    const platform = String(p.platform || '');
    const title = String(p.title || '');
    const body = String(p.body || '');
    const gate = articlePublish.canStart(title, body, accountId ? [accountId] : []);
    if (gate) return { ok: false, stop: true, message: gate };
    const blocked = articlePublish.blockReason(platform);
    if (blocked) return { ok: false, stop: true, message: blocked };
    if (!embedWin || embedWin.isDestroyed()) return { ok: false, stop: true, message: '窗口没有准备好' };
    articleBusy = true;
    articleCancel = false;
    const key = articlePublish.viewKey(accountId);
    let view = null;
    try {
      view = ensureEmbedView(key, accountId, accountId);
      view.__douyaLogin = false;
      view.__douyaHoldIntro = false;
      view.__douyaArticle = true;
      const list = typeof embedWin.getBrowserViews === 'function' ? attachedPages() : [];
      list.forEach((bv) => { if (bv !== view) { try { detachAccount(bv); } catch (e) {} } });
      if (list.indexOf(view) < 0) mountPage(view);
      const bounds = clipBounds(p.bounds || {});
      view.__douyaWantBounds = bounds;
      try { view.setBounds(bounds); } catch (e) {}
      try { if (typeof embedWin.setTopBrowserView === 'function') embedWin.setTopBrowserView(view); } catch (e) {}
      embedActive = key;
      await applyAccountSession(accountId, view);
      const wc = view.webContents;
      const result = await articlePublish.runPublish({
        wc: wc,
        platform: platform,
        title: title,
        body: body,
        place: () => showArticleView(view),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        stopped: () => articleCancel,
        isAuthUrl: isAuthUrl,
        onReady: () => {
          try {
            if (embedWin && !embedWin.isDestroyed()) {
              embedWin.webContents.send('embed:article', { accountId: accountId, platform: platform, phase: 'ready' });
            }
          } catch (e) {}
        },
        onStatus: (phase) => {
          if (phase !== 'checking') return;
          try {
            if (embedWin && !embedWin.isDestroyed()) {
              embedWin.webContents.send('embed:article', { accountId: accountId, platform: platform, phase: 'checking' });
            }
          } catch (e) {}
        },
        exec: async (job) => {
          if (!wc || wc.isDestroyed()) return { ok: false, message: '发文页没有打开' };
          const src = '(' + articlePublish.pageRun.toString() + ')(' + JSON.stringify({ ...job, platform }) + ')';
          try { return await wc.executeJavaScript(src, true); } catch (e) { return { ok: false, message: '编辑页还没准备好' }; }
        },
      });
      return {
        ok: !!(result && result.ok),
        filled: !!(result && result.filled),
        stop: !!(result && result.stop),
        message: articlePublish.shortMessage(result && result.message),
      };
    } catch (e) {
      return { ok: false, stop: false, message: '发文页没有打开' };
    } finally {
      try { if (view) showArticleView(view); } catch (e) {}
      articleBusy = false;
    }
  });
  ipcMain.handle('embed:move', async (_e, payload) => {
    const p = payload || {};
    const view = embedViews.get(String(p.id || ''));
    if (!view || !view.webContents || view.webContents.isDestroyed()) return { ok: false };
    const bounds = clipBounds(p.bounds || {});
    view.__douyaWantBounds = bounds;
    try { showArticleView(view); } catch (e) { return { ok: false }; }
    return { ok: true };
  });
  ipcMain.handle('embed:show', async (_e, payload) => {
    const p = payload || {};
    if (articleBusy) return { ok: false, publishing: true };
    if (isBitBrowserUrl(p.url)) return { ok:false, blockedProtocol:true };
    const id = String(p.id || '');
    if (!id || !embedWin || embedWin.isDestroyed()) return { ok: false };
    if (!p.loginLayer) {
      const attached = typeof embedWin.getBrowserViews === 'function' ? attachedPages() : [];
      if (attached.some((bv) => bv && bv.__douyaLogin)) return { ok: false, login: true };
    }
    const accountId = String(p.accountId || id);
    const viewKey = String(p.viewKey || id);
    const partitionId = String(p.partitionId || accountId);
    const view = ensureEmbedView(viewKey, partitionId, accountId);
    view.webContents.__fmLoginSource=(viewKey==='pop-'+accountId && partitionId===accountId)?accountId:null;
    view.__douyaLogin = !!p.loginLayer;
    view.webContents.__fmLoginActive=!!p.loginLayer;
    view.webContents.__fmAccountTab=!p.loginLayer && accountId===viewKey && accountId===partitionId;
    view.__fmPenguin=!!p.loginLayer && hostOf(p.url)==='om.qq.com';
    if(p.loginLayer&&hostOf(p.url)==='mp.163.com')view.webContents.__fmNetease=true;
    view.__douyaAccountId = accountId;
    if (p.loginLayer && p.force) view.__douyaIntroHop = 0;
    const list = typeof embedWin.getBrowserViews === 'function' ? attachedPages() : [];
    if (list.some((bv) => bv && bv.__douyaArticle && bv !== view)) return { ok: false, publishing: true };
    list.forEach((bv) => { if (bv !== view) { try { detachAccount(bv); } catch (e) {} } });
    if (list.indexOf(view) < 0) mountPage(view);
    const requestedBounds = clipBounds(p.bounds || {});
    if (p.loginLayer && (requestedBounds.width < 80 || requestedBounds.height < 80)) return { ok: false, retry: true };
    view.__douyaWantBounds = requestedBounds;
    embedActive = viewKey;
    tabsLifetime.touch(viewKey,view,restorableHome(viewKey,p));
    // A resize of the same page must not invalidate an in-flight explicit navigation.
    if(!view.__fmShowToken || p.force || !list.includes(view))view.__fmShowToken=Symbol();
    const showToken=view.__fmShowToken;
    const wc = view.webContents;
    const stillActive = () => view.__fmShowToken===showToken && embedActive === viewKey && embedWin && !embedWin.isDestroyed() &&
      view.webContents === wc && wc && !wc.isDestroyed() && attachedPages().includes(view);
    if (p.loginLayer && (p.force || !list.includes(view))) {
      wc.__fmLoginFailed=false;
      wc.__fmAttemptId=p.attemptId;
      if (view.__fmPenguin) {
        view.__fmAwaitingDom=true;
        view.__douyaHoldIntro=true;
        parkLogin(view,requestedBounds);
        armLoginWatch(view);
      }
    }
    if (p.loginLayer && wc.__fmLoginFailed) return {ok:false,stale:true};
    await applyAccountSession(partitionId, view);
    if (!stillActive() || wc.__fmLoginFailed) return {ok:false,stale:true};
    const cur = wc.getURL();
    const want = typeof p.url === 'string' ? p.url : '';
    // 同页缩放与显式导航共用令牌，等待会话期间普通页的目标尺寸可能已更新。
    const bounds = p.loginLayer ? requestedBounds : view.__douyaWantBounds;
    const curIntro = !cur || cur === 'about:blank' || isToutiaoIntroUrl(cur);
    if (p.loginLayer && isToutiaoIntroUrl(want) && (p.force || curIntro)) view.__douyaHoldIntro = true;
    else if (p.loginLayer && !curIntro && !view.__fmAwaitingDom) view.__douyaHoldIntro = false;
    if (view.__douyaHoldIntro) parkLogin(view, bounds);
    else {
      const prev=view.__fmNative && view.getBounds();
      if(!prev || prev.x!==bounds.x || prev.y!==bounds.y || prev.width!==bounds.width || prev.height!==bounds.height)view.setBounds(bounds);
      if(!view.__fmNative && (p.loginLayer || attachedPages().length>1)) {
        try { if (typeof embedWin.setTopBrowserView === 'function') embedWin.setTopBrowserView(view); } catch (e) {}
      }
    }
    let startedLoad = false;
    const keepLoggedIn = loggedInUrl(cur) && !p.force;
    if (want && !keepLoggedIn && (p.force || ((!cur || cur === 'about:blank') && !wc.isLoading()))) {
      startedLoad = true;
      try { await wc.loadURL(want); }
      catch (e) {
        if (!stillActive() || wc.__fmLoginFailed) return {ok:false,stale:true};
        if (!isAbortedLoad(e)) {
          const msg = '登录页没有打开：' + String((e && e.message) || e).slice(0, 100);
          if (p.loginLayer) notifyLoginFail(view, msg);
          return { ok: false, url: want, error: msg };
        }
      }
    }
    if (!stillActive() || wc.__fmLoginFailed) return {ok:false,stale:true};
    if (!startedLoad && !p.loginLayer) pokeOpenProfile(accountId, view);
    if (p.loginLayer && !view.__douyaHoldIntro) reflowLogin(view);
    if (p.loginLayer && !view.__fmPenguin) armLoginWatch(view);
    const shown = wc.getURL() || want || '';
    return { ok: true, url: shown, loggedIn: false };
  });
  ipcMain.handle('embed:hide', async (_e, payload) => {
    const force = !!(payload && payload.force);
    if (force) {
      articleCancel = true;
      embedViews.forEach((bv) => { if (bv) bv.__douyaArticle = false; });
    }
    if (articleBusy && !force) return { ok: false, publishing: true };
    hideEmbedUnlessArticle(force);
    return { ok: true };
  });
  ipcMain.handle('embed:hideLogin', async () => {
    if (!embedWin || embedWin.isDestroyed()) return { ok: true };
    for (const [key, view] of Array.from(embedViews.entries())) {
      if (String(key).indexOf('pop-') !== 0) continue;
      view.stopProfileChecks?.();
      try { detachAccount(view); } catch (e) {}
      try { if (view.webContents && !view.webContents.isDestroyed()) view.webContents.destroy(); } catch (e) {}
      embedViews.delete(key);
    }
    if (String(embedActive || '').indexOf('pop-') === 0) embedActive = null;
    return { ok: true };
  });
  ipcMain.handle('embed:nav', async (_e, payload) => {
    if (articleBusy) return { ok: false, publishing: true };
    const p = payload || {};
    if (isBitBrowserUrl(p.url)) return { ok:false, blockedProtocol:true };
    const attached = embedWin && !embedWin.isDestroyed() && typeof embedWin.getBrowserViews === 'function' ? attachedPages() : [];
    if (attached.some((bv) => bv && bv.__douyaLogin)) return { ok: false, login: true };
    const view = embedViews.get(String(p.id || embedActive || ''));
    if (!view || view.webContents.isDestroyed()) return { ok: false };
    if (view.__douyaLogin) return { ok: false, login: true };
    if (p.action === 'back' && view.webContents.canGoBack()) view.webContents.goBack();
    else if (p.action === 'forward' && view.webContents.canGoForward()) view.webContents.goForward();
    else if (p.action === 'reload') view.webContents.reload();
    else if (p.url) await view.webContents.loadURL(p.url);
    return { ok: true, url: view.webContents.getURL() || '' };
  });
  ipcMain.handle('embed:clear', async (_e, id) => {
    const key = String(id || '');
    try {
      const ses = session.fromPartition(partitionFor(key));
      await ses.clearStorageData();
      await ses.clearCache();
    } catch (e) {}
    const view = embedViews.get(key);
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.loadURL('about:blank').catch(() => {});
    }
    return { ok: true };
  });
  ipcMain.handle('embed:releaseTab', (event,id) => {
    if (!embedWin || embedWin.isDestroyed() || event.sender!==embedWin.webContents) return false;
    return tabsLifetime.release(String(id||''));
  });
  ipcMain.handle('embed:destroy', async (_e, id) => {
    const key = String(id || '');
    const view = embedViews.get(key);
    if (view) {
      try { if (embedWin && !embedWin.isDestroyed()) { if(view.__fmNative)unmountPage(view);else detachAccount(view); } } catch (e) {}
      tabsLifetime.closed(key,view);
      try { if (!view.webContents.isDestroyed()) view.webContents.destroy(); } catch (e) {}
      embedViews.delete(key);
    }
    try {
      const ses = session.fromPartition(partitionFor(key));
      await ses.clearStorageData();
    } catch (e) {}
    if (embedActive === key) embedActive = null;
    return { ok: true };
  });
}

function createWindow() {
  win = new BrowserWindow({
    title: APP_NAME,
    width: 1620,
    height: 922,
    minWidth: 1040,
    minHeight: 660,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#f6f9fb',
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true, preload: path.join(__dirname, 'preload.js') },
  });
  const iconPath = path.join(__dirname, '..', 'ui', 'faleme.png');
  if (fs.existsSync(iconPath)) win.setIcon(nativeImage.createFromPath(iconPath));
  bootLog('WINDOW_CREATED');
  const upgraded=process.env.FALEME_AFTER_UPGRADE==='1';
  const background=process.argv.includes('--background') || (upgraded&&process.env.FALEME_RESTORE_VIEW==='tray');
  win.once('ready-to-show', () => {
    bootLog('READY_TO_SHOW');
    if (!background) { if(upgraded)win.showInactive();else win.show(); }
  });
  // 关窗=收进托盘（官方客户端常驻），真正退出走托盘菜单
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    console.log('WINDOW_HIDDEN_TO_TRAY');
  });
  const load = () => {
    const port = actualPort || PORT;
    const url = 'http://127.0.0.1:' + port + (process.argv.includes('--open-center')?'/#/center':process.argv.includes('--login-netease')?'/#/login-netease':process.env.FALEME_OPEN_SPACE==='1'?'/#/panel':process.env.FALEME_AFTER_UPGRADE==='1'&&process.env.FALEME_RESTORE_VIEW==='dash'?'/#/dash':'/');
    console.log('LOAD_URL ' + url);
    win.loadURL(url).catch(() => setTimeout(load, 150));
    // SHOW_EARLY：先把窗口亮出来（背景色不是白，避免闪白），内容画好再顶上来，
    // 用户感觉是「点了就开」而不是「等两秒才开」。
    if (!upgraded&&!win.isVisible()&&!background) { try { win.show(); bootLog('SHOW_EARLY'); } catch (e) {} }
  };
  load();
  win.webContents.on('did-fail-load', () => setTimeout(load, 150));

  // 自绘标题栏：最小化 / 最大化 / 关闭
  ipcMain.handle('win:min', () => win.minimize());
  ipcMain.handle('win:max', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
  ipcMain.handle('win:close', () => win.close());
  ipcMain.handle('win:state', () => ({ maximized: win.isMaximized(), frameless: true }));

  setupEmbed(win);
  win.on('hide', () => hideEmbedUnlessArticle(false));
  win.on('resize', () => { try { win.webContents.send('embed:resize'); } catch (e) {} });

  win.webContents.on('did-finish-load', async () => {
    bootLog('WINDOW_LOADED');
    if (process.env.DY_SHOT) {
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(process.env.DY_SHOT, img.toPNG());
          console.log('SHOT_SAVED ' + process.env.DY_SHOT);
        } catch (e) { console.log('SHOT_FAIL ' + e.message); }
        app.quit();
      }, Number(process.env.DY_SHOT_DELAY || 2500));
    }
  });
  return win;
}


if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event,args) => {
    if(args?.includes('--background'))return;
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  function createTray() {
    const iconPath = path.join(__dirname, '..', 'ui', 'faleme.png');
    if (!fs.existsSync(iconPath)) { console.log('TRAY_SKIP no icon'); return; }
    const img = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip(APP_NAME);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开主界面', click: () => { if (win) { win.show(); win.focus(); } } },
      { type: 'separator' },
      { label: '退出'+APP_NAME, click: () => { quitting = true; app.quit(); } },
    ]));
    tray.on('double-click', () => { if (win) { win.show(); win.focus(); } });
    console.log('TRAY_OK');
  }

  let browsersClosed = false;
  app.once('will-quit', () => require('./center').closeAnalysis());
  app.on('before-quit', (e) => {
    quitting = true;
    if (browsersClosed) return;
    e.preventDefault();
    const done = () => { browsersClosed = true; app.quit(); };
    try {
      const live = require(path.join(__dirname, 'live.js'));
      Promise.resolve(live.closeAllBrowsers()).catch(() => {}).then(done, done);
    } catch (err) { done(); }
  });
  function parkOffscreen(view) {
    if (!embedWin || embedWin.isDestroyed() || !view) return;
    try {
      mountPage(view);
      view.setBounds({ x: 0, y: -2400, width: 1200, height: 800 });
    } catch (e) {}
  }
  function unpark(view, id) {
    view.__fmRecovering=false;
    try { if(view.__fmThrottlingOff && view.webContents && !view.webContents.isDestroyed())view.webContents.setBackgroundThrottling(true);view.__fmThrottlingOff=false; } catch {}
    if(!view.__fmShowToken)tabsLifetime.release(String(id));
    if (String(embedActive || '') === String(id)) return;
    try { if (embedWin && !embedWin.isDestroyed()) detachAccount(view); } catch (e) {}
  }
  function waitForLoad(wc, ms) {
    return new Promise((resolve) => {
      if (!wc || wc.isDestroyed()) return resolve();
      let done = false;
      const finish = () => { if (done) return; done = true; resolve(); };
      const timer = setTimeout(finish, ms);
      wc.once('did-finish-load', () => { clearTimeout(timer); setTimeout(finish, 1500); });
      wc.once('did-fail-load', () => { clearTimeout(timer); finish(); });
    });
  }
  async function readSavedNicknames(srv) {
    if (!srv || typeof srv.accountsNeedingNames !== 'function') return;
    const list = srv.accountsNeedingNames({includeMissingAvatar:false}).slice().sort((a, b) => (a.platform === 'zhihu' ? 0 : a.platform === 'baijiahao' ? 1 : 2) - (b.platform === 'zhihu' ? 0 : b.platform === 'baijiahao' ? 1 : 2));
    for (const a of list) {
      const home = a.homeUrl;
      if (!home) continue;
      const active = String(embedActive || '') === String(a.id);
      if(active || embedViews.has(String(a.id)))continue;
      const view = ensureEmbedView(a.id);
      view.__fmRecovering=true;
      parkOffscreen(view);
      try {
        const cur = view.webContents.getURL() || '';
        if (a.platform === 'zhihu' || a.platform === 'baijiahao' || !loggedInUrl(cur)) {
          await Promise.race([
            view.webContents.loadURL(home).catch(() => {}),
            new Promise((r) => setTimeout(r, 12000)),
          ]);
        }
        emitEmbedUrl(a.id, view.webContents);
        await new Promise((r) => setTimeout(r, 1800));
        emitEmbedUrl(a.id, view.webContents);
        if (a.platform === 'zhihu') {
          await new Promise((r) => setTimeout(r, 2500));
          await openZhihuAccountMenu(view.webContents);
          await new Promise((r) => setTimeout(r, 900));
          emitEmbedUrl(a.id, view.webContents);
          await new Promise((r) => setTimeout(r, 4000));
          emitEmbedUrl(a.id, view.webContents);
        } else if (a.platform === 'baijiahao') {
          await new Promise((r) => setTimeout(r, 2000));
          let nick = await resolveBjhNick(view.webContents);
          if (!nick) nick = await readBjhNameFromSession(a.id);
          if (nick) persistEmbedProfile(a.id, { name: nick });
          emitEmbedUrl(a.id, view.webContents);
        } else if (a.platform === 'douyin') {
          await new Promise((r) => setTimeout(r, 4500));
          emitEmbedUrl(a.id, view.webContents);
          await new Promise((r) => setTimeout(r, 4500));
          emitEmbedUrl(a.id, view.webContents);
        }
      } catch (e) { /* 页面没打开也不影响已识别的登录状态 */ }
      unpark(view, a.id);
    }
  }
  async function recoverEmbedSessions(srv) {
    if (!srv || typeof srv.accountsForEmbedRecover !== 'function') {
      await readSavedNicknames(srv);
      return;
    }
    await readSavedNicknames(srv);
    const rank = (p) => (p === 'sohu' ? 0 : p === 'zhihu' ? 1 : p === 'weibo' ? 2 : 3);
    const pending = srv.accountsForEmbedRecover().slice().sort((a, b) => rank(a.platform) - rank(b.platform));
    for (const a of pending) {
      if (!a.homeUrl || String(embedActive || '') === String(a.id)) continue;
      if(embedViews.get(String(a.id))?.__fmShowToken)continue;
      const view = ensureEmbedView(a.id);
      view.__fmRecovering=true;
      parkOffscreen(view);
      try {
        const cur = view.webContents.getURL() || '';
        if (a.platform === 'sohu') {
          try { view.webContents.setBackgroundThrottling(false);view.__fmThrottlingOff=true; } catch (e) {}
          await Promise.race([
            view.webContents.loadURL(a.homeUrl).catch(() => {}),
            new Promise((r) => setTimeout(r, 12000)),
          ]);
          await new Promise((r) => setTimeout(r, 4500));
        } else if (!loggedInUrl(cur)) {
          if (a.platform === 'weibo' || a.platform === 'zhihu' || a.platform === 'sohu') {
            await Promise.race([
              view.webContents.loadURL(a.homeUrl).catch(() => {}),
              new Promise((r) => setTimeout(r, 12000)),
            ]);
          } else {
            await view.webContents.loadURL(a.homeUrl);
            await waitForLoad(view.webContents, 9000);
          }
        }
        emitEmbedUrl(a.id, view.webContents);
        await new Promise((r) => setTimeout(r, 1800));
        emitEmbedUrl(a.id, view.webContents);
        if (a.platform === 'weibo' || a.platform === 'zhihu' || a.platform === 'sohu') {
          const openMenu = a.platform === 'zhihu' ? openZhihuAccountMenu : (a.platform === 'weibo' ? openWeiboAccountMenu : null);
          await new Promise((r) => setTimeout(r, 2200));
          if (openMenu) await openMenu(view.webContents);
          await new Promise((r) => setTimeout(r, 800));
          emitEmbedUrl(a.id, view.webContents);
          await new Promise((r) => setTimeout(r, 4000));
          if (openMenu) await openMenu(view.webContents);
          await new Promise((r) => setTimeout(r, 800));
          emitEmbedUrl(a.id, view.webContents);
        }
        if (a.platform === 'sohu') {
          await new Promise((r) => setTimeout(r, 12000));
          emitEmbedUrl(a.id, view.webContents);
          await new Promise((r) => setTimeout(r, 15000));
          emitEmbedUrl(a.id, view.webContents);
          await new Promise((r) => setTimeout(r, 15000));
          emitEmbedUrl(a.id, view.webContents);
        }
      } catch (e) {}
      unpark(view, a.id);
    }
  }
  app.whenReady().then(async () => {
    bootLog('APP_READY');
    // 先 bind 本地服务再建窗：loadURL 重试间隔 150ms，端口晚就绪会多白等一轮
    try { startServer(); } catch (e) { bootLog('SERVER_FAIL ' + e.message); }
    const srv = srvEarly || null;
    const afterUpdate = process.env.FALEME_AFTER_UPGRADE === "1";
    try { if (!afterUpdate && srv && srv.adoptEmbedLogins) await srv.adoptEmbedLogins(); } catch (e) { bootLog('ADOPT_FAIL ' + e.message); }
    createWindow();
    if (!process.env.DY_SHOT) createTray();
    if (!afterUpdate) recoverEmbedSessions(srv).catch(() => {});
    if(srv)setTimeout(()=>require('./center').warm().catch(()=>{}),8000).unref();
  });
  app.on('window-all-closed', () => { if (quitting) app.quit(); });
}

