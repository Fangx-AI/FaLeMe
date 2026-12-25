'use strict';
const {plan}=require('./dual-plan'),flow=require('./dual-flow'),{wait}=require('./dual-editor');
const {randomUUID}=require('crypto');
const jobs=new Map();
async function batch({db,save,api,params,wc,notify=()=>{},driver=flow,sleep=wait}){
 if(jobs.has(params.id))throw Error('已有图文任务正在运行');
 const {items,account,gap}=plan(db,params);
 const a=account.id,results=[],batchId=randomUUID();
 const job={platform:account.platform,batchId,index:0,total:items.length,stop:false,stage:'正在准备'};
 jobs.set(a,job);const stop=()=>job.stop||wc.isDestroyed();
 const progress=stage=>{job.stage=stage;notify({...job})};
 try{
  for(const item of items){
   if(stop())break;
   job.index=item.index+1;
   let taskId,attempt,clicked=false,submitted=false;
   const record=(state,message)=>api['publish.articleResult']({taskId,accountId:a,attempt,state,message});
   function mark(patch){
    const t=db.tasks.find(t=>t.id===taskId);
    if(!t)throw Error('任务已被移除');
    const old=t.dual;const r=t.results[0],previous=r.message;t.dual={...old,...patch};
    if(patch.received)r.message='已取得'+(account.platform==='zhihu'?'知乎':'头条号')+'提交回执，待核实上线';
    if(patch.clicked)r.message='已记录提交意图，请勿重复提交';
    try{save(true)}catch(e){t.dual=old;r.message=previous;throw e}
   }
   try{
    {
     const recent=db.tasks.filter(t=>t.accountIds?.includes(a)).flatMap(t=>[t.createdAt,...(t.results||[]).filter(r=>r.accountId===a).map(r=>r.at)]).map(t=>Date.parse(t)).filter(Number.isFinite);
     const deadline=(recent.length?Math.max(...recent):0)+1000*(gap+1);
     while(Date.now()<deadline&&!stop()){
      progress('等待发布间隔 '+Math.ceil((deadline-Date.now())/1000)+' 秒');await sleep(1000)
     }
    }
    if(stop())break;
    const live=plan(db,{id:a,items:[item]}).account;
    if(live.platform!==account.platform||live.name!==account.name)throw Error('账号发生变化');
    ({taskId}=api['publish.articleBegin']({accountIds:[a],title:item.title,body:item.body}));
    attempt=randomUUID();record('running');mark({batchId,platform:account.platform,publisher:params.identity?.name,index:item.index,total:items.length,hash:item.hash,ai:item.ai});
    const ctx={item,wc,identity:params.identity,stop,progress,account:live,beforeClick:()=>{
      if(stop())throw Error('已停止');
      const active=db.accounts.find(x=>x.id===a&&x.platform===account.platform&&x.loginState==='ok');
      if(!active||active.name!==live.name||Date.parse(active.pauseUntil)>Date.now()||active.health?.ok===false)throw Error('账号发生变化，停止提交');
      mark({clicked:true,clickedAt:new Date().toISOString()});clicked=true;
    }};
    await driver.prepare(ctx);
    if(stop())throw Error('已停止');
    const out=await driver.submit(ctx);
    if(!clicked||!out?.submitted)throw Error('提交结果未知');
    submitted=true;record('submitted');mark({received:true,status:out.status||'已提交审核',receiptAt:new Date().toISOString()});
    results.push({index:item.index,submitted:true,status:out.status||'已提交，待核实上线'});
    progress('已收到平台回执');
   }catch(e){
    const message=String(e.message||'操作未完成').replace(/https?:\S+/g,'').slice(0,90);
    if(taskId&&attempt&&!submitted)try{record(clicked?'interrupted':'fail',message)}catch{}
    results.push({index:item.index,submitted,uncertain:clicked&&!submitted,error:message});progress(message);break;
   }
  }
  return {batchId,results,stopped:stop(),total:items.length};
 }finally{jobs.delete(a)}
}
module.exports={batch,status:()=>jobs.size?{...jobs.values().next().value}:null,stop:()=>{for(const j of jobs.values())j.stop=true}};