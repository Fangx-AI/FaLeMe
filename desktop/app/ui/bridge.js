'use strict';
(()=>{
 const labels={xhs:'小红书长文',wechat:'公众号',weibo:'微博',douyin:'抖音',sph:'视频号'};
 const notes={xhs:'进入「写长文」，保留纯文本与换行。',wechat:'填写纯文本，按标题生成封面并上传。',weibo:'标题和正文合并为一条短微博，最多 140 字。',douyin:'仅上传下方单独选择的视频。',sph:'仅上传下方单独选择的视频。'};
 let timer;
 const api=()=>window.dyWin?.bridge;
 function mount(box,keys,get){
  const {el,toast}=window.DY;
  const bar=el('div',{class:'bj-bar',style:'padding:10px 12px;background:white;gap:8px;flex-wrap:wrap;border-radius:8px;margin-bottom:12px'},[
   el('strong',{},'发布前预检'),...keys.map(p=>el('button',{class:'btn btn-sm','data-bridge':p,style:'margin-left:0',onclick:()=>open(p,get).catch(e=>toast(e.message))},labels[p])),
   el('span',{class:'bj-tip'},'后台填稿，停在提交前')
  ]);
  const head=box.querySelector('.pub-main .pub-head');
  if(head)head.after(bar);else box.prepend(bar);
 }
 async function open(p,get){
  clearInterval(timer);
  const {el,state,modal,toast,refresh}=window.DY;
  const bridge=api();
  const info=el('div',{class:'bj-status','aria-live':'polite'});
  const wrap=(...items)=>el('div',{class:'bj-stack'},items);
  const tip=s=>el('div',{class:'bj-tip'},s);
  const current=()=>info.isConnected&&!document.querySelector('#modal').classList.contains('hidden');
  const active=async job=>{
   const waiting=['running','login'].includes(job.phase);
   const actions=[{label:'收起'}];
   if(job.phase!=='running')actions.push({label:job.phase==='login'?'查看登录页':'查看官方页面',primary:true,onClick:async()=>{await bridge.show();return true}});
   actions.push({label:waiting?'停止预检':'关闭官方窗口',onClick:async()=>{
    if(!waiting&&!confirm('关闭后未保存的内容可能丢失，确认关闭官方窗口？'))return true;
    await bridge.stop();clearInterval(timer);
   }});
   info.textContent=job.stage;
   modal(labels[job.platform]+' · '+job.name,wrap(info,tip('平台可能自动保存草稿。打开官方页面后由你操作，关闭窗口可结束预检。')),actions);
   clearInterval(timer);
   timer=setInterval(async()=>{
    if(!current()){clearInterval(timer);return}
    try{
     const next=await bridge.status();
     if(!current())return;
     if(!next){clearInterval(timer);info.textContent='窗口已关闭，请重新打开预检';return}
     if(next.phase!==job.phase)await active(next);
     else info.textContent=next.stage;
    }catch{clearInterval(timer)}
   },1000);
  };
  const running=await bridge?.status();
  if(running)return active(running);
  const accounts=state.accounts.filter(a=>a.platform===p&&a.loginState==='ok');
  const select=el('select',{class:'input','aria-label':'账号'},accounts.length?accounts.map(a=>el('option',{value:a.id},a.name)):[el('option',{value:''},'尚未登录')]);
  const pub=get(),isVideo=p==='douyin'||p==='sph';
  const title=el('input',{class:'input','aria-label':'标题',value:pub.title||'',placeholder:p==='weibo'?'标题可留空':'标题'});
  const body=el('textarea',{class:'textarea','aria-label':'正文',rows:7,placeholder:isVideo?'视频描述':'正文'},String(pub.body||''));
  const xs=p==='xhs'?XhsSettings.controls(select):null;
  let media,starting=false;
  const pick=el('button',{class:'btn',onclick:async()=>{
   try{if(!bridge)return toast('请在桌面版中选择视频');
    const file=await bridge.pick(p);if(file){media=file;pick.textContent=file.name}
   }catch(e){toast(e.message)}
  }},'选择本地视频 · MP4 / MOV · 最大 512 MB');
  const run=async login=>{
   if(starting)return true;
   if(!bridge)return toast('请在桌面版中使用预检')||true;
   if(!login&&!select.value){info.textContent='请先登录账号';return true}
   if(!login&&isVideo&&!media){info.textContent='请先选择视频';return true}
   starting=true;
   try{
    const task=bridge.start({platform:p,login,...(xs?xs.read():{}),accountId:select.value,title:title.value,body:body.value,fileId:media?.id});
    setTimeout(async()=>{if(current()&&starting){const x=await bridge.status().catch(()=>null);if(x&&current()&&starting)active(x)}},300);
    const r=await task;
    if(r.phase==='logged')await refresh();
    if(!current()){toast(r.stage);return true}
    clearInterval(timer);
    if(['error','ready'].includes(r.phase)&&await bridge.status())await active(r);
    else {toast(r.stage);await open(p,()=>({title:title.value,body:body.value}))}
   }catch(e){info.textContent=e.message.split('Error: ').pop()}
   finally{starting=false}
   return true;
  };
  const buttons=[{label:'取消'}];
  if(['wechat','sph'].includes(p))buttons.push({label:accounts.length?'重新扫码':'扫码登录',onClick:()=>run(true)});
  else if(!accounts.length)buttons.push({label:'账号管理',onClick:()=>{window.DY.openTab('accounts')}});
  if(accounts.length)buttons.push({label:isVideo?'上传并预检':'填稿并预检',primary:true,onClick:()=>run(false)});
  modal(labels[p]+' · 发布前预检',wrap(select,tip(notes[p]+' 不加入定时队列，不自动提交。平台可能保存草稿。'),isVideo?pick:null,title,body,xs?.box||null,info),buttons);
 }
 window.studioBridge={mount,login:async()=>{
  const a=DY.state.accounts.find(x=>x.platform==='sph'&&x.loginState==='ok');
  if(!api())return DY.toast('请在桌面程序扫码');
  if(!confirm('打开视频号官方窗口扫码登录？'))return;
  const result=await api().start({platform:'sph',accountId:a?.id,login:true});
  await DY.refresh();DY.toast(result.stage)
 }};
})();