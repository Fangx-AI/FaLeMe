'use strict';
const HOME='https://mp.163.com/subscribe_v4/index.html#/home';
const empty={name:'',avatar:'',confident:false};
function official(url){
  try{const u=new URL(url);return u.origin==='https://mp.163.com'&&!/login|passport|verify|captcha|register|signup|signin/i.test(u.pathname+u.hash)}catch{return false}
}
// Only read an authenticated creator header. Never look for a name in the editor or a feed.
function header(){
  if(location.origin!=='https://mp.163.com'||!/\/subscribe_v[34]\/index\.html$/.test(location.pathname)||/login|passport|verify|captcha|register|signup|signin/i.test(location.hash))return;
  const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
  if([...document.querySelectorAll('.login-box, #loginWrap, input[type=password], iframe[src*="captcha"],.yidun_popup')].some(visible))return;
  const text=document.body.innerText||'';
  if(/请先登录|扫码登录|请完成安全验证|登录已失效|重新登录|请选择登录账号/.test(text))return;
  const features=['首页','内容管理','创作中心','数据中心','作品管理','创作管理','账号管理','账号设置','帐号设置','退出登录','发布内容','粉丝','发文','数据分析','收益'].filter(s=>text.includes(s));
  if(features.length<2)return;
  const candidates=new Map();
  const hosts='header,.header,.topbar,.top-bar,.top-nav,.user-info,.account-info,.userInfo,.media-info,.author-info,.user-panel,[class*="header" i],[class*="userinfo" i],[class*="user-info" i]';
  const fields='.name,.nickname,.nick-name,.user-name,.username,.media-name,.account-name,.author-name,.userName,[class*="nickname" i],[class*="user-name" i],[class*="username" i],[class*="media-name" i],[class*="account-name" i]';
  for(const e of document.querySelectorAll(fields)){
    const box=e.closest(hosts);if(!box||!visible(e)||e.closest('article,[contenteditable=true],.recommend,.comment-list'))continue;
    const top=e.getBoundingClientRect().top;if(top<0||top>260)continue;
    const name=(e.innerText||'').trim();
    if(!name||name.length>24||/[\r\n@]|^(\d+|网易号|文章|发布|登录|作者|个人中心|账号信息|账号设置|退出登录|创作中心|粉丝|内容管理|首页|数据中心|发文|账号管理|未登录|未命名|设置|切换账号|用户名|昵称)$/.test(name))continue;
    const image=box.querySelector('img[class*="avatar" i],.avatar img,img[class*="portrait" i],.user-img img,.user-head img');
    const avatar=image?.src||'';
    candidates.set(name,/^https:\/\/[^/?#]+\/[^?#]+$/.test(avatar)?avatar:'');
  }
  // The v4 dashboard can render both names as plain text without semantic class names.
  // Compare two separate visible regions. Account review does not mean login failed.
  if(['互动消息','站内信','内容管理','总粉丝','总阅读','总收益'].every(k=>text.includes(k))){
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    const bar=new Set(),panel=new Set();
    const width=Math.max(innerWidth,document.documentElement.scrollWidth);
    for(let n=walker.nextNode();n;n=walker.nextNode()){
      const el=n.parentElement,s=n.textContent.trim().replace(/[\u200b\ufeff]/g,'');
      if(!el||!s||s.length>24||/[\r\n@]|^\d+$|^(互动消息|站内信|消息|通知|设置|退出登录|网易号|首页|总粉丝|总阅读|总收益|管理|内容管理|草稿管理|登录|开始创作|文章|视频|动态|账号信息|个人中心|发布|收益|更多|审核中|粉丝|创作者中心|账号设置)$/.test(s))continue;
      if(el.closest('script,style,article,[contenteditable=true],textarea,[hidden],[aria-hidden=true]')||!visible(el))continue;
      const range=document.createRange();range.selectNodeContents(n);
      const r=range.getBoundingClientRect(),x=r.left+scrollX,y=r.top+scrollY;
      if(r.width<3||r.height<8||getComputedStyle(el).opacity==='0')continue;
      if(x>width*.68&&y>=0&&y<80)bar.add(s);
      if(x>width*.62&&y>=110&&y<360)panel.add(s);
    }
    const matches=[...bar].filter(s=>panel.has(s));
    if(matches.length!==1||candidates.size>1||(candidates.size&&!candidates.has(matches[0])))return;
    const name=matches[0];
    return {name,avatar:candidates.get(name)||'',confident:true};
  }

  if(candidates.size!==1)return;
  const [name,avatar]=[...candidates][0];return {name,avatar,confident:true};
}
async function read(wc){
  if(wc.isDestroyed()||!official(wc.getURL()))return empty;
  const url=wc.getURL();
  const profile=await wc.executeJavaScript('('+header.toString()+')()').catch(()=>null);
  return !wc.isDestroyed()&&wc.getURL()===url&&profile?.confident?{...profile,uidPlatform:'netease'}:empty;
}
const jobs=new WeakMap();
async function identity(wc){
  const url=wc.getURL();
  if(!official(url))return empty;
  const snap=await read(wc);
  if(snap.confident||wc.isDestroyed()||!wc.__fmLoginActive||wc.getURL()!==url)return snap;
  const last=jobs.get(wc);
  if(last?.busy||Date.now()-(last?.at||0)<15000||last?.tries>=3||last?.blocked)return empty;
  const state={busy:true,tries:(last?.tries||0)+1};jobs.set(wc,state);
  let win;
  const close=()=>{if(win&&!win.isDestroyed())win.destroy()};
  try{
    const {BrowserWindow}=require('electron');
    win=new BrowserWindow({show:false,skipTaskbar:true,width:1440,height:900,webPreferences:{session:wc.session,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    const child=win.webContents;
    wc.once('destroyed',close);
    child.setWindowOpenHandler(()=>({action:'deny'}));
    child.setUserAgent(wc.getUserAgent());
    await require('./publish-direct').confirm(wc.session,HOME);
    child.loadURL(HOME).catch(()=>{});
    for(let i=0;i<30;i++){
      await new Promise(r=>setTimeout(r,500));
      if(wc.isDestroyed()||child.isDestroyed()||wc.getURL()!==url||!wc.__fmLoginActive)break;
      if(child.isLoadingMainFrame()||!child.getURL()||child.getURL()==='about:blank')continue;
      if(!official(child.getURL())){state.blocked=/verify|captcha/i.test(child.getURL());break}
      const result=await read(child);
      if(result.confident)return result;
    }
    return empty;
  }finally{
    wc.removeListener('destroyed',close);close();state.at=Date.now();state.busy=false;
  }
}
module.exports={HOME,official,header,read,identity};

