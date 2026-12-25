'use strict'
// Standalone: NODE_PATH must include Playwright. BROWSER_BIN and REVIEWAPP are optional.
// Uses the actual web UI, scheduler, publisher and demo fixture. Only replace the launcher
// so the publisher runs on an isolated, network-restricted, headless Playwright context.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),app=path.resolve(process.env.REVIEWAPP||path.join(root,'app'))
const out=path.join(root,'output','demo'),port=19589,url='http://127.0.0.1:'+port
fs.mkdirSync(out,{recursive:true})
const dir=fs.mkdtempSync(path.join(out,'run-'))
for(const k in process.env)if(/^(https?|all)_proxy$/i.test(k))delete process.env[k]
Object.assign(process.env,{NO_PROXY:'*',TEMP:dir,TMP:dir,TMPDIR:dir,DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_DATA_DIR:dir,
 DOUYA_PORT:String(port),DOUYA_PORT_FILE:path.join(dir,'port.txt'),DOUYA_TEST_NO_LISTEN:'0',DOUYA_NO_OPEN:'1'})
const {chromium}=require('playwright')
const load=name=>require(path.join(app,'main',name))
const evidence={steps:[],screens:[],blocked:0,errors:[],launcher:'Playwright headless browser, local fixture only'}
const log=s=>{evidence.steps.push(s);console.log(s)}
const save=async(page,name)=>{await page.screenshot({path:path.join(out,name+'.png')});evidence.screens.push(name)}
const allowed=u=>u.startsWith(url+'/')
let browser,p,fixture,server,launches=0,creates=0,runs=0
const listen=net.Server.prototype.listen,connect=net.Socket.prototype.connect
net.Server.prototype.listen=function(...args){
 assert.equal(args[0],port);assert.equal(args[1],'127.0.0.1')
 return listen.apply(this,args)
}
net.Socket.prototype.connect=function(...args){
 const o=Array.isArray(args[0])?args[0][0]:args[0]
 if(typeof o==='object'&&o?.path)return connect.apply(this,args)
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
async function demoOnly(a,settings,opts){
 assert.equal(a.platform,'demo');assert.equal(settings.autoClick,false);assert.equal(opts.publishDirect,true)
 assert.equal(++launches,1,'duplicate publisher launch')
 const ctx=await isolated()
 return {close:()=>ctx.close(),newPage:async()=>{
  const page=fixture=await ctx.newPage()
  const wait=page.waitForFunction.bind(page),all=page.$$.bind(page)
  // Translate the two Puppeteer calling conventions used by PageWrap.
  page.waitForFunction=(fn,options,arg)=>wait(fn,arg,options)
  page.$$=async sel=>(await all(sel)).map(h=>{h.uploadFile=(...files)=>h.setInputFiles(files);return h})
  page.cookies=(...urls)=>ctx.cookies(urls)
  return page
 }}
}
const waitFor=async fn=>{for(let i=0;i<115;i++){if(fn())return;await p.waitForTimeout(100)}throw Error('等待本机演练超时')}
async function main(){
 assert.equal(load('data-location').dir,dir)
 load('chrome').launchForAccount=demoOnly
 const store=load('store')
 server=load('server').server
 if(!server.listening)await require('node:events').once(server,'listening')
 assert.equal(server.address().port,port)
 const {accounts}=store.db
 assert.equal(accounts.length+store.db.tasks.length+store.db.drafts.length,0)
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_BIN||undefined,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 p=await (await isolated()).newPage();p.setDefaultTimeout(4300)
 p.on('request',req=>{if(req.url()===url+'/api/rpc'){
  const method=req.postDataJSON()?.method
  if(method==='tasks.create')creates++
  if(method==='tasks.run')runs++
 }})
 const click=s=>p.locator(s).first().click(),foot=s=>p.locator('#modalFoot button:visible').filter({hasText:s})
 await p.goto(url);await click('.hb-short [data-hb="pub-image"]')
 const [picker]=await Promise.all([p.waitForEvent('filechooser'),click('.upload-card button')])
 await picker.setFiles({name:'封面.png',mimeType:'image/png',buffer:fs.readFileSync(path.join(app,'ui','faleme.png'))})
 const title='沿江散步，遇见日落',body='傍晚六点，沿着江岸往西走。太阳落到桥的另一边，水面还留着一条金色的路。'
 const t=p.locator('[aria-label="图文标题"]'),desc=p.locator('.pw-desc')
 await t.fill(title);await desc.fill(body)
 const add='.pw-add:visible,.pw-add-line:visible'
 await click(add);await click('dialog.hb-channels .hc-practice')
 await waitFor(()=>accounts.length===1);await p.waitForTimeout(350)
 assert.equal(accounts[0].platform,'demo')
 await click(add);await click('#modalBody .pick-row');await foot('确定').click()
 await p.locator('.pw-acc').first().waitFor()
 assert.equal(await t.inputValue(),title);assert.equal(await desc.inputValue(),body)
 log('从图文编辑器上传本机封面、填写成稿、创建并勾选演练账号，文案保留')
 await save(p,'01-editor')
 const preview=p.locator('.pw-foot .btn-primary')
 await preview.click()
 const summary=await p.locator('.ux-confirm').innerText()
 assert(summary.includes(title)&&summary.includes(accounts[0].name))
 await save(p,'02-confirm')
 await foot('取消').click();await p.waitForTimeout(180)
 assert.equal(store.db.tasks.length,0);assert.equal(creates,0);assert.equal(await t.inputValue(),title)
 log('核对标题和账号，取消后零任务')
 await preview.click()
 await foot('继续检查并加入队列').dblclick({delay:30})
 await waitFor(()=>fixture||store.db.tasks[0]?.status==='failed')
 assert(fixture,'演练适配器未就绪')
 await fixture.locator('#body').filter({hasText:body}).waitFor({timeout:11000})
 assert.equal(fixture.url(),url+'/fixture/publish')
 assert.equal(await fixture.locator('#title').inputValue(),title)
 assert.match(await fixture.locator('#status').innerText(),/上传完成/)
 await save(fixture,'03-ready')
 assert.equal(creates,1);assert.equal(store.db.tasks.length,1);assert.equal(runs,1)
 log('双击确认仅创建并运行一次，独立本机演练页自动填好稿件，等待人工点击')
 await fixture.locator('#submit').click()
 await p.locator('#content[data-route=records]').waitFor({timeout:6500})
 await p.waitForTimeout(400);await save(p,'04-records')
 const records=p.locator('#content')
 evidence.record=(await records.innerText()).slice(-420)
 assert(evidence.record.includes(title));assert.match(evidence.record,/演练完成/)
 assert.equal(store.db.tasks.length,1);assert.equal(store.db.tasks[0].results.length,1)
 assert.equal(store.db.tasks[0].results[0].ok,true);assert.equal(store.db.tasks[0].results[0].accountId,accounts[0].id)
 await records.getByRole('button',{name:'详情',exact:true}).first().click()
 const detail=p.locator('#modalBody:visible')
 evidence.detail=(await detail.innerText()).slice(0,320)
 assert.match(evidence.detail,/演练完成，未向任何平台发布/)
 assert.doesNotMatch(evidence.detail,/已发布（人工点击）/)
 assert.doesNotMatch(evidence.record,/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}-/i)
 assert.equal(await detail.getByRole('button',{name:/重试|重新执行/}).count(),0)
 await save(p,'05-detail')
 log('回执详情为演练完成，无失败重试按钮')
 await p.reload();await p.locator('#content[data-route=records]').waitFor();await p.waitForTimeout(500)
 assert.match(await records.innerText(),/演练完成/);assert.equal(store.db.tasks.length,1);assert.equal(launches,1)
 assert.equal(creates,1);assert.equal(runs,1);assert.deepEqual(evidence.errors,[])
 log('本机假页面点击后仅一条演练回执，刷新后仍可见且无重复任务')
}
main().catch(async err=>{
 evidence.failure=err.message.slice(0,370)
 console.error(err.stack?.slice(0,630))
 if(p){console.error((await p.locator('body').innerText().catch(()=>'' )).slice(-515));await save(p,'failure').catch(()=>{})}
 process.exitCode=1
}).finally(async()=>{
 await browser?.close().catch(()=>{})
 server?.close()
 Object.assign(evidence,{creates,runs,launches})
 fs.writeFileSync(path.join(out,'manual-demo.json'),JSON.stringify(evidence,null,2))
 process.exit(process.exitCode||0)
})
