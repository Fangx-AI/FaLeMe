'use strict';
// Store only explicit choices. A missing AI decision means "ask on each post".
const fs=require('fs'),path=require('path');
function normalize(raw={},allowAsk=false){
 const collection=raw.collection??'';
 if(typeof collection!=='string'||/[\x00-\x1f\x7f]/.test(collection)||[...collection].length>80||/^(选择合集|加入合集|创建合集|不加入合集|新建合集)$/.test(collection.trim()))throw Error('请输入已有合集的准确名称，或留空不加入');
 if(typeof raw.ai!=='boolean'&&!(allowAsk&&raw.ai===null))throw Error('请明确小红书 AI 声明');
 return {collection:collection.trim().normalize('NFC'),ai:raw.ai};
}
function defaults(db,a){
 const v=db.settings?.xhsPublishing?.[a.id];
 if(!v||v.name!==a.name||a.platform!=='xhs')return {collection:'',ai:null};
 return normalize(v,true);
}
function preferences(store,request){
 const a=store.db.accounts.find(a=>a.id===request?.accountId&&a.platform==='xhs'&&!a.provisional);
 if(!a||a.name!==request.name)throw Error('小红书账号已变化，请刷新');
 if(request.write===true){
  const v=normalize(request,true),settings=store.db.settings,old=settings.xhsPublishing;
  settings.xhsPublishing={...old,[a.id]:{name:a.name,...v}};
  try{store.save(true)}catch(e){if(old===undefined)delete settings.xhsPublishing;else settings.xhsPublishing=old;throw e}
 }
 let choices=[];
 try{
  const items=JSON.parse(fs.readFileSync(path.join(store.DATA_DIR,'studio-xhs-collections.json'),'utf8'));
  const names=items.find(x=>x.accountId===a.id&&x.name===a.name)?.choices;
  if(Array.isArray(names))choices=[...new Set(names.filter(x=>typeof x==='string'&&x.length<=80))];
 }catch{}
 return {...defaults(store.db,a),choices};
}
// Runs inside the official editor. Only operate on its collection and declaration controls.
function control({action,account,collection,ai,original=false}){
 const clean=x=>String(x||'').normalize('NFC').replace(/[\u200b\ufeff]/g,'').trim();
 const visible=s=>[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
 const one=s=>{const a=visible(s);return a.length===1?a[0]:null};
 const text=e=>clean(e?.innerText);
 const tap=e=>{if(!e||e.disabled||e.getAttribute('aria-disabled')==='true'||e.classList.contains('disabled'))return false;e.scrollIntoView({block:'center',behavior:'instant'});e.click();return true};
 if(location.origin!=='https://creator.xiaohongshu.com'||location.pathname!=='/publish/publish'||text(one('.name-box'))!==clean(account))return {error:'小红书账号或编辑页已变化'};
 const albums=[...visible('.collection-plugin-wrapper .collection-plugin-button'),...visible('.collection-plugin-wrapper .collection-plugin-choose .collection-name')];
 const b=albums.length===1?albums[0]:null;
 const d=one('.declaration-control .d-select');
 const current=text(b),decl=text(d);
 const clear=decl==='添加内容类型声明'||decl==='请选择内容声明'||decl==='请选择声明'||decl==='请选择自主声明'||decl==='请选择'||decl==='选择声明'||!!d?.querySelector('.d-select-placeholder,.d-select-description.is-placeholder,[class~="--color-text-placeholder"]')&&!/含AI|虚构|演绎|来源声明/.test(decl);
 const aiOK=!!d&&(ai===null?true:ai===true?decl==='笔记含AI合成内容':ai===false&&clear);
 const collectionOK=!!b&&current===(collection||'选择合集');
 const opened=visible('.collection-plugin-popover-content').length>0;
 const cards=visible('.custom-switch-card').filter(e=>text(e.querySelector('.custom-switch-text-content .has-tips'))==='原创声明');
 const switches=cards.length===1?[...cards[0].querySelectorAll('.custom-switch-switch input[type="checkbox"]')]:[];
 const toggle=switches.length===1?switches[0]:null;
 const modal=visible('[role="dialog"],.d-modal,.d-dialog,.d-modal-mask').length>0;
 const originalOK=!!toggle&&toggle.checked===original&&!modal;
 if(action==='openOriginal'){
  if(original!==true||!toggle||modal||!collectionOK||!aiOK||opened||toggle.disabled||toggle.checked)return {error:'原创声明不可用或其他设置未就绪'};
  const box=toggle.closest('.d-switch');
  if(!box||box.getAttribute('aria-disabled')==='true'||/disabled/.test(box.className))return {error:'原创声明当前不可用'};
  box.scrollIntoView({block:'center',behavior:'instant'});
  toggle.click();
  return {ok:true};
 }
 if(action==='read')return {ready:!!b&&!!d,originalOK,modal,hasOriginal:!!toggle,collectionOK,aiOK,opened,declared:decl==='笔记含AI合成内容',empty:current==='选择合集'};
 if(action==='openCollection')return {ok:opened||current==='选择合集'&&tap(b)};
 if(action==='chooseCollection'){
  if(current!=='选择合集'||!opened)return {error:'合集菜单或当前选择已变化'};
  const items=visible('.collection-plugin-popover-content .item .item-label');
  if(!items.length)return {wait:true};
  const matches=items.filter(e=>text(e)===collection);
  if(matches.length!==1)return {error:matches.length?'小红书有多个同名合集，未选择':'小红书未找到指定合集，请核对名称'};
  return {ok:tap(matches[0])};
 }
 if(action==='openAI'){
  if(!d)return {ok:false};
  d.closest('.d-select-wrapper')?.focus();
  return {ok:tap(d)};
 }
 if(action==='chooseAI'){
  const list=visible('.d-options .d-option').filter(x=>text(x)==='笔记含AI合成内容');
  if(!list.length)return {wait:true};
  if(list.length!==1)return {error:'AI 声明选项不唯一'};
  return {ok:tap(list[0])};
 }
 return {error:'未知设置操作'};
}
async function apply(call,wait,account,raw,manual=false){
 const v={...normalize(raw,manual),original:originalFor(raw)};
 const step=async action=>{
  const r=await call(control,{action,account,...v});
  if(!r||r.error)throw Error(r?.error||'小红书设置读取失败');
  return r;
 };
 const poll=async (action,accept,error,n=15)=>{
  for(let i=0;i<n;i++){const r=await step(action);if(accept(r))return r;if(r.ok===false)break;await wait(240)}
  throw Error(error);
 };
 let state=await poll('read',r=>r.ready,'未找到小红书合集或 AI 声明控件，已停止');
 if(!state.collectionOK){
  if(!v.collection||!state.empty)throw Error('编辑器已有其他合集，已停止，保留原选择');
  await poll('openCollection',r=>r.ok,'无法打开小红书合集');
  await poll('chooseCollection',r=>r.ok,'没有可选择的合集，未创建新合集');
  state=await poll('read',r=>r.collectionOK&&!r.opened,'未能回读指定合集或菜单仍打开，未提交',40);
 }
 if(!state.aiOK){
  if(!v.ai)throw Error('编辑器存在声明或无法确认未声明，已停止');
  await poll('openAI',r=>r.ok,'无法打开小红书 AI 声明');
  await poll('chooseAI',r=>r.ok,'未找到「笔记含AI合成内容」选项');
 }
 state=await poll('read',r=>r.collectionOK&&r.aiOK&&!r.opened,'小红书合集或 AI 声明回读不符');
 if(!state.hasOriginal)throw Error('未定位唯一的原创声明开关，已停止');
 if(state.modal)throw Error('平台要求额外确认，未自动同意');
 if(!state.originalOK){
  if(!v.original)throw Error('页面已开启原创声明，与本篇选择不符');
  await step('openOriginal');await wait(680);
 }
 const final=await step('read');
 if(final.modal)throw Error('平台要求本人确认原创条款，未自动同意，未提交');
 if(!final.originalOK||!final.aiOK||!final.collectionOK||final.opened)throw Error('原创声明、AI 声明或合集回读不一致，已停止');
 return v;
}
async function withEditorFocus(wc,run){
 let attached=false;
 try{
  if(wc.debugger&&!wc.debugger.isAttached()){
   wc.debugger.attach('1.3');attached=true;
   await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  }
  return await run();
 }finally{
  if(attached){try{await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:false})}catch{}try{wc.debugger.detach()}catch{}}
 }
}
async function electron(t,wc,account,form,beforeSettings){
 return withEditorFocus(wc,async()=>{
  if(beforeSettings)await beforeSettings();
  return apply(t.call,t.wait,account,form);
 });
}
function originalFor(raw){
 if(raw.original!==undefined&&typeof raw.original!=='boolean')throw Error('原创声明必须逐篇确认');
 return raw.original===true;
}
module.exports={withEditorFocus,originalFor,normalize,defaults,preferences,apply,control,electron};