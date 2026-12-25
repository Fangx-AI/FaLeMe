'use strict';
const {canonical,indexes,inspect,samples}=require('./peer-pages');
const {confirm}=require('./publish-direct');
const homes={douyin:'https://www.douyin.com/',xhs:'https://www.xiaohongshu.com/explore'};
const partition=site=>'persist:peer-public-'+site;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const valid=(site,raw,mode)=>{
 const u=new URL(raw);
 const source=indexes.find(x=>x[2]===raw&&x[0]===site&&x[3]===mode);
 if(source)return source[2];
 if(mode==='profile'||mode==='share')return canonical(site,raw,true);
 if(mode==='search'&&(site==='douyin'&&u.origin==='https://www.douyin.com'&&u.pathname.startsWith('/search/')||site==='xhs'&&u.origin==='https://www.xiaohongshu.com'&&['/search_result','/search_result/'].includes(u.pathname)))return raw;
 return ''
};
function allowed(url,site,target,mode){
 try{
  const dest=new URL(url),src=new URL(target);
  if(dest.protocol!=='https:'||dest.port||dest.username||dest.password)return false;
  if(mode==='share')return dest.origin===src.origin&&dest.pathname===src.pathname||dest.hostname==='channels.weixin.qq.com'&&dest.pathname.startsWith('/finder-preview/');
  if(dest.origin!==src.origin)return false;
  if(mode==='search'||mode==='profile')return true;
  return dest.pathname.replace(/\/$/,'')===src.pathname.replace(/\/$/,'')
 }catch{return false}
}
async function browse({peer,platform,keyword,limit=100,signal,sessionId,sort}){
 const site=peer?.platform||platform;
 const mode=peer?indexes.find(x=>x[0]===site&&peer.url===x[2])?.[3]||(site==='sph'?'share':'profile'):'search';
 const target=peer?.url||(site==='douyin'?'https://www.douyin.com/search/':'https://www.xiaohongshu.com/search_result/?keyword=')+encodeURIComponent(keyword);
 if(!valid(site,target,mode)||signal?.aborted)throw Error('已停止或链接无效');
 const {BrowserWindow}=require('electron');
 const win=new BrowserWindow({show:false,width:1420,height:1050,skipTaskbar:true,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false,partition:['profile','search'].includes(mode)?(sessionId?'persist:acct-'+sessionId.replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80):partition(site)):'peer-index'}});
 const wc=win.webContents;
 wc.setWindowOpenHandler(()=>({action:'deny'}));wc.setAudioMuted(true);
 const close=()=>{if(!win.isDestroyed())win.destroy()};
 win.on('show',close);
 let redirect=false,timeout=false;
 for(const ev of ['will-redirect','will-navigate'])wc.on(ev,(e,u)=>{if(!allowed(typeof u==='string'?u:u?.url||e.url,site,target,mode)){e.preventDefault();redirect=true}});
 signal?.addEventListener('abort',close,{once:true});
 const timer=setTimeout(()=>{timeout=true;close()},65000);
 try{
  await confirm(wc.session,target);
  let failed=false;
  wc.loadURL(target).catch(e=>{if(e.code!=='ERR_ABORTED')failed=true});

  if(site==='xhs'&&['profile','search'].includes(mode)){
   for(let i=0;i<20&&!wc.getURL().startsWith('https:')&&!failed&&!redirect;i++)await sleep(500);
   if(redirect)throw Error('小红书正在跳转到其他网站，请核实登录');
   if(failed||!allowed(wc.getURL(),site,target,mode))throw Error('直连未完成，请检查网络');
   return await require('./peer-xhs').collect(wc,{peer,keyword,limit,signal,mode:sort});
  }
  const seen=new Map();let stale=0;
  for(let i=0;i<28;i++){
   await sleep(850);
   if(redirect)throw Error('页面要求跳转到其他入口，请在官方网页确认登录或分享链接');
   if(failed)throw Error('直连未能打开来源，请检查网络');
   const current=wc.getURL();
   if(!current||current==='about:blank')continue;
   if(!allowed(current,site,target,mode))throw Error('已离开指定来源，停止采集');
   let result;
   try{result=await wc.executeJavaScript('('+inspect.toString()+')('+[site,mode,target].map(x=>JSON.stringify(x)).join(',')+')')}
   catch(e){if(win.isDestroyed()||i===27)throw e;continue}
   if(result.error)throw Error(result.error);
   if(mode==='profile'&&canonical(site,current,true)!==target)continue;
   if(mode==='search'){
    const u=new URL(current);
    if(!valid(site,current,mode)||(site==='douyin'?decodeURIComponent(u.pathname.slice(8)).replace(/\/$/,''):u.searchParams.get('keyword'))!==keyword)continue;
   }
   const size=seen.size;
   for(const row of result.rows){
    row.url=canonical(site,row.url);
    if(!row.url)continue;
    if(row.profile)row.profile=canonical(site,row.profile,true);
    if(mode==='share'&&peer.expected&&peer.expected.normalize('NFKC')!==row.author.normalize('NFKC'))throw Error('分享页作者发生变化，已停止更新');
    if(mode==='profile'&&row.author.trim().normalize('NFKC')!==peer.name.trim().normalize('NFKC'))throw Error('主页昵称与登记名称不同，请核对作者');
    if(site==='douyin'&&!peer?.archive&&!peer?.digest){row.format=row.url.includes('/video/')?'视频':'图文';row.time=require('./peer-time').when(row.dateText||row.time)}
    if(site==='sph')row.format='视频';seen.set(row.url,{...seen.get(row.url),...row});
   }
   if(seen.size>=limit&&stale>0)break;
   if(seen.size){
    stale=seen.size===size?stale+1:0;
    if(stale>=((mode==='profile'||mode==='search')?3:1))break;
    if(['profile','search'].includes(mode))await wc.executeJavaScript('window.scrollBy(0,Math.max(640,window.innerHeight*.86))');
   }
  }
  if(!seen.size)throw Error('未找到可核对的公开作品。请确认网页权限及链接，已保留原记录');
  return [...seen.values()].slice(0,limit);
 }catch(e){if(signal?.aborted)throw Error('已停止');if(timeout)throw Error('读取公开页超时');throw e}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',close);close()}
}
async function login(site,sessionId){
 if(!Object.hasOwn(homes,site))throw Error('请选择抖音或小红书');
 const {BrowserWindow}=require('electron');
 const win=new BrowserWindow({show:false,width:1220,height:850,webPreferences:{partition:sessionId?'persist:acct-'+sessionId.replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80):partition(site),sandbox:true,contextIsolation:true,nodeIntegration:false}});
 const wc=win.webContents;wc.setWindowOpenHandler(()=>({action:'deny'}));
 try{
  await confirm(wc.session,homes[site]);win.show();await wc.loadURL(homes[site]);return true;
 }catch{if(!win.isDestroyed())win.destroy();throw Error('无法直连官方网页')}
}
function sources(){
 return [...indexes.filter(a=>a[3]!=='digest').map(([platform,name,url])=>({platform,name,url,tag:'公开资料 · 非实时',archive:true})),
 ...samples.map((url,i)=>({platform:'sph',name:(i?'wei9783 · '+i:'爱思唯尔服务号'),expected:i?'wei9783':'爱思唯尔服务号',url,tag:'作品分享页'}))]
}
module.exports={browse,login,sources,allowed};

