
const DEFAULTS = { warnRate: 60, streakWarn: 3, staleHours: 24 };
// 账号健康度：从本地任务历史里算每个账号的发布表现
const store = require('./store');

function dayKey(d) {
  const x = new Date(d);
  if (isNaN(x.getTime())) return '';
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}

function eachResult(fn) {
  const tasks = (store.db && store.db.tasks) || [];
  tasks.forEach((t) => {
    const results = Array.isArray(t.results) ? t.results : [];
    results.forEach((r) => {
      if (!r || !r.accountId) return;
      fn(t, r);
    });
  });
}

function report(opts) {
  const days = Math.max(1, Math.min(90, Number((opts && opts.days) || 7)));
  const since = Date.now() - days * 86400000;
  const accounts = (store.db && store.db.accounts) || [];
  const rows = accounts.map((a) => ({
    id: a.id,
    name: a.name,
    platform: a.platform,
    groups: a.groups || [],
    health: a.health || null,
    failStreak: Number(a.failStreak) || 0,
    pauseUntil: a.pauseUntil || null,
    pauseCount: Number(a.pauseCount) || 0,
    lastPausedAt: a.lastPausedAt || null,
    lastPublishAt: a.lastPublishAt || null,
    attempts: 0,
    ok: 0,
    fail: 0,
    manual: 0,
    paused: 0,
    recentAttempts: 0,
    recentOk: 0,
    recentFail: 0,
      checkCount: Number(a.checkCount) || 0,
      checkFail: Number(a.checkFail) || 0,
      lastBlockedAt: a.lastBlockedAt || null,
      lastBlockReason: a.lastBlockReason || '',
    lastSuccessAt: null,
  }));
  const map = {};
  rows.forEach((r) => { map[r.id] = r; });

  eachResult((t, r) => {
    const row = map[r.accountId];
    if (!row) return;
    row.attempts += 1;
    const at = r.at || t.finishedAt || t.startedAt || t.createdAt;
    if (r.state === 'ok') {
      row.ok += 1;
      if (!row.lastSuccessAt || new Date(at) > new Date(row.lastSuccessAt)) row.lastSuccessAt = at;
    } else if (r.state === 'paused') {
      row.paused += 1;
    } else if (r.state === 'manual') {
      row.manual += 1;
    } else {
      row.fail += 1;
    }
    const ts = at ? new Date(at).getTime() : 0;
    if (ts >= since) {
      row.recentAttempts += 1;
      if (r.state === 'ok') row.recentOk += 1;
      else if (r.state !== 'manual' && r.state !== 'paused') row.recentFail += 1;
    }
  });

  rows.forEach((r) => {
    const decided = r.recentOk + r.recentFail;
    r.recentRate = decided ? Math.round((r.recentOk / decided) * 1000) / 10 : null;
  });

  const totals = {
    accounts: rows.length,
    attempts: rows.reduce((n, r) => n + r.attempts, 0),
    ok: rows.reduce((n, r) => n + r.ok, 0),
    fail: rows.reduce((n, r) => n + r.fail, 0),
    pausedNow: rows.filter((r) => r.pauseUntil && new Date(r.pauseUntil).getTime() > Date.now()).length,
    days,
  };
  const decided = totals.ok + totals.fail;
  totals.rate = decided ? Math.round((totals.ok / decided) * 1000) / 10 : null;

  const byDay = {};
  eachResult((t, r) => {
    const at = r.at || t.finishedAt || t.createdAt;
    const k = dayKey(at);
    if (!k) return;
    if (!byDay[k]) byDay[k] = { day: k, ok: 0, fail: 0, manual: 0, paused: 0 };
    if (r.state === 'ok') byDay[k].ok += 1;
    else if (r.state === 'paused') byDay[k].paused += 1;
    else if (r.state === 'manual') byDay[k].manual += 1;
    else byDay[k].fail += 1;
  });
  const trend = Object.keys(byDay).sort().slice(-days).map((k) => byDay[k]);

  const gmap = new Map();
  for (const r of rows) {
    const gs = (Array.isArray(r.groups) && r.groups.length) ? r.groups : ['未分组'];
    for (const g of gs) {
      const cur = gmap.get(g) || { group: g, accounts: 0, attempts: 0, ok: 0, fail: 0, paused: 0, rate: 0 };
      cur.accounts += 1;
      cur.attempts += r.attempts || 0;
      cur.ok += r.ok || 0;
      cur.fail += r.fail || 0;
      cur.paused += r.paused || 0;
      gmap.set(g, cur);
    }
  }
  const byGroup = Array.from(gmap.values()).map((g) => {
    const denom = g.ok + g.fail;
    g.rate = denom ? Math.round((g.ok / denom) * 1000) / 10 : 0;
    return g;
  }).sort((a, b) => b.fail - a.fail);

  // 按时段（结果产生的小时）统计效果，用来回答「什么时间发更稳」
  const HOUR_BUCKETS = [
    { key: 'h0-5', label: '凌晨 0-5', from: 0, to: 5 },
    { key: 'h6-9', label: '早上 6-9', from: 6, to: 9 },
    { key: 'h10-13', label: '上午 10-13', from: 10, to: 13 },
    { key: 'h14-17', label: '下午 14-17', from: 14, to: 17 },
    { key: 'h18-21', label: '晚间 18-21', from: 18, to: 21 },
    { key: 'h22-23', label: '深夜 22-23', from: 22, to: 23 },
  ];
  const hourAgg = {};
  const hourAggByPlatform = {};
  const accountsById = {};
  (store.db.accounts || []).forEach((a) => { accountsById[a.id] = a; });
  HOUR_BUCKETS.forEach((b) => { hourAgg[b.key] = { key: b.key, label: b.label, ok: 0, fail: 0, manual: 0 }; });
  eachResult((task, r) => {
    const t = r.at || r.verifyBaseAt || task.finishedAt || task.createdAt;
    if (!t) return;
    const d = new Date(t);
    if (!Number.isFinite(d.getTime())) return;
    if (d.getTime() < since) return;
    const h = d.getHours();
    const b = HOUR_BUCKETS.find((x) => h >= x.from && h <= x.to);
    if (!b) return;
    if (r.ok) hourAgg[b.key].ok += 1;
    else if (r.state === 'manual') hourAgg[b.key].manual += 1;
    else hourAgg[b.key].fail += 1;
    const pk = (r && r.platform) || (task && task.platform) || (function () {
      const acc = (accountsById || {})[r.accountId];
      return (acc && acc.platform) || 'unknown';
    })();
    if (!hourAggByPlatform[pk]) {
      hourAggByPlatform[pk] = {};
      HOUR_BUCKETS.forEach((bb) => { hourAggByPlatform[pk][bb.key] = { key: bb.key, label: bb.label, ok: 0, fail: 0, manual: 0 }; });
    }
    if (r.ok) hourAggByPlatform[pk][b.key].ok += 1;
    else if (r.state === 'manual') hourAggByPlatform[pk][b.key].manual += 1;
    else hourAggByPlatform[pk][b.key].fail += 1;
  });
  const rateOf = (x) => {
    const denom = x.ok + x.fail;
    return denom ? Math.round((x.ok / denom) * 1000) / 10 : null;
  };
  const byHourPlatform = {};
  Object.keys(hourAggByPlatform).forEach((k) => {
    byHourPlatform[k] = HOUR_BUCKETS.map((b) => {
      const x = hourAggByPlatform[k][b.key];
      return { key: x.key, label: x.label, ok: x.ok, fail: x.fail, manual: x.manual, rate: rateOf(x) };
    });
  });
  const byHour = HOUR_BUCKETS.map((b) => {
    const x = hourAgg[b.key];
    const denom = x.ok + x.fail;
    return { key: x.key, label: x.label, ok: x.ok, fail: x.fail, manual: x.manual, rate: denom ? Math.round((x.ok / denom) * 1000) / 10 : null };
  });

  return { rows, totals, trend, byGroup, byHour, byHourPlatform, at: new Date().toISOString() };
}

module.exports = { report, dayKey, DEFAULTS };
