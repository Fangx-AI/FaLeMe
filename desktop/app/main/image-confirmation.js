'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomBytes,createHash}=require('node:crypto');
const checks=require('./delivery-check');
const lifetime=5*60*1000;
const invalid=()=>Error('图文确认已失效或发布信息有变化，请重新核对');
function localFile(file, video=false) {
  if(typeof file!=='string' || !path.isAbsolute(file) || /^[/\\]{2}/.test(file) ||
     /[\0\r\n]/.test(file) || !(video ? /\.(?:mp4|mov|m4v|avi|webm|flv|mkv|wmv)$/i :
       /\.(?:jpe?g|png|webp|bmp|gif|avif|heic|heif)$/i).test(file))throw invalid();
  // Reject directory junctions before following any part of an imported path.
  const full=path.resolve(file),root=path.parse(full).root;
  if(full!==file.split('/').join(path.sep) || /^[/\\]{2}/.test(root) || full.slice(root.length).includes(':'))throw invalid();
  let current=root;
  for(const part of full.slice(root.length).split(path.sep)) {
    current=path.join(current,part);
    const stat=fs.lstatSync(current);
    if(current===full ? !stat.isFile() || !stat.size : !stat.isDirectory() || stat.isSymbolicLink())throw invalid();
  }
  return full;
}
function create({db,accountIsKept,platforms,platformUid,hasPlatformUid}) {
  const pending=new Map();
  function consume(id) {
    const record=pending.get(id);
    if(record) {
      pending.delete(id);
      clearTimeout(record.timer);
    }
    return record;
  }
  function describe(draft,ids,scheduledAt,preview) {
    if(draft?.kind!=='image' || !Array.isArray(draft.media) || !draft.media.length ||
        !Array.isArray(ids) || !ids.length || new Set(ids).size!==ids.length)throw invalid();
    if(scheduledAt!==null && (typeof scheduledAt!=='string' ||
       !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(scheduledAt) ||
       !(Date.parse(scheduledAt)>Date.now())))throw invalid();
    const files=draft.media.map(m=>localFile(preview || typeof m==='string' ? m : m?.path));
    const accounts=ids.map(id=>{
      const matches=db.accounts.filter(a=>a.id===id),a=matches[0];
      if(typeof id!=='string'||!id||matches.length!==1||!accountIsKept(a)||a.provisional||
         a.identityMismatch||a.identityUnverified||a.health?.ok===false||Date.parse(a.pauseUntil)>Date.now()||
         platforms.get(a.platform).loginOnly||(hasPlatformUid(a)&&!platformUid(a)))throw invalid();
      return {id,name:a.name,platform:a.platform};
    });
    const auto=db.settings.autoClick;
    if(typeof auto!=='boolean')throw invalid();
    const manualOnly=!auto||accounts.some(a=>a.platform==='xhs');
    const key=createHash('sha256').update(JSON.stringify([files,accounts,scheduledAt,auto])).digest('hex');
    return {accounts,manualOnly,scheduledAt,key};
  }
  function preview(p) {
    try {
      const {draft,accountIds,scheduledAt=null}=p;
      const {accounts,manualOnly,key}=describe(draft,accountIds,scheduledAt,true);
      const task={accountIds};
      checks.bind(db,task,draft,platformUid);
      const now=Date.now(),expires=now+lifetime;
      const confirmationId=randomBytes(32).toString('hex');
      const timer=setTimeout(()=>pending.delete(confirmationId),lifetime);
      timer.unref();
      pending.set(confirmationId,{key,expires,binding:task.deliveryCheck,timer});
      return {confirmationId,accounts,manualOnly,scheduledAt,expiresAt:new Date(expires).toISOString()};
    } catch { throw invalid(); }
  }
  function cancel(p) {
    consume(p?.confirmationId);
    return {ok:true};
  }
  function submit(p,enqueue,ctx) {
    const hasToken=!!(p && (Object.hasOwn(p,'confirmationId') || Object.hasOwn(p,'fromImagePreview')));
    const isHttpImageDraft=!!(ctx?.fromHttp && p && db.drafts.find(d=>d.id===p.draftId)?.kind==='image');
    if(!hasToken && !isHttpImageDraft)return enqueue(p);
    // Consume even on failure, before any validation or callbacks.
    const id=p.confirmationId,record=consume(id);
    try {
      if(!record || !Object.hasOwn(p,'confirmationId') || !Object.hasOwn(p,'fromImagePreview') ||
         p.fromImagePreview!==true || record.expires<=Date.now())throw invalid();
      const draft=db.drafts.find(d=>d.id===p.draftId);
      const actual=describe(draft,p.accountIds,p.scheduledAt===undefined?null:p.scheduledAt,false);
      if(actual.key!==record.key || JSON.stringify([p.risk,p.precheck]).includes(id))throw invalid();
      return enqueue({...p,accountIds:p.accountIds.slice()},record);
    } catch (err) {
      if(err?.code==='DUPLICATE_DELIVERY')throw Error('同一图文和账号已有排期或回执，请到发布记录重新核对，避免重复提交');
      throw invalid();
    }
  }
  return {preview,cancel,protect:enqueue=>(p,ctx)=>submit(p,enqueue,ctx)};
}
module.exports={create,localFile};
