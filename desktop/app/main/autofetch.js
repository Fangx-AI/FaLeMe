'use strict';
// 每天到点自动抓一次账号数据（粉丝/获赞/作品），串行、不占界面。
const { db, save, appendLog } = require('./store');
const center = require('./center');

const DEFAULT = { enabled: false, at: '09:00', fetchWorks: true };

function conf() {
  const c = Object.assign({}, DEFAULT, (db.settings && db.settings.autoFetch) || {});
  // 时间必须是 HH:MM
  if (!/^\d{1,2}:\d{2}$/.test(String(c.at || ''))) c.at = DEFAULT.at;
  return c;
}

function setConf(patch) {
  const next = {...conf(),enabled:!!patch?.enabled,at:patch?.at||conf().at,fetchWorks:true,retry:null};
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(next.at))throw Error('时间必须是 HH:MM');
  if (!/^\d{1,2}:\d{2}$/.test(String(next.at || ''))) {
    const e = new Error('时间要写成 HH:MM，例如 09:30');
    throw e;
  }
  next.enabled = !!next.enabled;
  const previous=db.settings.autoFetch;db.settings.autoFetch=next;
  try{save(true)}catch(e){db.settings.autoFetch=previous;throw e}
  appendLog({ level: 'info', msg: '每日自动抓取：' + (next.enabled ? '开启，每天 ' + next.at : '关闭') });
  return next;
}

function todayAt(hm) {
  const parts = String(hm).split(':');
  const h = Math.max(0, Math.min(23, Number(parts[0]) || 0));
  const m = Math.max(0, Math.min(59, Number(parts[1]) || 0));
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate(), h, m, 0, 0).getTime();
}

function due() {
  const c = conf();
  if (!c.enabled) return false;
  const target = todayAt(c.at);
  const last = c.lastRunAt ? new Date(c.lastRunAt).getTime() : 0;
  return Date.now() >= target && last < target;
}

let running = false;
function isRunning() { return running; }

function savePlan(changes){
 const before=db.settings.autoFetch;
 db.settings.autoFetch={...conf(),...changes};
 try{save(true)}catch(e){db.settings.autoFetch=before;throw e}
}
async function run(opts={}){
 if(running||center.progress())throw Error('正在采集');
 running=true;
 try{
  const auto=conf();
  const out=await center.run(opts.retry?{kind:'retry',batch:opts.retry}:{kind:'daily'});
  if(!out.cancelled||opts.auto){
   const batch=out.items.filter(x=>x.retryable).map(center.jobKey);
   const attempt=opts.retry?(auto.retry?.attempt||0)+1:0;
   const canRetry=opts.auto&&!out.cancelled&&batch.length&&attempt<2&&conf().enabled;
   const retry=canRetry?{batch,attempt,at:new Date(Date.now()+(attempt?30:5)*60000).toISOString()}:null;
   savePlan({lastRunAt:new Date().toISOString(),retry});
  }
  appendLog({level:out.fail?'warn':'info',msg:'采集完成，成功 '+out.ok+' 项，失败 '+out.fail+' 项'});
  return out;
 }finally{running=false}
}
async function maybeRun(){
 if(running||center.progress()||!conf().enabled)return;
 if(due())return run({auto:true});
 const retry=conf().retry;
 if(!retry||Date.parse(retry.at)>Date.now())return;
 const allowed=new Set(center.failedJobs().map(center.jobKey));
 const batch=retry.batch.filter(k=>allowed.has(k)&&center.data().logs.find(x=>center.jobKey(x)===k)?.retryable);
 if(!batch.length){savePlan({retry:null});return}
 return run({auto:true,retry:batch});
}
module.exports = { conf, setConf, due, run, maybeRun, isRunning, DEFAULT };
