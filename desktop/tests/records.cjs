'use strict'
// In-memory RPC, no Electron and no app data. Pass a candidate app directory via REVIEWAPP.
// No real publication or account API is available even on a test failure.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto')
const {isDeepStrictEqual}=require('node:util')
const {chromium}=require('playwright')
const shell=process.env.BROWSER_BIN||path.join(process.env.LOCALAPPDATA,'ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe')
for(const k of Object.keys(process.env))if(/^(?:http|https|all)_proxy$/i.test(k))delete process.env[k]
const edge=process.argv.includes('--edge')
const here=__dirname
Object.assign(process.env,{NO_PROXY:'*',TEMP:here,TMP:here,TMPDIR:here})
const root=path.resolve(process.env.REVIEWAPP||path.resolve(here,'../app'),'ui')
const hash=x=>crypto.createHash('sha256').update(x).digest('hex')
const origin='http://127.0.0.1:19120'
const sample=JSON.stringify(require('./records-fixture.cjs')).replace(/^\uFEFF/,'')
const raw=JSON.parse(sample)
const evidence={sampleHash:hash(sample),checks:0,failures:[],errors:[],external:[],calls:{},scenario:{},files:{}}
const eq=(key,got,want)=>{evidence.checks++;if(!isDeepStrictEqual(got,want))evidence.failures.push({key,got,want})}
const cached=new Map()
const types={'.html':'text/html','.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff':'font/woff','.woff2':'font/woff2'}
async function harness(browser,fixture,width=1280,height=800){
 const {tasks,accounts,drafts}=fixture
 const groups=[...new Set(accounts.flatMap(a=>a.groups||[]))]
 const changes={'accounts.list':accounts,'drafts.list':drafts,'tasks.list':tasks,'settings.get':{groups,autoClick:false},'health.list':{items:[]},'live.list':[],'envs.list':[],info:{platforms:[]}}
 const mock={'shell.snapshot':{versions:{a:1},changes},'groups.list':{names:groups,groups:groups.map(name=>({name,ids:accounts.filter(a=>a.groups?.includes(name)).map(a=>a.id)}))},...changes}
 const ctx=await browser.newContext({viewport:{width,height},locale:'zh-CN',timezoneId:'Asia/Shanghai',deviceScaleFactor:1,serviceWorkers:'block'})
 await ctx.route('**/*',async route=>{
  const req=route.request(), u=new URL(req.url())
  if(u.origin!==origin){evidence.external.push(u.hostname);return route.abort()}
  if(u.pathname==='/api/rpc'){
   const m=req.postDataJSON()?.method
   evidence.calls[m]=(evidence.calls[m]||0)+1
   return route.fulfill({json:{ok:true,data:mock[m]??[]}})
  }
  const url=u.pathname==='/'?'/ui/index.html':decodeURIComponent(u.pathname)
  if(!url.startsWith('/ui/'))return route.fulfill({status:204})
  const file=path.resolve(root,url.slice(4)),type=types[path.extname(file)]
  if(!file.startsWith(root+path.sep)||!type||!fs.existsSync(file))return route.fulfill({status:204})
  const body=cached.get(file)||fs.readFileSync(file)
  cached.set(file,body)
  evidence.files[url]=hash(body)
  return route.fulfill({contentType:type,body})
 })
 await ctx.addInitScript(()=>{
  window.EventSource=window.WebSocket=class{addEventListener(){} close(){}}
  const noop=()=>{},ok=async()=>({ok:true})
  window.dyWin={isElectron:true,embed:{onUrl:noop,onResize:noop,onReady:noop,onFail:noop,nav:ok,releaseTab:ok,hide:ok,show:ok}}
 })
 const p=await ctx.newPage()
 p.setDefaultTimeout(5500)
 p.setDefaultNavigationTimeout(30000)
 p.on('pageerror',e=>evidence.errors.push(e.stack||e.message))
 await p.goto(origin+'/#/records')
 await p.locator('#content[data-route=records] button[data-account]').first().waitFor()
 await p.evaluate(()=>document.fonts.ready)
 return p
}
async function main(){
 const browser=await chromium.launch({headless:true,executablePath:shell,args:['--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
  const all=require(edge?'./records-edge.cjs':'./records-scenarios.cjs')
  for(const [scenario,fn] of Object.entries(all)){
   const obs=evidence.scenario[scenario]={}
   let p
   try{
     const start=async (...args)=>{p=await harness(browser,...args);return p}
     await fn({start,raw:structuredClone(raw),eq:(key,a,b)=>eq(scenario+' '+key,a,b),obs})
   }catch(e){
     evidence.errors.push(scenario+' '+(e.stack||e.message))
     if(p)obs.diagnostic=(await p.locator('#content').innerText().catch(()=>''))?.slice(0,800)
   }finally{for(const ctx of browser.contexts())await ctx.close()}
  }
 }finally{await browser.close()}
 eq('tested asset stability',[...cached].filter(([file,body])=>!fs.existsSync(file)||!fs.readFileSync(file).equals(body)).map(([file])=>path.basename(file)),[])
 eq('external requests',evidence.external,[])
 eq('unexpected writes',Object.keys(evidence.calls).filter(m=>/submit|cancel|publish|reply|login|remove|send|syncNow|save|retry|runNow|tasks\.(?:run|batch|create)|accounts\.(?!list|health)/i.test(m)),[])
}
main().catch(e=>evidence.errors.push(e.stack||e.message)).finally(()=>{
 const files=Object.entries(evidence.files).sort(([a],[b])=>a.localeCompare(b))
 const stamp=hash(JSON.stringify(files)).slice(0,12)
 fs.writeFileSync(path.join(here,'../audit/',(edge?'edge-':'current-')+stamp+'.json'),JSON.stringify(evidence,null,2)+'\n')
 console.log(JSON.stringify({stamp,checks:evidence.checks,events:evidence.calls,external:evidence.external,issues:evidence.failures.length,failures:evidence.failures.slice(0,8),errors:evidence.errors.slice(0,4).map(e=>e.slice(0,420))}))
 if(evidence.errors.length||evidence.failures.length)process.exitCode=1
})
