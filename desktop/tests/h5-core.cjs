'use strict';
// Temporary local library. Exercise real handlers without a listener, browser or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const app=path.resolve(process.env.REVIEWAPP || path.join(__dirname,'../app'));
const root=fs.mkdtempSync(path.join(__dirname,'h5-'));
process.once('exit',()=>fs.rmSync(root,{recursive:true,force:true}));
Object.assign(process.env,{LOCALAPPDATA:root,APPDATA:root,DOUYA_DATA_DIR:root,DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_TEST_NO_LISTEN:'1',DOUYA_NO_OPEN:'1'});
const deny=()=>{throw Error('offline')};
for(const name of ['exec','spawn','execFile','fork','spawnSync','execSync','execFileSync'])require('node:child_process')[name]=deny;
require('node:net').Socket.prototype.connect=require('node:net').Server.prototype.listen=global.fetch=deny;
const main=name=>path.join(app,'main',name);
function stub(name,exports) {
  const filename=require.resolve(main(name));
  require.cache[filename]={filename,id:filename,loaded:true,exports};
}
stub('publisher',{publishOne:deny});
stub('chrome',{profileDirFor:()=>root,findChrome:()=>''});
const store=require(main('store')),db=store.db;
assert.equal(store.DATA_DIR,root);
const {api,server}=require(main('server'));
assert.equal(server.listening,false);
const preview=p=>api['tasks.previewImage'](p);
const cancel=p=>api['tasks.cancelImagePreview'](p);
const create=p=>api['tasks.create'](p);
let seq=0;
function reset() {
  const n=++seq;
  db.tasks=[];db.drafts=[];
  db.accounts=['douyin','xhs','douyin'].map((platform,i)=>({
    id:'slot'+n+'-'+i,platform,name:['河边书房','春日骑行','雨后街角'][i]+n,loginNickname:'频道'+i,platformUid:'uid'+n+'-'+i,loginState:'ok'
  }));
  Object.assign(db.settings,{autoClick:true,pubMinGapSec:0,pubPlatformPerMin:0,xhsPublishing:{}});
  const media=['a','b'].map(v=>{
    const file=path.join(root,v+'.png');
    fs.writeFileSync(file,'image-'+v+n);
    fs.utimesSync(file,1700000000,1700000000);
    return file;
  });
  const draft={kind:'image',title:'春日'+n,body:'正文 '+n,tags:'城市，骑行',media};
  store.save(true);
  return {draft,accountIds:db.accounts.slice(0,2).reverse().map(a=>a.id),scheduledAt:null};
}
function save(input,confirmationId) {
  const draft=api['drafts.save']({draft:input.draft});
  return {draftId:draft.id,accountIds:input.accountIds,scheduledAt:input.scheduledAt,confirmationId,fromImagePreview:true};
}
function reject(p) {
  assert.throws(()=>create(p),/重新核对/);
  assert.equal(db.tasks.length,0);
}
function test(label,f) {
  try {f();console.log('PASS',label)}
  catch(e){process.exitCode=1;console.error('FAIL',label,e.code||e.name,e.message.includes('is not a function')?'RPC missing':'assertion failed')}
}
test('unknown confirmation rejected',()=>reject(save(reset(),'not-issued')));
test('preview exists and cancellation leaves no task',()=>{
  const input=reset(),before=JSON.stringify(db),out=preview(input);
  assert.equal(JSON.stringify(db),before);
  assert.deepEqual(cancel({confirmationId:out.confirmationId}),{ok:true});
  assert.deepEqual(cancel({confirmationId:out.confirmationId}),{ok:true});
  reject(save(input,out.confirmationId));
});
if(!api['tasks.previewImage'])process.exit(1);
test('ordered preview, retained manual mode, one task and no persisted credential',()=>{
  const input=reset(),before=Date.now(),out=preview(input);
  assert.equal(out.manualOnly,true);
  assert.deepEqual(out.accounts,input.accountIds.map(id=>{
    const {name,platform}=db.accounts.find(a=>a.id===id);return {id,name,platform};
  }));
  assert.ok(Date.parse(out.expiresAt)>=before+300000 && Date.parse(out.expiresAt)<=Date.now()+300000);
  assert.equal(out.scheduledAt,null);
  const p=save(input,out.confirmationId);
  p.risk={score:3};p.precheck={ok:true};
  const task=create(p);
  assert.equal(task.manualOnly,true);assert.deepEqual(task.accountIds,input.accountIds);
  assert.deepEqual(task.risk,p.risk);assert.deepEqual(task.precheck,p.precheck);
  assert.throws(()=>create(p),/重新核对/);
  assert.equal(db.tasks.length,1);store.reload();assert.equal(db.tasks.length,1);
  for(const file of fs.readdirSync(root,{withFileTypes:true}).filter(f=>f.isFile())){
    assert.ok(!fs.readFileSync(path.join(root,file.name)).includes(out.confirmationId));
  }
});
test('automatic single account, timed task',()=>{
  const p=reset();p.accountIds=[db.accounts[0].id];
  p.scheduledAt=new Date(Date.now()+3600000).toISOString();
  const r=preview(p);
  assert.equal(r.manualOnly,false);assert.equal(r.scheduledAt,p.scheduledAt);
  const t=create(save(p,r.confirmationId));
  assert.equal(t.manualOnly,false);assert.equal(t.scheduledAt,p.scheduledAt);
});
for(const [label,change] of [
  ['name',()=>db.accounts[0].name+='新'],
  ['UID',()=>db.accounts[1].platformUid+='new'],
  ['nickname',()=>db.accounts[0].loginNickname+='new'],
  ['platform',()=>db.accounts[1].platform='douyin'],
  ['identity mismatch',()=>db.accounts[1].identityMismatch=true],
  ['unverified',()=>db.accounts[1].identityUnverified=true],
  ['provisional',()=>db.accounts[1].provisional=true],
  ['offline',()=>db.accounts[0].loginState='expired'],
  ['paused',()=>db.accounts[0].pauseUntil=new Date(Date.now()+60000).toISOString()],
  ['unhealthy',()=>db.accounts[0].health={ok:false}],
  ['account order',p=>p.accountIds.reverse()],
  ['different target',p=>p.accountIds[1]=db.accounts[2].id],
  ['title',()=>db.drafts[0].title+='改'],
  ['body',()=>db.drafts[0].body+='改'],
  ['tags',()=>db.drafts[0].tags.reverse()],
  ['media order',()=>db.drafts[0].media.reverse()],
  ['media missing',()=>fs.unlinkSync(db.drafts[0].media[0].path)],
  ['same path size mtime',()=>{
    const file=db.drafts[0].media[0].path,st=fs.statSync(file);
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('-a','-c'));
    fs.utimesSync(file,st.atime,st.mtime);
    const now=fs.statSync(file);assert.equal(st.size,now.size);assert.equal(st.mtimeMs,now.mtimeMs);
  }],
  ['kind',()=>db.drafts[0].kind='video'],
  ['schedule',p=>p.scheduledAt=new Date(Date.now()+600000).toISOString()],
  ['auto setting, even if XHS stays manual',()=>db.settings.autoClick=false],
  ['XHS options',()=>{const a=db.accounts[1];db.settings.xhsPublishing[a.id]={name:a.name,ai:true}}],
  ['missing origin flag',p=>delete p.fromImagePreview],
  ['false origin flag',p=>p.fromImagePreview=false],
  ['missing ID',p=>delete p.confirmationId],
  ['metadata leak',p=>p.risk={id:p.confirmationId}]
])test('refuse '+label,()=>{
  const input=reset(),out=preview(input),p=save(input,out.confirmationId);
  change(p);reject(p);
});
test('invalidated confirmation stays consumed after reverting the edit',()=>{
  const input=reset(),p=save(input,preview(input).confirmationId);
  db.settings.autoClick=false;reject(p);db.settings.autoClick=true;reject(p);
});
test('expiry at five minutes',()=>{
  const input=reset(),out=preview(input),p=save(input,out.confirmationId),now=Date.now;
  try{Date.now=()=>Date.parse(out.expiresAt);reject(p)}finally{Date.now=now}
});
test('rejected paths before any filesystem access to external media',()=>{
  const input=reset(),stat=fs.lstatSync,open=fs.openSync;
  let touched=false;
  try {
    fs.lstatSync=fs.openSync=()=>{touched=true;throw Error('blocked')};
    for(const file of ['//offline.invalid/picture.png','https://offline.invalid/picture.png','\\\\offline.invalid\\a.png','relative.png']){
      input.draft.media=[file];assert.throws(()=>preview(input),/重新核对/);
    }
    assert.equal(touched,false);
  }finally{fs.lstatSync=stat;fs.openSync=open}
});
test('old internal caller remains unchanged',()=>{
  const p=save(reset());delete p.confirmationId;delete p.fromImagePreview;
  assert.equal(create(p).status,'pending');
});
test('manual to automatic switch cannot reuse preview',()=>{
  const input=reset();input.accountIds=[db.accounts[0].id];db.settings.autoClick=false;
  const out=preview(input);assert.equal(out.manualOnly,true);
  const p=save(input,out.confirmationId);
  db.settings.autoClick=true;reject(p);
});
test('no UID is allowed without inventing one, changed nickname invalidates',()=>{
  const input=reset();delete db.accounts[0].platformUid;
  const p=save(input,preview(input).confirmationId);
  assert.equal(db.accounts[0].platformUid,undefined);db.accounts[0].loginNickname+='x';reject(p);
});
test('duplicate slot and duplicate platform UID rejected before preview',()=>{
  const input=reset();
  input.accountIds=[db.accounts[0].id,db.accounts[0].id];
  assert.throws(()=>preview(input),/重新核对/);
  db.accounts[2].platformUid=db.accounts[0].platformUid;
  input.accountIds[1]=db.accounts[2].id;
  assert.throws(()=>preview(input),/重新核对/);
});
test('a second valid preview does not bypass existing duplicate prevention',()=>{
  const input=reset(),first=preview(input),second=preview(input);
  const p=save(input,first.confirmationId);
  create(p);
  assert.throws(()=>create({...p,confirmationId:second.confirmationId}),/重新核对.*避免重复提交/);
  assert.equal(db.tasks.length,1);
});
test('latest queue binding catches image substitution just before reading',()=>{
  const input=reset(),p=save(input,preview(input).confirmationId);
  const open=fs.openSync,file=input.draft.media[0];let changed=false;
  try{
    fs.openSync=(name,...args)=>{
      if(name===file&&!changed){changed=true;fs.writeFileSync(file,'changed bytes')}
      return open(name,...args);
    };
    reject(p);assert.equal(changed,true);
  }finally{fs.openSync=open}
});
test('preview account output cannot mutate the library',()=>{
  const input=reset(),out=preview(input),a=db.accounts[1],name=a.name;
  out.accounts[0].name='改名';assert.equal(a.name,name);cancel(out);
});
