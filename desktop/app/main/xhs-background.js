'use strict';
const path=require('node:path'),fs=require('node:fs');
const {hash,build,mediaInfo,withArchive}=require('./release');
const xs=require('./xhs-options');
function publicRow(row){
 const {id,batchId,name,phase,form,media,message,version,createdAt,workUrl}=row;
 return {id,batchId,kind:row.kind||'image',platform:row.platform,group:row.group,retryOf:row.retryOf,recheckOf:row.recheckOf,attemptStartedAt:row.attemptStartedAt,dispatchedAt:row.dispatchedAt,targetKind:row.targetKind,buttonEvent:row.buttonEvent,platformSignal:row.platformSignal,account:name,phase,form,media,message,version,createdAt,workUrl};
}
function create({store,actions,source}){
 const status=()=>actions.releaseStatus();
 const report=s=>{
  if(!s)return {phase:'idle'};
  if(!['xhs-cli','video-cli','douyin-image-cli'].includes(s.channel))return {phase:'busy',stage:'桌面端正在操作'};
  const rows=s.rows.map(publicRow);
  const result={phase:s.phase,stage:s.stage,rows,expiresAt:s.expiresAt};
  if(s.phase==='ready')result.confirmation=hash([s.token,rows[0].batchId,rows[0].version]);
  return result;
 };
 const allowed=x=>x.channel==='douyin-image-cli'&&x.kind==='image'&&x.platform==='douyin'||x.channel==='xhs-cli'&&x.platform==='xhs'||x.channel==='video-cli'&&x.kind==='video'&&['xhs','douyin'].includes(x.platform);
 const lookup=(id,image=false)=>{
  const row=store.db.studioReleases?.find(x=>x.id===id&&allowed(x)&&(!image||x.channel==='xhs-cli'));
  if(!row)throw Error('找不到对应类型的后台记录');
  return row;
 };
 async function plan(doc,retryOf,recheckOf){
  if(doc?.platform==='douyin'&&Object.hasOwn(doc,'images')){
   if(retryOf||recheckOf)throw Error('抖音图文不允许自动重试');
   return require('./douyin-image').plan(store,doc);
  }
  if(doc?.platform!==undefined&&!['xhs','douyin'].includes(doc.platform))throw Error('未支持的平台');
  if(doc&&typeof doc==='object'&&('video'in doc||'file'in doc||doc.platform==='douyin')){
   if(retryOf||recheckOf)throw Error('视频禁止自动重试');
   return require('./video-background').plan(store,doc);
  }
  if(!doc||!Array.isArray(doc.images)||!doc.images.length||doc.images.length>9)throw Error('需提供 1 至 9 张本地图片');
  if(typeof doc.original!=='boolean'||typeof doc.ai!=='boolean')throw Error('每篇必须明确指定 original 和 ai');
  if(typeof doc.collection!=='string'||typeof doc.title!=='string'||typeof doc.description!=='string'||!Array.isArray(doc.topics)||doc.topics.some(t=>typeof t!=='string'))throw Error('请完整填写标题、简介、话题数组与合集，空值请明确填写');
  const accounts=store.db.accounts.filter(a=>a.platform==='xhs'&&a.name===doc.account&&a.loginState==='ok');
  if(accounts.length!==1)throw Error('小红书账号未登录或昵称不唯一');
  const files=doc.images.map(f=>{
   if(typeof f!=='string'||!path.isAbsolute(f)||/^[/\\]{2}/.test(f)||!/\.(png|jpe?g)$/i.test(f)||!fs.lstatSync(f).isFile())throw Error('请提供本机图片的绝对路径，不支持链接或目录');
   const real=fs.realpathSync(f);
   if(/^[/\\]{2}/.test(real))throw Error('不接受网络路径');
   const fd=fs.openSync(real,'r'),buf=Buffer.alloc(8);
   try{fs.readSync(fd,buf,0,8,0)}finally{fs.closeSync(fd)}
   if(/\.png$/i.test(real)?buf.toString('hex')!=='89504e470d0a1a0a':buf.toString('hex',0,3)!=='ffd8ff')throw Error('图片内容与扩展名不一致');
   return real;
  });
  const media=await mediaInfo(files,true);
  if(new Set(media.map(x=>x.sha)).size!==media.length)throw Error('图片内容重复');
  const input={platform:'xhs',accountId:accounts[0].id,name:doc.account,title:doc.title,description:doc.description,topics:doc.topics,collection:doc.collection,ai:doc.ai,original:doc.original};
  const [row]=build(withArchive(store.db,store.DATA_DIR),[input],media,retryOf,recheckOf);
  return {input,files,preview:{account:row.name,media,form:row.form,version:row.version}};
 }
 return async req=>{
  if(!req||typeof req!=='object')throw Error('请求不完整');
  switch(req.action){
   case 'status':return actions.entryBusy?.()?{phase:'busy',stage:'正在检查发布入口'}:report(status());
   case 'record':return publicRow(lookup(req.id));
   case 'recent':return (store.db.studioReleases||[]).filter(allowed).slice(0,10).map(x=>({id:x.id,platform:x.platform,kind:x.kind||"image",account:x.name,title:x.form.title,createdAt:x.createdAt,phase:x.phase,message:x.message}));
   case 'diagnose':case 'verification':return actions.liveCheck(lookup(req.id,true).id,req.action==='verification');
   case 'foreground':{
    if(req.observed!==true)throw Error('需先核对前台原稿和提交时间');
    return actions.foreground(lookup(req.id,true),req.at);
   }
   case 'draft':return actions.inspectDraft(lookup(req.id,true));
   case 'audit':return actions.auditEntry(lookup(req.id,true));
   case 'image-probe':if(req.platform!=='douyin')throw Error('仅限抖音图文');return actions.probeEntry({...require('./video-background').target(store.db,'douyin',req.account),kind:'image'});
   case 'video-probe':return actions.probeEntry({...require('./video-background').target(store.db,req.platform,req.account),kind:'video'});
   case 'probe':
   case 'settings':{
    const a=store.db.accounts.filter(x=>x.platform==='xhs'&&x.name===req.account&&x.loginState==='ok');
    if(a.length!==1)throw Error('未找到唯一小红书账号');
    if(req.action==='probe')return actions.probeEntry({accountId:a[0].id,name:a[0].name,platform:'xhs'});
    return {...xs.preferences(store,{accountId:a[0].id,name:a[0].name}),original:'逐篇决定'};
   }
   case 'check':return {phase:'local',...(await plan(req.doc)).preview};
   case 'renew':
   case 'retry':
   case 'prepare':{
    const retryOf=req.action!=='prepare'?lookup(req.id,true).id:undefined;
    const recheckOf=req.action==='renew'?lookup(req.rootId,true).id:undefined;
    if(recheckOf&&req.renewed!==true)throw Error('须单独确认两条历史待核记录');
    if(retryOf&&req.confirmedAbsent!==true)throw Error('请先本人确认未发布');
    const {input,files,preview,video}=await plan(req.doc,retryOf,recheckOf);
    if(req.upload!==true||req.version!==preview.version)throw Error('本地核对版本已失效，请重新检查');
    const result=await actions.prepareRelease({image:!video,rows:[input]}, {source,video,files,version:preview.version,retryOf,recheckOf});
    return report(result);
   }
   case 'confirm':{
    const s=status(),r=report(s);
    if(req.publish!==true||r.phase!=='ready'||r.rows.length!==1||req.id!==r.rows[0].id||req.confirmation!==r.confirmation||Date.parse(r.expiresAt)<=Date.now())throw Error('没有匹配的本人确认，禁止提交');
    return report(await actions.commitRelease({confirm:true,token:s.token,versions:s.rows.map(x=>x.version)}));
   }
   case 'cancel':{
    const r=report(status());
    if(!r.rows?.length||!req.id||r.rows[0].id!==req.id||r.phase==='sending')throw Error('当前不可取消或记录不匹配');
    await actions.cancelRelease();return publicRow(lookup(req.id));
   }
   case 'review':{
    lookup(req.id);
    const result=await actions.reviewRelease(req.id);
    return {result,row:publicRow(lookup(req.id))};
   }
   default:throw Error('未知后台操作');
  }
 };
}
module.exports={create};
