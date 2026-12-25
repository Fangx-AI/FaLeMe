'use strict'
// Independent boundary probes, ported unchanged except output location and stronger assertions.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),Module=require('node:module')
const main=path.resolve(process.env.REVIEWAPP||path.join(__dirname,'../app'),'main')
const out=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'series-'))
const files=['xhs-series','xhs-series-desktop','xhs-series-plan','xhs-submit','xhs-topics','xhs-receipt','release','release-desktop','release-electron','direct-check','xhs-signals','xhs-options']
function fingerprint(){return Object.fromEntries(files.map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(main,f+'.js'))).digest('hex')]))}
const result={main,hashes:fingerprint(),external:0,checks:[],errors:[]}
for(const k of Object.keys(process.env))if(/proxy|^DOUYA_|^STUDIO_|^NODE_OPTIONS$|^FALEME_|^ELECTRON_/i.test(k))delete process.env[k]
for(const k of ['TEMP','TMP','TMPDIR','USERPROFILE','HOME','LOCALAPPDATA','APPDATA','DOUYA_DATA_DIR'])process.env[k]=out
Object.assign(process.env,{DOUYA_NO_OPEN:'1',DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_TEST_NO_LISTEN:'1',NO_PROXY:'*'})
process.chdir(out)
const deny=()=>{result.external++;throw Error('no external I/O')}
require('net').Socket.prototype.connect=require('net').Server.prototype.listen=global.fetch=require('dgram').createSocket=deny
for(const k of ['spawn','fork','exec','execFile','execSync','execFileSync','spawnSync'])require('child_process')[k]=deny
const load=k=>require(path.join(main,k))
const realDate=Date,start=Date.parse('2032-05-20T10:00:00+08:00')
let now=start,env,timers,store,db,handlers
global.Date=class extends realDate{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}
global.setTimeout=(fn,n)=>{const job={fn,at:now+n};timers.add(job);return job}
global.clearTimeout=t=>timers.delete(t)
const tick=async()=>{
 const next=[...timers].sort((a,b)=>a.at-b.at)[0]
 assert(next,'no timer')
 timers.delete(next);now=Math.max(now,next.at);await next.fn()
}
const stamp=(delta=0)=>new Date(now+delta).toISOString()
const loadFromDisk=()=>JSON.parse(fs.readFileSync(store.DB_FILE))
const hook=async key=>{if(env[key])await env[key]()}
const dialog={showOpenDialog:async()=>({filePaths:[env.file]}),showMessageBox:async()=>{await hook('duringConfirm');return {response:env.cancel?0:1}}}
const direct={check:async()=>{
 await hook('onCheck')
 return {name:env.account.name,phase:'online',route:'DIRECT',globalDirect:true,envClean:true}
}}
const {submit}=load('xhs-submit'),{scan}=load('xhs-receipt'),{topicStep,addTopics}=load('xhs-topics')
function scanOld(title,delay){
 const view={' .name-box':env.account.name,' .tab-item.active,.tab-item.tab-item--active':'全部',' .note-card':title+'\n已发布\n2032-05-20 '+(env.minute||'09:59')}
 const doc={querySelectorAll:s=>view[' '+s]?[{getClientRects:()=>[{}],innerText:view[' '+s]}]:[]}
 const fn=Function('document','location','getComputedStyle','return ('+scan.toString()+')')(doc,{origin:'https://creator.xiaohongshu.com',pathname:'/creator/notemanage'},()=>({visibility:'visible'}))
 return fn({name:env.account.name,title,at:stamp(delay)})
}
const platform={prepare:async(job,row,files,partition,cancel)=>{
 assert.equal(row.channel,'xhs-series')
 job.guard('preparing')
 env.opens.push({index:row.seriesIndex,time:now-start})
 const action=env.responses.shift()||'published'
 if(action==='miss')throw Object.assign(Error('未找到已有话题'),{code:'XHS_TOPIC_MISS',topic:row.form.topics[0]})
 if(action==='stop')throw Error('平台要求验证')
 await hook('inPrepare')
 const inspect=async()=>{}
 return {detail:'模拟',inspect,beforeSubmit:async()=>hook('beforeSubmit'),async submit(){
   assert.equal(loadFromDisk().studioReleases[0].phase,'sending')
   if(action==='pointer'||action==='oldCard'){
    const t={
     async call(fn,arg){
      if(fn.name==='target')return {x:200,y:140,kind:'button'}
      if(fn.name==='watch')return {signal:''}
      if(fn.name==='trace')return arg.arm?true:{click:false,up:false,down:false}
      return ''
     },
     async until(fn,msg){const v=await fn();if(!v)throw Error(msg);return v},
     wait:async ms=>{if(ms===95){await hook('between');now+=ms}},
     guard(){if(cancel())throw Error('已停止')}
    }
    const wc={async sendInputEvent(e){env.events.push([e.type,now-start]);if(e.type==='mouseUp')env.sent.push(row.seriesIndex)}}
    return submit(t,wc,row.name,inspect,async at=>{
      if(action!=='oldCard')return null
      const rt={go:async()=>{},wait:async()=>{},call:async()=>scanOld(row.form.title,Date.parse(at)-now),until:async fn=>{await fn();return fn()}}
      return load('xhs-receipt').read(rt,{setWindowOpenHandler(){},isDestroyed:()=>false},{worksUrl:'fake'},{...row,clickedAt:at},{post:true})
    },job.guard)
   }
   job.guard('sending');env.sent.push(row.seriesIndex)
   return {phase:action,dispatchedAt:stamp(env.dispatchDelta||0),buttonEvent:'click',platformSignal:'submitted'}
 }}
}}
const channel=path.join(main,'release-desktop.js'),originalLoad=Module._load
Module._load=function(k,parent,...args){
 if(k==='electron')return {dialog,BrowserWindow:deny}
 if(parent?.filename===channel){
  if(k==='./store')return store
  if(k==='./release-electron')return platform
  if(k==='./direct-check')return direct
  if(k==='./bridge-client')return {}
 }
 if(['./store','./server','./release-electron','./direct-check','./publisher'].includes(k))return deny()
 return originalLoad.call(this,k,parent,...args)
}
function boot(){
 timers=new Set()
 handlers={}
 delete require.cache[channel]
 const mod=require(channel)
 mod.attach({win:{},handle(k,fn){handlers[k]=fn},idle(){if(mod.busy())throw Error('发布占用')},partitionFor:deny,otherBusy:()=>false})
}
function setup(name,responses=[],count=2){
 now=start
 const dir=path.join(out,name)
 fs.mkdirSync(dir)
 const account={id:'local-test',loginState:'ok',platform:'xhs',name:'模拟出版室',groups:['专题'],platformUid:'user-A'}
 db={accounts:[account],tasks:[],drafts:[],studioReleases:[]}
 store={db,DATA_DIR:dir,DB_FILE:path.join(dir,'mock.json'),save(strict){
  assert.equal(strict,true);fs.writeFileSync(this.DB_FILE,JSON.stringify(db));return true
 }}
 const spec={format:'faleme-xhs-1',account:account.name,group:'专题',startAt:'2032-05-20T10:00:00+08:00',endAt:'2032-05-20T18:00:00+08:00',intervalMinutes:20,allowSkip:true,
 items:Array.from({length:count},(_,i)=>{
  const image='sample-'+i+'.jpg'
  fs.writeFileSync(path.join(dir,image),Buffer.concat([Buffer.from('ffd8ff','hex'),Buffer.from(image)]))
  return {title:'社区漫步'+i,description:'路线介绍'+i,topics:['漫步'],collection:'',ai:false,original:false,images:[image]}
 })}
 const file=path.join(dir,'plan.json')
 fs.writeFileSync(file,JSON.stringify(spec))
 env={name,file,account,responses:[...responses],spec,sent:[],opens:[],events:[],checkpoint:path.join(dir,'xhs-series-state.json')}
 store.save(true);boot()
}
const status=()=>handlers.seriesStatus()
async function begin(){
 const p=await handlers.seriesInspect()
 await handlers.seriesStart({token:p.token,versions:p.entries.map(e=>e.version),confirm:true})
}
const halt=(end=false)=>handlers.seriesHalt({id:status().id,end})
async function tryStart(){
 try{await begin()}catch(e){env.refused=e.message;return}
 if(timers.size)await tick()
}
function record(ok,extra={}){
 const s=status()
 const c={name:env.name,pass:!!ok,phase:s.phase,reason:s.reason,refused:env.refused,events:env.events,sent:env.sent,opens:env.opens,
  nextIn:s.nextAt==null?null:s.nextAt-now,counts:s.counts,receipts:db.studioReleases.map(x=>({phase:x.phase,button:x.buttonEvent,signal:x.platformSignal})),...extra}
 result.checks.push(c)
 console.log(ok?'PASS':'FAIL',env.name,s.phase,JSON.stringify(c.sent),c.nextIn)
}
async function test(name,fn,responses=[],n=2){
 try{setup(name,responses,n);await fn()}catch(e){result.errors.push({name,error:e.stack});console.log('ERROR',name,e.message)}
}

async function run(){
 await test('control-retry',async()=>{
  await begin();await tick();await tick();await tick()
  record(status().phase==='complete'&&env.sent.join(',')==='0,1'&&env.opens[1].time===30000&&env.opens[2].time===1230000)
 },['miss','review'])
 await test('control-unknown',async()=>{
  await tryStart();record(status().phase==='paused'&&timers.size===0&&env.sent.length===1)
 },['unknown'])
 await test('control-changed-platformUid',async()=>{
  await begin();env.account.platformUid='user-B';await tick();record(!env.sent.length&&timers.size===0)
 })
 await test('control-stop-before-press',async()=>{
  env.beforeSubmit=()=>fs.writeFileSync(path.join(store.DATA_DIR,'STOP'),'')
  await tryStart();record(!env.events.length&&!env.sent.length&&timers.size===0)
 },['pointer'])
 for(const flag of ['identityMismatch','identityUnverified','loginRequired','uidConflict','uidOnlySwap']){
  await test('identity-'+flag,async()=>{
   if(flag==='uidOnlySwap'){delete env.account.platformUid;env.account.uid='user-A'}
   await begin()
   if(flag==='uidConflict'||flag==='uidOnlySwap')env.account.uid='user-B'
   else env.account[flag]=true
   await tick();record(!env.sent.length&&!timers.size)
  })
 }
 await test('identity-new-id-same-platform',async()=>{
  const item=env.spec.items[0]
  const media=await load('release').mediaInfo([path.join(store.DATA_DIR,item.images[0])],true)
  const row=load('release').build(db,[{...item,accountId:env.account.id,name:env.account.name,platform:'xhs'}],media)[0]
  db.studioReleases.push({...row,phase:'published',dispatchedAt:stamp(-3000000)})
  env.account.id='recreated-local'
  await tryStart();record(!env.sent.length,{sameAccountName:true,samePlatformUid:true,historyHasUid:!!row.platformUid})
 })
 for(const type of ['draft-body','draft-image','draft-title']){
  await test('generic-'+type,async()=>{
   const item=env.spec.items[0]
   db.drafts=[{id:'d',kind:'image',title:type==='draft-title'?item.title:'另一个标题',body:type==='draft-body'?item.description:'不同正文',media:[{path:path.join(store.DATA_DIR,type==='draft-image'?item.images[0]:'unused.jpg')}]}]
   db.tasks=[{id:'t',draftId:'d',status:'pending',accountIds:[env.account.id],scheduledAt:stamp(600000)}]
   store.save(true);await tryStart();record(!env.sent.length)
  })
 }
 await test('external-receipt-unrelated-unknown',async()=>{
  db.studioReleases.push({id:'unrelated',platform:'xhs',accountId:env.account.id,phase:'unknown',name:env.account.name,form:{title:'同账号另一篇'},attemptStartedAt:stamp(-5000),clickedAt:stamp(-5000)})
  store.save(true);await tryStart();record(!env.sent.length&&!timers.size)
 })
 await test('generic-recent-submit',async()=>{
  db.tasks.push({id:'prev',status:'submitted',title:'独立稿件',accountIds:[env.account.id],results:[{accountId:env.account.id,platform:'xhs',state:'submitted',at:stamp(-5000)}]})
  await begin();record(status().nextAt>=now+1195000)
 })
 await test('bad-clock',async()=>{
  env.dispatchDelta=-3600000
  await begin();await tick();if(timers.size)await tick()
  record(env.sent.length===1,{timeOfReceiptRelativeToClick:env.dispatchDelta})
 })
 await test('retry-proof-lost-during-preflight',async()=>{
  await begin();await tick()
  env.inPrepare=()=>{db.studioReleases.splice(1);store.save(true)}
  await tick();record(!env.sent.length)
 },['miss'])
 await test('retry-proof-changed-before-submit',async()=>{
  await begin();await tick()
  env.beforeSubmit=()=>{db.studioReleases[1].platformSignal='submitted';store.save(true)}
  await tick();record(!env.sent.length)
 },['miss'])
 await test('retry-proof-duplicate-before-submit',async()=>{
  await begin();await tick()
  env.beforeSubmit=()=>{db.studioReleases.push({...db.studioReleases[1]});store.save(true)}
  await tick();record(!env.sent.length)
 },['miss'])
 for(const k of ['halt','stop-file','expired']){
  await test('pointer-'+k,async()=>{
   if(k==='expired')now=Date.parse(env.spec.endAt)-50
   env.between=()=>{
    if(k==='halt')halt()
    if(k==='stop-file')fs.writeFileSync(path.join(store.DATA_DIR,'STOP'),'')
   }
   await tryStart();record(!env.events.some(([kind])=>kind==='mouseUp'),{inFlight:true})
  },['pointer'])
 }
 await test('receipt-old-no-button',async()=>{
  await tryStart();record(status().phase==='paused'&&timers.size===0,{cardMinute:'09:59',attempt:'10:00:00'})
 },['oldCard'])
 for(const pass of [1,2]){
  await test('checkpoint-window-'+pass,async()=>{
   await begin();if(pass===2)await tick()
   const orig=fs.renameSync
   let injected=0
   fs.renameSync=function(src,dst){
    if(dst===env.checkpoint&&db.studioReleases.length===pass&&db.studioReleases.every(r=>r.phase==='stopped')){
     injected++;throw Error('simulated write failure')
    }
    return orig.apply(this,arguments)
   }
   try{await tick()}finally{fs.renameSync=orig}
   assert.equal(injected,1)
   const stopped=now
   Object.assign(db,loadFromDisk());boot()
   assert(!timers.size)
   await tryStart()
   const elapsed=env.opens.at(-1).time-(stopped-start)
   record(env.opens.length===pass||elapsed>=(pass===1?30000:1200000),{elapsedAfterReconfirm:elapsed,expectedDelay:pass===1?30000:1200000})
  },['miss','miss'])
 }
 await test('pause-in-preflight',async()=>{
  env.inPrepare=()=>halt()
  await tryStart();delete env.inPrepare
  const first=status()
  await tryStart()
  record(env.sent.length===1&&env.sent[0]===0,{pauseState:first.entries[0].state,explicitResume:true})
 })
 await test('control-halt-on-topic-wait',async()=>{
  await begin();await tick();halt();record(!env.sent.length&&timers.size===0)
 },['miss'])

 await test('receipt-old-nonclick-seconds',async()=>{
  now+=30000
  await tryStart();record(status().phase==='paused'&&timers.size===0,{cardMinute:'09:59',attempt:'10:00:30'})
 },['oldCard'])
 await test('receipt-same-minute-no-button',async()=>{
  now+=40000;env.minute='10:00'
  await tryStart();record(status().phase==='paused'&&timers.size===0,{cardMinute:'10:00',attempt:'10:00:40'})
 },['oldCard'])
 await test('receipt-changed-current',async()=>{
  env.beforeSubmit=()=>{
   const r=db.studioReleases[0]
   r.platformSignal='submitted'
   r.history.unshift({phase:'sending',at:stamp(-45000)})
   store.save(true)
  }
  await tryStart();record(!env.sent.length)
 })
 await test('receipt-live-disk-conflict',async()=>{
  env.beforeSubmit=()=>{
   const local=loadFromDisk()
   local.studioReleases.unshift({...local.studioReleases[0],id:'external',channel:'desktop',phase:'unknown',attemptStartedAt:stamp(-40000)})
   fs.writeFileSync(store.DB_FILE,JSON.stringify(local))
  }
  await tryStart();const retained=loadFromDisk().studioReleases.some(x=>x.id==='external')
  record(!env.sent.length&&retained,{retained})
 })
 await test('receipt-uid-overlap',async()=>{
  const item=env.spec.items[0]
  const media=await load('release').mediaInfo([path.join(store.DATA_DIR,item.images[0])],true)
  const row=load('release').build(db,[{...item,accountId:env.account.id,name:env.account.name,platform:'xhs'}],media)[0]
  db.studioReleases.push({...row,phase:'unknown',clickedAt:stamp(-60000)})
  db.accounts.push({...env.account})
  env.account.name='另一个本地名称';env.account.id='alias'
  env.spec.account=env.account.name
  fs.writeFileSync(env.file,JSON.stringify(env.spec))
  store.save(true)
  await tryStart();record(!env.sent.length,{samePlatformUid:true})
 })
 await test('legacy-mismatched-approval',async()=>{
  env.spec.authorized=false;env.spec.dryRun=true
  fs.writeFileSync(env.file,JSON.stringify(env.spec))
  await tryStart();record(!env.sent.length,{freshDialogApproved:true})
 })
 await test('topic-hidden-opacity',async()=>{
  const el=(innerText,opacity='1')=>({innerText,opacity,getClientRects:()=>[{}],closest:()=>null,querySelectorAll:()=>[]})
  const edit=el('正文 #漫步'),name=el('#漫步','0'),row=el('#漫步 100 浏览','0')
  let selected=false
  row.click=()=>{selected=true};row.matches=()=>false
  name.closest=s=>s==='.item'?row:s==='.tippy-box'?{getAttribute:()=>'visible'}:null
  const nodes={'.name-box':[el('样例')],'.tiptap.ProseMirror[contenteditable=true]':[edit],'.tiptap.ProseMirror .suggestion':[el('#漫步')],'.tippy-box .items .item .name':[name]}
  const doc={activeElement:edit,querySelectorAll:s=>nodes[s]||[]}
  const step=Function('document','location','getComputedStyle','return ('+topicStep.toString()+')')(doc,{origin:'https://creator.xiaohongshu.com',pathname:'/publish/publish'},e=>({visibility:'visible',opacity:e.opacity}))
  const v=step({name:'样例',action:'pick',query:'漫步',description:'正文',topics:['漫步'],i:0})
  record(!selected,{selected,v})
 })

 await test('topic-captcha',async()=>{
  const doc={activeElement:null,querySelectorAll(s){return this.elements[s]||[]}}
  const el=innerText=>({innerText,getClientRects:()=>[{}],closest:()=>null,querySelectorAll:()=>[]})
  const ed=el('正文 #手作');doc.activeElement=ed
  doc.elements={'.name-box':[el('样例')],'.tiptap.ProseMirror[contenteditable=true]':[ed],'.tiptap.ProseMirror .suggestion':[el('#手作')],'[class*=captcha],iframe[src*=captcha]':[el('安全验证')]}
  const step=Function('document','location','getComputedStyle','return ('+topicStep.toString()+')')(doc,{origin:'https://creator.xiaohongshu.com',pathname:'/publish/publish'},()=>({visibility:'visible'}))
  const t={async call(fn,a){if(a.action==='focus')return {prefix:''};if(a.action==='retry')return {ok:true};return step(a)},guard(){},async until(fn,msg){if(!await fn())throw Error(msg)}}
  let msg,code
  try{await addTopics(t,{insertText(v){doc.elements['.tiptap.ProseMirror .suggestion'][0].innerText=v;ed.innerText='正文 '+v}},'样例',{description:'正文',topics:['手作']})}catch(e){msg=e.message;code=e.code}
  record(!!msg&&code!=='XHS_TOPIC_MISS',{msg,code})
 })
}
run().catch(e=>result.errors.push({error:e.stack})).finally(()=>{
 Module._load=originalLoad
 result.endHashes=fingerprint()
 result.changed=files.filter(f=>result.endHashes[f]!==result.hashes[f])
 result.failures=result.checks.filter(c=>!c.pass).map(c=>c.name)
 fs.writeFileSync(path.join(out,'audit.json'),JSON.stringify(result,null,2))
 console.log(out,{checks:result.checks.length,failures:result.failures.length,errors:result.errors.length,external:result.external,changed:result.changed})
 process.exitCode=result.external||result.errors.length||result.changed.length||result.checks.length!==35?2:result.failures.length?1:0
})
