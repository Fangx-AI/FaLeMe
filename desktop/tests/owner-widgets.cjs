'use strict';
// Run the actual serialized reader against synthetic pages. No account data or requests.
const path=require('node:path'),fs=require('node:fs'), {chromium}=require('playwright');
const root=require('node:path').resolve(__dirname,'..');
const {read}=require(path.join(root,'app/main/account-reader.js'));
const name='虚构作者乙075', other='虚构作者甲014', sites={
 sph:['<div class="finder-nickname">NAME</div>','<div class="post-feed-item"><div class="post-title">TITLE</div><div class="post-time">STAMP</div></div>'],
 xhs:['<div class="account-name">NAME</div>','<div class="note-card"><div class="note-card__title">TITLE</div><div class="note-card__time">STAMP</div></div>'],
 douyin:['<div class="account-trigger"><div class="name-test">NAME</div></div>','<div class="video-card"><div class="title">TITLE</div><div class="publish-info">STAMP</div></div>'],
 toutiao:['<div class="auth-avator-name">NAME</div>','<div class="genre-item-in-all-tab"><div class="title">TITLE</div><div class="create-time">STAMP</div></div>'],
 om:['<div class="account-name">NAME</div>','<div class="article-item"><h3>TITLE</h3><span>STAMP</span></div>'],
 baijiahao:['<div class="avatar-top-area"><div class="user-name">NAME</div></div>','<div class="test-components_articleItem"><div class="article-info"><div class="title">TITLE</div></div><div class="time">STAMP</div></div>'],
 sohu:['<div class="user-head"><div class="user-name">NAME</div></div>','<div class="content-item"><div class="article-content-info"><div class="title">TITLE</div></div><div class="date-common">STAMP</div></div>'],
 wechat:['<div class="acount_box-nickname">NAME</div>','<div class="weui-desktop-mass__content"><div class="weui-desktop-mass__time">STAMP</div><div class="weui-desktop-mass-appmsg"><div class="weui-desktop-mass-appmsg__title">TITLE</div></div></div>'],
 weibo:['<a href="https://weibo.com/u/101010">NAME</a>','<article><div class="x_wbtext_test">TITLE</div><span>STAMP</span></article>'],
 zhihu:['<div class="ProfileHeader-name">NAME</div>','<div class="CreationManage-CreationCard"><div class="CreationCardTitle-wrapper"><a>TITLE</a></div><span>STAMP</span></div>']
};
async function run(){
 const browser=await chromium.launch({executablePath:process.env.BROWSER_BIN,headless:true});
 let requests=0;const outcomes=[];
 try{
 const ctx=await browser.newContext({offline:true,serviceWorkers:'block'});
 await ctx.route('**/*',route=>{requests++;return route.abort()});
 const tab=await ctx.newPage();
 for(const [platform,[tag,card]] of Object.entries(sites)){
  const user=u=>'<header>'+tag.replace('NAME',u)+'</header>', metric=v=>'<div class="account-total"><div>粉丝总数</div><div>'+v+'</div></div>', work=(s,d='2026-01-19 19:05')=>card.replace('TITLE',s).replace('STAMP',d);
  async function t(label,html,test){
    await tab.setContent('<html><head><meta charset="utf-8"></head><body>'+html+'</body></html>');
    let r;try{r=await tab.evaluate(read,{platform,name});}catch{r={problem:'exception'}}
    const row={platform,label,pass:!r.problem&&!!test(r),actual:{identity:r.identity,gate:r.error?'blocked':r.problem,fans:r.stats?.fans,date:r.rows?.[0]?.time}};
    outcomes.push(row)
  }

  const net=n=>'<div class="account-total">近30天净增粉丝<b>'+n+'</b></div>';
  await t('feed','<div class="feed-item">'+user(name)+'</div>'+metric(12),r=>r.identity!=='ok');
  await t('peer','<aside class="peer-card">'+user(name)+metric(99)+'</aside>'+user(other),r=>r.identity!=='ok');
  await t('peer-net',user(name)+'<div class="peer-card">'+net(88)+metric(82)+'</div>',r=>r.identity==='ok'&&r.stats?.reportedNet30==null&&r.stats?.fans==null);
  await t('transparent',user(name)+net('82<span style="opacity:0">5</span>'),r=>r.identity==='ok'&&r.stats?.reportedNet30===82);
  await t('aria',user(name)+net('<i aria-hidden="true">8</i>0'),r=>r.identity==='ok'&&r.stats?.reportedNet30===0);
  await t('zero-net',user(name)+net(0),r=>r.identity==='ok'&&r.stats?.reportedNet30===0);
  await t('ambiguous',user(name)+user(other)+metric(99),r=>r.identity!=='ok');
 }
 }finally{await browser.close()}
 const labels=[...new Set(outcomes.map(r=>r.label))];
 const totals=labels.map(label=>({label,failed:outcomes.filter(t=>t.label===label&&!t.pass).map(t=>t.platform)}));

 console.log('offline attempts',requests,'cases',outcomes.length,'failed',outcomes.filter(t=>!t.pass).length);
 for(const t of totals)console.log(t.label,t.failed.join(',')||'OK');
 if(requests||outcomes.some(t=>!t.pass))process.exitCode=1;
}
run().catch(e=>{console.error(e.message);process.exitCode=2});
