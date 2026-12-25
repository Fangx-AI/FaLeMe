'use strict';
const {BrowserWindow}=require('electron'),{tools,wait}=require('./bridge-kit'),{check,setOptions,feedback,match}=require('./release-page');
const {identify}=require('./bridge-editor'),upload=require('./bridge-upload'),platforms=require('./platforms');
const fs=require('fs'),path=require('path');
const {entry,openEntry}=require('./xhs-entry');
async function openPicture(t,name){
 await t.go(platforms.get('xhs').publishUrl);
 await identify(t,'xhs',name);
 return openEntry(t,name);
}
async function picture(t,wc,files,form,name,media,guard){
 await openPicture(t,name);
 const imgs=files.map((f,i)=>{
  const bytes=fs.readFileSync(f);
  if(require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==media[i]?.sha)throw Error('图片已变更，未上传');
  return {name:path.basename(f),data:bytes.toString('base64')};
 });
 guard?.('preparing');
 if((await t.call(entry,{name,imgs})).state!=='attached')throw Error('图文入口、账号或素材状态已变化，未上传');
 await t.until(()=>t.call(n=>[...document.querySelectorAll('.format-img img.preview')].filter(e=>e.naturalWidth>0).length===n,files.length),'未核对图片数量',120000);
 await t.fill('input.d-text[placeholder*="填写标题"]',form.title);
 if(form.description)await t.fill('.tiptap.ProseMirror[contenteditable=true]',form.description);
 await require('./xhs-options').electron(t,wc,name,form,()=>require('./xhs-topics').addTopics(t,wc,name,form));
}
async function waitXhsVideo(t,row,progress){
 let last='',reason='等待视频编辑器';
 const timeout='等待小红书视频上传超时';
 try{
  await t.until(async()=>{
   const r=await t.call(check,{p:'xhs',name:row.name,form:{kind:'video'},mediaOnly:true});
   if(r.pending){reason=r.pending;progress?.(reason);last='';return false}
   if(r.error||!r.stamp)throw Error(r.error||'无法核对视频');
   const stable=last===r.stamp;
   last=r.stamp;reason='等待视频和主封面稳定';
   return stable;
  },timeout,420000);
 }catch(e){
  if(e.message===timeout)throw Error(timeout+'（'+reason+'），未提交');
  throw e;
 }
}
async function video(t,wc,row,files,progress){
 const {platform,name,form}=row;
 await require('./video-entry').upload(t,row,files[0]);
 const red=platform==='xhs';
 if(red){
  await waitXhsVideo(t,row,progress);
  progress?.('上传已完成，正在核对文案及声明');
 }
 else await t.until(()=>t.call(red=>[...document.querySelectorAll('video')].some(v=>v.readyState>=2&&v.videoWidth&&v.duration>0&&Number.isFinite(v.duration))&&
  !!document.querySelector(red?'input.d-text[placeholder*="填写标题"]':'input[placeholder*="填写作品标题"]'),red),'视频转码或编辑器未就绪',420000);
 return require('./xhs-options').withEditorFocus(wc,async()=>{
  if(red){
   await identify(t,'xhs',name);
   if(await t.call(n=>{
    const guide=document.querySelectorAll('.pk-cover-guide-popover .pk-cover-guide-close');
    if(guide.length!==1||document.querySelector('.name-box')?.innerText.trim()!==n)return false;
    guide[0].click();return true;
   },name))await wait(600);
   await t.fill('input.d-text[placeholder*="填写标题"]',form.title);
   if(form.description)await t.fill('.tiptap.ProseMirror[contenteditable=true]',form.description);
   await require('./xhs-topics').addTopics(t,wc,name,form);
   await require('./xhs-options').apply(t.call,t.wait,name,form);
  }else{
   if(!await t.call(name=>[...document.querySelectorAll('[class^=user-name-]')].filter(e=>e.getClientRects().length).map(e=>e.innerText.trim()).join('')==='@'+name,name))throw Error('抖音视频编辑账号不一致');
   await t.call(()=>{
    const b=document.querySelector('[class^=popover-button-container-] button');
    if(b?.innerText.trim()==='我知道了'&&b.parentElement.parentElement.innerText.includes('视频预览功能'))b.click();
   });
   await movie(t,wc,null,form);
  }
  if(red)progress?.(files[1]?'正在设置并比对自定义封面':'正在核对自动封面');
  return require('./video-cover').apply(t,wc,row,files[1]);
 });
}
async function movie(t,wc,file,form,image=false){
 if(file){
 await t.go(platforms.get('douyin').publishUrl);
 await upload(t,file);
 }
 const title=image?'input[placeholder="添加作品标题"]':'input[placeholder*="填写作品标题"]',ed='.zone-container[contenteditable=true]';
 await t.until(()=>t.call(s=>!!document.querySelector(s),title),'未找到标题框');
 await t.fill(title,form.title);
 if(!file){
  // The Douyin editor double-counts line breaks typed as a single insertText.
  // A local text/plain paste event preserves exactly the submitted line breaks.
  const pasted=await t.call(({ed,description})=>{
   const target=document.querySelector(ed);
   if(!target||target.innerText.replace(/[\u200b\ufeff]/g,'').trim()||target.querySelector('[data-mention],img,video'))return false;
   target.focus();const r=document.createRange();r.selectNodeContents(target);r.collapse(true);
   getSelection().removeAllRanges();getSelection().addRange(r);
   if(document.activeElement!==target)return false;
   if(description){
    const data=new DataTransfer();data.setData('text/plain',description);
    target.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
   }
   return true;
  },{ed,description:form.description});
  if(!pasted)throw Error('作品简介已有内容或编辑器未就绪');
  await wait(950);
  if(!await t.call(({ed,s})=>document.querySelector(ed).innerText.replace(/[\u200b\ufeff]/g,'').replace(/\u00a0/g,' ').trim()===s.replace(/\u00a0/g,' '),{ed,s:form.description}))throw Error('抖音正文或换行回读不一致');
  for(const [i,tag] of form.topics.entries()){
   t.guard();
   if(!await t.call(({i,ed})=>document.activeElement===document.querySelector(ed)&&document.querySelectorAll('.zone-container [data-mention="#"]').length===i,{i,ed}))throw Error('话题输入焦点变化');
   await wc.insertText((!i&&form.description?' ':'')+'#'+tag);
   await wait(1350);
   const hit=await t.until(()=>t.call(tag=>{
    const es=[...document.querySelectorAll('[class*="tag-hash-view-name-"]')].filter(e=>e.innerText===tag&&e.getBoundingClientRect().width&&e.parentElement.innerText==='#'+tag);
    if(es.length!==1)return false;
    const e=es[0],r=e.getBoundingClientRect(),x=Math.floor(r.x+r.width/2),y=Math.floor(r.y+r.height/2);
    return e.parentElement.parentElement.contains(document.elementFromPoint(x,y))?{x,y}:false;
   },tag),'未匹配抖音原话题 #'+tag,9000);
   t.guard();
   for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,...hit,button:'left',clickCount:1});
   await wait(750);
   if(!await t.call(({tag,i})=>[...document.querySelectorAll('.zone-container [data-mention="#"]')][i]?.innerText.trim()==='#'+tag,{tag,i}))throw Error('抖音话题未被识别 #'+tag);
  }
 }else if(form.description)await t.fill(ed,form.description);
 if(file&&form.topics.length){
  const ok=await t.call(({ed,desc})=>{const e=document.querySelector(ed);if(!e||e.innerText.replace(/[\u200b\ufeff]/g,'').trim()!==desc)return false;
   e.focus();const r=new Range();r.selectNodeContents(e);r.collapse(false);getSelection().removeAllRanges();getSelection().addRange(r);return document.activeElement===e},{ed,desc:form.description});
  if(!ok)throw Error('已有其他描述，已停止');
  if(file)wc.focus();await wait(450);
  for(const [i,tag] of form.topics.entries()){
   t.guard();for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'End'});
   await wait(450);t.guard();
   if(!await t.call(s=>document.activeElement===document.querySelector(s),ed))throw Error('话题输入焦点变化');
   await wc.insertText((i===0&&form.description?' ':'')+'#'+tag);await wait(900);
   const picked=await t.call(tag=>{
    const a=[...document.querySelectorAll('[class*="tag-hash-view-name-"]')].filter(e=>e.innerText===tag&&e.getBoundingClientRect().width&&e.parentElement.innerText==='#'+tag);
    if(a.length!==1)return false;a[0].parentElement.parentElement.click();return true;
   },tag);
   if(!picked){t.guard();wc.sendInputEvent({type:'char',keyCode:' '})}
   await wait(700);
   if(!await t.call(({tag,i})=>[...document.querySelectorAll('.editor-kit-container [data-mention="#"]')][i]?.innerText.trim()==='#'+tag,{tag,i}))throw Error('话题未被平台识别：'+tag);
  }
 }
 await setOptions(t.call,wait,'douyin',form);
 if(!image)await t.until(()=>t.call(()=>[...document.querySelectorAll('video')].some(v=>v.readyState>=2&&v.videoWidth)),'视频尚未就绪',180000);
}
async function editor(job,row,partitionFor,cancel){
 const {platform:p,name}=row,site=platforms.get(p);
 const view=job.view=new BrowserWindow({width:1440,height:942,show:false,autoHideMenuBar:true,webPreferences:{partition:partitionFor(row.accountId),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
 const wc=view.webContents;
 job.checkDirect=await require('./publish-direct').directForPublish(wc,site.publishUrl||site.homeUrl);
 if(row.channel==='post-edit'||row.channel==='xhs-series'||row.kind==='video'||row.channel==='douyin-image-cli'||p==='douyin'&&row.kind==='image'){
  view.setSkipTaskbar(true);wc.setAudioMuted(true);
  view.on('show',()=>{view.hide();view.destroy()});
 }
 wc.setWindowOpenHandler(()=>({action:'deny'}));
 const t=tools(wc,p,cancel);
 await t.go(site.homeUrl);
 if(p==='douyin'&&['video','image'].includes(row.kind))await require('./video-entry').verifyHome(t,name);
 else await identify(t,p,name);
 return {t,wc,site};
}
async function probe(job,row,partitionFor,cancel){
 if(row.kind==='video'){
  const {t}=await editor(job,row,partitionFor,cancel);
  return require('./video-entry').open(t,row);
 }
 if(row.platform==='douyin'&&row.kind==='image'){
  const {t}=await editor(job,row,partitionFor,cancel);
  return require('./douyin-image').open(t,row);
 }
 if(row.platform!=='xhs')throw Error('仅支持小红书图文');
 const {t}=await editor(job,row,partitionFor,cancel);
 return openPicture(t,row.name);
}
const receipts=require('./xhs-receipt'),xhsSubmit=require('./xhs-submit');
async function audit(job,row,partitionFor,cancel,post=false){
 if(row.platform!=='xhs')throw Error('仅支持小红书');
 const {t,wc,site}=await editor(job,row,partitionFor,cancel);
 const result=await receipts.read(t,wc,site,row,{needAbsence:!post,post});
 if(!post&&result?.absent){
  result.queues=await require('./xhs-queue').verifyQueue(t,row.name);
  if(Object.values(result.queues).some(n=>n!==0))result.absent=false;
 }
 return result;
}
async function prepare(job,row,files,partitionFor,cancel,watchOnly=false){
 const {platform:p,name,form}=row;
 const {t,wc,site}=await editor(job,row,partitionFor,cancel);
 if(row.kind==='image'&&p==='douyin')return require('./douyin-image').prepare(t,wc,row,files,watchOnly,()=>movie(t,wc,null,form,true));
 const review=async()=>{
  t.guard();await t.go(p==='douyin'?'https://creator.douyin.com/creator-micro/content/manage':site.worksUrl);
  return t.until(()=>t.call(match,{p,form,createdAt:row.clickedAt||new Date().toISOString()}),'未查到唯一匹配的回执',15000).catch(()=>null);
 };
 if(watchOnly)return p==='xhs'?receipts.read(t,wc,site,row):review();
 let checkCover;
 if(row.kind==='video')checkCover=await video(t,wc,row,files,job.videoProgress);
 else if(p==='xhs')await picture(t,wc,files,form,name,row.media,job.guard);else await movie(t,wc,files[0],form);
 const arg={p,form,name,count:files.length};
 let previous,cover;
 const inspect=async(commit=false)=>{
  if(checkCover)await checkCover();
  const result=await t.call(check,{...arg,expected:previous,commit});
  if(result.error)throw Error(result.error);
  previous=result.stamp;cover=result.cover;return result.detail;
 };
 let detail;
 for(let i=0;i<12;i++){try{detail=await inspect();break}catch(e){if(i===11)throw e;await wait(700)}}
 if(p==='xhs'){
  const beforeSubmit=()=>xhsSubmit.pointer(t,wc,name,inspect);
  await beforeSubmit();
  const focus=require('./xhs-options').withEditorFocus;
  return {detail,cover,inspect,beforeSubmit,diagnose:()=>t.call(require('./xhs-signals').watch,{}),async submit(){
   return focus(wc,()=>xhsSubmit.submit(t,wc,name,inspect,async clickedAt=>{
    const secondary={};
    try{return await audit(secondary,{...row,clickedAt},partitionFor,cancel,true)}
    finally{if(secondary.view&&!secondary.view.isDestroyed())secondary.view.destroy()}
   },job.guard));
  }};
 }
 return {detail,cover,inspect,async submit(){
  await inspect(true);
  const hint=await t.until(()=>t.call(feedback,p),'未收到回执',9000).catch(()=>null);
  if(hint==='verify')return {phase:'unknown',verify:true};
  if(hint==='unknown')return {phase:'unknown'};
  return await review().catch(()=>null)||{phase:hint==='submitted'?'submitted':'unknown'};
 }};
}
// Inspect the currently saved image draft. No upload, focus change, input or commit driver.
async function inspectDraft(job,row,partitionFor,cancel){
 if(row.platform!=='xhs'||row.phase!=='unknown')throw Error('只可核查待核实的小红书原稿');
 const {t,wc}=await editor(job,row,partitionFor,cancel);
 await t.go('https://creator.xiaohongshu.com/publish/publish?from=homepage&target=image&useDraft=true');
 await identify(t,'xhs',row.name);
 const arg={p:'xhs',form:row.form,name:row.name,count:row.media.length};
 const snapshot=async()=>t.call(check,arg);
 await t.until(()=>t.call(()=>!!document.querySelector('.tiptap.ProseMirror[contenteditable=true]')&&!!document.querySelector('xhs-publish-btn')),'未找到已保存的图文草稿',18000);
 await t.wait(1600);
 const first=await snapshot();
 if(first.error)throw Error('现有草稿与待核稿不一致或未加载完成，'+first.error);
 const measure=()=>xhsSubmit.measure(t,wc,row.name);
 const a=await measure();
 await t.wait(400);
 const b=await measure();
 if(!a||!b||a.x!==b.x||a.y!==b.y||a.kind!==b.kind)throw Error('未能确认唯一且稳定的发布按钮');
 const result=await t.call(({x,y})=>{
  const controls=[...document.querySelectorAll('xhs-publish-btn')].filter(e=>e.getClientRects().length);
  if(controls.length!==1)return null;
  const host=controls[0],r=host.getBoundingClientRect();
  return {hostWidth:Math.round(r.width),hostHeight:Math.round(r.height),
   legacyOffsetX:host.shadowRoot?0:Math.floor(r.x+r.width/2)-x,
   legacyOffsetY:host.shadowRoot?0:Math.floor(r.y+r.height/2)-y,
   targetKind:host.shadowRoot?'open':host.querySelector('button,[role=button]')?'light':'accessible'};
 },b);
 const last=await t.call(check,{...arg,expected:first.stamp});
 if(last.error||!result)throw Error('草稿已变化，停止核对');
 return {matched:true,images:row.media.length,topics:row.form.topics.length,...result,clicked:false};
}
module.exports={editor,waitXhsVideo,prepare,probe,audit,inspectDraft};
