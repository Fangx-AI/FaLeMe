'use strict';
const {confirm}=require('./publish-direct');
const pages={
 douyin:['https://www.douyin.com/search/'+encodeURIComponent('AI工具'),'抖音'],
 sph:['https://channels.weixin.qq.com/platform/home','视频号助手']
};
const windows=new Map();
function feedback(site){
 const body=document.body?.innerText||'',head=document.title+'\n'+body.slice(0,630);
 const visible=s=>Array.from(document.querySelectorAll(s)).filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
 const verification=/验证码中间页|安全验证|滑块验证|请完成验证|验证后继续|安全校验|访问受限|访问频繁/.test(head)||visible('iframe[src*="captcha"],[id*="captcha_container"]').length>0;
 const login=/\/login|\/passport/.test(location.pathname)||/扫码登录|请先登录|登录后搜索|登录视频号助手|微信扫码|登录后查看更多/.test(head);
 const qr=!!visible('img[src*="qrcode"],canvas[class*="qr"],iframe[src*="login"],img[class*="qr"]').length;
 if(verification||login)return {verification,login,qr};
 if(site==='douyin'&&location.hostname==='www.douyin.com')return {search:location.pathname.startsWith('/search/'),videos:visible('a[href*="/video/"]').length,profiles:visible('a[href*="/user/"]').length,needsLogin:visible('button,[role=button]').some(n=>n.innerText.trim()==='登录')};
 if(site==='sph'&&location.hostname==='channels.weixin.qq.com'){
  const entry=visible('a,button,[role=menuitem],li,span,div').map(e=>e.innerText.trim()).filter(t=>/^(搜索|发现|推荐|热门|热门视频|搜索视频号|创作灵感|创作中心|热点|热榜|视频号广场|找灵感|创作指南|创作服务|创作学院|创作工具|内容管理|数据中心|首页|创作热点|选题中心|创作看板|热门内容|创作参考|创意中心)$/.test(t));
  return {home:location.pathname.startsWith('/platform/'),entry:[...new Set(entry)],search:visible('input[placeholder*="搜索"]').length}
 }
 return {waiting:true}
}
async function state(site){
 const win=windows.get(site);
 if(!win||win.isDestroyed())return {open:false};
 const wc=win.webContents;
 try{return {open:true,...await wc.executeJavaScript('('+feedback+')('+JSON.stringify(site)+')')}}catch{return {open:true,waiting:true}}
}
async function open(site){
 if(!Object.hasOwn(pages,site))throw Error('请选择抖音或视频号');
 const [url,label]=pages[site];
 const prior=windows.get(site);if(prior&&!prior.isDestroyed()){prior.show();prior.focus();return state(site)}
 const {BrowserWindow,screen}=require('electron');
 const {x,y,width,height}=screen.getPrimaryDisplay().workArea;
 const w=Math.min(width,Math.max(820,Math.round(width*.51))),h=Math.min(870,height-35);
 const win=new BrowserWindow({show:false,width:w,height:h,x:x+(site==='douyin'?0:width-w),y:y+12,title:label+' · 独立会话',autoHideMenuBar:true,webPreferences:{partition:'persist:peer-public-'+site,sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
 const wc=win.webContents;windows.set(site,win);
 win.on('closed',()=>windows.delete(site));win.on('page-title-updated',e=>e.preventDefault());
 wc.setWindowOpenHandler(()=>({action:'deny'}));wc.setAudioMuted(true);
 try{await confirm(wc.session,url);win.show();wc.loadURL(url).catch(()=>{});return {open:true}}
 catch{win.destroy();throw Error('无法直连官方页')}
}
module.exports={open,state};

