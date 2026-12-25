'use strict';
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require(require.resolve('playwright',{paths:[__dirname,path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')]}));
const root=path.resolve(__dirname,'..'),app=path.resolve(process.env.REVIEWAPP||path.join(root,'../accounts06/base'));
const out=path.join(root,'output/playwright/qa-'+path.basename(app));
const shell=process.env.BROWSER_BIN||path.join(process.env.LOCALAPPDATA,'ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe');
const accounts=Array.from({length:24},(_,i)=>({id:'qa'+i,platform:i%2?'xhs':'douyin',
  name:i===1?'山间手作与自然生活观察笔记创作工作室第二频道':'虚构茶室'+(i+1),unread:i===1?128:8,loginState:'ok'}));
const snap={info:{version:'qa'},'accounts.list':accounts,'drafts.list':[],'tasks.list':[],'settings.get':{},'live.list':[],'envs.list':[]};
const results=[],errors=[];
(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({headless:true,executablePath:shell,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    for(const [width,height] of [[1024,720],[1440,900]]){
      const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block',offline:true});
      page.setDefaultTimeout(2200);
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',route=>{
        const u=new URL(route.request().url());
        if(u.origin!=='http://qa.invalid'||!u.pathname.startsWith('/ui/')||!/\.(css|html|js)$/.test(u.pathname))return route.fulfill({status:204});
        const file=path.resolve(app,'.'+u.pathname);
        return file.startsWith(path.join(app,'ui')+path.sep)&&fs.existsSync(file)?route.fulfill({path:file}):route.abort();
      });
      await page.addInitScript(data=>{
        window.EventSource=class{addEventListener(){}close(){}};
        window.shows=[];
        window.dyWin={isElectron:true,embed:new Proxy({hide:async()=>{},show:async p=>{shows.push(p);return {ok:true};}},{get:(t,k)=>t[k]||(()=>{})})};
        window.fetch=async (_,options)=>{
          const {method}=JSON.parse(options.body);
          const value=method==='shell.snapshot'?{changes:data,versions:{}}:method==='groups.list'?[]:
            method==='verify.get'?{conf:{},missing:[]}:method==='doctor.check'?{items:[]}:method==='accounts.list'?data[method]:[];
          return new Response(JSON.stringify({ok:true,data:value}));
        };
      },snap);
      await page.goto('http://qa.invalid/ui/index.html#/panel');
      try {
        for(const [step,id] of ['qa0','qa1','qa0'].entries()){
          await page.locator('.rail-row[data-acc="'+id+'"] .rr-name-t').click();
          await page.waitForFunction(id=>window.shows.at(-1)?.accountId===id,id);
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
          const m=await page.evaluate(id=>{
            const q=s=>document.querySelector(s);
            const rect=s=>{const r=q(s)?.getBoundingClientRect();return r&&[r.x,r.y,r.width,r.height].map(Math.round)};
            const row='.rail-row[data-acc="'+id+'"] ';
            return {id,active:q('.rail-row.on')?.dataset.acc,host:rect('.live-pane.sel .embed-host'),
              pane:q('.live-pane.sel')?.dataset.acc,show:shows.at(-1).bounds,
              name:rect(row+'.rr-name-t'),badge:rect(row+'.rr-badge'),rail:rect('.acc-rail'),
              status:rect(row+'.fm-status'),head:rect('.live-pane.sel .live-head'),overflow:document.documentElement.scrollWidth-innerWidth};
          },id);
          results.push({width,height,...m});console.log(width,JSON.stringify(m));
          await page.screenshot({path:path.join(out,width+'-'+step+'-'+id+'.png')});
          const [x,y,w,h]=m.host;
          const check=(ok,label)=>{if(!ok)errors.push(width+' '+id+' '+label)};
          check(y<256&&h>height-257,'no gain over baseline 256px top stack');
          check(m.name[2]>0&&(!m.badge||!m.badge[2]||m.name[0]+m.name[2]<=m.badge[0]+1),'nickname overlaps unread');
          check(m.active===id&&m.pane===id,'selection');
          check(x+w<=width+1&&y+h<=height+1&&x>=0&&y>=0,'host clipped');
          check([m.show.x,m.show.y,m.show.width,m.show.height].every((v,i)=>Math.abs(v-m.host[i])<=1),'host bounds mismatch');
          check(m.overflow<=1,'document overflow');
          check(!m.badge||!m.badge[2]||m.badge[0]+m.badge[2]<=m.rail[0]+m.rail[2]+1,'badge clipped');
        }
      } catch(e){errors.push(e.message.slice(0,240));console.log(await page.evaluate(()=>document.body.innerText.slice(0,340))); }
      await page.close();
    }
  } finally {await browser.close()}
  fs.writeFileSync(path.join(out,'metrics.json'),JSON.stringify({results,errors},null,2));
  console.log(errors);
  if(errors.length||results.length!==6)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
