'use strict';
// Independent of the daily account collector. Only public XHS video searches and AI profiles.
const {day}=require('./peer-time');
const periods={query:15*60000,peer:60*60000};
const gated=/验证|登录|受限|频繁|限制|验证码|权限|拒绝|授权|风控|访问异常|操作异常|captcha|429|403/i;
function sources(d) {
 return {
  query:d.queries.filter(q=>q.platform==='xhs'&&!q.local&&['hot','latest'].includes(q.sort)).map(q=>q.id),
  peer:d.peers.filter(p=>p.platform==='xhs'&&p.group==='ai'&&!p.archive&&!p.digest).map(p=>p.id)
 };
}
function busy(db,now) {
 return (db.studioReleases||[]).some(r=>['preparing','ready','sending'].includes(r.phase))||
  (db.tasks||[]).some(t=>['running','publishing','sending','preparing'].includes(t.status)||
   (t.status==='pending'&&(!t.scheduledAt||Date.parse(t.scheduledAt)<=now+10*60000)));
}
function create({read,save,run,occupied,top,abort,now=Date.now}) {
 let running=false;
 const state=()=>read().peerWatch||{enabled:false};
 function write(patch) {
  const d=read(),next={...state(),...patch,revision:(state().revision||0)+1};
  save({...d,peerWatch:next});
 }
 function status(){return {...state(),running}}
 function pause(reason) {write({enabled:false,reason,nextQuery:null,nextPeer:null})}
 function configure(enabled) {
  if(typeof enabled!=='boolean')throw Error('请指定小红书后台更新开关');
  if(!enabled){pause('');if(running)abort();return status()}
  if(state().enabled)return status();
  if(running)throw Error('请等待本轮结束');
  const d=read(),ids=sources(d),t=now();
  if(!ids.query.length&&!ids.peer.length)throw Error('请先添加小红书关键词或 AI 博主');
  // Respect the previous profile pass on initial activation.
  const last=ids.peer.map(id=>Date.parse(d.logs.find(l=>l.id===id&&l.ok)?.at)||0);
  const next=last.length?Math.max(t,Math.min(t+periods.peer,Math.min(...last)+periods.peer)):null;
  write({enabled:true,reason:'',nextQuery:ids.query.length?t:null,nextPeer:next,failures:0,newTop:null});
  return status()
 }
 function block(error){
  if(state().enabled&&gated.test(error||''))pause('小红书需要登录或验证，请核对后恢复');
 }
 async function tick(){
  const plan=state(),t=now();
  if(!plan.enabled||running||occupied())return;
  const query=plan.nextQuery==null||plan.nextQuery<=t,peer=plan.nextPeer==null||plan.nextPeer<=t;
  if(!query&&!peer)return;
  const ids=sources(read()),batch=[...(query?ids.query:[]),...(peer?ids.peer:[])];
  if(!batch.length){
   if(!ids.query.length&&!ids.peer.length)pause('请添加关键词或博主后恢复');
   return
  }
  running=true;
  try{
   const prior=new Set(top());
   write({...(query?{nextQuery:t+periods.query}:{}),...(peer?{nextPeer:t+periods.peer}:{}),started:t});
   const result=await run(batch);
   if(!state().enabled)return;
   if(result.cancelled){pause('本轮已停止，后台更新已暂停');return}
   const gate=result.items.find(x=>!x.ok&&gated.test(x.error));
   if(gate){block(gate.error);return}
   const end=now(),success=result.items.filter(r=>r.ok);
   const failures=success.length?0:(plan.failures||0)+1;
   const patch={finished:end,failures,failed:result.fail,read:success.length,
    newTop:success.length&&day(t)===day(end)?top().filter(url=>!prior.has(url)).length:null};
   if(success.length)patch.lastSuccess=end;
   if(!ids.query.length)patch.nextQuery=null;
   if(!ids.peer.length)patch.nextPeer=null;
   write(patch);
   if(failures>=3)pause('连续三轮未读到数据，请检查采集记录');
  }catch(e){
   if(state().enabled)pause('后台更新异常，请检查采集记录后恢复');
   throw e
  }finally{running=false}
 }
 return {status,configure,tick,block};
}
module.exports={create,busy,sources,gated};
