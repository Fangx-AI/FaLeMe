'use strict';
const {identify}=require('./dual-editor');
const valid=(p,s)=>p==='zhihu'?/^https:\/\/zhuanlan\.zhihu\.com\/p\/\d+\/?$/.test(s):/^https:\/\/www\.toutiao\.com\/(?:item|article)\/\d+\/?$/.test(s);
async function review(wc,p,titles){
 const {name,items}=await identify(wc,p);
 return {name,results:titles.map(title=>{
  const matches=items.filter(x=>x.title===title);
  if(matches.length!==1)return {matched:false};
  const {url,status,excerpt}=matches[0];
  return {matched:true,title,status,url,excerpt,time:excerpt.match(/\d{2}-\d{2}\s+\d\d:\d\d/)?.[0]||''}
 })};
}
function reconcile(store,taskId,name,hit){
 const task=store.db.tasks.find(t=>t.id===taskId&&t.dual?.clicked);
 if(!task||!['submitted','interrupted'].includes(task.status)||!hit?.matched||hit.title!==task.title||task.results.length!==1||task.dual.publisher!==name)return false;
 const {platform,clickedAt}=task.dual;
 if(!['zhihu','toutiao'].includes(platform)||!name||!clickedAt||!['审核中','已发布','未通过','审核未通过','仅我可见','已下架'].includes(hit.status))return false;
 const live=hit.status==='已发布';
 if(live&&(!valid(platform,hit.url)||store.db.tasks.some(t=>t.id!==taskId&&t.dual?.url===hit.url)))return false;
 const draft=store.db.drafts.find(d=>d.id===task.draftId);
 if(!draft||!draft.body||require('./dual-plan').key(draft.body)!==task.dual.hash)return false;
 if(platform==='zhihu'){
  if(!hit.excerpt?.replace(/\s/g,'').includes(draft.body.replace(/\s/g,'').slice(0,16)))return false;
 }else{
  const when=new Date(Date.parse(clickedAt)+28800000);
  if(!Number.isFinite(when.getTime()))return false;
  if(!/^\d\d-\d\d \d\d:\d\d$/.test(hit.time)||!Number.isFinite(Date.parse(when.getUTCFullYear()+"-"+hit.time.replace(" ","T")+"+08:00"))||Math.abs(Date.parse(when.getUTCFullYear()+'-'+hit.time.replace(' ','T')+'+08:00')-Date.parse(clickedAt))>600000)return false;
 }
 const now=new Date().toISOString();
 const copy={...task,status:live?'done':'submitted',dual:{...task.dual,received:true,receiptAt:task.dual.receiptAt||now,checkedAt:now,status:hit.status,url:live?hit.url:''},results:task.results.map(r=>({...r,state:live?'ok':'submitted',ok:live,platformVerified:live,workUrl:live?hit.url:'',message:(platform==='zhihu'?'知乎':'头条号')+'作品管理 · '+hit.status}))};
 if(live)copy.finishedAt=now;
 const prev=store.db.tasks;store.db.tasks=prev.map(t=>t===task?copy:t);
 try{store.save(true)}catch(e){store.db.tasks=prev;throw e}
 return true
}
module.exports={review,reconcile,valid};