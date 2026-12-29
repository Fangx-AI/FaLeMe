'use strict';
// 数据历史（趋势）+ 周报导出。全部写在自己机器上，不联网。
const fs = require('fs');
const path = require('path');
const { db, save, DATA_DIR } = require('./store');

function dayKey(d) {
  const t = d ? new Date(d) : new Date();
  const y = t.getFullYear();
  const m = String(t.getMonth() + 1).padStart(2, '0');
  const dd = String(t.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + dd;
}

function chinaDay(ago=0) {
  return new Date(Date.now()+28800000-ago*86400000).toISOString().slice(0,10);
}
function historyList() {
  if (!Array.isArray(db.statsHistory)) db.statsHistory = [];
  return db.statsHistory;
}

// 同一天同一账号只留一条（当天多次抓取以最后一次为准）
function record(accountId,data) {
  if(!accountId)return;
  const prev=historyList(),day=chinaDay(),at=new Date().toISOString();
  const changes={};
  for(const key of ['fans','likes','works','reads','plays','income'])if(Number.isFinite(data?.[key]))changes[key]=data[key];
  if(!Object.keys(changes).length)return;
  const i=prev.findIndex(x=>x.accountId===accountId&&x.day===day),list=prev.slice();
  const approx={...list[i]?.approx},times={...list[i]?.times},sources={...list[i]?.sources};
  for(const key of Object.keys(changes)){
    times[key]=at;
    sources[key]=data.source||'来源未标注';
  }
  changes.times=times;
  changes.sources=sources;
  for(const k of Object.keys(changes)){
    if(data.approx?.[k])approx[k]=data.approx[k];
    else delete approx[k];
  }
  changes.approx=approx;
  if('fans' in changes)changes.fanPeriod=data.fanPeriod||'';
  const row={...list[i],accountId,day,at,...changes};
  if(i>=0)list[i]=row;else list.push(row);
  db.statsHistory=list.slice(-5000);try{save(true)}catch(e){db.statsHistory=prev;throw e}return row;
}

function series(accountId, days) {
  const n = Math.max(1, Math.min(365, Number(days) || 30));
  const start=chinaDay(Math.trunc(n)-1),end=chinaDay();
  return historyList().filter(x=>(!accountId||x.accountId===accountId)&&x.day>=start&&x.day<=end)
    .sort((a,b)=>String(a.day).localeCompare(String(b.day)));
}

// An interval of N days needs two distinct endpoints N days apart.
// The display list holds only N dates. Look up the extra baseline separately.
function delta(list,accountId,days){
  const n=Math.max(1,Math.min(365,Math.trunc(Number(days)||30)));
  const start=chinaDay(n),end=chinaDay();
  const all=historyList().filter(h=>h.accountId===accountId);
  const on=day=>all.filter(h=>h.day===day);
  const first=on(start),last=on(end);
  const valid=(r,k)=>{
    const source=Object.hasOwn(r,'sources')?r.sources?.[k]:r.source??r.method;
    const at=Object.hasOwn(r,'times')?r.times?.[k]:r.at;
    return (source==='后台'&&!['模拟','报表','原记录'].includes(r.method)&&!['模拟','报表','原记录'].includes(r.source))&&!r.imported&&!r.simulated&&!r.demo&&
      (typeof at==='string'&&Number.isFinite(Date.parse(at))&&new Date(Date.parse(at)+28800000).toISOString().slice(0,10)===r.day)&&
      Number.isSafeInteger(r[k])&&r[k]>=0&&!r.approx?.[k];
  };
  const difference=k=>first.length===1&&last.length===1&&[first[0],last[0]].every(r=>valid(r,k))
    ?last[0][k]-first[0][k]:null;
  return {fans:difference('fans'),likes:difference('likes'),plays:difference('plays'),days:list.length};
}

function weekStart() {
  const t = new Date();
  const day = t.getDay() || 7; // 周一算第一天
  const monday = new Date(t.getFullYear(), t.getMonth(), t.getDate() - (day - 1), 0, 0, 0, 0);
  return monday;
}

function weekly() {
  const from = weekStart().getTime();
  const fromIso = new Date(from).toISOString();
  const tasks = (db.tasks || []).filter((t) => new Date(t.createdAt || 0).getTime() >= from);
  const okCount = tasks.reduce((n, t) => n + (t.results || []).filter((r) => r.ok).length, 0);
  const badCount = tasks.reduce((n, t) => n + (t.results || []).filter((r) => !r.ok && r.state !== 'manual').length, 0);
  const manualCount = tasks.reduce((n, t) => n + (t.results || []).filter((r) => r.state === 'manual').length, 0);
  const autoDm = Object.keys(db.autoReplyDone || {}).length;
  const autoCmt = Object.keys(db.autoCommentDone || {}).length;
  const accounts = (db.accounts || []).map((a) => {
    const hist = series(a.id, 14);
    const d = delta(hist,a.id,14);
    return {
      id: a.id,
      name: a.name,
      platform: a.platform,
      fans: a.stats?.fans ?? null,
      likes: a.stats?.likes ?? null,
      works: a.stats?.works ?? null,
      approx:{...a.stats?.approx},
      delta14: d,
      points: hist.length,
      at: (a.stats && a.stats.at) || a.statsAt || null,
    };
  });
  return {
    from: fromIso,
    to: new Date().toISOString(),
    tasks: tasks.length,
    publishOk: okCount,
    publishBad: badCount,
    publishManual: manualCount,
    autoDm,
    autoCmt,
    accounts,
  };
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function exportWeekly() {
  const w = weekly();
  const dir = path.join(DATA_DIR, 'exports');
  fs.mkdirSync(dir, { recursive: true });
  const day = dayKey();
  const file = path.join(dir, 'faleme-weekly-' + day + '.csv');
  const lines = [];
  lines.push(['发了么 周报', day, '数据来自本机记录，未上传'].map(csvCell).join(','));
  lines.push('');
  lines.push(['概览', '数值'].join(','));
  lines.push(['本周任务数', w.tasks].map(csvCell).join(','));
  lines.push(['发布成功', w.publishOk].map(csvCell).join(','));
  lines.push(['发布失败', w.publishBad].map(csvCell).join(','));
  lines.push(['待人工', w.publishManual].map(csvCell).join(','));
  lines.push(['私信自动回复数', w.autoDm].map(csvCell).join(','));
  lines.push(['评论自动回复数', w.autoCmt].map(csvCell).join(','));
  lines.push('');
  lines.push(['账号', '平台', '粉丝', '获赞', '作品', '近14天粉丝变化', '近14天获赞变化', '数据时间'].join(','));
  w.accounts.forEach((a) => {
    lines.push([
      a.name, a.platform,
      ...['fans','likes','works'].map(k=>a[k]==null?'':a.approx?.[k]?'约 '+a[k]:a[k]),
      a.delta14.fans, a.delta14.likes,
      a.at ? String(a.at).replace('T', ' ').slice(0, 19) : '未更新',
    ].map(csvCell).join(','));
  });
  lines.push('');
  lines.push(['账号', '日期', '粉丝', '获赞', '作品', '播放'].join(','));
  historyList().slice(-500).forEach((h) => {
    lines.push([(db.accounts.find((a) => a.id === h.accountId) || {}).name || h.accountId, h.day, ...['fans','likes','works','plays'].map(k=>h[k]==null?'':h.approx?.[k]?'约 '+h[k]:h[k])].map(csvCell).join(','));
  });
  // Excel 读中文要有 BOM
  fs.writeFileSync(file, '\ufeff' + lines.join('\r\n'), 'utf8');
  return { file, dir, rows: lines.length };
}

module.exports = { record, series, delta, weekly, exportWeekly, dayKey };
