'use strict'
// REVIEWAPP=.../resources/app node tests/h5-cross.cjs
// --baseline writes separate evidence; the same assertions must fail against the old package.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const cp=require('node:child_process'),net=require('node:net')
const root=path.resolve(__dirname,'..'),app=path.resolve(process.env.REVIEWAPP||path.join(root,'app'))
const out=path.join(root,'output','h5-cross',process.argv.includes('--baseline')?'before':'after')
const cases=['same-name-new-uid','same-path-new-image'],scenario=process.argv.find(x=>cases.includes(x))
const port=19594,url='http://127.0.0.1:'+port
if(!scenario)for(const k in process.env)if(/^(?:(?:https?|all)_proxy$|DOUYA_|DY_SHOT|ELECTRON_|STUDIO_)/i.test(k))delete process.env[k]
process.env.NO_PROXY='*'
if(!scenario){
  fs.mkdirSync(out,{recursive:true})
  for(const name of cases){
    const dir=fs.mkdtempSync(path.join(out,'isolated-'))
    try{
      const run=cp.spawnSync(process.execPath,[__filename,...process.argv.slice(2),name],{
        env:{...process.env,TEMP:dir,TMP:dir,TMPDIR:dir,DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_DATA_DIR:dir,
          DOUYA_NO_OPEN:'1',DOUYA_PORT:String(port),DOUYA_PORT_FILE:path.join(dir,'port.txt')},
        stdio:'inherit',windowsHide:true,timeout:45000})
      if(run.status!==0)process.exitCode=1
    }finally{
      if(path.dirname(dir)===out&&path.basename(dir).startsWith('isolated-'))
        fs.rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:150})
    }
  }
  process.exit(process.exitCode||0)
}
const dir=process.env.DOUYA_DATA_DIR
assert(dir&&path.dirname(dir)===out&&path.basename(dir).startsWith('isolated-'))
const load=name=>require(path.join(app,'main',name))
const evidence={scenario,version:require(path.join(app,'package.json')).version,isolated:true,realPlatform:false,
  previews:0,creates:0,protectedCreates:0,runs:0,publisherAttempts:0,platformAttempts:0,blocked:0,errors:0,passed:false}
const listen=net.Server.prototype.listen,connect=net.Socket.prototype.connect
const deny=()=>{evidence.blocked++;throw Error('Offline fixture only')}
net.Server.prototype.listen=function(...args){
  assert.equal(args[0],port);assert.equal(args[1],'127.0.0.1')
  return listen.apply(this,args)
}
net.Socket.prototype.connect=function(...args){
  const o=Array.isArray(args[0])?args[0][0]:args[0]
  if(o?.path||(o?.host||args[1])!=='127.0.0.1'||Number(o?.port||o)!==port)return deny()
  return connect.apply(this,args)
}
let browser,server,step='isolation'
async function run(){
  assert.equal(load('data-location').dir,dir)
  browser=await require('playwright').chromium.launch({headless:true,executablePath:process.env.BROWSER_BIN||undefined,
    args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  for(const k of ['spawn','exec','execFile','spawnSync','execSync','execFileSync','fork'])cp[k]=deny
  global.fetch=deny
  require('node:dgram').createSocket=deny
  const ctx=await browser.newContext({viewport:{width:1536,height:920},serviceWorkers:'block'})
  await ctx.route('**/*',route=>{
    if(route.request().url().startsWith(url+'/'))return route.continue()
    evidence.blocked++;return route.abort()
  })
  await ctx.routeWebSocket('**/*',ws=>{evidence.blocked++;return ws.close()})
  const store=load('store'),db=store.db
  assert.equal(db.accounts.length+db.tasks.length+db.drafts.length,0)
  const refuse=()=>{evidence.platformAttempts++;throw Error('Offline platform stub')}
  Object.assign(load('chrome'),{findChrome:()=>'',launchForAccount:refuse})
  Object.assign(load('platforms').get('douyin'),{pickKind:refuse,upload:refuse,fillForm:refuse,submit:refuse,waitPublished:refuse})
  const publisher=load('publisher'),publish=publisher.publishOne
  publisher.publishOne=(...args)=>{evidence.publisherAttempts++;return publish(...args)}
  const name='山岚影像社',title='河谷的清晨',body='晨光越过山脊，照亮了沿河的第一棵树。'
  db.accounts=[{id:'fixture-01',name,loginNickname:name,platform:'douyin',loginState:'ok',platformUid:'fixture-first'}]
  Object.assign(db.settings,{autoClick:false,pubMinGapSec:0,pubPlatformPerMin:0,retry:{maxAttempts:1}})
  store.save(true)
  server=load('server').server
  if(!server.listening)await require('node:events').once(server,'listening')
  assert.equal(server.address().port,port)
  const page=await ctx.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror',()=>evidence.errors++)
  // Keep only method counts and booleans. No request body, ticket, raw UI error or screenshots.
  page.on('request',req=>{
    if(req.url()!==url+'/api/rpc')return
    const {method,params}=req.postDataJSON()
    if(method==='tasks.previewImage')evidence.previews++
    if(method==='tasks.create'){
      evidence.creates++
      if(params?.fromImagePreview===true&&!!params.confirmationId)evidence.protectedCreates++
    }
    if(method==='tasks.run')evidence.runs++
  })
  step='import'
  const folder=path.join(dir,'fixture'),img=f=>fs.readFileSync(path.join(app,'ui',f+'.png'))
  fs.mkdirSync(folder)
  fs.writeFileSync(path.join(folder,'1.png'),img('meadow'))
  fs.writeFileSync(path.join(folder,'2.png'),img('faleme'))
  fs.writeFileSync(path.join(folder,'成稿.md'),'# '+title+'\n\n正文：'+body)
  const click=s=>page.locator(s).first().click(),foot=s=>page.locator('#modalFoot button:visible').filter({hasText:s})
  await page.goto(url)
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),click('[data-hb=folder]')])
  await picker.setFiles(folder)
  await foot('确认导入').click()
  const t=page.locator('[aria-label="图文标题"]'),desc=page.locator('.pw-desc')
  assert.equal(await t.inputValue(),title);assert.equal(await desc.inputValue(),body)
  step='preview'
  await click('.pw-add:visible,.pw-add-line:visible')
  await page.locator('#modalBody .pick-row').filter({hasText:name}).click()
  await foot('确定').click()
  await click('.pw-foot .btn-primary')
  const summary=await page.locator('.ux-confirm').innerText()
  assert(summary.includes(title)&&summary.includes(name))
  assert.equal(db.tasks.length,0)
  evidence.previewVisible=true
  step='mutation'
  if(scenario===cases[0]){
    const account=db.accounts.find(a=>a.id==='fixture-01')
    assert.equal(account.name,name);assert.equal(account.platformUid,'fixture-first')
    account.platformUid='fixture-second'
  }else{
    const item=db.drafts.find(x=>x.title===title).media[0]
    const file=fs.realpathSync(typeof item==='string'?item:item.path)
    assert(file.startsWith(fs.realpathSync(dir)+path.sep))
    assert(fs.readFileSync(file).equals(img('meadow')))
    fs.writeFileSync(file,img('icon'))
    assert(!fs.readFileSync(file).equals(img('meadow')))
  }
  step='confirm'
  await foot('继续检查并加入队列').click()
  const warning=page.locator('#toast.show:visible, #modalBody:visible').filter({hasText:'重新核对'})
  const records=page.locator('#content[data-route=records]')
  await warning.or(records).first().waitFor({timeout:9000}).catch(()=>{})
  evidence.recheckVisible=await warning.count()>0
  await page.waitForTimeout(650)
  const disk=JSON.parse(fs.readFileSync(store.DB_FILE,'utf8'))
  evidence.tasks=db.tasks.length
  evidence.persistedTasks=disk.tasks.length
  evidence.draftSaved=disk.drafts.some(d=>d.title===title&&d.body===body&&d.media.length===2)
  evidence.editable=await t.isVisible()&&await desc.isVisible()&&await t.isEditable()&&await desc.isEditable()
    &&await t.inputValue()===title&&await desc.inputValue()===body&&await page.locator('.pw-acc:visible').count()===1
  step='regression'
  assert.equal(evidence.tasks+evidence.persistedTasks,0)
  assert.equal(evidence.publisherAttempts+evidence.platformAttempts+evidence.runs,0)
  assert(evidence.recheckVisible&&evidence.editable&&evidence.draftSaved)
  assert.equal(evidence.previews,1)
  assert.equal(evidence.creates,1);assert.equal(evidence.protectedCreates,1)
  assert.equal(evidence.errors+evidence.blocked,0)
  evidence.passed=true
}
run().catch(e=>{evidence.failedAt=step;evidence.failureType=e.name;process.exitCode=1}).finally(async()=>{
  await browser?.close().catch(()=>{})
  server?.close()
  fs.writeFileSync(path.join(out,scenario+'.json'),JSON.stringify(evidence,null,2))
  console.log(evidence.passed?'PASS':'FAIL',JSON.stringify(evidence))
  process.exit(process.exitCode||0)
})
