'use strict';
// 数据导入（恢复）：读 exported JSON，先算差异（dryRun），确认后再合并。
// 合并原则：按 id 匹配 —— 已有的更新、没有的新增；任务只补缺失的，不改已有任务的状态。
const fs = require('fs');
const path = require('path');
const store = require('./store');
const portable=require('./portable');

const SECTIONS = ['accounts', 'drafts', 'tasks', 'templates'];
const HISTORY_KEY = 'statsHistory';

function readExport(file) {
  const p = String(file || '').trim();
  if (!p) throw new Error('请选择要导入的 JSON 文件');
  if (!fs.existsSync(p)) throw new Error('文件不存在：' + p);
  let raw = '';
  try {
    raw = fs.readFileSync(p, 'utf8');
  } catch (e) {
    throw new Error('读文件失败：' + e.message);
  }
  let data = null;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error('不是合法的 JSON：' + e.message);
  }
  if (!data || typeof data !== 'object') throw new Error('文件内容不是对象');
  if (!data.data && !data.accounts) throw new Error('这不像发了么导出的文件（找不到 data/accounts）');
  const payload = data.data && typeof data.data === 'object' ? data.data : data;
  return { payload, file: p, exportedAt: data.exportedAt || null, version: data.version || null };
}

function diff(payload) {
  const out = {};
  SECTIONS.forEach((key) => {
    const incoming = Array.isArray(payload[key]) ? payload[key] : [];
    const current = Array.isArray(store.db[key]) ? store.db[key] : [];
    const curIds = new Set(current.map((x) => x && x.id).filter(Boolean));
    let add = 0;
    let update = 0;
    incoming.forEach((x) => {
      if (!x || !x.id) return;
      if (curIds.has(x.id)) update += 1;
      else add += 1;
    });
    if(['accounts','tasks'].includes(key))update=0;
    out[key] = { incoming: incoming.length, add, update, current: current.length };
  });
  const incHist = Array.isArray(payload[HISTORY_KEY]) ? payload[HISTORY_KEY] : [];
  const curHist = Array.isArray(store.db[HISTORY_KEY]) ? store.db[HISTORY_KEY] : [];
  const histSeen = new Set(curHist.map((h) => String(h && h.accountId) + '|' + String(h && h.day)));
  let histAdd = 0;
  incHist.forEach((h) => { if (h && !histSeen.has(String(h.accountId) + '|' + String(h.day))) histAdd += 1; });
  out[HISTORY_KEY] = { incoming: incHist.length, add: histAdd, update: incHist.length - histAdd, current: curHist.length };
  const incSettings = payload.settings && typeof payload.settings === 'object' ? payload.settings : null;
  out.settings = {
    incomingKeys: incSettings ? Object.keys(incSettings).length : 0,
    hasAiKey: !!(incSettings && incSettings.ai && incSettings.ai.apiKey),
    keys: incSettings ? Object.keys(incSettings) : [],
  };
  return out;
}

function mergeById(key, incoming, opts) {
  const list = Array.isArray(store.db[key]) ? store.db[key] : (store.db[key] = []);
  const byId = new Map(list.map((x) => [x && x.id, x]));
  let add = 0;
  let update = 0;
  (Array.isArray(incoming) ? incoming : []).forEach((x) => {
    if (!x || !x.id) return;
    const cur = byId.get(x.id);
    if(cur && (key==='accounts'||key==='tasks'))return;
    if(cur && key==='drafts' && store.db.tasks.some(t=>t.draftId===x.id&&['pending','running'].includes(t.status)))return;
    if(key==='accounts')x=portable.newAccount(x);
    if (!cur) {
      list.push(x);
      byId.set(x.id, x);
      add += 1;
      return;
    }
    // 已有条目：只覆盖「内容类」字段，不动本地登录态/健康检查等运行期状态
    const copy = Object.assign({}, x);
    Object.assign(cur, copy);
    update += 1;
  });
  return { add, update };
}

function apply(p, opts) {
  const o = opts || {};
  const parsed = readExport(p && p.path);
  const payload = portable.portable(parsed.payload);
  const preview = diff(payload);
  if (o.dryRun) {
    return { dryRun: true, file: parsed.file, exportedAt: parsed.exportedAt, version: parsed.version, diff: preview };
  }
  const history=require('./delivery-history').forDb(store.db);
  if(history) {
    if(store.db.tasks.some(t=>t.status==='running' && (t.deliveryCheck || t.kind==='image')))
      throw Error('请等待图文分发结束后再导入备份');
    history.remember(store.db);
    // A merge keeps local task status on ID collision. Preserve incoming evidence first.
    history.remember({...payload,drafts:payload.drafts||store.db.drafts,accounts:payload.accounts||store.db.accounts});
  }
  portable.pause(payload,history);
  const result = {};
  SECTIONS.forEach((key) => {
    result[key] = mergeById(key, payload[key], { keepProxy: o.keepProxy !== false });
  });
  const incHist = Array.isArray(payload[HISTORY_KEY]) ? payload[HISTORY_KEY] : [];
  if (incHist.length) {
    const hlist = Array.isArray(store.db[HISTORY_KEY]) ? store.db[HISTORY_KEY] : (store.db[HISTORY_KEY] = []);
    const seen = new Set(hlist.map((h) => String(h && h.accountId) + '|' + String(h && h.day)));
    let hAdd = 0;
    incHist.forEach((h) => {
      if (!h) return;
      const key = String(h.accountId) + '|' + String(h.day);
      if (seen.has(key)) return;
      seen.add(key);
      hlist.push(h);
      hAdd += 1;
    });
    hlist.sort((x, y) => String(x && x.day).localeCompare(String(y && y.day)));
    if (hlist.length > 5000) hlist.splice(0, hlist.length - 5000);
    result[HISTORY_KEY] = { add: hAdd, update: 0 };
  }
  store.db.settings.groups=portable.names(store.db,payload);
  result.settings={merged:false,includeAiKey:false};
  if(history)history.sync();
  store.save(true);
  return { dryRun: false, file: parsed.file, diff: preview, result };
}

module.exports = { readExport, diff, apply };
