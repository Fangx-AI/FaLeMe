'use strict';
// Synthetic accounts only. Real store + private Electron callback + production UI.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const main = path.resolve(process.env.REVIEWAPP || path.join(__dirname,'../app'), 'main');
const dir = fs.mkdtempSync(path.join(__dirname,'login-redirect-'));
process.on('exit',()=>fs.rmSync(dir,{force:true,recursive:true}));
Object.assign(process.env,{LOCALAPPDATA:dir,APPDATA:dir,DOUYA_DATA_DIR:dir,
  DOUYA_ALLOW_DIR_OVERRIDE:'1', DOUYA_TEST_NO_LISTEN:'1', DOUYA_NO_OPEN:'1',NO_PROXY:'*'});
const log = { checks:0, failed:[], errors:[], snapshots:{}, routes:[], external:0 };
function eq(what,got,want) {
  log.checks++;
  if (JSON.stringify(got)!==JSON.stringify(want)) log.failed.push({what,got,want});
}
const mod = name=>require(path.join(main,name));
const id='book', nick='远山书坊', platform='xhs';
const home='https://creator.xiaohongshu.com/creator/home';
const currentHome='https://creator.xiaohongshu.com/new/home';
const login='https://creator.xiaohongshu.com/login';
const bounce=login+'?source=&redirectReason=401&lastUrl=%252Fcreator%252Fhome';
const since='2021-01-05T09:30:00Z';
const account=(id,platform,name,group='读书')=>({id,platform,name,loginNickname:name,
  groups:[group],loginState:'ok',health:{ok:true},lastLoginAt:since});
const seed=()=>[ {...account(id,platform,'本地名称'),loginNickname:nick},
  account('tea','xhs','山间甜品','餐饮'),account('shore','netease','江边日出','日常') ];
let db, store, srv, api, adapters;
const saved=()=>JSON.parse(fs.readFileSync(store.DB_FILE,'utf8')).accounts;
const row=(key=id)=>api['accounts.list']().find(a=>a.id===key);
const tick=()=>new Promise(setImmediate);
function boot(){
  function deny(){ log.external++; throw Error('network or process disabled'); }
  for(const k of ['exec','execFile','fork','spawn','execSync','execFileSync','spawnSync'])
    require('node:child_process')[k]=deny;
  require('node:net').Server.prototype.listen=require('node:net').Socket.prototype.connect=global.fetch=deny;
  store=mod('store');
  assert.equal(store.DATA_DIR,dir);
  db=store.db;
  const publisher=mod('publisher');
  publisher.checkLogin=publisher.openLogin=async()=>({ok:true});
  srv=mod('server'); api=srv.api; adapters=mod('platforms');
  assert.equal(srv.server.listening,false);
  db.accounts=seed(); store.save(true);
}
const code=fs.readFileSync(path.join(main,'electron-main.js'),'utf8');
function slice(a,b) {
  const i=code.indexOf(a), j=code.indexOf(b,i+1);
  assert(i>=0 && j>i,a);
  return code.slice(i,j);
}
const events=[];
function bridge() {
  // Exercise the shipped functions. The page substitutes only the WebContents transport.
  return vm.runInNewContext([
    slice('function partitionFor(id)','function readVisibleName(wc)'),
    slice('function persistEmbedProfile(id, profile','const profilePokeAt'),
    slice('function hostOf(url)','function pathOf(url)'),
    '({emit:emitEmbedUrl,profile:PROFILE_SCRIPT})'
  ].join('\n'),{URL,require:mod,srvEarly:srv,setTimeout:(f,n)=>setTimeout(f,n).unref(),
    embedWin:{isDestroyed:()=>false,webContents:{send:(_,p)=>events.push(p)}}});
}
const tab=(url,opts={})=>({url,__fmAccountTab:true,isDestroyed:()=>false,getURL(){return this.url},
  mainFrame:{executeJavaScript:async()=>({confident:false})},...opts});
const setName=(view,name,extra={})=>{ view.mainFrame.executeJavaScript=async()=>({name,confident:true,visibleName:true,...extra}); };
async function service() {
  boot();
  const {emit}=bridge();
    const target=db.accounts[0],view=tab(bounce);
    delete target.loginNickname;
    target.name='Winter2026';
    const original=JSON.stringify(db.accounts.slice(1));
    emit(id,view); await tick();
    eq('expired row stays visible',row()?.loginState,'expired');
    const expired=Object.assign({},row());
    const back=async (url,name,profile={})=>{
      view.url=url;setName(view,name,profile);
      emit(id,view);await tick();
      return !!events.at(-1).loggedIn;
    };
    for (const url of ['http://creator.xiaohongshu.com/new/home','https://user@creator.xiaohongshu.com/new/home',
      'https://creator.xiaohongshu.com.invalid/new/home','https://creator.xiaohongshu.com:8443/new/home',
      currentHome+'/child',currentHome+'-other',currentHome+'#/login','https://creator.xiaohongshu.com/new/',
      'https://creator.xiaohongshu.com/new/login','https://creator.xiaohongshu.com/help?next=/new/home',
      'https://creator.xiaohongshu.com/new/note-manager']) {
      eq('unsupported recovery '+url,await back(url,target.name),false);
      eq('still expired '+url,!!saved()[0].loginRequired,true);
    }
    eq('cached nickname insufficient',await back(currentHome,target.name,{visibleName:false}),false);
    eq('incomplete read insufficient',await back(currentHome,target.name,{confident:false}),false);
    eq('legacy record, no uid or loginNickname, same owner',await back(currentHome,target.name),true);
    renderRecovery(expired,events.at(-1));
    eq('listed again',row()?.loginState,'ok');
    eq('fresh saved identity',[saved()[0].loginNickname,saved()[0].loginState,!!saved()[0].loginRequired,saved()[0].health?.ok],['Winter2026','ok',false,true]);
    eq('no fabricated platform id',!!(saved()[0].uid||saved()[0].platformUid),false);
    eq('detection after recovery',(await api['accounts.check']({id})).ok,true);
    eq('old hint retained on no navigation',!!srv.noteLoginPage(id,bounce),true);
    eq('empty tab is not proof',await back(currentHome,'',{}),false);
    eq('slash and query, same owner',await back(currentHome+'/?from=nav&ref=%2Flogin',target.name),true);
    eq('still isolated',JSON.stringify(saved().slice(1)),original);
    srv.noteLoginPage(id,bounce);
    eq('wrong owner refused',await back(currentHome,'Winter2027'),false);
    eq('wrong owner flagged and old label untouched',[!!saved()[0].identityMismatch,!!saved()[0].loginRequired,saved()[0].name],[true,true,'Winter2026']);
    eq('mismatch cannot be bypassed on main tab',await back(currentHome,target.name),false);
    const pop=tab(currentHome,{__fmLoginSource:id,__fmLoginActive:true,__fmAccountTab:false});
    setName(pop,target.name); emit(id,pop); await tick();
    eq('explicit same-account login resolves mismatch',events.at(-1).loggedIn,true);
    srv.noteLoginPage(id,bounce);
    target.platformUid='pinned-identity';store.save(true);
    eq('bound uid must not be replaced by nickname',await back(currentHome,target.name),false);
    eq('original UID retained',[saved()[0].platformUid,!!saved()[0].loginRequired],['pinned-identity',true]);
    eq('other accounts unchanged',JSON.stringify(saved().slice(1)),original);
    assert.deepEqual(log.failed,[]);
    assert.equal(log.external,0);
    console.log("PASS",log.checks,"recovery assertions");
}
(process.argv.includes("--layouts") ? callbackChecks() : service()).catch(e=>{console.error(e);process.exitCode=1});

function renderRecovery(expired, event) {
  const source=fs.readFileSync(path.join(main,'../ui/app.js'),'utf8');
  const state={accounts:[expired],loginRedirects:new Set([id])};
  const context={
    state,URL,PLATFORM_LOGOS:{},accountDisplayLabel:a=>a.name,accountMark:()=>null,
    stablePersonalName:v=>!!v,personalFrom:v=>v,isUiNick:()=>false,isGreetingName:()=>false,isPlaceholderName:()=>false,
    refresh:()=>{state.accounts=api['accounts.list']()},
    el:(tag,props,children)=>children
  };
  const start=source.indexOf('function applyEmbedPayload(p)');
  const renderer=source.slice(start,source.indexOf('  if (useEmbed())',start));
  const pane=source.slice(source.indexOf('function embedPane(a, plat)'),source.indexOf('\n  }',source.indexOf('function embedPane(a, plat)'))+4);
  const ui=vm.runInNewContext(renderer+'\n'+pane+'\n({applyEmbedPayload,embedPane})',context);
  function status() {
    const account=state.accounts.find(a=>a.id===id);
    const header=ui.embedPane(account,{})[0];
    return [account.loginState,header[1][2],header[2].at(-1),state.loginRedirects.has(id)];
  }
  eq('expired list, header and action',status(),['expired','需登录','打开登录页',true]);
  ui.applyEmbedPayload(event);
  eq('fresh list, header and action',status(),['ok','已登录','重新登录',false]);
}

async function callbackChecks() {
  // Capture the production reader's result first. Only then start the isolated store.
  const {chromium}=require('playwright');
  const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_BIN,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  const cases=[],name='虚构画室79';
  const header=value=>'<header class="creator-header"><span class="name-box">'+value+'</span></header>';
  const good=header(name);
  const layouts=[
    ['normal',good,true],
    ['transparent name',header('<span style="opacity:0">'+name+'</span>')],
    ['transparent suffix',header('虚构画室<span style="opacity:0">79</span>')],
    ['aria hidden',header('<span aria-hidden="true">'+name+'</span>')],
    ['foreign card','<section data-owner="other" class="profile-card"><div class="user-name">'+name+'</div></section>'],
    ['switch',good+'<div>正在切换账号</div>'],
    ['challenge',good+'<div class="captcha"><span>请完成验证</span></div>'],
    ['bare challenge',good+'<div>请完成验证</div>'],
    ['invisible text',header('<span style="color:transparent">'+name+'</span>')],
    ['auth words in a note',good+'<article>请完成验证</article><article>验证码登录</article>',true],
    ['hidden challenge',good+'<div hidden class="captcha">请完成验证</div>',true],
    ['conflicting card',good+'<div class="account-info"><span class="nickname">虚构画室81</span></div>'],
    ['nested number',header('虚构画室<span>79</span>'),true],
    ['non-owner activity','<div class="activity-item">'+good+'</div>']
  ];
  try {
    const page=await browser.newPage({offline:true,serviceWorkers:'block'});
    let body='';
    await page.route('**/*',route=>route.request().isNavigationRequest()&&route.request().frame()===page.mainFrame()
      ?route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8>'+body}):route.abort());
    const reader=bridge().profile;
    for(const [label,markup,ok=false] of layouts){
      body=markup;
      await page.goto(currentHome);
      cases.push([label,await page.evaluate(reader),ok]);
    }
  } finally {await browser.close()}
  boot();
  const {emit}=bridge();
  for(const [label,profile,ok] of cases){
    db.accounts=[account(id,platform,name),seed()[1]];
    const view=tab(bounce);
    emit(id,view);await tick();
    const before=saved();
    assert.equal(before[0].loginRequired,true);
    view.url=currentHome;
    view.mainFrame.executeJavaScript=async()=>profile;
    emit(id,view);await tick();
    const after=saved();
    eq(label,[events.at(-1).loggedIn,!!after[0].loginRequired,after[0].loginState],[ok,!ok,ok?'ok':'expired']);
    assert.deepEqual(after[1],before[1]);
    if(!ok&&!events.at(-1).loggedIn)assert.deepEqual(after[0],before[0]);
  }
  assert.equal(log.external,0);
  console.log('callback cases',log.checks,'failed',log.failed.map(x=>x.what));
  assert.deepEqual(log.failed,[]);
}
