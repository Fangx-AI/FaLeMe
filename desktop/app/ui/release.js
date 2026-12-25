'use strict';
(()=>{
 const labels={douyin:'抖音',sph:'微信视频号',xhs:'小红书图文'};
 const phases={preparing:'预检中',ready:'待本人确认',stopped:'未提交',sending:'提交中',unknown:'结果未知',submitted:'已提交待核',review:'平台审核中',manual:'本人已核实',published:'平台已发布',archive:'历史回执'};
 const api=()=>window.dyWin?.release;
 const el=(...args)=>window.DY.el(...args);
 const line=(k,v)=>el('div',{class:'rf-line'},[el('span',{},k),el('div',{},v)]);
 const block=(children)=>el('div',{class:'rf-grid'},children);
 const btn=(text,fn,primary=false)=>el('button',{class:'btn btn-sm'+(primary?' btn-primary':''),onclick:async ev=>{
  const b=ev.currentTarget;b.disabled=true;try{await fn()}catch(e){DY.toast(e.message)}finally{b.disabled=false}
 }},text);
 const error=e=>String(e.message).split('Error: ').pop().split('\n')[0];
 let timer;
 function summary(r,{single=false}={}){
  const f=r.form||{};
  return el('section',{class:'rf-summary'},[
   single ? line('本次结果',phases[r.phase]||'待核实') : el('strong',{},(r.kind==='video'&&r.platform==='xhs'?'小红书视频':labels[r.platform])+' · '+r.name+'　'+phases[r.phase]),
   single ? null : line('标题',f.title),r.platform==='xhs'?line('合集',Object.hasOwn(f,'collection')?f.collection||'不加入合集':'历史未记录'):null,line('简介',f.description||f.body||'无正文'),line('话题',(Array.isArray(f.topics)?f.topics:[]).map(t=>'#'+t).join(' ')||'未添加'),
   r.platform==='xhs'?line('原创声明',typeof f.original==='boolean'?(f.original?'声明原创':'不声明原创'):'历史未记录'):null,
   line('发布设置',[f.ai?'含 AI 生成内容':'未选 AI 标注',f.position,f.visibility,f.time,f.cover?.name?'自定义封面 '+f.cover.name:f.cover].filter(Boolean).join(' · ')),
   line('素材',(Array.isArray(r.media)?r.media:[]).map(m=>m?.name || (typeof m==='string'?m.split(/[\\/]/).pop():'')).filter(Boolean).join('、')),typeof r.cover==='string'&&r.cover.startsWith('data:image/jpeg;base64,')?line('封面预览',el('img',{src:r.cover,alt:'预检封面',style:'max-width:160px;max-height:128px'})):r.phase==='ready'&&!f.cover?.name?line('封面预览','平台未开放缩略图，请确认接受平台默认封面后再提交'):null,line('核验结果',r.message),r.workUrl?line('作品地址',r.workUrl):null
  ]);
 }
 const records=async target=>{DY.closeModal();DY.state.recordsTab='list';DY.state.recordTarget={taskId:target?.id,accountId:target?.accountId,latest:true};DY.state.recPage=1;DY.state.recFrom=DY.state.recTo=DY.state.recordQuery=DY.state.recordKind='';await DY.refresh();DY.openTab('records');return true};
 function progress(s,back){
  clearInterval(timer);
  const status=el('div',{class:'rf-note',role:'status','aria-live':'polite'},s.stage);
  const area=block([status,...s.rows.map(row=>summary(row))]),actions=[];
  if(s.rows.length===2)area.classList.add('rf-pair');
  const active=()=>area.isConnected&&!document.getElementById('modal').classList.contains('hidden');
  if(s.phase==='ready'){
   actions.push({label:'取消预检，返回编辑',onClick:async()=>{await api().stop();await DY.refresh();back();return true}});
   const ack=el('input',{type:'checkbox'});
   area.append(el('label',{class:'rf-consent'},[ack,' 我已逐个平台核对账号、素材、标题、简介、话题、声明及发布设置，同意立即公开发布。']));
   actions.push({label:'确认公开发布 '+s.rows.length+' 条',primary:true,onClick:async()=>{
    if(!ack.checked){status.textContent='请先核对所有平台并勾选确认';ack.focus();return true}
    if(!confirm('立即公开发布到 '+s.rows.map(r=>labels[r.platform]+'（'+r.name+'）').join('、')+'？'))return true;
    const p=api().commit({confirm:true,token:s.token,versions:s.rows.map(r=>r.version)});
    progress({...s,phase:'sending',stage:'复核并提交中，勿重复操作'},back);
    try{const result=await p;await DY.refresh();if(inProgress())progress(result,back);else DY.toast('请查看发布记录')}
    catch(e){await DY.refresh();problem(error(e))}
    return true;
   }});
  }else if(s.phase==='complete')actions.push({label:'查看发布记录',primary:true,onClick:()=>records(s.rows.find(r=>['unknown','stopped'].includes(r.phase))||s.rows[0])});
  else if(s.phase==='verify'||s.phase==='blocked'){
   const r=s.rows.find(x=>x.phase==='unknown');actions.push({label:s.phase==='blocked'?'查看原发布页':'打开平台验证',onClick:async()=>{await api().show(r.id);return true}},{label:'结束并查记录',onClick:async()=>{await api().stop();return records(r)}});
  }else{
   actions.push({label:'收起'});
   if(s.phase==='preparing')actions.push({label:'停止预检',onClick:async()=>{await api().stop();await DY.refresh()}});
  }
  DY.modal('跨平台发布 · '+({ready:'核对最终内容',complete:'提交结果',verify:'等待验证',blocked:'待核实，不要重复提交',sending:'等待回执'}[s.phase]||'仅上传预检'),area,actions);
  area.dataset.release='1';
  if(['sending','preparing','ready'].includes(s.phase))timer=setInterval(async()=>{
   if(!active()){clearInterval(timer);return}
   try{const live=await api().status();if(!active())return;
    if(!live){clearInterval(timer);status.textContent='已结束或过期，请查看发布记录';if(s.phase==='ready')problem('确认已过期，未提交，请重新预检');return}
    if(live.phase!==s.phase)progress(live,back);else status.textContent=live.stage;
   }catch{clearInterval(timer)}
  },1200);
 }
 function inProgress(){return document.querySelector('#modal:not(.hidden) [data-release]')}
 function problem(msg){
  clearInterval(timer);
  if(!inProgress())return DY.toast(msg);
  DY.modal('操作已停止',block([el('p',{role:'alert'},msg)]),[{label:'关闭'},{label:'查看发布记录',onClick:records}])
 }
 async function open(image,pub,stopped){
  const running=await api()?.status();
  if(running&&stopped)return DY.toast('请先处理正在预检的任务');
  if(running)return progress(running,()=>open(image,pub));
  const platforms=stopped?[stopped.platform]:image?['xhs']:['douyin','sph'];
  const input=(label,value,ph,tag='input')=>{
   const node=el(tag,{class:'input',placeholder:ph,'aria-label':label,...(tag==='input'?{value}:{} )},tag==='textarea'?value:'');
   return [node,el('label',{},[label,node])];
  };
  const bindings=[];
  const files=pub.media||[];
  let selected;
  const media=el('div',{class:'rf-file'},files.length?files.map(x=>x.name).join('、'):image?'支持 1–9 张 JPG 或 PNG，每张不超过 16 MB':'支持 1 条 MP4 或 MOV，不超过 512 MB');
  const pick=btn(image?'选择本地图片':'选择本地视频',async()=>{
   if(!api())return DY.toast('请在新版桌面程序选择文件');
   const x=await api().pick(image?'image':'video');if(x){selected=x;media.textContent=x.names.join('、')}
  });
  const sections=platforms.map(p=>{
   const accounts=DY.state.accounts.filter(x=>x.platform===p&&x.loginState==='ok'&&(!stopped||x.id===stopped.accountId&&x.name===stopped.name));
   const select=el('select',{class:'input','aria-label':labels[p]+' 账号'},[el('option',{value:''},accounts.length?'不发布到该平台':'尚未登录'),...accounts.map(a=>el('option',{value:a.id},a.name))]);
   const [title,t]=input('标题 · 最多 '+({sph:16,douyin:30,xhs:20}[p])+' 字',pub.title||'','必填');
   const [body,b]=input('简介',pub.body||'','允许留空，空白即无正文','textarea');
   const [tags,h]=input('话题 · '+(p==='douyin'?'最多 5 个':'最多 10 个'),(Array.isArray(pub.tags)?pub.tags.join(' '):pub.tags)||'','多个话题用空格隔开');
   const ai=el('select',{class:'input','aria-label':labels[p]+' AI 声明'},[el('option',{value:''},'请选择 AI 声明'),el('option',{value:'yes'},'含 AI 生成内容'),el('option',{value:'no'},'未使用 AI 生成内容')]);
   const xhs=p==='xhs'?XhsSettings.controls(select):null;
   const form=block([t,b,h,xhs?xhs.box:ai,el('small',{},(p==='sph'?'不显示位置 · ':'')+'公开 · 立即发布 · '+(image?'首图封面':'平台生成封面'))]);
   form.hidden=true;
   select.onchange=()=>{form.hidden=!select.value};
   if(stopped){
    select.value=stopped.accountId;select.disabled=true;form.hidden=!select.value;
    title.readOnly=body.readOnly=tags.readOnly=true;
   }
   bindings.push({select,read:()=>({platform:p,accountId:select.value,title:title.value,description:body.value,topics:tags.value,...(xhs?xhs.read():{ai:ai.value==='yes'})}),ai:xhs?.ai||ai});
   return el('section',{class:'rf-summary'},[el('strong',{},labels[p]),select,form]);
  });
  const note=el('div',{class:'rf-note',role:'status'},'仅上传预检，可能产生平台草稿。预检后需另行核对确认才会公开发布。');
  const content=block([note,el('div',{class:'rf-fileline'},[pick,media]),...sections]);
  if(stopped)note.textContent='仅重新预检 '+labels[stopped.platform]+' · '+stopped.name+'，请重选原视频并核对 AI 声明。预检可能产生平台草稿，仍需重新确认才会公开发布。';
  if(platforms.length===2)content.classList.add('rf-pair');
  const edit=()=>DY.modal(image?'小红书图文 · 核对发布':'视频 · 核对发布',content,[{label:'取消'},{label:'上传并预检，不发布',primary:true,onClick:async()=>{
   if(!api()){note.textContent='请使用新版桌面程序进行预检';return true}
   const chosen=bindings.filter(x=>x.select.value);
   if(!chosen.length||chosen.some(x=>!x.ai.value)){note.textContent='请至少选择一个账号，并逐个确认 AI 声明';return true}
   if(!selected&&(!files.length||!image&&files.length!==1)){note.textContent='请选择一条视频或一组图片';return true}
   let rows;try{rows=chosen.map(x=>x.read())}catch(e){note.textContent=e.message;return true}
   const run=api().prepare({image,selection:selected?.id,paths:selected?[]:files.map(m=>m.path),rows,...(stopped?{retryStoppedId:stopped.id}:{})});
   progress({rows:[],phase:'preparing',stage:'核对文件与账号，尚未提交'},edit);
   try{const result=await run;if(inProgress())progress(result,edit);else DY.toast('预检完成，回到核对发布继续')}
   catch(e){if(inProgress()){clearInterval(timer);note.textContent=error(e);edit()}else DY.toast(error(e))}
   return true;
  }}]);
  edit();
 }
 const seriesLabels={running:'执行中',pending:'待执行',retry:'待重新预检',skipped:'话题未匹配',hold:'已暂停，需核对',published:'已发布',review:'审核中'};
 const beijing=ms=>new Date(ms+28800000).toISOString().slice(0,19).replace('T',' ');
 function seriesHeader(p){
  return [
   line('小红书账号',p.name+(p.group?' · '+p.group:'')),
   line('北京时间',beijing(p.start)+' 至 '+beijing(p.end).slice(11)),
   line('最短间隔',p.interval/60000+' 分钟，从实际提交时间起算'),
   line('话题未匹配','仅重新预检一次。'+(p.allowSkip?'再次失败保留回执，跳过本篇。':'本批按序发布，再次失败暂停整批。')+'多篇失败或结果不明时停止。')
  ];
 }
 async function inspectSeries(){
  const p=await api().seriesInspect();
  if(!p)return true;
  const ack=el('input',{type:'checkbox'});
  const note=el('div',{class:'rf-note',role:'status'},'当前只读取了本地文件。确认后将按清单上传并公开发布，需保持桌面程序运行。');
  const area=block([...seriesHeader(p),line('下次最早执行',beijing(p.due)),note,
   ...p.entries.map((e,i)=>el('section',{class:'rf-summary'},[
    el('strong',{},(i+1)+'　'+e.title+' · '+seriesLabels[e.state]),
    line('简介',e.form.description||'无正文'),
    line('话题',e.form.topics.map(t=>'#'+t).join(' ')||'无'),
    line('合集',e.form.collection||'不加入'),
    line('声明',[e.form.ai?'含 AI 生成内容':'未选 AI 标注',e.form.original?'声明原创':'不声明原创'].join(' · ')),
    line('图片顺序',e.media.map((m,j)=>(j===0?'封面':j+1)+' · '+m.name).join('\n'))
   ])),
   el('label',{class:'rf-consent'},[ack,' 我已逐篇核对账号、图序、正文、话题和声明，同意在上述时段按计划公开发布。'])
  ]);
  let submitting=false;
  DY.modal('核对小红书图文清单 · '+p.entries.length+' 篇',area,[{label:'取消'},{label:'确认排期与发布',primary:true,onClick:async()=>{
   if(!ack.checked){note.textContent='请先逐篇核对，并勾选确认。';ack.focus();return true}
   if(submitting)return true;
   submitting=true;
   try{await api().seriesStart({token:p.token,versions:p.entries.map(e=>e.version),confirm:true});await seriesPanel()}
   catch(e){DY.toast(error(e));await seriesPanel()}
   return true;
  }}]);
  return true;
 }
 async function seriesPanel(){
  const s=await api().seriesStatus(),active=['active','running'].includes(s.phase);
  const states={active:'等待执行',running:'执行中',paused:'已暂停',expired:'时段结束',complete:'处理结束',ended:'已结束'};
  const actions=[{label:'关闭'}];
  const area=block([]);
  if(s.name){
   area.append(...seriesHeader(s),el('div',{class:'rf-note',role:'status'},states[s.phase]+' · '+s.reason));
   if(active&&s.nextAt)area.append(line('下次最早执行',beijing(s.nextAt)));
   const c=s.counts;
   area.append(line('本批进度','已发布 '+c.published+'　审核中 '+c.review+'　待执行 '+c.pending+(c.running?'　执行中 '+c.running:'')+'　待重检 '+c.retry+'　跳过 '+c.skipped+'　需核对 '+c.hold));
   for(const [i,e] of s.entries.entries()){
    const row=el('div',{class:'rf-summary'},[el('strong',{},(i+1)+'　'+e.title+' · '+seriesLabels[e.state]),
     el('span',{},'预检 '+e.attempts+' 次'+(e.message?'　'+e.message:''))]);
    if(e.releaseId)row.append(btn('查看回执',()=>records({id:e.releaseId,accountId:s.accountId})));
    area.append(row);
   }
   const halt=async end=>{
    if(end&&!confirm('结束本批？剩余稿件将不再按此计划执行。'))return true;
    await api().seriesHalt({id:s.id,end});await seriesPanel();return true;
   };
   if(active)actions.push({label:'暂停批次',onClick:()=>halt(false)});
   if(s.phase==='paused')actions.push({label:'结束本批',onClick:()=>halt(true)});
   actions.push({label:'刷新进度',onClick:async()=>{await seriesPanel();return true}});
  }else area.append(el('div',{class:'rf-note',role:'status'},s.reason||'选择本机图文清单，逐篇核对后按计划执行。清单中的图片须存放在同一目录或子目录，旧脚本与旧授权不会运行。'));
  if(!active)actions.push({label:s.phase==='paused'?'核对原清单':'选择批次清单',primary:true,onClick:inspectSeries});
  area.dataset.seriesPanel='1';
  DY.modal('小红书图文批次',area,actions);
 }
 api()?.onSeriesNotice?.(msg=>{
  if(document.querySelector('#modal:not(.hidden) [data-series-panel]'))seriesPanel().catch(e=>DY.toast(error(e)));
  else window.DY?.toast('小红书图文批次 · '+msg);
 });
 function mount(box,image,pub){
  const bar=el('div',{class:'rf-bar'},[btn(image?'小红书图文 · 核对发布':'抖音 / 视频号 · 核对发布',()=>open(image,pub),true),el('span',{},image?'仅本次图文，单独核对后公开提交':'只发一条视频，可选两个平台。下方为独立的通用排期。'),
   image&&api()?.seriesStatus?btn('图文批次与进度',seriesPanel):null,
   btn('小红书后台设置',()=>XhsSettings.open()),!image?btn('视频号登录',()=>window.studioBridge.login()):null]);
  const head=box.querySelector('.pub-main .pub-head');
  if(head)head.before(bar);else box.prepend(bar);
 }
 function detail(r,options={}){
  const history=Array.isArray(r.history)?r.history.filter(Boolean):[];
  const more=block([summary(r,options),...history.map(x=>line(DY.fmt(x.at),x.message))]);
  const related=(DY.state.tasks||[]).map(t=>t.release).filter(Boolean);
  if(r.batchId&&!options.single){
   const siblings=related.filter(x=>x.batchId===r.batchId&&x.id!==r.id);
   if(siblings.length)more.append(line('同批回执',siblings.map(x=>[labels[x.platform],x.name,phases[x.phase]||'待核实'].join(' · ')).join('，')));
  }
  const untouched=x=>!x.clickedAt&&!x.attemptStartedAt&&!x.dispatchedAt&&!x.workUrl&&!x.platformSignal&&
   (!x.history||Array.isArray(x.history)&&x.history.every(h=>['preparing','ready','stopped'].includes(h?.phase)));
  if(r.channel==='desktop'&&r.phase==='stopped'&&untouched(r)&&r.key&&r.version&&['douyin','sph'].includes(r.platform)&&api()){
   if(related.some(x=>x.key===r.key&&(x.phase!=='stopped'||!untouched(x))))more.append(line('后续回执','该账号和素材另有处理记录，请先核对后续回执。'));
   else if(!DY.state.accounts.some(a=>a.id===r.accountId&&a.name===r.name&&a.platform===r.platform&&a.loginState==='ok'&&!a.provisional&&a.health?.ok!==false&&!(Date.parse(a.pauseUntil)>Date.now())))more.append(line('重新预检','原账号已变更、离线或暂不可用。'));
   else more.append(btn('仅重新预检此平台',()=>open(false,{title:r.form.title,body:r.form.description,tags:r.form.topics},r)));
  }
  if(['submitted','unknown','review'].includes(r.phase)&&api()){
   const next=async fn=>{const m=await fn(r.id);await DY.refresh();DY.closeModal();DY.toast(typeof m==='string'?m:'已记录人工核实')};
   more.append(btn('查作品管理（只读）',()=>next(api().review)),btn('本人已核实上线',()=>confirm('已在该平台看到这条作品上线？此操作只更新本地状态。')&&next(api().mark)));
  }
  if(['ready','preparing','sending','unknown'].includes(r.phase)&&api())more.append(btn(options.single&&r.batchId?'查看整批后台进度':'查看当前后台进度',async()=>{const s=await api().status();if(!s||!s.rows.some(x=>x.id===r.id))return DY.toast('无运行中的窗口');progress(s,records)}));
  return more;
 }
 window.ReleaseUI={mount,detail,phases};
})();
