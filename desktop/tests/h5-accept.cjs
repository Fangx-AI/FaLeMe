'use strict';
// node tests/h5-accept.cjs. REVIEWAPP selects a packaged or source app directory.
// No UI, scheduler execution or browser. All queue decisions belong to the real RPCs.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const app = path.resolve(process.env.REVIEWAPP || path.join(__dirname,'../app'));
const load = name => require(path.join(app,'main',name));
let external = 0;
const deny = () => { external++; throw Error('offline'); };
for (const k of ['spawn','exec','execFile','fork','spawnSync','execSync','execFileSync'])
  require('node:child_process')[k] = deny;
require('node:net').Socket.prototype.connect = deny;
require('node:net').Server.prototype.listen = deny;
require('node:dgram').createSocket = deny;
global.fetch = deny;

const images = [
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='
].map(v=>Buffer.from(v,'base64'));
const future = min => new Date(Date.now()+min*60000).toISOString();
const directions = [
  {ids:['dy','red'],title:'新茶冲泡',body:'先温杯再注水',tags:'茶园 春天'},
  {ids:['red','dy'],title:'单车保养',body:'清洁链条再上油',tags:'骑行,保养'}
];
const rows = ['normal','race','switch','uid','nickname','order','automatic','photo','reverse','reschedule',
  'title','body','tags','restart','cancel','expired','missing-id','missing-flag','reuse-after-change'];
let failed = 0, passed = 0, legacy;
class CheckFailure extends Error {}
const expected = (condition,label) => { if (!condition) throw new CheckFailure(label); };
function boot(root) {
  Object.assign(process.env,{APPDATA:root,LOCALAPPDATA:root,DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_DATA_DIR:root,
    DOUYA_TEST_NO_LISTEN:'1',DOUYA_NO_OPEN:'1'});
  for (const file of Object.keys(require.cache))
    if (file.startsWith(app+path.sep)) delete require.cache[file];
  const store = load('store');
  assert.equal(store.DATA_DIR,root);
  const signals = ['SIGINT','exit'];
  const before = signals.map(s=>process.listeners(s));
  const server = load('server');
  signals.forEach((s,i)=>{
    for(const fn of process.listeners(s)) if(!before[i].includes(fn)) process.off(s,fn);
  });
  assert.equal(server.server.listening,false);
  return {store,api:server.api};
}
function checkSecret(root,token) {
  if (!token) return;
  for (const rel of fs.readdirSync(root,{recursive:true})) {
    const file = path.join(root,rel);
    if(fs.statSync(file).isFile()) expected(!fs.readFileSync(file).includes(token),'credential persisted');
  }
}
async function scenario(root,dir,name) {
  let {store,api} = boot(root);
  const old = typeof api['tasks.previewImage']!=='function';
  legacy ??= old;
  expected(old===legacy,'RPC changed during run');
  const call = async (route,input) => api[route](structuredClone(input));
  const {ids,title,body,tags} = dir;
  const members = ['dy','red'].flatMap((id,i)=>[id,id+'2'].map(slot=>({
    id:slot,platform:i?'xhs':'douyin',platformUid:'offline-'+slot,loginState:'ok',
    name:i?'松林手记':'青石山房',loginNickname:i?'松林手记':'青石山房'
  })));
  store.db.accounts = structuredClone(members);
  const auto = name==='normal';
  await call('settings.set',{autoClick:auto,pubMinGapSec:0,pubPlatformPerMin:0});
  const media = images.map((_,i)=>{
    const file=path.join(store.UPLOAD_DIR,'photo'+(2-i)+'.png');
    fs.writeFileSync(file,images[ids[0]==='dy'?i:1-i]);
    fs.utimesSync(file,1700000000,1700000000);
    return file;
  });
  const draft={kind:'image',title,body,tags,media};
  const accountIds=name==='automatic'?['dy']:[...ids];
  const scheduledAt=ids[0]==='dy'?null:future(60);
  const input={draft,accountIds,scheduledAt};
  const accounts=structuredClone(store.db.accounts);
  let credential;
  if (!old) {
    const start=Date.now();
    const p=await call('tasks.previewImage',input);
    credential=p.confirmationId;
    expected(typeof credential==='string' && !!credential,'missing credential');
    const expiry=typeof p.expiresAt==='number'?p.expiresAt:Date.parse(p.expiresAt);
    expected(expiry>=start+299000 && expiry<=Date.now()+301000,'invalid lifetime');
    assert.deepEqual(p.accounts.map(({id,name,platform})=>[id,name,platform]),accountIds.map(id=>{
      const a=members.find(x=>x.id===id);
      return [id,a.name,a.platform];
    }));
    assert.equal(p.manualOnly,true); // both directions include XHS; single DY starts manual
    assert.equal(p.scheduledAt,scheduledAt);
    assert.deepEqual(store.db.accounts,accounts);
    assert.equal(store.db.tasks.length+store.db.drafts.length,0);
    checkSecret(root,credential);
  }
  const saved=await call('drafts.save',{draft});
  const request={draftId:saved.id,accountIds:[...accountIds],scheduledAt,risk:null,precheck:null};
  // Before previewImage existed submitDraftOnce called tasks.create with exactly the above fields.
  if(!old) Object.assign(request,{fromImagePreview:true,confirmationId:credential});
  const initial=structuredClone(request);
  const a=store.db.accounts.find(x=>x.id===ids[0]);
  switch(name) {
    case 'switch': request.accountIds[0]+='2'; break;
    case 'uid': a.platformUid='offline-rebound';store.save(true);break;
    case 'nickname': a.loginNickname='长桥小院';store.save(true);break;
    case 'order': request.accountIds.reverse();break;
    case 'automatic': await call('settings.set',{autoClick:true});break;
    case 'photo': {
      const before=fs.statSync(media[0]);
      const bytes=fs.readFileSync(media[0]);
      fs.copyFileSync(media[1],media[0]);
      fs.utimesSync(media[0],before.atime,before.mtime);
      const after=fs.statSync(media[0]);
      assert.equal(before.size,after.size);
      assert.equal(before.mtimeMs,after.mtimeMs);
      assert.notDeepEqual(bytes,fs.readFileSync(media[0]));
      break;
    }
    case 'reverse': case 'title': case 'body': case 'tags': {
      const next=structuredClone(draft);
      if(name==='reverse') next.media.reverse(); else next[name]+=' 新版';
      const changed=await call('drafts.save',{draft:{...next,id:saved.id}});
      assert.equal(changed.id,saved.id);
      break;
    }
    case 'reschedule': case 'reuse-after-change': request.scheduledAt=future(120);break;
    case 'restart': {
      const prior=store.db;
      ({store,api}=boot(root));
      assert.notEqual(prior,store.db);
      assert.equal(store.db.drafts[0].id,saved.id);
      break;
    }
    case 'cancel':
      for(let i=0;i<2;i++) expected((await call('tasks.cancelImagePreview',{confirmationId:credential})).ok===true,'cancel');
      break;
    case 'missing-id': request.fromImagePreview=true;delete request.confirmationId;break;
    case 'missing-flag': delete request.fromImagePreview;break;
  }
  const queue=()=>call('tasks.create',request);
  const originalDate=global.Date;
  if(name==='expired'){
    const t=Date.now()+301000;
    global.Date=class extends originalDate {
      constructor(...args){super(...(args.length?args:[t]));}
      static now(){return t;}
    };
  }
  let outcomes;
  try {
    outcomes=await Promise.allSettled(name==='race'?[queue(),queue()]:[queue()]);
  } finally {global.Date=originalDate;}
  const okay=name==='normal'||name==='race';
  const accepted=outcomes.filter(o=>o.status==='fulfilled');
  const rejected=outcomes.filter(o=>o.status==='rejected');
  const count=store.db.tasks.length;
  store.reload();
  assert.equal(store.db.tasks.length,count);
  checkSecret(root,credential);
  if(name==='race') console.log('concurrent',ids[0],'accepted='+accepted.length,'rows='+count);
  if(old && count && !okay) {
    const t=store.db.tasks[0];
    console.log('BASELINE admitted',ids[0],name,'targets='+t.accountIds.join(','),'manual='+t.manualOnly,
      'schedule='+(t.scheduledAt?'future':'now'),'rows='+count);
  }
  expected(accepted.length===Number(okay) && count===Number(okay),'unexpected admission');
  for(const result of rejected) expected(/重新核对/.test(result.reason?.message),'missing recheck prompt');
  if(okay) {
    const t=store.db.tasks[0];
    const persisted=store.db.drafts.find(row=>row.id===saved.id);
    assert.deepEqual([persisted.title,persisted.body,persisted.media.map(m=>m.path)],[title,body,media]);
    assert.deepEqual([t.draftId,t.accountIds,t.scheduledAt,t.manualOnly,t.status],[saved.id,ids,scheduledAt,true,'pending']);
    if(!old) {
      // Remove the ordinary duplicate blocker before trying the same confirmation again.
      await call('tasks.cancel',{id:t.id});
      assert.equal(store.db.tasks[0].status,'cancelled');
      await assert.rejects(queue(),/重新核对/);
    }
  } else if(name==='reuse-after-change') {
    await assert.rejects(call('tasks.create',initial),/重新核对/);
  }
  store.reload();
  assert.equal(store.db.tasks.length,Number(okay));
  checkSecret(root,credential);
}

(async()=>{
  console.log('app',require(path.join(app,'package.json')).version);
  for(const dir of directions) for(const name of rows) {
    if(legacy && ['cancel','expired','missing-flag','reuse-after-change'].includes(name)) continue;
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'h5-qa-'));
    try {
      await scenario(root,dir,name);
      passed++;
      console.log('PASS',dir.ids[0],name);
    } catch(err) {
      failed++;
      // Never print requests, credentials, exception values or paths.
      const line=String(err.stack).match(/h5-accept\.cjs:(\d+):/);
      console.error('FAIL',dir.ids[0],name,err instanceof CheckFailure?err.message:'line '+(line?.[1]||'external'));
    } finally {fs.rmSync(root,{recursive:true,force:true});}
  }
  console.log({passed,failed,external,preview:!legacy});
  if(legacy||failed||external)process.exitCode=1;
})().catch(()=>{console.error('FAIL harness');process.exitCode=1;});
