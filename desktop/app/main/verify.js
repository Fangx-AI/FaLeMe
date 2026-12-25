'use strict';
// 发布后回访核对：成功发布 N 分钟后，回到该账号的作品列表确认这条内容真的在线。
// 目的：防「页面点了发布成功、其实还在审核或被拦下」。
const store = require('./store');
const live = require('./live');
const scrape = require('./scrape');
const { get: getAdapter } = require('./platforms');

const DEFAULT = { enabled: true, delayMinutes: 10, retryMinutes: 30, maxTries: 3 };

function conf() {
  const s = (store.db.settings && store.db.settings.verify) || {};
  const out = Object.assign({}, DEFAULT, s);
  out.delayMinutes = Math.max(1, Math.min(24 * 60, Number(out.delayMinutes) || DEFAULT.delayMinutes));
  out.retryMinutes = Math.max(5, Math.min(24 * 60, Number(out.retryMinutes) || DEFAULT.retryMinutes));
  out.maxTries = Math.max(1, Math.min(10, Number(out.maxTries) || DEFAULT.maxTries));
  out.enabled = out.enabled !== false;
  return out;
}

function setConf(patch) {
  const p = patch || {};
  store.db.settings = store.db.settings || {};
  const cur = Object.assign({}, DEFAULT, store.db.settings.verify || {});
  if (p.enabled != null) cur.enabled = !!p.enabled;
  if (p.delayMinutes != null) cur.delayMinutes = Math.max(1, Math.min(24 * 60, Number(p.delayMinutes) || DEFAULT.delayMinutes));
  if (p.retryMinutes != null) cur.retryMinutes = Math.max(5, Math.min(24 * 60, Number(p.retryMinutes) || DEFAULT.retryMinutes));
  if (p.maxTries != null) cur.maxTries = Math.max(1, Math.min(10, Number(p.maxTries) || DEFAULT.maxTries));
  store.db.settings.verify = cur;
  store.save();
  store.appendLog({ level: 'info', msg: '回访核对设置：' + (cur.enabled ? '开启' : '关闭') + '，发布后 ' + cur.delayMinutes + ' 分钟核对，未找到每 ' + cur.retryMinutes + ' 分钟重试，最多 ' + cur.maxTries + ' 次' });
  return conf();
}

// Keep automatic checks restricted to success signals. An explicit request may also
// read the works list for a bound, inconclusive image delivery. Never enqueue a task.
function unresolved(task,r) {
  return !!(task?.deliveryCheck && task.kind==='image' && r?.state==='unknown' &&
    ['douyin','xhs'].includes(r.platform) && !r.beforeSubmit);
}
function titleOf(task) {
  if (task?.deliveryCheck && task.title) return String(task.title).trim();
  const ids = (task && (Array.isArray(task.draftIds) && task.draftIds.length ? task.draftIds : (task.draftId ? [task.draftId] : []))) || [];
  const drafts = store.db.drafts || [];
  for (let i = 0; i < ids.length; i += 1) {
    const d = drafts.find((x) => x.id === ids[i]);
    if (d && d.title) return String(d.title).trim();
  }
  return '';
}

// 每条成功结果里记了发布时间；用它算「到点没」
function publishedAt(task, result) {
  const t = (result && (result.verifyBaseAt || result.at)) || task.finishedAt || task.startedAt || task.createdAt;
  const n = t ? new Date(t).getTime() : 0;
  return Number.isFinite(n) ? n : 0;
}

function entryState(result) {
  if (!result || !result.verify) return 'pending';
  return result.verify.state || 'pending';
}

// 找出该核对的结果
function due(now) {
  const c = conf();
  const t0 = now || Date.now();
  const out = [];
  (store.db.tasks || []).forEach((task) => {
    if(task.articleEmbed)return;
    (task.results || []).forEach((r, idx) => {
      if (!r || r.state !== 'ok') return;
      const v = r.verify || null;
      const base = publishedAt(task, r);
      if (!base) return;
      if (!v) {
        if (t0 - base >= c.delayMinutes * 60000) out.push({ task, idx, result: r, reason: 'first' });
        return;
      }
      if (!['missing','pending'].includes(v.state)) return;
      const tries = Number(v.tries || 0);
      if (tries >= c.maxTries) return;
      const last = v.at ? new Date(v.at).getTime() : base;
      if (t0 - last >= c.retryMinutes * 60000) out.push({ task, idx, result: r, reason: 'retry' });
    });
  });
  return out;
}

function norm(s) {
  return String(s || '').replace(/\s+/g, '').toLowerCase();
}

// Only the latest read may update a result. Never replace a newer manual decision.
const checking=new WeakMap();
const identity=a=>JSON.stringify([a.id,a.platform,a.platformUid,a.uid,a.name,a.loginNickname]);
const stale=()=>({state:'stale',message:'账号、记录或核对结论已变化，本次回访结果未采用'});
// 对单条结果做核对：拉一次作品列表，看标题在不在
async function checkOne(item, opts) {
  const o = opts || {};
  const task = item.task;
  const result = item.result;
  if(item.reason!=='review' && result.verify?.reviewedBy==='user')return stale();
  const account = (store.db.accounts || []).find((a) => a.id === result.accountId);
  if (task.deliveryCheck) {
    const draft=store.db.drafts.find(d=>d.id===task.draftId);
    if (!account || account.loginState!=='ok' || account.provisional || account.identityMismatch ||
        account.identityUnverified || account.platform!==result.platform ||
        !require('./delivery-check').matches(store.db,task,draft,account,false)) {
      throw Error('原账号信息或登录状态有变化，请先核对账号。未读取作品，也未重新提交。');
    }
  }
  if (!account) {
    result.verify = { state: 'missing', at: new Date().toISOString(), tries: (result.verify && result.verify.tries || 0) + 1, message: '账号已被删除，无法核对' };
    result.verifyExhausted = true;
    store.save();
    return result.verify;
  }
  const adapter = getAdapter(account.platform);
  if (!adapter || !adapter.worksUrl) {
    result.verify = { state: 'missing', at: new Date().toISOString(), tries: (result.verify && result.verify.tries || 0) + 1, message: '这个平台没有作品列表页，跳过核对' };
    result.verifyExhausted = true;
    store.save();
    return result.verify;
  }
  const token=Symbol(),before=result.verify,who=identity(account),stateBefore=result.state;
  checking.set(result,token);
  const title = titleOf(task) || '';
  const want = norm(title);
  const previous=new Set((account.works||[]).filter(x=>x.first && Date.parse(x.first)<Date.parse(result.startedAt||task.startedAt||task.createdAt)).map(x=>x.url));
  const tries = ((result.verify && result.verify.tries) || 0) + 1;
  let works = [];
  let err = null;
  try {
    const r = await scrape.fetchWorks(account.id, o.limit || 12);
    works = Array.isArray(r?.fresh) ? r.fresh : [];
  } catch (e) {
    err = String((e && e.message) || e);
  }
  if(checking.get(result)!==token || result.verify!==before || result.state!==stateBefore || (result.state!=='ok' && !unresolved(task,result)) ||
      !store.db.tasks.includes(task) || !task.results.includes(result) ||
      !store.db.accounts.includes(account) || identity(account)!==who ||
      account.identityMismatch || account.identityUnverified || titleOf(task)!==title)return stale();
  const list = Array.isArray(works) ? works : [];
  // Never treat a cached, undated or ambiguous title as proof of publication.
  const timeNum=s=>s?Date.parse(s)||0:0;
  const start=timeNum(result.startedAt||task.startedAt||result.at||task.createdAt);
  const end=timeNum(result.finishedAt||task.finishedAt||result.at)||start;
  const canonical=url=>{
    try{
      const u=new URL(url);
      const m=account.platform==='xhs'&&/(^|\.)xiaohongshu\.com$/.test(u.hostname)
        ? u.pathname.match(/^\/(?:explore|discovery\/item)\/([a-f0-9]{16,})\/?$/i)
        :account.platform==='douyin'&&/(^|\.)douyin\.com$/.test(u.hostname)
        ? u.pathname.match(/^\/(?:video|note)\/(\d{12,})\/?$/):null;
      return u.protocol==='https:'&&m?m[1]:'';
    }catch{return ''}
  };
  const known=String(result.workId||canonical(result.workUrl)||'');
  const related=list.filter(w=>known?canonical(w.url)===known:want&&norm(w.title)===want);
  const candidates=related.filter(w=>{
    if(w.visibility!=='public'||!canonical(w.url))return false;
    if(known)return true;
    const ts=timeNum(w.time);
    // A title and a minute are not unique when several posts share a title.
    // Only an explicit work ID may disambiguate overlapping candidates.
    const ambiguous=store.db.tasks.some(other=>other!==task && !other.articleEmbed &&
      other.accountIds?.includes(result.accountId) && norm(titleOf(other))===want &&
      other.results?.some(row=>{
        if(row?.accountId!==result.accountId || row.beforeSubmit===true)return false;
        const otherId=String(row.workId||canonical(row.workUrl)||canonical(row.verify?.workUrl)||'');
        if(otherId)return otherId===canonical(w.url);
        const from=timeNum(row.startedAt||other.startedAt||row.at);
        const until=timeNum(row.finishedAt||other.finishedAt||row.at)||from;
        return from && ts>=from-60000 && ts<=until+600000;
      }));
    return !ambiguous&&start&&/\d{2}:\d{2}/.test(w.time)&&ts>=start-60000&&ts<=Math.min(Date.now()+60000,end+600000)
      && ![...previous].some(url=>canonical(url)===canonical(w.url));
  });
  // A disconnected submit has no positive receipt. A title match alone can be another post.
  const hit=candidates.length===1 && (known || !unresolved(task,result)) ? candidates[0] : null;
  const nowIso = new Date().toISOString();
  if (hit) {
    result.verify = { state: 'online', at: nowIso, tries, title: hit.title, matched: want, publishedAt: hit.time || '', workUrl: hit.url || '', listUrl: adapter.worksUrl };
  } else if (unresolved(task,result)) {
    result.verify = { state:'pending', at:nowIso, tries,
      message:err ? '未能读取作品列表，结果仍待核实，勿重复发布。' :
        '尚无可核实的作品链接。请在该账号的作品管理中确认，勿重复发布。' };
  } else if (err) {
    result.verify = { state: 'pending', at: nowIso, tries, message: '这次没读到作品列表：' + err.slice(0, 120) };
  } else {
    result.verify = {
      state: 'missing',
      at: nowIso,
      tries,
      message: related.length ? '有相关作品，但时间、链接或公开状态不足以确认，请人工核实' : list.length ? '本次作品列表未找到，可能仍在审核' : '作品列表是空的（可能还没同步）',
      listUrl: adapter.worksUrl,
      checkedCount: list.length,
      newestTime: (list.map((w) => timeNum(w.time)).sort((a, b) => b - a)[0] || 0) ? new Date(list.map((w) => timeNum(w.time)).sort((a, b) => b - a)[0]).toISOString() : '',
    };
  }
  const c = conf();
  result.verifyExhausted = ['missing','pending'].includes(result.verify.state) && tries >= c.maxTries;
  store.save();
  return result.verify;
}

let running = false;

async function runNow(opts) {
  const o = opts || {};
  if (running) return { ok: false, message: '正在核对中' };
  running = true;
  const c = conf();
  let items = due(Date.now());
  if (o.force) {
    // 强制模式：把所有成功但还没核过的结果都拉出来（给「立即核对」按钮和自测用）
    items = [];
    (store.db.tasks || []).forEach((task) => {
    if(task.articleEmbed)return;
      (task.results || []).forEach((r, idx) => {
        if (!r || (r.state !== 'ok' && !unresolved(task,r)) || r.verify?.reviewedBy==='user') return;
        // 强制模式连「已经在线」的也重核一遍：平台数据会有修正，界面也靠它补齐作品链接/发布时间
        items.push({ task, idx, result: r, reason: 'force' });
      });
    });
  }
  const limit = Math.max(1, Math.min(20, Number(o.limit) || 5));
  const out = [];
  try {
    for (let i = 0; i < items.length && i < limit; i += 1) {
      const item = items[i];
      let v;
      try { v = await checkOne(item, o); }
      catch (e) {
        out.push({taskId:item.task.id,accountId:item.result.accountId,state:'pending',message:e.message});
        continue;
      }
      out.push({ taskId: item.task.id, accountId: item.result.accountId, state: v.state, tries: v.tries, title: v.title, message: v.message });
      if (item.task.status && item.task.status !== 'done') {
        // 有结果变了，把任务状态重新算一次
        try { require('./scheduler').refreshTaskStatus && require('./scheduler').refreshTaskStatus(item.task.id); } catch (e) { /* ignore */ }
      }
    }
    if (out.length) store.save(true);
    store.appendLog({ level: 'info', msg: '回访核对：处理 ' + out.length + ' 条（待核对 ' + items.length + ' 条）' });
  } finally {
    running = false;
  }
  return { ok: true, checked: out.length, pending: items.length, items: out, conf: c };
}

// 汇总：给发布记录/看板用
function summary(task) {
  const rs = (task && !task.articleEmbed && task.results) || [];
  const counts = { online: 0, missing: 0, pending: 0, none: 0 };
  rs.forEach((r) => {
    if (!r || (r.state !== 'ok' && !unresolved(task,r))) return;
    const st = entryState(r);
    if (st === 'online') counts.online += 1;
    else if (st === 'missing') counts.missing += 1;
    else if (st === 'pending') counts.pending += 1;
    else counts.none += 1;
  });
  return counts;
}

function isRunning() {
  return running;
}

// 给看板/通知用：有哪些失败或没核到
// 复核找一个结果对象
function findResult(taskId, accountId, recheck) {
  const task = (store.db.tasks || []).find((t) => t.id === taskId);
  if (!task||task.articleEmbed) return null;
  const idx = (task.results || []).findIndex((r) => r && r.accountId === accountId && (r.state === 'ok' || (recheck && unresolved(task,r))));
  if (idx < 0) return null;
  return { task, idx, result: task.results[idx] };
}

// 复核队列：未找到、且已经用尽自动重试的，才需要人来判
function reviewList(opts) {
  const o = opts || {};
  const items = [];
  (store.db.tasks || []).forEach((task) => {
    if(task.articleEmbed)return;
    (task.results || []).forEach((r) => {
      if (!r || r.state !== 'ok' || !r.verify) return;
      const st = r.verify.state;
      if (st !== 'missing' && st !== 'confirmed-missing' && st !== 'online-manual') return;
      if (o.onlyPending && (st !== 'missing' || !r.verifyExhausted)) return;
      if (o.onlyExhausted && !r.verifyExhausted) return;
      items.push({
        taskId: task.id,
        accountId: r.accountId,
        account: ((store.db.accounts || []).find((a) => a.id === r.accountId) || {}).name || r.accountId,
        title: titleOf(task),
        state: st,
        tries: r.verify.tries || 0,
        exhausted: !!r.verifyExhausted,
        at: r.verify.at,
        checkedCount: r.verify.checkedCount || 0,
        listUrl: r.verify.listUrl || '',
        newestTime: r.verify.newestTime || '',
        message: r.verify.message || '',
        reviewedAt: r.verify.reviewedAt || '',
        matchedTitle: r.verify.title || '',
      });
    });
  });
  items.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const pending = items.filter((x) => x.state === 'missing' && x.exhausted).length;
  return { items, pending, total: items.length };
}

// 复核动作：recheck 再核一次 / confirm-missing 确认没发出去 / confirm-online 人工标记在线
async function review(opts) {
  const o = opts || {};
  const taskId = o.taskId;
  const accountId = o.accountId;
  const action = o.action;
  const found = findResult(taskId, accountId, action==='recheck');
  if (!found) throw new Error('找不到这条发布结果');
  const { task, idx, result } = found;
  const r = result.verify || {};
  const nowIso = new Date().toISOString();

  if (action === 'recheck') {
    const one = await checkOne({ task, idx, result, reason: 'review' });
    if(one.state==='stale' || one!==result.verify)return {ok:false,action,result:stale()};
    if (one.state === 'online') {
      result.verifyExhausted = false;
    } else {
      // 人工要求再核，重置计数，让它能再被自动核对
      result.verify.tries = 0;
      result.verifyExhausted = false;
      result.verify.reviewedAt = nowIso;
    }
    store.save(true);
    store.appendLog({ level: 'info', msg: '人工复核：' + (titleOf(task) || task.id) + ' → ' + one.state });
    return { ok: true, action, result: one };
  }

  if (action === 'confirm-missing') {
    result.verify = Object.assign({}, r, { state: 'confirmed-missing', reviewedAt: nowIso, reviewedBy: 'user' });
    result.verifyExhausted = true;
    store.save();
    store.appendLog({ level: 'info', msg: '人工确认未发布出去：' + (titleOf(task) || task.id) + '（' + accountId + '）' });
    return { ok: true, action, state: 'confirmed-missing' };
  }

  if (action === 'confirm-online') {
    result.verify = Object.assign({}, r, { state: 'online-manual', reviewedAt: nowIso, reviewedBy: 'user', note: o.note || '' });
    result.verifyExhausted = false;
    store.save();
    store.appendLog({ level: 'info', msg: '人工标记为已发布：' + (titleOf(task) || task.id) + '（' + accountId + '）' });
    return { ok: true, action, state: 'online-manual' };
  }

  throw new Error('不认识的复核动作：' + action);
}

// 按账号汇总核对结果：在线 / 未找到 / 确认未发 / 人工在线 + 待判断
function stats() {
  const byAccount = {};
  const acc = (id) => {
    if (!byAccount[id]) byAccount[id] = { online: 0, missing: 0, confirmed: 0, manual: 0, pending: 0, total: 0 };
    return byAccount[id];
  };
  (store.db.tasks || []).forEach((task) => {
    if(task.articleEmbed)return;
    (task.results || []).forEach((r) => {
      if (!r || (r.state !== 'ok' && !unresolved(task,r))) return;
      const a = acc(r.accountId);
      if (unresolved(task,r) && r.verify?.state!=='online') {
        a.pending++; a.total++; return;
      }
      a.total += 1;
      const vv = r.verify || null;
      if (!vv) return;
      if (vv.state === 'online') a.online += 1;
      else if (vv.state === 'online-manual') a.manual += 1;
      else if (vv.state === 'confirmed-missing') a.confirmed += 1;
      else if (vv.state === 'missing') {
        a.missing += 1;
        if (r.verifyExhausted) a.pending += 1;
      }
    });
  });
  const totals = { online: 0, missing: 0, confirmed: 0, manual: 0, pending: 0, total: 0 };
  Object.keys(byAccount).forEach((k) => {
    const a = byAccount[k];
    Object.keys(totals).forEach((f) => { totals[f] += a[f] || 0; });
  });
  return { byAccount, totals };
}

// 批量复核：一次处理多条（前端多选后调用）
async function reviewBatch(opts) {
  const o = opts || {};
  const items = Array.isArray(o.items) ? o.items : [];
  const action = o.action;
  if (!items.length) throw new Error('没有选中任何记录');
  const done = [];
  const failed = [];
  for (const it of items) {
    try {
      const r = await review({ taskId: it.taskId, accountId: it.accountId, action, note: it.note });
      if(!r.ok)throw Error(r.result?.message||'核对已失效');
      done.push({ taskId: it.taskId, accountId: it.accountId, state: (r && (r.state || (r.result && r.result.state))) || '' });
    } catch (e) {
      failed.push({ taskId: it.taskId, accountId: it.accountId, message: e.message });
    }
  }
  store.save();
  store.appendLog({ level: 'info', msg: '批量复核：' + action + '，成功 ' + done.length + '，失败 ' + failed.length });
  return { action, done, failed, ok: done.length, total: items.length };
}

function missingList() {
  const out = [];
  (store.db.tasks || []).forEach((task) => {
    if(task.articleEmbed)return;
    (task.results || []).forEach((r) => {
      if (!r || r.state !== 'ok') return;
      if (r.verify && r.verify.state === 'missing') {
        out.push({ taskId: task.id, accountId: r.accountId, title: titleOf(task), tries: r.verify.tries, exhausted: !!r.verifyExhausted, at: r.verify.at, message: r.verify.message });
      }
    });
  });
  return out;
}

module.exports = { conf, setConf, due, checkOne, runNow, summary, stats, missingList, reviewList, review, reviewBatch, isRunning, DEFAULT };
