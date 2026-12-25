'use strict';
const {BrowserWindow,ipcMain,dialog}=require('electron');
const queue=require('./bjh-queue'),{plan}=require('./bjh-plan');
const store=require('./store');
let selecting=false,checking=null,abortCheck=false;
function attach({win,port,partitionFor,otherBusy}){
 function trusted(e){
  if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame||new URL(e.senderFrame.url).origin!=='http://127.0.0.1:'+port())throw Error('仅在本机「发了么」主窗口操作');
 }
 ipcMain.handle('bjh:status',e=>{trusted(e);return queue.status()||checking});
 ipcMain.handle('bjh:stop',e=>{trusted(e);abortCheck=true;queue.stop();return true});
 ipcMain.handle('bjh:review',async(e,id)=>{
  trusted(e);
  if(selecting||queue.status()||otherBusy())throw Error('请等待当前队列结束');
  const task=store.db.tasks.find(t=>t.id===id&&t.bjh?.clicked);
  const a=store.db.accounts.find(a=>a.id===task?.accountIds[0]&&a.platform==='baijiahao'&&a.loginState==='ok');
  if(!a||!task)throw Error('无法找到提交记录或登录账号');
  selecting=true;
  let view;
  try{
   view=new BrowserWindow({width:1360,height:920,show:false,webPreferences:{partition:partitionFor(a.id),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
   const wc=view.webContents;
   await require('./publish-direct').directForPublish(wc,'https://baijiahao.baidu.com/');
   wc.setWindowOpenHandler(()=>({action:'deny'}));
   const r=await require('./bjh-review').review(wc,[task.title]);
   if(task.bjh.publisher&&task.bjh.publisher!==r.name)throw Error('后台昵称已变化，请核实当前账号');
   if(task.bjh.publisher===r.name)require('./bjh-review').reconcile(store,task.id,r.name,r.results[0]);
   return {name:r.name,...r.results[0]};
  }finally{selecting=false;if(view&&!view.isDestroyed())view.destroy()}
 });
 ipcMain.handle('bjh:start',async(e,params)=>{
  trusted(e);
  if(selecting||queue.status()||otherBusy())throw Error('已有文章任务在执行');
  selecting=true;
  let view;
  try{
   const {items,account,gap}=plan(store.db,params);
   abortCheck=false;checking={index:0,total:items.length,stage:'核对后台昵称，尚未提交'};
   view=new BrowserWindow({width:1360,height:920,title:'发了么 · 百家号批量发布',autoHideMenuBar:true,webPreferences:{partition:partitionFor(account.id),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
   const wc=view.webContents;
   await require('./publish-direct').directForPublish(wc,'https://baijiahao.baidu.com/');
   wc.setWindowOpenHandler(()=>({action:'deny'}));
   params.identity=await require('./bjh-account').identify(wc);
   if(abortCheck)return {cancelled:true};
   if(items.some(x=>params.identity.titles.some(t=>t.includes(x.title))))throw Error('最近作品已有相同标题，请先检查作品管理');
   if(!win.isVisible()||!win.isFocused())throw Error('确认前请保持「发了么」窗口在前台，未提交');
   const confirm=await dialog.showMessageBox(win,{type:'question',title:'百家号批量发布',message:'将 '+items.length+' 篇文章提交到百家号「'+params.identity.name+'」？',
    detail:'本机标签 '+account.name+'\n'+items.map((i,k)=>(k+1)+'. '+i.title).join('\n')+'\n\n每篇至少间隔 '+gap+' 秒。将自动上传标题封面，按选择标注 AI 内容，关闭自动播客。遇到异常即停止。请保持「发了么」运行。',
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