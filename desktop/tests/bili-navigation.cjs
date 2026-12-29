'use strict';
// Virtual profile and isolated database. Disable networking before loading the server.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(__dirname,'nav-case-'));
process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));
Object.assign(process.env,{LOCALAPPDATA:dir,APPDATA:dir,DOUYA_DATA_DIR:dir,DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_TEST_NO_LISTEN:'1',DOUYA_NO_OPEN:'1',NO_PROXY:'*'});
let attempts=0;
function deny(){attempts++;throw Error('offline only')}
for(const key of ['exec','execFile','fork','spawn','execSync','execFileSync','spawnSync'])require('node:child_process')[key]=deny;
require('node:net').Server.prototype.listen=require('node:net').Socket.prototype.connect=global.fetch=deny;
const load=name=>require('../app/main/'+name);
const store=load('store');assert.equal(store.DATA_DIR,dir);
load('publisher').openLogin=load('publisher').checkLogin=deny;
const srv=load('server'),api=srv.api,db=store.db;
assert.equal(srv.server.listening,false);
const id='synthetic-nav',home='https://member.bilibili.com/platform/home';
const profile={name:'虚构林间书坊',platformUid:'101234',uidPlatform:'bili',confident:true,creatorPage:home};
const seed=(changes={})=>{
 db.accounts=[{id,platform:'bili',name:'主站',loginState:'ok',...changes},
  {id:'elsewhere',platform:'xhs',name:'虚构茶馆',loginState:'ok'}];
 store.save(true);return db.accounts[0];
};
const state=()=>JSON.stringify([db.accounts,JSON.parse(fs.readFileSync(store.DB_FILE,'utf8')).accounts]);
const listed=()=>api['accounts.list']().some(a=>a.id===id);
let checks=0,failed=[];
async function test(label,fn){
 checks++;try{await fn()}catch(e){failed.push([label,e.message.slice(0,100)])}
}
function bridge(events){
 const code=fs.readFileSync(require.resolve('../app/main/electron-main'),'utf8');
 function slice(a,b){const i=code.indexOf(a),j=code.indexOf(b,i+1);assert(i>=0&&j>i);return code.slice(i,j)}
 return vm.runInNewContext([
  slice('function partitionFor(id)','function readVisibleName(wc)'),
  slice('function persistEmbedProfile(id, profile','const profilePokeAt'),
  slice('function hostOf(url)','function pathOf(url)'),'emitEmbedUrl'
 ].join('\n'),{URL,require:load,srvEarly:srv,setTimeout:(f,n)=>setTimeout(f,n).unref(),
  embedWin:{isDestroyed:()=>false,webContents:{send:(_,p)=>events.push(p)}}});
}
(async()=>{
 await test('creator tab callback preserves the same saved row',async()=>{
  const a=seed(),before=state(),events=[];
  assert.ok(listed());
  bridge(events)(id,{__fmAccountTab:true,isDestroyed:()=>false,getURL:()=>home,
    mainFrame:{executeJavaScript:async()=>({...profile,visibleName:true})}});
  await new Promise(setImmediate);
  const event=events.at(-1);
  console.log('callback',{events:events.length,loggedIn:event?.loggedIn,mismatch:event?.identityMismatch,state:a.loginState,listed:listed()});
  assert.ok(events.length>=2);assert.equal(event.loggedIn,false);assert.equal(event.identityMismatch,false);
  assert.ok(listed());assert.equal(state(),before);
 });
 for(const name of ['主站',profile.name])for(const recovery of [true,false]){
  await test('unbound label '+name+' '+recovery,()=>{
   seed();const before=state();
   const x=srv.embedLoginResult(id,{...profile,name},recovery);
   assert.equal(x.ok,false);assert.ok(!x.identityMismatch);assert.equal(state(),before);
   assert.ok(listed());
  });
 }
 for(const change of [{identityMismatch:true,loginState:'unknown'},{identityUnverified:true},
   {loginRequired:true,loginState:'expired'},{loginState:'unknown'}]){
  await test('no recovery '+JSON.stringify(change),()=>{
   seed(change);const before=state();
   assert.equal(srv.embedLoginResult(id,{...profile,name:'主站'},true).ok,false);
   srv.markEmbedLoggedIn(id);assert.equal(api['accounts.finishLogin']({id,name:'主站'}).ok,false);
   assert.equal(state(),before);
  });
 }
 for(const changes of [{loginNickname:'虚构他人'},{uid:'9821'},{platformUid:'9821'},{name:'其他原名'}]){
  await test('real mismatch '+JSON.stringify(changes),()=>{
   const a=seed(changes);
   assert.equal(srv.embedLoginResult(id,profile,false).identityMismatch,true);
   assert.equal(a.loginState,'unknown');assert.equal(listed(),false);
  });
 }
 await test('existing ID conflict requires original ID and recovery',()=>{
  const a=seed({platformUid:'9821'});
  srv.embedLoginResult(id,profile,false);
  assert.equal(srv.embedLoginResult(id,{...profile,platformUid:'9821'},false).ok,false);
  assert.ok(a.identityMismatch);
  assert.equal(srv.embedLoginResult(id,{...profile,platformUid:'9821'},true).ok,true);
  assert.ok(!a.identityMismatch);
 });
 await test('navigation does not become a new nickname',()=>{
  seed();const before=state();srv.rememberEmbedName(id,'主站');
  assert.equal(state(),before);
 });
 await test('renderer ignores stale confirmation on unbound navigation',()=>{
  const account=seed(),before=state(),stateUI={accounts:[account]};
  const src=fs.readFileSync(require.resolve('../app/ui/app.js'),'utf8'),i=src.indexOf('function applyEmbedPayload(p)');
  const apply=vm.runInNewContext(src.slice(i,src.indexOf('  if (useEmbed())',i))+'\napplyEmbedPayload',
    {state:stateUI,stablePersonalName:()=>true,personalFrom:v=>v,isUiNick:()=>false,isPlaceholderName:()=>false,isGreetingName:()=>false,
     toast:()=>assert.fail('unexpected mismatch warning'),refresh:()=>assert.fail('tab refresh')});
  apply({id,loggedIn:true,nickname:profile.name,loginNickname:profile.name});
  assert.equal(state(),before);assert.ok(!stateUI.lastIdentityWarning);
 });
 await test('legacy conflict only exposes guidance, never a login or a read',async()=>{
  seed({identityMismatch:true,loginState:'unknown'});const before=state();
  const center=load('center').api;
  const row=center['center.mine']().accounts.find(x=>x.id===id);
  assert.ok(row.legacyConflict);assert.equal(row.manualPreview,false);assert.equal(row.checkBiliOnce,false);
  const request={id,uid:'123456',confirmed:true};
  assert.equal((await center['center.checkBiliOnce'](request)).ok,false);
  assert.equal((await center['center.ownerPreview']({id,platform:'bili'})).ok,false);
  assert.equal((await center['center.biliPreview']({id})).ok,false);
  assert.equal(srv.embedLoginResult(id,profile,true).ok,false);
  assert.equal(state(),before);
 });
 await test('legacy login markers cannot be written by late updates',async()=>{
  seed({loginState:'unknown'});const before=state();
  await api['accounts.update']({id,name:profile.name,loginState:'ok'});
  assert.equal(state(),before);
  for(const name of ['accounts.login','accounts.check'])assert.equal((await api[name]({id})).ok,false);
  assert.equal(state(),before);
 });
 await test('legacy and custom name are not interchangeable',()=>{
  seed({name:'虚构原昵称'});
  assert.ok(srv.embedLoginResult(id,{...profile,name:'主站'},false).identityMismatch);
 });
 await test('a fingerprint cannot be recovered by matching a navigation label',()=>{
  seed({identityMismatch:true,loginState:'unknown',biliReadIdentity:'synthetic-marker'});
  const before=state();
  assert.equal(srv.embedLoginResult(id,{...profile,name:'主站'},true).ok,false);
  assert.equal(state(),before);
 });
 await test('original eligible label still needs one-time confirmation',async()=>{
  seed();const before=state(),center=load('center').api;
  const row=center['center.mine']().accounts.find(x=>x.id===id);
  assert.ok(!row.legacyConflict);assert.equal(row.checkBiliOnce,true);assert.equal(row.manualPreview,false);
  assert.equal((await center['center.checkBiliOnce']({id,uid:'123456',confirmed:false})).ok,false);
  assert.equal(state(),before);
 });
 assert.equal(attempts,0);
 console.log({checks,failed,attempts});if(failed.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
