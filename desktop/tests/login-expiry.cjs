'use strict';
// Offline regression. Real server, store and patrol. No Electron, profiles or network.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const main = path.resolve(process.env.REVIEWAPP || path.join(__dirname,'../app'), 'main');
const dir = fs.mkdtempSync(path.join(__dirname,'login-expiry-'));
process.on('exit', () => fs.rmSync(dir,{recursive:true,force:true}));
Object.assign(process.env,{
  LOCALAPPDATA:dir, APPDATA:dir, DOUYA_DATA_DIR:dir, DOUYA_ALLOW_DIR_OVERRIDE:'1',
  DOUYA_TEST_NO_LISTEN:'1', DOUYA_NO_OPEN:'1', NO_PROXY:'*'
});
let external = 0;
const offline = () => { external++; throw Error('Unexpected network or process'); };
for (const k of ['exec','execFile','fork','spawn','execSync','execFileSync','spawnSync'])
  require('node:child_process')[k] = offline;
require('node:net').Server.prototype.listen = require('node:net').Socket.prototype.connect = global.fetch = offline;
const mod = file => require(path.join(main,file));
const store = mod('store');
assert.equal(store.DATA_DIR,dir);
const {db} = store;
const publisher = mod('publisher');
let probes = 0;
publisher.checkLogin = publisher.openLogin = async () => { probes++; return {ok:true}; };
const srv = mod('server'), {api} = srv;
assert.equal(srv.server.listening,false);
const at = '2020-01-01T00:00:00.000Z';
const id = 'shop', nick = '沿岸书坊', url = 'https://mp.163.com/login.html?url=https%3A%2F%2Fmp.163.com%2Fsubscribe_v4%2Findex.html';
const account = {id,platform:'netease',name:'本地书店',loginNickname:nick,groups:['读书'],loginState:'ok',lastLoginAt:at,health:{ok:true}};
db.accounts = [account,{id:'tea',name:'山间茶社',platform:'netease',loginState:'ok',groups:['小店']},
  {id:'other',name:'海边民宿',platform:'om',loginState:'ok'}];
store.save(true);
const persisted = () => JSON.parse(fs.readFileSync(store.DB_FILE,'utf8')).accounts;
const originals = persisted();
const note = (key,location) => srv.noteLoginPage?.(key,location) ?? false;
const visible = () => api['accounts.list']().find(a=>a.id===id);
async function check() {
  for (const location of ['about:blank','https://mp.163.com/subscribe_v4/index.html?url=/login.html',
    'https://mp.163.com/login.html/extra','https://mp.163.com:9999/login.html','http://mp.163.com/login.html',
    'https://mp.163.com.invalid/login.html','https://name@mp.163.com/login.html','']) {
    assert.equal(note(id,location),false);
  }
  for (const key of ['missing','other',api['accounts.add']({name:'临时店铺',platform:'netease'}).id])
    assert.equal(note(key,url),false);
  assert.deepEqual(persisted(),originals);
  const priorCheck = api['accounts.check']({id});
  const priorLogin = api['accounts.login']({id});
  const priorPatrol = mod('auto').checkOne(account);
  const priorPrecheck = mod('precheck').run({accountIds:[id]});
  const observed = note(id,url);
  const results = await Promise.all([priorCheck,priorPatrol,priorPrecheck,priorLogin]);
  assert.equal(results[0].ok,false,'stale account check still returns logged in after NetEase login page');
  assert.equal(results[1].ok,false,'stale patrol must not negate a login page');
  assert.equal(results[2].rows[0].ok,false,'late precheck must block');
  assert.equal(results[3].ok,false,'an earlier browser login cannot restore the account tab');
  assert.equal(observed,true);
  assert.equal(note(id,url),true);
  assert.equal(api.noteLoginPage,undefined);
  assert.equal(account.lastLoginAt,at);
  assert.equal(account.health.ok,false);
  assert.equal(persisted()[0].loginRequired,true);
  assert(!fs.readFileSync(store.DB_FILE,'utf8').includes('login.html'),'login redirects must not be stored');
  assert.deepEqual(persisted().slice(1),originals.slice(1));
  // Read the saved rows again so a transient in-memory marker cannot pass.
  db.accounts = persisted();
  const saved = db.accounts[0];
  assert.equal(visible().loginState,'expired');
  assert.deepEqual(visible().groups,['读书']);
  assert.equal(api['accounts.abandon']({id}).kept,true);
  assert(!srv.accountsForEmbedRecover().some(a=>a.id===id));
  assert(!srv.markEmbedLoggedIn(id));
  assert(!srv.rememberEmbedName(id,nick));
  assert(!srv.embedLoginResult(id,{name:nick},true).ok);
  assert(!srv.embedLoginResult(id,{name:nick,uidPlatform:'om'},true).ok);
  assert(!api['accounts.finishLogin']({id,name:nick,uidPlatform:'netease'}).ok);
  api['accounts.update']({id,loginState:'ok',loginRequired:false});
  assert.equal(saved.loginState,'expired');
  probes=0;
  const result=await api['accounts.check']({id});
  assert(!result.ok && result.loginRequired);
  assert(!(await api['accounts.login']({id})).ok);
  assert(!(await mod('auto').checkOne(saved)).ok);
  assert(!(await mod('precheck').run({accountIds:[id],checkLogin:false})).rows[0].ok);
  assert.equal(probes,0);
  assert(!api['accounts.health']({accountIds:[id]}).items[0].ready);
  assert(!api['health.list']().items.find(a=>a.id===id).health.ok);
  // A cookie and an existing legacy browser directory cannot restore the session.
  fs.mkdirSync(path.join(store.PROFILE_DIR,'acct-'+id),{recursive:true});
  const live=mod('live');
  live.windows.set(id,{page:{cookies:async()=>[{name:'NTES_SESS'}],url:()=>mod('netease-identity').HOME}});
  const probe = await live.inspectAccountLogin(id);
  live.windows.delete(id);
  assert(!probe.saved && !probe.hit.length && saved.loginRequired);
  const identity = name => mod('netease-identity').read({isDestroyed:()=>false,getURL:()=>mod('netease-identity').HOME,
    executeJavaScript:async()=>({name,confident:true})});
  const correct=await identity(nick);
  assert(srv.embedLoginResult(id,correct,false).ok);
  assert(!visible().loginRequired && visible().loginState==='ok');
  assert.equal(persisted()[0].health.ok,true);
  assert(!persisted()[0].loginRequired);
  assert.equal(visible().name,'本地书店');
  // A different creator cannot overwrite this account. Re-verification still requires the original one.
  assert(note(id,url));
  assert(!srv.embedLoginResult(id,await identity('别家书坊'),true).ok);
  assert(saved.loginRequired && saved.identityMismatch);
  assert(visible().identityMismatch && visible().loginState==='expired');
  assert(!srv.embedLoginResult(id,correct,false).ok);
  assert(srv.embedLoginResult(id,correct,true).ok);
  assert(!saved.loginRequired && !saved.identityMismatch && saved.loginState==='ok');
  assert.deepEqual(saved.groups,['读书']);
  // Drive the real navigation callback. A timer on the old login page must
  // not invalidate a subsequent confirmed login in the same partition.
  const code = fs.readFileSync(path.join(main,'electron-main.js'),'utf8');
  const slice=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b,code.indexOf(a)));
  const events=[];
  const emit=require('node:vm').runInNewContext([
    slice('function partitionFor(id)','const PROFILE_SCRIPT'),
    slice('function persistEmbedProfile(id, profile','const profilePokeAt'),
    'emitEmbedUrl'
  ].join('\n'),{
    URL, srvEarly:srv, embedWin:{isDestroyed:()=>false,webContents:{send:(_,p)=>events.push(p)}},
    readVisibleProfile:async()=>correct
  });
  const home=mod('netease-identity').HOME;
  const tab={isDestroyed:()=>false,__fmAccountTab:true,getURL:()=>url};
  const pop={isDestroyed:()=>false,__fmLoginSource:id,__fmLoginActive:true,getURL:()=>url};
  emit(id,pop);
  assert(!visible().loginRequired && events.at(-1).loginLayer);
  emit(id,tab);
  assert(visible().loginRequired && events.at(-1).loginRequired);
  pop.getURL=()=>home;
  emit(id,pop);
  await new Promise(setImmediate);
  assert(events.at(-1).loggedIn && !visible().loginRequired);
  emit(id,tab);
  assert(!visible().loginRequired, 'old login page poll must not invalidate confirmed popup login');
  tab.getURL=()=>home;
  emit(id,tab);
  await new Promise(setImmediate);
  tab.getURL=()=>url;
  emit(id,tab);
  assert(visible().loginRequired, 'a new login redirect still needs to be detected');
  assert(srv.embedLoginResult(id,correct,false).ok);
  const tea = db.accounts[1];
  assert(note(tea.id,url));
  assert(srv.embedLoginResult(tea.id,await identity(tea.name),false).ok);
  assert.deepEqual(tea.groups,['小店']);
  tea.platformUid='1234';
  assert(note(tea.id,url));
  assert(!srv.embedLoginResult(tea.id,await identity(tea.name),true).ok);
  assert(tea.identityUnverified && tea.loginRequired);
  assert(srv.embedLoginResult(tea.id,{...await identity(tea.name),platformUid:'1234'},true).ok);
  assert(!tea.loginRequired && !tea.identityUnverified);
  assert.equal(external,0);
  console.log('PASS NetEase login page, persistence, API and cookie guards, late patrol, precheck, identity recovery. External calls: 0');
}
check().catch(e=>{ console.error(e); process.exitCode=1; });
