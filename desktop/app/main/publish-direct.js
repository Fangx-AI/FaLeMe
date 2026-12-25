'use strict';
// All first-party windows, including login, background jobs and the default session,
// share a single immutable network policy. Never restore system settings on close.
const routes=new WeakMap();
function clearEnv(env=process.env){
 for(const k of Object.keys(env))if(/^(?:(?:http|https|ftp|all|socks|ws|wss|grpc|npm_config_https?|npm_config)_proxy|npm_config_proxy|global_agent_(?:http|https)_proxy|node_use_env_proxy|no_proxy)$/i.test(k))delete env[k];
 env.NO_PROXY='*';
}
function configureBrowsing(session){
 if(routes.has(session))return routes.get(session);
 const ready=Promise.resolve().then(async()=>{
  await session.setProxy({mode:'direct'});
  await session.closeAllConnections();
 });
 routes.set(session,ready);
 ready.catch(()=>{if(routes.get(session)===ready)routes.delete(session)});
 return ready;
}
async function confirm(session,url){
 await configureBrowsing(session);
 if(!/^https?:\/\//i.test(url)||await session.resolveProxy(url)!=='DIRECT')throw Error('未能确认直连，已阻止联网');
}
function setup(app){
 clearEnv();
 const cli=app.commandLine;
 for(const k of ['proxy-server','proxy-auto-detect','proxy-pac-url','proxy-bypass-list'])cli.removeSwitch(k);
 cli.appendSwitch('no-proxy-server');
 app.on('session-created',s=>{
  // Block network on startup failure. Check each destination before its first request.
  const verified=new Set();
  configureBrowsing(s).catch(()=>{});
  s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(details,done)=>{
   const origin=new URL(details.url.replace(/^ws/i,'http')).origin;
   if(verified.has(origin))return done({});
   confirm(s,origin+'/').then(()=>{verified.add(origin);done({})},()=>done({cancel:true}));
  });
 });
}
async function directForPublish(wc,target){
 if(!wc||wc.isDestroyed()||!wc.session||!/^https?:\/\//i.test(target))throw Error('直连检查缺少有效窗口或地址，已停止');
 let closed=false;
 const onClose=()=>{closed=true};
 wc.once('destroyed',onClose);
 const check=async()=>{
  try{await confirm(wc.session,target);if(closed||wc.isDestroyed())throw Error('窗口已关闭')}
  catch(cause){throw Error('直连校验失败，已停止',{cause})}
 };
 try{await check()}catch(cause){
  wc.removeListener('destroyed',onClose);
  throw Error('无法确认发布直连，已停止，未回退到系统代理',{cause})
 }
 return check;
}
async function openUrl(url){
 if(!/^https?:\/\//i.test(url))throw Error('仅支持网页');
 const {BrowserWindow}=require('electron');
 const w=new BrowserWindow({show:false,width:1250,height:850,webPreferences:{partition:'studio-public-reader',nodeIntegration:false,sandbox:true,contextIsolation:true}});
 try{
  const wc=w.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  await confirm(wc.session,url);
  await wc.loadURL(url);
  w.show();
 }catch(e){if(!w.isDestroyed())w.destroy();throw e}
}
module.exports={configureBrowsing,directForPublish,confirm,setup,clearEnv,openUrl};

