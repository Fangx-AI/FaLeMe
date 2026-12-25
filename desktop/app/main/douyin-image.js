'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
const {build,mediaInfo,withArchive}=require('./release');
const {local,target}=require('./video-background');
async function inspectFiles(files){
 if(!Array.isArray(files)||!files.length||files.length>9)throw Error('请提供 1 至 9 张本机 JPG 或 PNG');
 const media=await mediaInfo(files.map(file=>local(file,true)),true);
 if(new Set(media.map(m=>m.sha)).size!==media.length)throw Error('图片内容重复');
 return media;
}
async function plan(store,doc){
 const {platform,group,title,description,topics,ai}=doc;
 const known=['platform','name','account','group','images','title','description','topics','ai'];
 if(platform!=='douyin'||Object.keys(doc).some(k=>!known.includes(k))||('account'in doc&&'name'in doc&&doc.account!==doc.name))throw Error('抖音图文稿含冲突或未支持的字段');
 if(typeof title!=='string'||typeof description!=='string'||typeof ai!=='boolean'||!Array.isArray(topics)||topics.some(x=>typeof x!=='string'))throw Error('请明确标题、正文、话题数组和 AI 声明');
 const input={...target(store.db,platform,doc.account??doc.name,group),title,description,topics,ai};
 const media=await inspectFiles(doc.images),files=doc.images.map(file=>local(file,true));
 const [row]=build(withArchive(store.db,store.DATA_DIR),[input],media,undefined,undefined,false,true);
 return {input,files,video:false,preview:{kind:'image',platform,account:row.name,group,media,form:row.form,version:row.version}};
}
// Executed inside the official editor. Only a fresh blank page can accept one drop.
function page({name,portrait,attach,form,count,expected,commit=false}){
 const all=s=>[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('[inert],[hidden]')&&(e.tagName==='IMG'||!e.closest('[aria-hidden=true]')));
 const one=s=>{const a=all(s);return a.length===1?a[0]:null};
 const norm=x=>String(x??'').normalize('NFC').replace(/[\u200b\ufeff]/g,'').replace(/\u00a0/g,' ').replace(/\r\n?/g,'\n').trim();
 const text=e=>norm(e?.innerText);
 if(location.origin!=='https://creator.douyin.com'||location.pathname!=='/creator-micro/content/post/image'||!document.body)return {state:'page'};
 const body=document.body.innerText;
 if(all('[role=dialog],.semi-modal,[class*=captcha],iframe[src*=captcha]').length||/扫码验证|安全验证|需要验证身份|请先登录|扫码登录/.test(body))return {state:'dialog'};
 const ids=all('[class*=account-trigger] [class^=name-],[class^=user-name-]').map(e=>text(e).replace(/^@/,'')).filter(Boolean);
 if(ids.some(x=>x!==name))return {state:'wrong'};
 if(!ids.length){
  const avatar=one('[class*="avatar-wrapper-"] [class^="avatar-"]');
  const bg=avatar&&getComputedStyle(avatar).backgroundImage;
  if(!portrait||!bg?.startsWith('url("https://'))return {state:'account'};
  const url=new URL(bg.split('"')[1]);
  if(!/(^|\.)douyinpic\.com$/i.test(url.hostname)||url.pathname.split('~')[0]!==portrait)return {state:'wrong'};
 }
 const head=one('input[placeholder="添加作品标题"]'),ed=one('.zone-container[contenteditable=true]');
 if(!head||!ed)return {state:'editor'};
 const drop=all('[class^="phone-screen-"] [class^="bold-"]').filter(e=>text(e)==='点击上传');
 if(!form){
  if(head.value||text(ed)||ed.querySelector('[data-mention],img,video')||all('video').length||[...document.querySelectorAll('input[type=file]')].some(i=>i.files?.length))return {state:'occupied'};
  if(drop.length!==1||!body.includes('或直接将图片文件拖入此区域'))return {state:'drop'};
  const zone=drop[0].parentElement.parentElement;
  const r=zone.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  if(!zone.contains(hit))return {state:'blocked'};
  if(!attach)return {state:'ready',files:0};
  const dt=new DataTransfer();
  for(const [i,x] of attach.entries()){
   const data=Uint8Array.from(atob(x.data),c=>c.charCodeAt(0));
   if(data.length!==x.size)return {state:'invalid'};
   const png=/\.png$/i.test(x.name);
   dt.items.add(new File([data],String(i+1).padStart(2,'0')+(png?'.png':'.jpg'),{type:png?'image/png':'image/jpeg'}));
  }
  for(const type of ['dragenter','dragover','drop'])hit.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.x+r.width/2,clientY:r.y+r.height/2}));
  return {state:'attached'};
 }
 const fail=error=>({state:'pending',error});
 if(!ids.length)return fail('未能核对图文预览中的账号');
 if(drop.length||all('video').length||/^(?:上传失败|上传中|正在上传|图片处理失败|图片违规|图片加载失败|请重新上传)/m.test(body))return fail('图片未就绪');
 const imgs=all('[class^=img-] > img'),cover=one('[class^=cover-] > img');
 const good=e=>e&&e.complete&&e.naturalWidth>0&&e.naturalHeight>0&&e.src.startsWith('https://');
 if(imgs.length!==count||!imgs.every(good)||!body.split('\n').some(x=>norm(x)==='已添加'+count+'张图片'))return fail('图片数量或上传状态不匹配');
 if(!good(cover)||cover.src!==imgs[0].src)return fail('首图封面不匹配');
 const urls=imgs.map(e=>e.src);
 if(new Set(urls).size!==count)return fail('平台预览图片重复');
 const media=JSON.stringify(urls);
 if(expected&&expected!==media)return fail('图片或顺序已变更');
 if(form.mediaOnly){
  if(head.value||text(ed)||ed.querySelector('[data-mention],img,video'))return fail('已有编辑内容，未覆盖');
  return {state:'media',media};
 }
 if(form.kind!=='image'||norm(head.value)!==norm(form.title))return fail('图文标题不符');
 const labels=[...ed.querySelectorAll('[data-mention]')];
 const topics=labels.map(e=>text(e));
 if(labels.some(e=>e.getAttribute('data-mention')!=='#')||JSON.stringify(topics)!==JSON.stringify(form.topics.map(x=>'#'+x)))return fail('话题与原稿不一致');
 const bodyText=text(ed),split=bodyText.indexOf('#');
 const desc=split<0?bodyText:bodyText.slice(0,split).trimEnd();
 if(desc!==norm(form.description)||split>=0&&bodyText.slice(split).replace(/[ \t]+/g,' ')!==topics.join(' '))return fail('正文或话题回读不一致');
 const declaration=all('[class^=selectBox-]').filter(el=>text(el.closest('[class^=wrapper-]')?.querySelector('[class^=labelWrapper-]'))==='自主声明');
 if(declaration.length!==1||text(declaration[0])!==(form.ai?'内容由AI生成':'请选择自主声明'))return fail('自主声明不匹配');
 const checked=[...document.querySelectorAll('input:checked')].map(e=>text(e.closest('label')));
 if(!checked.includes('公开')||!checked.includes('立即发布')||checked.some(x=>['仅自己可见','好友可见','定时发布','同时发布'].includes(x)))return fail('请核对公开和立即发布设置');
 const sync=all('[class*=sync-publish i],[class*=syncPublish i],[class*=toutiao i],[class*=shareTo i]').length||/同步发布|同时发布|同步到|同步至|头条号|西瓜视频/.test(body.replaceAll(text(ed),''));
 if(sync&&!checked.includes('不同时发布'))return fail('同步发布状态无法确认');
 const buttons=all('button').filter(b=>text(b)==='发布'&&!b.disabled&&b.getAttribute('aria-disabled')!=='true'&&!/disabled/i.test(b.className));
 if(buttons.length!==1)return fail('未找到唯一可用的发布按钮');
 if(commit){
  if(!expected)return fail('未通过图片预检');
  buttons[0].click();
 }
 return {state:'ok',media,detail:count+' 张图片 · 首图封面 · '+topics.length+' 个话题 · AI '+(form.ai?'开':'关')+' · 公开立即发布'};
}
function pixels(expected){
 const list=[...document.querySelectorAll('[class^=img-] > img')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
 if(JSON.stringify(list.map(e=>e.src))!==expected)return null;
 return list.map(e=>{
  const c=document.createElement('canvas');c.width=c.height=16;
  const ctx=c.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(e,0,0,16,16);
  return {ratio:e.naturalWidth/e.naturalHeight,rgba:[...ctx.getImageData(0,0,16,16).data]};
 });
}
function compare(samples,refs){
 if(samples?.length!==refs.length||!samples.length)throw Error('不能核对图片数量');
 for(const [i,ref] of refs.entries()){
  const scores=samples.map(({ratio,rgba})=>{
   if(rgba.length!==1024||Math.abs(Math.log(ratio/ref.ratio))>0.025)return Infinity;
   let sum=0;
   for(let n=0;n<1024;n+=4){
    for(let k=0;k<3;k++)sum+=Math.abs(rgba[n+k]-ref.raw[n+2-k]);
   }
   return sum/768;
  });
  if(!(scores[i]<17)||scores.some((s,j)=>j!==i&&s<=scores[i]+0.5))throw Error('第 '+(i+1)+' 张图片内容或顺序无法确认');
 }
}
function references(files){
 const {nativeImage}=require('electron');
 return files.map(file=>{
  const img=nativeImage.createFromPath(file),{width,height}=img.getSize();
  if(!width||!height)throw Error('图片无法解码');
  return {ratio:width/height,raw:img.resize({width:16,height:16,quality:'best'}).toBitmap()};
 });
}
const identity=(t,row)=>({name:row.name,portrait:t.videoIdentity?.name===row.name?t.videoIdentity.portrait:''});
async function open(t,row){
 await t.go(require('./platforms').get('douyin').publishUrlFor({media:['image.png']}));
 let last='';
 return t.until(async()=>{
  const r=await t.call(page,identity(t,row));
  const reason={wrong:'抖音图文编辑账号不匹配',occupied:'已有编辑内容，保留原稿并停止',dialog:'抖音要求本人处理弹窗或验证'};
  if(reason[r.state])throw Error(reason[r.state]);
  const ok=r.state==='ready'&&last==='ready';last=r.state;return ok?r:false
 },'未找到可用的空白抖音图文页或未能核对账号',24000)
}
async function upload(t,row,files){
 await open(t,row);
 const attach=files.map((file,i)=>{
  const buf=fs.readFileSync(local(file,true));
  if(crypto.createHash('sha256').update(buf).digest('hex')!==row.media[i].sha)throw Error('图片内容已变化');
  return {name:row.media[i].name,size:buf.length,data:buf.toString('base64')};
 });
 if((await t.call(page,{...identity(t,row),attach})).state!=='attached')throw Error('抖音图文页或账号已变化，未上传');
}
async function inspect(t,row,refs,expected,commit=false,mediaOnly=false){
 const arg={...identity(t,row),count:row.media.length,form:mediaOnly?{mediaOnly:true}:row.form,expected};
 const result=await t.call(page,arg);
 if(result.state!==(mediaOnly?'media':'ok'))throw Error(result.error||'图文账号、页面或验证状态变化，已停止');
 const previews=await t.call(pixels,result.media).catch(()=>null);
 compare(previews,refs);
 if(commit){
  const final=await t.call(page,{...arg,commit:true});
  if(final.state!=='ok')throw Error(final.error||'图文提交前复查失败');
 }
 return result;
}
function signal(){
 const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 if([...document.querySelectorAll('[class*=captcha],iframe[src*=captcha]')].some(visible))return 'verify';
 const messages=[...document.querySelectorAll('[role=alert],[role=status],[role=dialog],.semi-toast-content,[class*=toast i],[class*=modal i]')].filter(visible).map(e=>e.innerText.trim());
 if(messages.some(s=>/扫码验证|安全验证|需要验证身份/.test(s)))return 'verify';
 if(messages.some(s=>/发布失败|提交失败|发布异常/.test(s)))return 'unknown';
 return messages.some(s=>/^(发布成功|提交成功|作品已提交审核)$/.test(s))?'submitted':'';
}
async function prepare(t,wc,row,files,watchOnly,fill){
 const {match}=require('./release-page');
 const review=async clickedAt=>{
  const site=require('./platforms').get('douyin');
  if(!watchOnly){
   await t.go(site.homeUrl);
   await require('./video-entry').verifyHome(t,row.name);
  }
  await t.go(site.worksUrl);
  return t.until(()=>t.call(match,{p:'douyin',form:row.form,createdAt:clickedAt}),'未核实对应图文',15000).catch(()=>null);
 };
 if(watchOnly)return review(row.clickedAt);
 const refs=references(files);
 await upload(t,row,files);
 let last,ready;
 await t.until(async()=>{
  const s=await t.call(page,{...identity(t,row),form:{mediaOnly:true},count:files.length});
  if(['wrong','dialog','occupied'].includes(s.state))throw Error('抖音图文账号或页面状态发生变化');
  if(s.state==='media'&&last===s.media){ready=s.media;return true}
  last=s.media;return false;
 },'图片数量或首图封面未就绪，请检查平台草稿',90000);
 await inspect(t,row,refs,ready,false,true);
 await require('./xhs-options').withEditorFocus(wc,fill);
 await t.wait(700);
 const read=async()=> (await inspect(t,row,refs,ready)).detail;
 const detail=await read();
 return {detail,inspect:read,async submit(){
  const clickedAt=new Date().toISOString();
  await inspect(t,row,refs,ready,true);
  const hint=await t.until(()=>t.call(signal),'等待图文回执超时',9000).catch(()=>null);
  if(hint==='verify'||hint==='unknown')return {phase:'unknown',verify:hint==='verify'};
  return await review(clickedAt).catch(()=>null)||{phase:hint==='submitted'?'submitted':'unknown'};
 }};
}
module.exports={inspectFiles,plan,open,upload,prepare,inspect,references,compare,page,signal};

