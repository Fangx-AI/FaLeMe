'use strict';
// Read-only UI function harness. No application bootstrap, browser or backend.
// Default is a regression gate. --observe records known failures with exit code 0.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const kind='pub-image';
const issues=[];
function el(tag,attrs={},kids=[]) {
  const children=[].concat(kids).filter(Boolean);
  const n={tag,...attrs,children,style:{setProperty(){}},dataset:{acc:attrs['data-acc']},
    classList:{remove(){},toggle(){}},append(...items){children.push(...items)},
    setAttribute(k,v){this[k]=v},addEventListener(){},click(){this.onclick({stopPropagation(){}})},
    get textContent(){return children.map(c=>typeof c==='object'?c.textContent:String(c)).join('')},
    set textContent(t){children.splice(0,children.length,t)},
    querySelector(s){return find(this,s)[0]}};
  return n;
}
function find(n,s){
  return n.children.flatMap(c=>{
    if(typeof c!=='object')return [];
    const hit=s.startsWith('.')?(c.class||'').split(' ').includes(s.slice(1)):c.tag===s;
    return [...(hit?[c]:[]),...find(c,s)];
  });
}
function sourceOf(src,name) {
  const m=new RegExp('^( *)(?:async )?function '+name+'\\s*\\(','m').exec(src);
  assert.ok(m,name);
  const end=src.indexOf('\n'+m[1]+'}',m.index);
  assert.ok(end>0,name);
  return src.slice(m.index,end+m[1].length+2);
}
async function check(dir){
  const read=name=>fs.readFileSync(path.join(dir,'ui',name),'utf8').replace(/\r/g,'');
  const src=read('app.js'),groups=read('account-lists.js');
  let confirmed=[],canceled=[],modal,hook=()=>{},notices=[],created=[],closed=[];
  const A={id:'a',platform:'douyin',name:'同名虚构账号',platformUid:'111',loginState:'ok',groups:['甲组']};
  const B={...A,id:'b',platformUid:'222',groups:['乙组']};
  const state={active:'panel',panelSel:'home',openAccountTabs:[],tabs:[],blankTabs:[],accounts:[A,B],railSel:{},pub:{},settings:{}};
  const noop=()=>{};
  const ctx=vm.createContext({state,el,window:{},localStorage:{getItem:()=>null,setItem:noop},
    document:{querySelector:()=>null,querySelectorAll:()=>[],getElementById:()=>null},
    PLATFORMS:{douyin:{name:'抖音'}},icon:noop,platIco:noop,glyph:noop,brandPico:noop,
    modal:(title,box,buttons)=>{modal={box,buttons}},renderPage:noop,selectEmbed:noop,setUrlBar:noop,
    isBlankSel:id=>id==='home',useEmbed:()=>false,revealSelectedTab:noop,autoLoginOnSelect:noop,
    releaseClosedTab:id=>closed.push(id),refresh:noop,openTab:noop,toast:x=>notices.push(x),
    activeDraftSubmissions:new Set(), confirmBox:async(title,text)=>{confirmed.push(text);return true}, mediaPreflight:async()=>{hook();return true},rpc:async(method,p)=>{
      if(method==='tasks.previewImage')return {accounts:p.accountIds.map(id=>({...state.accounts.find(a=>a.id===id)})),confirmationId:'mock',expiresAt:Date.now()+300000,scheduledAt:p.scheduledAt,manualOnly:true};
      if(method==='tasks.cancelImagePreview'){canceled.push(p.confirmationId);return {}}
      if(method==='drafts.save')return {id:'fake-draft'};
      if(method==='tasks.create'){assert.equal(p.confirmationId,'mock');assert.equal(p.fromImagePreview,true); created.push([...p.accountIds]);return {id:'fake-task'}}
      throw Error('Unexpected RPC '+method);
    }});
  if(src.includes('function accountDisplayLabel('))vm.runInContext(sourceOf(src,'accountDisplayLabel'),ctx,{timeout:1000});
  if(src.includes('function rememberPane(')){
    const begin=src.indexOf('const recentPanes='),end=src.indexOf('function topTabs(',begin);
    assert(begin>=0&&end>begin);
    vm.runInContext(src.slice(begin,end),ctx,{timeout:1000});
    for(const name of ['inPanelList','stablePersonalName','isPlaceholderName','isUiNick','isGreetingName'])
      vm.runInContext(sourceOf(src,name),ctx,{filename:dir+'/'+name,timeout:1000});
  }
  for(const name of ['pubOf','kindOfPub','canDistribute','openAccountPicker','selectPane','topTabs','submitDraftOnce','submitPub'])
    vm.runInContext(sourceOf(src,name),ctx,{filename:dir+'/'+name,timeout:1000});
  vm.runInContext(groups,ctx,{timeout:1000});
  const pub=ctx.pubOf(kind);
  Object.assign(pub,{title:'虚构稿件',media:[{name:'test.png',path:'virtual.png'}]});
  const pick=()=>{ctx.openAccountPicker(kind);return find(modal.box,'.pick-row')};
  const accept=()=>modal.buttons.find(b=>b.label==='确定').onClick();
  const selected=()=>assert.deepEqual([...pub.accountIds],['a']);
  const rows=pick();
  assert.equal(rows.length,2);
  const duplicate=rows[0].textContent===rows[1].textContent && rows[0].title===rows[1].title;
  rows[0].click();accept();selected();
  ctx.selectPane('a');ctx.selectPane('b');selected();assert.equal(state.panelSel,'b');
  const tab=id=>ctx.topTabs().find(t=>t.dataset.acc===id);
  tab('a').click();assert.equal(state.panelSel,'a');selected();
  tab('b').querySelector('.at-x').click();assert.equal(state.panelSel,'a');selected();
  tab('a').querySelector('.at-x').click();assert.equal(state.panelSel,'home');selected();
  assert.deepEqual(closed,['b','a']);
  const list=ctx.window.createAccountLists({state,el,listed:state.accounts,glyph:noop,
    row:a=>el('div',{'data-acc':a.id}),onChange:()=>{list.filter(state.accounts);list.update()}});
  list.filter(state.accounts);
  const folds=find(list.lists,'.fl-toggle'),checks=find(list.lists,'.fl-check');
  folds[0].click();assert.equal(list.filter(state.accounts).has('a'),false);selected();
  checks[1].checked=true;checks[1].onchange();assert.equal(state.railSel.b,true);selected();
  folds[0].click();assert.equal(list.filter(state.accounts).has('a'),true);selected();
  ctx.selectPane('b');state.accounts.reverse();selected();
  const reversed=pick();assert.equal(!!reversed[0].querySelector('input').checked,false);
  assert.equal(!!reversed[1].querySelector('input').checked,true);
  reversed[0].click();selected(); // dismiss without confirming
  await ctx.submitPub(kind,false);assert.deepEqual(created,[['a']]);assert.match(confirmed.at(-1),/甲组.*本机尾号 a/);
  console.log(dir,'PASS switch / close active + inactive / fold / rail batch / reorder / dismiss -> request A');
  if(duplicate)issues.push(dir+' indistinguishable same-platform picker labels');
  created=[];A.loginState='expired';
  await ctx.submitPub(kind,false);assert.deepEqual(created,[]);A.loginState='ok';
  state.accounts=[B];await ctx.submitPub(kind,false);assert.deepEqual(created,[]);
  console.log(dir,'PASS expired or missing A does not fall back to B');
  state.accounts=[A,B];ctx.selectPane('a');hook=()=>ctx.selectPane('b');
  await ctx.submitPub(kind,false);assert.deepEqual(created,[['a']]);
  console.log(dir,'PASS panel switch during preflight -> request A');
  assert.equal(state.panelSel,'b');
  created=[];hook=()=>{const r=pick();r[0].click();r[1].click();accept()};
  await ctx.submitPub(kind,false);
  if(created.some(ids=>ids.join(',')!=='a'))issues.push(dir+' selection changed during preflight: A -> request B');
  pub.accountIds=['a'];created=[];hook=()=>{A.platformUid='333'};
  await ctx.submitPub(kind,false);
  if(created.length)issues.push(dir+' same local slot changed UID during preflight: UI still requests A');
  hook=()=>{};created=[];A.identityMismatch=true;
  await ctx.submitPub(kind,false);
  if(created.length)issues.push(dir+' identityMismatch with stale loginState ok: UI still requests A');
  delete A.identityMismatch;
  assert.deepEqual(canceled,['mock','mock']);
  A.identityUnverified=true;
  await ctx.submitPub(kind,false);assert.deepEqual(created,[]);
  delete A.identityUnverified;
  hook=()=>{A.identityUnverified=true};
  await ctx.submitPub(kind,false);assert.deepEqual(created,[]);
  assert.deepEqual(canceled,['mock','mock','mock']);
  delete A.identityUnverified;
  console.log(dir,'PASS initial identity mismatch; stale UID, unverified identity and target switch cancel the preview');
  // Exercise the separate video account checkboxes and summary, never invoke a publish action.
  ctx.platformMark=noop;ctx.openAddAccount=noop;
  for(const name of ['loggedAccounts','publishAccountBox','publishFoot'])
    vm.runInContext(sourceOf(src,name),ctx,{timeout:1000});
  const video=ctx.pubOf('pub-video');
  const buttons=find(ctx.publishAccountBox(video),'.pub-acc-row');
  buttons[1].click();
  assert.deepEqual([...video.accountIds],['b']);selected();
  ctx.selectPane('a');selected();assert.deepEqual([...video.accountIds],['b']);
  const summary=()=>ctx.publishFoot('pub-video').querySelector('.ux-summary').title;
  const forB=summary();video.accountIds=['a'];
  if(forB===summary())issues.push(dir+' video summary identical for A and B');
  console.log(dir,'PASS video B independent from image A and current panel A');
  console.log(dir,'source anchors',...['topTabs','selectPane','openAccountPicker','submitPub'].map(n=>n+'@'+src.slice(0,src.indexOf('function '+n+'(')).split('\n').length));
}
(async()=>{
  await check(process.env.REVIEWAPP||path.join(__dirname,'mock'));
  for(const issue of issues)console.log('RISK',issue);
  if(issues.length&&!process.argv.includes('--observe'))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
