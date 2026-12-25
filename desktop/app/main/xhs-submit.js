'use strict';
const {notice}=require('./xhs-receipt');
const {watch,meaning}=require('./xhs-signals');
// Measure the official control twice, reject covered or disabled buttons.
function target({account,scroll=false,ax,editId}){
 const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible'&&Number(getComputedStyle(e).opacity)>0&&!e.closest('[inert],[hidden],[aria-hidden=true]');
 const all=s=>[...document.querySelectorAll(s)].filter(visible);
 if(location.origin!=='https://creator.xiaohongshu.com'||(editId?(location.pathname!=='/publish/update'||new URLSearchParams(location.search).get('id')!==editId):location.pathname!=='/publish/publish')||all('.name-box').length!==1||all('.name-box')[0].innerText.trim()!==account)return null;
 const a=all('xhs-publish-btn');
 if(a.length!==1||all('[role=dialog],.d-modal,.d-dialog,.d-modal-mask').length)return null;
 const b=a[0];
 const disabled=e=>e.disabled||e.matches('[disabled],[aria-disabled=true]')||getComputedStyle(e).pointerEvents==='none';
 if(disabled(b))return null;
 if(scroll)b.scrollIntoView({block:'nearest',behavior:'instant'});
 const controls=[...(b.shadowRoot||b).querySelectorAll('button,[role=button]')].filter(visible);
 const matches=controls.filter(e=>(e.innerText||e.getAttribute('aria-label')||'').trim()==='发布');
 if(!controls.length&&!ax)return {needsLabel:true};
 if(controls.length&&(matches.length!==1||disabled(matches[0])||ax))return null;
 const button=matches[0],r=button?button.getBoundingClientRect():ax;
 const x=Math.floor(r.x+r.width/2),y=Math.floor(r.y+r.height/2);
 if(!Number.isFinite(x+y)||r.width<18||r.height<10||x<0||y<0||x>=innerWidth||y>=innerHeight)return null;
 const hit=document.elementFromPoint(x,y);
 if(!b.contains(hit)||!visible(hit))return null;
 if(button&&!button.contains(b.shadowRoot?b.shadowRoot.elementFromPoint(x,y):hit))return null;
 return {x,y,kind:button?'button':'accessible'};
}
// Native accessibility exposes the labelled button even for a closed component.
// Never guess the centre of the toolbar. No page text or node IDs are persisted.
async function accessibleBox(wc){
 const api=wc.debugger;
 if(!api)return null;
 let own=false;
 try{
  if(!api.isAttached()){api.attach('1.3');own=true}
  const {nodes}=await api.sendCommand('Accessibility.getFullAXTree');
  const items=nodes.filter(n=>!n.ignored&&n.role?.value==='button'&&n.name?.value?.trim()==='发布');
  if(items.length!==1||items[0].properties?.some(p=>p.name==='disabled'&&p.value?.value))return null;
  const backendNodeId=items[0].backendDOMNodeId;
  if(!backendNodeId)return null;
  const {model}=await api.sendCommand('DOM.getBoxModel',{backendNodeId});
  const [x,y,right,, ,bottom]=model.border;
  const pt={x:Math.floor((x+right)/2),y:Math.floor((y+bottom)/2)};
  const hit=await api.sendCommand('DOM.getNodeForLocation',pt);
  if(hit.backendNodeId!==backendNodeId){
   const tree=await api.sendCommand('Accessibility.getPartialAXTree',{backendNodeId:hit.backendNodeId,fetchRelatives:true});
   const parents=new Map(tree.nodes.map(n=>[n.nodeId,n]));
   let n=tree.nodes.find(v=>v.backendDOMNodeId===hit.backendNodeId);
   for(let i=0;n&&i<15&&n.backendDOMNodeId!==backendNodeId;i++)n=parents.get(n.parentId);
   if(n?.backendDOMNodeId!==backendNodeId)return null;
  }
  return {x,y,width:right-x,height:bottom-y};
 }catch{return null}
 finally{if(own)try{api.detach()}catch{}}
}
async function measure(t,wc,name,scroll=false,editId){
 const p=await t.call(target,{account:name,editId,scroll});
 if(!p?.needsLabel)return p;
 const ax=await accessibleBox(wc);
 return ax?await t.call(target,{account:name,editId,ax}):null;
}
async function pointer(t,wc,name,inspect){
 const first=await t.until(()=>measure(t,wc,name,true),'无法核对唯一、可点击的「发布」按钮，未操作',6000);
 if(!first)throw Error('未定位可点击的发布按钮，未操作');
 t.guard();await wc.sendInputEvent({type:'mouseMove',x:first.x,y:first.y});await t.wait(210);
 await inspect();
 const second=await measure(t,wc,name);
 if(!second||first.x!==second.x||first.y!==second.y||first.kind!==second.kind)throw Error('发布按钮变化或被遮挡，未操作');
 return second;
}
// Keep only event booleans in the temporary editor, never text, network requests or credentials.
function trace({arm=false,x,y,kind}){
 const key=Symbol.for('douya:publish-observation');
 if(!arm)return window[key]||null;
 const hit=document.elementFromPoint(x,y),host=hit?.closest('xhs-publish-btn');
 if(!host)return false;
 const button=kind==='accessible'?host:(host.shadowRoot?host.shadowRoot.elementFromPoint(x,y):hit)?.closest('button,[role=button]');
 if(!button||button!==host&&(button.innerText||button.getAttribute('aria-label')||'').trim()!=='发布')return false;
 const flags=window[key]={down:false,up:false,click:false};
 for(const [type,key] of [['mousedown','down'],['mouseup','up'],['click','click']]){
  button.addEventListener(type,()=>{flags[key]=true},{capture:true,once:true});
 }
 return true;
}
async function submit(t,wc,name,inspect,review,guard){
 const {x,y,kind}=await pointer(t,wc,name,inspect),point={x,y};
 const initial=await t.call(watch,{start:true});
 if(initial?.signal)throw Error((meaning[initial.signal]||'平台有待核提示')+'，未点击');
 t.guard();
 if(!await t.call(trace,{arm:true,kind,...point}))throw Error('发布按钮已变化，未点击');
 t.guard();
 guard?.('sending',500);
 const dispatchedAt=new Date().toISOString();
 await wc.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});
 await t.wait(95);
 t.guard();guard?.('sending');
 await wc.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});
 await t.wait(160);
 const seen=await Promise.resolve().then(()=>t.call(trace,{})).catch(()=>null);
 const buttonEvent=seen?.click===true?'click':seen?.up===true?'up':seen?.down===true?'down':seen?'none':'page-changed';
 const detect=async()=>{const state=await t.call(watch,{});return state?.signal||await t.call(notice)};
 const signal=await t.until(detect,'平台未返回明确提示',24000).catch(()=>'');
 const evidence={dispatchedAt,buttonEvent,targetKind:kind,platformSignal:signal||'none'};
 if(signal==='verify'||signal==='dialog')return {phase:'unknown',verify:true,...evidence};
 if(signal&&meaning[signal]&&signal!=='submitted')return {phase:'unknown',message:meaning[signal],...evidence};
 // A matching title can already be in the creator's list. Do not promote
 // a card to a receipt for this attempt without an event from this editor.
 if(guard&&signal!=='submitted'&&buttonEvent!=='click')
  return {phase:'unknown',message:'未核实本次点击或提交提示，禁止重发',...evidence};
 const result=await review(dispatchedAt).catch(()=>null);
 if(result?.phase)return {...result,...evidence};
 const later=await detect().catch(()=>'');
 if(later==='verify'||later==='dialog')return {phase:'unknown',verify:true,...evidence,platformSignal:later};
 if(later&&meaning[later]&&later!=='submitted')return {phase:'unknown',message:meaning[later],...evidence,platformSignal:later};
 if(signal==='submitted'||later==='submitted')return {phase:'submitted',...evidence,platformSignal:'submitted'};
 const hint=buttonEvent==='click'?(kind==='accessible'?'已定位发布按钮，组件收到点击，平台未确认':'按钮收到点击，平台未确认'):buttonEvent==='page-changed'?'点击后页面变化，平台未确认':'未检测到完整的按钮点击';
 return {phase:'unknown',...evidence,message:hint+'，请查作品管理，禁止自动重发'};
}
module.exports={target,pointer,trace,submit,measure};
