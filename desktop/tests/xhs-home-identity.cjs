'use strict';
// Synthetic profiles, real serialized Electron reader, no network or user session.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const main=path.join(process.env.REVIEWAPP||path.resolve(__dirname,'../app'),'main');
const text=fs.readFileSync(path.join(main,'electron-main.js'),'utf8');
const block=(a,b)=>{const i=text.indexOf(a),j=text.indexOf(b,i+1);assert(i>=0&&j>i);return text.slice(i,j)};
const code=block('function readWeiboUid(name)','function frameWalk(');
const reader=vm.runInNewContext(code+'\nPROFILE_SCRIPT');
const rows=[];
const home='https://creator.xiaohongshu.com/new/home';
const header=s=>'<div class="creator-header"><div class="name-box">'+s+'</div></div>';
const card=(s,c='account-name')=>'<div class="account-info"><span class="'+c+'">'+s+'</span><span>账号状态正常</span><div>7 关注数 999 粉丝数 82 获赞与收藏</div><span>小红书账号：fixture_X</span></div>';
(async()=>{
 let pageHtml='',unexpected=0;
 const browser=await chromium.launch({executablePath:process.env.BROWSER_BIN,headless:true,args:['--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
  const context=await browser.newContext({viewport:{width:1328,height:720},locale:'zh-CN',serviceWorkers:'block'});
  const p=await context.newPage();
  await context.route('**/*',request=>{
   if(request.request().isNavigationRequest()&&request.request().frame()===p.mainFrame())
     return request.fulfill({body:'<!doctype html><meta charset="UTF-8"><body>'+pageHtml+'</body>',headers:{'Content-Security-Policy':"img-src 'none'"},contentType:'text/html; charset=utf-8'});
   unexpected++;return request.abort();
  });
  async function check(label,html,want='',url=home,wantAvatar){
   pageHtml=html;
   await p.goto(url,{waitUntil:'domcontentloaded'});
   const actual=await p.evaluate(reader);
   const got=actual?.confident&&actual.visibleName?actual.name:'';
   rows.push({label,want,got,valid:got===want&&(!want?!actual.confident:!actual.platformUid)&&
     (wantAvatar===undefined||wantAvatar===actual.avatar)});
  }
  for(const name of ['Lumen','山里开店2031','Hello 旬日','拾光工作室']){
   await check('creator header '+name,header(name),name);
   await check('visible metrics card '+name,card(name),name);
   await check('two agreeing sources '+name,header(name)+card(name)+'<aside>平台公告</aside>',name);
  }
  const user='画本27';
  await check('known creator-info', '<div class="creator-info"><span class="nickname">'+user+'</span></div>',user);
  await check('known original home','<header class="creator-info"><span class="name">'+user+'</span></header>',user,'https://creator.xiaohongshu.com/creator/home');
  await check('unknown CSS modules with semantic account heading',card(user,'profile-display'),user);
  await check('conflicting header',header(user)+card('别的作者'));
  await check('conflicting card',card(user)+card('别的作者'));
  await check('hidden alternate',header(user)+'<div style="display:none">'+card('别的作者')+'</div>',user);
  await check('hidden cached text', '<script type="application/json">'+JSON.stringify({nickname:user})+'</script><p>'+user+'</p>');
  await check('not visible', '<div style="opacity:0">'+header(user)+'</div>');
  await check('background card', '<section aria-hidden="true">'+card(user)+'</section>');
  await check('wrong frame','<iframe srcdoc="<header class=creator-info><b class=name>虚构人物</b></header>"></iframe>');
  await check('note card','<section class="note-card"><div class="creator-info"><b class="name">'+user+'</b></div></section>');
  await check('comment list','<div class="comment-list">'+card(user)+'</div>');
  await check('article','<article>'+header(user)+'</article>');
  await check('status alone','<span>账号状态正常</span><span>关注数</span><span>粉丝数</span>');
  await check('switching',header(user)+'<div role=alert>切换中</div>');
  await check('login layer',header(user)+'<div class=login-box>验证</div>');
  await check('empty','<main>加载中</main>');
  await check('auth overlay',header(user)+'<div role="dialog">验证码登录</div>');
  await check('auth frame overlay',card(user)+'<div class="login-container"><button>登录</button></div>');
  await check('cached hidden login control',header(user)+'<div style="display:none"><button>短信登录</button></div>',user);
  await check('navigation links',header('登录'));
  await check('numerical counter',header('31125'));
  await check('nonaccount name in a feed item','<div class="feed-item"><b class="name-box">'+user+'</b></div>');
  await check('adjacent content does not override header',header(user)+'<article>'+card('别的作者')+'</article>',user);
  await check('note headline says login',header(user)+'<article>如何处理短信登录的问题</article>',user);
  await check('not a name',header('账号状态正常'));
  await check('hidden clone next to real name',header(user)+'<header><span class="user-name" style="visibility:hidden">别的作者</span></header>',user);
  await check('not a rendered nickname',header('<span style="display:none">'+user+'</span>'));
  await check('exact auth title is a note',header(user)+'<article>短信登录</article>',user);
  await check('real auth headline still blocks',header(user)+'<main><h1>短信登录</h1></main>');
  await check('real sign in action above a stale card',card(user)+'<header><button>登录</button></header>');
  await check('status includes icon',card(user,'generated').replace('账号状态正常','<i></i>账号状态正常'),user);
  await check('author in a feed section','<div class="feed-list"><div class="user-info"><span class="name">'+user+'</span></div></div>');
  await check('author in a note list','<div class="note-list"><div class="user-info"><span class="name">'+user+'</span></div></div>');
  await check('unrelated logo cannot replace avatar','<header><img width="40" height="40" src="https://example.invalid/brand.png"><div class="name-box">'+user+'</div></header>',user,home,'');
  await check('visible avatar in account card',card(user).replace('<span class="account-name">','<img class="avatar" width="40" height="40" src="https://example.invalid/avatar.png"><span class="account-name">'),user,home,'https://example.invalid/avatar.png');
  const fails=rows.filter(r=>!r.valid);
  console.log(JSON.stringify({checks:rows.length,failed:fails.length,first:fails.slice(0,4),unexpected}));
  if(fails.length||unexpected)process.exitCode=1;
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
