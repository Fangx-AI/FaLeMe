'use strict';
// The probe passes no file key. A separate upload requires a verified, still empty control.
function entry({platform,name,switchTab=false,attach,home=false,portrait}){
 const red=platform==='xhs';
 if(!['xhs','douyin'].includes(platform)||location.origin!==(red?'https://creator.xiaohongshu.com':'https://creator.douyin.com')||
    location.pathname!==(red?'/publish/publish':home?'/creator-micro/home':'/creator-micro/content/upload'))return {state:'page'};
 if(!document.body||document.readyState==='loading'&&!document.body.innerText)return {state:'loading'};
 const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible'&&!e.closest('[hidden],[inert],[aria-hidden="true"]');
 const all=s=>[...document.querySelectorAll(s)].filter(visible);
 if(!red&&(/扫码登录|请先登录|登录抖音创作者中心/.test(document.body.innerText)||all('[class*=captcha],iframe[src*=captcha]').length))return {state:'dialog'};
 const who=all(red?'.name-box':'[class*=account-trigger] [class^=name-],[class^=user-name-]').map(e=>e.innerText.trim().replace(/^@/,'')).filter(Boolean);
 let face='';
 if(!red){
  const avatars=all('[class*="avatar-wrapper-"] [class^="avatar-"]');
  const bg=avatars.length===1?getComputedStyle(avatars[0]).backgroundImage:'';
  if(bg&&bg.startsWith('url("https://')&&!/default[-_]?avatar|avatar[-_]?default/i.test(bg)){
   try{
    const u=new URL(bg.split('"')[1]);
    if(u.protocol==='https:'&&/(^|\.)douyinpic\.com$/i.test(u.hostname)&&u.pathname.length>=32)face=u.pathname.split('~')[0];
   }catch{}
  }
  if(home){
   for(const h of all('.creator-home-redesign [class^="header-"]')){
    if(!h.querySelector('[class^="unique_id-"]')?.innerText.includes('抖音号'))continue;
    const el=h.querySelector('[class^="left-"] [class^="name-"]');
    if(el&&visible(el)&&el.innerText.trim())who.push(el.innerText.trim());
   }
  }
 }
 if(!red&&!who.length){
  // Only account controls and the creator's own labelled profile are evidence.
  // A matching word in a recommendation, notification or post is not sufficient.
  const roots=[document];
  for(const node of all('header *,[class*="account-trigger"],[class*="account-info"],[class*="user-info"],[class*="userInfo"]')){
   if(node.shadowRoot)roots.push(node.shadowRoot);
  }
  for(const root of roots){
   const sel='[class*="account-trigger"] [class*="name-"],[class*="account-trigger"] [class*="nickname"],header [class*="user-name-"]';
   for(const e of root.querySelectorAll(sel)){
    if(!visible(e))continue;
    const s=e.innerText.trim().replace(/^@/,'');
    if(s&&!s.includes('\n'))who.push(s);
   }
   for(const e of root.querySelectorAll('[class*="account-info"],[class*="user-info"],[class*="userInfo"],[class*="account-trigger"],[class*="profile-info"]')){
    if(!visible(e))continue;
    const r=e.getBoundingClientRect();
    if(r.top<0||r.top>540||r.height>200||r.width<20)continue;
    const s=e.innerText.trim().replace(/[\u200b\ufeff]/g,'');
    const m=s.match(/^@?([^|｜\n]{1,40}?)[ \t]*(?:[|｜]|\n|\s)+\s*抖音号\s*[：:]\s*\S+/);
    if(m)who.push(m[1].trim());
   }
  }
 }
 if(!red&&!home&&!who.length&&portrait&&face===portrait)who.push(name);
 if(!who.length)return {state:'account'};
 if(who.some(n=>n!==name))return {state:'wrong'};
 if(all('[role="dialog"],.d-modal,.d-dialog,.d-modal-mask,[class*=captcha],iframe[src*=captcha]').length||/扫码验证|安全验证|需要验证身份/.test(document.body.innerText))return {state:'dialog'};
 if(home)return {state:'identified',face};
 if(document.querySelector('.format-img img.preview,.tiptap.ProseMirror[contenteditable=true],.zone-container[contenteditable=true]')||
    [...document.querySelectorAll('input[type=file]')].some(e=>e.files?.length))return {state:'occupied'};
 let root=document;
 if(red){
  const tabs=all('.upload-container .header-tabs .creator-tab').filter(e=>{
   if(e.innerText.trim()!=='上传视频'||e.matches(':disabled,[aria-disabled=true]'))return false;
   const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  });
  if(tabs.length!==1)return {state:tabs.length?'ambiguous':'tab'};
  const tab=tabs[0];root=tab.closest('.upload-container');
  if(!tab.classList.contains('active')&&tab.getAttribute('aria-selected')!=='true'){
   if(switchTab&&!attach)tab.click();return {state:'switching'};
  }
 }
 const inputs=[...root.querySelectorAll('input[type=file]')].filter(e=>!e.disabled&&!e.closest('[inert],[aria-hidden=true]')&&/video|mp4|\.mov/i.test(e.accept));
 if(inputs.length!==1)return {state:inputs.length?'ambiguous':'input'};
 const input=inputs[0];
 if(!input.files||input.files.length)return {state:'occupied'};
 if(!attach)return {state:'ready',files:0};
 const {k,filename,size}=attach;
 const file=new File(window[k],filename,{type:/\.mov$/i.test(filename)?'video/quicktime':'video/mp4'});
 if(!size||file.size!==size)return {state:'invalid'};
 const dt=new DataTransfer();dt.items.add(file);input.files=dt.files;
 input.dispatchEvent(new Event('change',{bubbles:true}));return {state:'attached'};
}
async function verifyHome(t,name){
 let last;
 try{
  await t.until(async()=>{
   const r=await t.call(entry,{platform:'douyin',name,home:true});
   if(r.state==='wrong')throw Error('抖音创作中心昵称不匹配');
   if(r.state==='dialog')throw Error('抖音创作中心要求本人登录或验证');
   const ok=last==='identified'&&r.state===last;
   if(ok)t.videoIdentity={name,portrait:r.face};
   last=r.state;return ok;
  },'抖音主页核对超时',25000);
 }catch(e){
  if(e.message!=='抖音主页核对超时')throw e;
  throw Error(last==='account'?'抖音主页未找到唯一账号标识，已停止':'请检查抖音创作者中心登录状态');
 }
}
async function open(t,row){
 const {platform,name}=row;
 await t.go(require('./platforms').get(platform).publishUrl);
 let switched=false,last='';
 try{
  return await t.until(async()=>{
   const res=await t.call(entry,{platform,name,switchTab:!switched,portrait:t.videoIdentity?.name===name?t.videoIdentity.portrait:''});
   if(res.state==='ready'&&last==='ready')return res;
   last=res.state;
   if(last==='switching')switched=true;
   const reason={dialog:'平台要求本人处理弹窗或验证',wrong:'上传页账号不匹配',ambiguous:'视频入口不唯一',occupied:'编辑器已有内容，保留原稿'};
   if(reason[last])throw Error(reason[last]);
   return false;
  },'视频入口超时',22000);
 }catch(e){
  if(e.message!=='视频入口超时')throw e;
  throw Error(({account:'视频页昵称未核实',page:'视频页未就绪，请检查登录',tab:'未找到可操作的上传视频标签',switching:'视频标签未激活',input:'未找到视频文件框'})[last]||'视频入口未就绪');
 }
}
async function upload(t,row,file){
 const {platform,name}=row,media=row.media[0],fs=require('node:fs'),crypto=require('node:crypto');
 await open(t,row);
 const k='__fmVideo'+crypto.randomBytes(12).toString('hex'),hash=crypto.createHash('sha256');
 await t.call(k=>{window[k]=[]},k);
 try{
  let size=0;
  for await(const chunk of fs.createReadStream(file,{highWaterMark:768*1024})){
   size+=chunk.length;if(size>media.size)throw Error('视频大小变化，已停止');
   hash.update(chunk);
   await t.call(({k,data})=>window[k].push(Uint8Array.from(atob(data),c=>c.charCodeAt(0))),{k,data:chunk.toString('base64')});
  }
  if(size!==media.size||hash.digest('hex')!==media.sha)throw Error('视频已变化，未上传');
  const result=await t.call(entry,{platform,name,portrait:t.videoIdentity?.name===name?t.videoIdentity.portrait:'',attach:{k,filename:require('node:path').basename(file),size}});
  if(result.state!=='attached')throw Error('账号或视频入口已变化，未上传');
 }finally{await t.call(k=>{delete window[k]},k).catch(()=>{})}
}
module.exports={entry,open,upload,verifyHome};
