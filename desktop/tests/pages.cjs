'use strict'
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{chromium}=require('playwright')
const base=path.resolve(__dirname,'..'),web=path.join(base,'output','playwright'),dir=fs.mkdtempSync(path.join(base,'qa-check-'))
Object.assign(process.env,{DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_DATA_DIR:dir,DOUYA_NO_OPEN:'1',DOUYA_PORT:'19584'})
const actual=process.env.REVIEWAPP||path.join(base,'app')
const old=require(path.join(actual,'main/server')),store=require(path.join(actual,'main/store'))
const full=process.argv.includes('full')
const ok=[],problems=[],screen=(page,k)=>page.screenshot({path:path.join(web,k+'.png')})
async function go(){
 if(!old.server.listening)await require('events').once(old.server,'listening')
 const port=old.server.address().port,root='http://127.0.0.1:'+port
 const b=await chromium.launch({headless:true,executablePath:process.env.BROWSER_BIN,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 const p=await b.newPage({viewport:{width:1536,height:874}})
 p.setDefaultTimeout(4800)
 await p.route('**/*',route=>route.request().url().startsWith(root+'/')?route.continue():route.abort())
 p.on('pageerror',e=>problems.push(e.message.slice(0,110)))
 p.on('response',r=>{if(r.status()>=400)problems.push(r.url().replace(root,'')+':'+r.status())})
 const goRoute=async k=>{
   await p.evaluate(k=>{location.hash='#/'+k},k)
   await p.locator(`#content[data-route="${k}"]`).waitFor()
   await p.waitForTimeout(120)
 }
 const click=k=>p.locator(`[data-hb="${k}"]`).first().click()
 const wait=k=>p.locator(k).first().waitFor()
 try{
  await p.goto(root)



  await wait('#content[data-route=harbor] .hb-dashboard')
  await screen(p,'home')
  assert.equal(await p.locator('#hb-agent,#hb-fold,script[src*=hb-inbox],script[src*=hb-intent]').count(),0)
  assert.equal(await p.locator('#nav [data-hb],#hb-bottom .hb-nav-btn').count(),10)
  const hidden=['cloud','talk','permissions','conversations','handoff']
  for(const id of hidden){
    await p.evaluate(id=>location.hash='#/'+id,id)
    await p.waitForFunction(()=>location.hash==='#/harbor')
  }
  await p.goto(root+'/#/talk');await p.reload();await wait('#content[data-route=harbor] .hb-dashboard')
  assert.equal(await p.evaluate(()=>location.hash),'#/harbor')
  for(const id of ['harbor.history','harbor.inspect','harbor.save','harbor.forget']){
   const resp=await fetch(root+'/api/rpc',{method:'POST',headers:{'Content-Type':'application/json','X-Faleme-Token':old.rpcToken},body:JSON.stringify({method:id})})
   const obj=await resp.json();assert(!obj.ok&&obj.error.includes('未知方法'),JSON.stringify(obj).slice(0,200))
  }
  assert.equal(await p.locator('#hb-center').evaluate(el=>Math.abs(el.getBoundingClientRect().right-window.innerWidth)<2),true)
  ok.push("home, two columns, no sidebar, retired routes and RPCs")
  const choices=await p.locator('#nav [data-hb],#hb-bottom .hb-nav-btn').evaluateAll(a=>a.map(v=>v.dataset.hb))
  for(const k of choices){
   await p.locator('#nav [data-hb="'+k+'"],#hb-bottom [data-hb="'+k+'"]').first().click()
   if(k==='panel'){
     await wait('#content[data-route=panel]')
     await p.click('#nv-accounts [data-hb=channels]')
     await wait('dialog.hb-channels[open]');await screen(p,'channels');await p.keyboard.press('Escape')
   }else await wait('#content[data-route="'+k+'"]')
  }
  await goRoute('harbor')
  for(const k of ['panel','pub-image','pub-video','pub-article']){
   await p.click('.hb-short [data-hb="'+k+'"]');await wait('#content[data-route="'+k+'"]')
   if(k==='pub-image'){
    assert.equal(await p.locator('.upload-card').count(),1)
    const [f]=await Promise.all([p.waitForEvent('filechooser'),p.click('.upload-card button')])
    await f.setFiles(path.join(actual,'ui/faleme.png'));await wait('.pw-rows')
   }
   if(k==='pub-video'){
    await wait('.vpool')
    await p.click('.pub-acc-empty button')
    await wait('dialog.hb-channels[open]')
    await p.click('.hc-close')
    await wait('.vpool')
   }
   await goRoute('harbor')
  }
  ok.push('all 10 navigation items, 4 shortcuts, local image and channel management')
  const sample=path.join(dir,'跑步日记')
  fs.mkdirSync(sample)
  fs.copyFileSync(path.join(actual,'ui/faleme.png'),path.join(sample,'01 晨跑.png'))
  fs.writeFileSync(path.join(sample,'成稿.md'),'# 五月的清晨\n\n正文：跑过桥头的大树。')
  const chooseFolder=async()=>{const [file]=await Promise.all([p.waitForEvent('filechooser'),p.click('[data-hb=folder]')]);await file.setFiles(sample);await wait('#modalFoot button:has-text("确认导入")')}
  await chooseFolder();await p.click('#modalFoot button:has-text("取消")')
  assert.equal(store.db.drafts.length,0)
  await chooseFolder();await p.click('#modalFoot button:has-text("确认导入")')
  // A photo is still open from the previous shortcut test. Importing into the
  // local library must not discard that unsaved editor or silently change it.
  await wait('#modalFoot button:has-text("放弃修改并切换")')
  await p.click('#modalFoot button:has-text("取消")')
  assert.equal(await p.evaluate(()=>window.DY.state.pub['pub-image'].media[0].name),'faleme.png')
  assert.equal(store.db.drafts.length,1)
  await p.click('[data-hb=resume]')
  await p.click('#modalFoot button:has-text("放弃修改并切换")')
  await wait('#content[data-route=pub-image] .pw-rows')
  assert.equal(store.db.drafts.length,1)
  assert.equal(await p.evaluate(()=>window.DY.state.pub['pub-image'].media[0].name),'01 晨跑.png')

  const readEditor=async()=>p.evaluate(()=>[document.querySelector('[aria-label="图文标题"]')?.value,document.querySelector('.pw-desc')?.value,document.querySelector('.pw-name')?.textContent])
  const expectEditor=await readEditor()
  assert.equal(expectEditor[0],'五月的清晨')
  assert.equal(expectEditor[1],'跑过桥头的大树。')
  await p.locator('.pw-add').first().click()
  await wait('dialog.hb-channels[open]')
  await p.click('.hc-close')
  assert.deepEqual(await readEditor(),expectEditor)
  await p.locator('.pw-add').first().click()
  await p.locator('dialog.hb-channels .hc-practice').click()
  await p.waitForFunction(()=>window.DY.state.accounts.some(a=>a.platform==='demo'))
  await p.waitForTimeout(230)
  assert.deepEqual(await readEditor(),expectEditor)
  await p.locator('.pw-add').first().click()
  await p.click('#modalBody .pick-row')
  await p.click('#modalFoot button:has-text("确定")')
  assert.deepEqual(await readEditor(),expectEditor)
  await screen(p,'demo-linked')
  ok.push('first channel from image editor, cancel and add, original title body media preserved')

  const draft=store.db.drafts[0]
  assert.equal(draft.title,'五月的清晨');assert.equal(draft.body,'跑过桥头的大树。');assert.equal(draft.media.length,1)
  const chosen=await p.evaluate(()=>window.DY.state.pub['pub-image'].accountIds)
  assert.equal(chosen.length,1)
  await goRoute('harbor');await p.click('[data-hb=resume]');await wait('#content[data-route=pub-image] .pw-rows')
  assert.deepEqual(await p.evaluate(()=>window.DY.state.pub['pub-image'].accountIds),chosen)
  assert.deepEqual(await readEditor(),expectEditor)
  await goRoute('harbor')
  const [txtfile]=await Promise.all([p.waitForEvent('filechooser'),p.click('#hb-center [data-hb=file]')])
  await txtfile.setFiles({name:'旅途.txt',mimeType:'text/plain',buffer:Buffer.from('标题：屋檐\n正文：慢慢走。')})
  await p.click('#modalFoot button:has-text("确认导入")')
  await wait('#content[data-route=pub-article]');assert.equal(store.db.drafts.length,2)
  assert.equal(store.db.drafts.find(d=>d.title==='屋檐').media.length,0)
  ok.push('folder cancel & confirm, correct copy, resume image, article without prior media')
  await goRoute('harbor');await p.waitForTimeout(300)
  await screen(p,'with-demo')
  ok.push('demo channel and local drafts only')

  const routes=['harbor','panel','acc-data','health','pub-video','pub-image','pub-article','drafts','records','review','calendar','dash','accounts','works','insights','center','comments','dm','monitor','env','envs','notify','connect','inspire','mix','mixtask','vgen','gzh','tuwen','market','gift','tools','olddata','olddash']
  for(let size of full?[1600,1280,1080]:[1440]){
   await p.setViewportSize({width:size,height:size>1400?910:730})
   for(let id of routes){
    try{
     await goRoute(id)
  
     const result=await p.evaluate(()=>{
       if(/资产库|素材库|云盘|AI Agent|接入与授权|新会话|外部 Agent|接入自己的 Agent|MCP/.test(document.body.innerText))throw Error('retired feature shown')
       if(document.querySelector('#hb-center').getBoundingClientRect().right < innerWidth-2)throw Error('blank right column')
       const el=document.querySelector('#content'),fail=el.querySelector('.err-card')
       if(el.querySelector(':scope > .hbo-tabs')?.offsetHeight)throw Error('duplicate navigation'); const overflow=el.scrollWidth-el.clientWidth
       const w=document.querySelector('#hb-center').clientWidth
       return {error:fail?.innerText.slice(0,190),overflow,w,n:el.innerText.trim().length,b:document.documentElement.scrollWidth-innerWidth}
     })
     if(result.error||result.overflow>8||result.b>1||result.n<1)problems.push([size,id,result])
     else ok.push([size,id])
     if((size===1080||size===1600)&&['harbor','panel','pub-image','pub-video'].includes(id))await screen(p,id+'-'+size)
    }catch(e){problems.push([id,e.message.slice(0,160)])}
   }
  }
  assert.equal(store.db.tasks.length,0)
 }catch(e){
   await screen(p,'qa-failure')
   console.log('failed',e.stack?.slice(0,420),(await p.locator('body').innerText()).slice(-340))
   problems.push(e.message.slice(0,300))
 }finally{
  await b.close()
  fs.writeFileSync(path.join(web,'integration.json'),JSON.stringify({ok,problems},null,2))
  console.log('checked',ok.length,'problems',JSON.stringify(problems).slice(0,900))
 }
}
go().then(()=>process.exit(problems.length?1:0),e=>{console.log(e);process.exit(1)})
