'use strict';
// Only called for links obtained from the signed-in author's content list.
function articleLikes({name,title}){
 const text=e=>(e?.innerText||'').trim();
 const body=text(document.body)
 if(/请完成验证|请先登录|访问过于频繁|扫码登录|安全验证|验证后继续/.test(body.slice(0,600)))return {blocked:true};
 const norm=t=>t.normalize('NFKC').replace(/\s+/g,'')
 if(!body.includes(name)||norm(text(document.querySelector('h1')))!==norm(title))return {};
 const target=document.querySelector('.article-like .like-text')
 if(!target?.getClientRects().length||!document.querySelector('.read-num'))return {};
 const n=text(target).replace(/[,\s]/g,'');
 if(n==='首赞')return {value:'0',source:'搜狐公开页显示首赞'};
 const m=n.match(/^(\d+(?:\.\d+)?万?)(?:人?赞)?$/);
 return m?{value:m[1],source:'搜狐公开页点赞数'}:{}
}
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function supplement(rows,name,signal,remaining){
 const {BrowserWindow}=require('electron')
 const valid=u=>{try{const v=new URL(u);return v.origin==='https://www.sohu.com'&&/^\/a\/\d+_\d+\/?$/.test(v.pathname)&&!v.username&&!v.password}catch{return false}}
 const list=rows.filter(r=>valid(r.url)&&r.likeN==null&&r.visibility!=='restricted')
 if(!list.length)return
 const win=new BrowserWindow({width:1300,height:890,show:false,skipTaskbar:true,webPreferences:{partition:'sohu-readonly',sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}})
 const wc=win.webContents
 const close=()=>{if(!win.isDestroyed())win.destroy()}
 signal?.addEventListener('abort',close,{once:true})
 wc.setWindowOpenHandler(()=>({action:'deny'}))
 for(const ev of ['will-navigate','will-redirect'])wc.on(ev,(e,u)=>{if(!valid(u))e.preventDefault()})
 try{
   await require('./publish-direct').confirm(wc.session,list[0].url);
   for(const r of [...list,...list]){
     if(r.likeN!=null)continue
     if(signal?.aborted||remaining()<21000)break
     const u=new URL(r.url);u.search='';u.hash=''
     const ready=await Promise.race([new Promise(resolve=>{wc.once('dom-ready',()=>resolve(true));wc.loadURL(u.href).catch(()=>resolve(false))}),wait(16500).then(()=>false)])
     if(!ready)continue
     let last
     for(let i=0;i<6&&remaining()>3000&&!signal?.aborted;i++){
       await wait(i===0?2200:900)
       if(wc.isDestroyed()||!valid(wc.getURL())||new URL(wc.getURL()).pathname!==u.pathname)break
       const x=await Promise.race([wc.mainFrame.executeJavaScript('('+articleLikes.toString()+')('+JSON.stringify({name,title:r.title})+')').catch(()=>null),wait(1800).then(()=>null)])
       if(x?.blocked){rows.coverage.note='搜狐公开页要求验证，已停止补读';return}
       if(x?.value!=null&&last?.value===x.value){r.likeN=x.value;r.evidence={likeN:x.source};break}
       last=x
     }
   }
 }finally{signal?.removeEventListener('abort',close);close()}
}
module.exports={articleLikes,supplement};
