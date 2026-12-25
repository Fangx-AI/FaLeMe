'use strict';
// A plan is data. Never run a script from a batch folder or accept an imported approval.
const fs=require('node:fs'),path=require('node:path');
const {hash,build,mediaInfo,withArchive,account}=require('./release');

function local(file,base){
 if(typeof file!=='string'||!file||/^[\\/]{2}/.test(file)||file.includes('\0'))throw Error('仅支持本地文件');
 const name=base?path.resolve(base,file):path.resolve(file);
 if(!fs.lstatSync(name).isFile())throw Error('请检查清单和图片，不能使用快捷方式或目录');
 const real=fs.realpathSync(name),rel=base&&path.relative(base,real);
 if(/^[\\/]{2}/.test(real)||base&&(rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel)))throw Error('图片必须在批次目录内');
 return real;
}
function read(file){
 if(!/\.json$/i.test(file)||fs.statSync(file).size>2*1024*1024)throw Error('请选择 2 MB 以内的批次 JSON');
 return fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
}
function time(s){
 if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+08:00$/.test(s)||
    !Number.isFinite(Date.parse(s))||new Date(Date.parse(s)+28800000).toISOString().slice(0,19)!==s.slice(0,19))
  throw Error('请核对起止时间，使用北京时间，例如 2026-12-24T10:00:00+08:00');
 return Date.parse(s);
}
// Both identifier fields occur in existing libraries. A conflicting pair is
// never treated as "identifier unavailable". Some older XHS logins have neither.
function identity(a){
 const values=[a?.platformUid,a?.uid].filter(x=>x!==undefined&&x!==null&&x!=='');
 if(!values.length)return '';
 const ids=new Set(values.map(x=>String(x).trim())),uid=[...ids][0];
 if(values.some(x=>typeof x!=='string'&&!(Number.isSafeInteger(x)&&x>0))||ids.size!==1||
    !/^[\w:.-]{1,128}$/.test(uid)||/^(?:0+|null|undefined|unknown)$/i.test(uid))throw Error('平台账号标识冲突，请先核对账号');
 return uid;
}
function checkAccount(db,plan){
 const a=account(db,plan.input);
 if(a.loginRequired||a.identityMismatch||a.identityUnverified||identity(a)!==plan.uid||
    (a.loginNickname||'')!==plan.nickname||
    db.accounts.filter(x=>x.platform==='xhs'&&x.name===a.name).length!==1||
    plan.uid&&db.accounts.some(x=>x!==a&&x.platform==='xhs'&&[x.platformUid,x.uid].some(v=>String(v??'').trim()===plan.uid)))
  throw Error('账号已变化、存在重复身份或尚未验证，停止本批');
}
function unchanged(plan,db){
 checkAccount(db,plan);
 if(hash(read(plan.file))!==plan.fileHash)throw Error('批次文件已修改，请重新核对');
 if([plan.dir,path.dirname(plan.dir)].some(d=>fs.existsSync(path.join(d,'STOP'))))throw Error('发现 STOP 文件，批次暂停');
}
function intersects(existing,entry){
 const f=existing.form||existing;
 const body=String(f.description??f.body??'').replace(/\r\n?/g,'\n').trim();
 const sameFile=m=>{
  const p=typeof m==='string'?m:m?.path;
  if(typeof p!=='string'||!path.isAbsolute(p))return false;
  return entry.files.some(file=>path.relative(file,p)==='');
 };
 return existing.version===entry.version||existing.key===entry.key||f.title===entry.form.title||
  !!body&&(body===entry.form.description||body===entry.form.body)||
  existing.media?.some?.(m=>sameFile(m)||m?.sha&&entry.media.some(n=>n.sha===m.sha));
}
function guardHistory(store,plan,state,inProgressId){
 const db=withArchive(store.db,store.DATA_DIR);
 let last=0;
 const ids=new Set(state.entries.flatMap(x=>x.attempts));
 for(const row of db.studioReleases){
  if(row.platform!=='xhs')continue;
  if(row.accountId!==plan.input.accountId){
   if(row.name!==plan.input.name&&(!plan.uid||identity(row)!==plan.uid))continue;
  }
  if(!ids.has(row.id)&&plan.items.some(item=>intersects(row,item)))
   throw Error('另有相同标题、正文、图片或回执，请先核对发布记录');
  if(!ids.has(row.id)&&['unknown','sending','preparing','ready'].includes(row.phase))
   throw Error('本账号另有未核清的提交或预检，请先核对发布记录');
  if(row.dispatchedAt&&!Number.isFinite(Date.parse(row.dispatchedAt)))throw Error('历史发送时间无效，请核对发布记录');
  if(row.id!==inProgressId)last=Math.max(last,Date.parse(row.dispatchedAt)||Date.parse(row.clickedAt)||0);
 }
 for(const edit of db.studioEdits||[]){
  if(edit.accountId===plan.input.accountId&&plan.items.some(item=>intersects(edit,item)))throw Error('同稿已有编辑记录，请先核对');
 }
 for(const task of db.tasks||[]){
  const results=(task.results||[]).filter(x=>x.accountId===plan.input.accountId&&(!x.platform||x.platform==='xhs'));
  if(!task.accountIds?.includes(plan.input.accountId)&&!results.length)continue;
  const drafts=(db.drafts||[]).filter(x=>x.id===task.draftId||task.draftIds?.includes(x.id));
  if(plan.items.some(item=>intersects(task,item)||drafts.some(d=>intersects(d,item))))throw Error('通用任务含有同稿，请核对后再安排');
  for(const r of results.length?results:[task]){
   const phase=r.state||r.status;
   if(['unknown','manual','sending','running','interrupted'].includes(phase))throw Error('通用任务还有待核实的提交');
   if(!r.ok&&!['ok','done','submitted','published','review'].includes(phase))continue;
   const when=Date.parse(r.dispatchedAt||r.at||r.finishedAt||task.finishedAt);
   if(!Number.isFinite(when))throw Error('通用任务提交时间不明，请先核实');
   last=Math.max(last,when);
  }
 }
 return last;
}
async function loadPlan(file,store){
 file=local(file);
 const dir=path.dirname(file),text=read(file),spec=JSON.parse(text);
 if(spec?.format!=='faleme-xhs-1'||!Array.isArray(spec.items)||!spec.items.length||spec.items.length>100||
    Object.keys(spec).some(k=>!['format','account','group','startAt','endAt','intervalMinutes','allowSkip','items'].includes(k)))
  throw Error('需要新版小红书图文清单（1–100 篇），不支持旧脚本或旧授权');
 const start=time(spec.startAt),end=time(spec.endAt);
 if(spec.startAt.slice(0,10)!==spec.endAt.slice(0,10)||end<=start||
    !Number.isInteger(spec.intervalMinutes)||spec.intervalMinutes<1||spec.intervalMinutes>1440||
    typeof spec.allowSkip!=='boolean')throw Error('请指定同一天内的有效起止时间、正整数分钟间隔和跳篇规则');
 const a=store.db.accounts.filter(x=>x.platform==='xhs'&&x.name===spec.account);
 if(a.length!==1||!a[0].id||!a[0].name||spec.group!==undefined&&(typeof spec.group!=='string'||!spec.group.trim()))throw Error('需指定唯一的小红书账号和有效分组');
 const input={platform:'xhs',name:a[0].name,accountId:a[0].id,...(spec.group?{group:spec.group}:{})};
 const plan={file,dir,fileHash:hash(text),input,uid:identity(a[0]),nickname:a[0].loginNickname||'',start,end,interval:spec.intervalMinutes*60000,allowSkip:spec.allowSkip,items:[]};
 unchanged(plan,store.db);
 for(const doc of spec.items){
  if(!doc||typeof doc.title!=='string'||typeof doc.description!=='string'||!Array.isArray(doc.topics)||doc.topics.some(x=>typeof x!=='string')||
     typeof doc.ai!=='boolean'||typeof doc.original!=='boolean'||typeof doc.collection!=='string'||
     !Array.isArray(doc.images)||!doc.images.length||doc.images.length>9||
     Object.keys(doc).some(k=>!['account','platform','title','description','topics','ai','original','collection','images'].includes(k))||
     doc.account!==undefined&&doc.account!==input.name||doc.platform!==undefined&&doc.platform!=='xhs')
   throw Error('第 '+(plan.items.length+1)+' 篇缺少必要字段、账号不符或含未知设置');
  const files=doc.images.map(f=>local(f,dir));
  for(const f of files){
   const fd=fs.openSync(f,'r'),buf=Buffer.alloc(8);
   try{fs.readSync(fd,buf,0,8,0)}finally{fs.closeSync(fd)}
   if(/\.png$/i.test(f)?buf.toString('hex')!=='89504e470d0a1a0a':buf.toString('hex',0,3)!=='ffd8ff')throw Error('图片内容与扩展名不一致');
  }
  const media=await mediaInfo(files,true),raw={...doc,...input};
  const [row]=build({accounts:store.db.accounts},[raw],media);
  const item={raw,files,media,version:row.version,key:row.key,form:row.form};
  if(new Set(media.map(m=>m.sha)).size!==media.length||plan.items.some(x=>intersects(x,item)))
   throw Error('清单内存在重复图片、标题或正文');
  plan.items.push(item);
 }
 unchanged(plan,store.db);
 plan.digest=hash([plan.fileHash,input,plan.uid,plan.nickname,plan.items.map(x=>[x.version,x.media])]);
 return plan;
}
module.exports={loadPlan,unchanged,guardHistory};
