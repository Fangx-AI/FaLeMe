'use strict';
const {chromium}=require('playwright'),a=require('node:assert/strict'),p=require('path'),root=require('node:path').resolve(__dirname,'..');
const {read}=require(p.join(root,'app/main/account-reader')), {ALL}=require(p.join(root,'app/main/platforms/sites'));
const {setup,person}=require('./owner-fixture.cjs');
const extra=['kuaishou','jianshu','yiche','dayu','yidian','xueqiu'];
let count=0,fail=0,requests=0;
async function test(key,fn){count++;try{await fn()}catch(e){fail++;if(fail<=4)console.log('FAIL',key,e.message.slice(0,140))}}
(async()=>{
 const b=await chromium.launch({executablePath:process.env.BROWSER_BIN,headless:true});
 try{
 const page=await b.newPage({offline:true,serviceWorkers:'block'});let url;
 await page.route('**/*',r=>r.request().isNavigationRequest()&&r.request().url()===url?r.fulfill({contentType:'text/html',body:'<body></body>'}):(requests++,r.abort()));
 for(const platform of extra){
  url=ALL[platform].homeUrl;await page.goto(url);
  const name='虚拟作者乙',nick='<b class="account-name">'+name+'</b>',stat='<div>累计粉丝数</div><div>0</div>',card=x=>'<section aria-label="当前账号">'+x+'</section>';
  const check=async(html)=>{await page.setContent(html);return page.evaluate(read,{platform,name,manualHome:url})};
  for(const [label,body,val] of [
    ['zero',card(nick+stat),'0'],['rounded',card(nick+stat.replace('0','1.5万')),'1.5万'],['login',card(nick+stat)+'<div class="login-box">请先登录</div>'],['verify',card(nick+stat)+'<dialog open>请完成验证</dialog>'],
    ['outsider',nick+stat],['peer','<aside>'+card(nick+stat)+'</aside>'],['draft','<article>'+card(nick+stat)+'</article>'],['stray',card(nick)+stat],
    ['invisible',card('<i style="opacity:0">'+nick+'</i>'+stat)],['two',card(nick+stat)+card(nick.replace('乙','丙')+stat)],['hidden-digit',card(nick+stat.replace('0','5<i style="opacity:0">6</i>')),'5'],
    ['other',card(nick.replace('乙','丙')+stat)],['period',card(nick+stat.replace('累计','近30天'))],['customer',card(nick+stat.replace('粉丝','客户'))],['conflict',card(nick+stat+stat.replace('0','8'))]]){
   await test(platform+label,async()=>{const r=await check(body);a.equal(r.stats?.fans,val);if(val!=null)a.equal(r.identity,'ok');a.equal((r.rows||[]).length,0)})
  }
  await test(platform+'wrong-path',async()=>{await page.evaluate(()=>history.replaceState(null,'','/public'));a.equal((await check(card(nick+stat))).stats?.fans,undefined)});
 }
 }finally{await b.close()}
 const tryRead=async (platform,overrides={},plus=[],modify=()=>{},opts={})=>{
  const row={...person('local1'),platform,...overrides},x=setup({accounts:[row,...plus]});let calls=0;
  const before=JSON.stringify(x.store.db);
  x.observe.browse=async args=>{calls++;a.equal(args.account.id,row.id);a.equal(args.mode,'stats');modify(x,row);return {fans:'0',nickname:'private',token:'private',reportedNet30:-1}};
  const r=await x.rpc('center.ownerPreview',{id:row.id,platform,...opts});
  if(JSON.stringify(r).includes('private'))throw Error('leak');
  if(!calls||r.ok)a.equal(JSON.stringify(x.store.db),before);
  return {r,calls}
 };
 for(const k of Object.keys(ALL).filter(k=>k!=='demo'&&k!=='bili'))await test(k+' preview',async()=>{
  const {r,calls}=await tryRead(k);a.equal(calls,k==='qy'?0:1);if(k==='qy')a.equal(r.reason,'unsupported');else{a.equal(r.ok,true);a.equal(r.stats.fans,0);a.equal(r.stats.reportedNet30,-1)}});
 for(const opts of [{hidden:true},{provisional:true},{switching:true},{loginRequired:true},{identityUnverified:true},{identityMismatch:true},{loginState:'expired'},{id:'@bad'},{name:'主站'},{deleted:true}])await test(JSON.stringify(opts),async()=>{const {r,calls}=await tryRead('xhs',opts);a.equal(calls,0);a.equal(r.ok,false)});
 for(const record of [person('local1'),{...person('other'),platform:'xhs',loginNickname:'虚拟-local1'},person('local!1')])await test('ambiguous',async()=>a.equal((await tryRead('xhs',{},[record])).calls,0));
 await test('changed',async()=>{let {r,calls}=await tryRead('xhs',{},[],(_,row)=>row.uid='new');a.equal(calls,1);a.equal(r.ok,false)});
 await test('extra args',async()=>a.equal((await tryRead('xhs',{},[],undefined,{url:'https://example.invalid'})).calls,0));
 await test('swapped platform',async()=>a.equal((await tryRead('xhs',{},[],undefined,{platform:'sph'})).calls,0));
 for(const k of [...extra,'qy','netease'])await test(k+' no schedule',async()=>{const x=setup({accounts:[{...person(),platform:k}]});let n=0;x.observe.browse=async()=>{n++;return {fans:0}};await x.center.run({kind:'daily'}).catch(()=>{});a.equal(n,0)});
 console.log({count,fail,requests});if(fail||requests)process.exitCode=1
})().catch(e=>{console.error(e);process.exitCode=2})
