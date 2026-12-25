'use strict';
// The task list is editable and can be rolled back. Keep only irreversible lookup
// digests here. Never put an account name, post, path or login token in this file.
const fs = require('fs');
const path = require('path');
const {createHash} = require('crypto');
const opened = new WeakMap();
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const retired = t => hash(['closed',t.id]);
const invalid = '图文防重记录无法核对，已停止分发，请检查本地资料';
function validated(keys) {
  if(!Array.isArray(keys) || keys.some(k=>typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k)))throw Error(invalid);
  return keys;
}
function open(db,dir,{origin,blocked,platformUid}) {
  const file=path.join(dir,'image-delivery-history.json');
  let initialized=false;
  function fromDisk() {
    let keys=[];
    try {
      const saved=JSON.parse(fs.readFileSync(file,'utf8'));
      if(saved.version!==1 || saved.checksum!==hash(validated(saved.keys)))throw Error(invalid);
      keys=saved.keys;
      initialized=true;
    } catch(e) {
      if(initialized || e.code!=='ENOENT')throw Error(invalid);
    }
    return new Set(keys);
  }
  function read() {
    const keys=fromDisk();
    for(const k of validated(db.imageDeliveryHistory ?? []))keys.add(k);
    return keys;
  }
  // Claim the temp file exclusively BEFORE reading. Never steal another
  // writer's reservation, even when its process may have crashed.
  function update(change) {
    const tmp=file+'.tmp';
    let fd,owned=false;
    try {
      fd=fs.openSync(tmp,'wx');
      owned=true;
      const keys=fromDisk(),before=keys.size;
      for(const key of validated(db.imageDeliveryHistory ?? []))keys.add(key);
      const result=change(keys);
      const list=[...keys];
      if(keys.size!==before || result?.rewrite) {
        fs.writeFileSync(fd,JSON.stringify({version:1,keys:list,checksum:hash(list)}));
        fs.fsyncSync(fd);
        fs.closeSync(fd);fd=undefined;
        fs.renameSync(tmp,file);
        owned=false;
        initialized=true;
      }
      if(list.length || db.imageDeliveryHistory)db.imageDeliveryHistory=list;
      return result;
    } catch(e) {
      if(e.code==='EEXIST')throw Error('图文防重记录正在写入或上次写入中断，已停止提交，请核对');
      if(!e.code)throw e;
      throw Error('图文防重记录未保存，已停止操作，请检查本地空间和权限');
    } finally {
      if(fd!==undefined)fs.closeSync(fd);
      if(owned)fs.unlinkSync(tmp);
    }
  }
  function isImage(source,t) {
    return !!t.deliveryCheck || t.kind==='image' || source.drafts?.some(d=>d.id===t.draftId&&d.kind==='image');
  }
  // Legacy rows have no content digest. Use the original ordered file references
  // as a fallback without opening paths supplied by an imported backup.
  function pairs(source,t,id,lookup=false,draftOverride) {
    const draft=origin(source,t.multipostOf||t.draftId);
    const posts=[['draft',draft]];
    if(t.deliveryCheck?.content)posts.push(['content',t.deliveryCheck.content]);
    if(t.deliveryCheck?.editor)posts.push(['editor',t.deliveryCheck.editor]);
    if(lookup || !t.deliveryCheck?.editor) {
      const d=draftOverride || source.drafts?.find(d=>d.id===t.draftId);
      if(d?.media?.length) {
        const tags=Array.isArray(d.tags)?d.tags:String(d.tags||'').split(/[,，\s]+/).filter(Boolean);
        const paths=d.media.map(m=>typeof m==='string'?m:m?.path);
        posts.push(['legacy',d.title||'',d.body||'',tags,paths]);
        const checks=require('./delivery-check');
        posts.push(['legacy-editor',checks.editor(d),paths]);
        if(!lookup && !t.deliveryCheck?.editor && (!t.title || t.title===d.title)) {
          const fingerprint=checks.localLegacyEditor(dir,d);
          if(fingerprint)posts.push(['editor',fingerprint]);
        }
      }
    }
    const targets=[['local',id]];
    let destination=t.deliveryCheck?.destinations?.[id];
    if(!t.deliveryCheck) {
      const account=source.accounts?.find(a=>a.id===id);
      const uid=platformUid?.(account);
      if(uid)destination=hash([account.platform,uid]);
    }
    if(destination)targets.push(['platform',destination]);
    return posts.flatMap(post=>targets.map(target=>hash([post,target])));
  }
  function contains(t,id,keys=read(),draftOverride) {
    return pairs(db,t,id,true,draftOverride).some(k=>keys.has(k));
  }
  // Write BEFORE crossing into the publisher. A crash leaves a block. Only a
  // conclusive pre-submit failure can release the keys from this attempt.
  function reserve(t,id) {
    const attempt=pairs(db,t,id);
    return update(keys=>{
      if(contains(t,id,keys))return null;
      keys.add(retired(t));
      attempt.forEach(k=>keys.add(k));
      let released=false;
      return ()=>{
        if(released)throw Error('重复释放提交记录，已停止操作');
        released=true;
        update(current=>{
          attempt.forEach(k=>current.delete(k));
          return {rewrite:true};
        });
      };
    });
  }
  function close(t) {
    if(!isImage(db,t))return;
    update(keys=>{keys.add(retired(t))});
  }
  function remember(source,removed=false) {
    update(keys=>collect(keys,source,removed));
  }
  function collect(keys,source,removed) {
    for(const key of validated(source.imageDeliveryHistory ?? []))keys.add(key);
    for(const t of source.tasks||[]) {
      if(!isImage(source,t))continue;
      const untouched=t.status==='pending'&&!t.startedAt&&!t.finishedAt&&!t.results?.length;
      if(untouched && !removed)continue;
      keys.add(retired(t));
      if(untouched)continue;
      for(const id of t.accountIds||[]) {
        if(blocked(t,id,true))pairs(source,t,id).forEach(k=>keys.add(k));
      }
    }
  }
  function restorePending(t,keys) {
    if(t.status!=='pending'||!isImage(db,t)||t.startedAt||t.finishedAt||t.results?.length)return false;
    keys??=read();
    if(!keys.has(retired(t)))return false;
    const seen=t.accountIds.filter(id=>contains(t,id,keys));
    t.status=seen.length?'manual':'cancelled';
    t.error=seen.length?'历史任务可能已提交，请到平台核实，未自动重发':'旧排期已停止，如需发布请重新排期';
    t.results=t.accountIds.map(accountId=>seen.includes(accountId)
      ? {accountId,state:'unknown',ok:false,message:t.error}
      : {accountId,state:'skipped',ok:false,beforeSubmit:true,message:'旧排期已停止，本次未提交'});
    return true;
  }
  function reconcile() {
    const keys=read();
    let changed=false;
    for(const t of db.tasks) {
      if(restorePending(t,keys))changed=true;
      if(t.status!=='interrupted' || !t.deliveryCheck || !Array.isArray(t.results))continue;
      for(const accountId of t.accountIds||[]) {
        if(t.results.some(r=>r?.accountId===accountId))continue;
        t.results.push({accountId,state:'unknown',ok:false,
          message:'任务中断，未取得此账号的回执，请在平台核实，未自动重发'});
        changed=true;
      }
    }
    return changed;
  }
  function sync() {
    remember(db);
    return reconcile();
  }
  const history={read,contains,reserve,close,remember,restorePending,sync};
  opened.set(db,history);
  return history;
}
module.exports={open,forDb:db=>opened.get(db)};
