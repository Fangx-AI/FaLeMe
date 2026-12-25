'use strict'
// node tests/drafts17.cjs [--store|--records|--editor]  (optional NODE_PATH and BROWSER_BIN)
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events')
const port=19649,origin='http://127.0.0.1:'+port
const shell=process.env.BROWSER_BIN||path.join(process.env.LOCALAPPDATA||'','ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe')
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'drafts17-'))
for(const k of Object.keys(process.env))if(/^(?:https?|all)_proxy$|^DOUYA_|^DY_SHOT|^ELECTRON_|^STUDIO_|^FALEME_/i.test(k))delete process.env[k]
Object.assign(process.env,{LOCALAPPDATA:dir,APPDATA:dir,TMP:dir,TEMP:dir,TMPDIR:dir,NO_PROXY:'*',
  DOUYA_DATA_DIR:dir,DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_NO_OPEN:'1',DOUYA_TEST_NO_LISTEN:'1',DOUYA_PORT:String(port)})
const store=require('../app/main/store')
assert.equal(store.DATA_DIR,dir)
const {db}=store
assert.equal(db.accounts.length+db.drafts.length+db.tasks.length,0)
const {api,server}=require('../app/main/server')
assert(!server.listening)
const save=api['drafts.save']

// Inject real store failures without disturbing Chromium's own temporary files.
async function fault(code,fn){
  const op=code==='EPERM'?'renameSync':'writeFileSync',real=fs[op]
  let hits=0
  fs[op]=function(file,...args){
    if(file===store.DB_FILE+'.tmp'){
      hits++
      throw Object.assign(Error('simulated '+code),{code})
    }
    return real(file,...args)
  }
  try {await fn()} finally {fs[op]=real}
  assert.equal(hits,1)
}

async function persistence(){
  const media=[path.resolve(__dirname,'../app/ui/faleme.png')]
  const old=save({kind:'image',title:'原稿',body:'保留',tags:['旧'],media})
  const linked=save({kind:'image',title:'已有任务引用',media})
  const grouped=save({kind:'image',title:'批量引用',media})
  db.tasks.push({id:'virtual',draftId:linked.id,status:'done',accountIds:['a']})
  db.tasks.push({id:'batch',draftIds:[grouped.id],status:'done',accountIds:['a']})
  store.save(true)
  for(const [mode,id] of [['new',null],['edit',old.id],['linked',linked.id],['batch',grouped.id],['template',old.id]]){
    const input={id,kind:'image',title:'改稿'+mode,media,body:'待重试',tags:['新'],cover:media[0],saveAsTemplate:mode==='template'}
    for(const code of ['EPERM','ENOSPC']){
      const before=structuredClone(db),file=fs.readFileSync(store.DB_FILE),original=db.drafts.find(d=>d.id===id)
      const emit=global.__douyaEmit,events=[]
      global.__douyaEmit=e=>events.push(e.type)
      try {
        await fault(code,()=>assert.throws(()=>save(mode==='new'?input:{draft:input}),/未保存/,mode))
      } finally {global.__douyaEmit=emit}
      assert.deepEqual(events,[])
      assert.deepEqual(db,before)
      assert.equal(db.drafts.find(d=>d.id===id),original)
      assert.deepEqual(fs.readFileSync(store.DB_FILE),file)
      assert.deepEqual(store.reload(),before)
    }
    const n=db.drafts.length,rename=fs.renameSync
    let writes=0,retried
    fs.renameSync=function(src,dst,...rest){
      if(dst===store.DB_FILE)writes++
      return rename(src,dst,...rest)
    }
    try {retried=save(input)} finally {fs.renameSync=rename}
    assert.equal(writes,1,'draft and associated template must commit together')
    const copy=['linked','batch','new'].includes(mode)
    assert.equal(retried.id!==id,copy)
    store.reload()
    assert.equal(db.drafts.length,n+Number(copy))
    assert.deepEqual(db.drafts.find(d=>d.id===retried.id),retried)
    assert.equal(db.drafts.find(d=>d.id===linked.id).title,'已有任务引用')
    assert.equal(db.drafts.find(d=>d.id===grouped.id).title,'批量引用')
    assert.equal(db.tasks[0].draftId,linked.id)
    if(mode==='template'){
      assert.equal(db.templates.length,1)
      assert.equal(db.templates[0].title,input.title)
      assert.deepEqual(db.templates[0].media,retried.media)
    }
  }
  // The media preflight must not silently continue to another save after a transient failure.
  const src=fs.readFileSync(path.resolve(__dirname,'../app/ui/app.js'),'utf8')
  const pub={media:[{path:media[0]}],draftId:old.id,title:'保留编辑',accountIds:['a']}
  const before=structuredClone(pub),notices=[],calls=[]
  const ctx={pubOf:()=>pub,kindOfPub:()=>'image',toast:s=>notices.push(s),
    rpc:async(method,input)=>{calls.push(method);return save(input)}}
  require('node:vm').runInNewContext(src.slice(src.indexOf('async function mediaPreflight('),src.indexOf('async function mediaCheckNow(')),ctx)
  await fault('EPERM',async()=>assert.equal(await ctx.mediaPreflight('pub-image'),false))
  assert.deepEqual(calls,['drafts.save'])
  assert.match(notices.join(''),/未保存/)
  assert.deepEqual(pub,before)
  ctx.rpc=async method=>{
    if(method==='drafts.save')return {id:old.id}
    throw Error('校验服务不可用')
  }
  assert.equal(await ctx.mediaPreflight('pub-image'),false,'校验异常不能被当成通过')
  console.log('PASS draft rollback, reload, retry and task/template links (EPERM, ENOSPC)')
}

const accounts=['a','b','c'].map(id=>({id,name:'虚拟账号'+id,platform:'xhs',groups:['样例'],loginState:'ok'}))
const at=n=>new Date(Date.UTC(2026,10,1,0,n)).toISOString()
function release(id,accountId,phase,message,n){
  return require('../app/main/release').records({studioReleases:[{id,phase,accountId,platform:'xhs',kind:'image',
    createdAt:at(n),message,form:{title:id,topics:[]},media:[{name:'sample.jpg'}],history:[{phase,message}]}]})[0]
}
async function dashboard(p,changes){
  const rows=changes['tasks.list']
  const home=async n=>{
    await p.goto(origin+'/?case='+n+'#/harbor')
    const card=p.locator('.hb-stats [data-hb=records]')
    await card.waitFor()
    assert.equal(await card.locator('strong').innerText(),String(n))
    return card
  }
  const shown=()=>p.locator('.rv-feed article').evaluateAll(nodes=>nodes.map(n=>n.dataset.taskId))
  const first=release('第一次未匹配','a','stopped','预检停止，未提交',1)
  const next=release('再次预检成功','a','published','已发布',2)
  for(const t of [first,next])Object.assign(t.release,{key:'image-a',version:'first-v',channel:'xhs-series',seriesId:'batch-a',seriesIndex:0})
  Object.assign(next.release,{reopenedFrom:first.id,seriesAttempt:2})
  Object.assign(first.release,{seriesAttempt:1,stopCode:'XHS_TOPIC_MISS'})
  rows.push(first,next)
  await home(0)
  next.release.accountId='b'
  await home(1)
  rows.length=0
  rows.push(release('预检失败','b','stopped','预检停止，未提交 · 未找到已有话题',3),
    release('未知结果','b','unknown','结果未知，请先核对平台',2))
  await home(2)
  const issues=rows.splice(0)
  rows.push(release('本人取消','a','stopped','已取消，发了么未提交',30),
    release('已核实','a','manual','本人确认',29),release('待确认','b','ready','待本人确认',28),
    release('审核中','a','review','审核中',27),release('已提交','a','submitted','等待回执',26),
    {id:'普通取消',status:'cancelled',accountIds:['b'],createdAt:at(25)},
    {id:'已核实上线',status:'done',accountIds:['c'],results:[{accountId:'c',state:'unknown',verify:{state:'online'}}]},
    ...Array.from({length:21},(_,i)=>release('成功'+i,'b','published','发布成功',i+5)))
  await home(0)
  rows.push(...issues,{id:'同稿不同结果',status:'partial',createdAt:at(1),accountIds:['a','b','c'],results:[
    {accountId:'a',state:'ok',platformVerified:true},{accountId:'b',state:'fail',message:'文件不可用'},
    {accountId:'c',state:'unknown',message:'断网'}]})
  await (await home(4)).click()
  await p.locator('.rv-feed article').first().waitFor()
  assert.deepEqual(await shown(),['预检失败','未知结果','同稿不同结果'])
  assert.match(await p.locator('.rv-feed').innerText(),/未找到已有话题/)
  await p.locator('.rv-account[data-account=c]').click()
  assert.deepEqual(await shown(),['同稿不同结果'])
  assert.match(await p.locator('.rv-feed').innerText(),/连接中断/)
  await p.locator('.rv-tabs [data-key=all]').click()
  assert.deepEqual(await shown(),['同稿不同结果','已核实上线'])
  await p.locator('[data-field=title]').fill('旧筛选')
  await p.locator('#nav [data-hb=harbor]').click()
  await p.locator('.hb-stats [data-hb=records]').click()
  assert.deepEqual(await shown(),['预检失败','未知结果','同稿不同结果'])
  console.log('PASS dashboard 2 / 0 / 4, linked account filters across pages, stale search cleared')
}

async function editor(p){
  await p.goto(origin+'/#/pub-article')
  const title=p.locator('#art-title'),body=p.locator('.art-editor'),button=p.getByRole('button',{name:'暂存草稿',exact:true})
  const n=db.drafts.length
  let id
  for(const text of ['新建文章','编辑文章']){
    await title.fill(text)
    await body.fill(text+'正文')
    const before=structuredClone(db.drafts)
    await fault('EPERM',async()=>{
      await button.click()
      await p.locator('#toast.show').filter({hasText:'未保存'}).waitFor()
    })
    assert.equal(await title.inputValue(),text)
    assert.equal(await body.innerText(),text+'正文')
    assert.deepEqual(db.drafts,before)
    await button.click()
    await p.locator('#toast.show').filter({hasText:'已暂存到本机草稿'}).waitFor()
    const saved=store.reload().drafts
    assert.equal(saved.length,n+1)
    id??=saved.at(-1).id
    assert.equal(saved.at(-1).id,id)
    assert.equal(saved.at(-1).title,text)
    assert.equal(saved.at(-1).body,text+'正文')
  }
  console.log('PASS real draft RPC, failed new and edit retain editor content and retry once')
}

async function run(){
  const mode=process.argv[2]
  assert([undefined,'--store','--records','--editor'].includes(mode))
  if(!mode||mode==='--store')await persistence()
  if(mode==='--store')return
  const runtime=path.join(process.env.USERPROFILE||'','.cache/codex-runtimes/codex-primary-runtime/dependencies/node')
  const playwright=require.resolve('playwright',{paths:[__dirname,runtime]})
  const browser=await require(playwright).chromium.launch({headless:true,executablePath:shell,
    args:['--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  try{
    server.listen(port,'127.0.0.1')
    await once(server,'listening')
    const changes={'accounts.list':accounts,'tasks.list':[],'drafts.list':[],'settings.get':{groups:['样例'],autoClick:false},
      'health.list':{items:[]},'live.list':[],'envs.list':[],info:{platforms:[]}}
    const mock={'shell.snapshot':{versions:{a:1},changes},'groups.list':{names:['样例'],groups:[{name:'样例',ids:['a','b','c']}]},...changes}
    const ctx=await browser.newContext({viewport:{width:1280,height:820},serviceWorkers:'block'})
    const errors=[]
    await ctx.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url())
      if(u.origin!==origin){errors.push('external request');return route.abort()}
      if(u.pathname==='/api/rpc'){
        const method=req.postDataJSON().method
        if(method==='drafts.save')return route.continue()
        if(/^(tasks\.(create|run)|publish\.|login\.|reply\.)/.test(method))errors.push(method)
        return route.fulfill({json:{ok:true,data:mock[method]??[]}})
      }
      if(u.pathname==='/'||u.pathname.startsWith('/ui/'))return route.continue()
      return route.fulfill({status:204})
    })
    await ctx.addInitScript(()=>{window.EventSource=window.WebSocket=class{addEventListener(){}close(){}}})
    const p=await ctx.newPage()
    p.setDefaultTimeout(15000)
    p.on('pageerror',e=>errors.push(e.message))
    if(!mode||mode==='--records')await dashboard(p,changes)
    if(!mode||mode==='--editor')await editor(p)
    assert.deepEqual(errors,[])
  }finally{
    await browser.close()
    if(server.listening)await new Promise(resolve=>server.close(resolve))
  }
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}))
