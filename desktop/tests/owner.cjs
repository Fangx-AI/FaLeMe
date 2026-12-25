const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{chromium}=require('playwright')
const wd=path.resolve(__dirname,'..'),out=path.join(wd,'output/playwright')
const root='http://127.0.0.1:19906'
const names=['远山编辑室','春日研究所','城市漫游']
const accounts=Array.from({length:17},(_,i)=>({id:'local-'+i,name:['落日前的橘子','小林看市集','风从窗边来','橙子在路上','沿海散步','春日研究所','通勤路上听故事的人和一只橘猫','纸上行旅','遥远的晴天','橘子小报','衬衫与云','在南方散步','时光机','屋檐下的雨','木棉','小小编辑室','夏至电台'][i],platform:['xhs','douyin','weibo','toutiao','zhihu','xhs','douyin','om','toutiao','sohu','baijiahao','netease','sph','wechat','bili','zhihu','weibo'][i],loginState:'ok',lastLoginAt:new Date().toISOString(),unread:i===5?20:i===6?1200:0,groups:i>=12?[]:[names[i<5?0:i<7?1:2]],health:{ok:true}}))
const changes={'accounts.list':accounts,'drafts.list':[],'tasks.list':[],'settings.get':{groups:names,autoClick:false},'health.list':{items:[]},'live.list':[],'envs.list':[],info:{platforms:[]}}
const mock={'shell.snapshot':{versions:{a:1},changes},'groups.list':{names,groups:names.map(name=>({name,ids:accounts.filter(a=>a.groups.includes(name)).map(a=>a.id)}))},...changes}
async function go(){
 const b=await chromium.launch({executablePath:process.env.BROWSER_BIN,headless:true,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
  for(const version of process.argv.slice(2)){
   const folder=path.join(wd,version,'ui'),errors=[],methods=new Set()
   const p=await b.newPage({viewport:{width:1600,height:1000},serviceWorkers:'block'})
   p.setDefaultTimeout(5500)
   p.on('pageerror',e=>errors.push(e.message))
   await p.route('**/*',async r=>{
    const u=new URL(r.request().url()),f=decodeURIComponent(u.pathname)
    if(u.origin!==root){errors.push('external '+u.host);return r.abort()}
    if(f==='/api/rpc'){const m=r.request().postDataJSON()?.method;methods.add(m);return r.fulfill({json:{ok:true,data:mock[m]||[]}})}
    const file=path.resolve(folder,f==='/'?'index.html':f.replace(/^\/ui\//,''))
    if(file.startsWith(folder+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file})
    return r.fulfill({status:204})
   })
   await p.addInitScript(()=>{
     localStorage.setItem('faleme.rail.collapsed.v1',JSON.stringify(['远山编辑室']))
     window.EventSource=class{addEventListener(){} close(){}}
     window.WebSocket=class{addEventListener(){} close(){}}
     window.__last=null
     const noop=()=>{},ok=async()=>({ok:true})
     window.dyWin={embed:{onUrl:noop,onResize:noop,onReady:fn=>window.signalReady=fn,onFail:fn=>window.signalFailed=fn,nav:ok,releaseTab:ok,hide:async()=>{window.__last=null;return{ok:true}},show:async o=>{window.__last=o;return {ok:true,url:'https://platform.example.invalid/creator/home'}}}}
   })
   try{
    await p.goto(root+'/#/panel',{waitUntil:'domcontentloaded'})
    await p.waitForSelector('.rail-row:visible')
    await p.evaluate(()=>{const s=DY.state;s.tabs=[{route:'panel'},{route:'desk'},{route:'acc-data'},{route:'health'}];DY.renderPage()})
    await p.locator('.rail-row[data-acc="local-5"]').first().click()
    await p.waitForSelector('.live-pane.sel .embed-host')
    for(const [width,height] of [[1600,1000],[1280,800],[1024,720],[1920,1080]]){
     await p.setViewportSize({width,height});await p.waitForTimeout(480)
     const geom=await p.evaluate(()=>{
       const $=s=>document.querySelector(s),box=s=>{let r=$(s)?.getBoundingClientRect();return r?[r.x,r.y,r.width,r.height].map(Math.round):null}
       const active=$('.rail-row[data-acc="local-5"]'),host=$('.live-pane.sel .embed-host')
       const tools=[...document.querySelectorAll('button')].filter(n=>n.offsetWidth&&n.offsetHeight&&['后退','刷新','重新登录','检测登录'].includes(n.title||n.textContent)).map(n=>n.title||n.textContent)
       if(!host.querySelector('[data-mock]')){
         const placeholder=document.createElement('div')
         placeholder.dataset.mock='true';placeholder.style.cssText='position:relative;width:100%;height:100%;padding:24px 28px;background:#f7f9fc;color:#738297;font:14px Microsoft YaHei,sans-serif;display:grid;place-content:center;text-align:center;gap:8px'
         placeholder.innerHTML='<strong style="font-size:18px;color:#485a70;font-weight:500">平台网页显示区</strong><span>离线布局演示 · 未加载外部平台</span>'
         host.append(placeholder)
       }
       return {host:box('.live-pane.sel .embed-host'),rail:box('.acc-rail'),active:box('.rail-row[data-acc="local-5"]'),classes:document.body.className,total:$('.fm-rail-head')?.innerText,tools,overflow:document.documentElement.scrollWidth-innerWidth,embed:window.__last?.bounds,sel:DY.state.panelSel,rows:document.querySelectorAll('.rail-row').length}
     })
     console.log(version,width,JSON.stringify(geom))
     if(version==='app'){
      assert.equal(geom.tools.filter(t=>t==='后退').length,1)
      assert.equal(geom.tools.filter(t=>t==='刷新').length,1)
      assert.equal(geom.overflow,0)
      assert.deepEqual(Object.values(geom.embed),geom.host)
      assert.equal(geom.rows,17)
     }
     await p.screenshot({path:path.join(out,version+'-'+width+'.png')})
     fs.writeFileSync(path.join(out,version+'-'+width+'.json'),JSON.stringify(geom))
     assert(geom.host&&geom.sel==='local-5')
    }
    await p.locator('.rail-row[data-acc="local-6"]').first().click()
    await p.waitForFunction(()=>window.__last?.id==='local-6')
    await p.locator('.rail-row[data-acc="local-5"]').first().click()
    await p.waitForFunction(()=>window.__last?.id==='local-5')

if(version==='app'){
 const row=id=>p.locator('.rail-row[data-acc="local-'+id+'"]')
 assert.equal(await p.locator('#winTabs .acc-tab:not([data-acc])').count(),0)
 const host='.live-pane.sel .embed-host',toggle='.r3-toggle'
 const wide=await p.locator(host).boundingBox()
 await p.locator(toggle).click()
 await p.waitForFunction(x=>window.__last.bounds.width>x,wide.width)
 await p.locator(toggle).click()
 await p.waitForFunction(x=>window.__last.bounds.width===x,wide.width)
 const rail=p.locator('.acc-rail .rail-list')
 await rail.evaluate(n=>n.scrollTop=n.scrollHeight)
 const last=await row(16).boundingBox(),check=await p.locator('.r3-check').boundingBox()
 assert(last.y+last.height<=check.y+1,'last row occluded')
 await rail.evaluate(n=>n.scrollTop=0)
 await p.evaluate(()=>{const orig=dyWin.embed.show;window.failure='reject';dyWin.embed.show=async o=>{
   if(o.id==='local-6'&&window.failure==='reject')throw Error('simulated session failure')
   if(o.id==='local-6'&&window.failure==='response')return {ok:false,error:'simulated load failure',url:'https://failed.invalid'}
   return orig(o)
 }})
 await row(6).click()
 await p.locator('.space-retry').waitFor()
 await p.evaluate(()=>window.failure='response')
 await p.locator('.space-retry').click()
 await p.locator('.space-retry').waitFor()
 assert(!(await p.locator('.url-text').inputValue()).includes('failed.invalid'))
 await p.screenshot({path:path.join(out,'retry.png')})
 await p.evaluate(()=>window.failure=null)
 await p.locator('.space-retry').click()
 await p.waitForFunction(()=>window.__last?.id==='local-6'&&!document.querySelector('.space-retry'))
 await row(5).click()
 await p.waitForFunction(()=>window.__last?.id==='local-5')
 await p.getByRole('button',{name:'管理账号',exact:true}).click()
 await p.locator('dialog.hb-channels').getByText('账号列表',{exact:true}).click()
 await p.waitForSelector('#content[data-route="acc-data"]')
 assert.equal(await p.locator('body[data-space="panel"]').count(),0)
 await p.locator('#nav').getByText('账号空间',{exact:true}).click()
 await p.waitForSelector('body[data-space="panel"] .rail-row:visible')
 await p.waitForFunction(()=>window.__last?.id==='local-5')
 console.log('PASS collapse, last row, session failure, load failure, retry, exit and return')
}

    assert.deepEqual(errors,[])
   }catch(e){console.log('ERROR',e.message,errors,[...methods],(await p.locator('body').innerText()).slice(0,165));process.exitCode=1}
   finally{await p.close()}
  }
 }finally{await b.close()}
}
go().catch(e=>{console.error(e);process.exitCode=1})
