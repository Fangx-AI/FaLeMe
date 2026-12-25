'use strict';
const {call,wait,identify}=require('./dual-editor'),page=require('./dual-page'),{EDITORS}=require('./article-publish');
const run=(ctx,phase)=>call(ctx.wc,page,{...ctx.item,phase,p:ctx.account.platform,name:ctx.identity.name});
async function prepare(ctx){
 const {wc,account,identity,item,stop,progress}=ctx,p=account.platform,z=p==='zhihu';
 const guard=()=>{if(stop()||wc.isDestroyed())throw Error('已停止')};
 if(identity.name!==account.name)throw Error('后台昵称不匹配');
 guard();progress('核对编辑器与账号');
 const edit=ctx.resume||EDITORS[p].url;
 wc.loadURL(edit).catch(()=>{});
 let state;
 for(let i=0;i<115;i++){
  guard();await wait(510);
  state=await run(ctx,'state').catch(()=>null);
  if(state&&!state.error&&(!ctx.resume||state.okB&&state.okT))break;
 }
 if(!state||state.error||ctx.resume&&(!state.okB||!state.okT))throw Error('编辑器、昵称或草稿不匹配');
 await wait(2000);progress('填写标题和正文');
 for(const f of ['title','body']){
  guard();const s=await run(ctx,f);if(s.done)continue;
  if(s.error||!s.focus)throw Error(s.error||'未获得焦点');
  await wc.insertText(f==='body'?item.body.replace(/\n\n/g,'\n'):item.title);
  await wait(1700)
 }
 for(let i=0;i<45;i++){
  guard();await wait(500);const s=await run(ctx,'state');
  if(s.okB&&s.okT&&(!z||s.tail.includes('创作声明')))break
 }
 await wait(1700);guard();progress('核对平台声明和可见性');
  if(!z){
  for(const t of ['无封面','不投放广告','引用AI','头条首发','发布得更多收益']){
   guard();
   const pt=await call(wc,({t,on})=>{
    const labels=[...document.querySelectorAll('label')].filter(e=>e.getClientRects().length&&e.innerText?.trim()===t);
    if(labels.length!==1)return {missing:true};
    const e=labels[0],input=e.querySelector('input');
    if((input?.type==='radio'?!!e.querySelector('.byte-radio-inner.checked'):!!input?.checked)===on)return null;
    e.scrollIntoView({block:'center',behavior:'instant'});
    const r=(e.querySelector('[class*="inner-text"]')||e).getBoundingClientRect();
    return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
   },{t,on:t==='引用AI'?item.ai:['无封面','不投放广告'].includes(t)});
   if(pt?.missing)throw Error('头条号未找到'+t);
   if(pt){
    await wait(510);
    if(!await call(wc,({x,y,t})=>document.elementFromPoint(x,y)?.closest('label')?.innerText?.trim()===t,{...pt,t}))throw Error('选项位置变化');
    for(const type of ['mouseMove','mouseDown','mouseUp']){wc.sendInputEvent({type,...pt,button:'left',clickCount:1});await wait(115)}
    await wait(680);
   }
  }
 }
if(z&&item.ai){
 for(let i=0;i<8;i++){
 const q=await call(wc,()=>{const b=[...document.querySelectorAll('button.InputLike')].find(e=>e.innerText.includes('无声明'));if(!b)return 'done'; const el=[...document.querySelectorAll('.Select-option')].find(e=>e.innerText.includes('包含 AI 辅助创作'));if(el){el.click();return 'choice'}b.scrollIntoView({block:'center',behavior:'instant'});b.focus();const r=b.getBoundingClientRect();return {x:Math.round(r.x+20),y:Math.round(r.y+r.height/2)}});if(q==='done')break;
 if(q!=='choice'){await wait(350);for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,...q,button:'left',clickCount:1})}await wait(1050)
}

 }
 for(let i=0;i<38;i++){
  guard();const r=await run(ctx,'settings');
  if(r.error)throw Error(r.error);
  if(r.ready){await wait(1100);if((await run(ctx,'ready')).ready)return}
  await wait(720)
 }
 throw Error('发布设置或字数未通过核实');
}
async function submit(ctx){
 const {wc,account,identity,item,stop,beforeClick,progress}=ctx,p=account.platform,z=p==='zhihu';
 if(stop()||!(await run(ctx,'ready')).ready)throw Error('提交前状态变化');
 progress(z?'提交知乎文章':'查看头条发布预览');
 if(z)beforeClick();
 if(!(await run(ctx,'publish')).clicked)throw Error('按钮状态变化');
 if(!z){
 let responded=false;
 for(let i=0;i<70;i++){
   if(stop())throw Error('已停止');
   await wait(400);
   const v=await call(wc,allow=>{
    const dialog=document.querySelector('.byte-modal');
    if(dialog&&allow&&dialog.querySelector('.byte-modal-content')?.innerText.trim()==='该文章选择了“不投放广告”，将不会产生广告收益。'){
     const btn=[...dialog.querySelectorAll('button')].find(e=>e.innerText.trim()==='确定');
     if(btn){btn.click();return {ad:true}}
    }
    if(/请完成封面图设置|请先选择|验证码|请上传封面/.test(document.body.innerText))return {error:'封面或登录状态需核对'};
    return {preview:[...document.querySelectorAll('.publish-footer-content button')].some(e=>e.innerText.trim()==='确认发布')};
   },!responded);
   if(v.ad)responded=true;
   if(v.error)throw Error(v.error);
   if(responded||v.preview)break;
 }
 let ready=false;
 for(let n=0;n<36;n++){await wait(420);const state=await run(ctx,'confirm');if(state.preview){ready=true;break}}
 if(!ready||stop())throw Error('头条预览未就绪，请核实草稿');
 progress('提交头条文章');beforeClick();
 if(!(await run(ctx,'final')).clicked)throw Error('确认按钮状态发生变化，停止');

 }
 progress('等待平台回执');let finalAd=false;
 for(let i=0;i<65;i++){
  await wait(560);if(stop())throw Error('已停止，核实作品列表后再操作');
  const r=await call(wc,({title,z,respond})=>{
   const shown=e=>e.getClientRects().length;
   if(!z&&respond){
    const modal=[...document.querySelectorAll('.byte-modal')].filter(shown);
    if(modal.length===1&&modal[0].querySelector('.byte-modal-content')?.innerText.trim()==='该文章选择了“不投放广告”，将不会产生广告收益。'){
     const btn=[...modal[0].querySelectorAll('button')].find(e=>e.innerText.trim()==='确定');
     if(btn){btn.click();return {noAds:true}}
    }
   }
   const text=[...document.querySelectorAll('.Toast,.byte-message,.byte-notification,[role=alert],.Modal,.byte-modal')].filter(shown).map(e=>e.innerText).join(' ');
   if(/发布失败|操作频繁|验证码|需要验证|达到上限/.test(text))return {error:text.slice(0,90)};
   if(/发布成功|提交成功|已提交审核/.test(text))return {submitted:true,status:'已提交'};
   if(z&&/^\/p\/\d+\/?$/.test(location.pathname)&&[...document.querySelectorAll('h1')].some(e=>e.innerText.trim()===title))return {submitted:true,status:'已发布'};
   if(!z&&location.pathname==='/profile_v4/graphic/articles'&&[...document.querySelectorAll('.article-card-bone a.title')].some(e=>e.innerText.trim()===title))return {submitted:true,status:'已提交'};
   if(iDialog()&&text.length)return {dialog:text.slice(0,84)};
   function iDialog(){return [...document.querySelectorAll('.Modal,.byte-modal')].some(shown)}
  },{title:item.title,z,respond:!finalAd}).catch(()=>null);
  if(r?.noAds){finalAd=true;continue}
  if(r?.error||r?.dialog&&i>15)throw Error(r.error||r.dialog);
  if(r?.submitted)return r;
 }
 const result=await identify(wc,p);
 if(result.name===identity.name&&result.titles.filter(t=>t===item.title).length===1)return {submitted:true,status:'已在作品列表'};
 throw Error('未确认平台回执，请核实，不要重发')
}
module.exports={prepare,submit};