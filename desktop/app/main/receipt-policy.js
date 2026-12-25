'use strict';
// Only a positive, pre-submission failure can authorize a retry. Store no capabilities here.
const checks = require('./delivery-check');
const histories = require('./delivery-history');
const waiting = new Set(['unknown','review','submitted','in_review','manual','interrupted','sending','processing','pending','waiting','running']);
const uncertainText = /勿重复|禁止重发|待核|待确认|未收到.{0,5}回执|待人工|结果未知|已.{0,3}提交|审核中|已发布|已上线|已点击|未确认是否|回执.{0,3}(?:丢失|中断|未知)|\b(?:submitted|unknown|review|published)\b/i;
function dispatched(r) {
  return !!(r && (r.clickedAt || r.clicked || r.attemptStartedAt || r.dispatchedAt || r.workUrl || r.platformVerified ||
    r.userVerified || r.submitted || r.submittedAt || r.platformSignal || ['matched','online'].includes(r.verify?.state) ||
    [r.phase,r.mode,r.state,r.status].some(s=>waiting.has(s)||s==='published'||s==='ok') || uncertainText.test(r.message||'')));
}
function outcome(r, image) {
  if(!r || typeof r!=='object')return 'unknown';
  const signals=[r.phase,r.state,r.mode,r.status];
  if(signals.includes('review')||signals.includes('in_review'))return 'review';
  if(signals.includes('submitted'))return 'submitted';
  if(signals.includes('manual'))return 'manual';
  if(signals.some(s=>waiting.has(s)))return 'unknown';
  if(image && r.ok===true) {
    const positive=r.mode==='published' && r.beforeSubmit!==true &&
      signals.every(s=>s==null || s==='published' || s==='ok');
    return positive && !/失败|未发布|待核实|结果未知|审核中|超时|回执中断/.test(r.message||'') ? 'ok':'unknown';
  }
  if(r.ok===true&&r.mode!=='precheck')return 'ok';
  if(dispatched(r)||r.ok!==false)return 'unknown';
  if(image && r.beforeSubmit!==true && r.mode!=='need-login')return 'unknown';
  return ['fail','need-login','error'].includes(r.mode)||r.state==='fail'?'fail':'unknown';
}
function failed(r) {
  return r?.ok===false && ['fail','paused'].includes(r.state) && !dispatched(r)
    && (!r.mode || ['fail','need-login','error','paused'].includes(r.mode))
    && (!r.tries || (Array.isArray(r.tries)&&!r.tries.some(t=>t?.ok||dispatched(t))));
}
// Old external requests remain readable after a backup restore. They cannot
// be retried as ordinary tasks now that their one-time approval no longer exists.
const legacyRequest = src => !!src && ['hbVersion','hbRequestId','hbAccountName','hbLocalDemo'].some(k=>Object.hasOwn(src,k));
const eligibleTask = src => !!src && !legacyRequest(src) && !src.release && !src.articleEmbed && !src.bjh && !src.sohu && !src.dual &&
  ['failed','partial','manual'].includes(src.status) && Array.isArray(src.results) && Array.isArray(src.accountIds);
// A platform copy and its source share one delivery history, independent of schedule time.
function origin(db,id) {
  const seen=new Set();
  while(id && !seen.has(id)){
    seen.add(id);
    const parent=db.drafts.find(d=>d.id===id)?.multipostOf;
    if(!parent)break;
    id=parent;
  }
  return id;
}
function blocked(t,id,image) {
  if(!t.accountIds?.includes(id))return false;
  if(['running','pending','interrupted'].includes(t.status))return true;
  const rows=Array.isArray(t.results)?t.results.filter(r=>r?.accountId===id):[];
  if(!rows.length)return t.status!=='cancelled';
  const r=rows[0];
  if(rows.length!==1)return true;
  if(r.beforeSubmit===true && r.state==='skipped' && !dispatched(r))return false;
  return !failed(r) || (image && r.beforeSubmit!==true && r.state!=='paused');
}
function sameDraft(db,a,b) {
  if(origin(db,a.multipostOf||a.draftId)===origin(db,b.multipostOf||b.draftId))return true;
  if(a.deliveryCheck?.content && a.deliveryCheck.content===b.deliveryCheck?.content)return true;
  if(b.deliveryCheck?.editor)return a.deliveryCheck?.editor===b.deliveryCheck.editor;
  return checks.legacyMatches(db,b,a.deliveryCheck);
}
// Local account slots can change. Compare verified platform IDs when available.
function blocksTarget(db,task,id,t) {
  const key=task.deliveryCheck?.destinations?.[id];
  return Array.isArray(t.accountIds) && t.accountIds.some(other=>
    (other===id || (key && key===t.deliveryCheck?.destinations?.[other])) &&
    blocked(t,other,true) && sameDraft(db,task,t));
}
function conflict(db,task,id,others=db.tasks) {
  return others.some(t=>t!==task && blocksTarget(db,task,id,t));
}
function retryable(db,src,isKept,except) {
  if(!eligibleTask(src) || !db.drafts.some(d=>d.id===src.draftId&&['video','image'].includes(d.kind)))return [];
  return [...new Set(src.accountIds)].filter(id=>{
    const rows=src.results.filter(x=>x?.accountId===id), r=rows[0];
    if(rows.length!==1||!failed(r)||r.retriedBy&&r.retriedBy!==except?.id)return false;
    const a=db.accounts.find(x=>x.id===id);
    const draft=db.drafts.find(d=>d.id===src.draftId);
    const image=checks.isImage(draft);
    if(image) {
      if(blocked(src,id,true))return false;
      // A damaged local history disables retry, but must not hide the task list.
      try { if(histories.forDb(db)?.contains(src,id))return false; }
      catch { return false; }
    }
    if(!checks.matches(db,src,draft,a,false))return false;
    if(!a||a.identityMismatch||a.identityUnverified||a.provisional||a.loginState!=='ok'||isKept&&!isKept(a)||!['demo','xhs','douyin'].includes(a.platform)||
      a.health?.ok===false||Date.parse(a.pauseUntil)>Date.now()||r.name&&r.name!==a.name||
      r.platform&&r.platform!==a.platform||src.platform&&src.platform!==a.platform||
      src.xhs&&(src.xhs.accountId!==id||a.platform!=='xhs'||src.xhs.name&&src.xhs.name!==a.name))return false;
    return !db.tasks.some(t=>{
      if(t===src||t===except)return false;
      if(t.retryOf===src.id && t.accountIds?.includes(id))return true;
      if(image)return blocksTarget(db,src,id,t);
      return t.draftId===src.draftId && blocked(t,id,false);
    });
  });
}
function child(src,ids,nextId) {
  return {id:nextId('tr'),draftId:src.draftId,draftIds:src.draftIds,title:src.title,kind:src.kind,platform:src.platform,
    deliveryCheck:src.deliveryCheck,multipostOf:src.multipostOf,
    retryOf:src.id,requeueCount:(Number(src.requeueCount)||0)+1,accountIds:ids,manualOnly:true,retries:0,
    risk:src.risk||null,...(src.xhs&&ids.includes(src.xhs.accountId)?{xhs:src.xhs}:{}),
    scheduledAt:null,status:'pending',createdAt:new Date().toISOString(),results:[]};
}
function create({db,save,nextId,scheduler,accountIsKept,appendLog,platformUid,DATA_DIR}){
  const history=DATA_DIR && histories.open(db,DATA_DIR,{origin,blocked,platformUid});
  const idsFor=task=>retryable(db,task,accountIsKept);
  const emit=()=>global.__douyaEmit?.({type:'state',tasks:db.tasks,accounts:db.accounts});
  function insert(list) {
    if(!list.length)return;
    const before=db.tasks, marked=[];
    for(const t of list){
      const source=before.find(s=>s.id===t.retryOf);
      for(const r of source.results)if(t.accountIds.includes(r.accountId)){
        marked.push(r);r.retriedBy=t.id;
      }
    }
    db.tasks=[...list,...before];
    try{save(true)}catch(e){db.tasks=before;marked.forEach(r=>{delete r.retriedBy});throw e}
    emit();
  }
  async function retry(p){
    if(p?.all)throw Error('重试只允许选择明确失败且未提交的账号');
    const src=db.tasks.find(t=>t.id===p?.id);
    if(!src)throw Error('任务已不存在');
    const ids=idsFor(src).filter(id=>!Object.hasOwn(p,'accountId')||p.accountId===id);
    if(!ids.length)throw Error('没有可单独重试的失败账号，请核实回执、登录及后续任务');
    const task=child(src,ids,nextId);
    insert([task]);
    appendLog({level:'info',msg:'已单独重试 '+ids.length+' 个明确失败账号，仍需人工确认',taskId:task.id});
    const run=await scheduler.runTask(task.id);
    return {task,run,skipped:[]};
  }
  async function batch(p) {
    const ids=Array.isArray(p?.ids)?[...new Set(p.ids)]:[];
    if(!ids.length)throw Error('请先选择失败记录');
    const done=[],failed=[];
    for(const id of ids){
      try {
        const {task,run}=await retry({id});
        done.push({id,newId:task.id,accounts:task.accountIds.length,status:run?.status});
      }catch(e){failed.push({id,error:e.message})}
    }
    return {ok:true,done,failed,doneCount:done.length,failedCount:failed.length};
  }
  function requeue(p){
    const list=[],reserved=new Set();
    for(const src of db.tasks){
      if(p?.taskId&&p.taskId!==src.id)continue;
      const depth=Number(src.requeueCount||0);
      if(!Number.isInteger(depth)||depth<0||depth>=3)continue;
      const ids=idsFor(src).filter(id=>!reserved.has(JSON.stringify([src.draftId,id])));
      if(!ids.length)continue;
      ids.forEach(id=>reserved.add(JSON.stringify([src.draftId,id])));
      const task=child(src,ids,nextId);
      task.scheduledAt=new Date(Date.now()+[5,15,30][depth]*60000).toISOString();
      list.push(task);
    }
    insert(list);
    return {ok:true,moved:list.reduce((n,t)=>n+t.accountIds.length,0)};
  }
  function assertNew(draftIds,accountIds,at) {
    if(new Set(draftIds).size!==draftIds.length)throw Error('请去掉重复的稿件');
    const imageIds=draftIds.filter(id=>{
      const draft=db.drafts.find(d=>d.id===id);
      const image=checks.isImage(draft);
      if (draft && !checks.consistent(draft))throw Error('图文与视频素材类型不符，请重新核对');
      return image;
    });
    const roots=new Set(imageIds.map(id=>origin(db,id)));
    if(roots.size!==imageIds.length || (roots.size && db.tasks.some(t=>
      roots.has(origin(db,t.multipostOf||t.draftId)) && accountIds.some(id=>blocked(t,id,true)))))
      throw Object.assign(Error('同一图文和账号已有排期或回执，请查看发布记录，避免重复提交'),{code:'DUPLICATE_DELIVERY'});
    const when=at?Date.parse(at):null;
    const selected=new Set(accountIds), draftSet=new Set(draftIds.filter(id=>!imageIds.includes(id)));
    if(!draftSet.size)return;
    const exists=db.tasks.some(t=>{
      if(t.status==='cancelled'||!draftSet.has(t.draftId)&&!draftSet.has(t.multipostOf))return false;
      const matches=t.accountIds?.filter(id=>selected.has(id))||[];
      if(!matches.length)return false;
      const scheduled=Object.hasOwn(t,'requestedAt')?t.requestedAt:t.scheduledAt;
      const same=when===(scheduled?Date.parse(scheduled):null);
      if(same&&['running','pending'].includes(t.status))return true;
      if(t.status==='interrupted')return true;
      return matches.some(id=>{
        const r=t.results?.find(x=>x.accountId===id);
        return r && (same ? !failed(r) : !r.ok&&dispatched(r));
      });
    });
    if(exists)throw Object.assign(Error('同一稿件和账号已有排期或待核实回执，请查看发布记录，避免重复提交'),{code:'DUPLICATE_DELIVERY'});
  }
  function schedule(tasks,copies=[]) {
    if(!tasks.length)return;
    const staged=[];
    let archived;
    for(const task of tasks) {
      const draft=copies.find(d=>d.id===task.draftId)||db.drafts.find(d=>d.id===task.draftId);
      checks.bind(db,task,draft,platformUid);
      if(task.deliveryCheck && history)archived??=history.read();
      if(task.deliveryCheck && task.accountIds.some(id=>history?.contains(task,id,archived,draft)||conflict(db,task,id)||conflict(db,task,id,staged)))
        throw Object.assign(Error('同一图文和账号已有排期或回执，请查看发布记录，避免重复提交'),{code:'DUPLICATE_DELIVERY'});
      staged.push(task);
    }
    const oldTasks=db.tasks,oldDrafts=db.drafts;
    db.tasks=[...staged.reverse(),...oldTasks];
    if(copies.length)db.drafts=[...copies.slice().reverse(),...oldDrafts];
    try { if(save(true)===false)throw Error('排期未保存，请核对本机可用空间后重试'); }
    catch(e) { db.tasks=oldTasks; db.drafts=oldDrafts; throw e; }
  }
  function remove(tasks,drafts=[]) {
    const oldTasks=db.tasks,oldDrafts=db.drafts;
    if(tasks.some(t=>t.status==='running'))throw Error('任务正在执行，无法删除');
    if(history)history.remember({...db,tasks},true);
    db.tasks=oldTasks.filter(t=>!tasks.includes(t));
    db.drafts=oldDrafts.filter(d=>!drafts.includes(d.id));
    try { save(true); } catch(e) { db.tasks=oldTasks;db.drafts=oldDrafts;throw e; }
  }
  return {retry,batch,requeue,assertNew,schedule,remove,history,withActions:t=>eligibleTask(t)?{...t,retryableIds:idsFor(t)}:t};
}
module.exports={create,conflict,retryable,outcome,legacyRequest,dispatched};

