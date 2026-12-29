'use strict';
// Cross-check account-space identity evidence with the statistics reader. No real sessions.
const fs=require('node:fs'),p=require('node:path'),vm=require('node:vm'),{chromium}=require('playwright');
const root=require('node:path').resolve(__dirname,'..');
const {read}=require(p.join(root,'app/main/account-reader.js'));
const src=fs.readFileSync(p.join(root,'app/main/electron-main.js'),'utf8');
const who=vm.runInNewContext(src.slice(src.indexOf('function readWeiboUid(name)'),src.indexOf('function frameWalk(',src.indexOf('function readWeiboUid(name)')))+'\nPROFILE_SCRIPT');
const day=n=>new Date(Date.now()+288e5-n*864e5).toISOString().slice(0,10);
const cases=[];const name='夜读者27',other='另一位作者';
(async()=>{
 const b=await chromium.launch({executablePath:process.env.BROWSER_BIN,headless:true});let external=0;
 try{
 const ctx=await b.newContext({offline:true,serviceWorkers:'block'}), pg=await ctx.newPage();
 await ctx.route('**/*',r=>r.request().isNavigationRequest()&&r.request().url()==='https://creator.xiaohongshu.com/new/home'?r.fulfill({contentType:'text/html; charset=utf-8',body:'<body></body>'}):(external++,r.abort()));
 await pg.goto('https://creator.xiaohongshu.com/new/home');
 const header='<div class="creator-header"><div class="name-box">'+name+'</div></div>';
 const card=(nick=name,cls='account-name',line='<div>7 关注数 999 粉丝数 82 获赞与收藏</div>')=>'<div class="account-info"><span class="'+cls+'">'+nick+'</span><span>账号状态正常</span>'+line+'<span>小红书账号：fixture_X</span></div>';
 const split='<div><span>7</span><span>关注数</span><span>999</span><span>粉丝数</span><span>82</span><span>获赞与收藏</span></div>';
 const net=v=>'<div class="account-total"><span>近30天净增粉丝</span><b>'+v+'</b></div>';
 const work=(s,t)=>'<div class="note-card"><div class="note-card__title">'+s+'</div><div class="note-card__time">'+day(4)+'</div>'+t+'</div>';
 const table=(v,dt=day(1))=>'<table><thead><tr><th>日期</th><th>当日播放量</th></tr></thead><tbody><tr><td>'+dt+'</td><td>'+v+'</td></tr></tbody></table>';
 async function test(label,body,expect){
  await pg.setContent('<html><head><meta charset="UTF-8"></head><body>'+body+'</body></html>');
  const login=await pg.evaluate(who),r=await pg.evaluate(read,{platform:'xhs',name});
  const result={login:login?.visibleName&&login.confident?login.name===name?'match':'other':'unknown',identity:r.identity,blocked:!!r.error,fan:r.stats?.fans,net:r.stats?.reportedNet30,daily:r.rows?.[0]?.daily?.[day(1)]?.playN};
  const pass=expect(result);cases.push({label,pass,result});
 }
 const verified=r=>r.login==='match'&&r.identity==='ok'&&r.fan==='999'&&!r.blocked;
 const no=r=>r.identity!=='ok'||r.blocked;
 await test('same validated account, split labels',header+card(name,'account-name',split),verified);
 await test('same validated account, known home identity test layout',header+card(),verified);
 await test('semantic profile layout from login tests',card(name,'profile-display',split),verified);
 await test('profile contradicts header',header+card(other,'profile-display',split),no);
 await test('status text alone',card('账号状态正常'),no);
 await test('name only in feed card', '<section class="feed-item"><b class="name-box">'+name+'</b></section>'+net(28),no);
 await test('real visible login box',header+card()+'<div class="login-box">请先登录</div>',no);
 await test('explicit 30 day control',header+net('-5'),r=>r.net===-5);
 await test('same number with 7 day filter',header+net('82').replace('近30天','近7天'),r=>r.net===undefined);
 await test('nested hidden increment not a trailing digit',header+net('82<span style="opacity:0">5</span>'),r=>r.net===82||r.net===undefined);
 await test('different user widget cannot claim owner net',header+'<aside class="peer-card"><b>其他创作者</b>'+net(88)+'</aside>',r=>r.net===undefined);
 await test('daily 0 control',header+work('稿件一',table('0')),r=>r.daily===0);
 await test('two conflicting dated rows',header+work('稿件一',table(8)+table(9)),r=>r.daily===undefined);
 await test('unrelated hidden count inside dated cell',header+work('稿件一',table('58<span style="opacity:0">7</span>')),r=>r.daily===58||r.daily===undefined);
 await test('day precedes release',header+work('稿件一',table('15',day(5))),r=>r.daily===undefined);
 await test('nested card attribution',header+work('稿件一',work('稿件二',table('375'))),r=>r.daily===undefined);
 }finally{await b.close()}
 const failed=cases.filter(c=>!c.pass);
 console.log(cases.length,failed.length,external);for(const c of failed)console.log(c.label,JSON.stringify(c.result));if(failed.length||external)process.exitCode=1;
})().catch(e=>{console.error(e.message);process.exitCode=2});
