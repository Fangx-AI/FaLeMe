'use strict';
const insight=require('./insights');
function summary(rows,p){
 const seen=new Set(),key=p.metric==='reads'?'reads':'playN';
 const records=rows.filter(r=>(!p.platform||r.platform===p.platform)&&(!p.scope||r.kind===p.scope))
   .sort((a,b)=>String(b.at).localeCompare(a.at))
   .filter(r=>{const k=r.platform+'|'+(r.url||r.id);if(seen.has(k))return false;seen.add(k);return true});
 const project=({id,title,name,kind,platform,url,time,approx,playN,reads,likeN,commentN,saveN,shareN})=>
   ({id,title,name,kind,platform,url,time,approx,playN,reads,likeN,commentN,saveN,shareN});
 const best=records.filter(r=>Number.isFinite(r[key])).sort((a,b)=>b[key]-a[key]).slice(0,10).map(project);
 const other=key==='reads'?'playN':'reads';
 return {best,hasOther:records.some(r=>Number.isFinite(r[other])),recent:best.length?[]:records.slice(0,8).map(project)};
}
async function execute(type,model,opts,now,index) {
 if(type==='warm')return true;
 if(type==='export')return require('./sheets').encode(model,opts);
 if(type==='digest')return insight.prepareDigest(model,now);
 if(type==='report')return insight.report(model,opts.days===7?7:1,now);
 if(type!=='analysis')throw Error('未知分析任务');
 const rows=index?index.select(model.rows,opts):model.rows;
 const counts=index?index.counts():undefined;
 const result=insight.build({...model,rows},opts,now,counts);
 if(opts.summary&&!result.ranks.length)result.summary=summary(rows,opts);
 return {...result,sites:model.sites,
  platforms:[...new Set([...model.accounts,...model.rows].map(r=>r.platform))]};
}
module.exports={execute};

