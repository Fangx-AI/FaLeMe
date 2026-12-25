'use strict';
const {BrowserWindow,ipcMain,dialog}=require('electron');
const queue=require('./dual-queue'),{plan}=require('./dual-plan');
const store=require('./store');
let selecting=false,checking=null,abortCheck=false;
function attach({win,port,partitionFor,otherBusy}){
 function trusted(e){
  if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame||new URL(e.senderFrame.url).origin!=='http://127.0.0.1:'+port())throw Error('仅在本机「发了么」主窗口操作');
 }
 ipcMain.handle('dual:status',e=>{trusted(e);return queue.status()||checking});
 ipcMain.handle('dual:stop',e=>{trusted(e);abortCheck=true;queue.stop();return true});
 ipcMain.handle('dual:review',async(e,id)=>{
  trusted(e);
  if(selecting||queue.status()||otherBusy())throw Error('请等待当前队列结束');
  const task=store.db.tasks.find(t=>t.id===id&&t.dual?.clicked);
  const a=store.db.accounts.find(a=>a.id===task?.accountIds[0]&&a.platform===task.dual.platform&&a.loginState==='ok');
  if(!a||!task)throw Error('无法找到提交记录或登录账号');
  selecting=true;
  let view;
  try{
   view=new BrowserWindow({width:1360,height:920,show:false,webPreferences:{partition:partitionFor(a.id),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
   const wc=view.webContents;
   await require('./publish-direct').directForPublish(wc,require('./dual-editor').homes[a.platform]);
   wc.setWindowOpenHandler(()=>({action:'deny'}));
   const r=await require('./dual-review').review(wc,a.platform,[task.title]);
   if(task.dual.publisher&&task.dual.publisher!==r.name)throw Error('后台昵称已变化，请核实当前账号');
   if(task.dual.publisher===r.name)require('./dual-review').reconcile(store,task.id,r.name,r.results[0]);
   return {name:r.name,...r.results[0]};
  }finally{selecting=false;if(view&&!view.isDestroyed())view.destroy()}
 });
 ipcMain.handle('dual:start',async(e,params)=>{
  trusted(e);
  if(selecting||queue.status()||otherBusy())throw Error('已有文章任务在执行');
  selecting=true;
  let view;
  try{
   const {items,account,gap}=plan(store.db,params);
   abortCheck=false;checking={index:0,total:items.length,stage:'核对后台昵称，尚未提交'};
   view=new BrowserWindow({width:1360,height:920,title:'发了么 · 知乎与头条号批量发布',autoHideMenuBar:true,webPreferences:{partition:partitionFor(account.id),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
   const wc=view.webContents;
   await require('./publish-direct').directForPublish(wc,require('./dual-editor').homes[account.platform]);
   wc.setWindowOpenHandler(()=>({action:'deny'}));
   params.identity=await require('./dual-editor').identify(wc,account.platform);
   if(params.identity.name!==account.name)throw Error('当前登录昵称与本机标签不符，请先核对账号');if(abortCheck)return {cancelled:true};
   if(items.some(x=>params.identity.titles.some(t=>t.includes(x.title))))throw Error('最近作品已有相同标题，请先检查作品管理');
   if(!win.isVisible()||!win.isFocused())throw Error('确认前请保持「发了么」窗口在前台，未提交');
   const confirm=await dialog.showMessageBox(win,{type:'question',title:account.platform==='zhihu'?'知乎批量发布':'头条号批量发布',message:'将 '+items.length+' 篇文章提交到'+(account.platform==='zhihu'?'知乎':'头条号')+'「'+params.identity.name+'」？',
    detail:'本机标签 '+account.name+'\n'+items.map((i,k)=>(k+1)+'. '+i.title).join('\n')+'\n\n每篇至少间隔 '+gap+' 秒。不附封面，按选择标注 AI 内容。'+(account.platform==='toutiao'?'不投广告，不声明首发，不同步微头条。':'')+'遇到异常即停止。请保持「发了么」运行。',
    buttons:['取消','确认提交 '+items.length+' 篇'],defaultId:0,cancelId:0,noLink:true});
   if(abortCheck||confirm.response!==1)return {cancelled:true};
   trusted(e);
   const live=plan(store.db,params);
   if(live.account.name!==account.name||otherBusy())throw Error('账号或任务状态发生变化，请刷新');
   checking=null;
   const r=await queue.batch({db:store.db,save:store.save,api:require('./server').api,params,wc});
   if(r.results.length===items.length&&r.results.every(x=>x.submitted&&!x.error)&&!view.isDestroyed())view.close();

   return r;
  }finally{selecting=false;checking=null;if(view&&!view.isDestroyed())view.destroy()}
 });
}
module.exports={attach,busy:()=>selecting||!!queue.status()};