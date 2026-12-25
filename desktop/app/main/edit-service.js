'use strict';
const {randomUUID}=require('crypto');
const {original,plan,summary}=require('./edit-plan');
const {commit,saveLog,unconfirmed}=require('./edit-commit');
const {hash}=require('./release');
function create({store,idle,lock,busy,close,partitionFor,otherBusy}){
 let active;
 const stop=b=>{if(b&&b===active){clearTimeout(b.timer);close(b.job);active=null;lock(false)}};
 function guard(b){
  if(active!==b||otherBusy()||store.db.tasks.some(t=>t.status==='running')||Date.now()>=b.deadline)throw Error('编辑操作已过期或有其他任务')
 }
 async function connect(b,p){
  const c=await require('./release-electron').editor(b.job,{...p.row,channel:'post-edit'},partitionFor,()=>active!==b||Date.now()>=b.deadline);
  guard(b);
  await require('./edit-manager').open(c,p);
  guard(b);
  return {c,d:require('./edit-driver').driver(c,p)}
 }
 const logFor=p=>store.db.studioEdits?.find(x=>x.noteId===p.noteId);
 const result=x=>({id:x.id,phase:x.phase,noteId:x.noteId,record:x.record,workUrl:x.workUrl,at:x.at,signal:x.signal,images:x.media.length});
 async function request(q){
  if(q.action==='edit-history'){
   const {noteId}=original(store.db,q.id);
   return (store.db.studioEdits||[]).filter(x=>x.noteId===noteId).map(result)
  }
  if(q.action==='edit-check')return {phase:'local',...summary(await plan(store.db,q.id,q.doc))};
  if(q.action==='edit-cancel'||q.action==='edit-confirm'){
   const b=active;
   if(!b||b.phase!=='ready'||q.id!==b.id)throw Error('没有匹配的待确认修改');
   if(q.action==='edit-cancel'){stop(b);return {phase:'cancelled',saved:false}}
   if(q.save!==true||!q.confirmation||q.confirmation!==b.confirmation)throw Error('原帖修改须单独确认');
   b.phase='saving';clearTimeout(b.timer);
   try{
    guard(b);
    if(b.job.checkDirect)await b.job.checkDirect();
    guard(b);
    const saved=await commit(store,b.c,b.p,b.d,b.ready,()=>guard(b));
    return result(saved)
   }finally{stop(b)}
  }
  if(!['edit-probe','edit-prepare','edit-review'].includes(q.action))throw Error('未知编辑操作');
  idle();if(busy())throw Error('有其他任务正在运行');
  lock(true);
  const b=active={job:{},id:randomUUID(),phase:'checking',deadline:Date.now()+240000};
  try{
   const p=b.p=await plan(store.db,q.id,q.doc);
   guard(b);
   const pending=unconfirmed(store,p),prev=logFor(p);
   if(q.action==='edit-prepare'&&store.db.studioEdits?.some(x=>x.noteId===p.noteId&&x.version===p.version&&x.phase==='verified'))throw Error('相同版本已保存，禁止重复提交');
   if(q.action==='edit-prepare'&&(q.stage!==true||p.version!==q.version||!q.revision||pending||prev?.version===p.version))throw Error('版本不符、已有相同修改或上次提交尚未核实');
   if(q.action==='edit-review'&&(!prev||prev.version!==p.version))throw Error('请使用最近提交的同一份稿件核对');
   let data;
   try{data=await connect(b,p)}
   catch(e){
    if(e.code!=='REVIEW')throw e;
    if(pending)saveLog(store,{...pending,phase:'review'});
    return {phase:'review',noteId:p.noteId,blocked:true}
   }
   const {c,d}=data;
   if(q.action!=='edit-prepare'){
    const diff=await d.check();
    const equal=!diff.append&&!diff.titleChanged&&!diff.bodyChanged;
    if(q.action==='edit-review'&&equal&&pending)saveLog(store,{...pending,phase:'verified',verifiedAt:new Date().toISOString()});
    return {phase:equal?'matched':pending?'unresolved':'inspected',...summary(p),diff}
   }
   b.phase='preparing';
   const ready=await d.stage(q.revision);guard(b);
   await require('./edit-commit').point(c,p,d,ready);guard(b);
   b.deadline=Date.now()+600000;
   const confirmation=hash([randomUUID(),p.version,ready.before.revision,ready.stamp]);
   Object.assign(b,{c,d,ready,confirmation,phase:'ready'});
   b.timer=setTimeout(()=>stop(b),600000);
   return {phase:'ready',id:b.id,...summary(p),diff:ready.before,confirmation,expiresAt:new Date(b.deadline).toISOString()}
  }finally{if(b.phase!=='ready')stop(b)}
 }
 return {request,status:()=>active?{phase:'busy',stage:'原帖编辑 · '+active.phase,editId:active.id}:null}
}
module.exports={create};

