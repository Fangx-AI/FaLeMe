'use strict';
// Only select an exact, platform-provided suggestion on the verified new-note page.
function topicStep({name,description,topics,i,action,query}) {
 const visible=e=>{
  if(!e.getClientRects().length||e.closest('[aria-hidden=true],[inert]'))return false;
  for(let node=e;node;node=node.parentElement){
   const style=getComputedStyle(node);
   if(style.visibility!=='visible'||style.display==='none'||Number(style.opacity)===0)return false;
  }
  return true;
 };
 const all=s=>[...document.querySelectorAll(s)].filter(visible);
 const one=s=>{const a=all(s);return a.length===1?a[0]:null};
 const norm=s=>s.normalize('NFC').replace(/\u00a0/g,' ').replace(/[\u200b\ufeff]/g,'').replace(/[ \t]+/g,' ').replace(/\n+/g,'\n').trim();
 const ed=one('.tiptap.ProseMirror[contenteditable=true]');
 if(all('[class*=captcha],iframe[src*=captcha]').length||all('iframe[src*=verify],[class*=verification]').length||
    all('[role=alert],.d-toast,.d-message,.d-notification').some(x=>/验证码|安全验证|请.*验证|频繁|登录|失败|异常|限制/.test(x.innerText)))
  return {error:'平台要求验证或操作受限，停止预检'};
 if(location.origin!=='https://creator.xiaohongshu.com'||location.pathname!=='/publish/publish'||one('.name-box')?.innerText.trim()!==name||!ed||all('[role="dialog"],.d-modal,.d-dialog,.d-modal-mask').length)return {error:'话题编辑页或账号变化'};
 const links=[...ed.querySelectorAll('a.tiptap-topic[data-topic]')];
 const value=norm(ed.innerText);
 const rendered=links.map(e=>e.innerText);
 const expected=()=>norm([description,...rendered].filter(Boolean).join(' '));
 const valid=links.every((e,j)=>{
  try{
   const data=JSON.parse(e.getAttribute('data-topic'));
   return data?.id&&data.name===topics[j]&&e.firstChild?.nodeValue==='#'+topics[j]&&['#'+topics[j],'#'+topics[j]+'[话题]#'].includes(e.innerText);
  }catch{return false}
 });
 if(!valid)return {error:'平台话题与指定名称不符'};
 if(action==='verify')return {ok:links.length===i+1&&value===expected()};
 if(links.length!==i)return {error:'已选话题数有变化'};
 if(action==='focus'){
  if(value!==expected())return {error:'填写话题前正文发生变化'};
  ed.focus();
  const p=ed.lastElementChild;
  if(!p||p.tagName!=='P')return {error:'未找到正文末尾'};
  const r=document.createRange();r.selectNodeContents(p);r.collapse(false);
  const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
  if(document.activeElement!==ed)return {error:'无法定位话题输入位置'};
  return {prefix:p.textContent&&!/[\s\u00a0]$/.test(p.textContent)?' ':''};
 }
 const label='#'+topics[i];
 const typed=one('.tiptap.ProseMirror .suggestion');
 const text=norm([description,...rendered,'#'+query].filter(Boolean).join(' '));
 if(!query||!topics[i].startsWith(query)||value!==text||typed?.innerText!=='#'+query||document.activeElement!==ed)return {ok:false};
 if(action==='unchanged')return {ok:true};
 if(action==='retry'){
  const r=document.createRange();r.selectNodeContents(typed);
  const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
  return {ok:sel.toString()==='#'+query};
 }
 if(action!=='pick')return {ok:false};
 const choices=all('.tippy-box .items .item .name').filter(e=>{
  const item=e.closest('.item');
  return item&&e.innerText.trim()===label&&!item.innerText.includes('新建话题')&&item.innerText.includes('浏览')&&e.closest('.tippy-box')?.getAttribute('data-state')==='visible';
 });
 if(choices.length>1)return {error:'平台有多个同名话题'};
 if(!choices.length)return {ok:false};
 const row=choices[0].closest('.item');
 if(!row||row.matches('[aria-disabled=true],.disabled'))return {error:'话题不可选'};
 if(document.elementFromPoint){
  const box=choices[0].getBoundingClientRect();
  const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
  if(!hit||!row.contains(hit))return {error:'话题选项被遮挡或不在可视区域'};
 }
 row.click();return {ok:true};
}
async function addTopics(t,wc,name,form){
 const {description,topics}=form;
 for(let i=0;i<topics.length;i++){
  let query=topics[i];
  const step=async action=>{
   const result=await t.call(topicStep,{action,i,description,topics,name,query});
   if(result.error)throw Error(result.error);
   return result;
  };
  const {prefix}=await step('focus');
  t.guard();
  await wc.insertText(prefix+'#'+topics[i]);
  const missing='未找到已有话题 #'+topics[i];
  // A timeout alone is ambiguous. Verify the account, editor and typed text
  // again before classifying a miss. A shorter search still needs an exact hit.
  for(let pass=0;pass<2;pass++){
   try{await t.until(async()=> (await step('pick')).ok,missing,18000);break}
   catch(e){
    if(e.message!==missing||!(await step('unchanged')).ok)throw e;
    const short=Array.from(query).slice(0,-1).join('');
    if(pass||!short)throw Object.assign(Error(missing),{code:'XHS_TOPIC_MISS',topic:topics[i]});
    if(!(await step('retry')).ok)throw Error('话题输入状态变化，停止预检');
    query=short;t.guard();await wc.insertText('#'+query);
   }
  }
  await t.until(async()=> (await step('verify')).ok,'未核实话题 #'+topics[i],5000);
 }
}
module.exports={topicStep,addTopics};
