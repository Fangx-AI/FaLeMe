'use strict';
require('./publish-direct').clearEnv();
// 发了么 本地服务：静态 UI + RPC + SSE + 文件上传
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { db, save, nextId, appendLog, readLogs, DATA_DIR, UPLOAD_DIR, PROFILE_DIR, ensureEnvironments } = require('./store');
const platforms = require('./platforms');
const scheduler = require('./scheduler');
const faults = require('./faults');
const { checkLogin, openLogin, publishOne } = require('./publisher');
const articlePublish = require('./article-publish');
const { findChrome, chromeVersion } = require('./chrome');
const { fixtureHtml, fixtureStatsHtml, fixtureCommentsHtml, fixtureWorksHtml, fixtureDmHtml, fixtureOpenAi } = require('./fixture');
const scrape = require('./scrape');
const auto = require('./auto');
const notify = require('./notify');
const history = require('./history');
const autofetch = require('./autofetch');
const checker = require('./checker');
const groups = require('./groups');
const templates = require('./templates');
const backup = require('./backup');
const pack = require('./pack');
const verify = require('./verify');
const health = require('./health');
const healthcsv = require('./healthcsv');
const precheck = require('./precheck');
const limits = require('./limits');
const ai = require('./ai');
const mix = require('./mix');

const live = require('./live');

const UI_DIR = path.join(__dirname, '..', 'ui');
const VERSION = require('../package.json').version;
const RPC_TOKEN = require('crypto').randomBytes(32).toString('hex');
// 登录弹窗先占一个 id，读到合格昵称前不进 douya-data.json。
const pendingAccounts = new Map();

let PORT = Number(process.env.DOUYA_PORT || 7788);

// ---------- 小工具 ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.json': 'application/json; charset=utf-8'
};

function send(res, code, body, headers) {
  res.writeHead(code, Object.assign({ 'Cache-Control': 'no-store' }, headers || {}));
  res.end(body);
}

function sendJson(res, code, obj) {
  send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' });
}

function readBody(req, limit = 400 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('文件太大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function safeName(name) {
  return String(name || 'file').replace(/[\\/:*?"<>|]+/g, '_').slice(-120);
}

// ---------- SSE ----------
const clients = new Set();
global.__douyaEmit = (payload) => {
  if (!clients.size) return;
  let line;
  for (const res of clients) {
    try {
      if (res.compactState && payload.type === 'state') res.write('data: {"type":"state"}\n\n');
      else res.write(line ||= 'data: ' + JSON.stringify(payload) + '\n\n');
    } catch (e) { clients.delete(res); }
  }
};

// 跳过记录的稳定 id：老数据没有 id 字段，用它算一个（at + platform + draftId 唯一）
function skipKey(sk) {
  if (sk && sk.id) return String(sk.id);
  const raw = [sk && sk.at, sk && sk.platform, sk && sk.draftId, sk && sk.targetAt].join('|');
  return 'sk' + require('crypto').createHash('sha1').update(raw).digest('hex').slice(0, 12);
}
function pausedSet() {
  const now = Date.now();
  const map = new Map();
  for (const a of db.accounts || []) {
    const t = a.pauseUntil ? Date.parse(a.pauseUntil) : 0;
    if (t && t > now) map.set(a.id, { name: a.name, until: a.pauseUntil });
  }
  return map;
}

function uploadUsage(name) {
  const want = path.basename(String(name || ''));
  if (!want) return { total: 0, drafts: [], templates: [] };
  const hit = (m) => {
    const p = typeof m === 'string' ? m : (m && (m.path || m.name));
    return p ? path.basename(String(p)) === want : false;
  };
  const drafts = (db.drafts || []).filter((d) => (d.media || []).some(hit)).map((d) => ({ id: d.id, title: d.title || '', kind: d.kind || '' }));
  const templates = (db.templates || []).filter((t) => (t.media || []).some(hit)).map((t) => ({ id: t.id, name: t.name || '', kind: t.kind || '' }));
  return { name: want, drafts, templates, total: drafts.length + templates.length };
}

function orphansList() {
  const used = new Set();
  for (const d of db.drafts || []) for (const m of d.media || []) used.add(path.basename(typeof m === 'string' ? m : (m && m.path) || ''));
  for (const t of db.templates || []) for (const m of t.media || []) used.add(path.basename(typeof m === 'string' ? m : (m && m.path) || ''));
  const out = [];
  let names = [];
  try { names = fs.readdirSync(UPLOAD_DIR); } catch (e) { names = []; }
  for (const name of names) {
    if (!name || name === 'diag' || name.charAt(0) === '.') continue;
    const full = path.join(UPLOAD_DIR, name);
    let st = null;
    try { st = fs.statSync(full); } catch (e) { continue; }
    if (!st.isFile()) continue;
    if (used.has(name)) continue;
    out.push({ name, path: full, size: st.size, mtime: st.mtimeMs });
  }
  out.sort((x, y) => y.mtime - x.mtime);
  return out;
}

function imageSize(file) {
  try {
    const fd = fs.openSync(file,'r');
    let buf;
    try { const small=Buffer.alloc(256*1024);buf=small.subarray(0,fs.readSync(fd,small,0,small.length,0)); } finally {fs.closeSync(fd);}
    if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
    }
    return null;
  } catch (e) { return null; }
}

function probeVideo(file) {
  try {
    const mix = require('./mix');
    const ff = mix.ffmpegPath();
    if (!ff) return null;
    const probe = ff.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
    if (!fs.existsSync(probe)) return null;
    const out = require('child_process').execFileSync(probe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,duration', '-show_entries', 'format=duration', '-of', 'json', file], { windowsHide: true, timeout: 15000 });
    const j = JSON.parse(String(out || '{}'));
    const st = (j.streams && j.streams[0]) || {};
    const dur = Number((j.format && j.format.duration) || st.duration || 0);
    if (!dur && !st.width) return null;
    return { w: Number(st.width) || 0, h: Number(st.height) || 0, duration: Math.round(dur * 10) / 10 };
  } catch (e) { return null; }
}

// ---------- RPC ----------
function mediaGateForDraft(draft, platform) {
  try {
    const lim = limits.limitsFor({ db }, platform);
    const items = ((draft && draft.media) || []).map((m) => {
      const pth = typeof m === 'string' ? m : (m && m.path);
      const name = typeof m === 'string' ? path.basename(m) : ((m && m.name) || path.basename(String(pth || '')));
      let w = 0, h = 0, duration = 0;
      if (pth && fs.existsSync(pth)) {
        const sz = imageSize(pth) || {};
        if (sz.w) { w = sz.w; h = sz.h; }
        if (!sz.w && draft.kind!=='image') { const v = probeVideo(pth) || {}; w = v.w || 0; h = v.h || 0; duration = v.duration || 0; }
      }
      return { name, ext: path.extname(name).toLowerCase().replace('.', ''), size: Number((m && m.size) || 0), w, h, duration };
    });
    // 文章按图文规则校验；其余按草稿自己的 kind，缺省当视频（老数据）
    const gateKind = ((draft && draft.kind) === 'article') ? 'image' : ((draft && draft.kind) || 'video');
    const r = limits.check(gateKind, lim, items);
    return { ok: !!r.ok, blockers: r.blockers || [], warns: r.warns || [], platform, limit: lim };
  } catch (e) {
    return { ok: true, blockers: [], warns: [], error: String((e && e.message) || e) };
  }
}

// 发布节奏闸门：同账号最小间隔 + 同平台每分钟上限（可在「环境」里调）
// 定时发布随机抖动：把时刻往前/后挪 jitterSec 秒内（防整点撞车）
function jitterScheduledAt(iso, jitterSec) {
  const j = Math.max(0, Math.min(600, Number(jitterSec) || 0));
  if (!iso || !j) return iso;
  const t = Date.parse(iso);
  if (!t) return iso;
  const off = Math.round((Math.random() * 2 - 1) * j) * 1000;
  return new Date(t + off).toISOString();
}

function publishGate(platform, accountIds) {
  const st = db.settings || {};
  const minGap = Number(st.pubMinGapSec == null ? 60 : st.pubMinGapSec);
  const perMin = Number(st.pubPlatformPerMin == null ? 3 : st.pubPlatformPerMin);
  const now = Date.now();
  if (perMin > 0) {
    const recent = (db.tasks || []).filter((t) => String(t.platform || '') === String(platform) && t.createdAt && now - Date.parse(t.createdAt) < 60000).length;
    if (recent >= perMin) return { ok: false, reason: '同平台 1 分钟内已排 ' + recent + ' 条（上限 ' + perMin + '），稍后再发或调高「环境 › 发布节奏」' };
  }
  if (minGap > 0) {
    let lastAt = 0;
    (db.tasks || []).forEach((t) => {
      const ids = Array.isArray(t.accountIds) ? t.accountIds : [];
      const mine = ids.some((id) => accountIds.indexOf(id) >= 0);
      if (mine) { const at0 = Date.parse(t.createdAt || 0); if (at0 > lastAt) lastAt = at0; }
      (t.results || []).forEach((r) => {
        if (accountIds.indexOf(r.accountId) < 0) return;
        const at = Date.parse(r.at || t.createdAt || 0);
        if (at > lastAt) lastAt = at;
      });
    });
    if (lastAt && now - lastAt < minGap * 1000) {
      return { ok: false, reason: '同账号距上次发布仅 ' + Math.round((now - lastAt) / 1000) + 's（间隔下限 ' + minGap + 's，可在「环境 › 发布节奏」调整）' };
    }
  }
  return { ok: true };
}

// 单账号发布的节奏闸门：不满足直接抛错（界面会 toast 出来），不做静默跳过
function assertPublishPace(accountIds) {
  const st = db.settings || {};
  const minGap = Number(st.pubMinGapSec == null ? 60 : st.pubMinGapSec);
  const perMin = Number(st.pubPlatformPerMin == null ? 3 : st.pubPlatformPerMin);
  const now = Date.now();
  const accs = (db.accounts || []).filter((a) => accountIds.indexOf(a.id) >= 0);
  if (!accs.length) return;
  if (minGap > 0) {
    for (const a of accs) {
      let lastAt = 0;
      (db.tasks || []).forEach((t) => {
        if ((t.accountIds || []).indexOf(a.id) >= 0) {
          const at0 = Date.parse(t.createdAt || 0);
          if (at0 > lastAt) lastAt = at0;
        }
        (t.results || []).forEach((r) => {
          if (r.accountId !== a.id) return;
          const at = Date.parse(r.at || t.createdAt || 0);
          if (at > lastAt) lastAt = at;
        });
      });
      if (lastAt && now - lastAt < minGap * 1000) {
        throw new Error('发布太快：' + (a.name || a.id) + ' 距上次发布仅 ' + Math.round((now - lastAt) / 1000) + 's（最小间隔 ' + minGap + 's，可在「环境 › 发布节奏」调小）');
      }
    }
  }
  if (perMin > 0) {
    const plats = Array.from(new Set(accs.map((a) => a.platform)));
    for (const plat of plats) {
      const recent = (db.tasks || []).filter((t) => {
        if (!t.createdAt || now - Date.parse(t.createdAt) >= 60000) return false;
        return (t.accountIds || []).some((id) => accs.some((a) => a.id === id && a.platform === plat));
      }).length;
      if (recent >= perMin) throw new Error('同平台 1 分钟内已排 ' + recent + ' 条（上限 ' + perMin + '，可在「环境 › 发布节奏」调大）');
    }
  }
}

/* harbor-receipts-v1 */
const receipts=require('./receipt-policy').create({db,save,nextId,scheduler,accountIsKept,appendLog,platformUid,DATA_DIR});

const imageConfirmation=require('./image-confirmation').create({db,accountIsKept,platforms,platformUid,hasPlatformUid});

const skipReview = require('./skip-review').create({
  db, save, nextId, receipts, skipKey, accountIsKept, platforms, platformUid, hasPlatformUid,
  assertPublishPace, mediaGateForDraft, UPLOAD_DIR
});

function cleanProxy(input) {
  if(input?.mode && input.mode!=='direct')throw Error('发了么仅支持直连');
  return {mode:'direct'};
}

function cleanFingerprint(input) {
  const f = input || {};
  const width = String(f.width || '').trim();
  const height = String(f.height || '').trim();
  const num = (v) => {
    if (!v) return '';
    const n = Number(v);
    if (!Number.isFinite(n) || n < 320 || n > 7680) throw new Error('分辨率要在 320 到 7680 之间');
    return Math.round(n);
  };
  return {
    ua: String(f.ua || '').trim().slice(0, 300),
    locale: String(f.locale || '').trim().slice(0, 40),
    timezone: String(f.timezone || '').trim().slice(0, 60),
    width: num(width),
    height: num(height),
  };
}

function publicEnv(env) {
  const proxy = { mode: 'direct' };
  const fp = (env && env.fingerprint) || {};
  return {
    id: env.id,
    name: env.name,
    note: env.note || '',
    createdAt: env.createdAt || '',
    proxy: {
      mode: proxy.mode === 'custom' ? 'custom' : 'direct',
      type: proxy.type || 'http',
      host: proxy.host || '',
      port: proxy.port || '',
      username: proxy.username || '',
      hasPassword: !!proxy.password,
    },
    fingerprint: {
      ua: fp.ua || '',
      locale: fp.locale || '',
      timezone: fp.timezone || '',
      width: fp.width || '',
      height: fp.height || '',
    },
    accountIds: Array.isArray(env.accountIds) ? env.accountIds.slice() : [],
  };
}

const workflows = require('./workflows');
if(workflows.recover(db.tasks)) save(true);
let reconciled=false;
try { reconciled=receipts.history.sync(); }
catch(e) { appendLog({level:'error',msg:'图文防重记录核对失败：'+e.message}); }
if(reconciled)save(true);
const readMediaIndex = require('./media-index').mediaIndex(UPLOAD_DIR,imageSize);
require('./center').setOwnerCheck?.(a=>accountIsListed(a)&&accountIsKept(a));
const api = {
  ...require('./center').api,
  ...workflows.createWorkflows({db,save,nextId,mediaGateForDraft,platforms,accountIsKept,assertPublishPace,articlePublish}),
  info() {
    const chrome = findChrome(db.settings.chromePath);
    return {
      version: VERSION,
      port: PORT,
      node: process.version,
      dataDir: DATA_DIR,
      uploadDir: UPLOAD_DIR,
      profileDir: PROFILE_DIR,
      chrome: chrome ? { path: chrome, version: chromeVersion(chrome) } : null,
      platforms: platforms.list(),
      settings: db.settings,
      counts: { accounts: db.accounts.filter(accountIsListed).length, drafts: db.drafts.length, tasks: db.tasks.length }
    };
  },

  'platforms.list'() { return platforms.list(); },

  'accounts.loginEntry'(p) {
    const id = p && p.id;
    const a = db.accounts.find((x) => x.id === id) || pendingAccounts.get(id);
    if (!a) throw new Error('账号不存在');
    return { url: platforms.loginEntry(a.platform) || '' };
  },

  'settings.get'() { return db.settings; },
  'xhs.preferences'(p){return require('./xhs-options').preferences(require('./store'),p)},
  'update.check'(p) { return require('./update').check(p && p.manifest); },
  'update.fetch'(p) { return require('./update').fetch(p && p.manifest); },
  'update.version'() { return { version: require('../package.json').version }; },

  'settings.set'(p) {
    if(Object.hasOwn(p||{},'xhsPublishing'))throw Error('请使用小红书后台设置');
    if(p?.defaultProxy)throw Error('发了么仅支持直连');
    const before = db.settings;
    db.settings = {...before, ...(p||{}), defaultProxy:''};
    try { save(true); } catch (error) { db.settings = before; throw error; }
    return db.settings;
  },

  'envs.list'() {
    ensureEnvironments();
    return (db.environments || []).map(publicEnv);
  },

  'envs.save'(p) {
    ensureEnvironments();
    const body = p || {};
    const name = String(body.name || '').trim();
    if (!name) throw new Error('名称必填');
    const id = String(body.id || '');
    let env = id ? (db.environments || []).find((x) => x.id === id) : null;
    const creating = !env;
    const proxy = cleanProxy(body.proxy, env);
    const fingerprint = cleanFingerprint(body.fingerprint);
    if (!env) {
      env = {
        id: nextId('env'),
        name,
        note: '',
        createdAt: new Date().toISOString(),
        proxy: { mode: 'direct' },
        fingerprint: {},
        accountIds: [],
      };
      db.environments.push(env);
    }
    env.name = name.slice(0, 40);
    env.note = String(body.note || '').trim().slice(0, 200);
    env.proxy = proxy;
    env.fingerprint = fingerprint;
    if (!Array.isArray(env.accountIds)) env.accountIds = [];
    save();
    appendLog({ level: 'info', msg: (creating ? '新建环境 ' : '更新环境 ') + env.name });
    return publicEnv(env);
  },

  'envs.remove'(p) {
    ensureEnvironments();
    const id = String((p && p.id) || '');
    const i = (db.environments || []).findIndex((x) => x.id === id);
    if (i < 0) throw new Error('环境不存在');
    const [env] = db.environments.splice(i, 1);
    if (!db.environments.length) ensureEnvironments();
    else save();
    appendLog({ level: 'info', msg: '删除环境 ' + (env && env.name || '') });
    return { ok: true };
  },

  'envs.bind'(p) {
    ensureEnvironments();
    const id = String((p && p.id) || '');
    const accountId = String((p && p.accountId) || '');
    const env = (db.environments || []).find((x) => x.id === id);
    if (!env) throw new Error('环境不存在');
    if (!db.accounts.some((a) => a.id === accountId)) throw new Error('账号不存在');
    (db.environments || []).forEach((other) => {
      if (!other || !Array.isArray(other.accountIds)) return;
      other.accountIds = other.accountIds.filter((x) => x !== accountId);
    });
    env.accountIds.push(accountId);
    save();
    appendLog({ level: 'info', msg: '环境绑定账号 · ' + env.name, accountId });
    return publicEnv(env);
  },

  'envs.unbind'(p) {
    ensureEnvironments();
    const id = String((p && p.id) || '');
    const accountId = String((p && p.accountId) || '');
    const env = (db.environments || []).find((x) => x.id === id);
    if (!env) throw new Error('环境不存在');
    env.accountIds = (env.accountIds || []).filter((x) => x !== accountId);
    save();
    appendLog({ level: 'info', msg: '环境解除绑定 · ' + env.name, accountId });
    return publicEnv(env);
  },

  'shell.snapshot'(p) { return require('./shell-snapshot').snapshot(api,p); },
  'accounts.list'() {
    const now = Date.now();
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const taskStats = new Map();
    for (const task of db.tasks) {
      const at = new Date(task.finishedAt || task.startedAt || task.createdAt || 0).getTime();
      const due = new Date(task.scheduledAt || 0).getTime();
      for (const id of new Set(task.accountIds || [])) {
        const stat = taskStats.get(id) || {count:0, todayDone:0, next:Infinity};
        stat.count++;
        if (task.status === 'done' && at >= dayStart.getTime() && at <= now) stat.todayDone++;
        if (task.status === 'pending' && due > now) stat.next = Math.min(stat.next,due);
        taskStats.set(id,stat);
      }
    }
    const unreadById = new Map();
    try {
      for (const e of notify.list()?.events || []) {
        if (!e.read && (e.kind === 'comment' || e.kind === 'dm'))
          unreadById.set(e.accountId, (unreadById.get(e.accountId) || 0) + 1);
      }
    } catch { /* Notifications are optional. */ }
    return db.accounts.filter(accountIsListed).map((a) => {
      const prof = path.join(PROFILE_DIR, 'acct-' + a.id);
      const stat = taskStats.get(a.id);
      const unread = unreadById.get(a.id) || 0;
      return Object.assign({}, a, {
        loginState: a.loginRequired ? 'expired' : a.loginState,
        profileDir: prof,
        profileExists: fs.existsSync(prof),
        tasksCount: stat?.count || 0,
        todayDone: stat?.todayDone || 0,
        unread: unread,
        nextAt: Number.isFinite(stat?.next) ? new Date(stat.next).toISOString() : ''
      });
    });
  },

  'accounts.add'(p) {
    if(p?.proxy)throw Error('发了么仅支持直连');
    let name = String((p && p.name) || '').trim();
    if (!name) throw new Error('账号名不能为空');
    // 重名自动加序号，避免出现两个同名标签
    if (db.accounts.some((x) => x.name === name)) {
      let n = 2;
      while (db.accounts.some((x) => x.name === name + ' ' + n)) n += 1;
      name = name + ' ' + n;
    }
    const platform = (p && p.platform) || 'xhs';
    platforms.get(platform);
    const account = {
      id: nextId('a'),
      name,
      platform,
      proxy: '',
      note: (p && p.note) || '',
      createdAt: new Date().toISOString(),
      lastLoginAt: platform === 'demo' ? new Date().toISOString() : null,
      lastPublishAt: null,
      loginState: platform === 'demo' ? 'ok' : 'unknown'
    };
    // 真平台要等读到合格昵称再落盘。弹窗只用内存里的 id 打开分区。
    if (!accountIsKept(account)) {
      account.provisional = true;
      pendingAccounts.set(account.id, account);
      return account;
    }
    db.accounts.push(account);
    try { fs.mkdirSync(path.join(PROFILE_DIR, 'acct-' + account.id), { recursive: true }); } catch (e) { /* 档案目录稍后开窗时再建 */ }
    save();
    appendLog({ level: 'info', msg: '新增账号 ' + name, accountId: account.id });
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
    return account;
  },

  'accounts.finishLogin'(p) {
    const id = p && p.id;
    // Renderer acknowledgements can arrive late. Only the official login view
    // may clear a mismatch, never a cached nickname from an earlier event.
    const saved=db.accounts.find(a=>a.id===id);
    if (saved?.loginRequired) return loginRequiredResult(saved);
    if (hasPlatformUid(saved)) return identityConflict(id,!saved.identityMismatch || !!saved.identityUnverified);
    return embedLoginResult(id, { name: p && p.name }, false);
  },

  'accounts.abandon'(p) {
    const id = String((p && p.id) || '');
    if (!id) return { ok: true, removed: false };
    // A dismiss event only owns an uncommitted login. Never remove a saved account or a directory by an arbitrary id.
    if (db.accounts.some(a=>a.id===id)) return {ok:true,removed:false,kept:true};
    const pending=pendingAccounts.get(id);
    if (!pending?.provisional || pending.id!==id || !/^[a-zA-Z0-9_-]+$/.test(id)) return {ok:true,removed:false};
    pendingAccounts.delete(id);
    const folder=path.join(DATA_DIR,'electron','Partitions','acct-'+id);
    try { fs.rmSync(folder,{recursive:true,force:true}); } catch { return {ok:true,removed:false}; }
    return {ok:true,removed:true};
  },

  'accounts.update'(p) {
    const id = p && p.id;
    let a = db.accounts.find((x) => x.id === id);
    let fromPending = false;
    if (!a) {
      a = pendingAccounts.get(id);
      fromPending = !!a;
    }
    if (!a) throw new Error('账号不存在');
    if(p?.proxy)throw Error('发了么仅支持直连');
    const wasOk = a.loginState === 'ok';
    const hadGoodName = stablePersonalName(a.name, a.platform);
    for (const k of ['name', 'proxy', 'note', 'loginState', 'tags', 'fingerprint', 'avatar']) {
      if (p[k] === undefined) continue;
      if ((a.identityMismatch || unboundBiliLabel(a)) && ['name','loginState','avatar'].includes(k)) continue;
      if ((a.loginRequired || hasPlatformUid(a)) && ['loginState','avatar'].includes(k)) continue;
      if (k === 'name') {
        const next = String(p[k] || '').trim().slice(0, 32);
        if (!next) continue;
        if (hadGoodName && !stablePersonalName(next, a.platform)) continue;
        if (!fromPending && hadGoodName && a.platform!=='demo' && !a.loginNickname && next!==a.name) a.loginNickname = a.name;
        a.name = next;
        continue;
      }
      if (k === 'avatar') {
        const next = cleanAvatarUrl(p[k]);
        if (!next || next === a.avatar) continue;
        a.avatar = next;
        continue;
      }
      if (k === 'loginState') {
        if (p[k] !== 'ok' && wasOk && hadGoodName) continue;
        if (p[k] === 'ok' && a.platform !== 'demo' && !stablePersonalName(a.name, a.platform)) continue;
        a.loginState = p[k];
        continue;
      }
      a[k] = p[k];
    }
    if (fromPending) {
      if (accountIsKept(a)) commitPendingAccount(a);
      return a;
    }
    if (p && p.loginState === 'ok' && !wasOk && a.loginState === 'ok') a.lastLoginAt = new Date().toISOString();
    save();
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
    return a;
  },

  'accounts.remove'(p) {
    const i = db.accounts.findIndex((x) => x.id === (p && p.id));
    if (i < 0) throw new Error('账号不存在');
    const [a] = db.accounts.splice(i, 1);
    (db.environments || []).forEach((env) => {
      if (!env || !Array.isArray(env.accountIds)) return;
      env.accountIds = env.accountIds.filter((id) => id !== a.id);
    });
    save();
    appendLog({ level: 'info', msg: '删除账号 ' + a.name, accountId: a.id });
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
    return { ok: true };
  },

  async 'accounts.login'(p) {
    const a = db.accounts.find((x) => x.id === (p && p.id));
    if (!a) throw new Error('账号不存在');
    if (a.identityMismatch) return identityConflict(a.id);
    if (a.loginRequired) return loginRequiredResult(a);
    if (unboundBiliLabel(a)) return {ok:false,id:a.id,identityUnverified:true,reason:'缺少本人身份依据，请核对原账号资料'};
    if (hasPlatformUid(a)) return identityConflict(a.id,true);
    const r = await openLogin(a, db.settings);
    if (a.identityMismatch) return identityConflict(a.id);
    if (a.loginRequired) return loginRequiredResult(a);
    if (r.ok) {
      a.loginState = 'ok';
      a.lastLoginAt = new Date().toISOString();
      save();
    }
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
    return r;
  },

  async 'accounts.check'(p) {
    const a = db.accounts.find((x) => x.id === (p && p.id));
    if (!a) throw new Error('账号不存在');
    if (a.identityMismatch) return identityConflict(a.id);
    if (a.loginRequired) return loginRequiredResult(a);
    if (unboundBiliLabel(a)) return {ok:false,id:a.id,identityUnverified:true,reason:'缺少本人身份依据，请核对原账号资料'};
    if (hasPlatformUid(a) && a.loginState!=='ok') return identityConflict(a.id,true);
    // 嵌入页的登录在 Electron 分区里。无界面 Chrome 档案是另一份，不能拿它把已登录改回过期。
    const partitionOk = await partitionLoggedIn(a);
    if (a.identityMismatch) return identityConflict(a.id);
    if (a.loginRequired) return loginRequiredResult(a);
    if (partitionOk) {
      if (a.loginState !== 'ok') {
        a.loginState = 'ok';
        if (!a.lastLoginAt) a.lastLoginAt = new Date().toISOString();
        save();
        global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
      }
      return { ok: true };
    }
    // 分区对不上时（易车、大鱼、一点没有登录 cookie 名，或名字对不上），
    // 不能再去看另一份无界面浏览器档案，把已经 ok 的号改成过期。
    if (a.loginState === 'ok') return { ok: true, kept: true };
    const r = await checkLogin(a, db.settings);
    if (a.identityMismatch) return identityConflict(a.id);
    if (a.loginRequired) return loginRequiredResult(a);
    a.loginState = r.ok ? 'ok' : 'expired';
    save();
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
    return r;
  },

  async 'accounts.clear'(p) {
    const a = db.accounts.find((x) => x.id === (p && p.id));
    if (!a) throw new Error('账号不存在');
    const dir = path.join(PROFILE_DIR, 'acct-' + a.id);
    await new Promise((r) => setTimeout(r, 100));
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 目录可能正被占用 */ }
    if (process.versions && process.versions.electron) {
      try {
        const { session } = require('electron');
        await session.fromPartition('persist:acct-' + a.id).clearStorageData();
      } catch (e) { /* 非 Electron 或分区尚未建立 */ }
    }
    a.loginState = 'unknown';
    save();
    appendLog({ level: 'info', msg: '已清空会话 ' + a.name, accountId: a.id });
    return { ok: true, cleared: !fs.existsSync(dir) };
  },

    'live.clickQr'(p) { return live.clickQr((p && p.id) || (p && p.accountId)); },
  'live.start'(p) { return live.start((p && p.id) || (p && p.accountId)); },
  'live.stop'(p) { return live.stop((p && p.id) || (p && p.accountId)); },
  'live.list'() { return live.list(); },
  'live.goto'(p) { return live.goto((p && p.id) || (p && p.accountId), p.url); },
  'live.openWindow'(p) { return live.openWindow((p && p.id) || (p && p.accountId)); },
  'live.loginWindow'(p) { return live.loginWindow((p && p.id) || (p && p.accountId)); },
  'live.loginWindowState'(p) { return live.loginWindowState((p && p.id) || (p && p.accountId)); },
  'live.closeWindow'(p) { return live.closeWindow((p && p.id) || (p && p.accountId)); },
  'live.windows'() { return live.windowsList(); },
  'live.reload'(p) { return live.reload((p && p.id) || (p && p.accountId)); },
  'live.back'(p) { return live.back((p && p.id) || (p && p.accountId)); },
  async 'live.fillLogin'(p) {
    const id = (p && p.id) || (p && p.accountId);
    const page = live.pageOf(id);
    if (!page) return { ok: false, error: '这个账号的会话没在运行，先点「启动」' };
    const phone = p && p.phone ? String(p.phone) : '';
    const code = p && p.code ? String(p.code) : '';
    const click = (p && p.click) || '';
    try {
      const r = await page.evaluate(function (args) {
        function fire(el, ev) { el.dispatchEvent(new Event(ev, { bubbles: true })); }
        function setVal(el, v) { el.focus(); el.value = v; fire(el, 'input'); fire(el, 'change'); }
        function txt(n) { return (n && (n.innerText || n.textContent) || '').replace(/\s+/g, ''); }
        var out = { ok: true, steps: [] };
        var phoneEl = document.querySelector('input[placeholder*="手机号"],input[type=tel],input[name*=phone],input[name*=mobile]');
        var codeEl = document.querySelector('input[placeholder*="验证码"],input[name*=code],input[name*=captcha]');
        if (args.phone) {
          if (!phoneEl) { out.ok = false; out.error = '页面上没找到手机号输入框'; return out; }
          setVal(phoneEl, args.phone); out.steps.push('已填手机号');
        }
        if (args.code) {
          if (!codeEl) { out.ok = false; out.error = '页面上没找到验证码输入框'; return out; }
          setVal(codeEl, args.code); out.steps.push('已填验证码');
        }
        if (args.click === 'send') {
          var b1 = Array.prototype.filter.call(document.querySelectorAll('button,span,div,a'), function (n) { return /发送验证码|获取验证码/.test(txt(n)) && n.getBoundingClientRect().width > 0; })[0];
          if (!b1) { out.ok = false; out.error = '没找到「发送验证码」'; return out; }
          b1.click(); out.steps.push('已点发送验证码');
        }
        if (args.click === 'submit') {
          var agree = document.querySelector('input[type=checkbox]');
          if (agree && !agree.checked) { agree.click(); out.steps.push('已勾选协议'); }
          var b2 = Array.prototype.filter.call(document.querySelectorAll('button,span,div,a'), function (n) { return /^(登\s*录|登录)$/.test(txt(n)) && n.getBoundingClientRect().width > 0; })[0];
          if (!b2) { out.ok = false; out.error = '没找到登录按钮'; return out; }
          b2.click(); out.steps.push('已点登录');
        }
        return out;
      }, { phone: phone, code: code, click: click });
      appendLog({ level: r && r.ok ? 'info' : 'warn', msg: '内置登录助手：' + JSON.stringify(r && (r.steps || r.error)) });
      return r;
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  },
  'live.eval'(p) { return live.evaluate((p && p.id) || (p && p.accountId), p.code); },
  'live.debug'(p) { return live.debug((p && p.id) || (p && p.accountId)); },
  'probe.selectors'(p) { return scrape.probeSelectors((p && p.id) || (p && p.accountId), { url: p && p.url }); },
  'stats.fetch'(p) { return scrape.fetchStats((p && p.id) || (p && p.accountId)); },
  'comments.inbox'(){return require('./comment-inbox').list(require('./store'))},
  'comments.action'(p){return require('./comment-inbox').run(require('./store'),p)},
  'comments.fetch'(p) { return scrape.fetchComments((p && p.id) || (p && p.accountId), (p && p.limit) || 50); },
  'comments.reply'(p) { return scrape.replyComment((p && p.id) || (p && p.accountId), p || {}); },
  'works.fetch'(p) { return scrape.fetchWorks((p && p.id) || (p && p.accountId), (p && p.limit) || 30); },
  'dm.fetch'(p) { return scrape.fetchDms((p && p.id) || (p && p.accountId), (p && p.limit) || 50); },
  'dm.reply'(p) { return scrape.replyDm((p && p.id) || (p && p.accountId), p || {}); },
  'ai.get'() { const c2 = ai.conf(); return { baseUrl: c2.baseUrl, model: c2.model, hasKey: !!c2.apiKey, keyTail: c2.apiKey ? c2.apiKey.slice(-4) : '' }; },
  'ai.set'(p) {
    const cur = (db.settings.ai = db.settings.ai || {});
    if (p && typeof p.baseUrl === 'string') cur.baseUrl = p.baseUrl.trim();
    if (p && typeof p.model === 'string') cur.model = p.model.trim();
    if (p && typeof p.apiKey === 'string' && p.apiKey.trim()) cur.apiKey = p.apiKey.trim();
    if (p && p.clearKey) cur.apiKey = '';
    if (p && typeof p.temperature === 'number') cur.temperature = p.temperature;
    save(); return api['ai.get']();
  },
  'ai.test'() { return ai.test(); },
  'ai.edit'(p) {
    const prompt=String(p.text||'').trim(); if(!prompt)throw Error('请先填写内容');
    return ai.chat({system:p.title?'根据原文只写一个不超过30字的中文标题，不加引号和解释。':'改写下面的原文，保留事实与原意，不新增信息。只输出正文。',prompt,maxTokens:p.title?100:4096});
  },
  'ai.storyboard'(p) {
    return ai.storyboard(p || {});
  },
  'ai.ideas'(p) { return ai.ideas(p || {}); },
  'ai.draft'(p) { return ai.draft(p || {}); },
  'mix.start'(p) { return mix.start(p || {}); },
  'mix.list'() { return mix.list(); },
  'mix.ffmpeg'() { return { path: mix.ffmpegPath() }; },

  // ---- 私信自动回复 ----
  'autoreply.get'(p) {
    const kind = p && p.kind === 'comment' ? 'comment' : 'dm';
    const sp = auto.KIND_SPECS[kind];
    const conf = auto.conf(kind);
    const done = (db[sp.doneKey] && typeof db[sp.doneKey] === 'object') ? db[sp.doneKey] : {};
    return { kind, conf, doneCount: Object.keys(done).length };
  },
  'autoreply.set'(p) {
    const o = p || {};
    const kind = o.kind === 'comment' ? 'comment' : 'dm';
    return auto.setConf(o.conf || o, kind);
  },
  'autoreply.reset'(p) { return auto.resetDone((p && p.kind) === 'comment' ? 'comment' : 'dm'); },
  'autoreply.match'(p) {
    const o = p || {};
    const kind = o.kind === 'comment' ? 'comment' : 'dm';
    const rules = Array.isArray(o.rules) && o.rules.length ? o.rules : auto.conf(kind).rules;
    const hit = auto.pickRule(o.text || '', rules);
    return { kind, hit: !!hit, keyword: hit ? hit.keyword : null, reply: hit ? auto.renderReply(hit, { author: o.author || '' }) : null };
  },
  'autoreply.run'(p) {
    const o = p || {};
    const kind = o.kind === 'comment' ? 'comment' : 'dm';
    return auto.runMany(kind, o.accountIds, { dryRun: o.dryRun, confirm: o.confirm === true, limit: o.limit, rules: o.rules });
  },
  // ---- 账号健康巡检 ----
  'health.check'(p) { return auto.patrol((p && p.accountIds) || null); },
  'patrol.get'() { return auto.patrolConf(); },
  'patrol.set'(p) { return auto.setPatrolMinutes(p && p.minutes); },
  'actions.patrol'() { return auto.patrol(null); },
  'checker.rules'() {
    const custom = (db.settings && db.settings.checker && db.settings.checker.custom) || [];
    return {
      custom,
      defaults: checker.RULES.map((r) => ({ category: r.category, level: r.level, count: r.words.length })),
    };
  },
  'checker.rules.set'(p) {
    const list = ((p && p.custom) || [])
      .slice(0, 300)
      .map((r) => ({
        word: String((r && r.word) || '').trim().slice(0, 30),
        level: (r && r.level) === 'mid' ? 'mid' : 'high',
        category: String((r && r.category) || '自定义').slice(0, 12),
      }))
      .filter((r) => r.word);
    db.settings.checker = Object.assign({}, db.settings.checker || {}, { custom: list });
    save();
    appendLog('info', '检查词库更新：自定义 ' + list.length + ' 个');
    return { custom: list };
  },
  'publish.healthcheck'(p) {
    return precheck.run(p || {});
  },

  async 'publish.healthcheckMulti'(p) {
    const o = p || {};
    const draftIds = Array.isArray(o.draftIds) ? o.draftIds : [];
    const accountIds = Array.isArray(o.accountIds) ? o.accountIds : [];
    const accounts = (db.accounts || []).filter((a) => accountIds.indexOf(a.id) >= 0);
    const list = [];
    for (const draftId of draftIds.slice(0, 30)) {
      const draft = (db.drafts || []).find((d) => d.id === draftId);
      if (!draft) {
        list.push({ draftId, title: draftId, ok: false, blocked: accounts.length, problems: [{ level: 'bad', text: '内容不存在了' }] });
        continue;
      }
      try {
        const r = await precheck.run({ draftId: draft.id, accountIds: accountIds, kind: o.kind || 'pub-video', checkProxy: !!o.checkProxy });
        list.push({ draftId, title: draft.title || draft.id, result: r });
      } catch (e) {
        list.push({ draftId, title: draft.title || draft.id, ok: false, problems: [{ level: 'warn', text: '体检出错：' + (e.message || e) }] });
      }
    }
    return { list, checkedAt: new Date().toISOString() };
  },
  async 'publish.multipost'(p) {
    const o = p || {};
    const src = (db.drafts || []).find((d) => d.id === o.draftId);
    if (!src) throw new Error('找不到这条内容');
    if(src.kind==='article')throw Error('文章请在发文页逐个确认');
    if(o.scheduledAt&&!(Date.parse(o.scheduledAt)>Date.now()))throw Error('请选择未来时间');
    const want = Array.isArray(o.platforms) ? [...new Set(o.platforms.map(String))] : [];
    if (!want.length) throw new Error('至少要选一个平台');
    const readyIds = new Set((db.accounts || []).filter((a) => {
      if (a.pauseUntil && Date.parse(a.pauseUntil) > Date.now()) return false;
      if (a.health && a.health.ok === false) return false;
      return true;
    }).map((a) => a.id));
    const selected=new Set(o.accountIds||[]);
    if(!selected.size) throw Error('请先勾选分发账号');
    receipts.assertNew([src.id],[...selected].filter(id=>want.includes(db.accounts.find(a=>a.id===id)?.platform)),o.scheduledAt);
    const per = o.perPlatform || {};
    const created = [];
    const skipped = [];
    const tasks=[],copies=[];
    const batch = skipReview.batch(selected,skipped);
    want.forEach((plat) => {
      const accs = (db.accounts || []).filter((a) => a.platform === plat && readyIds.has(a.id) && selected.has(a.id) && accountIsKept(a) && !platforms.get(plat).loginOnly).map((a) => a.id);
      const ov = per[plat] || {};
      const skip = reason => batch.skip(src,plat,reason,o.scheduledAt||null,ov);
      const gate = publishGate(plat,accs);
      if (!gate.ok) return skip(gate.reason);
      if (!accs.length) return skip('这个平台没有可发账号（未登录/暂停/掉线）');
      const mg = mediaGateForDraft(src,plat);
      if (mg.error || !mg.ok) return skip('素材校验没过：'+(mg.blockers[0]||'素材不达标'));
      batch.unavailable(src,plat,accs,o.scheduledAt||null,ov);
      const d = {
        id: nextId('d'),
        createdAt: new Date().toISOString(),
        kind: src.kind,
        title: String(ov.title || src.title || ''),
        body: String(ov.body || src.body || ''),
        tags: String(ov.tags || src.tags || ''),
        media: (src.media || []).map((m) => (typeof m === 'string' ? { path: m, name: path.basename(m), size: 0 } : { path: m.path, name: m.name, size: m.size })),
        multipostOf: src.id,
        platform: plat,
      };
      copies.push(d);
      const t = {
        id: nextId('tmx'),
        createdAt: new Date().toISOString(),
        draftId: d.id,
        title: String(d.title || src.title || ''),
        accountIds: accs, manualOnly:plat==='xhs'||!db.settings.autoClick,
        retries: o.retries != null ? Math.max(0, Math.min(5, Number(o.retries) || 0)) : undefined,
        status: 'pending',
        requestedAt:o.scheduledAt||null,scheduledAt: jitterScheduledAt(o.scheduledAt || null, (db.settings || {}).jitterSec),
        multipostOf: src.id,
        platform: plat,
        results: [],
      };
      tasks.push(t);
      created.push({ platform: plat, taskId: t.id, draftId: d.id, accounts: accs.length });
    });
    batch.schedule(tasks,copies);
    appendLog({ level: 'info', msg: '多平台分发：源内容「' + (src.title || src.id) + '」→ ' + (created.map((c) => c.platform).join('/') || '无') + (skipped.length ? '；跳过 ' + skipped.map((x) => x.platform).join('/') : '') });
    if (typeof global.__douyaEmit === 'function') global.__douyaEmit({ type: 'state' });
    if (o.runNow && !o.scheduledAt) {
      for (const c of created) {
        try { c.run = await scheduler.runTask(c.taskId); } catch (e) { c.error = String((e && e.message) || e); }
      }
    }
    return { ok: true, created, skipped };
  },
  'onboarding.get'() {
    const ob = (db.settings && db.settings.onboarding) || {};
    const accounts = db.accounts || [];
    const drafts = db.drafts || [];
    const tasks = db.tasks || [];
    const healthOk = accounts.some((a) => (a.health && a.health.ok === true));
    const hasTask = tasks.some((t) => t.status && t.status !== 'pending');
    const hasVerify = tasks.some((t) => (t.results || []).some((r) => r && r.verify));
    const steps = [
      { key: 'env', title: '环境自检全绿', desc: '浏览器内核、ffmpeg、数据目录可写、端口没被占', route: 'env', done: !!ob.envOk },
      { key: 'account', title: '加一个账号', desc: '账号页点「+ 添加账号」，选对平台', route: 'panel', done: accounts.length > 0 },
      { key: 'login', title: '把这个号登录上', desc: '点「登录」扫码，看到「登录正常」才算', route: 'panel', done: healthOk },
      { key: 'draft', title: '建一条内容', desc: '标题 + 正文 + 至少 1 个素材（可以先拿一条旧内容）', route: 'drafts', done: drafts.length > 0 },
      { key: 'precheck', title: '跑一次预检（不真发）', desc: '发布页「预检（不真发）」，确认能填到发布按钮前', route: 'pub-video', done: !!ob.precheckedAt },
      { key: 'publish', title: '跑一次发布（演练即可）', desc: '演练模式只把内容填好停下，你自己点发布', route: 'pub-video', done: hasTask },
      { key: 'verify', title: '回访核对一次', desc: '环境页点「核对到期的」（发布记录里也有逐条核对按钮），确认能找到那条作品', route: 'env', done: hasVerify },
    ];
    const doneCount = steps.filter((x) => x.done).length;
    const first = steps.filter((x) => !x.done)[0] || null;
    const tips = (db.settings && db.settings.onboardingTips) || {};
    return { steps, doneCount, total: steps.length, first: first ? first.route : null, dismissed: !!ob.dismissed, precheckedAt: ob.precheckedAt || null, tips };
  },
  'onboarding.tip'(p) {
    const key = String((p && p.key) || '').slice(0, 8);
    if (['t1', 't2', 't3'].indexOf(key) < 0) throw new Error('未知建议：' + key);
    db.settings = db.settings || {};
    const tips = db.settings.onboardingTips = db.settings.onboardingTips || {};
    const want = p && typeof p.done === 'boolean' ? p.done : !tips[key];
    if (want) tips[key] = true; else delete tips[key];
    save();
    const done = ['t1', 't2', 't3'].filter((k) => tips[k]).length;
    return { tips, done, total: 3 };
  },
  async 'onboarding.demo'() {
    const accs = db.accounts || [];
    const images = fs.readdirSync(UPLOAD_DIR)
      .filter((n) => /\.(png|jpe?g|webp|gif)$/i.test(n) && n !== 'diag')
      .map((n) => { const full = path.join(UPLOAD_DIR, n); const st = fs.statSync(full); return { path: full, name: n, size: st.size, mtime: st.mtimeMs }; })
      .sort((a, b) => b.mtime - a.mtime);
    if (!images.length) throw new Error('云盘里还没有图片素材：先去「云盘」点「上传素材」传一张，再回来点这个按钮');
    const acc = accs.find((a) => a.platform === 'demo') || accs[0];
    if (!acc) throw new Error('还没有账号：先去「多开面板」加一个号');
    const d = api['drafts.save']({
      kind: 'image',
      title: '引导演示：' + new Date().toLocaleString('zh-CN'),
      body: '这条内容是「开始使用」引导自动建的，用来验证「上传素材 → 填表 → 停在发布按钮前」这条链路。',
      tags: '引导演示',
      media: [{ path: images[0].path, name: images[0].name, size: images[0].size }],
    });
    const res = await api['publish.precheck']({ draftId: d.id, accountId: acc.id });
    appendLog({ level: 'info', msg: '引导演示：已建内容「' + d.title + '」并在「' + acc.name + '」上跑了一次预检' });
    if (typeof global.__douyaEmit === 'function') global.__douyaEmit({ type: 'state' });
    return { draftId: d.id, title: d.title, account: acc.name, result: res };
  },
  'onboarding.set'(p) {
    const o = p || {};
    db.settings.onboarding = Object.assign({}, db.settings.onboarding || {}, o);
    save();
    if (typeof global.__douyaEmit === 'function') global.__douyaEmit({ type: 'state' });
    return { ok: true };
  },
  'publish.precheck'(p) {
    const draftId = p && p.draftId;
    const accountId = p && p.accountId;
    if (!draftId) throw new Error('请选择内容');
    if (!accountId) throw new Error('请选择要预检的账号');
    const draft = db.drafts.find((d) => d.id === draftId);
    const account = db.accounts.find((a) => a.id === accountId);
    if (!draft) throw new Error('内容不存在');
    if (!account) throw new Error('账号不存在');
    const settings = Object.assign({}, db.settings || {}, {
      autoClick: false,
      precheckOnly: true,
      showBrowser: false,
    });
    const task = { id: nextId('p'), draftId: draft.id, accountIds: [account.id], status: 'precheck' };
    appendLog('info', '开始预检：' + draft.title + ' → ' + account.name);
    return publishOne(task, draft, account, settings).then((r) => {
      appendLog(r.ok ? 'info' : 'warn', '预检' + (r.ok ? '完成' : '失败') + '：' + (r.message || ''));
      db.settings.onboarding = Object.assign({}, db.settings.onboarding || {}, { precheckedAt: new Date().toISOString() });
      try { save(); } catch (e) {}
      return r;
    });
  },
  'templates.list'() {
    return templates.list();
  },
  'templates.save'(p) {
    const t = templates.save(p || {});
    appendLog({ level: 'info', msg: '保存内容模板：' + t.name });
    return t;
  },
  'templates.remove'(p) {
    const t = templates.remove(p && p.id);
    appendLog({ level: 'info', msg: '删除内容模板：' + t.name });
    return { id: t.id };
  },
  'templates.use'(p) {
    return templates.use(p && p.id);
  },
  'backup.files'() {
    const dir = DATA_DIR;
    let list = [];
    try {
      list = fs.readdirSync(dir).filter((n) => /\.json$/i.test(n) && /^(?:faleme|douya)-export/.test(n)).map((n) => {
        const full = path.join(dir, n);
        let size = 0;
        try { size = fs.statSync(full).size; } catch (e) { size = 0; }
        return { name: n, path: full, size };
      }).sort((a, b) => b.name.localeCompare(a.name));
    } catch (e) { list = []; }
    return list;
  },
  'backup.import'(p) {
    const r = backup.apply(p || {}, { dryRun: !!(p && p.dryRun), includeAiKey: false, keepProxy: false });
    if (!r.dryRun) {
      appendLog({ level: 'info', msg: '导入数据：' + path.basename(r.file) });
      global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks, drafts: db.drafts });
    }
    return r;
  },
  'faults.report'(p) {
    return faults.report(p || {});
  },
  'faults.classify'(p) {
    const c = faults.classify((p && p.message) || '');
    return { key: c.key, label: c.label, hint: c.hint, action: c.action };
  },
  async 'diag.cookies'(p) {
    const q = p || {};
    const a = db.accounts.find((x) => x.id === q.accountId);
    if (!a) throw new Error('账号不存在');
    const adapter = require('./platforms').get(a.platform) || {};
    const url = q.url || adapter.homeUrl || 'about:blank';
    const out = { accountId: a.id, platform: a.platform, url, title: '', cookieNames: [], hit: [], hasCookieKeys: adapter.cookieKeys || [], loginTextHit: false, error: null };
    const live = require('./live');
    try {
      const snap = await live.inspectAccountLogin(a.id);
      out.hit = snap.hit || [];
      out.saved = !!snap.saved;
      out.open = !!snap.open;
      out.profileDir = snap.profileDir || '';
      if (snap.url) out.url = snap.url;
      const page = (snap.open && live.pageOf) ? (live.pageOf(a.id) || null) : null;
      if (page) {
        try { out.title = (await page.title()) || ''; } catch (e) {}
      }
    } catch (e) { out.error = e.message || String(e); }
    appendLog({ level: (out.hit.length || out.saved) ? 'info' : 'warn', msg: '登录体检：' + a.name + ' · ' + (out.saved ? '已保存' : '未保存') + ' · 本次命中 ' + out.hit.length + ' 项' });
    return out;
  },
  'diag.classify'(p) {
    // 自检用：给一个错误文案，看它会不会被自动重试
    const msg = String((p && p.message) || '');
    const retryable = scheduler.isRetryableMessage(msg);
    return { message: msg, retryable, policy: Object.assign({ maxAttempts: 2, backoffSec: 3, retryableOnly: true }, (db.settings && db.settings.retry) || {}) };
  },
  'verify.get'() {
    return { conf: verify.conf(), missing: verify.missingList() };
  },
  'verify.set'(p) {
    return verify.setConf(p || {});
  },
  'verify.runNow'(p) {
    return verify.runNow(p || {});
  },
  'health.export'(p) {
    const r = healthcsv.exportCsv(p || {});
    return r;
  },
  'health.report'(p) {
    return health.report(p || {});
  },
  'accounts.health'(p) {
    const o = p || {};
    const ids = Array.isArray(o.accountIds) && o.accountIds.length ? o.accountIds : null;
    const policy = (db.settings && db.settings.retryPolicy) || {};
    const now = Date.now();
    const items = (db.accounts || []).filter((a) => !ids || ids.indexOf(a.id) >= 0).map((a) => {
      const paused = a.pauseUntil && Date.parse(a.pauseUntil) > now;
      const loginOk = !a.loginRequired && !a.identityMismatch && (a.loginState === 'ok' || (a.health && a.health.ok) || a.platform === 'demo');
      const failStreak = Number(a.failStreak) || 0;
      const threshold = Number(policy.pauseAfterFailures) || 3;
      let level = 'ok';
      let text = '可发';
      if (paused) { level = 'bad'; const d = new Date(a.pauseUntil); const pad = (n) => (n < 10 ? '0' + n : String(n)); text = '暂停中 · ' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' 恢复'; }
      else if (a.identityMismatch) { level = 'bad'; text = '登录账号不一致，请重新核对'; }
      else if (a.loginRequired) { level = 'bad'; text = '需要重新登录'; }
      else if (!loginOk) { level = 'bad'; text = '掉线，需要扫码'; }
      else if (failStreak >= threshold) { level = 'bad'; text = '连败 ' + failStreak + ' 次'; }
      else if (failStreak > 0) { level = 'warn'; text = '连败 ' + failStreak + '/' + threshold; }
      return { id: a.id, name: a.name, platform: a.platform, level, text, ready: level !== 'bad', loginOk: !!loginOk, paused: !!paused, failStreak, pausedUntil: a.pauseUntil || null, checkCount: Number(a.checkCount) || 0, checkFail: Number(a.checkFail) || 0, lastBlockReason: a.lastBlockReason || '' };
    });
    return { items, ready: items.filter((x) => x.ready).length, total: items.length, at: new Date().toISOString() };
  },
  'verify.stats'() {
    return verify.stats();
  },
  'verify.review.list'(p) {
    return verify.reviewList(p || {});
  },
  'verify.review.batch'(p) {
    const o = p || {};
    return verify.reviewBatch({ items: o.items, action: o.action });
  },
  'verify.review.act'(p) {
    const o = p || {};
    return verify.review({ taskId: o.taskId, accountId: o.accountId, action: o.action, note: o.note });
  },
  'verify.task'(p) {
    const t = (db.tasks || []).find((x) => x.id === (p && p.id));
    if (!t) throw new Error('任务不存在：' + (p && p.id));
    return { id: t.id, summary: verify.summary(t), results: (t.results || []).map((r) => ({ accountId: r.accountId, state: r.state, verify: r.verify || null, exhausted: !!r.verifyExhausted })) };
  },
  'pack.estimate'(p) {
    return pack.estimate(p || {});
  },
  'pack.list'() {
    return pack.list();
  },
  'pack.create'(p) {
    const r = pack.create(p || {});
    appendLog({ level: 'info', msg: '整目录备份：' + r.name + '（' + Math.round(r.size / 1024) + ' KB，' + r.ms + ' ms）' });
    return r;
  },
  'pack.inspect'(p) {
    return pack.inspect(p && p.path);
  },
  'pack.restore'(p) {
    const r = pack.restore(p || {});
    if (!r.dryRun) {
      appendLog({ level: 'info', msg: '从备份恢复：' + r.info.name });
    }
    return r;
  },
  'groups.list'() {
    return groups.list();
  },
  'groups.add'(p) {
    const r = groups.add((p && p.names) || []);
    appendLog({ level: 'info', msg: '新增分组：' + ((p && p.names) || []).join('、') });
    return r;
  },
  'groups.remove'(p) {
    const r = groups.remove(p && p.name);
    appendLog({ level: 'info', msg: '删除分组：' + (p && p.name) });
    return r;
  },
  'groups.rename'(p) {
    const r = groups.rename(p && p.from, p && p.to);
    appendLog({ level: 'info', msg: '分组改名：' + (p && p.from) + ' → ' + (p && p.to) });
    return r;
  },
  'accounts.groups'(p) {
    const r = groups.setAccountGroups(p && p.id, (p && p.groups) || []);
    const acc = (db.accounts || []).find((x) => x.id === r.id);
    appendLog({ level: 'info', msg: '账号 <' + (acc ? acc.name : r.id) + '> 分组设置为 ' + (r.groups.length ? r.groups.join('、') : '（无）') });
    return r;
  },
  'content.check'(p) {
    const o = p || {};
    const text = [o.title, o.body].filter(Boolean).join('\n');
    const custom = (db.settings && db.settings.checker && db.settings.checker.custom) || [];
    const res = checker.scan(text, custom);
    res.html = o.highlight ? checker.highlight(text, res.hits) : null;
    return res;
  },
  'autofetch.get'() { return autofetch.conf(); },
  'autofetch.set'(p) { return autofetch.setConf(p || {}); },
  'autofetch.runNow'(p) { return autofetch.run({ manual: true }); },
  'stats.history'(p) {
    const o = p || {};
    const list = history.series(o.accountId, o.days || 30);
    return { list, delta: o.accountId ? history.delta(list,o.accountId,o.days||30) : null };
  },
  'report.weekly'() { return history.weekly(); },
  'report.export'() {
    const r = history.exportWeekly();
    appendLog({ level: 'info', msg: '已导出周报：' + r.file });
    return r;
  },
  'notify.list'() { return notify.list(); },
  'notify.read'(p) { return notify.markRead(p || {}); },
  'notify.dismiss'(p) { return notify.dismiss(p || {}); },
  'health.list'() {
    const items = db.accounts.map((a) => ({
      id: a.id, name: a.name, platform: a.platform,
      health: a.health || null, lastCheckAt: a.lastCheckAt || null,
      loginState: a.loginRequired ? 'expired' : a.loginState, loginRequired: !!a.loginRequired,
      avatar:a.avatar, groups:a.groups, stats:a.stats,
      identityMismatch: !!a.identityMismatch, loginNickname: a.loginNickname || '',
      identityUnverified: !!a.identityUnverified,
    }));
    return { items, at: new Date().toISOString() };
  },
  'drafts.list'() {
    return db.drafts.map((d) => Object.assign({}, d, {
      media: (d.media || []).map((m) => (typeof m === 'string'
        ? { path: m, name: path.basename(m), size: 0 }
        : { path: m && m.path, name: (m && m.name) || path.basename(String((m && m.path) || '')), size: (m && m.size) || 0 })),
    }));
  },
    'uploads.rename'(p) {
    const name = p && p.name;
    const raw = String((p && p.newName) || '').trim();
    if (!name) throw new Error('没说要改哪个素材');
    if (!raw) throw new Error('新文件名不能为空');
    const safe = raw.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
    const from = path.join(UPLOAD_DIR, path.basename(name));
    if (!fs.existsSync(from)) throw new Error('文件不存在：' + name);
    let to = path.join(UPLOAD_DIR, safe);
    if (to === from) return { ok: true, name: safe, renamed: 0, drafts: 0, templates: 0 };
    if (fs.existsSync(to)) throw new Error('同名文件已存在：' + safe);
    fs.renameSync(from, to);
    let drafts = 0;
    let templates = 0;
    const oldBase = path.basename(name);
    function retag(list, cb) {
      let n = 0;
      for (const it of list || []) {
        if (!Array.isArray(it.media)) continue;
        let hit = false;
        it.media = it.media.map((m) => {
          const base = typeof m === 'string' ? path.basename(m) : path.basename((m && m.path) || '');
          if (base !== oldBase) return m;
          hit = true;
          if (typeof m === 'string') return to;
          return Object.assign({}, m, { path: to, name: safe });
        });
        if (hit) { n++; if (cb) cb(it); }
      }
      return n;
    }
    drafts = retag(db.drafts, (d) => { if (d.updatedAt) d.updatedAt = new Date().toISOString(); });
    templates = retag(db.templates);
    save();
    appendLog({ level: 'info', msg: '素材改名：' + oldBase + ' → ' + safe + '（更新 ' + drafts + ' 个内容 / ' + templates + ' 个模板）' });
    global.__douyaEmit({ type: 'state' });
    return { ok: true, name: safe, drafts, templates };
  },

  'cleanup.preview'() {
    // 只挑「看着像测试/演示」的东西，列清单给人确认，不自动删
    const WORDS = ["闸门","演示","体检","置灰","一键处理","原因演示","直接调用","健康告警","策略演示","链演示","组测","测试","时限校验","标签字符串修复","全网最低价","内部测试","一次性","MP","r6","exe","[fail]","API 自测","重试"];
    const reasonOf = (title) => {
      const t = String(title || '');
      if (!t) return '无标题';
      for (const w of WORDS) if (t.indexOf(w) >= 0) return '命中「' + w + '」';
      return '';
    };
    const drafts = (db.drafts || []).map((d) => ({
      id: d.id, title: d.title || '(无标题)', kind: d.kind || 'video', at: d.updatedAt || d.createdAt || '',
      reason: reasonOf(d.title),
      linkedTasks: (db.tasks || []).filter((t) => t.draftId === d.id || (t.draftIds || []).indexOf(d.id) >= 0).length,
    }));
    const hitDrafts = drafts.filter((d) => d.reason);
    const hitIds = hitDrafts.map((d) => d.id);
    const tasks = (db.tasks || []).map((t) => {
      const d = (db.drafts || []).find((x) => x.id === (t.draftId || (t.draftIds || [])[0]));
      const title = (d && d.title) || '(内容已删除)';
      const reason = reasonOf(title) || (d && hitIds.indexOf(d.id) >= 0 ? '所属内容命中' : '');
      return { id: t.id, title, status: t.status, at: t.createdAt || '', reason };
    });
    const hitTasks = tasks.filter((t) => t.reason);
    return {
      drafts: hitDrafts,
      tasks: hitTasks,
      totals: { drafts: (db.drafts || []).length, tasks: (db.tasks || []).length, draftsHit: hitDrafts.length, tasksHit: hitTasks.length },
      note: '只清理你勾选的条目。勾选「一并删掉关联任务」会同时清理对应任务。清理后仍保留本机防重摘要，防止相同图文误发。',
    };
  },
  'cleanup.apply'(p) {
    const o = p || {};
    const dids = (o.draftIds || []).filter(Boolean);
    const tids = (o.taskIds || []).filter(Boolean);
    if (!dids.length && !tids.length) throw new Error('没有勾选要清理的条目');
    if(db.tasks.some(t=>(t.status==='running'&&(tids.includes(t.id)||dids.includes(t.draftId)))||(dids.includes(t.draftId)&&!o.withTasks&&!tids.includes(t.id)&&(t.articleEmbed||t.status==='pending'))))throw Error('选中的内容仍在使用，请保留原稿');
    const beforeD = (db.drafts || []).length;
    const beforeT = (db.tasks || []).length;
    const removing=db.tasks.filter(t=>tids.includes(t.id) || (o.withTasks &&
      (dids.includes(t.draftId)||(t.draftIds||[]).some(id=>dids.includes(id)))));
    receipts.remove(removing,dids);
    appendLog({ level: 'info', msg: '清理测试数据：草稿 ' + (beforeD - db.drafts.length) + ' 条，任务 ' + (beforeT - db.tasks.length) + ' 条' });
    global.__douyaEmit({ type: 'state' });
    return { removedDrafts: beforeD - db.drafts.length, removedTasks: beforeT - db.tasks.length };
  },
  'uploads.orphans'() {
    const items = orphansList();
    return { items, total: items.length, bytes: items.reduce((n, f) => n + (f.size || 0), 0) };
  },

  'uploads.cleanOrphans'(p) {
    let list = orphansList();
    if (p && Array.isArray(p.names) && p.names.length) {
      const want = new Set(p.names.map((x) => path.basename(x)));
      list = list.filter((f) => want.has(f.name));
    }
    let removed = 0;
    let freed = 0;
    for (const f of list) {
      try { fs.unlinkSync(f.path); removed++; freed += f.size || 0; } catch (e) { /* ignore */ }
    }
    if (removed) { appendLog({ level: 'info', msg: '清理未引用素材：删除 ' + removed + ' 个，释放 ' + freed + ' 字节' }); global.__douyaEmit({ type: 'state' }); }
    return { removed, freed };
  },
  'uploads.usage'(p) {
    const name = path.basename(String((p && p.name) || ''));
    const base = (m) => path.basename(typeof m === 'string' ? m : ((m && m.path) || ''));
    const drafts = (db.drafts || []).filter((d) => (d.media || []).some((m) => base(m) === name)).map((d) => ({ id: d.id, title: d.title, kind: d.kind }));
    const templates = (db.templates || []).filter((t) => (t.media || []).some((m) => base(m) === name)).map((t) => ({ id: t.id, name: t.name, kind: t.kind }));
    return { name, drafts, templates, total: drafts.length + templates.length };
  },
  'media.limits'() {
    return { defaults: limits.DEFAULT, custom: (db.settings && db.settings.limits) || {} };
  },
  'media.limits.set'(p) {
    const pl = (p && p.platform) || '';
    if (!limits.DEFAULT[pl]) throw new Error('不认识的平台：' + pl);
    const cur = Object.assign({}, ((db.settings && db.settings.limits) || {})[pl] || {});
    ['videoMaxSec', 'videoMaxCount', 'imgMaxCount'].forEach((k) => {
      if (p[k] != null) {
        const n = Number(p[k]);
        if (!Number.isFinite(n) || n <= 0) throw new Error(k + ' 要填正整数');
        cur[k] = Math.round(n);
      }
    });
    db.settings.limits = Object.assign({}, db.settings.limits || {});
    db.settings.limits[pl] = cur;
    save();
    appendLog({ level: 'info', msg: '素材限制改：' + pl + ' → ' + JSON.stringify(cur) });
    return { platform: pl, limits: limits.limitsFor({ db }, pl) };
  },
  'media.check'(p) {
    const o = p || {};
    const draft = db.drafts.find((d) => d.id === o.draftId);
    if (!draft) throw new Error('内容不存在');
    const platform = o.platform || limits.platformOf({ db }, o.accountId);
    const limit = limits.limitsFor({ db }, platform);
    const items = (draft.media || []).map((m) => {
      const name = typeof m === 'string' ? path.basename(m) : m.name;
      const full = path.join(UPLOAD_DIR, name);
      const sz = /\.(mp4|mov|m4v|webm)$/i.test(name) ? probeVideo(full) : imageSize(full);
      return { name, duration: sz && sz.duration, size: (sz && sz.size) || 0 };
    });
    const r = limits.check(draft.kind || o.kind || 'video', limit, items);
    return { platform, limit, items, ok: r.ok, blockers: r.blockers, warns: r.warns };
  },
  'uploads.sizes'() {
    return readMediaIndex();
  },

  'uploads.tags'() {
    const map = (db.uploadTags && typeof db.uploadTags === 'object') ? db.uploadTags : {};
    const all = [];
    Object.keys(map).forEach((k) => (map[k] || []).forEach((t) => { if (all.indexOf(t) < 0) all.push(t); }));
    return { map, all: all.sort((a, b) => String(a).localeCompare(String(b), 'zh')) };
  },
  'uploads.tag'(p) {
    if (!p || !p.name) throw new Error('没有指定素材');
    const name = path.basename(String(p.name));
    const list = (Array.isArray(p.tags) ? p.tags : String(p.tags || '').split(/[,，\s]+/))
      .map((t) => String(t).trim().slice(0, 16))
      .filter(Boolean)
      .filter((t, idx, arr) => arr.indexOf(t) === idx)
      .slice(0, 8);
    if (!db.uploadTags || typeof db.uploadTags !== 'object') db.uploadTags = {};
    if (list.length) db.uploadTags[name] = list;
    else delete db.uploadTags[name];
    save();
    appendLog({ level: 'info', msg: '素材打标签：' + name + ' → ' + (list.join('、') || '（清空）') });
    if (typeof global.__douyaEmit === 'function') global.__douyaEmit({ type: 'state', at: new Date().toISOString() });
    return { ok: true, name, tags: list };
  },
  'uploads.remove'(p) {
      const names = (p && p.names) || [];
      if (!Array.isArray(names) || !names.length) throw new Error('没有选中素材');
      if (!p || !p.force) {
        const used = names.map((n) => uploadUsage(n)).filter((u) => u.total > 0);
        if (used.length) {
          const detail = used.map((u) => u.name + '（' + u.drafts.length + ' 个内容 / ' + u.templates.length + ' 个模板）').join('；');
          throw new Error('有 ' + used.length + ' 个素材还被引用着：' + detail + '（继续删会让那些内容缺图）');
        }
      }
      let removed = 0; let freed = 0;
      for (const n of names) {
        const safe = path.basename(String(n));
        if (!safe || safe === 'diag') continue;
        const full = path.join(UPLOAD_DIR, safe);
        if (path.dirname(full) !== UPLOAD_DIR) continue;
        try { const st = fs.statSync(full); if (!st.isFile()) continue; freed += st.size; fs.unlinkSync(full); removed++; }
        catch (e) { /* 文件可能已经被删 */ }
      }
      appendLog({ level: 'info', msg: '删除素材 ' + removed + ' 个，释放 ' + Math.round(freed / 1024) + ' KB', scope: 'cloud' });
      return { removed, freed };
    },
  'proxy.pool.list'(){return []},
  'diag.stats'() {
    const dir = path.join(UPLOAD_DIR, 'diag');
    let files = [];
    let bytes = 0;
    try {
      files = fs.readdirSync(dir).map((n) => {
        const full = path.join(dir, n);
        let st = { size: 0, mtime: new Date(0) };
        try { st = fs.statSync(full); } catch (e) {}
        bytes += st.size;
        return { name: n, size: st.size, mtime: st.mtime.toISOString() };
      });
    } catch (e) { /* 没有就是空 */ }
    files.sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
    return { dir, count: files.length, bytes, files: files.slice(0, 50) };
  },
  'diag.clear'() {
    const dir = path.join(UPLOAD_DIR, 'diag');
    let removed = 0;
    let freed = 0;
    try {
      for (const n of fs.readdirSync(dir)) {
        const full = path.join(dir, n);
        try {
          const st = fs.statSync(full);
          if (!st.isFile()) continue;
          fs.unlinkSync(full);
          removed++;
          freed += st.size;
        } catch (e) { /* 跳过 */ }
      }
    } catch (e) { /* 目录不存在 */ }
    appendLog({ level: 'info', msg: '清理失败归档：' + removed + ' 个文件，释放 ' + freed + ' 字节' });
    return { removed, freed };
  },
  'export.data'() {
    const file = path.join(DATA_DIR, 'faleme-export-' + Date.now() + '.json');
    const snap = { version: VERSION, exportedAt: new Date().toISOString(), accounts: db.accounts, drafts: db.drafts, tasks: db.tasks, templates: db.templates || [], mixJobs: (db.mixJobs || []).slice(0, 20), statsHistory: (db.statsHistory || []).slice(-500), settings: Object.assign({}, db.settings) };
    snap.imageDeliveryHistory=[...receipts.history.read()];
    fs.writeFileSync(file, JSON.stringify({ exportedAt: snap.exportedAt, version: snap.version, data: require('./portable').portable(snap) }, null, 1), {encoding:'utf8',flag:'wx',mode:0o600});
    return { path: file };
  },
  'support.export'() {
    const {items}=api['doctor.check']();
    const report={version:VERSION, platform:process.platform, arch:process.arch, at:new Date().toISOString(),
      checks:items.map(i=>({name:i.key,ok:i.ok})), accounts:db.accounts.length,
      queued:db.tasks.filter(t=>t.status==='pending').length,
      waiting:db.tasks.filter(t=>t.status==='manual'||t.results?.some(r=>['manual','unknown'].includes(r.state))).length};
    const file=path.join(DATA_DIR,'faleme-support-'+Date.now()+'.json');
    fs.writeFileSync(file,JSON.stringify(report,null,2),{flag:'wx',mode:0o600});
    return {path:file};
  },
  'doctor.check'() {
      const items = [];
      const push = (key, label, ok, detail, hint) => items.push({ key, label, ok: !!ok, detail: detail || '', hint: ok ? '' : (hint || '') });
      // 数据目录可写
      let dataOk = false; let dataDetail = '';
      try {
        const probe = path.join(DATA_DIR, '.write-probe');
        fs.writeFileSync(probe, '1'); fs.unlinkSync(probe);
        dataOk = true; dataDetail = DATA_DIR;
      } catch (e) { dataDetail = e.message; }
      push('data', '数据目录可写', dataOk, dataDetail, '请检查本机数据目录的写入权限和可用空间。');
      // 浏览器
      const exe = findChrome(db.settings && db.settings.chromePath);
      let ver = '';
      try { ver = exe ? chromeVersion(exe) : ''; } catch (e) { ver = ''; }
      push('chrome', '浏览器内核', !!exe, exe ? exe + (ver ? ' · ' + ver : '') : '没找到 Chrome / Edge', '装一个 Chrome，或在「环境」里填浏览器路径');
      // ffmpeg
      const ff = mix.ffmpegPath();
      push('ffmpeg', '混剪 ffmpeg', !!ff, ff || '没找到', '装 ffmpeg 并加到 PATH，或在「环境 → 混剪」里填路径');
      // 档案目录
      let profOk = false; let profDetail = '';
      try { const probe = path.join(PROFILE_DIR, '.write-probe'); fs.writeFileSync(probe, '1'); fs.unlinkSync(probe); profOk = true; profDetail = PROFILE_DIR; }
      catch (e) { profDetail = e.message; }
      push('profiles', '账号档案目录可写', profOk, profDetail, '脚本/受限账户启动时会没有写权限，改用正常双击启动');
      // 端口
      push('port', '本地服务端口', !!server && server.listening, '127.0.0.1:' + PORT, '端口被占用时会自动顺延，如仍失败请重启程序');
      // 素材目录
      let upOk = false;
      try { const probe = path.join(UPLOAD_DIR, '.write-probe'); fs.writeFileSync(probe, '1'); fs.unlinkSync(probe); upOk = true; } catch (e) { upOk = false; }
      push('uploads', '素材目录可写', upOk, UPLOAD_DIR, '检查磁盘空间与目录权限');
      return { ok: items.every((i) => i.ok), items };
    },
  'stats.consistency'() {
    const now = Date.now();
    const from = new Date(now - 30 * 864e5).toISOString();
    const to = new Date(now + 90 * 864e5).toISOString();
    const fromT = new Date(from).getTime();
    const toT = new Date(to).getTime();
    let openSkips = 0; let allSkips = 0;
    (db.multipostSkips || []).forEach((sk) => {
      const when = new Date(sk.targetAt || sk.at).getTime();
      if (!(when >= fromT && when <= toT)) return;
      allSkips += 1;
      if (String(sk.status || 'open') === 'open') openSkips += 1;
    });
    let pendingVerify = 0;
    try { pendingVerify = (verify.reviewList({ onlyPending: true }).items || []).length; } catch (e) { pendingVerify = -1; }
    let unread = 0;
    try { unread = (notify.list() || {}).unread || 0; } catch (e) { unread = -1; }
    const sidebarDot = pendingVerify + openSkips;
    return { openSkips, allSkips, pendingVerify, unread, sidebarDot, at: new Date(now).toISOString() };
  },
  'uploads.list'() {
    let names = [];
    try { names = fs.readdirSync(UPLOAD_DIR).filter((n) => n !== 'diag' && !n.startsWith('.')); } catch (e) { names = []; }
    return names.map((n) => {
      const full = path.join(UPLOAD_DIR, n);
      let st = { size: 0, mtime: null };
      try { const s = fs.statSync(full); if (!s.isFile()) return null; st = { size: s.size, mtime: s.mtime.toISOString() }; } catch (e) { return null; }
      return { name: n, path: full, size: st.size, mtime: st.mtime };
    }).filter(Boolean).sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
  },
  'drafts.save'(p) {
    const d = p && p.draft ? p.draft : p;
    if (!d) throw new Error('缺少内容数据');
    if (d.kind==='article' && !Array.isArray(d.media)) d.media=[];
    if (!Array.isArray(d.media) || (!d.media.length && d.kind!=='article')) throw new Error('至少选择一个图片或视频文件');
    // 素材统一存成 { path, name, size }：老的字符串也能兼容
    const normMedia = d.media.map((f) => {
      const pth = typeof f === 'string' ? f : (f && f.path);
      if (!pth) throw new Error('素材路径不合法');
      if (!fs.existsSync(pth)) throw new Error('文件不存在：' + pth);
      let size = typeof f === 'object' && f && f.size ? f.size : 0;
      if (!size) { try { size = fs.statSync(pth).size; } catch (e) { size = 0; } }
      return { path: pth, name: (typeof f === 'object' && f && f.name) || path.basename(pth), size };
    });
    // 先在副本上改稿。已有任务引用的稿件保留原文，编辑结果另存一份。
    const before = db.drafts;
    const linked = d.id && db.tasks.some(t=>t.draftId===d.id || (Array.isArray(t.draftIds) && t.draftIds.includes(d.id)));
    const index = d.id && !linked ? before.findIndex(x=>x.id===d.id) : -1;
    const target = index < 0 ? { id: nextId('d'), createdAt: new Date().toISOString() } : { ...before[index] };
    // 内容类型必须落库：以前不存 kind，草稿一律被当成「视频」，发图片/文章会被
    // 视频规则拦下（「视频发布要至少一个视频文件」），这是发不出去的真 bug。
    if (['video', 'image', 'article'].indexOf(d.kind) >= 0) target.kind = d.kind;
    else if (!target.kind) target.kind = 'video';
    target.title = String(d.title || '').slice(0, 120);
    target.body = String(d.body || '');
    target.cover = d.cover || '';
    target.tags = Array.isArray(d.tags) ? d.tags.slice() : String(d.tags || '').split(/[,\s，]+/).filter(Boolean);
    target.media = normMedia;
    target.updatedAt = new Date().toISOString();
    // “存为模板”与草稿共用同一份数据文件，不能分两次落盘。
    const priorTemplates = db.templates;
    let template;
    if (d.saveAsTemplate) {
      const name = String(d.templateName || target.title || '未命名模板').trim().slice(0, 40);
      if (!name) throw Error('模板要有名字');
      template = {
        id: nextId('tpl'), createdAt: target.updatedAt, updatedAt: target.updatedAt,
        name, kind: target.kind, title: target.title, body: target.body,
        tags: String(target.tags).slice(0, 200), media: normMedia.map(m=>({...m})), platforms: [],
        groups: (Array.isArray(d.groups) ? d.groups : []).map(g=>String(g || '').trim()).filter(Boolean).slice(0, 10),
      };
      db.templates = [...(priorTemplates || []), template];
    }
    db.drafts = before.slice();
    db.drafts[index < 0 ? before.length : index] = target;
    try { if (save(true) === false) throw Error('草稿未保存，请检查可用空间及目录权限后重试'); } catch (error) {
      db.drafts = before;
      if (template) {
        if (priorTemplates === undefined) delete db.templates;
        else db.templates = priorTemplates;
      }
      throw error;
    }
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks, drafts: db.drafts });
    if (template) appendLog({ level: 'info', msg: '已存为内容模板：' + template.name });
    return target;
  },
  'drafts.remove'(p) {
    const i = db.drafts.findIndex((x) => x.id === (p && p.id));
    if (i < 0) throw new Error('内容不存在');
    if(db.tasks.some(t=>t.draftId===p.id && (t.articleEmbed||['pending','running'].includes(t.status))))throw Error('任务仍引用此内容，保留原稿以便继续或核对');
    receipts.history.remember(db);
    db.drafts.splice(i, 1);
    save();
    return { ok: true };
  },
  'article.editorGet'() {
    const file = path.join(DATA_DIR, 'article-editor.json');
    if (!fs.existsSync(file)) return { title: '', body: '' };
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      return { title: String((j && j.title) || '').slice(0, 30), body: String((j && j.body) || '') };
    } catch (e) {
      return { title: '', body: '' };
    }
  },
  'article.editorPut'(p) {
    const file = path.join(DATA_DIR, 'article-editor.json');
    const title = String((p && p.title) || '').slice(0, 30);
    const body = String((p && p.body) || '').slice(0, 200000);
    if (!title && !body) {
      try { fs.unlinkSync(file); } catch (e) {}
      return { ok: true };
    }
    fs.writeFileSync(file, JSON.stringify({ title: title, body: body, updatedAt: new Date().toISOString() }), 'utf8');
    return { ok: true };
  },

  // 多开面板：一次启动 / 关闭全部会话（串行，最多同时 8 个）
  async 'live.startAll'(p) {
    const ids = (p && Array.isArray(p.ids) && p.ids.length) ? p.ids : db.accounts.map((a) => a.id);
    const done = [];
    const failed = [];
    for (const id of ids.slice(0, 8)) {
      try { await live.start(id); done.push(id); } catch (e) { failed.push({ id, error: (e && e.message) || String(e) }); }
    }
    appendLog({ level: failed.length ? 'warn' : 'info', msg: '批量启动会话：成功 ' + done.length + '，失败 ' + failed.length });
    return { ok: true, done, failed, doneCount: done.length, failedCount: failed.length };
  },
  async 'live.stopAll'() {
    const before = live.list().length;
    await live.stopAll();
    appendLog({ level: 'info', msg: '关闭全部会话：' + before + ' 个' });
    return { ok: true, stopped: before };
  },  // 账号暂停/恢复
  'accounts.pause'(p) {
    const a = db.accounts.find((x) => x.id === (p && p.id));
    if (!a) throw new Error('账号不存在');
    if (p && p.resume) { delete a.pauseUntil; a.failStreak = 0; }
    else { const mins = Math.max(1, Math.min(1440, Number(p && p.minutes) || 30)); a.pauseUntil = new Date(Date.now() + mins * 60000).toISOString(); }
    save();
    appendLog({ level: 'info', msg: '账号 ' + a.name + (p && p.resume ? ' 已恢复发布' : ' 暂停发布到 ' + a.pauseUntil) });
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
    return a;
  },
  'tasks.list'() { const {records,withArchive}=require('./release');let view=db;try{view=withArchive(db,DATA_DIR)}catch(e){console.warn('历史回执无法载入')}return [...records(view),...db.tasks.map(receipts.withActions)]; },
  'tasks.requeueFailed'(p) { return receipts.requeue(p || {}); },
  'tasks.previewImage'(p) {
    return p?.skipId ? skipReview.preview(p) : imageConfirmation.preview(p);
  },
  'tasks.cancelImagePreview': imageConfirmation.cancel,
  'tasks.create': imageConfirmation.protect(function enqueueTask(p,confirmation) {
    const draftId = p && p.draftId;
    const accountIds = (p && p.accountIds) || [];
    if (!draftId) throw new Error('请选择内容');
    if(p.scheduledAt&&!(Date.parse(p.scheduledAt)>Date.now()))throw Error('请选择未来时间');
    if (!accountIds.length) throw new Error('请选择至少一个账号');
    const source=db.drafts.find(d=>d.id===draftId);
    if(!source||source.kind==='article')throw Error('请选择有效的图文或视频草稿');
    if(new Set(accountIds).size!==accountIds.length || accountIds.some(id=>{const a=db.accounts.find(v=>v.id===id);return !accountIsKept(a)||platforms.get(a.platform).loginOnly||Date.parse(a.pauseUntil)>Date.now()||a.health?.ok===false;}))throw Error('存在不可用或重复的发布账号');
    receipts.assertNew([draftId],accountIds,p.scheduledAt);
    assertPublishPace(accountIds);
    const _dTitle = (((db.drafts || []).find((d) => d.id === draftId)) || {}).title || '';
    const task = {
      id: nextId('t'),
      draftId,
      title: String(_dTitle),
      manualOnly:!db.settings.autoClick||db.accounts.some(a=>accountIds.includes(a.id)&&a.platform==='xhs'),
      accountIds,
      scheduledAt: p.scheduledAt || null,
      retries: (p && p.retries != null) ? Math.max(0, Math.min(5, Number(p.retries) || 0)) : undefined,
      risk: (p && p.risk) || null,
      precheck: (p && p.precheck) || null,
      status: 'pending',
      createdAt: new Date().toISOString(),
      results: []
    };
    if(confirmation)require('./delivery-check').expectImage(task,confirmation);
    receipts.schedule([task]);
    appendLog({ level: 'info', msg: '新建任务 ' + task.id + '（' + accountIds.length + ' 个账号）', taskId: task.id });
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
    return task;
  }),
  // 批量排期：多套内容 × 多账号，按间隔错峰建任务
  // 发布时间建议（按平台给几个常用发布时段，本地计算、不联网）
  async 'schedule.suggest'(p) {
    const adv = require('./advice');
    const platform = (p && p.platform) || '';
    const kind = (p && p.kind) || 'video';
    const custom = adv.customOf(db.settings, platform);
    const base = { platform, kind, custom: !!custom, best: adv.bestHours(platform, 3, kind, custom), slots: adv.slots(platform, kind, 4, custom) };
    // 有实测数据时，用真实成功率覆盖经验表（只在样本够时生效）
    try {
      if ((p && p.learn) !== false) {
        const rep = require('./health').report({ days: 30 });
        const learnMin = Math.max(2, Math.min(100, Number((db.settings.scheduleLearn && db.settings.scheduleLearn.minSamples) || 6)));
        const byPlat = (rep.byHourPlatform || {})[platform];
        const lr = adv.learn(byPlat || rep.byHour || [], { minSamples: learnMin, platform });
        base.learned = lr.learned;
        base.learnNote = lr.reason;
        base.learnSamples = lr.samples;
        base.learnWeak = !!lr.weak;
        base.learnScope = lr.scope || null;
        if (lr.learned && !lr.weak && lr.best && lr.best.length) {
          base.best = lr.best.concat(base.best).slice(0, 3);
          // 实测最优时段也放进「现在可点」的那排里（今天的还没过就放今天）
          const hh = Number(String(lr.best[0].hhmm).slice(0, 2));
          const now = new Date();
          const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, 0, 0, 0);
          if (t.getTime() <= now.getTime()) t.setDate(t.getDate() + 1);
          const lx = { at: adv.localISO(t), hhmm: adv.localHM(t), local: adv.localHM(t), label: '实测最优·' + lr.best[0].label, weight: 9 };
          base.slots = [lx].concat(base.slots).slice(0, 4);
        }
        if (lr.worst && lr.worst.length) base.avoid = lr.worst;
      }
    } catch (e) { base.learned = false; base.learnNote = '实测数据不可用：' + e.message; }
    return base;
  },
  // 自定义时段：读/写某个平台的偏好时间
  'schedule.learn.get'() {
    const c = db.settings.scheduleLearn || {};
    return { minSamples: Number(c.minSamples) || 6, scope: 'per-platform' };
  },
  'schedule.learn.set'(p) {
    const n = Math.max(2, Math.min(100, Number(p && p.minSamples) || 0));
    if (!n) throw new Error('样本门槛要写在 2-100 之间');
    db.settings.scheduleLearn = { minSamples: n };
    save();
    appendLog({ level: 'info', msg: '时段学习样本门槛改为每段至少 ' + n + ' 次' });
    if (typeof global.__douyaEmit === 'function') global.__douyaEmit({ type: 'state' });
    return { minSamples: n };
  },
  'schedule.slots.get'(p) {
    const adv = require('./advice');
    const map = {};
    for (const k of ['xhs', 'douyin', 'gzh']) map[k] = adv.customOf(db.settings, k);
    return { custom: map, defaults: { xhs: adv.SLOT_TABLE.xhs, douyin: adv.SLOT_TABLE.douyin, gzh: adv.SLOT_TABLE.gzh } };
  },
  'schedule.slots.set'(p) {
    const adv = require('./advice');
    const platform = String((p && p.platform) || '').trim();
    if (['xhs', 'douyin', 'gzh'].indexOf(platform) < 0) throw new Error('平台只能是 xhs / douyin / gzh');
    const norm = adv.normCustom((p && p.slots) || []);
    db.settings.scheduleSlots = db.settings.scheduleSlots || {};
    if (norm) db.settings.scheduleSlots[platform] = norm;
    else delete db.settings.scheduleSlots[platform];
    save();
    appendLog({ level: 'info', msg: '发布时段偏好：' + platform + ' → ' + (norm ? norm.map((x) => x.h).join(',') : '恢复默认') });
    global.__douyaEmit && global.__douyaEmit({ type: 'state', settings: db.settings });
    return { ok: true, platform, slots: norm };
  },
  'schedule.previewSkip': skipReview.preview,
  'schedule.cancelSkipPreview': skipReview.cancel,
  'schedule.rescheduleSkip': skipReview.submit,
  'schedule.replaceSkipMedia': skipReview.replace,
  'schedule.skipMark'(p) {
    if (p.status!=='ignored' || !Array.isArray(p.ids) || !p.ids.length) throw Error('请选择要忽略的记录');
    const ids = new Set(p.ids);
    let marked = 0;
    const rows = (db.multipostSkips||[]).map(sk=>{
      if (!ids.has(skipKey(sk)) || !['open','fixed'].includes(sk.status||'open')) return sk;
      marked++;
      return {...sk,status:'ignored',resolvedAt:new Date().toISOString()};
    });
    if (marked) skipReview.commit(rows);
    return {ok:true,marked,status:'ignored'};
  },
  'schedule.skipPurge'(p) {
    const want = p.statuses || ['fixed','rescheduled','ignored'];
    const old = db.multipostSkips || [];
    const rows = old.filter(sk=>!['fixed','rescheduled','ignored'].includes(sk.status) || !want.includes(sk.status));
    if (old.length!==rows.length) {
      skipReview.commit(rows);
      global.__douyaEmit({type:'state'});
    }
    return {removed:old.length-rows.length,left:rows.length};
  },
  'schedule.skips'(p) {
    const from = new Date((p && p.from) || Date.now());
    const to = new Date((p && p.to) || (Date.now() + 41 * 864e5));
    const days = {};
    (db.multipostSkips || []).forEach((sk) => {
      const when = new Date(sk.targetAt || sk.at);
      if (!(when >= from && when <= to)) return;
      const key = health.dayKey(when);
      (days[key] = days[key] || []).push(skipReview.describe(sk));
    });
    return { days, count: Object.keys(days).reduce((n, k) => n + days[k].length, 0), at: new Date().toISOString() };
  },
  'schedule.dayConflicts'(p) {
    const from = p && p.from ? new Date(p.from) : new Date(Date.now() - 86400000);
    const to = p && p.to ? new Date(p.to) : new Date(Date.now() + 30 * 86400000);
    const accName = {};
    (db.accounts || []).forEach((a) => { accName[a.id] = a.name || a.id; });
    const map = {};
    (db.tasks || []).forEach((t) => {
      if (t.status !== 'pending' && t.status !== 'running') return;
      const at = t.scheduledAt || t.createdAt;
      if (!at) return;
      const d = new Date(at);
      if (isNaN(d) || d < from || d > to) return;
      const key = health.dayKey(d);
      if (!map[key]) map[key] = {};
      (t.accountIds || []).forEach((id) => { map[key][id] = (map[key][id] || 0) + 1; });
    });
    const out = {};
    Object.keys(map).forEach((k) => {
      const dup = Object.keys(map[k]).filter((id) => map[k][id] > 1);
      if (dup.length) out[k] = { accounts: dup.map((id) => ({ id: id, name: accName[id] || id, count: map[k][id] })), total: dup.length };
    });
    return { days: out, at: new Date().toISOString() };
  },
  async 'schedule.conflicts'(p) {
    const adv = require('./advice');
    const ids = Array.isArray(p && p.accountIds) ? p.accountIds : [];
    const at = (p && p.at) || new Date().toISOString();
    const gap = Math.max(5, Math.min(180, Number(p && p.gapMinutes) || 30));
    const list = adv.conflictList(db, ids, at, gap);
    return { conflicts: list.length, items: list };
  },
  'health.rules'() {
    const conf = (db.settings && db.settings.health) || {};
    const d = require('./health').DEFAULTS;
    return { conf: Object.assign({}, d, conf) };
  },
  'health.rules.set'(p) {
    const d = require('./health').DEFAULTS;
    const cur = Object.assign({}, d, (db.settings && db.settings.health) || {});
    const num = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
    const wr = (p && (p.warnRate != null ? p.warnRate : p.warnRateText));
    if (wr != null) cur.warnRate = num(wr, 1, 99, d.warnRate);
    const pw = (p && (p.pauseWarn != null ? p.pauseWarn : p.pauseWarnMinutes));
    if (pw != null) cur.staleHours = Math.round(num(pw, 1, 43200, d.staleHours) / 60 * 10) / 10;
    if (p && p.streakWarn != null) cur.streakWarn = Math.round(num(p.streakWarn, 1, 20, d.streakWarn));
    db.settings.health = cur;
    save();
    appendLog({ level: 'info', msg: '健康规则：成功率低于 ' + cur.warnRate + '% 告警，连续失败 ' + cur.streakWarn + ' 次告警，' + cur.staleHours + ' 小时未更新告警' });
    return { ok: true, conf: cur };
  },

    async 'tasks.batchByTemplate'(p) {
      const o = p || {};
      const tpl = (db.templates || []).find((t) => t.id === o.templateId);
      if (!tpl) throw new Error('模板不存在');
      if(!o.accountIds?.length||tpl.kind==='article')throw Error('请选择已登录的视频或图文账号');
      const d = api['drafts.save']({ id: null, kind: tpl.kind, title: tpl.title, body: tpl.body, tags: tpl.tags, media: tpl.media });
      const res = await api['tasks.batchMultipost']({ draftIds: [d.id], platforms: tpl.platforms, accountIds:o.accountIds, startAt: o.at, gapMinutes: o.gapMinutes });
      appendLog({ level: 'info', msg: '按模板排期：' + tpl.name + ' → 生成 ' + res.count + ' 条' });
      return { draftId: d.id, count: res.count, skipped: res.skipped, created: res.created };
    },

    async 'tasks.batchMultipost'(p) {
    const nowTs = Date.now();
    const draftsIn = ((p && p.draftIds) || []).map((id) => (db.drafts || []).find((d) => d.id === id)).filter(Boolean);
    if (!draftsIn.length) throw new Error('先选内容');
    const platforms = (Array.isArray(p && p.platforms) && p.platforms.length) ? p.platforms : ['demo'];
    const gap = Math.max(1, Math.min(600, Number((p && p.gapMinutes) || 30)));
    const t0 = (p && p.startAt) ? new Date(p.startAt).getTime() : nowTs + 10 * 60000;
    const selected=new Set(p.accountIds||[]);
    if(!selected.size)throw Error('请选择要分发的账号');
    if(draftsIn.some(d=>d.kind==='article'))throw Error('文章请在发文页逐个确认');
    if(!Number.isFinite(t0)||t0<=nowTs)throw Error('请选择未来时间');
    if(new Set(platforms).size!==platforms.length)throw Error('请去掉重复的平台');
    receipts.assertNew(draftsIn.map(d=>d.id),[...selected].filter(id=>platforms.includes(db.accounts.find(a=>a.id===id)?.platform)),p.startAt);
    const usable = (db.accounts || []).filter((a) => selected.has(a.id)&&accountIsKept(a)&&['demo','xhs','douyin'].includes(a.platform)&&(!a.pauseUntil || Date.parse(a.pauseUntil) <= nowTs) && !(a.health && a.health.ok === false));
    const created = [];
    const skipped = [];
    const tasks=[],copies=[];
    let n = 0;
    const batch = skipReview.batch(selected,skipped);
    draftsIn.forEach((d) => {
      platforms.forEach((plat) => {
        const ids = usable.filter((a) => (a.platform || 'unknown') === plat).map((a) => a.id);
        const ov = p.perPlatform?.[plat] || {};
        const targetAt = new Date(t0+n*gap*60000).toISOString();
        const skip = reason => batch.skip(d,plat,reason,targetAt,ov);
        if (!ids.length) return skip('这个平台没有可发账号（未登录/暂停/掉线）');
        const mg = mediaGateForDraft(d,plat);
        if (mg.error || !mg.ok) return skip('素材校验没过：'+(mg.blockers[0]||'素材不达标'));
        batch.unavailable(d,plat,ids,targetAt,ov);
        const media = (d.media || []).map((m) => (typeof m === 'string' ? { path: m, name: path.basename(m), size: 0 } : { path: m && m.path, name: (m && m.name) || path.basename(String(m && m.path)), size: Number(m && m.size) || 0 })).filter((m) => m.path && fs.existsSync(m.path));
        const nd = {
          id: nextId('d'), kind: d.kind || 'video', title: ov.title || d.title || '', body: ov.body || d.body || '',
          tags: d.tags || '', media, multipostOf: d.id, platform: plat,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        };
        if(d.kind==='image' && media.length!==d.media.length)throw Error('图片缺失，请重新核对');
        copies.push(nd);
        const task = {
          id: nextId('tmx'), draftId: nd.id, accountIds: ids, manualOnly:plat==='xhs'||!db.settings.autoClick, status: 'pending',
          scheduledAt: new Date(t0 + n * gap * 60000).toISOString(), createdAt: new Date().toISOString(),
          results: [], platform: plat, multipostOf: d.id, requestedAt:p.startAt||null,
        };
        tasks.push(task);
        created.push({ platform: plat, taskId: task.id, draftId: nd.id, accounts: ids.length });
        n += 1;
      });
    });
    batch.schedule(tasks,copies);
    appendLog({ level: 'info', msg: '批量分发：' + draftsIn.length + ' 套内容 × ' + platforms.length + ' 平台，生成 ' + created.length + ' 条' + (skipped.length ? '，跳过 ' + skipped.length + ' 个平台' : '') });
    if (typeof global.__douyaEmit === 'function') global.__douyaEmit({ type: 'state' });
    return { created, skipped, count: created.length, gapMinutes: gap };
  },
  'tasks.batch'(p) {
        let ids = Array.isArray(p.accountIds) ? p.accountIds.slice() : [];
    if (p && Array.isArray(p.groups) && p.groups.length) ids = Array.from(new Set(ids.concat(groups.accountIdsOf(p.groups))));
const draftIds = (p && p.draftIds) || [];
    const accountIds = [...new Set(ids)];
    if(accountIds.some(id=>{const a=db.accounts.find(x=>x.id===id);return !accountIsKept(a)||platforms.get(a.platform).loginOnly||Date.parse(a.pauseUntil)>Date.now()||a.health?.ok===false;}))throw Error('存在不可发的账号，请重新选择');
    if(draftIds.some(id=>db.drafts.find(d=>d.id===id)?.kind==='article'))throw Error('文章请在发文页逐个确认');
    if (!draftIds.length) throw new Error('请选择至少一套内容');
    if (!accountIds.length) throw new Error('请选择至少一个账号');
    const gap = Math.max(1, Math.min(600, Number((p && p.gapMinutes) || 30)));
    const startAt = (p && p.startAt) ? new Date(p.startAt) : new Date(Date.now() + 10 * 60000);
    if (!(startAt.getTime()>Date.now())) throw new Error('请选择未来时间');
    const retries = (p && p.retries != null) ? Math.max(0, Math.min(5, Number(p.retries) || 0)) : undefined;
    receipts.assertNew(draftIds,accountIds,p.startAt);
    const drafts = db.drafts || [];
    const created = [];
    draftIds.forEach((draftId, i) => {
      const d = drafts.find((x) => x.id === draftId);
      if (!d) return;
      const at = new Date(startAt.getTime() + i * gap * 60000).toISOString();
      const task = {
        id: nextId('t'),
        draftId,
        accountIds: accountIds.slice(), manualOnly:!db.settings.autoClick||db.accounts.some(a=>accountIds.includes(a.id)&&a.platform==='xhs'),
        scheduledAt: at,
        retries,
        status: 'pending',
        createdAt: new Date().toISOString(),
        batch: true,requestedAt:p.startAt||null,
        results: []
      };
      created.push(task);
    });
    if (!created.length) throw new Error('选中的内容都不存在了');
    receipts.schedule(created);
    appendLog({ level: 'info', msg: '批量排期 ' + created.length + ' 条内容 × ' + accountIds.length + ' 个账号，间隔 ' + gap + ' 分钟' });
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
    return { created, count: created.length, gapMinutes: gap };
  },
  'tasks.rescheduleGroup'(p) {
    const o = p || {};
    if (!o.multipostOf) throw new Error('缺少分组标识');
    const at = new Date(o.at).getTime();
    if (!(at>Date.now())) throw new Error('请选择未来时间');
    const group = (db.tasks || []).filter((t) => t.multipostOf === o.multipostOf && t.status === 'pending');
    if (!group.length) throw new Error('这一组里没有待发的任务');
    const previous=group.map(t=>t.scheduledAt);
    const base = Math.min.apply(null, group.map((t) => new Date(t.scheduledAt || t.createdAt).getTime()));
    group.forEach((t) => {
      const old = new Date(t.scheduledAt || t.createdAt).getTime();
      t.scheduledAt = new Date(at + (old - base)).toISOString();
    });
    try{save(true)}catch(e){group.forEach((t,i)=>{t.scheduledAt=previous[i]});throw e}
    appendLog({ level: 'info', msg: '多平台整组改期：' + group.length + ' 条移到 ' + new Date(at).toLocaleString() });
    global.__douyaEmit({ type: 'state' });
    return { count: group.length, at: new Date(at).toISOString() };
  },
  'tasks.reschedule'(p) {
    const task = db.tasks.find((t) => t.id === (p && p.id));
    if (!task) throw new Error('任务不存在');
    if(task.articleEmbed || task.status!=='pending') throw Error('仅可改期未执行的排期任务');
    const at = p && p.scheduledAt ? String(p.scheduledAt) : null;
    if(at&&!(Date.parse(at)>Date.now()))throw Error('请选择未来时间');
    const previous=task.scheduledAt;
    task.scheduledAt = at || null;
    try{save(true)}catch(e){task.scheduledAt=previous;throw e}
    appendLog({ level: 'info', msg: '任务 ' + task.id + ' 改期到 ' + (at || '立即'), taskId: task.id });
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
    return task;
  },
  async 'tasks.run'(p) {
    const task = db.tasks.find((t) => t.id === (p && p.id));
    if (!task) throw new Error('任务不存在');
    if (task.articleEmbed) throw new Error('请在发布记录中逐账号继续填稿');
    if (task.status!=='pending') throw Error('任务已经开始或完成，请先查看结果');
    return await scheduler.runTask(task.id);
  },
  'tasks.retry': receipts.retry,
  'tasks.retryBatch': receipts.batch,
  'tasks.cancel'(p) { return scheduler.cancel((p && p.id)); },
  'tasks.remove'(p) {
    const i = db.tasks.findIndex((x) => x.id === (p && p.id));
    if (i < 0) throw new Error('任务不存在');
    if(db.tasks[i].status==='running')throw Error('任务正在执行，无法删除');
    receipts.remove([db.tasks[i]]);
    return { ok: true };
  },

  'logs.list'(p) { return readLogs((p && p.limit) || 300); },

  'shell.openData'() {
    spawn('explorer.exe', [DATA_DIR], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true, path: DATA_DIR };
  },
  'clipboard.write'(p) {
    const text = String((p && p.text) || '');
    if (!text) throw new Error('要复制的内容是空的');
    if (process.platform === 'win32') {
      const ps = 'Set-Clipboard -Value ([Console]::In.ReadToEnd())';
      const r = require('child_process').spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { input: text, windowsHide: true, timeout: 15000 });
      if (r.status !== 0) throw new Error('写入剪贴板失败：' + String(r.stderr || '').slice(0, 200));
    } else {
      throw new Error('当前系统暂不支持直接写剪贴板，请手动复制');
    }
    return { length: text.length };
  },
  'shell.openUrl'(p) {
    const url = String((p && p.url) || '');
    if (!/^https?:\/\//i.test(url)) throw new Error('只支持 http/https 链接');
    const cmd = process.platform === 'win32' ? 'cmd.exe' : (process.platform === 'darwin' ? 'open' : 'xdg-open');
    const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    const child = require('child_process').spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    return { url };
  },
  'shell.openPath'(p) {
    const target = (p && p.path) || DATA_DIR;
    if (!fs.existsSync(target)) throw new Error('路径不存在：' + target);
    if (fs.statSync(target).isDirectory()) spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' }).unref();
    else spawn('cmd.exe', ['/c', 'start', '', target], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true };
  },

  async 'selftest.run'() {
    const { runSelftest } = require('./selftest');
    return await runSelftest(PORT);
  }
};

// ---------- HTTP ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const pathname = decodeURIComponent(url.pathname);

  try {
    // SSE
    if (pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive'
      });
      res.write('retry: 2000\n\n');
      res.compactState = url.searchParams.get('compact') === '1';
      clients.add(res);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 20000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }

    // 文件上传（原始二进制 + 文件名在 query 上）
    // 混剪成片
    // 素材预览（编辑器里的图片、记录里的截图）
    if (pathname.startsWith('/api/uploads/')) {
      const name = decodeURIComponent(pathname.slice('/api/uploads/'.length));
      const full = path.join(UPLOAD_DIR, path.basename(name));
      if (path.dirname(full) !== UPLOAD_DIR || !fs.existsSync(full)) return sendJson(res, 404, { ok: false, error: '文件不存在' });
      const ext = path.extname(full).toLowerCase();
      const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.mov': 'video/quicktime' };
      const stat = fs.statSync(full);
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Content-Length': stat.size, 'Cache-Control': 'max-age=60' });
      return fs.createReadStream(full).pipe(res);
    }
    if (pathname.startsWith('/api/mix/file/')) {
      const name = decodeURIComponent(pathname.slice('/api/mix/file/'.length));
      const full = mix.file(name);
      if (!full) return sendJson(res, 404, { ok: false, error: '文件不存在' });
      const buf = fs.readFileSync(full);
      return send(res, 200, buf, { 'Content-Type': 'video/mp4', 'Content-Length': buf.length });
    }

    if (pathname === '/api/upload' && req.method === 'POST') {
      const name = safeName(url.searchParams.get('name'));
      const limit = 10 * 1024 ** 3;
      const expected=Number(req.headers['content-length']);
      if(expected>limit){req.resume();return sendJson(res,413,{ok:false,error:'单个文件不能超过 10 GB'});}
      const file=path.join(UPLOAD_DIR,require('crypto').randomUUID()+'-'+name);
      const part=path.join(DATA_DIR,'tmp',path.basename(file)+'.part');
      await fs.promises.mkdir(path.dirname(part),{recursive:true});
      let size=0;
      try {
        req.setTimeout(120000);
        await require('stream/promises').pipeline(req,async function* (source){
          for await(const chunk of source){
            size+=chunk.length;
            if(size>limit)throw Error('单个文件不能超过 10 GB');
            yield chunk;
          }
        },fs.createWriteStream(part,{flags:'wx'}));
        if(!size || (Number.isFinite(expected)&&expected!==size))throw Error('上传不完整');
        await fs.promises.rename(part,file);
      }catch(e){
        await fs.promises.unlink(part).catch(()=>{});
        return sendJson(res,400,{ok:false,error:e.message});
      }
      return sendJson(res,200,{ok:true,path:file,size,name});
    }

    // RPC
    if (pathname === '/api/rpc' && req.method === 'POST') {
      const hosts=['127.0.0.1:'+PORT,'localhost:'+PORT];
      const origins=hosts.map(h=>'http://'+h);
      const hostOk=hosts.includes(req.headers.host);
      const origin=req.headers.origin;
      const referer=req.headers.referer;
      const fetchSite=req.headers['sec-fetch-site'];
      const suppliedToken=req.headers['x-faleme-token'];
      const tokenBuf=typeof suppliedToken==='string'?Buffer.from(suppliedToken):null;
      const expectedBuf=Buffer.from(RPC_TOKEN);
      const tokenOk=!!(tokenBuf && tokenBuf.length===expectedBuf.length && require('crypto').timingSafeEqual(tokenBuf,expectedBuf));
      const originOk=origin ? origins.includes(origin) : false;
      const refererOk=!origin && referer ? origins.some(o=>referer===o || referer.startsWith(o+'/')) : false;
      const sameOriginOk=!origin && !referer ? fetchSite==='same-origin' : (originOk || refererOk);
      if(!hostOk || (origin && !originOk) || (!tokenOk && !sameOriginOk))return sendJson(res,403,{ok:false,error:'仅接受本机客户端请求'});
      const raw = await readBody(req, 8 * 1024 * 1024);
      let packet = {};
      try { packet = JSON.parse(raw.toString('utf8') || '{}'); } catch (e) { throw new Error('请求格式错误'); }
      const fn = api[packet.method];
      if (!Object.prototype.hasOwnProperty.call(api,packet.method)||typeof fn!=="function") throw new Error('未知方法：' + packet.method);
      try {
        const data = packet.method === 'tasks.create'
          ? await fn(packet.params || {}, { fromHttp: true })
          : await fn(packet.params || {});
        return sendJson(res, 200, { ok: true, data });
      } catch (err) {
        appendLog({ level: 'error', msg: packet.method + ' 失败：' + err.message });
        return sendJson(res, 200, { ok: false, error: err.message, code: err.code || '', hint: err.hint || '' });
      }
    }

    // 多开面板：当前帧序号（前端据此决定是否拉新图）
    const seqm = pathname.match(/^\/api\/live\/([A-Za-z0-9_-]+)\/seq$/);
    if (seqm) return sendJson(res, 200, { ok: true, data: { seq: live.frameSeq(seqm[1]) } });

    // 多开面板：当前帧 JPEG
    const frame = pathname.match(/^\/api\/live\/([A-Za-z0-9_-]+)\/frame\.jpg$/);
    if (frame) {
      const buf = live.latestFrame(frame[1]);
      if (!buf) return sendJson(res, 404, { ok: false, error: '还没有画面' });
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': buf.length,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      });
      return res.end(buf);
    }

    // 多开面板：画面流
    const mjpg = pathname.match(/^\/api\/live\/([A-Za-z0-9_-]+)\.mjpg$/);
    if (mjpg) {
      if (!live.attach(mjpg[1], res)) return sendJson(res, 404, { ok: false, error: '会话没在运行' });
      return;
    }

    // 多开面板：输入回灌
    const inp = pathname.match(/^\/api\/live\/([A-Za-z0-9_-]+)\/input$/);
    if (inp && req.method === 'POST') {
      const raw = await readBody(req, 1024 * 1024);
      let ev = {};
      try { ev = JSON.parse(raw.toString('utf8') || '{}'); } catch (e) { throw new Error('请求格式错误'); }
      for (const one of Array.isArray(ev) ? ev : [ev]) {
        await live.input(inp[1], one);
      }
      return sendJson(res, 200, { ok: true });
    }

    // 本地演练页
    if (pathname === '/fixture/publish') {
      return send(res, 200, fixtureHtml(PORT), { 'Content-Type': 'text/html; charset=utf-8' });
    }
    if (pathname === '/fixture/stats') {
      return send(res, 200, fixtureStatsHtml(), { 'Content-Type': 'text/html; charset=utf-8' });
    }
    if (pathname === '/fixture/comments') {
      return send(res, 200, fixtureCommentsHtml(), { 'Content-Type': 'text/html; charset=utf-8' });
    }
    if (pathname === '/fixture/works') {
      return send(res, 200, fixtureWorksHtml(), { 'Content-Type': 'text/html; charset=utf-8' });
    }
    if (pathname === '/fixture/dm') {
      return send(res, 200, fixtureDmHtml(), { 'Content-Type': 'text/html; charset=utf-8' });
    }
    if (pathname === '/fixture/openai/v1/chat/completions' && req.method === 'POST') {
      const raw = await readBody(req, 1024 * 1024);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch (e) {}
      return sendJson(res, 200, fixtureOpenAi(body));
    }

    // 静态 UI
    let rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    if (rel.startsWith('ui/')) rel = rel.slice(3);
    const file = path.join(UI_DIR, rel);
    if (!file.startsWith(UI_DIR)) return send(res, 403, 'forbidden');
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      const ext = path.extname(file).toLowerCase();
      const stat = fs.statSync(file);
      const cacheable = ext === '.js' || ext === '.css' || ext === '.png' || ext === '.svg' || ext === '.ico' || ext === '.webp';
      const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
      headers['Cache-Control'] = 'no-store';
      return send(res, 200, fs.readFileSync(file), headers);
    }

    return send(res, 404, 'not found: ' + pathname);
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message });
  }
});

server.requestTimeout=60*60*1000; // 大文件限制总字节数和空闲时间，允许低速本机磁盘
function listen(port, tries = 12) {
  server.once('error', (err) => {
    // 端口被别的程序（如 Docker）占用时，Node 可能报 EACCES 而不是 EADDRINUSE
    if ((err.code === 'EADDRINUSE' || err.code === 'EACCES') && tries > 0) {
      listen(port + 1, tries - 1);
    } else {
      console.error('启动失败：', err.message);
      process.exit(1);
    }
  });
  server.listen(port, '127.0.0.1', () => {
    PORT = port;
    // 供桌面外壳读取真实端口
    try {
      fs.writeFileSync(process.env.DOUYA_PORT_FILE || path.join(DATA_DIR, 'port.txt'), String(port), 'utf8');
    } catch (_) {}
    const demoAdapter = platforms.get('demo');
    const base = 'http://127.0.0.1:' + port;
    demoAdapter.homeUrl = base + '/fixture/publish';
    demoAdapter.publishUrl = base + '/fixture/publish';
    demoAdapter.loginUrl = base + '/fixture/publish';
    demoAdapter.statsUrl = base + '/fixture/stats';
    demoAdapter.commentsUrl = base + '/fixture/comments';
    demoAdapter.dmUrl = base + '/fixture/dm';
    demoAdapter.worksUrl = base + '/fixture/works';
    console.log('发了么 v' + VERSION + ' 已启动：' + base);
    console.log('数据目录：' + DATA_DIR);
    const chrome = findChrome(db.settings.chromePath);
    console.log('浏览器：' + (chrome || '未找到 Chrome/Edge') + (chrome ? ' (' + chromeVersion(chrome) + ')' : ''));
    scheduler.start();
    appendLog({ level: 'info', msg: '服务启动 v' + VERSION + ' @ ' + base });
    if (!process.versions.electron && process.env.DOUYA_NO_OPEN !== '1') {
      spawn('cmd.exe', ['/c', 'start', '', base], { detached: true, stdio: 'ignore' }).unref();
    }
  });
}

process.on('SIGINT', async () => { scheduler.stop(); await live.stopAll().catch(() => {}); process.exit(0); });
process.on('exit', () => { try { live.stopAll(); } catch (e) {} });

function partitionName(id) {
  const safe = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  return 'persist:acct-' + (safe || 'unknown');
}
function cleanAvatarUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || !/^https?:\/\//i.test(s) || s.length > 2000) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    return u.href.slice(0, 2000);
  } catch (e) { return ''; }
}
function platformLabel(platform) {
  try { return platforms.get(platform).label || ''; } catch (e) { return ''; }
}
function looksPlaceholder(name, platform) {
  const n = String(name || '').trim();
  const plat = platformLabel(platform);
  if (!n || n.length > 24) return true;
  if (/待登录|未命名|一站式|创作与服务|创作服务|创作者中心|创作者的|我是创作者|我是MCN机构|MCN机构|扫码登录|验证码登录|^创作者$|服务平台|数据中心|作品发布|内容管理|收入变现|智能创作/.test(n)) return true;
  if (/创作者/.test(n) && /平台|服务|一站/.test(n)) return true;
  if (/^(首页|通知|消息|设置|发布|登录)$/.test(n)) return true;
  if (plat && n === plat) return true;
  if (plat && n.indexOf(plat) === 0 && /(\d|号|待登录|创作者)/.test(n.slice(plat.length))) return true;
  return false;
}
function qualifiedNickname(name, platform) {
  return !looksPlaceholder(name, platform);
}
function isUiWord(name) {
  const flat = String(name || '').replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, '');
  if (!flat) return true;
  if (/^(切换|充钻石|钻石|首页|发布|登录|扫码|退出账号|设置|数据中心|作品发布|内容管理|百家号|小红书|抖音)$/.test(flat)) return true;
  if (flat.indexOf('切换') >= 0 || flat.indexOf('充钻石') >= 0 || flat.indexOf('退出账号') >= 0 || flat.indexOf('平台公告') >= 0 || flat.indexOf('发布内容') >= 0) return true;
  if (/系统将|根据|公告|违规|开展|搜狐网|总内容量|内容量/.test(flat)) return true;
  const core = flat.replace(/[-—–－]/g, '');
  if (/^昨日/.test(core) || /^(粉丝数|总阅读|总阅读量|累计收益|开始创作|主页|创作)$/.test(core)) return true;
  if (/^(发布内容|创作中心|互动管理|数据分析|平台公告|精选|我的订阅|搜狐号|微信公众号|哔哩哔哩|视频号|企微|快手|企鹅号|头条号|简书号|易车号|网易号|大鱼号|一点号|雪球号|搜狐|名家沙龙|活动广场|搜狐号百科|全部|全部0|推荐|热门|最新)$/.test(flat)) return true;
  return false;
}
function greetingName(name) {
  return /(?:早上好|上午好|中午好|下午好|晚上好|你好)\s*[,，]/.test(String(name || ''));
}
function personalName(raw) {
  let s = String(raw || '').replace(/[\u200b\ufeff]/g, '').trim();
  const m = /(?:早上好|上午好|中午好|下午好|晚上好|你好)\s*[,，]\s*([^\s,，]{1,24})/.exec(s);
  if (m) s = m[1].trim();
  return s.slice(0, 24);
}
function zhihuBoiler(name) {
  const s = String(name || '').replace(/\s+/g, '');
  if (!s) return false;
  if (s.indexOf('点击打开') >= 0 || s.toLowerCase().indexOf('undefined') >= 0) return true;
  if (/^点击打开.*的主页$/.test(s)) return true;
  return false;
}
function stablePersonalName(name, platform) {
  return !!name && qualifiedNickname(name, platform) && !isUiWord(name) && !greetingName(name) && !zhihuBoiler(name);
}
function accountIsKept(a) {
  if (!a || a.loginRequired || a.identityMismatch) return false;
  if (a.platform === 'demo') return a.loginState === 'ok';
  return a.loginState === 'ok' && stablePersonalName(a.name, a.platform);
}
// Saved rows stay in their groups. Eligibility for tasks still requires accountIsKept.
function accountIsListed(a) {
  return accountIsKept(a) || !!(a?.loginRequired && !a.provisional && ['netease','xhs'].includes(a.platform) && stablePersonalName(a.name,a.platform));
}
function loginRequiredResult(a) {
  return {id:a.id, ok:false, loginRequired:true, reason:'需要重新登录'};
}
// Private main-process signal. Never accept this via the renderer RPC or store the redirect URL.
function noteLoginPage(id, url) {
  const a = db.accounts.find(x=>x.id===id);
  if (!a || a.provisional || !accountIsListed(a)) return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.username || u.password) return false;
  const netease = a.platform==='netease' && u.origin==='https://mp.163.com' && u.pathname==='/login.html';
  const xhs = a.platform==='xhs' && u.origin==='https://creator.xiaohongshu.com' && /^\/login\/?$/.test(u.pathname);
  if (!netease && !xhs) return false;
  if (a.loginRequired) return true;
  const at = new Date().toISOString();
  a.loginRequired = true;
  a.loginState = 'expired';
  a.lastCheckAt = at;
  a.health = {ok:false,at,message:'需要重新登录'};
  save();
  global.__douyaEmit?.({type:'state',accounts:db.accounts,tasks:db.tasks});
  return true;
}
function commitPendingAccount(a) {
  if (!a || !accountIsKept(a)) return false;
  pendingAccounts.delete(a.id);
  delete a.provisional;
  if (!db.accounts.some((x) => x.id === a.id)) db.accounts.push(a);
  try { fs.mkdirSync(path.join(PROFILE_DIR, 'acct-' + a.id), { recursive: true }); } catch (e) {}
  if (!a.lastLoginAt) a.lastLoginAt = new Date().toISOString();
  save();
  appendLog({ level: 'info', msg: '新增账号', accountId: a.id });
  if (typeof global.__douyaEmit === 'function') {
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
  }
  return true;
}
async function partitionLoggedIn(account) {
  if (!account || account.platform === 'demo') return false;
  if (!process.versions || !process.versions.electron) return false;
  let electronSession;
  try { electronSession = require('electron').session; } catch (e) { return false; }
  let adapter;
  try { adapter = platforms.get(account.platform); } catch (e) { return false; }
  const keys = (adapter && adapter.cookieKeys) || [];
  if (!keys.length || !adapter.homeUrl) return false;
  const ses = electronSession.fromPartition(partitionName(account.id));
  const urls = [adapter.homeUrl, adapter.qrLoginUrl].filter(Boolean);
  const names = new Set();
  for (const url of urls) {
    const list = await ses.cookies.get({ url });
    list.forEach((c) => names.add(c.name));
  }
  return keys.some((k) => names.has(k));
}
function releaseUnqualifiedLogins() {
  let changed = false;
  for (const a of db.accounts || []) {
    if (!a || a.platform === 'demo') continue;
    // 已经记下的合格昵称，不因为这次没扫到名字就打回未登录。
    if (stablePersonalName(a.name, a.platform)) continue;
    if (a.loginState === 'ok' && (!qualifiedNickname(a.name, a.platform) || isUiWord(a.name))) {
      a.loginState = 'unknown';
      changed = true;
    }
  }
  if (changed) {
    save();
    if (typeof global.__douyaEmit === 'function') {
      global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
    }
  }
  return changed;
}
async function adoptEmbedLogins() {
  // 只有已经记下合格昵称的号保持已登录。不能凭分区里有 cookie，或只打开了创作者路径，就把占位号写成已登录。
  return releaseUnqualifiedLogins();
}
function markEmbedLoggedIn(id) {
  const a = db.accounts.find((x) => x.id === id);
  if (!a || a.loginRequired || a.identityMismatch || hasPlatformUid(a) || a.platform === 'demo' || a.loginState === 'ok') return false;
  if (unboundBiliLabel(a) || !qualifiedNickname(a.name, a.platform)) return false;
  a.loginState = 'ok';
  if (!a.lastLoginAt) a.lastLoginAt = new Date().toISOString();
  save();
  appendLog({ level: 'info', msg: '嵌入页登录已识别 · ' + (a.platform || ''), accountId: a.id });
  if (typeof global.__douyaEmit === 'function') {
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
  }
  return true;
}
function accountsForEmbedRecover() {
  return (db.accounts || []).filter((a) => a && !a.loginRequired && a.platform !== 'demo' && a.loginState !== 'ok').map((a) => {
    let homeUrl = '';
    try { homeUrl = platforms.get(a.platform).homeUrl || ''; } catch (e) { homeUrl = ''; }
    return { id: a.id, platform: a.platform, homeUrl };
  }).filter((a) => a.homeUrl);
}
function accountsNeedingNames({ includeMissingAvatar = true } = {}) {
  return (db.accounts || []).filter((a) => a.loginState === 'ok' && a.platform !== 'demo' && (isUiWord(a.name) || greetingName(a.name) || zhihuBoiler(a.name) || looksPlaceholder(a.name, a.platform) || (includeMissingAvatar && !cleanAvatarUrl(a.avatar)))).map((a) => {
    let homeUrl = '';
    try { homeUrl = platforms.get(a.platform).homeUrl || ''; } catch (e) { homeUrl = ''; }
    return { id: a.id, platform: a.platform, homeUrl };
  });
}
function identityConflict(id,missing) {
  const unverified=missing ?? db.accounts.find(x=>x.id===id)?.identityUnverified===true;
  return {id,ok:false,identityMismatch:true,identityUnverified:unverified,
    reason:unverified?'未读到原账号的平台标识，请在原账号后台重新核对':'当前登录账号与原账号不一致，请使用原账号重新登录，或单独添加新账号'};
}
// A legacy navigation label carries no evidence about the signed-in user.
function unboundBiliLabel(a) {
  return a?.platform==='bili' && !a.provisional && String(a.name||'').trim()==='主站' &&
    !String(a.loginNickname||'').trim() && !hasPlatformUid(a) && !a.biliReadIdentity;
}
function hasPlatformUid(a) {
  return [a?.platformUid,a?.uid].some(v=>v!==undefined && v!==null && v!=='');
}
function platformUid(profile) {
  const values=[profile?.platformUid,profile?.uid].filter(v=>v!==undefined&&v!==null&&v!=='');
  if(!values.length||values.some(v=>typeof v!=='string'&&!(Number.isSafeInteger(v)&&v>0)))return '';
  const ids=new Set(values.map(v=>String(v).trim()));
  const uid=[...ids][0];
  return ids.size===1 && /^[\w:.-]{1,128}$/.test(uid) && !/^(?:0+|null|undefined|unknown)$/i.test(uid) ? uid : '';
}
function embedLoginResult(id, profile, allowRecovery) {
  const ok = rememberEmbedProfile(id, profile, allowRecovery);
  const a = db.accounts.find(x=>x.id===id);
  if (a?.identityMismatch) return identityConflict(id);
  const uid=platformUid(profile);
  return {id,ok:!!ok,identityVerified:!!(ok && uid && uid===platformUid(a)), loginNickname:ok?a.loginNickname:''};
}
function hasVerifiedRecoveryIdentity(a, p) {
  if (!a || a.provisional || !p || p.confident === false) return false;
  if (a.platform === 'xhs' && p.confident === true && p.creatorPage) {
    try {
      const u = new URL(p.creatorPage);
      return !u.username && !u.password && u.origin === 'https://creator.xiaohongshu.com' &&
        /^\/(?:new|creator)\/home\/?$/.test(u.pathname) && !/login|signin|passport/i.test(u.hash);
    } catch { return false; }
  }
  if (p.uidPlatform !== a.platform) return false;
  // NetEase creator-header read sets uidPlatform:'netease' without a numeric UID.
  if (a.platform === 'netease') return true;
  // Other platforms require a valid platform UID matching the account's platform.
  return !!platformUid(p);
}
function rememberEmbedProfile(id, profile, allowRecovery=true) {
  let a = db.accounts.find((x) => x.id === id);
  let fromPending = false;
  if (!a) {
    a = pendingAccounts.get(id);
    fromPending = !!a;
  }
  if (!a) return false;
  if (!fromPending && unboundBiliLabel(a)) return false;
  const p = profile || {};
  if (p.uidPlatform && p.uidPlatform!==a.platform) return false;
  // A saved name or a late renderer acknowledgement is not a fresh verified identity read.
  if (a.loginRequired && !hasVerifiedRecoveryIdentity(a, p)) return false;
  let changed = false;
  let nick = personalName(p.name || p.nickname);
  if(a.platform==='baijiahao'&&require('./bjh-identity').isMetric(nick))return false;
  let nameChanged = false;
  if (a.platform === 'weibo' && /^(首页|全部关注|最新微博|特别关注|好友圈|自定义分组|名人明星|同学|同事|展开|微博|热门|推荐|视频|消息|写微博|发微博|我的主页|账号设置|退出|退出登录|切换账号)$/.test(String(nick || '').replace(/\s+/g, ''))) nick = '';
  if (a.platform === 'zhihu') {
    const aria = /^点击打开\s*(.+?)\s*的主页$/.exec(String(nick || '').trim());
    if (aria) {
      const inner = String(aria[1] || '').trim();
      nick = (inner && inner !== 'undefined' && inner !== 'null') ? inner : '';
    }
    if (/[?？]/.test(String(nick || '')) || zhihuBoiler(nick) || /^(关注|推荐|热榜|知乎|登录|回答|提问|分享|评论|搜索|首页|写回答|我的主页|退出|设置)$/.test(String(nick || '').replace(/\s+/g, ''))) nick = '';
  }
  if (a.platform==='bili' && nick==='主站' && (fromPending || a.biliReadIdentity) && !hasPlatformUid(a) && !a.loginNickname) return false;
  if (!stablePersonalName(nick,a.platform)) return false;
  // Local display names and notes are not proof of the current login. Older
  // records only have a display name, so use it until a matching scan is seen.
  const expected = !fromPending && (a.loginNickname || (stablePersonalName(a.name,a.platform) ? a.name : ''));
  const uid=platformUid(p), bound=hasPlatformUid(a), stored=platformUid(a);
  const matched=!!(uid && uid===stored);
  const missing=bound && (!uid || !stored);
  if (bound ? !matched : expected && personalName(expected).normalize('NFC') !== nick.normalize('NFC')) {
    if (!a.identityMismatch || a.loginState!=='unknown' || !!a.identityUnverified!==missing) {
      a.identityMismatch=true;
      if (missing) a.identityUnverified=true;
      else delete a.identityUnverified;
      a.loginState='unknown';
      save();
      global.__douyaEmit?.({type:'state',accounts:db.accounts,tasks:db.tasks});
    }
    return false;
  }
  if (a.identityMismatch) {
    if (!allowRecovery || (!expected && !matched)) return false;
    delete a.identityMismatch;
    delete a.identityUnverified;
    changed=true;
  }
  if (a.loginRequired) {
    if (!expected && !matched) return false;
    delete a.loginRequired;
    const at = new Date().toISOString();
    a.lastCheckAt = a.lastLoginAt = at;
    a.health = {ok:true,at,message:'登录有效'};
    changed = nameChanged = true;
  }
  if (uid && !bound) {
    a.platformUid=uid;
    changed=true;
  }
  if (matched && expected && a.name===expected && nick!==a.name) {
    // Follow the official name only when the displayed label was not a local alias.
    a.name=nick;
    nameChanged=true;
    changed=true;
  }
  if (!a.loginNickname || (matched && nick!==a.loginNickname)) {
    a.loginNickname=nick;
    if (matched) nameChanged=true;
    changed=true;
  }
  if (nick !== a.name && !stablePersonalName(a.name, a.platform)) {
    a.name = nick;
    changed = true;
    nameChanged = true;
    appendLog({ level: 'info', msg: '已写入创作者昵称', accountId: a.id });
  }
  if (stablePersonalName(a.name,a.platform) && a.loginState !== 'ok') {
    a.loginState = 'ok';
    if (!a.lastLoginAt) a.lastLoginAt = new Date().toISOString();
    changed = true;
    nameChanged = true;
    appendLog({ level: 'info', msg: '嵌入页登录已识别 · ' + (a.platform || ''), accountId: a.id });
  }
  const avatar = cleanAvatarUrl(p.avatar);
  if (avatar && avatar !== a.avatar && qualifiedNickname(a.name, a.platform)) {
    a.avatar = avatar;
    changed = true;
    appendLog({ level: 'info', msg: '已写入创作者头像', accountId: a.id });
  }
  if (fromPending) return commitPendingAccount(a);
  if (!changed) return accountIsKept(a);
  save();
  if (nameChanged && typeof global.__douyaEmit === 'function') {
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
  }
  return true;
}
function rememberEmbedName(id, name) {
  return rememberEmbedProfile(id, { name: name });
}

if (!(process.env.DOUYA_TEST_NO_LISTEN==='1' && require('./data-location').override)) listen(PORT);

module.exports = { server, api, rpcToken: RPC_TOKEN, mediaGateForDraft, assertPublishPace, adoptEmbedLogins, accountsNeedingNames, accountsForEmbedRecover, markEmbedLoggedIn, rememberEmbedName, rememberEmbedProfile, embedLoginResult, noteLoginPage };
/* harbor-isolation-v1 */
