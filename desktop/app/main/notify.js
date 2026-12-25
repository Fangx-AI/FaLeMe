'use strict';
// 通知中心：把「掉线 / 发布失败 / 新评论未回 / 新私信未回」这些事集中成一条时间线。
// 全部从本地记录推导，不联网、不额外开浏览器。
const crypto = require('crypto');
const { db, save } = require('./store');

function hash(s) {
  return crypto.createHash('sha1').update(String(s || '')).digest('hex').slice(0, 10);
}

function readSet() {
  if (!Array.isArray(db.notifyRead)) db.notifyRead = [];
  return new Set(db.notifyRead);
}

function hiddenSet() {
  if (!Array.isArray(db.notifyHidden)) db.notifyHidden = [];
  return new Set(db.notifyHidden);
}

// 已自动回过的评论/私信不提醒；没回过的提醒「未处理」
function autoDoneSet(kind) {
  const key = kind === 'comment' ? 'autoCommentDone' : 'autoReplyDone';
  const m = db[key];
  return m && typeof m === 'object' ? m : {};
}

function norm(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function peerKeyOf(author) {
  return norm(author).replace(/[\s:：,，.。!！?？]/g, '');
}

function alreadyAuto(kind, accountId, author, text) {
  const map = autoDoneSet(kind);
  if (kind === 'comment') {
    const key = accountId + '|' + peerKeyOf(author) + '|' + norm(text).slice(0, 60);
    return !!map[key];
  }
  const key = accountId + '|' + peerKeyOf(author);
  return !!map[key];
}
function commentEvents() {
  const out = [];
  db.accounts.forEach((a) => {
    (a.comments || []).forEach((c) => {
      if (alreadyAuto('comment', a.id, c.author, c.text)) return;
      const id = 'comment:' + a.id + ':' + hash((c.author || '') + '|' + (c.text || ''));
      out.push({
        id,
        kind: 'comment',
        level: 'info',
        title: '新评论',
        text: (c.author || '有人') + '：' + String(c.text || '').slice(0, 60),
        at: a.commentsAt || null,
        accountId: a.id,
        account: a.name,
        action: { label: '去回复', route: 'comments' },
      });
    });
  });
  return out;
}

function dmEvents() {
  const out = [];
  (db.accounts || []).forEach((a) => {
    (a.dms || []).forEach((d) => {
      if (alreadyAuto('dm', a.id, d.author, d.text)) return;
      const id = 'dm:' + a.id + ':' + hash((d.author || '') + '|' + (d.text || ''));
      out.push({
        id,
        kind: 'dm',
        level: 'info',
        title: '新私信',
        text: (d.author || '有人') + '：' + String(d.text || '').slice(0, 60),
        at: a.dmsAt || null,
        accountId: a.id,
        account: a.name,
        action: { label: '去回复', route: 'comments' },
      });
    });
  });
  return out;
}

function healthEvents() {
  const out = [];
  (db.accounts || []).forEach((a) => {
    const h = a.health;
    if (!h || h.ok) return;
    out.push({
      id: 'health:' + a.id + ':' + hash(h.at || ''),
      kind: 'health',
      level: 'bad',
      title: '账号掉线',
      text: a.name + '：' + (h.message || '需要重新登录'),
      at: h.at || null,
      accountId: a.id,
      account: a.name,
      action: { label: '去登录', route: 'panel' },
    });
  });
  return out;
}

// 连续失败达到阈值（但还没被暂停/或已暂停）→ 健康告警
function healthAlertEvents() {
  const out = [];
  const policy = (db.settings && db.settings.retryPolicy) || {};
  const threshold = Math.max(1, Number(policy.pauseAfterFailures) || 3);
  (db.accounts || []).forEach((a) => {
    const streak = Number(a.failStreak) || 0;
    if (streak < threshold) return;
    const paused = a.pauseUntil && new Date(a.pauseUntil).getTime() > Date.now();
    out.push({
      id: 'health-fail:' + a.id + ':' + streak + ':' + hash(a.lastPausedAt || a.lastPublishAt || ''),
      kind: 'health',
      level: 'bad',
      title: paused ? '账号已暂停（连续失败）' : '账号连续失败',
      text: a.name + '：连续失败 ' + streak + ' 次' + (paused ? '，已暂停到 ' + a.pauseUntil : '（达到阈值 ' + threshold + ' 次会自动暂停）'),
      at: a.lastPausedAt || a.lastPublishAt || null,
      accountId: a.id,
      account: a.name,
      action: { label: '看健康度', route: 'health' },
    });
  });
  return out;
}

function taskEvents() {
  const out = [];
  const accName = {};
  (db.accounts || []).forEach((a) => { accName[a.id] = a.name; });
  const draftTitle = {};
  (db.drafts || []).forEach((d) => { draftTitle[d.id] = d.title; });
  (db.tasks || []).forEach((t) => {
    if (t.status !== 'failed' && t.status !== 'partial') return;
    const bad = (t.results || []).filter((r) => !r.ok && r.state !== 'manual');
    const names = bad.map((r) => r.accountName || accName[r.accountId] || r.accountId).filter(Boolean);
    const firstErr = bad.map((r) => r.message).filter(Boolean)[0] || '';
    out.push({
      id: 'task:' + t.id + ':' + t.status + ':' + hash(t.finishedAt || t.createdAt || ''),
      kind: 'task',
      level: 'bad',
      title: t.status === 'failed' ? '发布失败' : '部分账号失败',
      text: (t.title || draftTitle[t.draftId] || '未命名内容')
        + (names.length ? ' · ' + names.join('、') + ' 没发出去' : '')
        + (firstErr ? '（' + String(firstErr).slice(0, 40) + '）' : ''),
      at: t.finishedAt || t.createdAt || null,
      taskId: t.id,
      account: names[0] || null,
      action: { label: '看详情', route: 'records' },
    });
  });
  return out;
}

function trendEvents() {
  const out = [];
  const hist = db.statsHistory || [];
  const byAcc = {};
  hist.forEach((h) => { (byAcc[h.accountId] = byAcc[h.accountId] || []).push(h); });
  Object.keys(byAcc).forEach((id) => {
    const rows = byAcc[id].slice().sort((a, b) => String(a.day).localeCompare(String(b.day)));
    if (rows.length < 2) return;
    const prev = rows[rows.length - 2];
    const last = rows[rows.length - 1];
    const diff = (Number(last.fans) || 0) - (Number(prev.fans) || 0);
    if (!(diff < 0)) return;
    const acc = (db.accounts || []).find((a) => a.id === id) || {};
    out.push({
      id: 'trend:' + id + ':' + last.day + ':' + diff,
      kind: 'trend',
      level: 'bad',
      title: '粉丝下降',
      text: (acc.name || id) + '：' + last.day + ' 比前一天少 ' + Math.abs(diff) + ' 个粉丝',
      at: last.at || (last.day + "T00:00:00"),
      accountId: id,
      account: acc.name || null,
      action: { label: '看趋势', route: 'dash' },
    });
  });
  return out;
}

// 每日汇总：把「待判断复核 + 未处理跳过」合成一条，避免通知中心被逐条刷屏
function digestEvent() {
  let reviewPending = 0;
  try {
    const v = require('./verify');
    const l = v.reviewList({ onlyExhausted: false });
    reviewPending = Number(l && l.pending) || 0;
  } catch (e) { /* ignore */ }
  const skipOpen = (db.multipostSkips || []).filter((x) => String((x && x.status) || 'open') === 'open').length;
  const total = reviewPending + skipOpen;
  if (total <= 0) return null;
  const parts = [];
  if (reviewPending) parts.push('待判断复核 ' + reviewPending + ' 条');
  if (skipOpen) parts.push('未处理跳过 ' + skipOpen + ' 条');
  return {
    id: 'digest:' + new Date().toISOString().slice(0, 10),
    kind: 'digest',
    level: 'bad',
    title: '今日待处理 ' + total + ' 件事',
    text: parts.join(' · '),
    at: new Date().toISOString(),
    action: { label: '去看', route: 'review' },
  };
}

function verifyEvents() {
  const out = [];
  (db.tasks || []).forEach((t) => {
    (t.results || []).forEach((r) => {
      if (!r || r.state !== 'ok') return;
      const vf = r.verify;
      if (!vf || vf.state !== 'missing' || !r.verifyExhausted) return;
      const acc = (db.accounts || []).find((a) => a.id === r.accountId);
      const draft = (db.drafts || []).find((d) => d.id === t.draftId);
      const title = (draft && draft.title) || '未命名内容';
      const text = (acc ? acc.name + '：' : '') + title + ' —— 核对 ' + (vf.tries || 0) + ' 次都没在作品列表里找到';
      out.push({
        id: 'verify:' + t.id + ':' + r.accountId,
        kind: 'verify',
        level: 'bad',
        title: '发布后核对未通过',
        text: text,
        at: vf.at || t.finishedAt || t.createdAt,
        accountId: r.accountId,
        account: acc ? acc.name : '',
        taskId: t.id,
        action: { label: '看记录', route: 'records' },
      });
    });
  });
  return out;
}

// 体检没过还发出去的任务：一条待办提醒（7 天内）
function precheckEvents() {
  const out = [];
  const now = Date.now();
  (db.tasks || []).forEach((t) => {
    if (!t || !t.precheck) return;
    if (t.status === 'cancelled') return;
    const blocked = (t.precheck.blocked || []);
    if (!blocked.length) return;
    const at = t.createdAt || t.precheck.at;
    if (!at) return;
    if (now - new Date(at).getTime() > 7 * 86400000) return;
    const names = blocked.map((b) => b.name).join('、');
    out.push({
      id: 'precheck:' + t.id + ':' + blocked.length,
      kind: 'precheck',
      level: 'bad',
      title: '发布时体检没过',
      text: names + '：账号没就绪就发出去了（' + blocked.length + ' 个账号）',
      at: at,
      taskId: t.id,
      action: { label: '看记录', route: 'records' },
    });
  });
  return out;
}

function compute() {
  const digest = digestEvent();
  let insights=[];try{insights=require('./center').data().notices||[]}catch{}
  const all = insights.concat(digest ? [digest] : []).concat(healthEvents(), healthAlertEvents(), taskEvents(), commentEvents(), dmEvents(), trendEvents(), verifyEvents(), precheckEvents());
  const hidden = hiddenSet();
  const list = all.filter((e) => !hidden.has(e.id));
  list.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  return list.slice(0, 200);
}

function list() {
  const read = readSet();
  const events = compute();
  const unread = events.filter((e) => !read.has(e.id)).length;
  return { events, unread };
}

function markRead(opts) {
  const o = opts || {};
  const read = readSet();
  if (Array.isArray(o.ids) && o.ids.length) {
    o.ids.forEach((id) => read.add(String(id)));
  } else {
    compute().forEach((e) => read.add(e.id));
  }
  db.notifyRead = Array.from(read).slice(-2000);
  save();
  return { unread: list().unread };
}

function dismiss(opts) {
  const o = opts || {};
  const hidden = hiddenSet();
  const ids = Array.isArray(o.ids) && o.ids.length ? o.ids.map(String) : compute().map((e) => e.id);
  ids.forEach((id) => hidden.add(id));
  db.notifyHidden = Array.from(hidden).slice(-2000);
  // 顺手把它们也标成已读，避免徽标残留
  const read = readSet();
  ids.forEach((id) => read.add(id));
  db.notifyRead = Array.from(read).slice(-2000);
  save();
  return { unread: list().unread };
}

module.exports = { list, markRead, dismiss, compute };
