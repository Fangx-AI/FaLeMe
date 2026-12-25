'use strict';
const {call,wait}=require('./sohu-editor');
const home='https://mp.sohu.com/mpfe/v4/contentManagement/first/page';
async function identify(wc){
 wc.loadURL(home).catch(()=>{});
 await wait(1700);
 for(let n=0;n<144;n++){
  if(wc.isDestroyed())break;if(n===64&&wc.getURL().startsWith(home))wc.reload();
  const r=await call(wc,()=>{
    if(location.pathname!=='/mpfe/v4/contentManagement/first/page')return;
    const name=document.querySelector('.user-head .user-name')?.innerText.trim();
    const titles=[...document.querySelectorAll('.content-item .article-content-info .title a')].map(t=>t.innerText.trim());
    if(name&&document.querySelector('button.publish-btn')&&(titles.length||/共\s*0\s*条|暂无内容/.test(document.body.innerText)))return {name,titles,drafts:[...document.querySelectorAll(".content-item .title a")].filter(a=>a.closest(".content-item").querySelector(".status-view-icon")?.innerText==="草稿").map(a=>a.innerText.trim())};
  }).catch(()=>null);
  if(r)return r;
  await wait(540);
 }
 throw Error('请核实搜狐号是否已登录、我的内容是否加载完成');
}
module.exports={identify,home};