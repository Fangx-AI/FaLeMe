'use strict';
const {dialog}=require('electron'),crypto=require('crypto'),path=require('path'),fs=require('fs');
const {hash,ledger,mediaInfo,build,account}=require('./release'),store=require('./store'),channels=require('./bridge-client');
let current,lock=false;
const busy=()=>!!current||lock;
const note={published:'平台已显示发布成功',review:'作品管理显示审核中',submitted:'已收到提交回执，待核实上线',unknown:'未收到确定回执，禁止重发，请查作品管理'};
function attach({win,handle:register,idle,partitionFor,otherBusy}){
 const actions={},source=Symbol('background');
 const handle=(key,fn)=>{actions[key]=fn;register(key,(...args)=>{
  if(['video-cli','douyin-image-cli','xhs-series'].includes(current?.channel)){
   if(key==='releaseStatus')return null;
   throw Error('后台正在操作，请从原入口处理');
  }
  return fn(...args);
 })};
 const journal=ledger(store),selections=new Map();journal.recover();
 const read=id=>store.db.studioReleases?.find(x=>x.id===id);
 const status=()=>current?{channel:current.channel,expiresAt:current.expiresAt,phase:current.phase,stage:current.stage,token:current.phase==='ready'?current.token:null,rows:current.rows.map(x=>({...read(x.id)||x,cover:current.jobs.get(x.id)?.driver?.cover||''}))}:null;
 const close=job=>{try{if(job?.view&&!job.view.isDestroyed())job.view.destroy()}catch{}};
 function finish(batch){
  clearTimeout(batch.timer);
  for(const job of batch.jobs.values())close(job);
  if(current===batch)current=null;
 }
 function stop(batch,why,extra={}){
  batch.cancelled=true;
  try{for(const x of batch.rows){
    const r=read(x.id);
    if(['ready','preparing'].includes(r?.phase))journal.move(x.id,'stopped',why,extra);
    if(r?.phase==='sending')journal.move(x.id,'unknown',note.unknown);
  }}finally{finish(batch)}
 }
 function assertActive(batch){
  if(current!==batch||batch.cancelled||otherBusy()||store.db.tasks.some(t=>t.status==='running'))throw Error('已停止或另有运行任务');
 }
 function filesFor({selection,paths,image}){
  if(selection){
   const item=selections.get(selection);
   if(!item||item.image!==image)throw Error('需重新选择本地文件');
   return item.files;
  }
  const root=fs.realpathSync(store.UPLOAD_DIR);
  return (paths||[]).map(p=>{
   const file=fs.realpathSync(p);
   if(path.dirname(file)!==root)throw Error('请通过本地文件选择器重新选择');
   return file;
  });
 }
 async function open(job,row,files,cancel,watch=false){
  if(row.platform!=='sph')return require('./release-electron').prepare(job,row,files,partitionFor,cancel,watch);
  const chrome=require('./chrome'),a=account(store.db,row);
  const result=await channels.start(job,{release:true,profile:chrome.profileDirFor(a),exe:chrome.findChrome(),name:a.name,form:row.form,file:files[0],watch:watch?row:null},()=>{job.closed=true});
  if(watch)return result.receipt;
  const {detail,cover}=await job.command('inspect');
  return {detail,cover,inspect:()=>job.command('inspect'),submit:()=>job.command('submit')};
 }
 handle('releaseStatus',status);
 handle('selectMedia',async kind=>{
  idle();lock=true;
  try{
   const image=kind==='image';
   const r=await dialog.showOpenDialog(win,{properties:image?['openFile','multiSelections']:['openFile'],filters:[{name:image?'图片':'视频',extensions:image?['png','jpg','jpeg']:['mp4','mov']}]});
   if(r.canceled||!r.filePaths.length)return null;
   const id=crypto.randomUUID();selections.clear();selections.set(id,{files:r.filePaths,image});
   return {id,names:r.filePaths.map(p=>path.basename(p))};
  }finally{lock=false}
 });
 handle('cancelRelease',()=>{
  if(!current)return true;
  if(current.phase==='sending')throw Error('正在提交，请等待回执');
  stop(current,'已取消，发了么未提交',current.channel==='xhs-series'?{stopCode:'SERIES_PAUSED'}:{});return true;
 });
 handle('viewRelease',id=>{
  const b=current,job=b?.jobs.get(id);
  if(!job||!['verify','blocked'].includes(b.phase)||!job.view||job.view.isDestroyed())throw Error('没有待查看的窗口');
  if(job.view.isMinimized())job.view.restore();job.view.show();job.view.focus();
 });
 handle('prepareRelease',async (input,local)=>{
  const trusted=local?.source===source;
  idle();
  const video=trusted&&local.video===true;
  const dyImage=trusted&&!video&&input.image===true&&input.rows?.length===1&&input.rows[0].platform==='douyin';
  const series=trusted&&local.series;
  const batch=current={channel:series?'xhs-series':dyImage?'douyin-image-cli':video?'video-cli':trusted?'xhs-cli':'desktop',phase:'preparing',stage:'核对素材与账号',rows:[],jobs:new Map()};
  if(series)batch.guard=local.guard;
  try{
   const image=input.image===true,files=trusted?local.files:filesFor({...input,image}),media=dyImage?await require('./douyin-image').inspectFiles(files):video?await require('./video-background').inspectFiles(files):await mediaInfo(files,image);
   assertActive(batch);
   const rows=build(require('./release').withArchive(store.db,store.DATA_DIR),input.rows,media,trusted?local.retryOf:undefined,trusted?local.recheckOf:undefined,video,dyImage);
   // A stopped desktop channel may only reopen its own unchanged, never-clicked draft.
   // A fresh preparation, version check and explicit confirmation are still mandatory.
   if(Object.hasOwn(input,'retryStoppedId')){
    const prior=read(input.retryStoppedId),row=rows[0];
    if(trusted||image||rows.length!==1||prior?.channel!=='desktop'||prior.phase!=='stopped'||!require('./release').unsubmitted(prior)||
       prior.clickedAt||prior.dispatchedAt||prior.workUrl||!['douyin','sph'].includes(prior.platform)||
       prior.key!==row.key||prior.version!==row.version||prior.name!==row.name||prior.accountId!==row.accountId||
       prior.platform!==row.platform||prior.version!==hash([prior.key,prior.name,prior.form])){
      throw Error('原记录或稿件已变化，请核对原账号、视频和声明，未重新上传');
    }
    row.reopenedFrom=prior.id;
   }
   if(trusted&&(rows.length!==1||(!video&&!dyImage&&rows[0].platform!=='xhs')||rows[0].version!==local.version))throw Error('稿件或素材变化，未上传');
   if(series){
    batch.guard();
    if(!image||video||dyImage||hash(media)!==local.mediaHash)throw Error('图文素材已变更，未上传');
    Object.assign(rows[0],series);
   }
   if(trusted&&local.retryOf){await assertAbsent(local.retryOf,local.recheckOf);assertActive(batch)}
   for(const row of rows)row.channel=batch.channel;
   batch.inspectMedia=()=>dyImage?require('./douyin-image').inspectFiles(files):video?require('./video-background').inspectFiles(files):mediaInfo(files,image);
   batch.files=files;batch.image=image;batch.rows=rows;journal.add(rows);
   for(const row of rows){
    assertActive(batch);account(store.db,row);
    const job={stage:'',guard:batch.guard};batch.jobs.set(row.id,job);
    batch.stage='正在预检 '+row.name+'（'+(row.platform==='sph'?'视频号':row.platform==='xhs'?'小红书':'抖音')+'）';
    if(row.platform==='xhs'&&row.kind==='video'){
     const prefix=batch.stage;
     job.videoProgress=message=>{if(current===batch&&!batch.cancelled)batch.stage=prefix+' · '+message};
    }
    const driver=await open(job,row,files,()=>current!==batch||batch.cancelled);
    assertActive(batch);job.driver=driver;
    journal.move(row.id,'ready',driver.detail+' · 等待本人确认');
   }
   batch.phase='ready';batch.stage='请逐项核对，10 分钟内有效';
   batch.token=crypto.randomUUID();batch.expiresAt=new Date(Date.now()+600000).toISOString();
   batch.timer=setTimeout(()=>{if(current===batch&&batch.phase==='ready'){try{stop(batch,'确认已过期，未提交')}catch{}}},600000);
   return status();
  }catch(e){
   if(current===batch)stop(batch,'预检停止，未提交 · '+reason(e),
    e.code==='XHS_TOPIC_MISS'?{stopCode:e.code,missedTopic:e.topic}:{});
   throw Error(reason(e))
  }
 });
 function reason(e){return /^[一-龥]/.test(e.message)?e.message.split('\n')[0].replace(/https?:\S+/g,'').slice(0,100):'请核对文件、登录状态或平台编辑器'}
 handle('commitRelease',async req=>{
  const b=current;
  if(!b||b.phase!=='ready'||Date.parse(b.expiresAt)<=Date.now()||req?.token!==b.token||req.confirm!==true||JSON.stringify(req.versions)!==JSON.stringify(b.rows.map(r=>r.version)))throw Error('确认已失效，禁止重复提交');
  b.phase='sending';b.stage='复查所有平台与文件';clearTimeout(b.timer);
  try{
   assertActive(b);
   if(hash(await b.inspectMedia())!==hash(b.rows[0].media))throw Error('文件已变更，需重新预检');
   for(const r of b.rows){
    assertActive(b);account(store.db,r);
    await b.jobs.get(r.id).driver.inspect();
   }
   for(const r of b.rows){
    assertActive(b);
    const job=b.jobs.get(r.id);
    if(r.retryOf){await assertAbsent(r.retryOf,r.recheckOf);assertActive(b);if(Date.parse(b.expiresAt)<=Date.now())throw Error('确认已过期')}
    await job.driver.inspect();if(job.driver.beforeSubmit)await job.driver.beforeSubmit();assertActive(b);
    if(hash(await b.inspectMedia())!==hash(r.media))throw Error('文件已变更，需重新预检');
    if(job.checkDirect)await job.checkDirect();
    assertActive(b);
    b.guard?.('ready');
    if(Date.parse(b.expiresAt)<=Date.now())throw Error('确认已过期');
    b.stage=r.name+' · 等待平台回执';
    journal.move(r.id,'sending','已确认，准备提交，尚未获得平台回执');
    const reply=await job.driver.submit();
    let phase=Object.hasOwn(note,reply?.phase)?reply.phase:'unknown';
    if(b.channel==='xhs-series'&&['published','review'].includes(phase)){
     const start=Date.parse(read(r.id).attemptStartedAt),at=Date.parse(reply.dispatchedAt);
     if(!(at>=start&&at<=Date.now())||reply.platformSignal!=='submitted'||!['click','page-changed'].includes(reply.buttonEvent))
      phase='unknown';
    }
    journal.move(r.id,phase,reply?.verify?(['video-cli','douyin-image-cli'].includes(b.channel)?'平台要求本人验证，已停止，请查作品管理，禁止重发':'平台要求本人验证，请查看官方窗口'):reply?.message||note[phase],{workUrl:reply?.url||'',...(reply?.dispatchedAt?{dispatchedAt:reply.dispatchedAt,targetKind:reply.targetKind,buttonEvent:reply.buttonEvent,platformSignal:reply.platformSignal}:{})});
    if(phase==='unknown'){
     for(const other of b.rows)if(read(other.id).phase==='ready')journal.move(other.id,'stopped','前一平台待核实，本平台未提交');
     if(['video-cli','douyin-image-cli','xhs-series'].includes(b.channel))break;
     if(r.platform==='xhs'){
      b.phase=reply?.verify?'verify':'blocked';
      b.stage=read(r.id).message+'。保留编辑页 10 分钟，只可检查或关闭，不会再次提交';
      b.expiresAt=new Date(Date.now()+600000).toISOString();
      b.timer=setTimeout(()=>{if(current===b)finish(b)},600000);
      return status();
     }
     if(reply?.verify){b.phase='verify';b.stage='请本人验证，不要再次点击发布。结束后在记录中查回执';return status()}
     break;
    }
   }
   const result={...status(),phase:'complete',stage:'请以每个平台的回执为准'};finish(b);return result;
  }catch(e){
   const uncertain=b.rows.some(r=>read(r.id)?.clickedAt);
   stop(b,'停止后续步骤，未提交 · '+reason(e));
   throw Error(uncertain?'部分操作已开始，请核对发布记录，勿重复提交':reason(e));
  }
 });
 handle('reviewRelease',async id=>{
  idle();const row=read(id);if(!row||!['unknown','submitted','review'].includes(row.phase))throw Error('当前没有待核实的提交');
  if(row.channel==='xhs-series'&&row.phase==='unknown'&&row.platformSignal!=='submitted')
   return '本次提交信号不完整，请在作品管理核实原帖，不能仅凭同名作品确认。';
  lock=true;const job={};
  try{
   account(store.db,row);
   const receipt=await open(job,row,[],()=>false,true);
   if(!receipt?.phase)return '未找到足够证据，请在官方作品管理核对。不会重发。';
   const rank={unknown:0,submitted:1,review:2,published:3};
   if(rank[receipt.phase]>rank[row.phase])journal.move(id,receipt.phase,note[receipt.phase],{workUrl:receipt.url||row.workUrl||''});
   return read(id).message;
  }finally{close(job);lock=false}
 });
 handle('markRelease',id=>{idle();journal.move(id,'manual','本人已在作品管理核实上线');return true});
 // CLI only. No file argument, no ledger entry and no submission driver.
 let checkingEntry=false;
 async function audit(row){
  const job={};account(store.db,row);
  try{return await require('./release-electron').audit(job,row,partitionFor,()=>otherBusy()||store.db.tasks.some(x=>x.status==='running'))}
  finally{close(job)}
 }
 async function assertAbsent(id,rootId){
  const latest=read(id);
  if(rootId&&(latest?.retryOf!==rootId||latest?.phase!=='unknown'||latest.workUrl))throw Error('重试记录已变化');
  const row=read(rootId||id);
  if(row?.phase!=='unknown'||row.retryOf||!row.clickedAt||row.workUrl)throw Error('原记录不允许重试');
  const r=await audit(row);
  if(!r?.absent||(rootId&&(r.queues?.['审核中']!==0||r.queues?.['未通过']!==0)))throw Error('未能确认原稿缺失，禁止再次提交');
 }
 actions.foreground=async(row,at)=>{
  idle();account(store.db,row);
  if(row.phase!=='unknown'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:00\+08:00$/.test(at)||!(Date.parse(at)>Date.parse(row.clickedAt)&&Date.parse(at)<=Date.now()))throw Error('请输入前台实际发布的北京时间，精确到分钟');
  lock=true;const job={};
  try{
   const receipt=await open(job,{...row,channel:'xhs-foreground',clickedAt:at},[],()=>false,true);
   const saved=journal.foreground(row,at,receipt);
   return {id:saved.id,phase:saved.phase,at,workUrl:saved.workUrl};
  }finally{close(job);lock=false}
 };
 actions.inspectDraft=async row=>{
  idle();account(store.db,row);
  if(!row.clickedAt||row.phase!=='unknown')throw Error('只可诊断已有待核记录');
  const job={};lock=true;checkingEntry=true;
  try{return await require('./release-electron').inspectDraft(job,row,partitionFor,()=>otherBusy()||store.db.tasks.some(t=>t.status==='running'))}
  finally{close(job);checkingEntry=false;lock=false}
 };
 actions.auditEntry=async row=>{
  idle();if(!row.clickedAt)throw Error('没有原提交记录');
  lock=true;checkingEntry=true;
  try{return await audit(row)}finally{lock=false;checkingEntry=false}
 };
 actions.liveCheck=async(id,show)=>{
  const b=current,job=b?.jobs.get(id);
  if(!job||b.channel!=='xhs-cli'||!['verify','blocked'].includes(b.phase)||!job.driver.diagnose)throw Error('没有对应的待核实编辑页');
  const state=await job.driver.diagnose();
  if(show){
   if(!['verify','dialog'].includes(state.signal)&&b.phase!=='verify')throw Error('未发现需要本人处理的确认窗口');
   actions.viewRelease(id);
  }
  return {phase:b.phase,expiresAt:b.expiresAt,...state};
 };
 actions.entryBusy=()=>checkingEntry;
 actions.probeEntry=async row=>{
  idle();account(store.db,row);
  const job={};lock=true;checkingEntry=true;
  try{
   const result=await require('./release-electron').probe(job,row,partitionFor,()=>otherBusy()||store.db.tasks.some(t=>t.status==='running'));
   return {account:row.name,...(row.kind?{platform:row.platform,kind:row.kind}:{}),...result};
  }finally{close(job);checkingEntry=false;lock=false}
 };
 // The series driver keeps its source marker and submission token in this process.
 // It is not exposed through HTTP or through the retired background dispatcher.
 require('./xhs-series-desktop').attach({store,win,register,dialog,actions,source,idle,partitionFor,
  async check(input){
   idle();lock=true;
   try{return await require('./direct-check').check(store,input.name,partitionFor)}
   finally{lock=false}
  }
 });
}
module.exports={attach,busy};
