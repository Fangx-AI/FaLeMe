'use strict';

// node tests/bili-works.cjs  (Playwright, optional BROWSER_BIN)
// Synthetic markup only. No navigation, persistent profile, logged-in state or live data.
const assert=require('node:assert/strict');
const {readWorks}=require('../app/main/bili-works');
const {chromium}=require('playwright');
const base='https://member.bilibili.com/platform/upload-manager/article';
const video='https://www.bilibili.com/video/BV1Ab4y1X7Q9';
const next='<li class="bcc-pagination-item bcc-pagination-next"></li>';
const wrap=(cards,nav=next,head='全部稿件（1,206）')=>
 '<main class="cc-content-body upload-manage"><h1>稿件管理</h1><section class="cc-article-wrp is-article">'+
 '<div class="article-header"><span>'+head+'</span><span>已通过(3)</span></div>'+
 '<div class="article-list_wrap">'+cards+'</div><ul class="bcc-pagination">'+nav+'</ul></section></main>';
const card=({title='示例视频',href=video+'/?p=3&from=demo#view',time='2024年2月29日 9:03:14',status='公开可见',stats='',more=''}={})=>
 '<div class="article-card v2"><div class="cover-wrp">'+more+'</div><div class="meta-wrp">'+
 '<div class="meta-title"><a class="name" '+(href?'href="'+href+'"':'')+'>'+title+'</a></div>'+
 '<div class="meta-middle">'+time+'</div><div class="meta-status">'+status+'</div>'+
 '<div class="meta-footer"><div class="view-stat">'+stats+'</div><button class="more-btn">更多</button></div></div></div>';
const cell=s=>'<span class="icon-text">'+s+'</span>';
const exact=['playN','likeN','commentN','saveN','shareN','bullet','coin','approx'];
const basic={title:'示例视频',url:video,time:'2024-02-29 09:03',format:'视频',visibility:'public'};
async function main(){
 const executablePath = process.env.BROWSER_BIN || chromium.executablePath();
 const browser=await chromium.launch({headless:true,executablePath,args:['--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking']});
 try{
   const context=await browser.newContext({offline:true,serviceWorkers:'block'});
   let requests=0;
   await context.route('**/*',route=>{requests++;return route.abort()});
   const page=await context.newPage();
   let total=0;
   async function check(html,url=base,shouldClick=false){
     const result=await page.evaluate(({html,url,src})=>{
       document.body.innerHTML=html;
       const clicks=[];
       document.onclick=e=>{e.preventDefault();clicks.push(e.target.className||e.target.tagName)};
       // Bind a simulated address to the serialized function; the actual page stays about:blank.
       const get=new Function('location','return ('+src+')')({href:url});
       const before=document.body.innerHTML;
       const read=get('read');
       const unchanged=before===document.body.innerHTML&&clicks.length===0;
       const next=get('next');
       return {read,next,clicks,unchanged};
     },{html,url,src:readWorks.toString()});
     total++;
     assert.equal(result.unchanged,true,'read must be passive');
     assert.deepEqual(result.next,{advanced:shouldClick},'next #'+total+' '+JSON.stringify(result.read));
     assert.equal(result.clicks.length,Number(shouldClick));
     if(shouldClick)assert.equal(result.read.hasNext,true);
     return result.read;
   }
   const stats=[cell('<i class="bcc-iconfont bcc-icon-danmu"></i>13'),cell('2,345 赞'),cell('播放量：1.25 万'),
     cell('<i title="投币"></i>0'),cell('<i aria-label="评论"></i>56'),cell('<span>收藏</span><b>7</b>'),
     cell('分享 0'),cell('93'),cell('完播率 98%')].join('');
   const alt=card({title:'另一个视频',href:'//m.bilibili.com/video/av1234567/?foo=1',time:'2025/5/6',
     status:'已通过',more:'<span class="article-only-self-tag only-self-tag">仅自己可见</span>',stats:'播放 0 | 弹幕 3 | 投币 1'});
   const full=await check(wrap(card({stats})+alt+card()),base+'?page=1',true);
   assert.deepEqual(full,{expected:1206,hasNext:true,rows:[
     {...basic,playN:12500,likeN:2345,bullet:13,coin:0,commentN:56,saveN:7,shareN:0,approx:{playN:'1.25万'}},
     {...basic,title:'另一个视频',url:'https://www.bilibili.com/video/av1234567',time:'2025-05-06',visibility:'restricted',playN:0,bullet:3,coin:1}
   ]});
   const noNext='<li class="bcc-pagination-item bcc-pagination-next disabled">下一页</li>';
   const unmarked=await check(wrap(card({title:'请先登录，安全验证，播放 666，2020-01-01',status:'审核中',
     stats:cell('12')+cell('0')+cell('3.1万')+cell('点赞率 12%')+cell('投币 --')+cell('总播放量 123')+
     '<div style="display:none">播放 123</div><div style="opacity:0">点赞 999</div><div class="promo">评论 45</div>'}),noNext,'总播放量 456'));
   assert.equal(unmarked.rows.length,1);
   assert.equal(unmarked.rows[0].time,basic.time);
   assert.equal(unmarked.rows[0].visibility,'restricted');
   for(const key of exact)assert.ok(!(key in unmarked.rows[0]),key);
   assert.ok(!('expected' in unmarked));
   assert.equal(unmarked.hasNext,false);
   const ambiguous=await check(wrap(card({stats:cell('点赞1')+cell('点赞2')+cell('1.3亿播放')+cell('0.9')+
     cell('评论 -4')+cell('分享 1,00')+cell('1.5投币')+cell('收藏 17%')+cell('9弹幕')}),''));
   assert.deepEqual(ambiguous.rows,[{...basic,playN:130000000,approx:{playN:'1.3亿'},bullet:9}]);
   const noLink=await check(wrap(card({href:'',time:'2026.8.2 16:21',status:'仅自己可见'}),''));
   assert.deepEqual(noLink.rows,[{...basic,url:'',time:'2026-08-02 16:21',visibility:'restricted'}]);
   const invalidDate=await check(wrap(card({time:'2025-02-29',status:'已通过'}),''));
   assert.deepEqual(invalidDate.rows,[{...basic,time:'',visibility:'unknown'}]);
   const explicit=await check(wrap('<div class="video-card"><a class="title" href="'+video+'">短片</a>'+
     '<time>2025-6-1</time><div class="stats">播放 1万 点赞 0 评论 8</div></div>',''));
   assert.deepEqual(explicit.rows,[{...basic,title:'短片',time:'2025-06-01',visibility:'unknown',playN:10000,likeN:0,commentN:8,approx:{playN:'1万'}}]);

   async function rejects(html,re,url){
     const out=await check(html,url);
     assert.deepEqual(out.rows,[]);
     assert.match(out.error,re);
     assert.ok(!out.empty);
   }
   for(const href of ['https://www.bilibili.com.evil.invalid/video/BV1Ab4y1X7Q9','https://fake.invalid/video/av123',
      video+'/edit',video+'extra','https://www.bilibili.com/video/BVshort','https://user@www.bilibili.com/video/av1234'])
     await rejects(wrap(card({href})),/未识别/);
   for(const url of ['https://www.bilibili.com/video/BV1Ab4y1X7Q9',base+'/edit',base.replace('https','http'),
      base.replace('member.','test.member.'),base.replace('article','audio'),base.replace('upload-manager/article','home')])
     await rejects(wrap(card()),/未进入/,url);
   await rejects('',/登录/,'https://passport.bilibili.com/login');
   for(const [msg,re] of [['请先登录',/登录/],['安全验证',/验证/],['网络异常',/加载失败/],['正在加载',/就绪/]]){
     await rejects('<p>'+msg+'</p>'+wrap(card()),re);
   }
   await rejects(wrap('<p>暂无稿件</p>',next,'全部(12)'),/未识别/);
   await rejects(wrap('<p>搜索结果</p><p>暂无稿件</p>',next,'全部(0)'),/未识别/);
   await rejects(wrap('<div style="display:none">暂无稿件</div>',next,'全部(0)'),/未识别/);
   assert.deepEqual(await check(wrap('<p>暂无稿件</p>',next,'全部(0)')),{rows:[],empty:true,expected:0,hasNext:false});
   await rejects(wrap('<div role="tab" aria-selected="true">专栏</div>'+card()),/不是视频/);
   await rejects(wrap('<span>总播放 123，点赞 45</span><a href="'+video+'">热门作品</a>'),/未识别/);
   for(const cls of ['ranking','recommend-list','promotions','ad','overview','carousel']){
     await rejects(wrap('<section class="'+cls+'">'+card()+'</section>'),/未识别/);
   }
   await rejects(wrap('<section><h2>排行榜</h2>'+card()+'</section>'),/未识别/);
   await rejects(wrap('<div style="opacity:0">'+card()+'</div>'),/未识别/);
   const mixed=await check(wrap('<aside>'+alt+next+'</aside>'+card()+'<div class="recommend">'+alt+next+'</div>'),base,true);
   assert.deepEqual(mixed.rows,[basic]);
   for(const nav of [next+next,noNext,'<button disabled>下一页</button>','<button aria-disabled="true">下一页</button>',
     '<form><button>下一页</button></form>','<button style="display:none">下一页</button>','<button style="pointer-events:none">下一页</button>',
     '<button title="删除">下一页</button>','<a href="https://invalid.invalid/">下一页</a>','<a href="/platform/home">下一页</a>',
     '<a href="javascript:void(0)">下一页</a>','<button>下一条</button>','<button>下一页推荐</button>',
     '<a href="?action=remove">下一页</a>','<div class="recommend"><button>下一页</button></div>']){
     assert.equal((await check(wrap(card(),nav))).hasNext,false);
   }
   await check(wrap(card(),'<button aria-label="下一页">›</button>'),base,true);
   await check(wrap(card(),'<a href="?page=2">下一页</a>'),base,true);
   const separated=await check(wrap(card({stats:cell('点赞 12')+cell('7')}),''));
   assert.deepEqual(separated.rows,[{...basic,likeN:12}]);
   for(const hidden of ['<span style="opacity:0">点赞 900</span>','<span class="promo">播放 9999</span>','<span class="total">分享 9</span>']){
     const ignored=await check(wrap(card({stats:hidden}),''));
     assert.deepEqual(ignored.rows,[basic]);
   }
   await rejects(wrap('<section><h3>推广</h3>'+card()+'</section>'),/未识别/);
   await rejects(wrap('<div class="article-card"><a class="title" href="'+video+'">播放排行第一</a><span>播放 10万</span></div>'),/未识别/);
   await rejects(wrap(card({href:'https://example.invalid/'})),/未识别/);
   await rejects(wrap('<div class="empty">暂无数据</div><div role="tab" aria-selected="true">审核中</div>',next,'全部(0)'),/未识别/);
   for(const nav of ['<a href="?page=1">下一页</a>','<a href="?page=10">下一页</a>',
     '<li class="bcc-pagination-item bcc-pagination-next"><button aria-label="删除"></button></li>',
     '<button aria-hidden="true">下一页</button>','<li class="bcc-pagination-item bcc-pagination-next" style="cursor:not-allowed"></li>']){
     assert.equal((await check(wrap(card(),nav))).hasNext,false);
   }
   const grouped=await check(wrap(card({stats:'<span title="播放量">'+cell('3.6万')+'</span>'+
     '<span><i class="bcc-iconfont bcc-icon-coin"></i>'+cell('7')+'</span>'+
     '<span><i title="点赞"></i>'+cell('3')+cell('4')+'</span>'+
     '<span><i style="display:none" title="收藏"></i>'+cell('22')+'</span>'}),''));
   assert.deepEqual(grouped.rows,[{...basic,playN:36000,coin:7,approx:{playN:'3.6万'}}]);
   const disguised=await check(wrap(card({stats:'<span><span style="opacity:0">播放 567</span></span>'}),''));
   assert.deepEqual(disguised.rows,[basic]);
   await rejects(wrap('<div class="article-card"><div class="meta-title">榜单</div><div class="meta-wrp">12</div></div>',next,'全部(0)'),/未识别/);
   await rejects(wrap(card())+'<div role="dialog" aria-modal="true">提示</div>',/就绪/);
   await rejects(wrap(card())+'<div class="geetest_panel">请拖动</div>',/验证/);
   await rejects(wrap(card())+'<div class="login-panel">登录失效</div>',/登录/);
   await check(wrap(card(),'<section><h2>推荐榜</h2>'+next+'</section>'));
   // Preserve the outer card even if an inner card has a stronger title selector or another URL.
   const nested=await check(wrap(card({more:alt,stats:cell('播放 0'),time:'',status:''}),''));
   assert.deepEqual(nested.rows,[{...basic,time:'',visibility:'unknown',playN:0}]);
   const nestedNoLink=await check(wrap(card({href:'',more:alt,stats:cell('评论 0')}),''));
   assert.deepEqual(nestedNoLink.rows,[{...basic,url:'',commentN:0}]);
   const split=await check(wrap(card({stats:'<span title="播放" class="icon-text">2</span><em>万</em>'+
     cell('点赞 1.2')+'K'+cell('评论 3')+'<span>枚</span>'+cell('投币 3枚')+cell('0条弹幕')}),''));
   assert.deepEqual(split.rows,[{...basic,playN:20000,likeN:1200,coin:3,bullet:0,approx:{playN:'2万',likeN:'1.2K'}}]);
   const fractions=await check(wrap(card({stats:cell('播放 0.00009万')+cell('0.000003K点赞')+cell('评论 0条')+
     cell('1枚分享')+cell('<i title="收藏"></i>8枚')+cell('投币 0.0001万枚')}),''));
   assert.deepEqual(fractions.rows,[{...basic,commentN:0,coin:1,approx:{coin:'0.0001万'}}]);
   await rejects(wrap('<p>暂无稿件</p>','','全部(0)'),/未识别/,base+'?pn=2');
   await rejects(wrap('<p>暂无稿件</p>','<li aria-current="page">3</li>','全部(0)'),/未识别/);
   await rejects(wrap('<p>暂无稿件</p><span class="total">共0条</span>','','全部(5)'),/未识别/);
   await rejects(wrap('<p>暂无稿件</p>','','全部'),/未识别/);
   assert.equal(requests,0);
   assert.equal(page.url(),'about:blank');
   console.log('OK',total,'synthetic pages, read and next, no network requests');
 }finally{await browser.close()}
}
main().catch(err=>{console.error(err);process.exitCode=1});
