'use strict';
// Serialized into an isolated, read-only view. Return only published metadata.
function read({platform:p,name,advance=false}){
 const all=(q,n=document)=>Array.from(n?.querySelectorAll(q)||[]).filter(e=>e.getClientRects().length);
 const text=n=>(n?.innerText||'').replace(/[\u200b-\u200d\ufeff]/g,'').trim();
 const first=(q,n)=>all(q,n)[0],body=text(document.body),top=body.slice(0,1250);
 if(/\/(?:login|passport|signin|userAuth)(?:[./]|$)/i.test(location.pathname)||/登录视频号助手|请先登录|选择登录方式|扫码登录|登录后查看|请使用微信扫码登录/.test(top))return {error:'登录已失效，请在多开面板重新登录'};
 if(/安全验证|请完成验证|请完成安全|访问过于频繁|拖动滑块|访问受限|验证后继续|请进行身份验证/.test(top))return {error:'平台要求验证，请在官方后台确认'};
 const selectors={xhs:'.note-card',douyin:'[class^="creator-work-card-"]:not([class^="creator-work-card__"]),.video-card',baijiahao:'[class$="components_articleItem"]',toutiao:'.genre-item-in-all-tab',zhihu:'.CreationManage-CreationCard',wechat:'.weui-desktop-mass-appmsg',sohu:'.content-item',weibo:'article',om:'.article-item,.content-item,.qq-list-item,tbody tr',sph:'.post-feed-item'};
 const cards=all(selectors[p]||'article');
 if(advance){
   const next=all('.fake-pagination-item.active + .fake-pagination-item,li.ant-pagination-next:not(.ant-pagination-disabled) button,.el-pagination .btn-next,.mt-pagination__rightwrapper .btn-next,.weui-desktop-pagination__nav a,.arco-pagination-item-next,.semi-page-next,.weui-desktop-pagination__nav .weui-desktop-btn__next,.weui-desktop-pagination__nav .weui-desktop-btn_next,.cheetah-pagination-next button,.pagination .next,.pagination .btn-next,.PaginationButton-next,.PaginationButton--next,.Pagination .Button--plain,.d-pagination .next,.pagination-next,[aria-label="下一页"]').find(e=>(!e.closest('.weui-desktop-pagination__nav')||text(e)==='下一页')&&!e.disabled&&!e.closest('[disabled],.disabled,[aria-disabled="true"],[class*="disabled"]')&&(!text(e)||/^(?:下一页|下一頁|下页|[›>»]|\d+)$/.test(text(e)))&&!e.closest('form')&&(!e.matches('.Pagination .Button--plain')||text(e)==='下一页'));
   let parent=cards.at(-1)?.parentElement;
   while(parent&&parent!==document.body&&!(parent.scrollHeight>parent.clientHeight+20&&/auto|scroll/.test(getComputedStyle(parent).overflowY)))parent=parent.parentElement;
   const scroll=parent&&parent!==document.body?parent:document.scrollingElement;
   if(advance==='back'){if(scroll&&scroll.scrollTop>0)scroll.scrollTop=Math.max(0,scroll.scrollTop-scroll.clientHeight);return 'back'}
   if(scroll&&scroll.scrollTop+scroll.clientHeight<scroll.scrollHeight-8){scroll.scrollTop=scroll.scrollHeight;return 'scroll'}
   if(next&&cards.length){next.click();return 'page'}
   return 'end';
 }
 const lines=body.split(/[\n\t]+/).map(x=>x.trim()).filter(Boolean),stats={},rows=[];
 const clean=x=>String(x||'').replace(/[,，\s¥￥]/g,'').replace(/(?:人|元|次)$/,'');
 const number=x=>/^\d+(?:\.\d+)?[万亿wWkK%]?$/.test(clean(x))?clean(x):undefined;
 const put=(obj,k,x)=>{const v=number(x);if(v&&(!v.endsWith('%')||k==='finish'))obj[k]=v};
 const nameLink=all('a[href*="/u/"]').find(e=>(e.title===name||text(e)===name)&&/^\/u\/\d+/.test(e.pathname));
 const who={xhs:'.name-box,.account-name',toutiao:'.auth-avator-name',baijiahao:'.avatar-top-area .user-name,.user-name',wechat:'.acount_box-nickname,.weui-desktop_name',sohu:'.user-head .user-name',sph:'.finder-nickname,.account-name,.finder-name',douyin:'[class*=account-trigger] [class^=name-]',om:'.user-name,.account-name,.nick-name'}[p];
 const user=who&&all(who).map(x=>text(x).replace(/^.{1,6}好[，,！!、\s]+/,'').trim()).find(Boolean);
 const identity=user?(user===name?'ok':'mismatch'):(nameLink||lines.slice(0,45).includes(name)?'ok':'unknown');
 const route=p==='weibo'?nameLink?.href:p==='wechat'?[...document.querySelectorAll('a[href]')].find(x=>text(x)==='发表记录'&&x.pathname==='/cgi-bin/appmsgpublish')?.href:null;
 const total=(k,re)=>{for(const l of lines){const m=l.match(re);if(m){put(stats,k,m[1]);if(stats[k])break}}};
 for(const [k,labels] of Object.entries({fans:['总用户数','总粉丝量','总粉丝','总粉丝数','粉丝总数','累计粉丝数','粉丝数','总关注人数','关注者总数'],works:['作品总数','已发布作品数','总作品数','总内容量','累计投稿量','已发布内容数','全部作品数'],likes:['总获赞量','累计点赞数','获赞总数','获赞'],income:['累计收益','总收益'],plays:['总播放量','累计播放量'],reads:['累计阅读量','总阅读量','总阅读数']})){
  for(const l of labels){const i=lines.indexOf(l);if(i<0||/昨天|昨日|净增|近7日/.test(lines[i-1]||''))continue;
   put(stats,k,lines[i+1]);if(stats[k])break}
 }
 if(p==='xhs'){
   const i=lines.indexOf('粉丝数');if(i>0&&lines.slice(Math.max(0,i-4),i).includes('关注数'))put(stats,'fans',lines[i-1]);
   total('works',/^全部\s*(\d+)$/)
 }
 if(p==='weibo'){total('fans',/^([\d,.万亿]+)粉丝$/);total('works',/^全部微博[（(](\d+)[）)]$/)}
 if(p==='douyin')total('works',/^作品\s*[（(](\d+)[）)]$/);
 if(['zhihu','toutiao'].includes(p))total('works',/^共\s*(\d+)\s*条内容/);
 if(p==='sohu'){
   for(const el of all('.read-info-info-item')){
    const m=text(el).replace(/[,，\s]/g,'').match(/(总阅读量|总内容量)([\d.万亿]+)/);if(m)put(stats,m[1]==='总阅读量'?'reads':'works',m[2])
   }
   if(!stats.works&&cards.length)put(stats,'works',text(first('.status-control.published .font-arial')))
 }
 if(p==='baijiahao'&&!stats.fans)total('fans',/^粉丝数[：:]\s*([\d,万.]+)$/);
 if(p==='wechat')put(stats,'fans',text(first('.weui-desktop-user_sum:not(.original_cnt) > span')));
 const date=s=>{
  const m=s.match(/(?:(20\d\d)[年.\/-])?(\d{1,2})[月.\/-](\d{1,2})日?(?:\s+(\d{1,2}:\d\d))?/);
  const now=new Date(Date.now()+28800000),today=now.toISOString().slice(0,10);
  if(m){
    let y=Number(m[1]||today.slice(0,4));const tail='-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
    if(!m[1]&&y+tail>today)y--;
    if(+m[2]>12||+m[3]>31||!+m[2]||!+m[3])return '';
    return y+tail+(m[4]?' '+m[4].padStart(5,'0'):'')
  }
  const wd=s.match(/(?:星期|周)([一二三四五六日天])\s*(\d{1,2}:\d\d)?/);
  if(wd){const ago=(now.getUTCDay()-'日一二三四五六天'.indexOf(wd[1])+7)%7;return new Date(now.getTime()-ago*86400000).toISOString().slice(0,10)+(wd[2]?' '+wd[2].padStart(5,'0'):'')}
  const a=s.match(/(今天|昨天|前天)\s*(\d{1,2}:\d\d)?/);
  return a?new Date(now.getTime()-['今天','昨天','前天'].indexOf(a[1])*86400000).toISOString().slice(0,10)+(a[2]?' '+a[2].padStart(5,'0'):''):'';
 };
 for(const c of cards){
  const get=q=>first(q,c),tx=q=>text(get(q)),t=text(c);
  if(p==='sohu'&&tx('.status-view-icon')==='草稿')continue;
  const titleSelector={xhs:'.note-card__title',douyin:'[class*="creator-work-card__title"],[class*=videoTitle],.title',wechat:'.weui-desktop-mass-appmsg__title',zhihu:'.CreationCardTitle-wrapper a,.CreationCardContent-text',weibo:'[class*="_wbtext_"]',toutiao:'.title,.article-title',baijiahao:'.article-info .title',sohu:'.article-content-info .title a,.article-content-info .title,.article-content-info a',sph:'.post-title',om:'.article-title,.title,h3,td a'}[p];
  const e=get(titleSelector);if(!e)continue;
  const title=(p==='sohu'?tx('.article-content-info .title a')||text(e).replace(tx('.date-common'),''):text(e)).split('\n').filter(x=>!['原创','视频','文章','回答','图文'].includes(x.trim())).join(' ').replace(/\s+/g,' ').trim().slice(0,240);
  if(!title||/^(审核中|未通过|审核失败|编辑|发布|删除|更多|已发布|查看数据|数据详情)$/.test(title))continue;
  if(p==='weibo'&&!all('a[href*="/u/"]',c).some(x=>text(x)===name||x.title===name))continue;
  const tm={xhs:'.note-card__time',douyin:'[class*="publish-"]',toutiao:'.create-time',baijiahao:'.time',zhihu:'.CreationCardTitle-wrapper + *',sohu:'.date-common',weibo:'a[class*="_time_"]',sph:'.post-time'}[p];
  const stamp=p==='wechat'?text(c.closest('.weui-desktop-mass__content')?.querySelector('.weui-desktop-mass__time')):tm?(get(tm)?.title||tx(tm)):'';
  const time=date(stamp||t.replace(text(e),''));
  const link=p==='weibo'?get('a[class*="_time_"]'):e.closest('a')||e.querySelector('a')||get('a[href*="/article/"],a[href*="/video/"],a[href*="/explore/"]');
  let url='';
  if(link?.href)try{
   const u=new URL(link.href);
   if(u.protocol==='https:'&&/^(?:www\.|m\.|zhuanlan\.|baijiahao\.|mp\.)?(?:weibo\.com|zhihu\.com|toutiao\.com|sohu\.com|douyin\.com|xiaohongshu\.com|baidu\.com|weixin\.qq\.com|qq\.com)$/.test(u.hostname)&&/^(?:\/(?:a|article|p|question|video|explore|s|status|w)\/|\/\d+\/[a-zA-Z0-9]+|\/s\?id=)/.test(u.pathname+u.search)&&!/edit|manage|preview|token=/.test(u.href))url=u.href;
  }catch{}
  const other=t.replace(text(e),'');
  const r={title,time,url,visibility:/审核中|待审核|未通过|已撤回|违规|仅自己|仅我|已下架|私密|不可见|草稿|定时中|已删除|好友可见|审核失败/.test(other)?'restricted':/所有人可见|公开可见|^公开$/m.test(other)?'public':'unknown'};
  if(p==='sohu'&&stamp&&title.endsWith(stamp))r.title=title.slice(0,-stamp.length).trim();
  const dim=other.match(/^(视频|文章|图文|回答|小视频|动态|图集)$/m)?.[1];if(dim)r.format=dim;
  const vals=(q,keys)=>{const els=all(q,c);if(els.length===keys.length)els.forEach((n,i)=>put(r,keys[i],text(n)))};
  if(p==='toutiao')r.format=get('.video-manage')?'视频':'文章';
  if(p==='zhihu'&&url.includes('/p/'))r.format='文章';
  if(p==='xhs'){
   const cells=all('.note-card__stat',c),patterns=['M7.99902','M3.18233','M3.25611','M10.8848','M8.28672'];
   if(cells.length===5&&cells.every((n,i)=>n.querySelector('path')?.getAttribute('d')?.startsWith(patterns[i])))vals('.note-card__stat',['playN','commentN','likeN','saveN','shareN']);
  }else if(p==='baijiahao'){
   const video=!!get('.icon.video,.icon.smallvideo');r.format=video?'视频':'图文';
   vals('.count-item',[video?'playN':'reads','commentN','likeN','saveN','shareN','income'])
  }else if(p==='wechat'){
   for(const [k,q] of Object.entries({reads:'.appmsg-view',likeN:'.appmsg-like',shareN:'.appmsg-share',commentN:'.js_comment_info',recommendUsers:'.appmsg-haokan'}))put(r,k,tx(q))
  }else if(p==='zhihu'){
   const map={阅读:'reads',赞同:'likeN',评论:'commentN',收藏:'saveN',喜欢:'heart'};
   for(const el of all('*',c)){
     if(el.children.length||!Object.hasOwn(map,text(el)))continue;
     const box=el.parentElement?.parentElement,caption=text(box);
     if(!caption.includes('赞同')||!caption.includes('评论')||!caption.includes('收藏'))continue;
     const key=map[text(el)],raw=text(el.parentElement).replace(text(el),'').trim();
     put(r,key,raw);if(r[key]&&/[万亿]/.test(raw))(r.approx??={})[key]=raw.replace(/\s/g,'');
   }
  }else if(p==='weibo'){
   put(r,'reads',tx('[class*="_readWrap_"] [class*="_num_"]'));put(r,'likeN',tx('.woo-like-count'));
   for(const [k,q] of [['commentN','.woo-font--comment'],['shareN','.woo-font--retweet']]){const node=get(q);if(node)put(r,k,text(node.parentElement?.parentElement?.querySelector('[class*="_num_"]')))}
  }else{
   const names={playN:'播放量?|观看量?|播放次数',reads:'阅读量?|浏览量?|阅读次数',likeN:'点赞数?|获赞数?|赞同|赞',commentN:'评论数?|留言',shareN:'分享数?|转发数?',saveN:'收藏数?',expose:'曝光量?|展现量?',finish:'完播率',gained:'吸粉量|新增粉丝',income:'收益'};
   for(const [key,label] of Object.entries(names)){
    const digit='([\\d,，.万亿wWkK%]+)',re=p==='zhihu'?digit+'\\s*(?:'+label+')':'(?:^|\\s)(?:'+label+')[:：]?\\s*'+digit;
    const m=(p==='toutiao'?all('.count li,.count .count-item',c).map(text).join(' '):other).replace(/(\d)\s+([万亿%])/g,'$1$2').match(new RegExp(re));if(m)put(r,key,m[1])
   }
  }
  if(p==='sohu'){put(r,'reads',text(get('.status-view-icon')?.nextElementSibling));put(r,'commentN',text(get('.status-comment-icon')?.nextElementSibling))}
  if(time||url||Object.keys(r).length>5)rows.push(r)
 }
 let period;
 if(p==='douyin'&&location.pathname==='/creator-micro/data-center/operation'){
  delete stats.fans;const node=all('[class^=metricCard-]').find(n=>/^总粉丝量\s/.test(text(n)));
  if(node){put(stats,'fans',text(node).replace(/^总粉丝量\s*/,''));period=text(node.closest('[class*=dashboardCard-]')).match(/\d\d\.\d\d-\d\d\.\d\d/)?.[0]}
 }
 return {identity,stats,rows,route,period,empty:/暂无作品|还未发表|暂无内容|还未发布作品/.test(body),length:body.length};
}
module.exports={read};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function collect({account,mode,site,limit=100,signal}){
 const p=account.platform,name=account.name?.trim();
 if(!name)throw Error('请先核对账号昵称');
 const origin=new URL(site[1]).origin;
 const allowed=u=>{try{return new URL(u).origin===origin}catch{return false}};
 let wc,win,browser,page,expired=false;
 const cleanup=()=>{if(win&&!win.isDestroyed())win.destroy();if(browser)browser.close().catch(()=>{})};
 const begin=Date.now(),budget=p==='wechat'?195000:p==='sohu'?210000:125000;
 const timer=setTimeout(()=>{expired=true;cleanup()},budget);
 const check=()=>{if(signal?.aborted||expired)throw Error(expired?'采集超时':'已停止')};
 signal?.addEventListener('abort',cleanup,{once:true});
 let loadFailure='';
 const go=async u=>{
  loadFailure='';
  check();if(!allowed(u))throw Error('未找到同一平台的管理入口');
  await Promise.race([page?page.goto(u,{waitUntil:'domcontentloaded',timeout:22000}).catch(()=>{}):new Promise(resolve=>{wc.once('dom-ready',resolve);wc.loadURL(u).catch(e=>{if(e.code!=='ERR_ABORTED')loadFailure=e.code||'unknown'}).then(resolve)}),wait(21000)]);
  check()
 };
 const bounded=async (fn,ms=9000)=>{let id;try{return await Promise.race([fn(),new Promise((_,reject)=>{id=setTimeout(()=>reject(Error('页面读取超时')),ms)})])}finally{clearTimeout(id)}};
 const call=(advance=false)=>bounded(()=>evaluate(advance));
 const evaluate=async(advance=false)=>{
  check();const args={platform:p,name,advance};
  if(page){
    if(!allowed(page.url()))return {};
    const f=page.frames().find(f=>allowed(f.url())&&new URL(f.url()).pathname==='/micro/content/post/list');
    const root=await page.evaluate(read,args);
    if(root.error||!f)return root;
    const data=await f.evaluate(read,args);
    return advance?data:{...data,identity:root.identity,stats:{...root.stats,...data.stats}}
  }
  if(!allowed(wc.getURL()))return {};
  return wc.mainFrame.executeJavaScript('('+read.toString()+')('+JSON.stringify(args)+')')
 };
 const poll=async(test,ms=p==='sohu'?56000:32000)=>{
  const end=Date.now()+ms;let last={},unavailable=false;
  do{
   await wait(700);check();
   let x;try{x=await call()}catch{unavailable=true;continue}
   if(x.error)throw Error(x.error);
   if(loadFailure&&!x.length&&!last.length)throw Error('页面网络连接超时，请稍后重试');
   if(x.identity==='mismatch')throw Error('后台昵称与所选账号不一致，未写入');
   if(!x.length)continue;
   last=x;if(test(x))return x;
  }while(Date.now()<end);
  if(!last.length)throw Error(unavailable?'页面读取超时，未取得可见内容':'后台加载超时，未取得可见内容');
  return last
 };
 try{
  check();
  if(p==='sph'){
    const chrome=require('./chrome');
    browser=await chrome.getPuppeteer().launch({executablePath:chrome.findChrome(),userDataDir:chrome.profileDirFor(account),headless:true,defaultViewport:{width:1420,height:1000},args:['--no-proxy-server','--disable-sync','--no-first-run']});
    page=(await browser.pages())[0]||await browser.newPage();
  }else{
    const {BrowserWindow}=require('electron');
    win=new BrowserWindow({show:false,skipTaskbar:true,width:1420,height:1000,webPreferences:{partition:'persist:acct-'+account.id.replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80),sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    wc=win.webContents;wc.setWindowOpenHandler(()=>({action:'deny'}));
    for(const ev of ['will-navigate','will-redirect'])wc.on(ev,(e,u)=>{if(!allowed(u))e.preventDefault()});
  }
  const managementFirst=['toutiao','zhihu','xhs'].includes(p)&&mode==='works';
  const start=managementFirst?site[2]:p==='zhihu'?origin+'/creator/followers':site[1];
  if(wc)await require('./publish-direct').confirm(wc.session,start);
  await go(start);
  if(p==='baijiahao'){
   const end=Date.now()+30000;
   do{
    await wait(700);check();
    if(!allowed(wc.getURL()))continue;
    const x=await call().catch(()=>({}));if(x.error)throw Error(x.error);
    const pos=await bounded(()=>wc.mainFrame.executeJavaScript('('+function(){const a=document.querySelector('[class$="-avatar"] [class*="avatar-inner"],[class$="-avatar"]'),r=a?.getBoundingClientRect();return r?.width?[Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]:null}.toString()+')()')).catch(()=>null);
    if(pos){wc.sendInputEvent({type:'mouseMove',x:pos[0],y:pos[1]});await wait(1200);break}
   }while(Date.now()<end)
  }
  let current=await poll(x=>x.identity==='ok'&&(p!=='wechat'||mode==='stats'||x.route)&&(managementFirst?x.rows.length:!!Object.keys(x.stats).length||x.route||p==='sph'||p==='sohu'&&x.rows.length||p==='om'));
  if(current.identity!=='ok')throw Error('未核实后台昵称，请检查登录和账号');
  if(p==='xhs'&&mode==='stats'){
   current=await poll(x=>x.identity==='ok'&&Number(x.stats.fans)>0,16000);
   if(current.identity!=='ok'||current.stats.fans==null||(+current.stats.fans===0&&account.stats?.fans>0))throw Error('粉丝数字尚未加载，保留历史');
  }
  const stats={...current.stats};
  let target=site[2];
  if(p==='weibo'||p==='wechat')target=current.route;
  const needsTarget=mode==='works'||['weibo','zhihu','douyin','xhs','toutiao'].includes(p);
  if(needsTarget&&start!==target){
   if(!target&&mode==='works')throw Error('未找到本人作品入口，请检查登录');
   if(target){
    try{await go(target);current=await poll(x=>x.rows.length||x.empty||mode==='stats'&&p!=='xhs'&&Number(x.stats.works)>0);if(p==='xhs'&&mode==='stats'&&(!current.rows.length||!(Number(current.stats.works)>=current.rows.length)))throw Error('笔记总数仍在加载');Object.assign(stats,current.stats)}
    catch(e){if(mode==='works'||!Object.keys(stats).length||/验证|登录|昵称|已停止|仍在加载/.test(e.message))throw e}
   }
  }else if(mode==='works'&&!current.rows.length)current=await poll(x=>x.rows.length||x.empty);
  if(mode==='stats'){
    if(p==='douyin'){
      try{await go(origin+'/creator-micro/data-center/operation');const panel=await poll(x=>x.stats?.fans!=null,19000);
        if(panel.stats?.fans!=null&&Number.parseFloat(panel.stats.fans)>0){stats.fans=panel.stats.fans;if(/[万亿]/.test(stats.fans))stats.approx={fans:stats.fans};stats.fanPeriod=panel.period}
      }catch(e){if(/登录|验证|昵称|已停止/.test(e.message))throw e}
    }
    if(!Object.keys(stats).length)throw Error('已核对昵称，未读到明确标注的累计指标');
    return stats
  }
  const rows=new Map();let rounds=0,reason='达到翻页上限',stalled=0;
  for(;rounds<60;rounds++){
    check();if(current.error)throw Error(current.error);
    if(current.identity==='mismatch')throw Error('账号已切换，停止采集');
    const prior=rows.size;
    for(const r of current.rows||[]){
      const id=r.url||r.title+'|'+r.time;
      rows.set(id,{...rows.get(id),...r});
    }
    if(rows.size>=limit){reason='达到单次上限';break}
    stalled=rows.size===prior?stalled+1:0;
    if(stalled>=3){reason=p==='wechat'&&rows.size<Math.min(limit,account.works?.length||0)?'未读完历史范围，已保留旧值':Number(current.stats?.works)>rows.size?'未读完后台总数，翻页未返回更多作品':'未发现更多可见记录';break}
    if(Date.now()-begin>budget-23000&&rows.size){reason='达到单次时长上限';break}
    if(!rows.size&&current.empty){reason='后台列表为空';break}
    if(current.stats?.works&&['toutiao','zhihu','douyin','xhs'].includes(p)&&rows.size>=Number(current.stats.works)){reason='已达后台显示总数';break}
    if(stalled&&['xhs','douyin'].includes(p)&&Number(current.stats?.works)>rows.size){const back=await call('back');if(back?.error)throw Error(back.error);await wait(540)}
    const move=await call(true);
    if(move?.error)throw Error(move.error);
    const priorCount=p==='wechat'?Math.min(limit,account.works?.length||0):0;
    const missing=Number(current.stats?.works)>rows.size||priorCount>rows.size;
    if(move==='end'&&stalled&&!missing){reason='当前可见列表已读完';break}
    await wait(move==='page'?1950:1200);
    try{current=await poll(x=>x.empty||x.rows.length&&(!missing&&move==='end'||x.rows.some(r=>!rows.has(r.url||r.title+'|'+r.time))),missing&&p==='wechat'?12000:missing?7600:4200)}catch(e){if(rows.size&&/超时|未进入账号后台/.test(e.message)){reason='翻页中断，已保留前页';break}throw e}
  }
  if(!rows.size)throw Error('本人后台未取得作品，保留原数据');
  const out=[...rows.values()].slice(0,limit);out.coverage={rounds:Math.min(60,rounds+1),limit,reason,expected:Number(current.stats?.works)||undefined};
  if(['xhs','baijiahao'].includes(p)&&Date.now()-begin<90000){
   const {detail,merge}=require('./detail-metrics')
   const route=p==='xhs'?'/statistics/data-analysis':'/builder/rc/analysiscontent/single'
   try{
    await go(origin+route)
    for(let i=0;i<16&&Date.now()-begin<118000;i++){
     await wait(1100);check()
     if(!allowed(wc.getURL()))break
     const result=await bounded(()=>wc.mainFrame.executeJavaScript('('+detail.toString()+')('+JSON.stringify(p)+','+JSON.stringify(name)+')'))
     if(result.gate){out.coverage.note='分析页需登录或验证，已停止补读';break}
     if(result.who&&result.who!==name)throw Error('分析页昵称不符，未写入')
     if(!result.data?.length)continue
     out.coverage.details=merge(out,result.data,p==='xhs'?'小红书内容分析':'百家号单篇数据')
     out.coverage.detailRows=result.data.length
     break
    }
   }catch(e){check();if(/昵称/.test(e.message))throw e;out.coverage.note='分析页未完成，保留列表数据'}
  }

  if(p==='sohu')await require('./sohu-metrics').supplement(out,name,signal,()=>budget-6000-Date.now()+begin);
  return out
 }catch(e){
  check();
  if(/^[一-龥][^:/\\]{0,75}$/.test(e.message))throw e;
  throw Error(/running|profile/i.test(e.message)?'账号窗口占用中':'页面连接中断，请稍后重试')
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cleanup);if(win&&!win.isDestroyed())win.destroy();if(browser)await browser.close().catch(()=>{})}
}
module.exports.collect=collect;
