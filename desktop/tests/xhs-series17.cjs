'use strict';
// Real main-process handlers, journal, image hashing and checkpoint I/O.
// Replace only Electron, the account/network check, browser driver and clock.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),Module=require('node:module');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'series-offline-'));
const base=path.resolve(process.env.REVIEWAPP||'app','main');
const real=Date;
let clock,timers,caseCount=0;
global.Date=class extends real{
 constructor(...args){super(...(args.length?args:[clock]))}
 static now(){return clock}
};
global.setTimeout=(fn,ms)=>{const t={fn,time:clock+ms};timers.add(t);return t};
global.clearTimeout=t=>timers.delete(t);
const later=async()=>{
 const first=Array.from(timers).sort((a,b)=>a.time-b.time)[0];
 assert(first,'no scheduled work');timers.delete(first);
 clock=Math.max(first.time,clock);
 await first.fn();
};
const deny=()=>{throw Error('offline test refuses external I/O')};
require('net').Socket.prototype.connect=global.fetch=deny;
const channel=path.join(base,'release-desktop.js');
const db={accounts:[],tasks:[],studioReleases:[],drafts:[]};
const store={db,save(strict){
 assert.equal(strict,true);
 if(env.failSave)return false;
 fs.writeFileSync(store.DB_FILE,JSON.stringify(db));
 return true;
}};
let env;
const dialog={
 showOpenDialog:async()=>({filePaths:[env.file]}),
 showMessageBox:async(_w,opts)=>{assert.equal(opts.defaultId,0);return {response:env.confirm?1:0}}
};
const direct={check:async()=>{
 env.checked++;
 return {phase:env.offline?'login':'online',name:env.account.name,route:env.proxy?'PROXY':'DIRECT',globalDirect:true,envClean:true};
}};
const platform={prepare:async(job,row,files)=>{
 assert.equal(row.channel,'xhs-series');
 assert.equal(row.media.length,files.length);
 job.guard('preparing');
 env.opens.push(row.seriesIndex);
 const action=env.responses.shift();
 if(action==='miss')throw Object.assign(Error('未找到已有话题 #'+row.form.topics[0]),{code:'XHS_TOPIC_MISS',topic:row.form.topics[0]});
 if(action==='other')throw Error('登录状态异常');
 if(action==='pretend')throw Error('未找到已有话题 #AI提示词');
 if(action==='gone'){db.studioReleases=[];throw Error('临时中断')}
 if(action==='change')fs.appendFileSync(files[0],'change');
 if(action==='pause')env.handlers.seriesHalt({id:row.seriesId});
 if(action==='lateness')clock=env.end;
 if(action==='swap')env.account.name='已变化';
 return {
  detail:'模拟核验通过',
  inspect:async()=>{},
  beforeSubmit:async()=>{if(action==='stop-file')fs.writeFileSync(path.join(store.DATA_DIR,'STOP'),'')},
  async submit(){
   if(action==='vanish-at-click')db.studioReleases=[];
   if(action==='deadline-at-click')clock=env.end;
   if(action==='disk-at-click')fs.writeFileSync(store.DB_FILE,'{}');
   job.guard('sending');
   assert.equal(db.studioReleases.find(x=>x.id===row.id).phase,'sending');
   assert.equal(JSON.parse(fs.readFileSync(store.DB_FILE)).studioReleases.find(x=>x.id===row.id).phase,'sending');
   if(action==='lost')throw Error('连接断开');
   env.sent.push(row.seriesIndex);clock+=700;
   const dispatchedAt=new Date().toISOString();
   return {phase:action||'published',dispatchedAt,platformSignal:'submitted',buttonEvent:'click'};
  }
 };
}};
const old=Module._load;
Module._load=function(k,parent,...rest){
 if(k==='electron')return {dialog};
 if(parent?.filename===channel){
  if(k==='./store')return store;
  if(k==='./bridge-client')return {};
  if(k==='./release-electron')return platform;
  if(k==='./direct-check')return direct;
 }
 return old.call(this,k,parent,...rest);
};
const {attach,busy}=require(channel);
const {unsubmitted}=require(path.join(base,'release'));
function boot(){
 const h=env.handlers={};
 attach({win:{},handle:(key,fn)=>{h[key]=fn},idle(){if(busy())throw Error('已有任务')},partitionFor:deny,otherBusy:()=>false});
 assert.equal(typeof h.seriesInspect,'function','no supported desktop series receiver');
 return h;
}
function setup(responses,count=2,skip=true,images=1){
 timers=new Set();caseCount++;
 clock=Date.parse('2030-09-12T08:00:00+08:00');
 store.DATA_DIR=fs.mkdtempSync(path.join(root,'data-'));store.DB_FILE=path.join(store.DATA_DIR,'test.json');
 const account={id:'mock',platform:'xhs',name:'样例编辑部',groups:['生活'],loginState:'ok',platformUid:'uid'};
 Object.assign(db,{accounts:[account],tasks:[],drafts:[],studioReleases:[]});
 const spec={format:'faleme-xhs-1',account:account.name,group:'生活',startAt:'2030-09-12T08:00:00+08:00',endAt:'2030-09-12T23:55:00+08:00',intervalMinutes:20,allowSkip:skip,
  items:Array.from({length:count},(_,i)=>({title:'编辑手记 '+i,description:'正文 '+i,ai:i%2===0,original:false,collection:'',topics:[i%2?'城市漫游':'AI提示词'],images:Array.from({length:images},(_,j)=>{
   const name='test-'+i+'-'+j+'.jpg';
   fs.writeFileSync(path.join(store.DATA_DIR,name),Buffer.concat([Buffer.from([255,216,255]),Buffer.from(name)]));return name;
  })}))};
 const file=path.join(store.DATA_DIR,'plan.json');
 fs.writeFileSync(file,JSON.stringify(spec));
 env={spec,account,responses:[...responses],file,opens:[],sent:[],checked:0,confirm:true,end:Date.parse(spec.endAt)};
 return boot();
}
function request(p){return {confirm:true,token:p.token,versions:p.entries.map(e=>e.version)}}
async function start(h){
 const p=await h.seriesInspect();
 assert.equal(env.checked,0);
 const s=await h.seriesStart(request(p));
 assert.equal(s.phase,'active');assert.equal(env.opens.length,0);
 return p;
}
async function run(){
 // 20 items, 12 accepted, 13th fails exact topic preflight after 9 images.
 let h=setup([...Array(12).fill('published'),'miss','published'],20,true,9);
 await start(h);
 for(let i=0;i<13;i++)await later();
 let s=h.seriesStatus();
 assert.deepEqual(s.counts,{published:12,pending:7,retry:1,skipped:0,review:0,hold:0});
 assert.equal(s.nextAt,clock+30000);assert.equal(env.sent.length,12);
 await later();
 const [second,first]=db.studioReleases;
 assert.equal(second.reopenedFrom,first.id);assert.equal(second.version,first.version);assert(unsubmitted(first));
 assert.equal(first.phase,'stopped');assert.equal(second.phase,'published');
 assert.equal(h.seriesStatus().nextAt,Date.parse(second.dispatchedAt)+1200000);
 for(let i=0;i<7;i++)await later();
 assert.equal(h.seriesStatus().phase,'complete');assert.equal(h.seriesStatus().counts.published,20);
 assert.deepEqual(env.sent,Array.from({length:20},(_,i)=>i));assert.equal(env.opens.length,21);
 assert.equal(timers.size,0);assert.equal(env.checked,21);
 await assert.rejects(h.seriesInspect,/没有未执行/);
 h=setup(['miss','miss','review','published'],3);
 await start(h);await later();await later();
 assert.equal(h.seriesStatus().counts.skipped,1);
 assert.equal(h.seriesStatus().nextAt,clock+1200000);
 await later();await later();
 assert.deepEqual(env.sent,[1,2]);assert.deepEqual(env.opens,[0,0,1,2]);
 assert.equal(h.seriesStatus().counts.review,1);assert.equal(h.seriesStatus().phase,'complete');
 for(const [skip,steps] of [[false,2],[true,4]]){
  h=setup(Array(4).fill('miss'),3,skip);await start(h);
  for(let i=0;i<steps;i++)await later();
  assert.equal(h.seriesStatus().phase,'paused');assert.equal(timers.size,0);assert.deepEqual(env.sent,[]);
 }
 for(const action of ['gone','other','pretend','lost','submitted','unknown','change','pause','lateness','swap','stop-file','vanish-at-click','deadline-at-click','disk-at-click']){
  h=setup([action]);await start(h);await later();
  assert(['paused','expired'].includes(h.seriesStatus().phase),action);
  assert.equal(timers.size,0,action);assert.equal(env.opens.length,1,action);
  assert.equal(env.sent.length,['submitted','unknown'].includes(action)?1:0,action);
 }
 for(const signal of ['clickedAt','attemptStartedAt','dispatchedAt','buttonEvent','targetKind','workUrl','platformSignal','history','missing','duplicate','version']){
  h=setup(['miss']);await start(h);await later();
  const r=db.studioReleases[0];
  if(signal==='history')r.history[0].buttonEvent='down';
  else if(signal==='missing')db.studioReleases=[];
  else if(signal==='duplicate')db.studioReleases.push({...r});
  else r[signal]='changed';
  await later();
  assert.equal(h.seriesStatus().phase,'paused',signal);assert.equal(env.opens.length,1);assert.equal(timers.size,0);
 }
 for(const problem of ['proxy','offline','failSave','account','file','namesake','group','collision','otherQueue','edit','changedMedia','stop','end','write']){
  h=setup(['miss']);await start(h);await later();
  const x=db.studioReleases[0];
  switch(problem){
   case 'account':env.account.platformUid='x';break;
   case 'file':fs.appendFileSync(env.file,' ');break;
   case 'namesake':db.accounts.push({...env.account,id:'mock2'});break;
   case 'group':env.account.groups=[];break;
   case 'collision':db.studioReleases.push({...x,id:'someone-else'});break;
   case 'otherQueue':db.tasks.push({accountIds:['mock'],title:x.form.title});break;
   case 'edit':db.studioEdits=[{accountId:'mock',media:x.media}];break;
   case 'changedMedia':fs.appendFileSync(path.join(store.DATA_DIR,'test-0-0.jpg'),'changed');break;
   case 'stop':fs.writeFileSync(path.join(store.DATA_DIR,'STOP'),'');break;
   case 'end':clock=env.end;break;
   case 'write':env.originalRename=fs.renameSync;fs.renameSync=()=>{throw Error('EPERM')};break;
   default:env[problem]=true;
  }
  try{await later()}finally{delete db.studioEdits;if(env.originalRename)fs.renameSync=env.originalRename}
  assert.equal(timers.size,0,problem);assert.equal(env.opens.length,1,problem);
  assert.equal(env.sent.length,0,problem);
  assert(['paused','expired'].includes(h.seriesStatus().phase),problem);
 }
 h=setup(['miss','published'],1);await start(h);await later();timers.clear();h=boot();
 assert.equal(h.seriesStatus().phase,'paused');assert.equal(timers.size,0);
 const resume=await h.seriesInspect();assert.equal(resume.entries[0].attempts,1);
 await h.seriesStart(request(resume));await later();
 assert.deepEqual(env.sent,[0]);assert.equal(h.seriesStatus().phase,'complete');
 h=setup([]);let p=await h.seriesInspect();env.confirm=false;
 assert.equal((await h.seriesStart(request(p))).phase,'idle');assert.equal(timers.size,0);
 await assert.rejects(h.seriesStart(request(p)));
 env.confirm=true;p=await h.seriesInspect();
 await assert.rejects(h.seriesStart({...request(p),versions:['altered']}));assert.equal(timers.size,0);
 h=setup([]);p=await start(h);
 await assert.rejects(h.seriesStart(request(p)));
 const id=h.seriesStatus().id;h.seriesHalt({id,end:true});
 assert.equal(timers.size,0);await assert.rejects(h.seriesInspect);
 h=setup([]);clock=env.end;await assert.rejects(h.seriesInspect,/已结束/);assert.equal(timers.size,0);
 for(const patch of [{format:'legacy'},{allowSkip:undefined},{intervalMinutes:0},{startAt:'2030-09-11T08:00:00+08:00'},{items:[]}]){
  h=setup([]);fs.writeFileSync(env.file,JSON.stringify({...env.spec,...patch}));
  await assert.rejects(h.seriesInspect);assert.equal(env.checked,0);
 }
 h=setup([]);fs.writeFileSync(path.join(store.DATA_DIR,'xhs-series-state.json'),'bad');h=boot();
 await assert.rejects(h.seriesInspect);assert.equal(timers.size,0);
 // Two independent windows start from the same empty checkpoint. Exactly one
 // may acquire the batch even if both previews were valid.
 h=setup(['miss','published'],1);
 const secondWindow=boot(),one=await h.seriesInspect(),two=await secondWindow.seriesInspect();
 await h.seriesStart(request(one));
 await assert.rejects(secondWindow.seriesStart(request(two)),/批次进度已变化/);
 assert.equal(timers.size,1);await later();await later();
 assert.deepEqual(env.opens,[0,0]);assert.deepEqual(env.sent,[0]);
 for(const damage of ['lock','checkpoint','ledger']){
  h=setup(['miss','published']);await start(h);await later();
  const statefile=path.join(store.DATA_DIR,'xhs-series-state.json');
  if(damage==='lock')fs.writeFileSync(statefile+'.lock','');
  else fs.writeFileSync(damage==='checkpoint'?statefile:store.DB_FILE,'{}');
  await later();assert.equal(env.sent.length,0);assert.deepEqual(env.opens,[0]);
  assert.equal(h.seriesStatus().phase,'paused');assert.equal(timers.size,0);
 }
 console.log('PASS xhs-series17',caseCount,'offline desktop scenarios');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 Module._load=old;
 if(path.dirname(root)===os.tmpdir()&&path.basename(root).startsWith('series-offline-'))fs.rmSync(root,{recursive:true,force:true});
});
