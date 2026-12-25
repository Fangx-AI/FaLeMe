'use strict';
// 发布前「账号体检」：把预检从「只测链路」升级成「连账号状态一起测」
const fs = require('fs');
const path = require('path');
const store = require('./store');
const publisher = require('./publisher');


const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.avi', '.mkv', '.webm'];
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];

function mediaOf(draft) {
  return (draft.media || []).map((m) => (typeof m === 'string' ? { path: m, name: path.basename(m) } : m)).filter((m) => m && m.path);
}

function draftChecks(draft, kind) {
  const blockers = [];
  const warnings = [];
  if (!draft) {
    blockers.push('内容不存在（可能已被删除）');
    return { blockers, warnings, files: [] };
  }
  if (!String(draft.title || '').trim()) blockers.push('标题是空的');
  const files = mediaOf(draft);
  if (!files.length) blockers.push('没有素材（发布时平台会拒绝）');
  files.forEach((f) => {
    if (!fs.existsSync(f.path)) blockers.push('素材文件不在了：' + (f.name || f.path));
  });
  const k = String(kind || draft.kind || 'video').replace(/^pub-/, '');
  const ext = path.extname(files[0] && files[0].path ? files[0].path : '').toLowerCase();
  if (files.length && ext) {
    if (k === 'video' && IMAGE_EXT.indexOf(ext) >= 0) warnings.push('这是视频发布，但素材是图片（' + ext + '）');
    if (k !== 'video' && VIDEO_EXT.indexOf(ext) >= 0) warnings.push('这是图文/文章发布，但素材是视频（' + ext + '）');
  }
  if (files.length > 1 && k === 'video') warnings.push('视频发布通常只接受 1 个文件，现在有 ' + files.length + ' 个');
  return { blockers, warnings, files: files.map((f) => f.name || f.path) };
}

function accountPreChecks(account) {
  const blockers = [];
  const warnings = [];
  if (!account) {
    blockers.push('账号不存在');
    return { blockers, warnings };
  }
  if (account.loginRequired) blockers.push('需要重新登录');
  if (account.pauseUntil && new Date(account.pauseUntil).getTime() > Date.now()) {
    blockers.push('账号在暂停中（连败冷却），到 ' + account.pauseUntil + ' 才恢复');
  }
  const streak = Number(account.failStreak) || 0;
  if (streak >= 2) warnings.push('已经连续失败 ' + streak + ' 次');
  if (account.health && account.health.ok === false) warnings.push('上次巡检显示掉线（' + (account.health.message || '需要重新登录') + '）');
  if (!account.health) warnings.push('还没巡检过登录状态');
  return { blockers, warnings };
}

async function run(opts) {
  const o = opts || {};
  const started = Date.now();
  const draft = (store.db.drafts || []).find((d) => d.id === o.draftId) || null;
  const kind = o.kind || (draft && draft.kind) || 'video';
  const ids = Array.isArray(o.accountIds) ? o.accountIds.filter(Boolean) : [];
  if (!ids.length) throw new Error('至少要选一个账号');

  const checks = draftChecks(draft, kind);
  const settings = Object.assign({}, store.db.settings || {}, { showBrowser: false });
  const accounts = (store.db.accounts || []).filter((a) => ids.indexOf(a.id) >= 0);

  const rows = [];
  let blocked = 0;
  let warned = 0;
  for (let i = 0; i < accounts.length; i += 1) {
    const a = accounts[i];
    const pre = accountPreChecks(a);
    const blockers = pre.blockers.slice();
    const warnings = pre.warnings.slice();
    let login = null;
    if (!blockers.length && o.checkLogin !== false) {
      try {
        login = await publisher.checkLogin(a, settings, { headless: true });
        if (a.loginRequired) {
          login = {ok:false};
          blockers.push('需要重新登录');
        } else if (!login || !login.ok) {
          blockers.push('账号未登录（需要扫码）');
        } else {
          a.health = { ok: true, at: new Date().toISOString(), url: login.url, cookieHit: login.cookieHit, message: '登录有效' };
        }
      } catch (e) {
        if (a.loginRequired) blockers.push('需要重新登录');
        else warnings.push('登录检查失败：' + (e.message || e));
      }
    }
    if (blockers.length) blocked += 1;
    else if (warnings.length) warned += 1;
    rows.push({
      accountId: a.id,
      name: a.name,
      platform: a.platform,
      ok: !blockers.length,
      blockers,
      warnings,
      login: login ? { ok: !!login.ok, url: login.url, cookieHit: login.cookieHit } : null,
      proxy: null,
    });
  }
  store.save();
  if (typeof store.appendLog === 'function') {
    store.appendLog({ level: 'info', msg: '账号体检：' + accounts.length + ' 个账号，可发 ' + (accounts.length - blocked) + '，被拦 ' + blocked });
  }
  // 把这次结论记到账号上（健康看板要看「谁的号经常体不过」）
  try {
    (rows || []).forEach((r) => {
      const a = (store.db.accounts || []).find((x) => x.id === r.accountId);
      if (!a) return;
      a.checkCount = (Number(a.checkCount) || 0) + 1;
      a.lastCheckAt = new Date().toISOString();
      if (!r.ok) {
        a.checkFail = (Number(a.checkFail) || 0) + 1;
        a.lastBlockedAt = a.lastCheckAt;
        a.lastBlockReason = (r.blockers || r.problems || []).map((p) => (p && p.text) || String(p)).join('；').slice(0, 200);
      }
    });
    store.save();
  } catch (e) { /* 统计失败不影响体检本身 */ }
  return {
    ok: blocked === 0 && checks.blockers.length === 0,
    draft: { id: draft && draft.id, title: draft && draft.title, kind, files: checks.files },
    draftBlockers: checks.blockers,
    draftWarnings: checks.warnings,
    rows,
    totals: { accounts: accounts.length, blocked, warned, ready: accounts.length - blocked },
    ms: Date.now() - started,
  };
}

module.exports = { run };
