'use strict';
// Only the renderer is disposable. Never clear a partition, persist a URL or reload an editor.
const inspectPage = `(() => {
  const q = selector => document.querySelector(selector);
  if (!document.body || document.readyState !== 'complete' || document.designMode === 'on' ||
      q('[contenteditable]:not([contenteditable=false]),textarea,iframe,webview,dialog[open],[aria-modal=true],[role=dialog],input[type=password],input[autocomplete=one-time-code],progress') ||
      document.fullscreenElement || document.pictureInPictureElement ||
      Array.from(document.querySelectorAll('video,audio')).some(v => v.srcObject || (!v.paused && !v.ended)) ||
      Array.from(document.querySelectorAll('select option')).some(x => x.selected !== x.defaultSelected) ||
      Array.from(document.querySelectorAll('input')).some(x => x.files?.length || x.value !== x.defaultValue || x.checked !== x.defaultChecked)) return true;
  return /扫码登录|请先登录|安全验证|验证码|滑块验证|正在上传|上传中|正在发布|未保存/.test(document.body.innerText);
})()`;
function createTabLifetime({views, protectedView, delay=5000, idle=180000, keep=4, interval=30000}) {
  const pending=new Map(), recent=new Map();
  let sweeping=false, timer=null;
  function cancel(key) {
    const job=pending.get(key);
    if(job)clearTimeout(job.timer);
    pending.delete(key);
  }
  function trimTimer(){
    if(timer && recent.size<=keep){clearInterval(timer);timer=null}
  }
  function closed(key,view) {
    if(views.get(key)!==view)return;
    cancel(key);recent.delete(key);views.delete(key);trimTimer();
  }
  // Only the visible account is promoted. Resizing and status reads must not evict another account.
  function touch(key,view,home) {
    if(views.get(key)!==view)return;
    cancel(key);
    recent.delete(key);
    if(home && !view.__douyaLogin && !view.__douyaArticle && !/^(pop-|tab-)/.test(key)){
      recent.set(key,{view,home,since:null});
    }
    trimTimer();
    if(!timer && recent.size>keep && interval>0){
      timer=setInterval(()=>{void sweep()},interval);
      timer.unref?.();
    }
  }
  function hidden(key,view){
    const entry=recent.get(key);
    if(entry && entry.view===view && entry.since===null)entry.since=Date.now();
  }
  function cold(key,entry,now){
    if(!entry || entry.since===null || now-entry.since<idle || recent.get(key)!==entry)return false;
    const keys=Array.from(recent.keys());
    return keys.indexOf(key)<keys.length-keep;
  }
  async function attempt(key,view,job,entry,now){
    const wc=view.webContents;
    let deadline;
    try{
      const eligible=()=>pending.get(key)===job && views.get(key)===view &&
        !view.__douyaArticle && !view.__douyaLogin && !view.__fmRecovering && view.webContents===wc &&
        wc && !wc.isDestroyed() && !protectedView(key,view) && !wc.isLoading() &&
        !wc.isCurrentlyAudible() && !wc.isDevToolsOpened() &&
        (!entry || (cold(key,entry,now) && !view.__fmInput && !wc.canGoBack() && !wc.canGoForward()));
      if(!eligible())return;
      const url=wc.getURL();
      if(!/^(https?:\/\/|about:blank$)/i.test(url) ||
        /login|passport|verify|editor|compose|publish|upload|draft|article\/write|writer|signin|captcha/i.test(url))return;
      if(entry && (!url.startsWith('https://') || url!==entry.home))return;
      const busy=await Promise.race([
        wc.executeJavaScript(inspectPage),
        new Promise(resolve=>{deadline=setTimeout(()=>resolve(true),1800)})
      ]);
      if(!eligible() || wc.getURL()!==url)return;
      if(busy!==false){
        // Recheck transient forms only after another idle interval.
        if(entry)entry.since=now;
        return;
      }
      wc.close({waitForBeforeUnload:true});
    }catch{ /* Ambiguous state is always retained. */ }
    finally{
      clearTimeout(deadline);
      if(pending.get(key)===job)pending.delete(key);
    }
  }
  async function sweep(now=Date.now()){
    if(sweeping)return;
    sweeping=true;
    try{
      const candidates=Array.from(recent).slice(0,Math.max(0,recent.size-keep));
      for(const [key,entry] of candidates){
        if(pending.has(key)||!cold(key,entry,now))continue;
        const job={};
        pending.set(key,job);
        await attempt(key,entry.view,job,entry,now);
      }
    }finally{sweeping=false}
  }
  function release(key) {
    cancel(key);
    const view=views.get(key);
    if(!view||key.startsWith('pop-')||view.__douyaArticle||view.__douyaLogin)return false;
    if(!view.webContents||view.webContents.isDestroyed()){closed(key,view);return false}
    const job={};
    pending.set(key,job);
    job.timer=setTimeout(()=>attempt(key,view,job),delay);
    job.timer.unref?.();
    return true;
  }
  return {release,cancel,closed,touch,hidden,sweep};
}
module.exports={createTabLifetime};


