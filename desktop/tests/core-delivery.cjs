'use strict';
// Real RPC handlers, queue, JSON storage and recovery. Simulate only the platform boundary.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = fs.mkdtempSync(path.join(__dirname, 'delivery-'));
process.on('exit', () => fs.rmSync(root, {recursive:true, force:true}));
Object.assign(process.env, {LOCALAPPDATA:root, APPDATA:root, DOUYA_DATA_DIR:root,
  DOUYA_ALLOW_DIR_OVERRIDE:'1', DOUYA_TEST_NO_LISTEN:'1', DOUYA_NO_OPEN:'1'});
const deny = () => { throw Error('offline test'); };
const child=require('node:child_process'), spawnLocal=child.spawnSync;
for (const k of ['exec','spawn','execFile','fork','spawnSync','execSync','execFileSync']) require('node:child_process')[k] = deny;
// Only the built-in local archive tool, limited to this test's own temporary library.
child.spawnSync=(exe,args,opts)=>{
  assert.equal(path.basename(exe).toLowerCase(),process.platform==='win32'?'tar.exe':'tar');
  assert.ok(opts.windowsHide && !opts.shell);
  for(const flag of ['-f','-C'])if(args.includes(flag)){
    const target=path.resolve(args[args.indexOf(flag)+1]);
    assert.ok(target===root || target.startsWith(root+path.sep));
  }
  return spawnLocal(exe,args,opts);
};
require('node:net').Socket.prototype.connect = require('node:net').Server.prototype.listen = global.fetch = deny;
const appMain=path.join(process.env.REVIEWAPP||path.resolve(__dirname,'../app'),'main');
const mock = (name, exports) => {
  const filename = require.resolve(appMain+'/' + name);
  require.cache[filename] = {id:filename, filename, loaded:true, exports};
};
let respond, calls, clicks;
const success = a => { clicks.push(a.id); return {ok:true, mode:'published'}; };
mock('publisher', {publishOne:async (t,d,a,s,guard,attemptId) => {
  calls.push([a.id, s.autoClick]);
  return respond(a,t,guard,attemptId);
}});
mock('chrome',{profileDirFor:()=>root,findChrome:()=>''});
const store = require(appMain+'/store'), {db} = store;
assert.equal(store.DATA_DIR,root);
const {api,server} = require(appMain+'/server');
assert.equal(server.listening,false);
const later = n => new Date(Date.now()+n*3600000).toISOString();
const create = (p,ids=p.accountIds,n=1) => api['tasks.create']({...p,accountIds:ids,scheduledAt:later(n)});
const run = task => api['tasks.run']({id:task.id});
const denyNew = (p,id) => assert.throws(()=>create(p,[id],3),/重复|回执|已有/);
let sequence=1;
function reset(i=++sequence) {
  calls=[]; clicks=[]; respond=success;
  db.tasks=[];
  db.accounts=['douyin','xhs','douyin'].map((platform,j)=>({
    id:'channel-'+i+'-'+j, platform, loginState:'ok', name:['春茶日记','晴天骑行','远山书店'][j]+i, platformUid:'usr'+i+j
  }));
  const media=['a','b'].map(v=>{
    const file=path.join(root,v+'.png');
    fs.writeFileSync(file,'offline-'+v+i);
    fs.utimesSync(file,1700000000,1700000000);
    return {path:file,name:v+'.png'};
  });
  const draftId='post-'+i;
  db.drafts=[{id:draftId,kind:'image',title:i?'城市骑行':'春茶上市',body:'# '+i+'\n\n正文',media}];
  Object.assign(db.settings,{autoClick:true,retry:{maxAttempts:2,backoffSec:0},pubMinGapSec:0,pubPlatformPerMin:0});
  store.save(true);
  return {draftId,accountIds:db.accounts.slice(0,2).map(a=>a.id),retries:0};
}
const tests=[];
const test=(label,fn)=>tests.push([label,fn]);
for(const i of [0,1]) test('two destinations, reload and reschedule '+i,async()=>{
  const p=reset(i),[first,second]=p.accountIds;
  respond=a=>{ success(a); if(a.id===second)throw Error('ECONNRESET'); return {ok:true,mode:'published'}; };
  const t=create({...p,retries:2});
  await Promise.allSettled([run(t),run(t)]);
  store.reload();
  const row=api['tasks.list']().find(x=>x.id===t.id);
  assert.deepEqual(row.results.map(r=>r.state),['ok','unknown']);
  assert.deepEqual(row.retryableIds,[]);
  assert.equal(api['tasks.requeueFailed']({taskId:t.id}).moved,0);
  await assert.rejects(run(t));
  for(const accountId of p.accountIds) await assert.rejects(api['tasks.retry']({id:t.id,accountId}));
  assert.deepEqual(calls,[[first,false],[second,false]]);
  assert.deepEqual(clicks,[first,second]);
  denyNew(p,second); denyNew(p,first);
  create(p,[db.accounts[2].id]);
});
test('pending, rescheduled, cancelled before dispatch',async()=>{
  const p=reset(),t=create(p);
  api['tasks.reschedule']({id:t.id,scheduledAt:later(4)});
  denyNew(p,p.accountIds[0]);
  api['tasks.cancel']({id:t.id});store.reload();
  await assert.rejects(run(t));create(p);assert.deepEqual(calls,[]);
});
test('cancel after first submission retains receipt',async()=>{
  const p=reset(),t=create(p);
  respond=a=>{api['tasks.cancel']({id:t.id});return success(a)};
  await run(t);store.reload();
  assert.deepEqual(clicks,[p.accountIds[0]]);
  denyNew(p,p.accountIds[0]);create(p,[p.accountIds[1]]);
});
test('only explicit pre-submit failure permits one manual retry',async()=>{
  const p=reset(),[first,second]=p.accountIds,t=create(p);
  respond=a=>a.id===first?success(a):{ok:false,mode:'fail',beforeSubmit:true};
  await run(t);store.reload();respond=success;
  await assert.rejects(api['tasks.retry']({id:t.id,accountId:first}));
  await api['tasks.retry']({id:t.id,accountId:second});store.reload();
  await assert.rejects(api['tasks.retry']({id:t.id,accountId:second}));
  assert.deepEqual(calls,[[first,false],[second,false],[second,false]]);
  assert.deepEqual(clicks,[first,second]);
});
test('generic failure is not proof of no submission',async()=>{
  const p=reset(),t=create(p);
  respond=a=>{success(a);return {ok:false,mode:'fail',message:'ECONNRESET'}};
  await run(t);store.reload();
  assert.equal(api['tasks.requeueFailed']({taskId:t.id}).moved,0);
  for(const id of p.accountIds)denyNew(p,id);
});
for(const [label,change] of [
  ['body',()=>db.drafts[0].body+='!'],
  ['order',()=>db.drafts[0].media.reverse()],
  ['same path, size and mtime replacement',()=>{
    const file=db.drafts[0].media[0].path,old=fs.statSync(file);
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('-a','-z'));fs.utimesSync(file,old.atime,old.mtime);
    assert.equal(fs.statSync(file).mtimeMs,old.mtimeMs);assert.equal(fs.statSync(file).size,old.size);
  }],
  ['same name new UID',()=>db.accounts[0].platformUid+='1']
])test('changed before execution: '+label,async()=>{
  const p=reset(),t=create(p,[p.accountIds[0]]);
  change();store.save(true);store.reload();await run(t);assert.deepEqual(calls,[]);
});
test('second destination sees mutation after first',async()=>{
  const p=reset(),t=create(p);
  respond=a=>{db.drafts[0].media.reverse();return success(a)};
  await run(t);store.reload();
  assert.deepEqual(clicks,[p.accountIds[0]]);
  assert.deepEqual(db.tasks[0].results.map(r=>r.state),['ok','skipped']);
  denyNew(p,p.accountIds[0]); create(p,[p.accountIds[1]]);
});
test('interrupted after first success, before second receipt',async()=>{
  const p=reset(),t=create(p);
  let saved;
  respond=a=>{
    if(a.id===p.accountIds[1])saved=fs.readFileSync(store.DB_FILE);
    return success(a);
  };
  await run(t);
  fs.writeFileSync(store.DB_FILE,saved);
  store.reload();
  assert.equal(require(appMain+'/workflows').recover(db.tasks),true);
  store.save(true);store.reload();
  assert.equal(db.tasks[0].status,'interrupted');
  assert.deepEqual(db.tasks[0].results.map(r=>r.state),['ok','unknown']);
  assert.deepEqual(db.tasks[0].results.map(r=>r.accountId),p.accountIds);
  assert.equal(db.tasks[0].results[1].ok,false);
  assert.equal(require(appMain+'/workflows').recover(db.tasks),false);
  assert.deepEqual(api['verify.task']({id:t.id}).results.map(r=>r.state),['ok','unknown']);
  for(const id of p.accountIds)denyNew(p,id);
  await assert.rejects(run(t));
});
test('failure to persist first result stops second',async()=>{
  const p=reset(),t=create(p);
  const rename=fs.renameSync,log=console.error;
  try {
    respond=a=>{fs.renameSync=()=>{throw Error('disk full')};return success(a)};
    console.error=()=>{};
    await assert.rejects(run(t),/未保存/);
  } finally {fs.renameSync=rename;console.error=log}
  assert.deepEqual(clicks,[p.accountIds[0]]);
  store.reload();
  for(const id of p.accountIds)denyNew(p,id);
});
for(const method of ['tasks.batch','publish.multipost','tasks.batchMultipost'])test(method+' shares history',async()=>{
  const p=reset(),options={...p,platforms:['douyin','xhs'],draftIds:[p.draftId],startAt:later(1),scheduledAt:later(1)};
  const result=await api[method](options);
  assert.equal(result.created.length,method==='tasks.batch'?1:2,JSON.stringify(result.skipped));
  for(const row of result.created)await run({id:row.taskId||row.id});
  store.reload();
  assert.deepEqual(clicks,p.accountIds);
  for(const id of p.accountIds)denyNew(p,id);
  await assert.rejects(async()=>api[method]({...options,startAt:later(2),scheduledAt:later(2)}),/重复/);
  if(method!=='tasks.batch')denyNew({...p,draftId:result.created[0].draftId},p.accountIds[0]);
});
test('pending copy cannot replay prior result',async()=>{
  const p=reset(),t=create(p);
  await run(t);
  const copy={...t,id:'old-duplicate',status:'pending',startedAt:null,finishedAt:null,results:[]};
  db.tasks.push(copy);store.save(true);store.reload();
  await run(copy);
  assert.deepEqual(clicks,p.accountIds);
});
test('legacy image without snapshot is not authorization',async()=>{
  const p=reset(),t=create(p);
  delete t.deliveryCheck;
  await run(t);assert.deepEqual(calls,[]);
  create(p);
});
test('delayed retry cannot reuse changed attachments',async()=>{
  const p=reset(),t=create(p);
  respond=a=>a.id===p.accountIds[0]?success(a):{ok:false,mode:'fail',beforeSubmit:true};
  await run(t);store.reload();
  assert.equal(api['tasks.requeueFailed']({taskId:t.id}).moved,1);
  db.drafts[0].media.reverse();store.save(true);store.reload();
  await run(db.tasks.find(x=>x.retryOf===t.id));
  assert.equal(calls.length,2);
});
test('bad second draft must not silently enqueue first',()=>{
  const p=reset();
  const missing={...db.drafts[0],id:'missing',media:[path.join(root,'missing.jpg')]};
  db.drafts.push(missing);
  assert.throws(()=>api['tasks.batch']({...p,draftIds:[p.draftId,missing.id],startAt:later(1)}));
  assert.equal(db.tasks.length,0);
});
test('re-saving the exact same draft does not reset delivery history',async()=>{
  const p=reset(),original=api['drafts.save']({...db.drafts[0]});
  const t=create(p);
  await run(t);
  const copy=api['drafts.save']({...original});
  denyNew({...p,draftId:copy.id},p.accountIds[0]);
});
for(const change of ['cancel','account','image'])test('last check before handoff: '+change,async()=>{
  const p=reset(),t=create(p,[p.accountIds[0]]);
  respond=(a,task,guard)=>{
    if(change==='cancel')api['tasks.cancel']({id:task.id});
    if(change==='account')a.identityMismatch=true;
    if(change==='image')db.drafts[0].media.reverse();
    if(guard && !guard())return {ok:false,mode:'fail',beforeSubmit:true,fatal:true};
    return success(a);
  };
  await run(t);assert.deepEqual(clicks,[]);
});
// Exercise the real publisher without a browser, network, wall-clock sleeps or platform pages.
test('publisher handoff, cancellation, and lost response',async()=>{
  const p=reset(),t=create(p),history=[];
  const adapter={
    homeUrl:'https://offline.invalid/',publishUrl:'https://offline.invalid/editor',
    upload:async()=>{},fillForm:async()=>{},
    submit:async()=>{history.push('submit');throw Error('ECONNRESET')},
    waitPublished:async()=>{history.push('manual');return true}
  };
  const page={setDefaultTimeout(){},goto:async()=>{},url:()=>adapter.homeUrl,evaluate:async()=>'',waitForFunction:async()=>{}};
  const modules={
    fs, path, './store':store, './platforms':{get:()=>adapter},
    './chrome':{hasCookie:async()=>({ok:true}),launchForAccount:async()=>({newPage:async()=>page,close:async()=>{}})},
    './receipt-policy':require(appMain+'/receipt-policy')
  };
  const module={exports:{}};
  require('node:vm').runInNewContext(fs.readFileSync(require.resolve(appMain+'/publisher'),'utf8'),{
    require:k=>{assert.ok(Object.hasOwn(modules,k));return modules[k]},module,URL,setTimeout:fn=>fn()
  });
  const send=(autoClick,allow)=>module.exports.publishOne(t,db.drafts[0],db.accounts[0],{autoClick},()=>allow,'editor-attempt');
  for(const auto of [true,false])assert.equal((await send(auto,false)).beforeSubmit,true);
  assert.deepEqual(history,[]);
  assert.equal((await send(false,true)).ok,true);
  const lost=await send(true,true);
  assert.deepEqual(history,['manual','submit']);
  assert.equal(lost.attemptId,'editor-attempt');assert.equal(lost.taskId,t.id);assert.equal(lost.accountId,p.accountIds[0]);
  assert.equal(lost.beforeSubmit,false);
  assert.equal(modules['./receipt-policy'].outcome(lost,true),'unknown');
});
test('contradictory thrown click evidence forbids retry',async()=>{
  const p=reset(),t=create(p,[p.accountIds[0]]);
  respond=()=>{throw Object.assign(Error('ECONNRESET'),{beforeSubmit:true,clickedAt:new Date().toISOString()})};
  await run(t);store.reload();
  assert.equal(db.tasks[0].results[0].state,'unknown');
  denyNew(p,p.accountIds[0]);
});
test('same platform UID in a different local slot',async()=>{
  const p=reset(),t=create(p);
  await run(t);store.reload();
  const duplicate={...db.accounts[0],id:'another-local-id'};
  db.accounts.push(duplicate);
  denyNew(p,duplicate.id);
});
test('same name with independent UIDs, and same UID on another platform',async()=>{
  const p=reset();
  db.accounts[2].name=db.accounts[0].name;
  db.accounts[1].platformUid=db.accounts[0].platformUid;
  const t=create(p,db.accounts.map(a=>a.id));
  await run(t);
  assert.deepEqual(clicks,t.accountIds);
});
test('two local slots for one UID in a single request',()=>{
  const p=reset();
  db.accounts[2].platformUid=db.accounts[0].platformUid;
  assert.throws(()=>create(p,db.accounts.map(a=>a.id)),/重复/);
  assert.equal(db.tasks.length,0);
});
test('changed XHS declaration stops just that destination',async()=>{
  const p=reset(),t=create(p),a=db.accounts[1];
  db.settings.xhsPublishing={[a.id]:{name:a.name,collection:'',ai:true}};
  try{await run(t);assert.deepEqual(clicks,[p.accountIds[0]])}
  finally{delete db.settings.xhsPublishing}
});
test('late evidence blocks scheduled retry',async()=>{
  const p=reset(),t=create(p);
  respond=a=>a.id===p.accountIds[0]?success(a):{ok:false,mode:'fail',beforeSubmit:true};
  await run(t);
  assert.equal(api['tasks.requeueFailed']({taskId:t.id}).moved,1);
  t.results[1].submittedAt=new Date().toISOString();
  store.save(true);store.reload();
  await run(db.tasks[0]);assert.equal(calls.length,2);
  denyNew(p,p.accountIds[1]);
});
for(const state of ['manual','submitted','review','unknown'])test('pending verification: '+state,async()=>{
  const p=reset(),t=create({...p,retries:2});
  respond=a=>a.id===p.accountIds[0]?success(a):{ok:false,state,mode:'fail',beforeSubmit:true};
  await run(t);store.reload();
  assert.equal(db.tasks[0].results[1].state,state);
  assert.equal((await api['tasks.retryBatch']({ids:[t.id]})).doneCount,0);
  assert.equal(calls.length,2);denyNew(p,p.accountIds[1]);
});
test('cleanup preserves protection for equivalent editor text, allows removal of cancelled and demo rows',async()=>{
  const p=reset();db.drafts[0].tags=['城市'];const t=create(p);
  respond=a=>a.id===p.accountIds[0]?success(a):{ok:false,mode:'unknown'};
  await run(t);store.reload();
  const copy={...db.drafts[0],id:'copy',tags:['#城市'],body:db.drafts[0].body.replace(/\n/g,'\r\n')};
  api['cleanup.apply']({draftIds:[p.draftId],withTasks:true});
  store.reload();assert.equal(db.drafts.length,0);assert.equal(db.tasks.length,0);
  db.drafts.push(copy);
  for(const id of p.accountIds)denyNew({...p,draftId:copy.id},id);
  const cancelled=create(reset());
  api['tasks.cancel']({id:cancelled.id});api['tasks.remove']({id:cancelled.id});
  assert.equal(db.tasks.length,0);
  const q=reset();db.accounts[0].platform='demo';
  const demo=create(q,[q.accountIds[0]]);
  await run(demo);api['tasks.remove']({id:demo.id});
  assert.equal(db.tasks.length,0);
});
test('video retry still accepts historical explicit failure',async()=>{
  const p=reset();
  db.drafts[0].kind='video';
  // The publisher selects the video adapter from the first filename, not just the label.
  const film=path.join(root,'offline.mp4');
  fs.writeFileSync(film,'synthetic video fixture');
  db.drafts[0].media=[{path:film,name:'offline.mp4'}];
  const t=create(p);
  respond=a=>a.id===p.accountIds[0]?success(a):{ok:false,mode:'fail'};
  await run(t);store.reload();respond=success;
  await api['tasks.retry']({id:t.id});
  assert.deepEqual(clicks,p.accountIds);
});
// Removal and backup replay must not restore permission to submit.
function disconnectSecond(p) {
  respond=a=>{
    const result=success(a);
    if(a.id===p.accountIds[1])throw Error('ECONNRESET');
    return result;
  };
}
for(const action of ['tasks.remove','cleanup.apply','draft-and-tasks'])test(action+' preserves both destinations',async()=>{
  const p=reset(),t=create(p),draft=structuredClone(db.drafts[0]);
  disconnectSecond(p);await run(t);
  if(action==='tasks.remove')api[action]({id:t.id});
  else if(action==='cleanup.apply')api[action]({taskIds:[t.id]});
  else api['cleanup.apply']({draftIds:[p.draftId],withTasks:true});
  store.reload();
  assert.equal(db.tasks.length,0);
  if(!db.drafts.length)p.draftId=api['drafts.save']({...draft,id:null}).id;
  for(const id of p.accountIds)denyNew(p,id);
  create(p,[db.accounts[2].id]);
  assert.deepEqual(clicks,p.accountIds);
});
for(const kind of ['json','rollback','zip'])test(kind+' stale pending snapshot cannot submit again',async()=>{
  const p=reset(),t=create(p);
  const snapshot=fs.readFileSync(store.DB_FILE);
  const saved=kind==='zip'?api['pack.create']({}):api['export.data']();
  disconnectSecond(p);await run(t);
  if(kind==='json'){
    api['tasks.remove']({id:t.id});
    api['backup.import']({path:saved.path});
  } else if(kind==='zip')api['pack.restore']({path:saved.path});
  else fs.writeFileSync(store.DB_FILE,snapshot);
  store.reload();
  const old=db.tasks.find(x=>x.id===t.id);
  if(old?.status==='pending')await run(old);
  assert.deepEqual(clicks,p.accountIds);
  if(old)api['tasks.remove']({id:t.id});
  for(const id of p.accountIds)denyNew(p,id);
});
test('restored failure cannot retry after successful retry was removed',async()=>{
  const p=reset(),t=create(p);
  respond=a=>a.id===p.accountIds[0]?success(a):{ok:false,mode:'fail',beforeSubmit:true};
  await run(t);
  const exported=api['export.data']();
  respond=success;
  await api['tasks.retry']({id:t.id});
  api['cleanup.apply']({taskIds:db.tasks.map(t=>t.id)});
  api['backup.import']({path:exported.path});store.reload();
  await assert.rejects(api['tasks.retry']({id:t.id}));
  assert.equal(api['tasks.requeueFailed']({taskId:t.id}).moved,0);
  assert.deepEqual(clicks,p.accountIds);
});
test('confirmed pre-submit failure is still available after cleanup',async()=>{
  const p=reset(),t=create(p);
  respond=a=>a.id===p.accountIds[0]?success(a):{ok:false,mode:'fail',beforeSubmit:true};
  await run(t);api['tasks.remove']({id:t.id});store.reload();
  respond=success;
  await run(create(p,[p.accountIds[1]]));assert.deepEqual(clicks,p.accountIds);
  denyNew(p,p.accountIds[0]);
});
test('restored cancelled task stays inactive, new schedule is allowed',async()=>{
  const p=reset(),t=create(p),snapshot=fs.readFileSync(store.DB_FILE);
  api['tasks.cancel']({id:t.id});
  fs.writeFileSync(store.DB_FILE,snapshot);store.reload();
  if(db.tasks[0].status==='pending')await run(t);
  assert.deepEqual(clicks,[]);
  create(p);
});
test('JSON same-ID incoming success overrides local pending permission, dry run is read-only',async()=>{
  const p=reset(),t=create(p);
  const done={...t,status:'manual',results:p.accountIds.map((accountId,i)=>({accountId,ok:!i,state:i?'unknown':'ok'}))};
  const file=path.join(root,'recovery.json');
  fs.writeFileSync(file,JSON.stringify({accounts:db.accounts,drafts:db.drafts,tasks:[done]}));
  api['backup.import']({path:file,dryRun:true});assert.equal(t.status,'pending');
  api['backup.import']({path:file});store.reload();
  if(db.tasks[0].status==='pending')await run(t);
  assert.deepEqual(clicks,[]);
  api['tasks.remove']({id:t.id});
  for(const id of p.accountIds)denyNew(p,id);
});
test('ZIP restores old unpublished backup without resurrecting cancelled queue',async()=>{
  const p=reset(),t=create(p);
  const saved=api['pack.create']({});
  api['tasks.cancel']({id:t.id});
  api['pack.restore']({path:saved.path});store.reload();
  assert.equal(db.tasks[0].status,'cancelled');
  create(p);assert.deepEqual(calls,[]);
});
test('JSON import includes history-only protection for deleted rows from another library',async()=>{
  const p=reset(),t=create(p),copy=structuredClone(db);
  const dir=fs.mkdtempSync(path.join(root,'other-'));
  const {history}=require(appMain+'/receipt-policy').create({db:copy,DATA_DIR:dir,platformUid:a=>a?.platformUid});
  for(const id of p.accountIds)history.reserve(t,id);
  copy.tasks=[];
  const file=path.join(dir,'export.json');
  fs.writeFileSync(file,JSON.stringify({data:copy}));
  api['tasks.remove']({id:t.id});
  api['backup.import']({path:file});store.reload();
  const duplicate={...db.accounts[0],id:'fresh-'+t.id};
  db.accounts.push(duplicate);
  denyNew(p,duplicate.id);denyNew(p,p.accountIds[1]);
});
test('removal of historical unsnapshotted results retains original draft and account',async()=>{
  const p=reset(),t=create(p);
  delete t.deliveryCheck;delete t.kind;
  t.status='manual';
  t.results=p.accountIds.map((accountId,i)=>({accountId,ok:!i,state:i?'unknown':'ok'}));
  store.save(true);api['tasks.remove']({id:t.id});store.reload();
  for(const id of p.accountIds)denyNew(p,id);
});
test('history write failure stops dispatch',async()=>{
  const p=reset(),t=create(p),rename=fs.renameSync;
  try {
    fs.renameSync=(f,g)=>{if(path.basename(g)==='image-delivery-history.json')throw Error('disk full');return rename(f,g)};
    await run(t);
  } finally {fs.renameSync=rename}
  assert.deepEqual(calls,[]);
});
test('legacy cleanup followed by re-saving the same files',()=>{
  const p=reset(),t=create(p),draft=db.drafts[0];
  delete t.deliveryCheck;delete t.kind;
  t.status='done';
  t.results=p.accountIds.map(accountId=>({accountId,ok:true,state:'ok'}));
  api['cleanup.apply']({draftIds:[p.draftId],withTasks:true});store.reload();
  const saved=api['drafts.save']({...draft,id:null});
  for(const id of p.accountIds)denyNew({...p,draftId:saved.id},id);
});
test('legacy cleanup blocks normalized copy after local uploads change names',()=>{
  const p=reset(),d=db.drafts[0];
  const copy=(media,stem)=>media.map((item,index)=>{
    const dst=path.join(store.UPLOAD_DIR,stem+index+'.png');
    fs.copyFileSync(item.path,dst);
    return {path:dst,name:path.basename(dst)};
  });
  d.media=copy(d.media,'original');
  d.tags=['早茶'];
  const t=create(p);
  delete t.deliveryCheck;delete t.kind;
  t.status='manual';t.results=p.accountIds.map(accountId=>({accountId,ok:false,state:'manual'}));
  api['cleanup.apply']({draftIds:[p.draftId],withTasks:true});store.reload();
  const saved=api['drafts.save']({...d,id:null,body:d.body.replace(/\n/g,'\r\n'),tags:['#早茶'],media:copy(d.media,'new')});
  for(const id of p.accountIds)denyNew({...p,draftId:saved.id},id);
});
test('cold reader after main database rollback uses only persisted digests',async()=>{
  const p=reset(),t=create(p);
  const old=JSON.parse(fs.readFileSync(store.DB_FILE,'utf8'));
  delete old.imageDeliveryHistory;
  disconnectSecond(p);await run(t);
  api['tasks.remove']({id:t.id});
  const raw=fs.readFileSync(path.join(root,'image-delivery-history.json'),'utf8');
  for(const value of [t.id,p.draftId,...p.accountIds,db.accounts[0].name,db.drafts[0].title,root])
    assert.ok(!raw.includes(value));
  const {history}=require(appMain+'/receipt-policy').create({db:old,DATA_DIR:root});
  assert.equal(history.sync(),true);
  assert.deepEqual(old.tasks[0].results.map(row=>row.state),['unknown','unknown']);
  assert.deepEqual(clicks,p.accountIds);
});
test('corrupt history prevents scheduling and dispatch, leaves records readable',async()=>{
  const p=reset(),t=create(p);
  respond=()=>({ok:false,mode:'fail',beforeSubmit:true});
  await run(t);
  const upcoming=create(p,[db.accounts[2].id]);
  const file=path.join(root,'image-delivery-history.json'),raw=fs.readFileSync(file);
  try{
    fs.writeFileSync(file,'{"version":1,"keys":[],"checksum":"broken"}');
    assert.throws(()=>create(p),/防重/);
    await assert.rejects(run(upcoming),/防重/);
    assert.deepEqual(api['tasks.list']().find(x=>x.id===t.id).retryableIds,[]);
    assert.equal(calls.length,2);
  } finally {fs.writeFileSync(file,raw)}
});
test('failed cleanup keeps visible drafts and receipts',async()=>{
  const p=reset(),t=create(p);
  await run(t);
  const rename=fs.renameSync,log=console.error;
  try{
    console.error=()=>{};
    fs.renameSync=(f,g)=>{if(g===store.DB_FILE)throw Error('disk full');return rename(f,g)};
    assert.throws(()=>api['cleanup.apply']({draftIds:[p.draftId],withTasks:true}),/未保存/);
  }finally{fs.renameSync=rename;console.error=log}
  assert.equal(db.tasks[0].id,t.id);assert.equal(db.drafts[0].id,p.draftId);
  store.reload();assert.equal(db.tasks[0].id,t.id);
  for(const id of p.accountIds)denyNew(p,id);
});
function latch(){
  let finish;
  const promise=new Promise(resolve=>{finish=resolve});
  return {promise,finish};
}
test('double click and requeue during a delayed receipt',async()=>{
  const p=reset(),t=create(p),gate=latch();
  respond=async a=>{success(a);if(a.id===p.accountIds[0])await gate.promise;return {ok:true,mode:'published'}};
  const running=run(t);
  try {
    await assert.rejects(run(t));
    await assert.rejects(api['tasks.retry']({id:t.id}));
    assert.equal(api['tasks.requeueFailed']({taskId:t.id}).moved,0);
    for(const id of p.accountIds)denyNew(p,id);
    assert.deepEqual(clicks,[p.accountIds[0]]);
  } finally {gate.finish();await running}
  assert.deepEqual(clicks,p.accountIds);
});
test('two writers interleaved between history check and write',()=>{
  const p=reset(),t=create(p),other=structuredClone(db);
  const twin=require(appMain+'/receipt-policy').create({db:other,DATA_DIR:root}).history;
  const local=require(appMain+'/delivery-history').forDb(db);
  const open=fs.openSync;
  let entered=false,permits=0;
  // Force the second independent writer through the gap before the first opens the temp file.
  fs.openSync=(file,...args)=>{
    if(!entered && String(file).includes('image-delivery-history.json.tmp')){
      entered=true;
      if(twin.reserve(other.tasks[0],p.accountIds[0]))permits++;
    }
    return open(file,...args);
  };
  try { if(local.reserve(t,p.accountIds[0]))permits++ }
  finally {fs.openSync=open}
  assert.equal(entered,true);assert.equal(permits,1);
});
for(const change of ['account switch','wrong destination','wrong task','unclassified OK','failure flag','stale DB'])test('late result: '+change,async()=>{
  const p=reset(),t=create(p,[p.accountIds[0]]),gate=latch();
  respond=a=>{success(a);return gate.promise};
  const running=run(t),receipt={ok:true,mode:'published'};
  if(change==='account switch')db.accounts[0].platformUid+='-changed';
  if(change==='wrong destination')receipt.accountId=p.accountIds[1];
  if(change==='wrong task')receipt.taskId='stale-attempt';
  if(change==='unclassified OK')delete receipt.mode;
  if(change==='failure flag')receipt.state='fail';
  if(change==='stale DB'){store.reload();require(appMain+'/workflows').recover(db.tasks);store.save(true)}
  gate.finish(receipt);
  const answer=await running;
  assert.notEqual(answer.status,'done');
  assert.ok(!answer.results.some(row=>row.ok));
  assert.equal(calls.length,1);
  denyNew(p,p.accountIds[0]);
});
test('delayed pre-submit failure with somebody else’s task ID must not release a click',async()=>{
  const p=reset(),t=create({...p,retries:1},[p.accountIds[0]]);
  respond=a=>{success(a);return {ok:false,beforeSubmit:true,mode:'fail',taskId:'other'}};
  await run(t);assert.equal(calls.length,1);denyNew(p,p.accountIds[0]);
});
for(const action of ['confirm-missing','confirm-online','account change','overlap'])test('late verification: '+action,async()=>{
  const p=reset(),t=create(p,[p.accountIds[0]]);
  await run(t);
  const scrape=require(appMain+'/scrape'),original=scrape.fetchWorks,gate=latch();
  const params={taskId:t.id,accountId:p.accountIds[0]};
  const hit={fresh:[{title:db.drafts[0].title,url:'https://www.douyin.com/note/1234567891234',visibility:'public',time:t.finishedAt}]};
  try{
    scrape.fetchWorks=()=>gate.promise;
    const checking=api['verify.review.act']({...params,action:'recheck'});
    if(action==='account change')db.accounts[0].platformUid+='-changed';
    else if(action==='overlap'){
      scrape.fetchWorks=async()=>({fresh:[]});
      await api['verify.review.act']({...params,action:'recheck'});
    }else await api['verify.review.act']({...params,action});
    gate.finish(action==='confirm-online'?{fresh:[]}:hit);
    await checking;
    const expected={'confirm-missing':'confirmed-missing','confirm-online':'online-manual',overlap:'missing'}[action];
    if(expected)assert.equal(t.results[0].verify?.state,expected);
    else assert.notEqual(t.results[0].verify?.state,'online');
    assert.equal(calls.length,1);
  }finally{scrape.fetchWorks=original}
});
test('cold start after abrupt exit inside the second publisher call',()=>{
  const p=reset(),t=create(p);
  const dir=fs.mkdtempSync(path.join(root,'crash-'));
  const main=appMain;
  fs.copyFileSync(store.DB_FILE,path.join(dir,'douya-data.json'));
  // Child process uses only this temporary library. Disable every external boundary.
  const program=`
    const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
    const [dir,main,phase]=process.argv.slice(1);
    const deny=()=>{throw Error('offline')};
    for(const name of ['exec','spawn','execFile','fork','spawnSync','execSync','execFileSync'])require('node:child_process')[name]=deny;
    require('node:net').Socket.prototype.connect=require('node:net').Server.prototype.listen=global.fetch=deny;
    const mock=(name,exports)=>{
      const filename=require.resolve(path.join(main,name));
      require.cache[filename]={filename,id:filename,loaded:true,exports};
    };
    mock('chrome',{findChrome:()=>''});
    mock('publisher',{publishOne:async(t,d,a)=>{
      fs.appendFileSync(path.join(dir,'clicks'),a.id+'\\n');
      if(a.id===t.accountIds[1])process.exit(73);
      return {ok:true,mode:'published'};
    }});
    const store=require(path.join(main,'store'));
    assert.equal(store.DATA_DIR,dir);
    const {api,server}=require(path.join(main,'server'));
    assert.equal(server.listening,false);
    const t=store.db.tasks[0];
    (async()=>{
      if(phase==='crash')await api['tasks.run']({id:t.id});
      else {
        assert.equal(t.status,'interrupted');
        await assert.rejects(api['tasks.run']({id:t.id}));
        await assert.rejects(api['tasks.retry']({id:t.id}));
        assert.equal(api['tasks.requeueFailed']({taskId:t.id}).moved,0);
        for(const id of t.accountIds)assert.throws(()=>api['tasks.create']({accountIds:[id],draftId:t.draftId}),/重复/);
        assert.deepEqual(t.results.map(r=>r.state),['ok','unknown']);
      }
    })().catch(e=>{console.error(e);process.exitCode=1});
  `;
  const execute=phase=>spawnLocal(process.execPath,['-e',program,dir,main,phase],{
    windowsHide:true,encoding:'utf8',timeout:15000,env:{...process.env,DOUYA_DATA_DIR:dir,LOCALAPPDATA:dir,APPDATA:dir}
  });
  const first=execute('crash');assert.equal(first.status,73,first.stderr);
  const next=execute('recover');
  assert.deepEqual(fs.readFileSync(path.join(dir,'clicks'),'utf8').trim().split('\n'),t.accountIds);
  assert.equal(next.status,0,next.stderr);
});
test('concurrent posts with the same title cannot share a public work',async()=>{
  const p=reset(),a=p.accountIds[0],one=create(p,[a]);
  await run(one);
  const d=api['drafts.save']({...db.drafts[0],id:null,body:'不同的正文'});
  const two=create({...p,draftId:d.id},[a]);
  await run(two);
  const scrape=require(appMain+'/scrape'),original=scrape.fetchWorks;
  scrape.fetchWorks=async()=>({fresh:[{title:d.title,url:'https://www.douyin.com/note/1234567891234',visibility:'public',time:two.finishedAt}]});
  try{
    for(const t of [one,two])await api['verify.review.act']({action:'recheck',taskId:t.id,accountId:a});
    assert.equal([one,two].filter(t=>t.results[0].verify.state==='online').length,0);
  }finally{scrape.fetchWorks=original}
});
test('a repeated form submit cannot click twice',async()=>{
  const form=require(appMain+'/platforms/form-check');
  let count=0;
  const P={fill:async()=>{},page:{waitForFunction:async()=>({dispose:async()=>{}}),evaluate:async(fn,data)=>{
    if(data.phase==='submit')count++;
    return true;
  }}};
  await form.fill(P,'douyin',{title:'新稿',body:'正文',accountName:'远山书店'},{});
  const results=await Promise.allSettled([form.submit(P),form.submit(P)]);
  assert.equal(count,1);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
});
test('stale receipt from an earlier attempt does not complete its retry',async()=>{
  const p=reset(),t=create({...p,retries:1},[p.accountIds[0]]);
  const ids=[];
  respond=(a,task,guard,id)=>{
    ids.push(id);
    if(ids.length===1)return {ok:false,mode:'fail',beforeSubmit:true,attemptId:id};
    success(a);return {ok:true,mode:'published',attemptId:ids[0]};
  };
  await run(t);
  assert.equal(new Set(ids).size,2);
  assert.deepEqual(t.results[0].tries.map(r=>r.attemptId),ids);
  assert.equal(t.results[0].state,'unknown');
  assert.equal(clicks.length,1);denyNew(p,p.accountIds[0]);
});
test('unfinished history write prevents clicks without overwriting the other writer',async()=>{
  const p=reset(),t=create(p),tmp=path.join(root,'image-delivery-history.json.tmp');
  fs.writeFileSync(tmp,'incomplete',{flag:'wx'});
  try {
    await run(t);
    assert.equal(fs.readFileSync(tmp,'utf8'),'incomplete');
    assert.equal(calls.length,0);
    assert.equal(t.results.some(r=>r.ok),false);
  } finally {fs.unlinkSync(tmp)}
});
test('a unique fresh work remains verifiable, older read cannot downgrade it',async()=>{
  const p=reset(),a=p.accountIds[0],t=create(p,[a]);
  await run(t);
  const scrape=require(appMain+'/scrape'),original=scrape.fetchWorks,gate=latch();
  const check=()=>api['verify.review.act']({action:'recheck',taskId:t.id,accountId:a});
  try {
    scrape.fetchWorks=()=>gate.promise;
    const older=check();
    scrape.fetchWorks=async()=>({fresh:[{title:db.drafts[0].title,url:'https://www.douyin.com/note/1234567891234',visibility:'public',time:t.finishedAt}]});
    assert.equal((await check()).result.state,'online');
    gate.finish({fresh:[]});assert.equal((await older).ok,false);
    store.reload();assert.equal(db.tasks[0].results[0].verify.state,'online');
  }finally{scrape.fetchWorks=original}
});
test('preexisting manual decision survives forced verification',async()=>{
  const p=reset(),t=create(p,[p.accountIds[0]]);
  await run(t);
  await api['verify.review.act']({action:'confirm-missing',taskId:t.id,accountId:p.accountIds[0]});
  const scrape=require(appMain+'/scrape'),original=scrape.fetchWorks;
  let checked=0;
  try{
    scrape.fetchWorks=async()=>{checked++;return {fresh:[]}};
    await api['verify.runNow']({force:true});
    assert.equal(checked,0);assert.equal(t.results[0].verify.state,'confirmed-missing');
  }finally{scrape.fetchWorks=original}
});

(async()=>{
  for(const [label,fn] of tests){
    try{await fn();console.log('PASS',label)}
    catch(e){process.exitCode=1;console.error('FAIL',label,e.message,e.stack.split('\n').find(l=>l.includes('core-delivery.cjs')))}
  }
})()
