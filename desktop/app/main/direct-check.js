'use strict';
const {confirm}=require('./publish-direct');
const wait=n=>new Promise(r=>setTimeout(r,n));
function inspect(name){
 const visible=s=>Array.from(document.querySelectorAll(s)).filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
 const b=document.body?.innerText||'';
 if(visible('[class*=captcha],iframe[src*=captcha]').length||/请完成验证|安全验证|请拖动滑块|扫码验证/.test(b))return 'verify';
 if(location.origin!=='https://creator.xiaohongshu.com')return 'redirect';
 if(/\/login(?:\/|$)/.test(location.pathname)||/扫码登录|验证码登录|手机号登录|请先登录/.test(b))return 'login';
 const nick=visible('.name-box').map(e=>e.innerText.trim()).filter(Boolean);
 if(nick.length===1)return nick[0]===name?'online':'mismatch';
 return 'waiting'
}
async function check(store,name,partitionFor){
 const {BrowserWindow,session,app}=require('electron');
 const users=store.db.accounts.filter(a=>a.name===name&&a.platform==='xhs');
 if(!name||users.length!==1)throw Error('账号不唯一或未登记');
 const partition=partitionFor(users[0].id),ses=session.fromPartition(partition);
 const url='https://creator.xiaohongshu.com/creator/home';
 const domains=['creator.xiaohongshu.com','www.xiaohongshu.com','creator.douyin.com','mp.toutiao.com','mp.weixin.qq.com','channels.weixin.qq.com','baijiahao.baidu.com','mp.sohu.com','www.zhihu.com','weibo.com','om.qq.com'];
 for(const host of domains)await confirm(ses,'https://'+host+'/');
 const report={name,route:'DIRECT',destinations:domains.length,globalDirect:app.commandLine.hasSwitch('no-proxy-server'),envClean:!Object.keys(process.env).some(k=>/^(all|https?|socks)_proxy$/i.test(k))};
 if(!report.globalDirect||!report.envClean)throw Error('程序未完全切换到直连');
 const w=new BrowserWindow({show:false,skipTaskbar:true,width:1360,height:900,webPreferences:{partition,contextIsolation:true,sandbox:true,nodeIntegration:false,backgroundThrottling:false}});
 const wc=w.webContents;wc.setWindowOpenHandler(()=>({action:'deny'}));wc.setAudioMuted(true);
 w.on('show',()=>w.destroy());
 let error='',last='',phase='timeout';
 try{
  wc.loadURL(url).catch(e=>{if(e.code!=='ERR_ABORTED')error=e.code||'load-failed'});
  for(let i=0;i<64;i++){
   await wait(550);
   if(error){phase='network';break}
   if(!/^https:/.test(wc.getURL()))continue;
   let state;
   try{state=await wc.mainFrame.executeJavaScript('('+inspect+')('+JSON.stringify(name)+')')}catch{continue}
   if(state==='verify'||state&&state!=='waiting'&&state===last){phase=state;break}
   last=state;
  }
  await confirm(ses,url);
  return {...report,phase,error,checkedAt:new Date().toISOString()};
 }finally{if(!w.isDestroyed())w.destroy()}
}
module.exports={check,inspect};

