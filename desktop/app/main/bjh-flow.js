'use strict';
const {call,wait,isEditor}=require('./bjh-editor'),page=require('./bjh-page'),receipt=require('./bjh-receipt');
const url=require('./article-publish').EDITORS.baijiahao.url;
async function prepare({wc,item,identity,stop=()=>false,progress=()=>{}}){
 const guard=()=>{if(stop()||wc.isDestroyed())throw Error('已停止')};
 const run=async phase=>{
  guard();if(!isEditor(wc.getURL()))throw Error('请先登录百家号并核对账号');
  const r=await call(wc,page,{...item,phase});if(r?.error)throw Error(r.error);return r;
 };
 guard();progress('正在打开图文编辑器');
 let nav='';wc.loadURL(url).catch(e=>{if(e.code!=='ERR_ABORTED')nav='图文编辑器加载失败'});
 await wait(2200);
 let state;
 for(let i=0;i<140;i++){
   guard();
   if(nav&&i>40&&!isEditor(wc.getURL()))throw Error(nav);
   if(isEditor(wc.getURL())){
    state=await run('state').catch(()=>null);
    if(state?.editor&&typeof state.ai==='boolean'&&typeof state.podcast==='boolean')break;
   }
   await wait(500);
 }
 if(!state?.editor)throw Error('编辑页未就绪，请核对登录或验证提示');
 await wait(2400);
 if(!identity?.portrait||!await call(wc,av=>[...document.querySelectorAll('img.portrait')].some(e=>e.src.split('?')[0]===av),identity.portrait))throw Error('当前编辑页与后台账号头像不匹配');
 progress('核对并写入标题、正文');
 for(let i=0;i<2;i++){
  const next=await run('focus');if(next.done)break;
  if(!next.target)throw Error('编辑器没有获得焦点');
  guard();await wc.insertText(item[next.target]);await wait(600);
  if(next.target==='body'){
   wc.sendInputEvent({type:'keyDown',keyCode:'End'});wc.sendInputEvent({type:'keyUp',keyCode:'End'});
  }
  await wait(1600);state=await run('state');
  if(next.target==='title'&&!state.okT)throw Error('标题回读不一致，停止写入');
 }
 for(let n=0;n<10;n++){
  state=await run('state');if(state.count&&state.okT&&state.okB)break;await wait(450)
 }
 if(!state.count||!state.okT||!state.okB)throw Error('百家号字数为空或回读不一致');
 progress('核对 AI 声明、关闭播客并设置单图');
 for(let i=0;i<5;i++){const x=await run('settings');if(x.done)break;await wait(640)}
 await run('cover');await wait(1100);await run('upload');
 await wait(4400);
 for(let i=0;i<20;i++){let x=await run('crop');if(x.done||x.closed)break;await wait(700)}
 await wait(1900);
 const missing=s=>[!s.hasCover&&'封面',!s.okB&&'正文',!s.okT&&'标题',s.ai!==item.ai&&'AI声明',s.podcast!==false&&'播客',!s.count&&'字数',s.dialog&&'弹窗',!s.saved&&'保存回执'].filter(Boolean).join('、');
 let last='';
 for(let i=0;i<65;i++){
   state=await run('state');
   if(!missing(state))return state;
   if(last!==missing(state)){last=missing(state);progress('等待核实'+last)}
   await wait(750)
 }
 throw Error('未确认'+last+'，尚未提交');
}
async function submit({wc,item,stop=()=>false,progress=()=>{},beforeClick}){
 if(stop()||wc.isDestroyed()||!isEditor(wc.getURL()))throw Error('编辑器已关闭或停止');
 progress('保存提交标记');beforeClick();
 if(stop())throw Error('队列已停止');
 const r=await call(wc,page,{...item,phase:'publish'});
 if(!r?.clicked)throw Error(r?.error||'未识别提交状态');
 progress('等待百家号回执');
 let confirmed=false,latest;
 for(let i=0;i<120;i++){
  if(wc.isDestroyed()||stop())throw Error('点击后中断，请核对作品管理');
  await wait(i<12?320:700);
  latest=await call(wc,receipt,{title:item.title,confirm:!confirmed}).catch(()=>null);
  if(latest?.error)throw Error(latest.error);
  if(latest?.confirmed)confirmed=true;
  if(latest?.submitted){
    if(!latest.status)latest.status='已提交，待核实上线';
    await wait(1200);return latest;
  }
  if(latest?.attention&&i>8)throw Error('平台弹窗需要核对，未重复点击');
 }
 throw Error('未能确认提交回执，请核对作品管理，勿重发');
}
module.exports={prepare,submit};