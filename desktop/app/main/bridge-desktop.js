'use strict';
const channels=require('./bridge-client');
const {BrowserWindow,ipcMain,dialog}=require('electron');
const path=require('path'),store=require('./store'),platforms=require('./platforms');
const {labels,tools,safe}=require('./bridge-kit'),editor=require('./bridge-editor');
const dispatch=require('./release-desktop');
let current=null,choosing=false;
const busy=()=>!!current||choosing||dispatch.busy();
function attach({win,port,partitionFor,otherBusy}){
 const files=new Map();
 function handle(key,fn){
  ipcMain.handle('bridge:'+key,(e,v)=>{
   if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame||new URL(e.senderFrame.url).origin!=='http://127.0.0.1:'+port())throw Error('仅限本机「发了么」主窗口');
   return fn(v);
  });
 }
 const status=()=>current?{platform:current.p,stage:current.stage,phase:current.phase,name:current.name}:null;
 const idle=()=>{if(busy()||otherBusy()||store.db.tasks.some(t=>t.status==='running'))throw Error('已有任务或预览窗口，请先结束后再操作')};
 // Only the desktop main frame may operate the dedicated publishing flow.
 dispatch.attach({win,handle,idle,partitionFor,otherBusy});
 handle('status',status);
 handle('pick',async p=>{
  if(!editor.video(p))throw Error('请选择视频平台');
  idle();choosing=true;
  try{
   const r=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'视频',extensions:['mp4','mov']}]});
   if(r.canceled||!r.filePaths[0])return null;
   const id=require('crypto').randomUUID(),file=r.filePaths[0];
   files.set(p,{id,file});
   return {id,name:path.basename(file)};
  }finally{choosing=false}
 });
 function release(job){
  if(!job||current!==job)return;
  current=null;
  if(job.pending)require('./server').api['accounts.abandon']({id:job.pending});
  if(job.view&&!job.view.isDestroyed())job.view.destroy();
 }
 handle('stop',()=>{release(current);return true});
 handle('show',()=>{
  if(!current||current.phase==='running')throw Error('窗口尚未准备好');
  const view=current.view;
  if(view.isMinimized())view.restore();
  view.show();view.focus();
 });
 handle('start',async input=>{
  idle();
  const {platform:p,accountId,login,fileId}=input;
  if(!Object.hasOwn(labels,p))throw Error('未知平台');
  const srv=require('./server'),site=platforms.get(p);
  const loginMode=login===true;
  if(!loginMode&&editor.video(p))throw Error('请使用新版视频确认入口');
  if(loginMode&&!['wechat','sph'].includes(p))throw Error('请在账号管理中重新登录');
  const form=loginMode?null:editor.plan(p,input);
  if(!loginMode&&p==='xhs')Object.assign(form,require('./xhs-options').normalize(input),{original:require('./xhs-options').originalFor(input)});
  const media=files.get(p);
  if(!loginMode&&editor.video(p)&&(!media||media.id!==fileId))throw Error('请重新选择本地视频');
  const a=loginMode&&!accountId?srv.api['accounts.add']({platform:p,name:site.label}):store.db.accounts.find(x=>x.id===accountId&&x.platform===p);
  if(!a||!loginMode&&a.loginState!=='ok')throw Error('请选择已登录的账号');
  const job=current={p,name:a.name,pending:a.provisional?a.id:null,phase:loginMode?'login':'running',stage:loginMode?'请在官方窗口扫码并在手机确认':'正在打开官方页面'};
  try{
   if(p==='sph'){
    const chrome=require('./chrome');
    files.delete(p);
    const r=await channels.start(job,{login:loginMode,profile:chrome.profileDirFor(a),exe:chrome.findChrome(),name:job.pending?null:a.name,form,file:media?.file},()=>release(job));
    if(current!==job)throw Error('已停止');
    if(loginMode){
     srv.rememberEmbedProfile(a.id,{name:r.nick});
     if(!store.db.accounts.some(x=>x.id===a.id&&x.name===r.nick&&x.loginState==='ok'))throw Error('未能确认账号，请检查登录');
     job.pending=null;release(job);return {phase:'logged',name:r.nick,stage:'已登录 '+r.nick};
    }
    job.phase='ready';job.stage=r.detail+'。发了么未提交。';
    return status();
   }
   const view=job.view=new BrowserWindow({width:1440,height:942,show:loginMode,title:labels[p],autoHideMenuBar:true,webPreferences:{partition:partitionFor(a.id),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
   view.once('closed',()=>release(job));
   const wc=view.webContents;
   await require('./publish-direct').directForPublish(wc,'https://'+require('./bridge-kit').hosts[p]+'/');
   wc.setWindowOpenHandler(({url})=>{
    if(p==='wechat'&&!loginMode&&job.phase==='running'&&safe(p,url)&&/^\/cgi-bin\/appmsg(?:edit)?$/.test(new URL(url).pathname)){
     setImmediate(()=>{if(current===job&&!wc.isDestroyed())wc.loadURL(url).catch(()=>{})});
    }
    return {action:'deny'};
   });
   const t=tools(wc,p,()=>current!==job);
   await t.go(p==='wechat'?'https://mp.weixin.qq.com/':p==='xhs'?site.publishUrl:site.homeUrl);
   if(loginMode){
    const nick=await editor.identify(t,p,job.pending?null:a.name,240000);
    t.guard();
    srv.rememberEmbedProfile(a.id,{name:nick});
    if(!store.db.accounts.some(x=>x.id===a.id&&x.name===nick&&x.loginState==='ok'))throw Error('未能确认账号，请检查登录');
    job.pending=null;release(job);
    return {phase:'logged',name:nick,stage:'已登录 '+nick};
   }
   files.delete(p);
   let detail=await editor.prepare(t,p,form,a.name,media?.file,s=>{job.stage=s});
   if(p==='xhs'){
    job.stage='核对合集与 AI 声明';
    await require('./xhs-options').electron(t,wc,a.name,form);
    detail+=' · '+(form.collection?'合集「'+form.collection+'」':'不加入合集')+' · '+(form.ai?'笔记含AI合成内容':'未选择 AI 声明')+(form.original?' · 已声明原创':' · 不声明原创')+'，已回读';
   }
   t.guard();job.phase='ready';job.stage=detail+'。发了么未提交。';
   return status();
  }catch(e){
   if(current!==job)return {phase:'closed',stage:'已关闭，发了么未提交'};
   const reason=String(e.message).split('\n')[0];
   job.stage=(/^[一-龥][^:/\\]{0,75}$/.test(reason)?reason:'未能完成，请检查平台登录及编辑器')+'。发了么未提交。';
   job.phase='error';
   const result=status();
   if(loginMode||!job.view||job.view.isDestroyed())release(job);
   return result;
  }
 });
}
module.exports={attach,busy};
