'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const root=path.resolve(process.env.REVIEWAPP||'app','ui');
const {chromium}=require('playwright');
const {topicStep}=require(path.join(root,'../main/xhs-topics'));
const origin='http://127.0.0.1:19652';
const out=path.resolve('output/playwright/xhs-series');
async function run(){
 const browser=await chromium.launch({executablePath:process.env.BROWSER_BIN,headless:true,
  args:['--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
  const account={id:'a',name:'山野摄影社',platform:'xhs',loginState:'ok',groups:['摄影']};
  const changes={'accounts.list':[account],'drafts.list':[],'tasks.list':[],'settings.get':{groups:['摄影'],autoClick:false},'health.list':{items:[]},'live.list':[],'envs.list':[],info:{platforms:[]}};
  const data={'shell.snapshot':{versions:{a:1},changes},'groups.list':{names:['摄影'],groups:[{name:'摄影',ids:['a']}]},...changes};
  const ctx=await browser.newContext({viewport:{width:1280,height:820},serviceWorkers:'block',locale:'zh-CN'});
  const errors=[],external=[];
  await ctx.route('**/*',r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin!==origin){external.push(u.origin);return r.abort()}
   if(u.pathname==='/api/rpc')return r.fulfill({json:{ok:true,data:data[req.postDataJSON().method]??[]}});
   const file=path.resolve(root,u.pathname==='/'?'index.html':decodeURIComponent(u.pathname).slice(4));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.fulfill({status:204});
   return r.fulfill({path:file});
  });
  await ctx.addInitScript(()=>{
   window.EventSource=window.WebSocket=class{addEventListener(){}close(){}};
   window.calls=[];
   const start=Date.parse('2030-08-02T10:00:00+08:00');
   const preview={start,end:start+7200000,due:start,interval:1200000,name:'山野摄影社',allowSkip:false,token:'demo',group:'摄影',
    entries:[0,1].map(i=>({title:i?'黎明之前':'小巷的夏天',state:'pending',version:'v'+i,attempts:0,form:{description:'旅行中记录的光影'+i,topics:['旅行','街头摄影'],collection:'城市漫游',ai:i===0,original:false},media:[{name:'封面'+i+'.jpg'},{name:'河岸'+i+'.jpg'}]}))};
   let status={phase:'idle'};
   window.dyWin={release:{
    seriesInspect:async()=>preview,
    seriesStart:async req=>{
     window.calls.push(req);
     return status={...preview,id:'virtual',nextAt:start,phase:'active',counts:{pending:2,published:0,review:0,hold:0,skipped:0,retry:0},reason:'已核对，等待下一篇'};
    },
    seriesStatus:async()=>status,
    seriesHalt:async req=>{window.calls.push(req);return status={...status,phase:'paused',reason:'已暂停'}}
   }};
  });
  const p=await ctx.newPage();p.setDefaultTimeout(18000);
  p.on('pageerror',e=>errors.push(e.message));
  const click=name=>p.getByRole('button',{name,exact:true}).last().click();
  const modal=p.locator('#modalBody');
  await p.goto(origin+'/#/pub-image');
  await click('图文批次与进度');await click('选择批次清单');
  await modal.getByText('城市漫游',{exact:true}).first().waitFor();
  assert.equal(await modal.locator('.rf-summary').count(),2);
  for(const s of ['山野摄影社','摄影','小巷的夏天','封面0.jpg','河岸1.jpg','#街头摄影','未选 AI 标注','含 AI 生成内容','按序','20 分钟'])assert((await modal.innerText()).includes(s),s);
  fs.mkdirSync(out,{recursive:true});
  await p.screenshot({path:path.join(out,'preview.png')});
  await click('确认排期与发布');
  assert.deepEqual(await p.evaluate(()=>window.calls),[]);
  await click('取消');
  assert.deepEqual(await p.evaluate(()=>window.calls),[]);
  await click('图文批次与进度');await click('选择批次清单');
  await modal.getByRole('checkbox').check();
  await click('确认排期与发布');
  await p.getByText('暂停批次',{exact:true}).waitFor();
  assert.deepEqual(await p.evaluate(()=>window.calls),[{token:'demo',versions:['v0','v1'],confirm:true}]);
  await p.screenshot({path:path.join(out,'scheduled.png')});
  await click('暂停批次');
  await p.getByText('核对原清单',{exact:true}).waitFor();
  assert.deepEqual(await p.evaluate(()=>window.calls.at(-1)),{id:'virtual',end:false});
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  const topic=await ctx.newPage();
  await topic.setContent('<div class="name-box">测试</div><div class="tiptap ProseMirror" contenteditable="true"><p>样例 <span class="suggestion">#AI提示</span></p></div><div class="tippy-box" data-state="visible"><div class="items"></div></div>');
  const outcomes=await topic.evaluate(fn=>{
   const step=Function('location','return ('+fn+')')({origin:'https://creator.xiaohongshu.com',pathname:'/publish/publish'});
   const arg={name:'测试',action:'pick',query:'AI提示',description:'样例',topics:['AI提示词'],i:0};
   const box=document.querySelector('.items');
   const add=(text,label='1 万浏览')=>{
    const row=document.createElement('div');row.className='item';
    row.innerHTML='<span class="name">'+text+'</span> '+label;
    box.appendChild(row);
    row.onclick=()=>{hits++};
    return row;
   };
   document.querySelector('[contenteditable]').focus();
   let hits=0;
   add('#AI提示词集');add('#AI提示词','新建话题');add('#AI提示词').hidden=true;
   const no=step(arg);
   const match=add('#AI提示词');const yes=step(arg);
   add('#AI提示词');const clash=step(arg);
   match.remove();
   document.querySelector('.name-box').innerText='别的账号';
   const switched=step(arg);
   return {no,yes,clash,switched,hits};
  },topicStep.toString());
  assert.equal(outcomes.no.ok,false);assert.equal(outcomes.yes.ok,true);assert.equal(outcomes.hits,1);
  assert.match(outcomes.clash.error,/同名/);assert.match(outcomes.switched.error,/账号/);
  assert.deepEqual(external,[]);
  console.log('PASS xhs-series-ui17 · preview / consent / cancel / pause / exact match / duplicates / identity');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
