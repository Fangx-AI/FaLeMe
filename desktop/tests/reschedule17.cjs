'use strict'
// Offline regression, using only the exported program and a new temporary library.
// Usage: node tests/reschedule17.cjs (Windows, local Playwright and headless Chromium)
const fs=require('fs'),path=require('path'),net=require('net'),assert=require('assert/strict')
const app=path.resolve(__dirname,'../app')
const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'reschedule17-'))
const shell=process.env.RESCHEDULE_CHROMIUM || process.env.BROWSER_BIN || path.join(process.env.LOCALAPPDATA,'ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe')
const {chromium}=require(process.env.RESCHEDULE_PLAYWRIGHT || path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
for(const k of Object.keys(process.env))if(/^(?:https?|all)_proxy$|^DOUYA_|^DY_SHOT|^ELECTRON_|^STUDIO_|^NODE_OPTIONS$|^FALEME_/i.test(k))delete process.env[k]
const port=19648,url='http://127.0.0.1:'+port
Object.assign(process.env,{USERPROFILE:dir,HOME:dir,LOCALAPPDATA:dir,APPDATA:dir,TMP:dir,TEMP:dir,TMPDIR:dir,NO_PROXY:'*',DOUYA_DATA_DIR:dir,DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_NO_OPEN:'1',DOUYA_PORT:String(port),DOUYA_PORT_FILE:path.join(dir,'port.txt')})
const load=k=>require(path.join(app,'main',k))
const report={requests:[],errors:[],external:0,platformCalls:0,subprocess:[]}
let browser,server
async function run(){
 assert.equal(load('data-location').dir,dir)
 browser=await chromium.launch({headless:true,executablePath:shell,args:['--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 const deny=()=>{report.external++;throw Error('offline only')}
 const connect=net.Socket.prototype.connect,listen=net.Server.prototype.listen
 net.Socket.prototype.connect=function(...a){let o=Array.isArray(a[0])?a[0][0]:a[0];if(o?.path||(o?.host||a[1])!=='127.0.0.1'||Number(o?.port||o)!==port)return deny();return connect.apply(this,a)}
 net.Server.prototype.listen=function(...a){assert.equal(a[0],port);assert.equal(a[1],'127.0.0.1');return listen.apply(this,a)}
 for(const k of ['spawn','exec','execFile','spawnSync','execSync','execFileSync','fork'])require('child_process')[k]=exe=>{
   report.subprocess.push(path.basename(String(exe)));throw Error('no subprocess')
 }
 global.fetch=deny;require('dgram').createSocket=deny
 const store=load('store'),{db}=store
 assert.equal(db.accounts.length+db.drafts.length+db.tasks.length,0)
 const refuse=()=>{report.platformCalls++;throw Error('No publishing')}
 const moduleFile=require.resolve(path.join(app,'main/publisher'))
 require.cache[moduleFile]={id:moduleFile,filename:moduleFile,loaded:true,exports:{publishOne:refuse,checkLogin:refuse,openLogin:refuse}}
 const names=['春山编辑室','南湖周刊','青川游记','城市手帐','向阳读书会','花园笔记','西山日记','江南茶室','林间速写','星河来信','山海周报','小城画报']
 db.accounts=names.map((name,i)=>({id:'case'+(i+1),name,platform:i<2?'douyin':'xhs',loginState:'ok',lastLoginAt:new Date().toISOString(),groups:[]}))
 Object.assign(db.settings,{autoClick:false,pubMinGapSec:0,pubPlatformPerMin:0})
 store.save(true)
 load('mix').ffmpegPath=()=>null // Inert fixtures have no streams to probe.
 const srv=load('server'),api=srv.api;server=srv.server
 if(!server.listening)await require('events').once(server,'listening')
 assert.equal(server.address().port,port)
const file = (name,contents=name)=>{
   const full=path.join(store.UPLOAD_DIR,name)
   fs.writeFileSync(full,contents)
   return full
 }
 const future=(minutes=60)=>new Date(Date.now()+minutes*60000).toISOString()
 const disk=()=>JSON.parse(fs.readFileSync(store.DB_FILE,'utf8'))
 const ids=['case1']
 let n=0
 const makeDraft=(kind,extra={})=>{
   const title='样稿'+(++n)+kind
   return api['drafts.save']({kind,title,body:title+' 正文',media:[file(title+(kind==='image'?'.png':'.mp4'))],...extra})
 }
 const options=(d,extra={})=>({draftId:d.id,draftIds:[d.id],platforms:['douyin'],accountIds:ids,scheduledAt:future(),startAt:future(),...extra})
 async function paused(d,method='tasks.batchMultipost',extra={}) {
   db.accounts[0].pauseUntil=future(180)
   let result
   try { result=await api[method](options(d,extra)) }
   finally { delete db.accounts[0].pauseUntil;store.save(true) }
   assert.equal(result.skipped.length,1)
   const row=db.multipostSkips.at(-1)
   assert.deepEqual(row.accountIds,ids)
   assert.equal(row.draftId,result.draftId||d.id)
   assert.deepEqual(disk().multipostSkips.at(-1),row)
   return row
 }
 const params=sk=>({skipId:sk.id,draftId:sk.draftId,accountIds:ids,scheduledAt:future()})
 const preview=api['schedule.previewSkip'],submit=api['schedule.rescheduleSkip']
 const confirm=input=>({...input,confirmationId:preview(input).confirmationId})
 const status=sk=>db.multipostSkips.find(s=>s.id===sk.id).status
 function failSave(fn) {
   const rename=fs.renameSync
   fs.renameSync=function(a,b,...args) {
     if (b===store.DB_FILE) throw Error('expected test write failure')
     return rename.call(this,a,b,...args)
   }
   try { assert.throws(fn,/未保存|保存失败/) }
   finally { fs.renameSync=rename }
 }
 const ctx=await browser.newContext({viewport:{width:1280,height:820},serviceWorkers:'block'})
 await ctx.route('**/*',route=>{if(route.request().url().startsWith(url+'/'))return route.continue();report.external++;return route.abort()})
 await ctx.routeWebSocket('**/*',ws=>ws.close())
 const p=await ctx.newPage();p.setDefaultTimeout(20000)
 p.on('pageerror',e=>report.errors.push(e.stack||e.message))
 p.on('request',r=>{if(r.url()===url+'/api/rpc')report.requests.push(r.postDataJSON().method)})
 const button=(name,root=p)=>root.getByRole('button',{name,exact:true})
 const click=async(name,root)=>button(name,root).click()
 const open=route=>p.evaluate(route=>window.DY.openTab(route),route)
 const row=d=>p.locator('[data-skip-card] tr').filter({hasText:d.title})
 const modal=p.locator('#modal')
 const rpcReply=method=>p.waitForResponse(r=>r.url()===url+'/api/rpc'&&r.request().postDataJSON().method===method)
 async function finish(sk,kind,name='春山编辑室',id='case1') {
   await click('核对排期',modal)
   await button('排进去',modal).waitFor()
   const text=await modal.innerText()
   assert.ok(text.includes(name)&&!text.includes(id==='case1'?'南湖周刊':'春山编辑室'),text)
   const details=modal.locator('.skip-confirmation')
   assert.equal(await details.locator('dt').first().innerText(),'账号')
   assert((await details.locator('dd').first().innerText()).includes(name))
   assert.equal(await details.locator('dt').nth(1).innerText(),'时间')
   assert((await details.locator('dd').nth(1).innerText()).includes(':'))
   assert.ok(text.includes(kind==='image'?'核对图文重排':'核对视频重排'))
   const [reply]=await Promise.all([rpcReply('schedule.rescheduleSkip'),click('排进去',modal)])
   const result=await reply.json()
   assert.ok(result.ok,result.error)
   const task=disk().tasks.find(t=>t.id===result.data.id)
   assert.deepEqual(task.accountIds,[id])
   assert.equal(task.status,'pending')
   assert.equal(task.manualOnly,true)
   if(kind==='image')assert.ok(task.deliveryCheck?.content)
   assert.equal(status(sk),'rescheduled')
   assert.equal(disk().multipostSkips.find(r=>r.id===sk.id).taskId,task.id)
   await modal.waitFor({state:'hidden'})
   return task
 }
 for(const kind of ['image','video']){
   const d=makeDraft(kind),sk=await paused(d)
   await p.goto(url+'/#/calendar')
   await p.locator('.cal-grid').waitFor()
   if(new Date(sk.targetAt).getMonth()!==new Date().getMonth())await click('下月 ›')
   await p.locator('.cal-skip').first().waitFor()
   const filters=p.locator('details.calendar-filters')
   if(!await filters.evaluate(e=>e.open))await filters.locator('summary').click()
   assert.equal(await filters.locator('.chip').count(),12)
   await filters.locator('.chip').last().click()
   assert.equal(await p.locator('.cal-skip').count(),0)
   await click('清空筛选')
   await p.locator('.cal-cell:has(.cal-skip) .cal-num').first().click()
   await button('重新排期',modal).first().waitFor()
   assert.ok((await modal.innerText()).includes(d.title))
   const item=modal.locator('.tpl-row').filter({hasText:d.title})
   assert.match(await item.innerText(),/春山编辑室/)
   await click('重新排期',item)
   await click('核对排期',modal)
   await button('排进去',modal).waitFor()
   await Promise.all([rpcReply('schedule.cancelSkipPreview'),click('取消',modal)])
   assert.equal(status(sk),'open')
   await open('review')
   assert.match(await row(d).innerText(),/春山编辑室/)
   db.accounts[0].pauseUntil=future()
   await click('重新排期',row(d))
   assert.ok(!(await modal.innerText()).includes('南湖周刊'))
   const [refused]=await Promise.all([rpcReply(kind==='image'?'tasks.previewImage':'schedule.previewSkip'),click('核对排期',modal)])
   assert.equal((await refused.json()).ok,false)
   assert.equal(status(sk),'open')
   assert.ok(!db.tasks.some(t=>t.skipId===sk.id))
   await click('取消',modal)
   delete db.accounts[0].pauseUntil
   await click('重新排期',row(d))
   await finish(sk,kind)
   console.log('OK calendar, review, cancel and reschedule',kind)
   const replacement=makeDraft(kind,{cover:file(kind+'旧封面.png')})
   const old=await paused(replacement,'publish.multipost')
   const route='pub-'+kind
   await open(route)
   if(kind==='image'){
     await p.locator('#pub-file-pub-image').setInputFiles({name:'旧图.png',mimeType:'image/png',buffer:Buffer.from('old')})
     await p.locator('.pw-name').first().waitFor()
     await p.locator('[aria-label="图文标题"]').fill('未保存')
     await click('移除第 1 张图片')
     await button('撤销移除').waitFor()
   }
   await p.evaluate(route=>{
     const pub=window.DY.state.pub[route]
     pub.title='未保存';pub.cover={path:'old.png'};pub.accountIds=['case2'];pub.autoVideo=true
     if(route==='pub-video')pub.media.push({name:'旧视频.mp4',path:'old.mp4'})
   },route)
   await open('review')
   // The skips RPC can complete before the editor receives the state SSE.
   await row(replacement).waitFor()
   await p.evaluate(id=>{window.DY.state.drafts=window.DY.state.drafts.filter(x=>x.id!==id)},replacement.id)
   await click('换素材',row(replacement))
   await click('取消换素材')
   assert.equal(await p.evaluate(r=>window.DY.state.pub[r].title,route),'未保存')
   await click('换素材',row(replacement))
   await button('保存并重排').waitFor()
   const pub=await p.evaluate(r=>window.DY.state.pub[r],route)
   assert.deepEqual([pub.title,pub.media,pub.cover,pub.accountIds,pub.autoVideo],[replacement.title,[],null,[],false])
   assert.equal(await button('撤销移除').count(),0)
   const asset='新素材'+(kind==='image'?'.png':'.mp4')
   await p.locator('#content .upload-card input').first().setInputFiles({name:asset,mimeType:kind==='image'?'image/png':'video/mp4',buffer:Buffer.from('replacement '+kind)})
   await p.getByText(asset,{exact:true}).waitFor()
   if(kind==='video'){
     await p.locator('#content .upload-card input').last().setInputFiles({name:'新封面.png',mimeType:'image/png',buffer:Buffer.from('new cover')})
     await p.getByText('封面 · 新封面.png').waitFor()
   }
   await click('保存并重排')
   await button('核对排期',modal).waitFor()
   assert.equal(status(old),'open')
   const task=await finish(old,kind)
   assert.notEqual(task.draftId,replacement.id)
   const copy=disk().drafts.find(x=>x.id===task.draftId)
   assert.ok(copy.media[0].path.endsWith(asset))
   if(kind==='video')assert.ok(copy.cover.endsWith('新封面.png'))
   else assert.equal(copy.cover,'')
   assert.ok(replacement.cover.endsWith('旧封面.png'))
   const restored=await p.evaluate(r=>window.DY.state.pub[r],route)
   assert.deepEqual([restored.title,restored.cover.path,restored.accountIds],['未保存','old.png',['case2']])
   await open('drafts')
   const card=p.locator('.dk-body').filter({hasText:d.title}).first()
   await click('继续编辑',card)
   await click('取消',modal)
   assert.equal(await p.evaluate(r=>window.DY.state.pub[r].title,route),'未保存')
   await click('继续编辑',card)
   await click('放弃修改并切换',modal)
   await p.locator('#content[data-route="'+route+'"]').waitFor()
   const switched=await p.evaluate(r=>window.DY.state.pub[r],route)
   assert.deepEqual([switched.title,switched.cover,switched.accountIds,switched.media[0].path],[d.title,null,[],d.media[0].path])
   assert.equal(await button('撤销移除').count(),0)
   console.log('OK replacement through new task',kind)
 }
 const legacy=makeDraft('video')
 const old={at:future(),draftId:legacy.id,platform:'douyin',reason:'旧数据'}
 db.multipostSkips.push(old);store.save(true)
 await open('review')
 await click('重新排期',row(legacy))
 assert.equal(await modal.locator('input:checked').count(),0)
 await click('核对排期',modal)
 assert.equal(await button('排进去',modal).count(),0)
 await modal.locator('input[value=case2]').check()
 const legacyRow=Object.values(api['schedule.skips']({}).days).flat().find(r=>r.draftId===legacy.id)
 await finish({...legacyRow},'video','南湖周刊','case2')
 console.log('OK legacy explicit selection')
 const batchDraft=makeDraft('image')
 const batchSkip=await paused(batchDraft)
 await open('review')
 await row(batchDraft).locator('input[type=checkbox]').check()
 const [picker]=await Promise.all([p.waitForEvent('filechooser'),click('批量换素材')])
 await picker.setFiles({name:'批量.png',mimeType:'image/png',buffer:Buffer.from('bulk image')})
 const [saved]=await Promise.all([rpcReply('schedule.replaceSkipMedia'),click('保存新素材',modal)])
 assert.ok((await saved.json()).ok)
 assert.equal(status(batchSkip),'open')
 await row(batchDraft).locator('input:not(:checked)').waitFor()
 await click('重新排期',row(batchDraft))
 const bulkTask=await finish(batchSkip,'image')
 assert.notEqual(bulkTask.draftId,batchDraft.id)
 assert.ok(db.drafts.find(d=>d.id===bulkTask.draftId).media[0].path.endsWith('批量.png'))
 console.log('OK bulk replacement through reschedule')
 assert.deepEqual(report.errors,[])
 assert.ok(report.requests.includes('tasks.previewImage'))
 assert.equal(report.requests.includes('tasks.create'),false)
 await ctx.close()
for (const kind of ['image','video']) {
   const a=db.accounts[0]
   const d=makeDraft(kind),sk=await paused(d),input=params(sk)
   const before=db.tasks.length
   a.pauseUntil=future(120)
   assert.throws(()=>preview(input))
   assert.throws(()=>preview({...input,accountIds:['case2']}))
   delete a.pauseUntil
   assert.throws(()=>preview({...input,accountIds:['case1','case2']}))
   assert.throws(()=>preview({...input,accountIds:[]}))
   assert.throws(()=>submit(input))
   assert.throws(()=>api['schedule.skipMark']({ids:[sk.id],status:'rescheduled'}))
   api['media.check']({draftId:d.id,platform:'douyin'})
   assert.equal(status(sk),'open')
   for (const change of [{draftId:'other'},{skipId:'other'},{accountIds:['case2']},
       {accountIds:['case1','case2']},{scheduledAt:future(90)}]) {
     const req=confirm(input)
     assert.throws(()=>submit({...req,...change}))
     assert.throws(()=>submit(req))
   }
   const orphan=confirm(input)
   db.accounts.shift()
   assert.throws(()=>submit(orphan))
   db.accounts.unshift(a)
   const changed=confirm(input)
   a.uid='other'
   assert.throws(()=>submit(changed))
   delete a.uid
   const modified=confirm(input)
   d.body+='new'
   assert.throws(()=>submit(modified))
   const edited=confirm(input)
   const source=d.media[0].path
   const bytes=fs.readFileSync(source)
   fs.writeFileSync(source,Buffer.alloc(bytes.length,123))
   assert.throws(()=>submit(edited))
   fs.writeFileSync(source,bytes)
   const canceled=confirm(input)
   api['schedule.cancelSkipPreview'](canceled)
   assert.throws(()=>submit(canceled))
   const failed=confirm(input)
   failSave(()=>submit(failed))
   assert.throws(()=>submit(failed))
   assert.equal(status(sk),'open')
   assert.equal(disk().multipostSkips.at(-1).status,'open')
   assert.equal(db.tasks.length,before)
   assert.equal(disk().tasks.length,before)
   const first=confirm(input),second=confirm(input)
   const task=submit(first)
   assert.deepEqual(task.accountIds,ids)
   assert.throws(()=>submit(first))
   assert.throws(()=>submit(second))
   assert.equal(status(sk),'rescheduled')
   assert.equal(disk().tasks.length,before+1)
   assert.equal(db.tasks.length,before+1)
   console.log('OK unavailable, tamper, replay, identity, write failure and single success',kind)

   const part=makeDraft(kind)
   const missing=await paused(part,'publish.multipost',{accountIds:['case1','case2'],perPlatform:{douyin:{title:'平台'+part.title}}})
   assert.deepEqual(db.tasks[0].accountIds,['case2'])
   const accepted=submit(confirm(params(missing)))
   assert.equal(accepted.title,'平台'+part.title)
   assert.deepEqual(accepted.accountIds,['case1'])
   assert.equal(db.drafts.find(x=>x.id===accepted.draftId).title,accepted.title)
   const multi=makeDraft(kind,{media:[file('one-'+kind+(kind==='video'?'.mp4':'.png')),file('two-'+kind+(kind==='video'?'.mp4':'.png'))]})
   db.settings.limits={douyin:{videoMaxCount:1,imgMaxCount:1}}
   for (const method of ['tasks.batchMultipost','publish.multipost']) {
     const r=await api[method](options(multi))
     assert.match(r.skipped[0].reason,/素材/)
     assert.deepEqual(db.multipostSkips.at(-1).accountIds,ids)
     assert.throws(()=>preview(params(db.multipostSkips.at(-1))))
   }
   const target=db.multipostSkips.at(-1)
   const asset=file('new-'+kind+(kind==='video'?'.mp4':'.png'))
   const replace=()=>api['schedule.replaceSkipMedia']({items:[{skipId:target.id,draftId:multi.id}],media:[asset]})
   const count=db.drafts.length
   failSave(replace)
   assert.equal(db.drafts.length,count)
   assert.equal(db.multipostSkips.at(-1).draftId,multi.id)
   assert.equal(disk().multipostSkips.at(-1).draftId,multi.id)
   const [updated]=replace()
   assert.equal(status(target),'open')
   assert.equal(db.multipostSkips.at(-2).draftId,multi.id)
   assert.notEqual(updated.draftId,multi.id)
   assert.equal(submit(confirm(params(updated))).draftId,updated.draftId)
   db.settings.limits={}
   console.log('OK partial targets, platform edits and media gate',kind)
 }
 const tplDraft=makeDraft('video')
 const skipCount=db.multipostSkips.length
 const multiResult=await api['tasks.batchMultipost'](options(makeDraft('video'),{platforms:['douyin','xhs']}))
 assert.equal(multiResult.count,1)
 assert.equal(multiResult.skipped.length,1)
 assert.equal(db.multipostSkips.length,skipCount)
 db.templates=[{...tplDraft,id:'temp',platforms:['douyin'],name:'临时模板'}]
 const templateSkip=await paused(tplDraft,'tasks.batchByTemplate',{templateId:'temp',at:future()})
 assert.deepEqual(submit(confirm(params(templateSkip))).accountIds,ids)
 const d=makeDraft('video')
 db.settings.pubMinGapSec=60
 const r=await api['publish.multipost'](options(d))
 assert.match(r.skipped[0].reason,/间隔/)
 assert.deepEqual(db.multipostSkips.at(-1).accountIds,ids)
 db.settings.pubMinGapSec=0
 console.log('OK template and publish pace skip')


 assert.deepEqual(report.subprocess,[])
 assert.equal(report.external+report.platformCalls,0)
}
run().catch(e=>{report.executionError=e.message;console.error(e.stack);process.exitCode=1}).finally(async()=>{
 console.log({errors:report.errors,external:report.external,platformCalls:report.platformCalls,subprocess:report.subprocess})
 if(browser)await browser.close();if(server)server.close()
 fs.rmSync(dir,{force:true,recursive:true,maxRetries:4,retryDelay:200})
 process.exit(process.exitCode||0)
})
