'use strict'
// Standalone packaging check: generated manuscript -> preload -> actual desktop IPC
// registration -> production store -> retry -> persisted per-account records.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),Module=require('node:module')
const root=path.resolve(__dirname,'..'),app=path.resolve(process.env.REVIEWAPP||path.join(root,'app')),main=path.join(app,'main')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'bridge17-'))
const original=Module._load,baseDate=Date
let now=Date.parse('2035-02-01T14:01:00+08:00')
global.Date=class extends baseDate{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}
for(const k of Object.keys(process.env))if(/proxy|^DOUYA_|^STUDIO_|^NODE_OPTIONS$|^FALEME_|^ELECTRON_/i.test(k))delete process.env[k]
for(const key of ['TEMP','TMP','TMPDIR','USERPROFILE','HOME','LOCALAPPDATA','APPDATA','DOUYA_DATA_DIR'])process.env[key]=temp
Object.assign(process.env,{DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_NO_OPEN:'1',DOUYA_TEST_NO_LISTEN:'1',NO_PROXY:'*'})
let contacts=0
function deny(){contacts++;throw Error('offline only')}
require('net').Socket.prototype.connect=require('net').Server.prototype.listen=global.fetch=deny
for(const k of ['spawn','fork','execFile','exec','execFileSync','execSync','spawnSync'])require('child_process')[k]=deny
const calls=[],stages=[],fns=new Map(),exposed={},timers=new Set()
const tick=async()=>{const t=[...timers].sort((a,b)=>a.due-b.due)[0];assert(t);timers.delete(t);now=t.due;await t.fn()}
const account={id:'virtual',name:'本地手工社',platform:'xhs',uid:51,groups:['编辑组'],loginState:'ok'}
const frame={url:'http://127.0.0.1:19734/ui/index.html'}
const win={isDestroyed:()=>false,webContents:{mainFrame:frame,send(){}}}
const ev={sender:win.webContents,senderFrame:frame}
const plan=path.join(temp,'batch.json')
const electron={
 ipcMain:{handle(n,fn){assert(!fns.has(n));fns.set(n,fn)}},
 ipcRenderer:{invoke:async(n,arg)=>{calls.push(n);assert(fns.has(n));return fns.get(n)(ev,structuredClone(arg))},on(){},removeListener(){}},
 contextBridge:{exposeInMainWorld:(name,api)=>{exposed[name]=api}},
 dialog:{showOpenDialog:async()=>({filePaths:[plan]}),showMessageBox:async()=>({response:1})},
 BrowserWindow:deny
}
const load=n=>require(path.join(main,n))
const actions=[]
Module._load=function(k,parent,...args){
 if(k==='electron')return electron
 if(/studio-pipe|agent-link|agent-mcp|studio-cli|xhs-background/.test(k))return deny()
 if(parent?.filename===path.join(main,'release-desktop.js')){
  if(k==='./direct-check')return {check:async()=>({name:account.name,phase:'online',route:'DIRECT',globalDirect:true,envClean:true})}
  if(k==='./release-electron')return {prepare:async(job,row)=>{
   job.guard('preparing')
   stages.push([row.seriesIndex,row.seriesAttempt,Date.now()])
   if(stages.length===1)throw Object.assign(Error('未找到已有话题 #花艺'),{code:'XHS_TOPIC_MISS',topic:'花艺'})
   return {inspect:async()=>{},detail:'预检样例',submit:async()=>{
    job.guard('sending')
    actions.push(row.id)
    return {phase:'published',buttonEvent:'click',platformSignal:'submitted',dispatchedAt:new Date().toISOString()}
   }}
  }}
 }
 return original.call(this,k,parent,...args)
}
async function run(){
 const store=load('store')
 assert.equal(store.DATA_DIR,temp)
 assert.equal(store.db.accounts.length,0)
 store.db.accounts=[account];store.db.tasks=[]
 store.save(true)
 const docs=['餐桌花艺','春日花架'].map((title,i)=>{
  const file=path.join(temp,'article-'+i+'.json')
  const image='new-'+i+'.png'
  fs.copyFileSync(path.join(app,'ui',i?'icon.png':'faleme.png'),path.join(temp,image))
  fs.writeFileSync(file,JSON.stringify({account:account.name,ai:false,original:true,title,description:'作品 '+i,topics:['花艺'],collection:'',images:[image]}))
  return file
 })
 const count=await require(path.join(root,'build-series.cjs')).assemble({files:docs,out:plan,startAt:'2035-02-01T14:01:00+08:00',endAt:'2035-02-01T19:40:00+08:00',group:'编辑组',intervalMinutes:20,allowSkip:false})
 assert.equal(count,2);assert.equal(stages.length,0)
 global.setTimeout=(fn,ms)=>{const t={fn,due:now+ms};timers.add(t);return t}
 global.clearTimeout=t=>timers.delete(t)
 const attach=load('bridge-desktop').attach
 attach({win,port:()=>19734,partitionFor:deny,otherBusy:()=>false})
 load('preload')
 const api=exposed.dyWin.release
 assert.equal((await api.seriesStatus()).phase,'idle')
 for(const action of ['seriesStart','seriesInspect','seriesStatus','seriesHalt']){
  const handle=fns.get('bridge:'+action)
  assert.equal(typeof handle,'function')
  assert.throws(()=>handle({...ev,senderFrame:{url:frame.url}}),/主窗口/)
  const url=frame.url;frame.url='http://127.0.0.1:19511/'
  assert.throws(()=>handle(ev),/主窗口/)
  frame.url=url
 }
 assert(![...fns.keys()].some(x=>/agent|studio-cli|studio-pipe/.test(x)))
 const info=await api.seriesInspect()
 assert.equal(info.entries.length,2)
 assert.equal(stages.length,0)
 assert(!JSON.stringify(info).includes(temp.replaceAll('\\','\\\\')))
 const consent={token:info.token,versions:info.entries.map(x=>x.version),confirm:true}
 await api.seriesStart(consent)
 await assert.rejects(api.seriesStart(consent))
 await tick()
 const first=await api.seriesStatus()
 assert.equal(first.counts.retry,1);assert.equal(first.nextAt-now,30000)
 assert.equal(actions.length,0);assert.equal(store.reload().studioReleases.length,1)
 await tick();const next=await api.seriesStatus()
 assert.equal(next.counts.published,1);assert.equal(next.nextAt-now,20*60000)
 await tick()
 const last=await api.seriesStatus()
 assert.equal(last.phase,'complete');assert.equal(last.counts.published,2)
 const rows=store.reload().studioReleases
 assert.equal(rows.length,3);assert.equal(rows[1].reopenedFrom,rows[2].id)
 assert.equal(rows[1].version,rows[2].version)
 assert.equal(actions.length,2);assert.equal(timers.size,0)
 assert.deepEqual(stages.map(([i,pass])=>[i,pass]),[[0,1],[0,2],[1,1]])
 const receipts=load('release').records(store.db)
 assert.deepEqual(receipts.map(x=>x.status),['done','done','cancelled'])
 const backup=load('portable').portable(store.db)
 assert(!('xhsSeries' in backup||'token' in backup))
 assert.equal(contacts,0)
 const report={calls,stages,submissions:actions.length,receipts:receipts.map(x=>x.status),contacts}
 fs.writeFileSync(path.join(temp,'check.json'),JSON.stringify(report,null,2))
 console.log('PASS isolated builder, real store, preload and guarded main handler',JSON.stringify(report),path.basename(temp))
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>Module._load=original)
