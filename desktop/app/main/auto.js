'use strict';
/**
 * 私信自动回复 + 账号健康巡检。
 *
 * 自动回复的边界（写死在实现里，避免用户误解）：
 * - 只处理「私信」列表里已经加载出来的那些会话，不主动骚扰、不群发；
 * - 同一个会话默认只自动回一次（oncePerPeer），防止来回刷屏；
 * - 规则只匹配关键词（包含/完全相同），不做模糊猜测；没匹配到就不回。
 */
const store = require('./store');
const scrape = require('./scrape');
const publisher = require('./publisher');

const sleep = publisher.sleep;

const DEFAULT_CONF = {
  enabled: false,
  oncePerPeer: true,
  limit: 20,
  delayMs: 600,
  rules: [
    { keyword: '合作', reply: '收到～方便说下品牌和大概预算吗？我看下近期排期。', match: 'contains', on: true },
    { keyword: '预算', reply: '预算范围发我一下，我按价位给你排方案。', match: 'contains', on: true },
  ],
};


// 评论用同一套规则形状，但默认规则不同（评论更短、更碎）
const DEFAULT_COMMENT_CONF = {
  enabled: false,
  oncePerItem: true,
  limit: 20,
  delayMs: 600,
  rules: [
    { keyword: '收藏', reply: '谢谢收藏～有问题随时问我。', match: 'contains', on: true },
    { keyword: '求后续', reply: '已安排，关注我，更新会第一时间告诉你。', match: 'contains', on: true },
    { keyword: '怎么', reply: '具体卡在哪一步？你说下场景我按你的情况回。', match: 'contains', on: true },
  ],
};

// kind → 配置键 / 取数据 / 回复 / 去重键
const KIND_SPECS = {
  dm: {
    label: '私信',
    settingKey: 'autoReply',
    defaults: DEFAULT_CONF,
    doneKey: 'autoReplyDone',
    fetch: (id, limit) => scrape.fetchDms(id, limit),
    reply: (id, o, guard) => scrape.replyDm(id, o, guard),
    dedupeByText: false,
  },
  comment: {
    label: '评论',
    settingKey: 'autoComment',
    defaults: DEFAULT_COMMENT_CONF,
    doneKey: 'autoCommentDone',
    fetch: (id, limit) => scrape.fetchComments(id, limit),
    reply: (id, o, guard) => scrape.replyComment(id, o, guard),
    dedupeByText: true,
  },
};

function spec(kind) { return KIND_SPECS[kind === 'comment' ? 'comment' : 'dm']; }

function norm(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
}

function conf(kind) {
  const sp = spec(kind);
  const cur = (store.db.settings && store.db.settings[sp.settingKey]) || {};
  const merged = Object.assign({}, sp.defaults, cur);
  // Removing the last rule must not silently re-enable the example replies.
  merged.rules = Array.isArray(merged.rules) ? merged.rules.slice() : [];
  return merged;
}

// A successful disable ends the current round even if the switch is turned back
// on during an in-flight reply. Keep the two channels independent and in memory.
const lastStop = new Map();
function setConf(patch, kind) {
  const sp = spec(kind);
  const p = patch || {};
  const next = Object.assign({}, conf(kind), p);
  if (Array.isArray(p.rules)) {
    next.rules = p.rules.map((r) => ({
      keyword: String((r && r.keyword) || '').trim(),
      reply: String((r && r.reply) || '').trim(),
      match: (r && r.match) === 'exact' ? 'exact' : 'contains',
      on: r && r.on === false ? false : true,
    })).filter((r) => r.keyword && r.reply).slice(0, 50);
  }
  next.enabled = next.enabled === true;
  next.oncePerPeer = next.oncePerPeer !== false;
  next.limit = Math.max(1, Math.min(50, Number(next.limit) || 20));
  next.delayMs = Math.max(0, Math.min(10000, Number(next.delayMs) || 600));
  const prior=store.db.settings[sp.settingKey];
  store.db.settings[sp.settingKey] = next;
  try {store.save(true)} catch(e) {store.db.settings[sp.settingKey]=prior;throw e}
  if (prior?.enabled === true && !next.enabled) lastStop.set(sp, Symbol());
  global.__douyaEmit && global.__douyaEmit({ type: 'state', settings: store.db.settings });
  return next;
}

/** 命中第一条启用中的规则；没有就返回 null */
function pickRule(text, rules) {
  const t = norm(text);
  if (!t) return null;
  for (const r of rules || []) {
    if (!r || r.on === false) continue;
    const k = norm(r.keyword);
    if (!k) continue;
    if (r.match === 'exact' ? t === k : t.indexOf(k) >= 0) return r;
  }
  return null;
}

function peerKey(author) {
  return norm(author).replace(/[\s:：,，.。!！?？]/g, '');
}

function doneMap(kind) {
  const sp = spec(kind);
  if (!store.db[sp.doneKey] || typeof store.db[sp.doneKey] !== 'object') store.db[sp.doneKey] = {};
  return store.db[sp.doneKey];
}

function resetDone(kind) {
  const sp = spec(kind);
  store.db[sp.doneKey] = {};
  store.save();
  return { cleared: true, kind: kind === 'comment' ? 'comment' : 'dm' };
}

function renderReply(rule, dm) {
  return String(rule.reply || '')
    .replace(/\{\{\s*author\s*\}\}/g, dm.author || '')
    .replace(/\{\{\s*keyword\s*\}\}/g, rule.keyword || '');
}

function assertRun(kind,opts,accounts) {
  if(opts.dryRun===true)return;
  if(!['comment','dm'].includes(kind)||opts.dryRun!==false||opts.confirm!==true)
    throw Error('请先确认本轮回复的账号、规则及范围');
  if(!accounts.length||accounts.some(a=>!a||!a.name||a.loginState!=='ok'||a.provisional||a.identityMismatch||
    a.health?.ok===false||Date.parse(a.pauseUntil)>Date.now()||!store.db.accounts.includes(a)))
    throw Error('请选择已登录且可用的回复账号');
  const saved=store.db.settings?.[spec(kind).settingKey];
  if(saved?.enabled!==true||!Array.isArray(saved.rules)||!saved.rules.some(r=>r&&r.on!==false&&r.keyword&&r.reply))
    throw Error('请先启用并保存有效的回复规则');
}
const runs=new Set();
async function runForAccount(account, kind, opts) {
  const o=opts||{};
  assertRun(kind,o,[account]);
  const id=account.id;
  if(runs.has(id))throw Error('该账号已有回复任务');
  runs.add(id);
  try{return await runSelected(account,kind,o)}finally{runs.delete(id)}
}
async function runSelected(account, kind, opts) {
  const o = opts || {};
  const sp = spec(kind);
  const c = conf(kind);
  const rules = o.dryRun===true&&Array.isArray(o.rules) ? o.rules : c.rules;
  const start=JSON.stringify([account.id,account.name,account.platform,c.rules]);
  const initialStop = lastStop.get(sp);
  const stopped = () => !o.dryRun && (lastStop.get(sp) !== initialStop || store.db.settings?.[sp.settingKey]?.enabled !== true);
  const disabled = new Error(sp.label + '自动回复已停用，本轮已停止');
  const recheck=()=>{
    if (stopped()) throw disabled;
    assertRun(kind,o,[account]);
    if(start!==JSON.stringify([account.id,account.name,account.platform,conf(kind).rules]))throw Error('账号或规则已变化，请重新确认');
  };
  const active = (rules || []).filter((r) => r && r.on !== false && r.keyword && r.reply);
  if (!active.length) throw new Error('还没有可用的自动回复规则（关键词和回复语都要填）');

  const fetched = await sp.fetch(account.id, Math.max(1, Math.min(50, Number(o.limit) || c.limit)));
  const rows = (fetched && fetched.list) || [];
  const out = {
    kind: kind === 'comment' ? 'comment' : 'dm',
    label: sp.label,
    accountId: account.id,
    account: account.name,
    fetched: rows.length,
    matched: 0,
    replied: 0,
    pending: 0,
    skipped: 0,
    failed: 0,
    dryRun: !!o.dryRun,
    items: [],
  };
  const done = doneMap(kind);
  for (const row of rows) {
    if (stopped()) break;
    const rule = pickRule(row.text, active);
    if (!rule) continue;
    out.matched += 1;
    const key = sp.dedupeByText
      ? account.id + '|' + peerKey(row.author) + '|' + norm(row.text).slice(0, 60)
      : account.id + '|' + peerKey(row.author);
    const base = { author: row.author, text: row.text, keyword: rule.keyword, reply: renderReply(rule, row) };
    if (done[key]) {
      out.skipped += 1;
      out.items.push(Object.assign({}, base, { state: 'skip', why: sp.dedupeByText ? '这条评论已经自动回过' : '这个会话已经自动回过' }));
      continue;
    }
    if (o.dryRun) {
      out.items.push(Object.assign({}, base, { state: 'would-reply' }));
      continue;
    }
    try {
      recheck();
      if(kind==='dm'&&(!row.messageKey||row.replyState!=='ready')){
        out.skipped++;
        out.items.push({...base,state:'skip',why:row.replyHint||'未核实唯一的私信会话'});
        continue;
      }
      let r;
      if(kind==='comment'&&account.platform!=='demo'){
        if(!c.enabled||account.platform!=='xhs'||!row.ref||row.ambiguous||row.handled||row.answered||row.sending||row.hint!=='评论了你的笔记'){
          out.skipped++;out.items.push({...base,state:'skip',why:'仅处理已启用规则且已核实唯一原帖的待处理小红书评论'});continue;
        }
        r=await require('./comment-inbox').run(store,{action:'reply',id:account.id,key:row.key,author:row.author,match:row.text,text:base.reply,confirm:true},recheck);
      }else r=await sp.reply(account.id,{match:row.text,text:base.reply,author:row.author,messageKey:row.messageKey,confirm:true},recheck);
      if (r && r.verified===true) {
        done[key] = new Date().toISOString();
        out.replied += 1;
        out.items.push(Object.assign({}, base, { state: 'replied', steps: (r.steps || []).length }));
      } else {
        out.pending += 1;
        out.items.push({...base,state:'unverified',why:r?.message||'发送结果待核实，请打开原会话确认，勿重复发送'});
        break;
      }
    } catch (e) {
      if (e === disabled) {
        out.skipped++;
        out.items.push({...base,state:'skip',why:disabled.message});
        break;
      }
      out.failed += 1;
      out.items.push(Object.assign({}, base, { state: 'fail', why: e && e.message ? e.message : String(e) }));
      break;
    }
    // Finish accounting for the dispatched row before observing cancellation.
    if (stopped()) break;
    if (c.delayMs) await sleep(c.delayMs);
  }
  if (stopped()) out.stopReason = disabled.message;
  store.save();
  store.appendLog({
    level: out.failed||out.pending||out.stopReason ? 'warn' : 'info',
    msg: sp.label + '自动回复 · ' + account.name + '：读 ' + out.fetched + ' 条，命中 ' + out.matched
      + '，已回 ' + out.replied + '，待核实 ' + out.pending + '，跳过 ' + out.skipped + '，失败 ' + out.failed + (out.dryRun ? '（演练，未真发）' : '')
      + (out.stopReason ? '。' + out.stopReason : ''),
    accountId: account.id,
  });
  return out;
}

async function runMany(kind, accountIds, opts) {
  const o = opts || {};
  const ids = Array.isArray(accountIds) && accountIds.length ? accountIds : null;
  if(o.dryRun!==true&&(!ids||new Set(ids).size!==ids.length))throw Error('真跑前请明确选择回复账号');
  const targets = ids
    ? ids.map((id) => store.db.accounts.find((a) => a.id === id))
    : store.db.accounts.slice();
  if(targets.some(a=>!a))throw Error('目标账号已变化，请重新选择');
  assertRun(kind,o,targets);
  const snapshot=()=>JSON.stringify([targets.map(a=>[a.id,a.name,a.platform]),conf(kind).rules]);
  const original=snapshot();
  const results = [];
  for (const a of targets) {
    try {
      if(o.dryRun!==true&&original!==snapshot())throw Error('账号或规则已变化，已停止后续处理');
      const result=await runForAccount(a, kind, o);
      results.push(result);
      if(!o.dryRun&&(result.stopReason||result.pending||result.failed))break;
    } catch (e) {
      results.push({ kind: kind === 'comment' ? 'comment' : 'dm', accountId: a.id, account: a.name, error: e && e.message ? e.message : String(e) });
      if(!o.dryRun)break;
    }
  }
  const sum = results.reduce((acc, r) => ({
    fetched: acc.fetched + (r.fetched || 0),
    matched: acc.matched + (r.matched || 0),
    replied: acc.replied + (r.replied || 0),
    pending: acc.pending + (r.pending || 0),
    skipped: acc.skipped + (r.skipped || 0),
    failed: acc.failed + (r.failed || 0) + (r.error ? 1 : 0),
  }), { fetched: 0, matched: 0, replied: 0, pending:0, skipped: 0, failed: 0 });
  return { kind: kind === 'comment' ? 'comment' : 'dm', results, sum, dryRun: !!o.dryRun };
}

// ---------------- 账号健康巡检 ----------------

async function checkOne(account) {
  const settings = store.db.settings || {};
  const at = new Date().toISOString();
  // A separate browser profile cannot overrule a login page in the account tab.
  const expired = () => ({ok:false,at,message:'需要重新登录'});
  if (account.loginRequired) return expired();
  const before = account.health;
  const verifiedAgain = () => ['netease','xhs'].includes(account.platform) && account.health && account.health !== before;
  try {
    const r = await publisher.checkLogin(account, settings, { headless: true });
    if (account.loginRequired) return expired();
    if (verifiedAgain()) return account.health;
    account.health = {
      ok: !!r.ok,
      at,
      url: r.url || '',
      cookieHit: r.cookieHit || [],
      message: r.ok ? '登录有效' : '需要重新登录',
    };
    account.lastCheckAt = at;
    store.save();
    global.__douyaEmit && global.__douyaEmit({ type: 'state', accounts: store.db.accounts });
    return account.health;
  } catch (e) {
    if (account.loginRequired) return expired();
    if (verifiedAgain()) return account.health;
    account.health = { ok: false, at, message: '检查失败：' + (e && e.message ? e.message : String(e)) };
    account.lastCheckAt = at;
    store.save();
    global.__douyaEmit && global.__douyaEmit({ type: 'state', accounts: store.db.accounts });
    return account.health;
  }
}

async function patrol(accountIds) {
  const ids = Array.isArray(accountIds) && accountIds.length ? accountIds : null;
  const targets = ids
    ? ids.map((id) => store.db.accounts.find((a) => a.id === id)).filter(Boolean)
    : store.db.accounts.slice();
  const items = [];
  for (const a of targets) {
    const h = await checkOne(a);
    items.push({ accountId: a.id, name: a.name, platform: a.platform, ok: !!h.ok, message: h.message, at: h.at });
  }
  const bad = items.filter((x) => !x.ok);
  store.db.lastPatrolAt = new Date().toISOString();
  store.save();
  store.appendLog({
    level: bad.length ? 'warn' : 'info',
    msg: '账号巡检：' + items.length + ' 个账号，正常 ' + (items.length - bad.length) + '，需处理 ' + bad.length
      + (bad.length ? '（' + bad.map((x) => x.name).join('、') + '）' : ''),
  });
  return { items, total: items.length, bad: bad.length, at: new Date().toISOString() };
}

// ---------------- 定时巡检 ----------------
function patrolConf() {
  const s = store.db.settings || {};
  return {
    minutes: Math.max(0, Math.min(1440, Number(s.healthPatrolMinutes) || 0)),
    lastAt: store.db.lastPatrolAt || null,
  };
}

function setPatrolMinutes(m) {
  const v = Math.max(0, Math.min(1440, Number(m) || 0));
  store.db.settings.healthPatrolMinutes = v;
  store.save();
  global.__douyaEmit && global.__douyaEmit({ type: 'state', settings: store.db.settings });
  return patrolConf();
}

let patrolling = false;
function isPatrolling() { return patrolling; }

async function maybePatrol() {
  const c = patrolConf();
  if (!c.minutes || patrolling) return { due: false };
  const last = c.lastAt ? new Date(c.lastAt).getTime() : 0;
  if (Date.now() - last < c.minutes * 60000) return { due: false };
  patrolling = true;
  store.appendLog({ level: 'info', msg: '定时巡检开始（每 ' + c.minutes + ' 分钟一次）' });
  let res = null;
  try {
    res = await patrol(null);
  } catch (e) {
    store.appendLog({ level: 'warn', msg: '定时巡检失败：' + (e && e.message ? e.message : String(e)) });
  }
  patrolling = false;
  global.__douyaEmit && global.__douyaEmit({ type: 'patrol', res: res });
  return { due: true, res: res };
}

module.exports = {
  conf, setConf, pickRule, runForAccount, runMany, resetDone, renderReply,
  checkOne, patrol, patrolConf, setPatrolMinutes, maybePatrol, isPatrolling,
  DEFAULT_CONF, DEFAULT_COMMENT_CONF, KIND_SPECS,
};
