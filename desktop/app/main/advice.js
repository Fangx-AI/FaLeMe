// 发布时间建议 & 排期冲突检测（纯本地计算，不联网、不调平台接口）
'use strict';

const SLOT_TABLE = {
  xhs: [
    { h: 8, label: '早通勤' },
    { h: 12, label: '午休' },
    { h: 18, label: '下班' },
    { h: 21, label: '睡前' },
  ],
  douyin: [
    { h: 7, label: '早高峰' },
    { h: 12, label: '午间' },
    { h: 19, label: '黄金档' },
    { h: 22, label: '夜刷' },
  ],
  gzh: [
    { h: 7, label: '早读' },
    { h: 12, label: '午间' },
    { h: 18, label: '下班' },
    { h: 20, label: '晚间' },
  ],
  default: [
    { h: 9, label: '上午' },
    { h: 12, label: '午间' },
    { h: 20, label: '晚间' },
  ],
};

const KIND_WEIGHT = {
  video: { 7: 1, 12: 1, 18: 1, 19: 2, 21: 2, 22: 1 },
  image: { 8: 1, 12: 1, 18: 1, 20: 1, 21: 1 },
  article: { 7: 1, 12: 1, 18: 1, 20: 1 },
};

function pad(n) { return n < 10 ? '0' + n : String(n); }

function localHM(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

// 本地时间 + 时区偏移，避免前端 new Date(iso) 再被当成 UTC
function localISO(d) {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const oh = pad(Math.floor(Math.abs(off) / 60));
  const om = pad(Math.abs(off) % 60);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + sign + oh + ':' + om;
}

// 用户自定义时段：允许 [{h,label}] 或 ['08:00','21:30']
function normCustom(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const item of list) {
    let h = null;
    let label = '';
    if (item && typeof item === 'object') {
      h = Number(item.h);
      label = String(item.label || '').trim().slice(0, 8);
    } else if (typeof item === 'string') {
      const m = item.trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
      if (m) {
        h = Number(m[1]);
        label = (m[2] && Number(m[2]) > 0) ? (':' + m[2]) : '';
      }
    }
    if (!Number.isFinite(h) || h < 0 || h > 23) continue;
    if (out.some((x) => x.h === h)) continue;
    out.push({ h, label: label || (pad(h) + ':00') });
  }
  out.sort((a, b) => a.h - b.h);
  return out.length ? out.slice(0, 12) : null;
}

function customOf(settings, platform) {
  const s = (settings && settings.scheduleSlots) || {};
  return normCustom(s[platform]) || null;
}

function table(platform, custom) {
  return custom || SLOT_TABLE[platform] || SLOT_TABLE.default;
}

function weightOf(kind, h) {
  const w = (KIND_WEIGHT[kind] || {})[h];
  return w || 1;
}

function bestHours(platform, n, kind, custom) {
  const list = table(platform, custom).slice();
  list.sort((a, b) => weightOf(kind, b.h) - weightOf(kind, a.h) || a.h - b.h);
  return list.slice(0, Math.max(1, Math.min(6, Number(n) || 3))).map((x) => ({
    hhmm: pad(x.h) + ':00',
    label: x.label,
    weight: weightOf(kind, x.h),
  }));
}

function slots(platform, kind, count, custom) {
  const n = Math.max(1, Math.min(8, Number(count) || 4));
  const now = new Date();
  const list = table(platform, custom).slice().sort((a, b) => weightOf(kind, b.h) - weightOf(kind, a.h) || a.h - b.h);
  const out = [];
  for (let day = 0; out.length < n && day < 3; day++) {
    for (const row of list) {
      const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, row.h, 0, 0, 0);
      if (t.getTime() <= now.getTime() + 5 * 60e3) continue;
      out.push({ at: localISO(t), hhmm: localHM(t), local: localHM(t), label: row.label, weight: weightOf(kind, row.h) });
      if (out.length >= n) break;
    }
  }
  return out;
}

function conflictList(db, accountIds, at, gapMinutes) {
  const ids = new Set(Array.isArray(accountIds) ? accountIds : []);
  const t0 = new Date(at).getTime();
  if (!Number.isFinite(t0) || !ids.size) return [];
  const gap = Math.max(1, Number(gapMinutes) || 30) * 60e3;
  const out = [];
  const tasks = (db && db.tasks) || [];
  const accounts = (db && db.accounts) || [];
  const drafts = (db && db.drafts) || [];
  const nameOf = (id) => {
    const a = accounts.find((x) => x.id === id);
    return a ? a.name : id;
  };
  const titleOf = (t) => {
    const d = drafts.find((x) => x.id === (t.draftId || (t.draftIds || [])[0]));
    return d ? d.title : '（无标题）';
  };
  for (const t of tasks) {
    const st = t.status || '';
    if (st !== 'pending' && st !== 'running') continue;
    const when = t.scheduledAt ? new Date(t.scheduledAt).getTime() : NaN;
    if (!Number.isFinite(when)) continue;
    if (Math.abs(when - t0) > gap) continue;
    for (const id of (t.accountIds || [])) {
      if (!ids.has(id)) continue;
      out.push({
        taskId: t.id,
        accountId: id,
        account: nameOf(id),
        at: t.scheduledAt,
        kind: st,
        title: titleOf(t),
        deltaMinutes: Math.round((when - t0) / 60e3),
      });
    }
  }
  out.sort((a, b) => Math.abs(a.deltaMinutes) - Math.abs(b.deltaMinutes));
  return out;
}

module.exports = { SLOT_TABLE, KIND_WEIGHT, bestHours, slots, conflictList, localHM, localISO, normCustom, customOf };

// 用真实结果（health.report 的 byHour）覆盖经验表：样本量够的区间才算数
const BUCKET_HOUR = { 'h0-5': 1, 'h6-9': 8, 'h10-13': 11, 'h14-17': 15, 'h18-21': 20, 'h22-23': 22 };
const BUCKET_LABEL = { 'h0-5': '凌晨', 'h6-9': '早上', 'h10-13': '上午', 'h14-17': '下午', 'h18-21': '晚间', 'h22-23': '深夜' };

function learn(byHour, opts) {
  const o = (opts && typeof opts === 'object') ? opts : { minSamples: opts };
  const floor = Math.max(2, Math.min(100, Number(o.minSamples) || 6));
  const scope = o.platform ? (o.platform === 'demo' ? '本地演练' : o.platform) : '全部平台';
  const usable = (Array.isArray(byHour) ? byHour : []).filter((b) => b && (b.ok + b.fail) >= floor && b.rate != null);
  if (!usable.length) return { learned: false, scope, floor, reason: scope + '样本不足（每段至少 ' + floor + ' 次成功/失败才算）', best: [], worst: [], samples: 0 };
  usable.sort((a, b) => b.rate - a.rate || (b.ok + b.fail) - (a.ok + a.fail));
  const toItem = (b) => ({
    hhmm: pad(BUCKET_HOUR[b.key] || 12) + ':00',
    label: BUCKET_LABEL[b.key] || b.label,
    rate: b.rate,
    samples: b.ok + b.fail,
  });
  const bestItem = toItem(usable[0]);
  // 全平台都发不动的时候，别拿「0% 的某个时段」当建议，先提示去解决账号问题
  if (bestItem.rate != null && bestItem.rate < 40) {
    const worstAll = toItem(usable[usable.length - 1]);
    return {
      learned: true,
      weak: true,
      scope,
      floor,
      reason: '近 30 天（' + scope + '）最高成功率为 ' + bestItem.label + ' ' + bestItem.rate + '%（' + bestItem.samples + ' 次）。建议先核对登录、暂停和网络直连状态，再调整时段。',
      best: [],
      worst: [worstAll],
      samples: usable.reduce((n, b) => n + b.ok + b.fail, 0),
    };
  }
  const worst = usable.length > 1 ? toItem(usable[usable.length - 1]) : null;
  return {
    learned: true,
    scope,
    floor,
    reason: '按近 30 天实测（' + scope + '）：' + bestItem.label + '成功率 ' + bestItem.rate + '%（' + bestItem.samples + ' 次）',
    best: [bestItem],
    worst: worst ? [worst] : [],
    samples: usable.reduce((n, b) => n + b.ok + b.fail, 0),
  };
}

module.exports.learn = learn;
