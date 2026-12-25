'use strict';
(()=>{
 let timer;
 const status=async()=>{try{return await window.dyWin?.sohuBatch?.status()}catch{return null}};
 window.sohuBatch=async()=>{
  const {el,toast,modal,rpc,state,openTab,refresh}=window.DY;
  const bridge=window.dyWin?.sohuBatch;
  const text=(t,cls='')=>el('span',{class:cls},t);
  const button=(t,fn)=>el('button',{class:'btn btn-sm',onclick:fn},t);
  const wrap=(...nodes)=>el('div',{class:'bj-stack'},nodes);
  const note=text('','bj-status');
  const show=async()=>{
   const x=await status();
   if(x?.index===0)note.textContent=x.stage;
   else if(x)note.textContent='第 '+x.index+' / '+x.total+' 篇　'+x.stage;
   else {clearInterval(timer);if(!note.textContent.includes('完成'))note.textContent='请到发布记录核对每篇的状态'}
  };
  const progress=()=>{
   clearInterval(timer);timer=setInterval(show,900);
   modal('搜狐号批量发布',wrap(note,text('请保持「发了么」运行。停止后，已提交的稿件仍在平台上。')),[{label:'停止队列',onClick:async()=>{await bridge.stop();note.textContent='已请求停止，请核对当前稿件';return true}},{label:'收起'}]);
  };
  if(await status()){progress();return}
  const accs=state.accounts.filter(a=>a.platform==='sohu'&&a.loginState==='ok');
  if(!accs.length)return toast('请先登录搜狐号');
  const accounts=el('select',{class:'input'},accs.map(a=>el('option',{value:a.id},a.name)));
  const gap=el('input',{type:'number',class:'input',value:String(Math.max(60,state.settings?.pubMinGapSec??60)),min:60,max:86400,style:'width:100px'});
  const drafts=(await rpc('drafts.list')).filter(d=>d.kind==='article'&&d.title&&d.body);
  const items=[],bodySet=new Set(),list=wrap(),total=text(''),preview=wrap();
  const update=()=>{total.textContent='已选 '+items.filter(e=>e.enabled.checked).length+' / 5 篇'};
  const add=(d,selected=false)=>{
   const key=d.body.replace(/\s+/g,'');if(!key||bodySet.has(key))return false;
   bodySet.add(key);
   const enabled=el('input',{type:'checkbox',checked:selected,onchange:update});
   const ai=el('input',{type:'checkbox',checked:true});
   const entry={d,enabled,ai};items.push(entry);
   const detail=el('details',{class:'bj-detail'},[el('summary',{},d.title),el('div',{class:'bj-copy'},d.body)]);
   list.append(el('div',{class:'bj-line'},[enabled,detail,el('label',{title:'勾选后会在搜狐号标注采用 AI 生成内容'},[ai,' AI 内容'])]));update();return true;
  };
  for(const d of drafts)add(d);
  const file=el('input',{type:'file',accept:'.txt,.md',multiple:true,style:'display:none'});
  file.onchange=async()=>{
   let count=0;
   for(const f of file.files){
    if(f.size>1500000){toast('文件过大，请按文章分开导入');continue}
    const raw=(await f.text()).trim();
    for(const part of raw.split(/\r?\n---\r?\n/)){
     const [head,...rest]=part.trim().split(/\r?\n/);
     if(add({title:head.replace(/^#\s+/,''),body:rest.join('\n').trim()},items.filter(e=>e.enabled.checked).length<5))count++;
    }
   }
   file.value='';toast('新增 '+count+' 篇，重复正文已略过');
  };
  update();list.classList.add('bj-scroll');
  modal('搜狐号批量发布',wrap(text('选择本机账号，提交前会再显示搜狐号的实际昵称。'),accounts,
    el('div',{class:'bj-bar'},[text('最小间隔（秒）'),gap,total,button('导入 TXT / MD',()=>file.click()),file]),
    text('首行为标题，其余为正文。支持一次选多个文件，或用单独一行 --- 分隔文章。','bj-tip'),
    list,preview,text('每篇至少间隔 60 秒。只发纯文字图文，自动制作单图标题封面。请按实际情况勾选 AI 内容。未取得回执会停止。','bj-tip')),
   [{label:'取消'},{label:'核对账号和稿件',primary:true,onClick:async()=>{
     if(!bridge)throw Error('请使用新版桌面客户端');
     const chosen=items.filter(e=>e.enabled.checked).map(e=>({title:e.d.title,body:e.d.body,media:e.d.media,ai:e.ai.checked}));
     if(!chosen.length||chosen.length>5)throw Error('请选择 1 至 5 篇');
     if(!gap.checkValidity()||gap.value==='')throw Error('请检查发布间隔');
     const req={id:accounts.value,items:chosen,gap:Number(gap.value)};
     note.textContent='正在核对搜狐号昵称，尚未提交';
     progress();
     try{
       const x=await bridge.start(req);clearInterval(timer);
       if(x.cancelled){await window.sohuBatch();return true}
       const ok=x.results.filter(i=>i.submitted).length;
       if(!note.isConnected||note.closest('.hidden')){toast('搜狐号已提交 '+ok+' / '+x.total+' 篇，详见发布记录');return true}
       modal('搜狐号发布结果',wrap(text('已提交 '+ok+' / '+x.total+' 篇，审核与上线以平台为准。'),...x.results.map(i=>text((i.index+1)+'　'+chosen[i.index].title+'　'+(i.error||i.status))),x.stopped?text('队列已停止'):null),[{label:'关闭'},{label:'发布记录',primary:true,onClick:async()=>{await refresh();window.focusTask(null,req.id)}}]);
     }catch(e){clearInterval(timer);modal('未继续发布',wrap(text(e.message)))}
     return true
   }}]);
 };
})();