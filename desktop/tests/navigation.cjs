'use strict'
// Run with node tests/navigation.cjs old or node tests/navigation.cjs current.
// Historical UI is read directly from git. No desktop program, service, or user profile.
const fs=require('fs'),path=require('path'),cp=require('child_process'),crypto=require('crypto')
const {chromium}=require('playwright')
const repo=path.resolve(__dirname,'..')
const oldRef='21544796617b5849a8167a4c682adeb0598554f7'
const mode=process.argv[2]||'current'
if(!['old','current'].includes(mode))throw Error('Pass old or current')
const manage=true
const deep=true
const origin='http://127.0.0.1:19184'
const groups=['山行','孤岛','远洋']
const accounts=Array.from({length:17},(_,i)=>({id:'qa-'+i,platform:['xhs','douyin','om','toutiao'][i%4],name:['纸鸢','青山与风','旧日记','从山到海的漫长旅行和远方的家'][i%4]+(i+100),loginState:'ok',lastLoginAt:new Date().toISOString(),groups:i>12?[]:[groups[i%3]],health:{ok:true}}))
const changes={'accounts.list':accounts,'drafts.list':[],'tasks.list':[],'settings.get':{groups,autoClick:false},'health.list':{items:[]},'live.list':[],'envs.list':[],info:{platforms:[]}}
const mock={'shell.snapshot':{versions:{a:1},changes},'groups.list':{names:groups,groups:groups.map(name=>({name,ids:accounts.filter(a=>a.groups.includes(name)).map(a=>a.id)}))},...changes}
const logs=[],failures=[],errors=[],rpc=new Set(),hashes={}
function snapshot(ref){
 const git=(args,options)=>cp.execFileSync('git',args,{cwd:repo,maxBuffer:32*1024*1024,...options})
 const names=git(['ls-tree','-r','--name-only',ref,'app/ui'],{encoding:'utf8'}).trim().split('\n')
 const all=git(['cat-file','--batch'],{input:names.map(n=>ref+':'+n+'\n').join('')})
 const store=new Map()
 let pos=0
 for(const file of names){
   const end=all.indexOf(10,pos),header=all.toString('utf8',pos,end).split(' ')
   if(header[1]!=='blob')throw Error('Missing blob '+file)
   const size=Number(header[2])
   store.set(file.slice(7),all.subarray(end+1,end+1+size))
   pos=end+size+2
 }
 return store
}
const old=mode==='old'?snapshot(oldRef):null,ui=path.join(repo,'app','ui')
const cache=new Map()
function asset(name) {
 if(!cache.has(name)){
  const file=path.resolve(ui,name)
  if(!file.startsWith(ui+path.sep))throw Error('invalid path')
  const body=old?old.get(name):fs.existsSync(file)?fs.readFileSync(file):null
  if(body)hashes[name]=crypto.createHash('sha256').update(body).digest('hex')
  cache.set(name,body)
 }
 return cache.get(name)
}
function check(name,actual,expected){
 const ok=JSON.stringify(actual)===JSON.stringify(expected)
 logs.push({name,actual,expected,ok})
 if(!ok)failures.push(logs.at(-1))
}
async function launch(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_BIN,args:['--disable-background-networking','--disable-extensions','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
 const ctx=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'})
 await ctx.route('**/*',r=>{
    const u=new URL(r.request().url()),f=decodeURIComponent(u.pathname)
    if(u.origin!==origin){errors.push('external '+u.hostname);return r.abort()}
    if(f==='/api/rpc'){
      const m=r.request().postDataJSON()?.method;rpc.add(m)
      return r.fulfill({json:{ok:true,data:mock[m]||[]}})
    }
    const file=f==='/'?'index.html':f.replace(/^\/ui\//,'')
    const contentType={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'}[path.extname(file)]
    const body=!file.startsWith('/')&&contentType&&asset(file)
    if(!body)return r.fulfill({status:204})
    return r.fulfill({contentType,body})
 })
 await ctx.addInitScript(()=>{
  window.EventSource=window.WebSocket=class{addEventListener(){}close(){}}
  const noop=()=>{},ok=async()=>({ok:true})
  window.__last=null;window.__released=[]
  window.dyWin={isElectron:true,embed:{onUrl:noop,onResize:noop,onReady:noop,onFail:noop,nav:ok,
   releaseTab:async id=>{window.__released.push(id);return {ok:true}},
   hide:async()=>{window.__last=null;return {ok:true}},show:async o=>{window.__last=o;return {ok:true,url:'https://platform.example.invalid/creator/home'}}}}
 })
 const p=await ctx.newPage()
 p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(3800)
 const click=s=>p.locator(s).first().click()
 const row=n=>click('.rail-row[data-acc="qa-'+n+'"] .rr-name-t')
 const side=k=>click('#hb-left [data-hb="'+k+'"]')
 const tab=n=>click('#winTabs [data-acc="qa-'+n+'"] .at-nm')
 const close=n=>click('#winTabs [data-acc="qa-'+n+'"] .at-x')
 const acct='qa-',id=n=>acct+n
 async function read(){
   await p.waitForTimeout(200)
   return p.evaluate(()=>{
     const $=s=>document.querySelector(s),visible=s=>[...document.querySelectorAll(s)].filter(e=>e.offsetWidth&&e.offsetHeight)
     const left=visible('#hb-left [data-hb]').map(n=>n.dataset.hb)
     const box=s=>$(s)?.getBoundingClientRect()
     const tabs=visible('#winTabs .acc-tab:not(.home)').map(n=>n.dataset.acc)
     const duplicates=visible('#hb-pages [data-hb]').map(n=>n.dataset.hb).filter(k=>left.includes(k))
     const bar=box('#winTabs'),on=box('#winTabs .acc-tab.on'),host=box('.live-pane.sel .embed-host'),head=box('#hb-head'),keys=box('#hb-winctrl')
     return {page:DY.state.active,sel:DY.state.panelSel,tabs,duplicates,embed:window.__last?.id,active:visible('#winTabs .acc-tab.on').map(n=>n.dataset.acc),side:visible('#hb-left .is-on').map(n=>n.dataset.hb),
     overflow:document.documentElement.scrollWidth-innerWidth,winInside:keys&&keys.right<=innerWidth+1&&keys.left>=head.left,
     hostOK:!!host&&host.width>200&&host.x>0&&host.right<=innerWidth+1&&host.bottom<=innerHeight+1&&host.y>=head.bottom-1,
     tabVisible:!!on&&on.left>=bar.left-1&&on.right<=bar.right+1,
     rows:document.querySelectorAll('.rail-row').length,sidePanel:left.filter(k=>k==='panel').length,release:window.__released}
   })
 }
 async function back(){
   if(await p.locator('#hb-left [data-hb=panel]:visible').count())await side('panel')
   else {await side('harbor');await click('#hb-pages [data-hb=panel]')}
   await p.waitForSelector('.rail-row:visible')
 }
 function selected(label,state,n){
   check(label+' selected / tab / platform',[state.sel,state.active,state.embed],[id(n),[id(n)],id(n)])
 }
 await p.goto(origin+'/#/panel',{waitUntil:'domcontentloaded'})
 await p.waitForSelector('.rail-row:visible')
 await row(7);await row(5);await row(2)
 let v=await read()
 check('17 grouped accounts',v.rows,17)
 check('only one sidebar account entry',v.sidePanel,1)
 check('left shows account space',v.side,['panel'])
 check('top has no duplicate account routes',v.duplicates,[])
 check('opening order',v.tabs,[7,5,2].map(id))
 selected('third',v,2)
 await tab(7);await tab(2)
 await side('calendar')
 await p.waitForSelector('.cal-grid')
 v=await read()
 check('calendar has no duplicate global routes',v.duplicates,[])
 check('calendar left',v.side,['calendar'])
 await back()
 v=await read()
 selected('back from calendar',v,2)
 check('back tab order',v.tabs,[7,5,2].map(id))
 if(v.sel!==id(2))await tab(2)
 await close(2)
 v=await read()
 selected('close current goes to most recent (not adjacent)',v,7)
 check('released only closed tab',v.release,[id(2)])
 if(v.sel!==id(7))await tab(7)
 await close(5)
 v=await read()
 selected('close background',v,7)
 check('remaining tab',v.tabs,[id(7)])
 await row(5);await row(1)
 await p.setViewportSize({width:1040,height:660})
 for(const k of ['drafts','records','harbor','calendar']){
   await side(k)
   v=await read()
   check(k+' sidebar / page / no overflow',[v.side,v.page,v.overflow,v.winInside],[[k],k,0,true])
   check(k+' duplicate routes',v.duplicates,[])
 }
 await back()
 v=await read()
 selected('back after four pages',v,1)
 for(const k of [9,6,8,4,11,13,3])await row(k)
 await p.setViewportSize({width:1920,height:1080})
 await row(3)
 const geom=()=>p.evaluate(()=>{
    const rec=s=>{const {left,right}=document.querySelector(s).getBoundingClientRect();return [left,right]}
    return {tab:rec('#winTabs .acc-tab.on'),bar:rec('#winTabs'),plus:rec('#winTabs .tab-add'),sel:DY.state.panelSel,scroll:document.querySelector('#winTabs').scrollLeft}
 })
 const verify=async name=>{
   await p.waitForTimeout(450)
   const state=await geom()

   check(name+' active tab visible',state.tab[0]>=state.bar[0]-1&&state.tab[1]<=Math.min(state.plus[0],state.bar[1])+1,true)
 }
 await verify('1920')
 await p.setViewportSize({width:1040,height:660})
 await verify('1040 before clicking')
 await row(3)
 await verify('1040 after clicking')

 for(const [width,height] of [[1040,660],[1280,800],[1024,720]]){
   await p.setViewportSize({width,height})
   await tab(7)
   await row(3)
   v=await read()
   selected('narrow '+width,v,3)
   check('layout '+width+' overflow / controls / host / selected tab',[v.overflow,v.winInside,v.hostOK,v.tabVisible],[0,true,true,true])
   check('10 tabs '+width,v.tabs,[7,5,1,9,6,8,4,11,13,3].map(id))
 }
 await close(3)
 v=await read()
 selected('after scrolling and closing',v,7)
 check('previous tab brought into view',v.tabVisible,true)
 await side('harbor')
 await click('.hb-line[data-hb=account][data-id="qa-0"]')
 v=await read()
 selected('dashboard account action',v,0)
 check('dashboard action keeps left location',v.side,['panel'])
 await close(0)
 v=await read()
 selected('closing dashboard-created tab',v,7)
 if(deep){
  if(v.sel!==id(7))await tab(7)
  const manager=p.locator('[data-hb=channels]:visible').first()
  await manager.click()
  const card=p.locator('.hc-card[data-id=qa-10] .hc-link')
  await card.click()
  v=await read()
  selected('channel manager action',v,10)
  await row(15)
  await close(15)
  v=await read()
  selected('previous channel-manager account',v,10)
  if(v.sel!==id(10))await tab(10)
  await click('.fl-toggle[title="山行"]')
  await p.locator('#rail-q').fill(accounts[10].name)
  await side('records');await back()
  check('search query restored',await p.locator('#rail-q').inputValue(),accounts[10].name)
  check('one filtered account visible',await p.locator('.rail-row:visible').count(),1)
  await p.locator('#rail-q').fill('')
  check('category folded after cross-page search',await p.locator('.fl-toggle[title="山行"]').getAttribute('aria-expanded'),'false')
  check('category membership unchanged',await p.evaluate(()=>DY.state.accounts.map(a=>[a.id,a.groups])),accounts.map(a=>[a.id,a.groups]))
  await click('.fl-toggle[title="山行"]')
  await tab(1)
  await side('calendar')
  await back()
  v=await read()
  selected('returned to previously manually chosen tab',v,1)
  await close(1)
  v=await read()
  selected('closing tab after return',v,10)
  if(v.sel!==id(10))await tab(10)
  for(const k of ['comments','dash','env','pub-video','inspire']){
   await side(k)
   v=await read()
   check('other: '+k+' left / page / no overflow',[v.side,v.page,v.overflow,v.winInside],[[k],k,0,true])
   // A local section may have the same default route as its parent, but never links to a different main section.
   check('other: '+k+' repeated cross-section links',v.duplicates.filter(route=>route!==k),[])
  }
  await back()
  v=await read()
  selected('return from tools',v,10)
 }
 if(manage){
  if(v.sel!==id(10))await tab(10)
  if(await p.locator('#nv-accounts [data-hb=channels]:visible').count()){
    await click('#nv-accounts [data-hb=channels]')
    await p.locator('.hc-side button',{hasText:'账号列表'}).click()
  }else await click('#hb-pages [data-hb=acc-data]')
  v=await read()
  check('account list available / sidebar',[v.page,v.side],['acc-data',['panel']])
  await click('#hb-pages [data-hb=health]')
  v=await read()
  check('account health available / sidebar',[v.page,v.side],['health',['panel']])
  await click('#hb-pages [data-hb=acc-data]')
  await p.locator('#content .tbl tbody tr',{hasText:accounts[12].name}).getByRole('button',{name:'打开',exact:true}).click()
  v=await read()
  selected('account list opened',v,12)
  await row(16);await close(16)
  v=await read()
  selected('most recent from account list',v,12)
  if(v.sel!==id(12))await tab(12)
  await side('records')
  await click('#hb-pages [data-hb=review]')
  v=await read()
  check('records review reachable / sidebar',[v.page,v.side],['review',['records']])
  await side('records')
  v=await read()
  check('back to records',v.page,'records')
  await back()
  v=await read()
  selected('account after records',v,12)
 }
 if(mode==='current'){
  await side('calendar')
  await click('details.calendar-filters summary')
  await click('details.calendar-filters input[type=checkbox]')
  check('calendar filter works after rerender',await p.locator('details[open] input[type=checkbox]:checked').count(),1)
  await click('details.calendar-filters summary')
  await back()
  await click('#winTabs .tab-add')
  await p.locator('.nt-home.sel .nt-input').fill('山海散步')
  await tab(12)
  await click('#winTabs .acc-tab.home .at-nm')
  check('search survives account selection',await p.locator('.nt-home.sel .nt-input').inputValue(),'山海散步')
  await click('#winTabs .acc-tab.home.on .at-x')
  selected('closing search returns to account',await read(),12)
  for(const value of (await read()).tabs)await close(Number(value.slice(3)))
  const last=await read()
  check('last tab closed without launching a different account',[last.tabs,last.embed,await p.locator('.nt-home.sel:visible').count()],[[],null,1])
  check('all accounts remain',last.rows,17)
 }
 await p.close()
 await ctx.close()
 }finally{await browser.close()}
}
launch().catch(e=>errors.push(e.stack)).finally(()=>{
 const results={mode,oldRef,checks:logs.length,failed:failures.length,errors,failures,rpc:[...rpc],hashes,logs}
 fs.writeFileSync(path.join(repo,'audit','navigation-'+mode+'.json'),JSON.stringify(results,null,2)+'\n')
 console.log(JSON.stringify({mode,checks:logs.length,failed:failures.length,errors,failures}))
 if(failures.length||errors.length)process.exitCode=1
})
