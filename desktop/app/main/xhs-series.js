'use strict';
// Desktop-only FIFO. Authority lives in memory. A checkpoint is only evidence,
// never a grant to run on application startup or when restoring a backup.
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const {hash,unsubmitted}=require('./release');
const {loadPlan,unchanged,guardHistory}=require('./xhs-series-plan');
const uuid=()=>crypto.randomUUID();
const pauseMessage='批次已暂停，请核对原清单和发布记录';
const noRetry='提交或回执不确定，请查作品管理，禁止重发';
function topicMiss(r){
 return r?.phase==='stopped'&&r.stopCode==='XHS_TOPIC_MISS'&&r.form?.topics?.includes(r.missedTopic)&&
  Array.isArray(r.history)&&r.history.length===1&&r.history[0]?.phase==='stopped'&&
  Number.isFinite(Date.parse(r.at))&&r.history[0].at===r.at&&r.history[0].message===r.message&&unsubmitted(r);
}
const paused=r=>r?.phase==='stopped'&&r.stopCode==='SERIES_PAUSED'&&unsubmitted(r)&&
 Array.isArray(r.history)&&r.history.at(-1)?.phase==='stopped'&&r.history.at(-1).at===r.at;
function readItem(s,entry,index,all){
 const rows=entry.attempts.map(id=>all.filter(x=>x.id===id));
 const result={title:entry.title,attempts:rows.length,state:'pending'};
 if(!rows.length)return result;
 const hold=(message=noRetry)=>({...result,state:'hold',message});
 if(rows.some(xs=>xs.length!==1))return hold();
 const hits=rows.map(xs=>xs[0]);
 for(const [i,r] of hits.entries()){
  if(!r||r.platform!=='xhs'||r.channel!=='xhs-series'||r.accountId!==s.accountId||r.name!==s.name||
     r.seriesId!==s.id||r.seriesIndex!==index||r.seriesAttempt!==i+1||r.reopenedFrom!==entry.attempts[i-1]||
     r.version!==entry.version||r.version!==hash([r.key,r.name,r.form])||!Array.isArray(r.media)||
     r.key!==hash([r.platform,r.accountId,r.media.map(m=>m?.sha)])||!Array.isArray(r.history)||!r.history.length||
     r.history.at(-1)?.phase!==r.phase||i&&!topicMiss(hits[i-1])&&!paused(hits[i-1]))return hold();
 }
 const r=hits.at(-1);
 result.releaseId=r.id;
 result.message=r.message;
 const misses=hits.filter(topicMiss).length;
 if(misses>2||misses===2&&!topicMiss(r))return hold();
 if(paused(r))return {...result,state:'pending',message:'预检已取消，重新核对原清单后方可继续'};
 if(topicMiss(r))return {...result,state:misses===1?'retry':'skipped',topic:r.missedTopic,stoppedAt:Date.parse(r.at)};
 if(r.phase==='stopped'&&unsubmitted(r))return hold(r.message||pauseMessage);
 const sent=Date.parse(r.dispatchedAt),attempt=Date.parse(r.attemptStartedAt);
 if(['published','review'].includes(r.phase)&&sent>=attempt&&attempt>=s.start&&sent<s.end&&sent<=Date.parse(r.at)&&
    r.platformSignal==='submitted'&&['click','page-changed'].includes(r.buttonEvent)&&
    r.history.filter(h=>h?.phase==='sending').length===1)
  return {...result,state:r.phase};
 return hold();
}
function summarize(s,db){
 const entries=s.entries.map((x,i)=>readItem(s,x,i,db.studioReleases||[]));
 const counts={published:0,review:0,hold:0,skipped:0,retry:0,pending:0};
 for(const e of entries)counts[e.state]++;
 const next=entries.findIndex(e=>['pending','retry'].includes(e.state));
 let block=entries.find(e=>e.state==='hold')?.message;
 if(!block&&counts.skipped&&!s.allowSkip)block='本批要求按顺序发布，当前稿件两次未匹配话题，已停止后续稿件';
 if(!block&&counts.skipped>=2)block='多篇话题预检失败，已暂停，请核对平台话题和编辑器';
 if(!block&&next>=0&&entries.slice(next+1).some(x=>x.attempts))block='批次顺序与回执不一致，需人工核对';
 return {entries,counts,next,block};
}
function checkpoint(dir){
 const file=path.join(dir,'xhs-series-state.json');
 const read=()=>{
  if(!fs.existsSync(file))return null;
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!data?.state?.id||!Array.isArray(data.state.entries)||data.check!==hash(data.state))throw Error('批次检查点不完整，已禁止自动执行');
  return data.state;
 };
 const save=(s,previous)=>{
  const tmp=file+'.'+uuid()+'.tmp';
  const lock=file+'.lock',fd=fs.openSync(lock,'wx',0o600);
  try{
   if(hash(read())!==hash(previous||null))throw Error('另一窗口已更新批次');
   fs.writeFileSync(tmp,JSON.stringify({state:s,check:hash(s)}),{flag:'wx',mode:0o600,flush:true});
   fs.renameSync(tmp,file);
  }finally{
   try{fs.unlinkSync(tmp)}catch{}
   fs.closeSync(fd);fs.unlinkSync(lock);
  }
 };
 return {read,save};
}
function create({store,driver,now=Date.now,schedule=setTimeout,unschedule=clearTimeout,disk=checkpoint(store.DATA_DIR),notify=()=>{}}){
 let state,approved,preview,timer,busy=false,fatal='',generation=0,currentIndex=-1;
 try{state=disk.read()}catch{fatal='批次检查点损坏，请先核对发布记录和本地文件'}
 const status=()=>{
  if(!state)return fatal?{phase:'paused',reason:fatal}:{phase:'idle'};
  const view=summarize(state,store.db);
  let phase=state.phase,reason=state.reason;
  if(phase==='active'&&!approved){phase='paused';reason='程序已重新启动。请选择原清单核对进度，旧批次不会自行启动'}
  if(now()>=state.end&&['paused','active'].includes(phase)){phase='expired';reason='发布时段已结束，剩余稿件不再执行'}
  if(fatal){phase='paused';reason=fatal}
  if(busy&&approved){
   phase='running';
   const item=view.entries[currentIndex];
   if(item&&item.state==='hold'){
    view.counts.hold--;view.counts.running=1;
    item.state='running';item.message='正在核对素材和平台回执';
   }
  }
  return {phase,reason,name:state.name,accountId:state.accountId,id:state.id,start:state.start,end:state.end,nextAt:state.nextAt,interval:state.interval,
   allowSkip:state.allowSkip,entries:view.entries,counts:view.counts};
 };
 function disarm(){
  approved=null;preview=null;generation++;
  unschedule(timer);timer=null;
 }
 function persist(s){
  try{disk.save(s,state);state=s}
  catch{disarm();fatal='批次进度写盘失败，已停止，请核对发布记录和可用空间';throw Error(fatal)}
 }
 function finish(phase,reason){
  disarm();
  if(state&&!fatal)persist({...state,phase,reason,nextAt:null});
  if(phase!=='complete')notify(fatal||reason);
  return status();
 }
 function bind(plan){
  if(state&&state.digest===plan.digest){
   if(state.phase==='ended')throw Error('本批已手动结束');
   return state;
  }
  if(state&&state.end>now()&&['active','paused'].includes(state.phase))throw Error('请先核对原清单或明确结束上批');
  return {id:uuid(),digest:plan.digest,start:plan.start,end:plan.end,name:plan.input.name,accountId:plan.input.accountId,
   interval:plan.interval,allowSkip:plan.allowSkip,entries:plan.items.map(x=>({title:x.form.title,version:x.version,attempts:[]}))};
 }
 function available(){
  if(fatal)throw Error(fatal);
  if(approved||busy)throw Error('已有批次运行中');
 }
 function verifyEvidence(s,pendingId){
  if(hash(disk.read())!==hash(state||null))throw Error('批次进度已变化，请核对后再继续');
  const ids=new Set(s.entries.flatMap(x=>x.attempts));
  if(store.DB_FILE&&fs.existsSync(store.DB_FILE)){
   const saved=JSON.parse(fs.readFileSync(store.DB_FILE,'utf8').replace(/^\uFEFF/,''));
   if(hash(saved.studioReleases||[])!==hash(store.db.studioReleases||[]))throw Error('内存与本地回执不一致，禁止继续');
  }else if(store.DB_FILE&&store.db.studioReleases?.length)throw Error('本地回执丢失，请先核对');
  if(!ids.size)return;
  const receipts=db=>(db.studioReleases||[]).filter(x=>ids.has(x.id));
  const rows=receipts(store.db);
  if(pendingId&&!rows.some(r=>r.id===pendingId))ids.delete(pendingId);
  if(rows.length!==ids.size||new Set(rows.map(r=>r.id)).size!==ids.size)throw Error(noRetry);
 }
 function reconcile(plan,s){
  if(now()>=s.end)throw Error('发布时段已结束');
  verifyEvidence(s);
  unchanged(plan,store.db);
  const last=guardHistory(store,plan,s);
  const view=summarize(s,store.db);
  if(view.block)throw Error(view.block);
  if(view.next===-1)throw Error('本批没有未执行稿件');
  const stopped=view.entries.reduce((at,e)=>e.stoppedAt?Math.max(at,e.stoppedAt+(e.state==='retry'?30000:s.interval)):at,0);
  return {...view,due:Math.max(s.start,stopped,s.notBefore||0,last?last+s.interval:0)};
 }
 async function inspect(file){
  available();preview=null;
  const plan=await loadPlan(file,store);
  available();
  const s=bind(plan),view=reconcile(plan,s);
  if(view.due>=s.end)throw Error('时段内已没有可用排期');
  const token=uuid();
  preview={plan,token,s,until:now()+600000};
  return {token,name:s.name,group:plan.input.group||'',start:s.start,end:s.end,interval:s.interval,allowSkip:s.allowSkip,
   due:view.due,entries:view.entries.map((v,i)=>({...v,form:plan.items[i].form,media:plan.items[i].media,version:plan.items[i].version}))};
 }
 function arm(at,reason){
  const nextAt=Math.max(at,now());
  if(nextAt>=state.end)return finish('expired','时段内已没有可用排期，未完成稿件不再执行');
  persist({...state,phase:'active',reason,nextAt});
  const id=generation;
  unschedule(timer);
  timer=schedule(()=>{if(id===generation)return tick()},Math.max(0,nextAt-now()));
  return status();
 }
 function activate(req){
  available();
  const p=preview;preview=null;
  if(!p||p.until<=now()||req?.token!==p.token||req.confirm!==true||
     !Array.isArray(req.versions)||hash(req.versions)!==hash(p.plan.items.map(x=>x.version)))throw Error('批次确认已失效，请重新核对');
  const view=reconcile(p.plan,p.s);
  if(view.due>=p.s.end)throw Error('时段内已没有可用排期');
  generation++;approved=p.plan;
  persist({...p.s,phase:'active'});
  return arm(view.due,'已核对，等待下一篇');
 }
 function live(plan){
  if(!approved||approved!==plan||fatal)throw Error(pauseMessage);
  if(now()<state.start||now()>=state.end)throw Error('当前不在发布时段');
  unchanged(plan,store.db);
 }
 async function tick(){
  if(!approved||busy)return;
  busy=true;
  const plan=approved;
  try{
   if(now()>=state.end)return finish('expired','发布时段已结束，剩余稿件不再执行');
   const view=reconcile(plan,state);
   if(view.due>now())return arm(view.due,'等待上次实际提交后的间隔');
   const index=view.next,item=plan.items[index],slot=state.entries[index];
   if(!driver?.ready?.())throw Error('桌面发布入口不可用，请检查程序版本或运行任务');
   await driver.check(plan.input);
   live(plan);
   const fresh=reconcile(plan,state);
   if(fresh.next!==index||fresh.due>now())throw Error('回执或排期发生变化，已停止');
   const id=uuid(),previous=slot.attempts.at(-1);
   const reference={id,seriesId:state.id,seriesIndex:index,seriesAttempt:slot.attempts.length+1,...(previous?{reopenedFrom:previous}:{})};
   // Reserve before upload. An interrupted reservation with no matching receipt
   // is deliberately not interpreted as proof of an unsubmitted attempt.
   const entries=state.entries.map((x,i)=>i===index?{...x,attempts:[...x.attempts,id]}:x);
   currentIndex=index;
   persist({...state,entries,nextAt:null,reason:'正在核对第 '+(index+1)+' 篇'});
   const guard=(phase,reserve=0)=>{
    live(plan);
    verifyEvidence(state,phase?undefined:id);
    const r=store.db.studioReleases?.find(x=>x.id===id);
    if(phase&&(!r||r.phase!==phase||r.seriesId!==state.id||r.version!==item.version||
       r.accountId!==state.accountId||hash(r.media)!==hash(item.media)||hash(r.form)!==hash(item.form)))throw Error(noRetry);
    const prior=summarize({...state,entries:entries.map((x,i)=>i===index?slot:x)},store.db);
    if(prior.block||prior.next!==index)throw Error(noRetry);
    const last=guardHistory(store,plan,state,id);
    if(last&&now()<last+state.interval)throw Error('距离上次提交的间隔不足');
    if(now()+reserve>=state.end)throw Error('已临近截止时间，停止提交');
   };
   let failure;
   try{await driver.run(item,reference,guard)}catch(e){failure=e}
   if(!approved)return;
   // Always rebuild from the journal, including when the driver threw.
   verifyEvidence(state);
   const after=summarize(state,store.db),result=after.entries[index];
   if(after.block||result.state==='hold')return finish('paused',after.block||noRetry);
   if(after.next===-1)return finish('complete',after.counts.skipped?'本批已结束，仍有话题未匹配的稿件':'本批已处理，请查各篇回执');
   live(plan);
   if(failure&&!['retry','skipped','published','review'].includes(result.state))throw failure;
   if(result.state==='retry'){
    persist({...state,notBefore:now()+30000});
    return arm(state.notBefore,'未匹配指定话题，30 秒后仅重新预检一次');
   }
   // A skipped slot never causes the next item to run early.
   const last=guardHistory(store,plan,state);
   const at=result.state==='skipped'?now()+state.interval:last+state.interval;
   persist({...state,notBefore:at});
   return arm(at,result.state==='skipped'?'已保留停止回执，按原间隔继续下一篇':'根据实际提交时间等待下一篇');
  }catch(e){
   if(approved){
    try{finish(now()>=state.end?'expired':'paused',/^[一-龥]/.test(e.message)?e.message:pauseMessage)}catch{notify(fatal||pauseMessage)}
   }else if(fatal)notify(fatal);
  }finally{busy=false;currentIndex=-1}
 }
 function halt(end=false){
  if(!state)return status();
  const result=finish(end?'ended':'paused',end?'本批已手动结束':'已暂停，正在提交的稿件请核对发布记录');
  driver?.cancel?.();
  return result;
 }
 return {inspect,activate,status,halt};
}
module.exports={create,summarize,topicMiss};
