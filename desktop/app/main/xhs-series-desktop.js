'use strict';
const {hash}=require('./release');
const {create}=require('./xhs-series');
function attach({store,win,register,dialog,actions,source,idle,check}){
 let selection,confirming=false;
 const driver={
  ready(){
   idle();
   return ['prepareRelease','commitRelease','releaseStatus','cancelRelease'].every(k=>typeof actions[k]==='function');
  },
  async check(input){
   const v=await check(input);
   if(v?.phase!=='online'||v.name!==input.name||v.route!=='DIRECT'||!v.globalDirect||!v.envClean)
    throw Error('无法确认账号在线且全程直连，请检查登录状态和网络');
  },
  cancel(){
   const cur=actions.releaseStatus();
   if(cur?.channel==='xhs-series'&&cur.phase!=='sending')actions.cancelRelease();
  },
  async run(item,series,guard){
   try{
    guard();
    const pre=await actions.prepareRelease({image:true,rows:[item.raw]},{
     source,files:item.files,version:item.version,mediaHash:hash(item.media),series,guard
    });
    guard('ready');
    const row=pre?.rows?.[0];
    if(pre?.channel!=='xhs-series'||pre.phase!=='ready'||pre.rows.length!==1||!pre.token||row?.phase!=='ready'||
       row.id!==series.id||row.accountId!==item.raw.accountId||row.version!==item.version||
       hash(row.media)!==hash(item.media)||hash(row.form)!==hash(item.form))throw Error('预检回执不匹配，未提交');
    await actions.commitRelease({confirm:true,token:pre.token,versions:[item.version]});
   }finally{driver.cancel()}
  }
 };
 const queue=create({store,driver,notify:message=>{
  try{store.appendLog?.({level:'warn',msg:'小红书图文批次 · '+message})}catch{}
  try{if(!win.isDestroyed())win.webContents.send('series:notice',message)}catch{}
 }});
 // register is guarded by bridge-desktop: only the main window's local origin.
 register('seriesStatus',()=>queue.status());
 register('seriesInspect',async()=>{
  if(confirming)throw Error('正在核对上一份清单');
  selection=null;
  idle();
  const r=await dialog.showOpenDialog(win,{title:'选择小红书图文批次',properties:['openFile'],filters:[{name:'图文批次',extensions:['json']}]});
  if(r.canceled||r.filePaths.length!==1)return null;
  try{
   const plan=await queue.inspect(r.filePaths[0]);
   selection={token:plan.token,name:plan.name,count:plan.entries.filter(x=>['retry','pending'].includes(x.state)).length,allowSkip:plan.allowSkip};
   return plan;
  }catch(e){throw Error(/^[一-龥]/.test(e.message)?e.message:'请检查批次格式、文件路径和本机读取权限')}
 });
 register('seriesStart',async req=>{
  const p=selection;selection=null;
  if(!p||p.token!==req?.token||req.confirm!==true||confirming)throw Error('请先逐篇核对清单并勾选确认');
  confirming=true;
  try{
   idle();
   const {response}=await dialog.showMessageBox(win,{
    type:'question',buttons:['取消','确认按计划公开发布'],defaultId:0,cancelId:0,noLink:true,
    message:'确认由小红书账号「'+p.name+'」按计划公开发布 '+p.count+' 篇图文？',
    detail:'仅在清单时段内执行。话题未匹配时最多再预检一次。'+(p.allowSkip?'再次未匹配可跳过本篇。':'必须按序，不能跳篇。')+'结果不明时停止，不会自动重发。'
   });
   if(response!==1)return queue.status();
   idle();
   return queue.activate(req);
  }finally{confirming=false}
 });
 register('seriesHalt',req=>{
  if(!req?.id||req.id!==queue.status().id)throw Error('批次已变化，请刷新');
  selection=null;
  return queue.halt(req.end===true);
 });
 return queue;
}
module.exports={attach};
