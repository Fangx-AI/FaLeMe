'use strict'
// No application imports, user data, file writes, browser or network.
// Feed synthetic profile data to the actual login-state and popup logic.
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const read = file => fs.readFileSync(path.join(process.env.REVIEWAPP||path.resolve(__dirname,'../app'),file),'utf8').replace(/\r/g,'')
const server = read('main/server.js')
const electron = read('main/electron-main.js')
const ui = read('ui/app.js')
const live = read('main/live.js')
function part(text,start,end) {
  const i=text.indexOf(start), j=text.indexOf(end,i+start.length)
  assert(i>=0 && j>i,'Source changed, check '+start)
  return text.slice(i,j)
}
const noop=()=>{}
const accountName='江岸工作室甲',otherName='江岸工作室乙'
function fixture(platform='douyin'){
  const db={accounts:[],tasks:[],settings:{}}, pendingAccounts=new Map()
  const id='a-local'
  const service=vm.runInNewContext([
    part(server,'function partitionName(id)','async function partitionLoggedIn'),
    part(server,'function markEmbedLoggedIn(id)','function accountsForEmbedRecover'),
    part(server,'function identityConflict(id,','function rememberEmbedName('),
    'const api={',
    part(server,"'accounts.list'()","'accounts.remove'(p)"),
    part(server,"async 'accounts.login'(p)","async 'accounts.clear'(p)"),
    part(server,"'accounts.health'(p)","'verify.stats'()"),
    part(server,"'health.list'()","'drafts.list'()"),
    '};({api,rememberEmbedProfile,partitionName,embedLoginResult,markEmbedLoggedIn})'
  ].join('\n'),{
    URL,path,db,pendingAccounts,global:{__douyaEmit:noop},appendLog:noop,save:noop,
    fs:{existsSync:()=>false,mkdirSync:noop},PROFILE_DIR:'stub',notify:{list:()=>({events:[]})},
    platforms:{get:()=>({label:platform==='weibo'?'微博':'抖音'})},nextId:()=>id
  })
  return {db,service,id,platform}
}
async function simulate(previous,nickname,uidCase=null) {
  const {db,service,id,platform}=fixture(uidCase?'weibo':'douyin')
  const candidate=service.api['accounts.add']({platform,name:(uidCase?'微博':'抖音')+' · 待登录',note:'内部备注'})
  assert(candidate.provisional)
  assert.equal(db.accounts.length,0)
  if(previous){
    assert(service.rememberEmbedProfile(id,{name:accountName,avatar:'https://example.invalid/a',platformUid:uidCase?.saved}))
    assert.equal(service.api['accounts.list']().length,1)
    db.accounts[0].loginState=previous
  }
  const state={loginPopup:{id,platform,committed:false},accounts:service.api['accounts.list'](),
    pendingLogins:previous==='expired'?service.api['health.list']().items:[]}
  const pop=state.loginPopup, notices=[]
  const apply=vm.runInNewContext([
    part(ui,'function personalFrom(raw)','function tempAccountName('),
    part(ui,'function applyEmbedPayload(p)','\n  if (useEmbed())'),
    'applyEmbedPayload'
  ].join('\n'),{
    state,PLATFORMS:{douyin:{name:'抖音'},weibo:{name:'微博'}},refresh:async()=>{},toast:msg=>notices.push(msg),
    closeLoginPopup:()=>{state.loginPopup=null},
    rpc:async(name,params)=>service.api[name](params)
  })
  const messages=[]
  const host=vm.runInNewContext([
    part(electron,'function partitionFor(id)','const PROFILE_SCRIPT'),
    part(electron,'function persistEmbedProfile(id, profile','const profilePokeAt'),
    '({emitEmbedUrl,partitionFor})'
  ].join('\n'),{
    URL,srvEarly:service,embedWin:{isDestroyed:()=>false,webContents:{send:(_,p)=>messages.push(p)}},
    readVisibleProfile:async()=>({confident:true,name:nickname,avatar:'https://example.invalid/b',platformUid:uidCase?.incoming,uidPlatform:uidCase?'weibo':''})
  })
  assert.equal(host.partitionFor(id),service.partitionName(id))
  assert.notEqual(host.partitionFor(id),host.partitionFor('a-other'))
  host.emitEmbedUrl(id,{__fmLoginSource:id,isDestroyed:()=>false,getURL:()=> uidCase?'https://weibo.com/':'https://creator.douyin.com/creator-micro/home'})
  await new Promise(setImmediate)
  for(const message of messages)apply(message)
  await new Promise(setImmediate)
  const stored=db.accounts.find(a=>a.id===id)
  if(previous&&(uidCase?uidCase.saved!==uidCase.incoming:nickname===otherName)){
    const status=messages.at(-1)
    assert.equal(status.identityMismatch,true)
    assert.equal(status.loggedIn,false)
    assert.equal(status.nickname,'')
    assert.equal(status.avatar,'')
    assert.equal(stored.avatar,'https://example.invalid/a')
    assert.equal(stored.note,'内部备注')
    assert.equal(stored.loginState,'unknown')
  }
  assert(!Object.hasOwn(messages.at(-1),'platformUid'))
  return {ready:service.api['accounts.list']().some(a=>a.id===id),
    verified:messages.at(-1).identityVerified,unverified:messages.at(-1).identityUnverified,
    oldLabel:stored?.name===accountName,otherAvatar:stored?.avatar==='https://example.invalid/b',
    committed:pop.committed,closed:!state.loginPopup,warning:notices.length>0}
}
async function uidRegression(){
  const saved='70421',incoming='80219'
  const enrollment=await simulate(null,accountName,{incoming:saved})
  assert(enrollment.ready&&enrollment.verified&&enrollment.closed)
  for(const previous of ['expired','ok']){
    const wrong=await simulate(previous,accountName,{saved,incoming})
    assert(!wrong.ready&&wrong.warning&&!wrong.closed&&!wrong.verified&&!wrong.unverified)
    const absent=await simulate(previous,accountName,{saved})
    assert(!absent.ready&&absent.warning&&!absent.closed&&!absent.verified&&absent.unverified)
    const renamed=await simulate(previous,otherName,{saved,incoming:saved})
    assert(renamed.ready&&renamed.verified&&!renamed.oldLabel&&!renamed.warning&&renamed.closed)
  }
  const {service,db,id,platform}=fixture('weibo')
  const stored={platform,id,name:'本地别名',loginNickname:accountName,uid:saved,loginState:'expired',note:'备注'}
  db.accounts.push(stored)
  assert(!service.api['accounts.finishLogin']({id,name:accountName,uid:saved,platformUid:saved}).ok)
  assert(!(await service.api['accounts.check']({id})).ok)
  service.api['accounts.update']({id,loginState:'ok'})
  assert.equal(stored.loginState,'expired')
  assert(!service.embedLoginResult(id,{name:accountName,uid:saved,uidPlatform:'other'},true).ok)
  assert(!service.embedLoginResult(id,{name:accountName,uid:incoming},true).ok)
  assert(!service.embedLoginResult(id,{name:accountName,uid:saved,platformUid:incoming},true).ok)
  const result=service.embedLoginResult(id,{name:otherName,uid:saved,uidPlatform:'weibo'},true)
  assert(result.ok&&result.identityVerified)
  assert.equal(stored.name,'本地别名')
  assert.equal(stored.loginNickname,otherName)
  assert.equal(stored.note,'备注')
  assert.equal(stored.uid,saved)
}
function weiboSource(){
  const window={},location={origin:'https://weibo.com'}
  window.top=window
  const a={title:accountName,href:'https://weibo.com/u/70421',getClientRects:()=>[{}],closest:()=>null}
  const links=[a]
  const document={querySelectorAll:selector=>selector==='.woo-tab-nav a[title][href*="/u/"]'?links:[]}
  const helper=vm.runInNewContext(part(electron,'function readWeiboUid(name)','function frameWalk(')+'\n({readWeiboUid,normalizeProfile,PROFILE_SCRIPT})',
    {window,location,document,URL,getComputedStyle:()=>({visibility:'visible',opacity:'1'})})
  new vm.Script(helper.PROFILE_SCRIPT)
  const read=()=>helper.readWeiboUid(accountName)
  assert.equal(read(),'70421')
  assert.equal(helper.readWeiboUid(otherName),'')
  const info={name:accountName,platformUid:read(),confident:true}
  assert.equal(helper.normalizeProfile(info,'https://weibo.com/').platformUid,'70421')
  assert(!helper.normalizeProfile(info,'https://example.invalid/').platformUid)
  assert(!helper.normalizeProfile(info,'').platformUid)
  links.push({...a,href:'https://weibo.com/u/80219'})
  assert.equal(read(),'')
  links.pop()
  a.href='https://example.invalid/u/70421'
  assert.equal(read(),'')
  a.href='https://weibo.com/u/70421'
  window.top={}
  assert.equal(read(),'')
  window.top=window
  location.origin='https://example.invalid'
  assert.equal(read(),'')
}
async function locking(){
  const {db,service,id,platform}=fixture()
  const api=service.api, name='业务账户别名'
  const other={id:'a-other',name:otherName,platform,loginState:'ok',note:'其他记录'}
  const queued={id:'t0',accountIds:[id],status:'pending'}
  db.tasks.push(Object.freeze(queued))
  db.accounts.push(Object.freeze(other))
  api['accounts.add']({platform,name,note:otherName})
  assert(service.rememberEmbedProfile(id,{name:accountName,avatar:'https://example.invalid/a'}))
  const a=db.accounts.find(x=>x.id===id)
  assert.equal(a.name,name)
  assert.equal(a.loginNickname,accountName)
  a.health={ok:true}
  const stamp=a.lastLoginAt
  const conflict=service.embedLoginResult(id,{name:otherName,avatar:'https://example.invalid/b'},true)
  assert(conflict.identityMismatch&&!conflict.ok)
  assert(api['health.list']().items.find(x=>x.id===id).identityMismatch)
  const health=api['accounts.health']().items.find(x=>x.id===id)
  assert(!health.loginOk&&!health.ready)
  for(const method of ['accounts.login','accounts.check','accounts.finishLogin']){
    const r=await api[method]({id,name:accountName})
    assert(!r.ok&&r.identityMismatch)
  }
  assert(api['accounts.abandon']({id}).kept)
  assert(!service.markEmbedLoggedIn(id))
  const persist=vm.runInNewContext(part(live,'function persistLogin(accountId)','async function probePageLogin')+'\npersistLogin',
    {db,profilePath:()=>'/virtual',fs:{existsSync:()=>true}})
  assert(!persist(id))
  api['accounts.update']({id,name:otherName,avatar:'https://example.invalid/b',loginState:'ok'})
  assert(!service.embedLoginResult(id,{name:accountName},false).ok)
  assert.equal(a.loginState,'unknown')
  assert.equal(a.name,name)
  assert.equal(a.note,otherName)
  assert.equal(a.lastLoginAt,stamp)
  assert.equal(a.avatar,'https://example.invalid/a')
  assert.equal(api['accounts.list']().length,1)
  assert.equal(api['accounts.list']()[0].id,other.id)
  assert.deepEqual(db.tasks,[queued])
  assert(service.embedLoginResult(id,{name:accountName},true).ok)
  assert(!a.identityMismatch&&a.loginState==='ok')
  assert.equal(a.name,name)
  assert.equal(api['accounts.list']().length,2)
  // Legacy rows lack a separate official nickname. Keep their original name
  // when a local alias is edited, and never treat the note as the identity.
  delete a.loginNickname
  a.name=accountName
  api['accounts.update']({id,name:'本机别名'})
  assert.equal(a.loginNickname,accountName)
  assert(!service.rememberEmbedProfile(id,{name:otherName}))
  assert(service.embedLoginResult(id,{name:accountName},true).ok)
  assert.equal(a.name,'本机别名')
  delete a.loginNickname
  a.name=accountName
  assert(!service.rememberEmbedProfile(id,{name:otherName}))
  assert.equal(a.name,accountName)
  assert.equal(a.loginState,'unknown')
}
function replyForwarding(){
  const api=vm.runInNewContext('({'+part(server,"'autoreply.run'(p)",'// ---- 账号健康巡检')+'})',
    {auto:{runMany:(kind,ids,params)=>({kind,ids,...params})}})
  const ids=['fixture']
  for(const test of [{},{dryRun:true,confirm:'true'},{dryRun:false,confirm:true}]){
    const r=api['autoreply.run']({...test,kind:'comment',accountIds:ids})
    assert.equal(r.kind,'comment')
    assert.equal(r.ids,ids)
    assert.equal(r.dryRun,test.dryRun)
    assert.equal(r.confirm,test.confirm===true)
  }
}
;(async()=>{
  await locking()
  replyForwarding()
  weiboSource()
  await uidRegression()
  const first=await simulate(null,accountName)
  const bad=await simulate(null,'登录')
  const same=await simulate('expired',accountName)
  assert(first.ready&&first.committed&&first.closed)
  assert(!bad.ready&&!bad.committed)
  assert(same.ready&&same.committed&&same.closed&&!same.verified)
  const expired=await simulate('expired',otherName)
  const active=await simulate('ok',otherName)
  for(const row of [expired,active]){
    assert(!row.ready&&row.oldLabel&&!row.otherAvatar&&!row.committed&&!row.closed,'身份不一致时保留原资料、停用分发、不静默关窗')
    assert(row.warning,'账号身份不一致时应明确提示核对')
  }
  console.log(JSON.stringify({positiveControls:3,expired,active,aliases:true,otherAccountSafe:true,recovery:true,replyForwarding:true,uidAvailable:true,weiboOfflineSource:true,uidMissingBlocked:true,renamedWithSameUid:true}))
})().catch(e=>{console.error(e.stack);process.exitCode=1})
