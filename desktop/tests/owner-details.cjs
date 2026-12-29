'use strict';
// Offline service-level boundary test. Only the visible data of the selected author may be enriched.
// A public comparison must never be stored as a creator-backend measurement.
const fs=require('node:fs'),p=require('node:path'),a=require('node:assert/strict'),{chromium}=require('playwright');
const base=require('node:path').resolve(__dirname,'..');
const {detail,merge}=require(p.join(base,'app/main/detail-metrics.js'));
const {articleLikes}=require(p.join(base,'app/main/sohu-metrics.js'));
const {person,setup}=require('./owner-fixture.cjs');
let external=0;const tests=[];
function check(label,pass,result){tests.push({label,pass:!!pass,result})}
const who='示例作者乙',title='例行记录',time='2026-01-16 10:15';
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.BROWSER_BIN});
 try{
 const page=await b.newPage({offline:true,serviceWorkers:'block'});
 let url;
 await page.route('**/*',r=>r.request().isNavigationRequest()&&r.request().url()===url?r.fulfill({contentType:'text/html',body:'<body></body>'}):(external++,r.abort()));
 for(const platform of ['xhs','baijiahao']){
  const red=platform==='xhs',label=red?'曝光':'推荐量',key=red?'expose':'recommend';
  url=red?'https://creator.xiaohongshu.com/statistics/data-analysis':'https://baijiahao.baidu.com/builder/rc/analysiscontent/single';
  await page.goto(url);
  const n=(text=who)=>red?'<span class="name-box">'+text+'</span>':'<span class="avatar-top-area"><span class="user-name">'+text+'</span></span>';
  const owner='<header>'+n()+'</header>',alt='<header>'+n('其他创作者')+'</header>';
  const table=(cell='8',col='')=>'<table><thead><tr><th>标题</th><th>'+label+'</th></tr></thead><tbody><tr><td><span class="note-title">'+title+'</span><div>'+time+'</div></td><td '+col+'>'+cell+'</td></tr></tbody></table>';
  for(const [what,body,expected] of [
   ['valid',owner+table(),'8'],['true-zero',owner+table('0'),'0'],['wrong',alt+table(),null],
   ['duplicate-ambiguous',owner+table('8')+table('12'),null],
   ['concealed-owner','<div style="display:none">'+n()+'</div>'+alt+table(),null],
   ['unrelated-aside','<aside>'+n()+'</aside>'+alt+table(),null],
   ['two-owners',owner+alt+table(),null],
   ['unrelated-table',owner+'<aside>'+table()+'</aside>',null],
   ['hidden-table',owner+'<div style="opacity:0">'+table()+'</div>',null],
   ['hidden-cell',owner+table('47','style="display:none"'),null],
   ['aria-hidden-cell',owner+table('47','aria-hidden="true"'),null],
   ['hidden-digit',owner+table('8<i style="opacity:0">7</i>'),'8-or-empty'],
   ['login-overlay',owner+'<div class="login-box">请先登录</div>'+table(),null],
   ['unverified-overlay',owner+'<dialog open>请进行身份验证</dialog>'+table(),null],
   ['missing',owner+table('—'),null],['bad-group',owner+table('5,1'),null],
   ['unknown-title',owner+table().replace(title,'其他稿件'),null]
  ]){
    await page.setContent(body);
    const parser=await page.evaluate('('+detail.toString()+')('+JSON.stringify(platform)+','+JSON.stringify(who)+')');
    const rows=[{title,time}];if(!parser.gate&&parser.who===who&&parser.data?.length)merge(rows,parser.data,red?'小红书内容分析':'百家号单篇数据');
    const actual=rows[0][key]??null;
    check(platform+'-'+what,expected==='8-or-empty'?(actual===null||String(actual)==='8'):expected===null?actual===null:String(actual)===expected,{actual,expected});
  }
 }
 url='https://www.sohu.com/a/123_456';await page.goto(url);
 const author='<div class="author-name">'+who+'</div>',layout='<h1>'+title+'</h1><span class="read-num">45</span>',likes='<div class="article-like"><span class="like-text">12</span></div>';
 for(const [what,body] of [['name-in-unrelated-paragraph',layout+'<p>其他作者引用了'+who+'</p>'+likes],['hidden-likes',layout+author+'<aside style="opacity:0">'+likes+'</aside>'],['wrong-title',layout.replace(title,'不同题目')+author+likes],['gate',layout+author+likes+'请先登录']]){
  await page.setContent(body);const r=await page.evaluate(articleLikes,{name:who,title});
  check('sohu-'+what,r.value==null,{value:r.value??null});
 }
 }finally{await b.close()}
 const acc={...person('sample-a'),platform:'sohu'},x=setup({accounts:[acc]});
 x.center.storeWorks(acc,[{title,time,url:'https://www.sohu.com/a/123_456',reads:45,likeN:'12',evidence:{likeN:'搜狐公开页点赞数'}}],'后台');
 const r=x.mine().rows[0],s=Object.values(r.points)[0];
 check('sohu-public-like-never-backend',s.sources?.likeN!=='后台'&&s.sources?.reads==='后台',{reads:s.sources?.reads,likeN:s.sources?.likeN});
 a.equal(external,0);const failures=tests.filter(x=>!x.pass);

 console.log(tests.length,'counterexamples',failures.length,failures.map(f=>f.label).join(' '));if(failures.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2})
