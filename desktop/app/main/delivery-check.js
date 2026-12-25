'use strict';
// Bind an image schedule to the actual editor inputs. Do not store credentials or file contents.
const fs = require('fs');
const {createHash} = require('crypto');
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fileOf = item => typeof item === 'string' ? item : item?.path;
const video = /\.(mp4|mov|m4v|avi|webm|flv|mkv|wmv)$/i;
// Use the same paths and video extensions as the publisher. A video may also
// have a cover image. A draft label alone cannot turn a set of images into video.
function isImage(draft) {
  if (!draft || draft.kind==='article') return false;
  const paths=Array.isArray(draft.media)?draft.media.map(fileOf).filter(Boolean):[];
  return paths.length ? !video.test(paths[0]) : draft.kind==='image';
}
function consistent(draft) {
  const image=isImage(draft);
  return (draft.kind==='image')===image && (!image || !draft.media?.some(item=>video.test(fileOf(item))));
}
function inputs(draft) {
  const tags=Array.isArray(draft.tags)?draft.tags:String(draft.tags||'').split(/[,，\s]+/).filter(Boolean);
  return ['image',draft.title||'',draft.body||'',tags];
}
// Keep exact authoring inputs for edit detection. Compare the actual editor
// payload as well so equivalent line endings and hashtag spellings cannot replay.
function editor(draft) {
  const value=draft.tags;
  const tags=Array.isArray(value)?value.map(v=>String(v||'').trim()).filter(Boolean):
    typeof value==='string'?value.split(/[,，\s#]+/).filter(Boolean):[];
  return require('./platforms/form-check').editorText({title:draft.title,body:draft.body,tags});
}
function fingerprints(draft) {
  const media = (draft.media || []).map(m => {
    const file = fileOf(m);
    if (!file || /^[/\\]{2}/.test(file)) throw Error('图文素材需使用本地文件');
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(256*1024);
    const fd = fs.openSync(file,'r');
    try {
      let size;
      while ((size=fs.readSync(fd,buffer,0,buffer.length,null))>0) hash.update(buffer.subarray(0,size));
    } finally { fs.closeSync(fd); }
    return hash.digest('hex');
  });
  return {content:digest([...inputs(draft),media]),editor:digest([editor(draft),media]),text:digest(editor(draft))};
}
// Migration aid only. A reconstructed digest may veto a duplicate, but must
// never authorize a pre-upgrade row to run or retry without its original binding.
function legacyMatches(db,previous,check) {
  if (!check?.content || previous.articleEmbed || previous.release || !previous.draftId) return false;
  const draft=db.drafts.find(d=>d.id===previous.draftId);
  if (!isImage(draft) || !Array.isArray(draft.media) || !draft.media.length) return false;
  if (previous.title && draft.title!==previous.title) return false;
  try {
    if (check.text && check.text!==digest(editor(draft))) return false;
    const copy=fingerprints(draft);
    if (previous.deliveryCheck?.content && previous.deliveryCheck.content!==copy.content) return false;
    return copy.content===check.content || copy.editor===check.editor;
  } catch { return false; }
}
function identity(db, a) {
  const options = a.platform === 'xhs' ? require('./xhs-options').defaults(db,a) : null;
  return digest([a.id,a.platform,a.name,a.loginNickname,a.platformUid,a.uid,options]);
}
// An in-process expectation never becomes part of a task, log or backup.
const expected=new WeakMap();
function expectImage(task,{binding,expires}) {
  expected.set(task,{binding,expires});
}
function bind(db,task,draft,platformUid) {
  const prior=expected.get(task);
  expected.delete(task);
  if(prior && draft.kind!=='image')throw Error('请重新核对图文');
  if (!consistent(draft)) throw Error('图文与视频素材类型不符，请重新核对');
  if (draft.kind !== 'image') return;
  const targets = task.accountIds.map(id=>db.accounts.find(a=>a.id===id));
  const destinations = targets.map(a=>{
    const uid = platformUid?.(a);
    return [a.id,uid ? digest([a.platform,uid]) : null];
  });
  const known = destinations.map(([,key])=>key).filter(Boolean);
  if(new Set(known).size!==known.length)throw Error('同一平台账号被重复选择，请重新核对');
  task.kind = 'image';
  task.deliveryCheck = {
    draftId:draft.id,...fingerprints(draft),
    destinations:Object.fromEntries(destinations),
    accounts:Object.fromEntries(targets.map(a=>[a.id,identity(db,a)]))
  };
  // Compare the exact digest about to be persisted, not a second read afterwards.
  if(prior && (prior.expires<=Date.now() ||
      JSON.stringify(task.deliveryCheck)!==JSON.stringify({...prior.binding,draftId:task.draftId})))
    throw Error('请重新核对图文及账号');
}
function matches(db,task,draft,account,checkFiles=true) {
  if (!task.deliveryCheck && task.kind !== 'image' && draft?.kind !== 'image' && !isImage(draft)) return true;
  try {
    return !!(account && draft?.kind==='image' && consistent(draft) && task.deliveryCheck && task.deliveryCheck.draftId===draft.id &&
      task.deliveryCheck.accounts[account.id] === identity(db,account) &&
      (!checkFiles || task.deliveryCheck.content === fingerprints(draft).content));
  } catch { return false; }
}
// Old backups can reference arbitrary paths. Only fingerprint regular files that
// reside directly inside this library's own uploads directory.
function localLegacyEditor(dir,draft) {
  const path=require('node:path');
  const uploads=path.resolve(dir,'uploads');
  try {
    if (!isImage(draft) || !draft.media?.length || fs.realpathSync(uploads)!==uploads) return null;
    for(const item of draft.media) {
      const file=fileOf(item);
      if(!file || !path.isAbsolute(file) || path.dirname(file)!==uploads ||
         !fs.lstatSync(file).isFile() || path.dirname(fs.realpathSync(file))!==uploads) return null;
    }
    return fingerprints(draft).editor;
  } catch { return null; }
}
module.exports = {bind,expectImage,matches,isImage,consistent,legacyMatches,editor,localLegacyEditor,identity,fingerprints};
