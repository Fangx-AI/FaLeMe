'use strict';
const hosts={xhs:'creator.xiaohongshu.com',weibo:'weibo.com',douyin:'creator.douyin.com',wechat:'mp.weixin.qq.com',sph:'channels.weixin.qq.com'};
const labels={xhs:'小红书长文',weibo:'微博',douyin:'抖音视频',wechat:'公众号文章',sph:'视频号'};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function safe(p,url){try{return new URL(url).origin==='https://'+hosts[p]}catch{return false}}
function tools(wc,p,stop=()=>false){
 const guard=()=>{if(stop()||wc.isDestroyed())throw Error('已停止');if(!safe(p,wc.getURL()))throw Error('请检查平台登录')};
 const call=async(fn,param)=>{guard();return wc.mainFrame.executeJavaScript('('+fn.toString()+')('+JSON.stringify(param)+')',true)};
 const until=async(fn,message,ms=48000)=>{const end=Date.now()+ms;while(Date.now()<end){if(stop()||wc.isDestroyed())throw Error('已停止');let r;try{r=await fn()}catch(e){if(!/context|frame|检查平台登录|navigation|disposed|destroyed/i.test(e.message))throw e}if(r)return r;await wait(500)}throw Error(message)};
 const go=async url=>{if(!safe(p,url))throw Error('非目标平台');wc.loadURL(url).catch(()=>{});await wait(1300)};
 const fill=async(sel,value,mode='text')=>{
   const check=action=>call(({sel,value,action,mode})=>{
    const all=[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
    if(all.length!==1)return 'missing';
    const el=all[0],input=/^(TEXTAREA|INPUT)$/.test(el.tagName),clean=x=>String(x||'').normalize('NFC').replace(/[\s\u200b\ufeff]/g,'');
    const copy=el.cloneNode(true);copy.querySelectorAll('.editor_content_placeholder[contenteditable=false],.syl-placeholder,.placeholder[contenteditable=false]').forEach(e=>e.remove());
    const text=input?el.value:copy.textContent;
    if(clean(text)===clean(value))return 'ok';
    if(clean(text)||el.querySelector('img,video,iframe'))return 'occupied';
    if(!action)return 'blank';
    el.focus();
    if(!input){const range=document.createRange();range.selectNodeContents(el);range.collapse(true);getSelection().removeAllRanges();getSelection().addRange(range)}
    return document.activeElement===el?'focus':'missing'
   },{sel,value,action,mode});
   const status=await check(true);
   if(status==='ok')return;
   if(status!=='focus')throw Error(status==='occupied'?'已有其他内容，保留原稿并停止':'编辑器未就绪');
   guard();await wc.insertText(value);await wait(950);
   if((await check(false))!=='ok')throw Error('编辑器回读不一致，已停止');
 };
 return {guard,call,until,go,fill,wait}
}
module.exports={tools,safe,labels,hosts,wait};