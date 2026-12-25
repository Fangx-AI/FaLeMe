'use strict'
// Standalone: NODE_PATH must include Playwright. BROWSER_BIN and REVIEWAPP are optional.
// Keep UI, server, scheduler, publisher, and verification. Emulate only external platform I/O.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),app=path.resolve(process.env.REVIEWAPP||path.join(root,'app'))
const out=path.join(root,'output','dual'),port=19590,url='http://127.0.0.1:'+port
fs.mkdirSync(out,{recursive:true})
const dir=fs.mkdtempSync(path.join(out,'run-'))
for(const k in process.env)if(/^(https?|all)_proxy$/i.test(k))delete process.env[k]
Object.assign(process.env,{NO_PROXY:'*',TEMP:dir,TMP:dir,TMPDIR:dir,DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_DATA_DIR:dir,
 DOUYA_PORT:String(port),DOUYA_PORT_FILE:path.join(dir,'port.txt'),DOUYA_TEST_NO_LISTEN:'0',DOUYA_NO_OPEN:'1'})
const {chromium}=require('playwright')
const load=name=>require(path.join(app,'main',name))
const evidence={steps:[],screens:[],blocked:0,errors:[],launcher:'Playwright headless browser, offline platform adapters'}
const log=s=>{evidence.steps.push(s);console.log(s)}
const save=async(page,name)=>{await page.screenshot({path:path.join(out,name+'.png')});evidence.screens.push(name)}
const allowed=u=>u.startsWith(url+'/')
let browser,p,server,creates=0,runs=0
const listen=net.Server.prototype.listen,connect=net.Socket.prototype.connect
net.Server.prototype.listen=function(...args){
 assert.equal(args[0],port);assert.equal(args[1],'127.0.0.1')
 return listen.apply(this,args)
}
net.Socket.prototype.connect=function(...args){
 const o=Array.isArray(args[0])?args[0][0]:args[0]
 if(typeof o==='object'&&o?.path)throw Error('socket paths disabled')
 if((o?.host||args[1])!=='127.0.0.1'||Number(o?.port||o)!==port)throw Error('Only isolated loopback connections allowed')
 return connect.apply(this,args)
}
async function isolated(){
 const ctx=await browser.newContext({viewport:{width:1536,height:920},serviceWorkers:'block'})
 await ctx.route('**/*',route=>{
  if(allowed(route.request().url()))return route.continue()
  evidence.blocked++;return route.abort()
 })
 await ctx.routeWebSocket('**/*',ws=>ws.close())
 ctx.on('page',pg=>pg.on('pageerror',err=>evidence.errors.push(err.message.slice(0,100))))
 return ctx
}
const ids=['qa-douyin','qa-xhs'],names=['江岸影像社','江岸生活志'],platforms=['douyin','xhs']
const clicks=[],reads=[],opens=[],forms=[],failures=[],requests=[]
const title='沿江散步，遇见日落',body='沿着江岸往西走。太阳落到桥的另一边，水面还留着一条金色的路。'
const sha=buf=>require('node:crypto').createHash('sha256').update(buf).digest('hex')
const images=['meadow.png','faleme.png'].map(file=>fs.readFileSync(path.join(app,'ui',file)))
const order=images.map(sha)
function check(cond,why){if(!cond)failures.push(why)}
async function mockPlatforms(){
 Object.assign(load('chrome'),{
   findChrome:()=>'',hasCookie:async()=>({ok:true}),launchForAccount:async(account,settings)=>{
     assert.equal(account.platform,platforms[ids.indexOf(account.id)])
     assert.equal(settings.autoClick,false)
     opens.push(account.id)
     const page={id:account.id,setDefaultTimeout(){},async goto(){},url:()=>'about:blank',
       async screenshot(){},async title(){return title},async content(){return ''},async waitForFunction(){},
       async evaluate(fn,arg){return arg?{hasOriginal:true,collectionOK:true,aiOK:true,originalOK:true}:''}}
     return {newPage:async()=>page,close:async()=>{}}
   }
 })
 for(const platform of platforms)Object.assign(load('platforms').get(platform),{
   async pickKind(){},
   async upload({page},files){
    page.hashes=files.map(file=>{
     assert(path.resolve(file).startsWith(dir+path.sep));return sha(fs.readFileSync(file))
    })
   },
   async fillForm({page},form){forms.push([page.id,platform,form.accountName,form.title,form.body,form.isVideo,page.hashes])},
   async submit(){failures.push('未授权自动提交');throw Error('Automatic submit forbidden')},
   async waitPublished({page,settings}){
    assert.equal(settings.autoClick,false)
    // Exactly one simulated manual user gesture on each in-memory platform.
    clicks.push(page.id)
    if(page.id===ids[1])throw Error('ECONNRESET')
    return true
   }
 })
 load('scrape').fetchWorks=async id=>{
  reads.push(id)
  if(id!==ids[0])throw Error('ECONNRESET')
  return {fresh:[{title,url:'https://www.douyin.com/note/1234567890123456789',visibility:'public',time:new Date().toISOString()}]}
 }
}
async function run(){
 assert.equal(load('data-location').dir,dir)
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_BIN||undefined,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 const deny=()=>{throw Error('Offline test: external I/O disabled')}
 for(const method of ['spawn','exec','execFile','spawnSync','execSync','execFileSync','fork'])require('node:child_process')[method]=deny
 require('node:dgram').createSocket=deny
 global.fetch=deny
 const store=load('store'),db=store.db
 assert.equal(db.accounts.length+db.tasks.length+db.drafts.length,0)
 await mockPlatforms()
 db.accounts=ids.map((id,i)=>({id,name:names[i],platform:platforms[i],loginState:'ok'}))
 Object.assign(db.settings,{autoClick:false,stepDelayMs:1,pubMinGapSec:0,pubPlatformPerMin:0,retry:{maxAttempts:2,backoffSec:0}})
 store.save(true)
 server=load('server').server
 if(!server.listening)await require('node:events').once(server,'listening')
 assert.equal(server.address().port,port)
 p=await (await isolated()).newPage()
 p.setDefaultTimeout(4600)
 p.on('request',req=>{if(req.url()===url+'/api/rpc'){
  const method=req.postDataJSON()?.method
  if(method==='tasks.create')creates++
  if(method==='tasks.run')runs++
  if(/^(tasks\.|verify\.)/.test(method)&&!['tasks.list','verify.get'].includes(method))requests.push(method)
 }})
 const folder=path.join(dir,'沿江散步')
 fs.mkdirSync(folder)
 fs.writeFileSync(path.join(folder,'10 尾图.png'),images[1])
 fs.writeFileSync(path.join(folder,'2 首图.png'),images[0])
 fs.writeFileSync(path.join(folder,'成稿.md'),'# '+title+'\n\n正文：'+body)
 const click=s=>p.locator(s).first().click(),foot=s=>p.locator('#modalFoot button:visible').filter({hasText:s})
 await p.goto(url)
 const [picker]=await Promise.all([p.waitForEvent('filechooser'),click('[data-hb=folder]')])
 await picker.setFiles(folder)
 await foot('确认导入').waitFor()
 await save(p,'01-import')
 await foot('确认导入').click()
 const t=p.locator('[aria-label="图文标题"]'),desc=p.locator('.pw-desc')
 assert.equal(await t.inputValue(),title);assert.equal(await desc.inputValue(),body)
 assert.equal(await p.locator('.pw-name').count(),2)
 assert.deepEqual(db.drafts[0].media.map(m=>sha(fs.readFileSync(typeof m==='string'?m:m.path))),order)
 log('首页导入 Markdown 和倒序创建的两张图片，核对正文及自然排序后的完整图片字节')
 const prev=await p.viewportSize()
 const mediaNames=()=>p.locator('.pw-name').allTextContents()
 const start=await mediaNames();assert.equal(start.length,2)
 for (const width of [1080,1280,1600]) {
  await p.setViewportSize({width,height:800});await p.waitForTimeout(180)
  assert.equal(await p.locator('.fm-image-order').count(),2)
  assert(await p.evaluate(()=>Array.from(document.querySelectorAll('.fm-image-order')).every(n=>n.scrollWidth<=n.clientWidth+1&&n.getBoundingClientRect().width>150)&&document.body.scrollWidth<=innerWidth+1))
  await p.getByRole('button',{name:'第 2 张图片设为封面',exact:true}).click()
  assert.deepEqual(await mediaNames(),[start[1],start[0]])
  await p.getByRole('button',{name:'第 1 张图片后移',exact:true}).click()
  await p.getByRole('button',{name:'移除第 2 张图片',exact:true}).click();assert.equal((await mediaNames()).length,1)
  await p.getByRole('button',{name:'撤销移除',exact:true}).click()
  assert.deepEqual(await mediaNames(),start);assert.equal(await t.inputValue(),title);assert.equal(await desc.inputValue(),body)
 }
 await p.setViewportSize(prev);log('三档窗口可交换首图、撤销移除并保留标题、正文与图片顺序')
 await click('.pw-add:visible,.pw-add-line:visible')
 for(const name of names)await p.locator('#modalBody .pick-row').filter({hasText:name}).click()
 await foot('确定').click()
 assert.equal(await p.locator('.pw-acc').count(),2)
 await save(p,'02-editor')
 await click('.pw-foot .btn-primary')
 const summary=await p.locator('.ux-confirm').innerText()
 assert([title,...names].every(s=>summary.includes(s)))
 await save(p,'03-confirm')
 log('通过真实编辑器选择抖音、小红书两个临时账号，核对标题和两个账号名')
 await foot('继续检查并加入队列').click()
 const content=p.locator('#content[data-route=records]')
 await content.waitFor({timeout:23000})
 await p.waitForTimeout(300)
 await save(p,'04-records')
 const detail=p.locator('#modalBody:visible')
 // Both receipts belong to one task. Each account must open its own row and detail.
 async function verifyReceipt(i,phase){
  await detail.waitFor()
  const text=await detail.innerText()
  assert(text.includes(names[i]),phase+' 详情缺少所选渠道名')
  assert(!text.includes(names[1-i]),phase+' 详情混入另一渠道')
  assert.equal(await detail.getByRole('button',{name:/重试|重发/}).count(),0,phase+' 出现重试入口')
  if(i===1)assert.match(text,/结果未知，待核实/,phase+' 详情缺结果未知，待核实')
  else assert.doesNotMatch(text,/结果未知，待核实/,phase+' 首端混入次端的状态')
  return text
 }
 async function details(phase){
  const receipts=[]
  for(let i=0;i<ids.length;i++){
   await content.locator('button[data-account="'+ids[i]+'"]').click()
   const row=content.locator('article[data-task-id]')
   await row.first().waitFor()
   assert.equal(await row.count(),1,phase+' 同一任务每个账号只能有一条')
   assert.equal(await row.getAttribute('data-task-id'),db.tasks[0].id)
   const summary=await row.innerText()
   assert(summary.includes(title),phase+' 记录缺少稿件标题')
   assert(!summary.includes(names[1-i]),phase+' 列表混入另一渠道')
   const open=row.locator('button.open').and(row.getByRole('button',{name:'详情',exact:true}))
   await open.click()
   receipts.push(await verifyReceipt(i,phase))
   if(i===0){
    await foot('关闭').click()
    await detail.waitFor({state:'hidden'})
   }
  }
  evidence[phase+'ByAccount']=receipts
  return receipts[1]
 }
 evidence.initial=await details('initial')
 await save(p,'05-detail')
 evidence.initialStates=db.tasks[0].results.map(r=>r.state)
 log('初次回执 '+JSON.stringify(evidence.initialStates))
 const target=detail.locator('.field').filter({hasText:names[1]}).getByRole('button',{name:'仅核对此账号',exact:true})
 if(await target.count()===1){
  const [rpcResponse]=await Promise.all([
   p.waitForResponse(res=>res.url()===url+'/api/rpc'&&res.request().postDataJSON()?.method==='verify.review.act'),
   target.click()
  ])
  const params=rpcResponse.request().postDataJSON().params
  assert.equal(params.taskId,db.tasks[0].id)
  assert.equal(params.accountId,ids[1])
  assert.equal(params.action,'recheck')
  await rpcResponse.finished()
  // Wait for the reloaded detail itself. Inspecting the previous modal would miss a leak.
  const verified=db.tasks[0].results.find(r=>r.accountId===ids[1]).verify
  assert(verified?.message&&verified.state==='pending','断网核对应返回待核实的原因')
  await detail.filter({hasText:verified.message}).waitFor()
  evidence.checked=await verifyReceipt(1,'checked')
  evidence.notice=await p.locator('#toast').innerText()
  check(evidence.checked.includes('结果未知，待核实'),'查询失败后待核实标志丢失')
  check(!await detail.getByRole('button',{name:/重试|重发/}).count(),'核对失败后仍出现重试入口')
  await save(p,'06-checked')
  check(JSON.stringify(reads)===JSON.stringify([ids[1]]),'核对未只读一次小红书账号')
 }else failures.push('小红书未显示唯一的「仅核对此账号」入口')
 await p.reload();await content.waitFor();await p.waitForTimeout(400)
 evidence.reloaded=await details('reloaded')
 await save(p,'07-reloaded')
 const durable=JSON.parse(fs.readFileSync(store.DB_FILE,'utf8'))
 assert.equal(durable.tasks.length,1);assert.equal(db.tasks.length,1)
 evidence.states=durable.tasks[0].results.map(r=>r.state)
 check(JSON.stringify(evidence.states)===JSON.stringify(['ok','unknown']),'持久回执状态不符合 ok,unknown')
 assert.deepEqual(forms,ids.map((id,i)=>[id,platforms[i],names[i],title,body,false,order]))
 assert.deepEqual(opens,ids);assert.deepEqual(clicks,ids)
 assert.equal(creates,1);assert.equal(runs,1)
 assert.deepEqual(evidence.errors,[])
 log('确认两端各填入原稿和相同图片顺序，各模拟点击一次，刷新后无新增任务或发送')
 await foot('关闭').click()
 await click('#nav [data-hb=harbor]')
 await p.locator('[data-hb=resume]').filter({hasText:title}).first().click()
 assert.equal(await t.inputValue(),title);assert.equal(await desc.inputValue(),body)
 if(await p.locator('.pw-acc').count()!==2){
  await click('.pw-add:visible,.pw-add-line:visible')
  for(const name of names){
   const row=p.locator('#modalBody .pick-row').filter({hasText:name})
   if(!await row.locator('input').isChecked())await row.click()
  }
  await foot('确定').click()
 }
 await click('.pw-foot .btn-primary')
 await foot('继续检查并加入队列').click()
 const warning=p.locator('#toast.show').filter({hasText:/避免重复提交|避免重复发布|请勿重复提交/})
 await warning.waitFor()
 evidence.warning=await warning.innerText()
 await save(p,'08-duplicate')
 await p.waitForTimeout(650)
 assert.equal(db.tasks.length,1);assert.equal(JSON.parse(fs.readFileSync(store.DB_FILE,'utf8')).tasks.length,1)
 assert.equal(runs,1);assert.deepEqual(opens,ids);assert.deepEqual(clicks,ids);assert.deepEqual(reads,[ids[1]])
 assert.deepEqual(evidence.errors,[])
 log('重新打开同稿再选两端，界面提示避免重复提交，仍只执行一轮')
 assert.deepEqual(failures,[])
}
run().catch(async err=>{
 evidence.failure=err.message.slice(0,470);console.error(err.stack?.slice(0,490))
 if(p){console.error((await p.locator('body').innerText().catch(()=>'' )).slice(-450));await save(p,'failure').catch(()=>{})}
 process.exitCode=1
}).finally(async()=>{
 await browser?.close().catch(()=>{});server?.close()
 Object.assign(evidence,{creates,runs,clicks,reads,opens,forms,requests,failures})
 fs.writeFileSync(path.join(out,'dual-ui.json'),JSON.stringify(evidence,null,2))
 process.exit(process.exitCode||0)
})
