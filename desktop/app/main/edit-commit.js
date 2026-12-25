'use strict';
const {plan:reload,original}=require('./edit-plan'),{hash}=require('./release');
const {withEditorFocus}=require('./xhs-options');
const crypto=require('crypto');
function saveLog(store,value){
 const prev=store.db.studioEdits;
 const list=prev||[];
 store.db.studioEdits=[value,...list.filter(x=>x.id!==value.id)];
 try{store.save(true)}catch(e){store.db.studioEdits=prev;throw e}
}
function unconfirmed(store,p){
 return (store.db.studioEdits||[]).find(x=>x.noteId===p.noteId&&['sending','unknown','submitted','review'].includes(x.phase))
}
async function point(c,plan,d,ready){
 const submit=require('./xhs-submit');
 const {t,wc}=c;
 const fresh=await d.full(ready.stamp);
 if(fresh.count!==plan.media.length||fresh.title!==plan.form.title||d.diff(fresh).bodyChanged)throw Error('原帖成稿有变化');
 await d.read({expected:ready.stamp,scroll:true});await t.wait(390);
 const find=()=>submit.measure(t,wc,plan.row.name,false,plan.noteId);
 const pos=await find();
 if(!pos?.kind)throw Error('未定位原帖修改提交按钮');
 wc.sendInputEvent({type:'mouseMove',x:pos.x,y:pos.y});await t.wait(240);
 await d.read({expected:ready.stamp});
 const check=await find();
 if(JSON.stringify(pos)!==JSON.stringify(check))throw Error('原帖按钮变化');
 return pos;
}
async function commit(store,c,plan,d,ready,guard){
 const {t,wc}=c;
 const current=await reload(store.db,plan.row.id,{account:plan.row.name,images:plan.files,title:plan.form.title,description:plan.form.description,topics:plan.form.topics,collection:plan.form.collection,ai:plan.form.ai,original:plan.form.original});
 if(current.version!==plan.version||unconfirmed(store,plan))throw Error('素材变化或上次修改未核实，不可提交');
 const prior=store.db.studioEdits?.find(x=>x.noteId===plan.noteId&&x.version===plan.version&&x.phase==='verified');
 if(prior)throw Error('相同版本已保存，禁止重复提交');
 const log={id:crypto.randomUUID(),platform:'xhs',record:plan.row.id,accountId:plan.row.accountId,noteId:plan.noteId,workUrl:plan.row.workUrl,version:plan.version,media:plan.media,form:plan.form,from:ready.before.revision,before:ready.before.before,phase:'sending',at:new Date().toISOString()};
 return withEditorFocus(wc,async()=>{
  const {x,y,kind}=await point(c,plan,d,ready);
  const {trace}=require('./xhs-submit');
  if(!await t.call(trace,{arm:true,x,y,kind}))throw Error('原帖按钮被遮挡');
  await d.read({expected:ready.stamp});guard();original(store.db,plan.row.id);t.guard();
  saveLog(store,log);
  let phase='unknown',signal='';
  try{
   wc.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});await t.wait(90);t.guard();
   wc.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1});
   await t.wait(260);
   signal=await t.until(()=>t.call(()=>{
    const s=document.body?.innerText||'';
    if(/扫码验证|安全验证|身份验证|请扫码/.test(s))return 'verify';
    if(/修改失败|发布失败|修改次数已|提交失败/.test(s))return 'blocked';
    if(/^(修改成功|笔记修改成功|编辑成功|发布成功|笔记发布成功|已提交审核|修改已提交)[！!。]?$/m.test(s))return 'accepted';
    if(['/new/note-manager','/creator/notemanage'].includes(location.pathname))return 'manager';
    return '';
   }),'平台回执不明',13000).catch(()=>'');
   if(signal==='accepted')phase='submitted';
  }catch{}
  const result={...log,phase,signal};saveLog(store,result);return result
 })
}
module.exports={point,commit,saveLog,unconfirmed};

