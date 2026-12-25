'use strict';
const crypto=require('crypto'),fs=require('fs'),path=require('path');
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function formFor(platform,raw){
 if(!['douyin','sph','xhs'].includes(platform))throw Error('不支持此平台');
 const title=String(raw.title??'').trim(),description=String(raw.description??raw.body??'').replace(/\r\n?/g,'\n').trim();
 const tags=Array.isArray(raw.topics)?raw.topics:String(raw.topics||'').split(/[\s,，]+/).filter(Boolean);
 const topics=tags.map(t=>String(t).replace(/^[#＃]/,''));
 if(!title||/[\r\n]/.test(title)||[...title].length>({douyin:30,sph:16,xhs:20})[platform])throw Error('标题不能为空或换行，长度上限为抖音 30 字、视频号 16 字、小红书 20 字');
 if(topics.length>({douyin:5,sph:10,xhs:10})[platform]||new Set(topics).size!==topics.length||topics.some(x=>!x||x.length>30||/[\s#＃，,]/.test(x)))throw Error('请检查重复、长度或话题数量（抖音最多 5 个）');
 if(/[#＃]/.test(description))throw Error('请将话题单独填入话题栏');
 if(typeof raw.ai!=='boolean')throw Error('请明确是否使用 AI 生成内容');
 const body=[description,topics.map(t=>'#'+t).join(' ')].filter(Boolean).join(' ');
 if(body.length>1000)throw Error('正文与话题合计请控制在 1000 字以内');
 return {title,body,description,topics,ai:raw.ai,...(platform==='xhs'?{...require('./xhs-options').normalize(raw),original:require('./xhs-options').originalFor(raw)}:{}),position:platform==='sph'?'不显示位置':'',visibility:'公开',time:'立即',cover:platform==='xhs'?'首图':'平台生成'};
}
function account(db,row){
 const a=db.accounts.find(x=>x.id===row.accountId&&x.platform===row.platform);
 if(row.group&&(!Array.isArray(a?.groups)||!a.groups.includes(row.group)))throw Error('账号分组不匹配');
 if(!a||a.loginState!=='ok'||!a.name||a.provisional||a.health?.ok===false||Date.parse(a.pauseUntil)>Date.now()||row.name&&row.name!==a.name)throw Error('账号已变更、不可用或暂停中');
 return a;
}
async function mediaInfo(files,image){
 if(!Array.isArray(files)||!files.length||files.length>(image?9:1))throw Error('请选择一条视频或 1–9 张图片');
 const items=[];
 for(const file of files){
  const st=fs.statSync(file);
  if(!st.isFile()||!st.size||st.size>(image?16:512)*1048576||!(image?/\.(png|jpe?g)$/i:/\.(mp4|mov)$/i).test(file))throw Error('仅支持 MP4/MOV（512 MB 内）或 JPG/PNG（每张 16 MB 内）');
  const h=crypto.createHash('sha256');for await(const buf of fs.createReadStream(file))h.update(buf);
  items.push({name:path.basename(file).replace(/^[0-9a-f-]{36}-/i,''),size:st.size,sha:h.digest('hex')});
 }
 return items;
}
function unsubmitted(r){
 const clean=phase=>['preparing','ready','stopped'].includes(phase);
 const safe=x=>clean(x?.phase)&&!x.clickedAt&&!x.attemptStartedAt&&!x.dispatchedAt&&!x.workUrl&&!x.platformSignal&&!x.buttonEvent&&!x.targetKind;
 return safe(r)&&(r.history===undefined||Array.isArray(r.history)&&r.history.every(safe));
}
function mayRetry(rows,row){
 // Historical imports may lack clickedAt. A later receipt or a sending event still locks the media.
 const hits=rows.filter(x=>{
  if(unsubmitted(x))return false;
  if(x.key===row.key)return true;
  return x.platform===row.platform&&x.accountId===row.accountId&&Array.isArray(x.media)&&x.media.length&&
    x.media.every(m=>m?.sha)&&hash([x.platform,x.accountId,x.media.map(m=>m.sha)])===row.key;
 });
 if(!row.retryOf)return hits.length===0;
 if(row.recheckOf){
  if(hits.length!==2||row.recheckOf===row.retryOf)return false;
  const root=hits.find(x=>x.id===row.recheckOf),prior=hits.find(x=>x.id===row.retryOf);
  if(!root||!prior||prior.retryOf!==root.id||root.retryOf||prior.recheckOf)return false;
  return hits.every(x=>x.phase==='unknown'&&!x.workUrl&&x.channel==='xhs-cli'&&x.platform==='xhs'&&row.platform==='xhs'&&x.accountId===row.accountId&&x.name===row.name&&x.version===row.version&&x.version===hash([x.key,x.name,x.form])&&Date.now()-Date.parse(x.clickedAt)>=3600000);
 }
 if(hits.length!==1)return false;
 const old=hits[0],at=Date.parse(old.clickedAt);
 return old.id===row.retryOf&&!old.retryOf&&old.phase==='unknown'&&!old.workUrl&&
  old.channel==='xhs-cli'&&old.platform==='xhs'&&row.platform==='xhs'&&old.name===row.name&&
  old.accountId===row.accountId&&old.version===row.version&&old.version===hash([old.key,old.name,old.form])&&
  Number.isFinite(at)&&Date.now()-at>=15*60000;
}
function build(db,inputs,media,retryOf,recheckOf,video=false,dyImage=false){
 if(!Array.isArray(inputs)||!inputs.length||inputs.length>2||new Set(inputs.map(x=>x.platform)).size!==inputs.length)throw Error('请选择平台，每个平台限一个账号');
 const batchId=crypto.randomUUID(),used=new Set();
 return inputs.map(raw=>{
  const a=account(db,raw),platform=a.platform;
  if(dyImage){
   if(video||platform!=='douyin'||inputs.length!==1||retryOf||recheckOf||!media.length||media.length>9||media.some(m=>!m.sha||!(/\.(png|jpe?g)$/i.test(m.name)))||new Set(media.map(m=>m.sha)).size!==media.length)throw Error('抖音图文需要 1 至 9 张不重复的图片');
  }else if(video){
   if(!['douyin','xhs'].includes(platform)||media.length!==1||!/\.(mp4|mov)$/i.test(media[0].name)||retryOf||recheckOf)throw Error('不支持该视频发布请求');
  }else if((platform==='xhs')!==/\.(png|jpe?g)$/i.test(media[0].name))throw Error('素材类型与平台不匹配');
  const form=formFor(platform,raw),key=hash([platform,a.id,media.map(m=>m.sha)]);
  if(dyImage)Object.assign(form,{kind:'image',cover:'首图',...(raw.group?{group:raw.group}:{})});
  if(video)Object.assign(form,{kind:'video',cover:media[0].cover||'平台生成',...(raw.group?{group:raw.group}:{})});
  const version=hash([key,a.name,form]);
  if(used.has(key)||!mayRetry(db.studioReleases||[],{key,name:a.name,accountId:a.id,platform,version,retryOf,recheckOf}))throw Error('相同账号和素材已有提交或待核记录，请先查发布记录，禁止重复提交');
  used.add(key);
  return {id:crypto.randomUUID(),batchId,platform,...(video||dyImage?{kind:dyImage?'image':'video',group:raw.group}:{}),accountId:a.id,name:a.name,media,form,key,version,...(retryOf?{retryOf}:{}),...(recheckOf?{recheckOf}:{}),createdAt:new Date().toISOString(),phase:'preparing',message:'正在预检'};
 });
}
const edges={preparing:['ready','stopped'],ready:['sending','stopped'],sending:['submitted','unknown','review','published'],unknown:['submitted','review','published','manual'],submitted:['review','published','manual'],review:['published','manual']};
function ledger(store){
 const db=store.db;
 function write(list,series=false){
  if(series&&store.DB_FILE){
   if(!fs.existsSync(store.DB_FILE)){
    if(db.studioReleases?.length)throw Error('本地回执缺失，停止写入');
   }else{
    const saved=JSON.parse(fs.readFileSync(store.DB_FILE,'utf8').replace(/^\uFEFF/,''));
    if(hash(saved.studioReleases||[])!==hash(db.studioReleases||[]))throw Error('本地回执已变化，未覆盖其他记录');
   }
  }
  const before=db.studioReleases;db.studioReleases=list;
  try{if(store.save(true)===false)throw Error('回执未保存，已停止')}catch(e){db.studioReleases=before;throw e}
 }
 function add(rows){const old=db.studioReleases||[];
  if(rows.some(r=>old.some(o=>r.id===o.id)||!mayRetry(old,r)))throw Error('已有相同提交');
  write([...rows,...old],rows.some(x=>x.channel==='xhs-series'))
 }
 function move(id,phase,message,extra={}){
  const list=db.studioReleases||[],r=list.find(x=>x.id===id);
  if(!r||!edges[r.phase]?.includes(phase))throw Error('记录状态已变化，请重新查看');
  const at=new Date().toISOString();
  if(phase==='sending'){
   account(db,r);
   if(!mayRetry(list,r))throw Error('此账号和素材已提交过');
   if(r.version!==hash([r.key,r.name,r.form]))throw Error('确认内容发生变化');
  }
  const entry={...r,...extra,phase,message,at,history:[...(r.history||[]),{phase,message,at}]};
  if(phase==='sending'){entry.clickedAt=at;entry.attemptStartedAt=at;}
  write(list.map(x=>x.id===id?entry:x),r.channel==='xhs-series');return entry;
 }
 function recover(){
  for(const r of db.studioReleases||[]){
   if(r.phase==='sending')move(r.id,'unknown','中断，先查作品管理，禁止重发');
   else if(['preparing','ready'].includes(r.phase))move(r.id,'stopped','上次预检中断，发了么未提交');
  }
 }
 // A witnessed foreground submission has its own time and receipt. Never rewrite earlier clicks.
 function foreground(source,at,receipt){
  const list=db.studioReleases||[],row=list.find(x=>x.id===source.id);
  if(!row||row.channel!=='xhs-cli'||row.platform!=='xhs'||row.phase!=='unknown'||row.version!==hash([row.key,row.name,row.form])||
   !(Date.parse(row.clickedAt)<Date.parse(at)&&Date.parse(at)<=Date.now())||!['review','published'].includes(receipt?.phase)||receipt.matches!==1)
   throw Error('未核实前台提交');
  account(db,row);
  if(list.some(x=>x.key===row.key&&x.clickedAt&&(x.phase!=='unknown'||Date.parse(x.clickedAt)>Date.parse(row.clickedAt))))throw Error('已有更新的提交或回执');
  const {platform,accountId,name,media,form,key,version}=row;
  const message=receipt.phase==='published'?'前台原稿已在已发布列表核实':'前台原稿已在审核列表核实';
  const item={id:crypto.randomUUID(),batchId:crypto.randomUUID(),platform,accountId,name,media,form,key,version,channel:'xhs-foreground',sourceId:row.id,
    phase:receipt.phase,createdAt:at,clickedAt:at,at:new Date().toISOString(),workUrl:receipt.url||'',message};
  write([item,...list]);return item;
 }
 return {add,move,recover,foreground};
}
function readArchive(dir){
 if(!dir)return [];
 const f=path.join(dir,'studio-release-archive.json');
 if(!fs.existsSync(f))return [];
 const rows=JSON.parse(fs.readFileSync(f,'utf8'));
 if(!Array.isArray(rows)||rows.some(r=>!r.id?.startsWith('history-')||!r.accountId||!r.clickedAt||!r.form?.title||!Array.isArray(r.form.topics)||r.phase!=='archive'||!['sph','douyin','xhs'].includes(r.platform)||!r.media?.length||r.key!==hash([r.platform,r.accountId,r.media.map(m=>m.sha)])))throw Error('历史回执文件损坏，请恢复备份后再预检');
 return rows;
}
function withArchive(db,dir){
 return {...db,studioReleases:[...(db.studioReleases||[]),...readArchive(dir)]};
}
function records(db){
 return (db.studioReleases||[]).map(r=>{
  const state=({preparing:'running',ready:'waiting',stopped:'cancelled',sending:'running',unknown:'manual',submitted:'submitted',review:'submitted',manual:'ok',archive:'ok',published:'ok'})[r.phase];
  const at=r.at||r.createdAt;
  return {id:r.id,release:r,kind:r.kind||(r.platform==='xhs'?'image':'video'),title:r.form.title,accountIds:[r.accountId],createdAt:r.createdAt,status:state==='ok'?'done':state,results:[{accountId:r.accountId,platform:r.platform,state,at,ok:state==='ok',platformVerified:r.phase==='published',message:r.message}]};
 });
}
module.exports={withArchive,hash,build,account,mediaInfo,ledger,records,formFor,unsubmitted};
