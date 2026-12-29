'use strict';
const p=require('node:path'),fs=require('node:fs'),{chromium}=require('playwright'),a=require('node:assert/strict');
const root=require('node:path').resolve(__dirname,'..'),{read}=require(p.join(root,'app/main/account-reader.js'));
const name='虚构作者乙075';
const names={sph:'<div class="finder-nickname">',xhs:'<div class="account-name">',douyin:'<div class="account-trigger"><div class="name-test">',toutiao:'<div class="auth-avator-name">',om:'<div class="account-name">',baijiahao:'<div class="avatar-top-area"><div class="user-name">',sohu:'<div class="user-head"><div class="user-name">',wechat:'<div class="acount_box-nickname">',weibo:'<a href="https://weibo.com/u/101010">',zhihu:'<div class="ProfileHeader-name">',netease:'<div class="media-name">'};
const list=[];let requests=0;
(async()=>{
const b=await chromium.launch({executablePath:process.env.BROWSER_BIN,headless:true});
try{
 const page=await b.newPage({offline:true,serviceWorkers:'block'});
 const url='https://mp.163.com/subscribe_v4/index.html';
 await page.route('**/*',r=>r.request().isNavigationRequest()&&r.request().url()===url?r.fulfill({body:'<body></body>',contentType:'text/html'}):(requests++,r.abort()));await page.goto(url);
 for(const [platform,el] of Object.entries(names)){
 const head='<header>'+el+name+(platform==='weibo'?'</a>':'</div>'.repeat(el.split('<div').length-1))+'</header>';
 const metric=(v,key='粉丝总数')=>'<section class="account-total"><div>'+key+'</div><div>'+v+'</div></section>';
 const inspect=async(tag,html,expected)=>{
  await page.setContent(head+html);
  const r=await page.evaluate(read,{platform,name}); const value=r.stats?.fans??null;
  const pass=expected==='none'?value===null:expected==='8-or-none'?value==null||String(value)==='8':String(expected)===String(value)&&r.identity==='ok';
  list.push({tag,platform,actual:value,expected,pass})
 };
 for(const [k,v,e] of [['simple','0','0'],['correct-group','5,129','5129'],['approx','5.1万','5.1万'],['broken-group','5,1','none'],['money','¥59元','none'],['decimal','7.35','none'],['wrong-unit','59次','none'],['bad-join','7 9','none']])await inspect(k,metric(v),e);
 await inspect('seven-day','<section><h2>近 7 天</h2><div>粉丝数</div><div>93</div></section>','none');
 await inspect('other-period','<section><h2>近 7 天</h2><div>粉丝总数</div><div>93</div></section>','none');
 await inspect('password-mask','<div class="login-box">扫码登录</div>'+metric(8),'none');
 await inspect('ambiguous',metric(0)+metric(4),'none');
 await inspect('hidden-fraction',metric('8<i style="opacity:0">7</i>'),'8-or-none');
 }
 for(const [plat,card,title,tm] of [['sph','post-feed-item','post-title','post-time'],['om','article-item','title','publish-time'],['douyin','video-card','title','publish-info'],['netease','article-item','article-title','publish-time'],['xhs','note-card','note-card__title','note-card__time']]){
 const el=names[plat],head='<header>'+el+name+'</div>'.repeat(el.split('<div').length-1)+'</header>';
 const c=(name,d,body)=>'<div class="'+card+'"><div class="'+title+'">'+name+'</div>'+(d?'<div class="'+tm+'">'+d+'</div>':'')+body+'</div>';
 const inner=c('内层示例','2026-01-07 10:00','<b>点赞 57</b><a href="https://www.douyin.com/video/123456">链接</a>');
 await page.setContent(head+c('外层示例','',inner));
 const r=await page.evaluate(read,{platform:plat,name});const outer=r.rows?.find(x=>x.title==='外层示例');
 list.push({platform:plat,tag:'nested-card',pass:!outer||(!outer.time&&!outer.likeN&&!outer.url),actual:outer?{time:outer.time,likeN:outer.likeN,linked:!!outer.url}:null});
 }
}finally{await b.close()}
a.equal(requests,0);const failed=list.filter(t=>!t.pass),counts={};for(const v of failed)counts[v.tag]=(counts[v.tag]||0)+1;

console.log('cases',list.length,'failed',failed.length,counts);if(failed.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2})
