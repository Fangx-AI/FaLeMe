'use strict';
const path = require('node:path');
const fs = require('node:fs');
const {createHash, randomUUID} = require('node:crypto');
const images = require('./image-confirmation');
const checks = require('./delivery-check');
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fileOf = m => typeof m === 'string' ? m : m?.path;
const invalid = () => Error('跳过记录、稿件或账号已变化，请重新核对');
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const owner = a => digest([a.id,a.platform,a.platformUid,a.uid]);
const targets = (db, platform, selected) => db.accounts.filter(a => a.platform===platform && selected.has(a.id));

// Stage skips and the other platforms' tasks as one strict store write.
function create(deps) {
  const {db, nextId, receipts, save, skipKey, accountIsKept, platforms, platformUid,
    hasPlatformUid, assertPublishPace, mediaGateForDraft, UPLOAD_DIR} = deps;
  const pending = new Map();
  // Separate namespace: a skip preview cannot be redeemed via ordinary tasks.create.
  const image = images.create(deps);

  function commit(rows, tasks=[], copies=[]) {
    const old = db.multipostSkips;
    db.multipostSkips = rows;
    try {
      if (tasks.length) receipts.schedule(tasks,copies);
      else if (save(true)===false) throw Error('跳过记录未保存，请核对本机可用空间后重试');
    } catch (e) { db.multipostSkips = old; throw e; }
  }
  function batch(selected, skipped) {
    if ([...selected].some(id=>db.accounts.filter(a=>a.id===id).length!==1)) throw invalid();
    const rows = [];
    function skip(draft,platform,reason,targetAt,override={}, sent=[]) {
      const accounts = targets(db,platform,selected).filter(a=>!sent.includes(a.id));
      if (!accounts.length) {
        // Platform checkboxes can include platforms with no selected recipients.
        // Report the omission without creating an unbound, actionable skip.
        if (!sent.length) skipped.push({draftId:draft.id,platform,reason:'未选择该平台账号'});
        return;
      }
      const edits = {};
      for (const key of ['title','body','tags']) if (override[key]) edits[key] = override[key];
      const row = {
        id:nextId('sk'), at:new Date().toISOString(), targetAt, draftId:draft.id,
        kind:draft.kind, platform, reason, status:'open', resolvedAt:null,
        accountIds:accounts.map(a=>a.id), accountNames:accounts.map(a=>a.name),
        owners:accounts.map(owner), edits
      };
      rows.push(row);
      skipped.push({id:row.id,draftId:draft.id,platform,reason,accountIds:row.accountIds.slice()});
    }
    function schedule(tasks,copies) {
      if (!rows.length) return receipts.schedule(tasks,copies);
      commit([...(db.multipostSkips||[]),...rows].slice(-500),tasks,copies);
    }
    function unavailable(draft,platform,sent,targetAt,override) {
      skip(draft,platform,'部分账号不可发（未登录/暂停/掉线）',targetAt,override,sent);
    }
    return {skip,schedule,unavailable};
  }

  function lookup({skipId,draftId}) {
    const rows = (db.multipostSkips||[]).filter(s=>skipKey(s)===skipId);
    const sk = rows[0];
    const drafts = db.drafts.filter(d=>d.id===draftId);
    const draft = drafts[0];
    if (rows.length!==1 || !['open','fixed'].includes(sk.status||'open') ||
        sk.draftId!==draftId || drafts.length!==1 || !['image','video'].includes(draft.kind) ||
        (sk.kind && sk.kind!==draft.kind)) throw invalid();
    return {sk,draft:{...draft,...sk.edits}};
  }
  function describe(sk) {
    const ids = sk.accountIds || [];
    const names = ids.map((id,i)=>sk.accountNames?.[i] || db.accounts.find(a=>a.id===id)?.name || id);
    const draft = db.drafts.find(d=>d.id===sk.draftId);
    return {id:skipKey(sk),platform:sk.platform,reason:sk.reason,draftId:sk.draftId,kind:draft?.kind,
      title:draft ? (sk.edits?.title||draft.title||draft.id) : '(已删除内容)',
      accountIds:ids.slice(),accountNames:names,at:sk.at,targetAt:sk.targetAt||null,
      status:sk.status||'open',resolvedAt:sk.resolvedAt||null};
  }

  function validateMedia(draft,platform) {
    if (!draft.media?.length) throw Error('请先换素材');
    try {
      for (const m of draft.media) images.localFile(fileOf(m),draft.kind==='video');
      if (draft.cover) images.localFile(fileOf(draft.cover));
    } catch { throw Error('素材或封面缺失、格式错误，请重新选择'); }
    const gate = mediaGateForDraft(draft,platform);
    if (gate.error || !gate.ok) throw Error(gate.blockers[0] || '素材校验未通过');
    return gate.warns;
  }

  // A replacement is a new draft for this skip only. Never edit an existing
  // scheduled draft or close other skips referring to the same original.
  function replace({items,media,cover}) {
    if (!Array.isArray(items) || !items.length || new Set(items.map(x=>x.skipId)).size!==items.length ||
        !Array.isArray(media) || !media.length) throw invalid();
    const upload = (file,video) => {
      if (typeof file!=='string' || path.dirname(file)!==UPLOAD_DIR) throw Error('请选择已上传的本机素材');
      images.localFile(file,video);
      return {path:file,name:path.basename(file),size:fs.statSync(file).size};
    };
    const old = db.drafts, copies = [], changed = new Map();
    for (const item of items) {
      const {sk,draft} = lookup(item);
      const video = draft.kind==='video';
      const now = new Date().toISOString();
      const copy = {...draft,id:nextId('d'),createdAt:now,updatedAt:now,multipostOf:draft.id,
        media:media.map(file=>upload(file,video)),cover:video && cover ? upload(cover,false).path : ''};
      validateMedia(copy,sk.platform);
      copies.push(copy);
      changed.set(sk,{...sk,id:skipKey(sk),draftId:copy.id,edits:{},status:'open',resolvedAt:null});
    }
    db.drafts = [...copies,...old];
    try { commit(db.multipostSkips.map(sk=>changed.get(sk)||sk)); }
    catch (e) { db.drafts=old; throw e; }
    global.__douyaEmit?.({type:'state'});
    return [...changed.values()].map(describe);
  }

  function plan(p) {
    const {sk,draft} = lookup(p);
    const {accountIds:ids,scheduledAt} = p;
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size!==ids.length ||
        (sk.accountIds?.length && !same(sk.accountIds,ids)) ||
        (sk.owners && !sk.accountIds?.length)) throw Error('请核对原账号，旧记录需手动选择账号');
    if (typeof scheduledAt!=='string' || !(Date.parse(scheduledAt)>Date.now()) ||
        new Date(scheduledAt).toISOString()!==scheduledAt) throw Error('请选择未来时间');
    const accounts = ids.map((id,i)=>{
      const matches = db.accounts.filter(a=>a.id===id), a=matches[0];
      if (matches.length!==1 || !accountIsKept(a) || a.platform!==sk.platform ||
          a.provisional || a.identityUnverified || a.health?.ok===false ||
          Date.parse(a.pauseUntil)>Date.now() || platforms.get(a.platform).loginOnly ||
          (hasPlatformUid(a) && !platformUid(a)) || (sk.owners && sk.owners[i]!==owner(a))) throw invalid();
      return a;
    });
    const known = accounts.map(platformUid).filter(Boolean);
    if (new Set(known).size!==known.length) throw invalid();
    receipts.assertNew([draft.id],ids,scheduledAt);
    assertPublishPace(ids);
    const warnings = validateMedia(draft,sk.platform);
    const manualOnly = !db.settings.autoClick || sk.platform==='xhs' || draft.kind==='video' || !!draft.cover;
    const files = draft.kind==='video' ? draft.media.slice() : [];
    if (draft.cover) files.push(draft.cover);
    const content = files.length ? checks.fingerprints({...draft,media:files}).content : null;
    const key = digest([sk,draft,content,accounts.map(a=>checks.identity(db,a)),scheduledAt,db.settings.autoClick]);
    return {sk,draft,manualOnly,key,warnings,accounts:accounts.map(({id,name,platform})=>({id,name,platform}))};
  }
  function consume(id) {
    const entry = pending.get(id);
    if (entry) { pending.delete(id); clearTimeout(entry.timer); }
    return entry;
  }
  function cancel({confirmationId}) {
    const entry = consume(confirmationId);
    if (entry?.imagePreview) image.cancel(entry.imagePreview);
    return {ok:true};
  }
  function preview(p) {
    const {draft,manualOnly,key,warnings,accounts} = plan(p);
    const media = draft.media.map(fileOf);
    const imagePreview = draft.kind==='image' ? image.preview({...p,draft:{...draft,media}}) : null;
    const confirmationId = randomUUID();
    const expires = Date.now()+300000;
    const timer = setTimeout(()=>cancel({confirmationId}),300000);
    timer.unref();
    pending.set(confirmationId,{imagePreview,key,expires,timer});
    return {confirmationId,expiresAt:new Date(expires).toISOString(),scheduledAt:p.scheduledAt,
      title:draft.title,body:draft.body,tags:draft.tags,kind:draft.kind,accounts,manualOnly,warnings,
      media:media.map(file=>path.basename(file)),cover:draft.cover ? path.basename(fileOf(draft.cover)) : ''};
  }
  function submit(p) {
    const entry = consume(p.confirmationId);
    if (!entry) throw invalid();
    try {
      const {sk,draft,manualOnly,key} = plan(p);
      if (entry.key!==key || entry.expires<=Date.now()) throw invalid();
      const now = new Date().toISOString();
      const copies = Object.keys(sk.edits||{}).length ?
        [{...draft,id:nextId('d'),multipostOf:draft.id,createdAt:now,updatedAt:now}] : [];
      const task = {id:nextId('t'),draftId:copies[0]?.id||draft.id,accountIds:p.accountIds.slice(),
        title:draft.title,platform:sk.platform,manualOnly,scheduledAt:p.scheduledAt,status:'pending',
        createdAt:now,results:[],skipId:skipKey(sk)};
      if (copies.length) task.multipostOf=draft.id;
      if (entry.imagePreview) {
        const approval = image.protect((_,record)=>record)({...p,fromImagePreview:true,
          confirmationId:entry.imagePreview.confirmationId});
        checks.expectImage(task,approval);
      }
      const resolved = {...sk,id:skipKey(sk),status:'rescheduled',resolvedAt:now,taskId:task.id,
        accountIds:task.accountIds.slice(),accountNames:task.accountIds.map(id=>db.accounts.find(a=>a.id===id).name)};
      commit(db.multipostSkips.map(row=>row===sk ? resolved : row),[task],copies);
      global.__douyaEmit?.({type:'state'});
      return task;
    } finally { if (entry.imagePreview) image.cancel(entry.imagePreview); }
  }
  return {batch,describe,preview,submit,cancel,replace,commit};
}
module.exports = {create};
