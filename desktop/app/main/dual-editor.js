'use strict';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const homes={zhihu:'https://www.zhihu.com/creator/manage/creation/article',toutiao:'https://mp.toutiao.com/profile_v4/graphic/articles'};
async function call(wc,fn,payload){
 if(wc.isDestroyed()||!['https://mp.toutiao.com','https://www.zhihu.com','https://zhuanlan.zhihu.com'].includes(new URL(wc.getURL()).origin))throw Error('核对平台登录');
 return wc.mainFrame.executeJavaScript('('+fn.toString()+')('+JSON.stringify(payload)+')',true)
}
function list(p){
 const z=p==='zhihu';
 if(location.origin+location.pathname!==(z?'https://www.zhihu.com/creator/manage/creation/article':'https://mp.toutiao.com/profile_v4/graphic/articles'))return;
 const name=document.querySelector(z?'.LevelInfoV2-creatorInfo':'.information .byte-badge')?.innerText.trim();
 const cards=[...document.querySelectorAll(z?'.CreationManage-CreationCard':'.article-card-bone')].filter(e=>e.getClientRects().length);
 const items=cards.map(e=>{
  const title=e.querySelector(z?'.CreationCardTitle-wrapper':'.title-wrap a.title')?.innerText.trim();
  const text=e.innerText;
  const urls=[...e.querySelectorAll('a[href]')].map(a=>a.href.split('?')[0]);
  const url=urls.find(s=>z?/^https:\/\/zhuanlan\.zhihu\.com\/p\/\d+\/?$/.test(s):/^https:\/\/www\.toutiao\.com\/(?:item|article)\/\d+\/?$/.test(s))||'';
  const state=z?text.slice(0,130):e.querySelector('.abstruct .byte-tag')?.innerText;
  const status=state?.match(/审核未通过|未通过|审核中|已撤回|已删除|已下架|仅我可见|已发布|草稿|发布于/)?.[0]||'待核实';
  return {title,url,status:status==='发布于'?'已发布':status,excerpt:text.slice(0,210)}
 }).filter(x=>x.title);
 if(name&&(items.length||/共\s*0\s*条内容/.test(document.body.innerText)))return {name,items,titles:items.map(i=>i.title),avatar:[...document.querySelectorAll('img')].filter(e=>/avatar|avator/.test(e.className)&&e.src).map(e=>e.src.split('?')[0])};
}
async function identify(wc,p){
 wc.loadURL(homes[p]).catch(()=>{});
 await wait(2400);
 for(let i=0;i<94;i++){
  if(wc.isDestroyed())break;
  const r=await call(wc,list,p).catch(()=>null);
  if(r&&(r.items.length||i>28))return r;
  await wait(530)
 }
 throw Error('未确认创作中心昵称和作品，请检查登录状态')
}
module.exports={call,wait,homes,list,identify};