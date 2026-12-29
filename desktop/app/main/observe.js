'use strict';
// Only read rendered content. A restricted page stops this source.
const sites={
 netease:['网易号','https://mp.163.com/subscribe_v4/index.html#/home','','网易号',''],
 wechat:['微信公众号','https://mp.weixin.qq.com/','', '公众号',''],
 sph:['微信视频号','https://channels.weixin.qq.com/platform/home','https://channels.weixin.qq.com/platform/post/list','视频号',''],
 xhs:['小红书','https://creator.xiaohongshu.com/new/home','https://creator.xiaohongshu.com/new/note-manager','小红书','https://www.xiaohongshu.com/search_result?keyword='],
 douyin:['抖音','https://creator.douyin.com/creator-micro/home','https://creator.douyin.com/creator-micro/content/manage','抖音','https://www.douyin.com/search/'],
 toutiao:['头条号','https://mp.toutiao.com/profile_v4/index','https://mp.toutiao.com/profile_v4/manage/content/all','头条','https://so.toutiao.com/search?keyword='],
 baijiahao:['百家号','https://baijiahao.baidu.com/builder/rc/home','https://baijiahao.baidu.com/builder/rc/content','百家号','https://www.baidu.com/s?wd=site%3Abaijiahao.baidu.com%20'],
 om:['企鹅号','https://om.qq.com/main','https://om.qq.com/main/content/manage','企鹅号','https://www.baidu.com/s?wd=site%3Anews.qq.com%20'],
 weibo:['微博','https://weibo.com/','https://weibo.com/creator/content','微博','https://s.weibo.com/weibo?q='],
 sohu:['搜狐号','https://mp.sohu.com/mpfe/v4/contentManagement/first/page','https://mp.sohu.com/mpfe/v4/contentManagement/first/page','搜狐','https://www.baidu.com/s?wd=site%3Asohu.com%20'],
 zhihu:['知乎','https://www.zhihu.com/creator','https://www.zhihu.com/creator/manage/creation','知乎','https://www.zhihu.com/search?type=content&q='],
 kuaishou:['快手','','','快手','https://www.kuaishou.com/search/video?searchKey='],
 bili:['哔哩哔哩','https://member.bilibili.com/platform/home','https://member.bilibili.com/platform/upload-manager/article','哔哩哔哩','https://search.bilibili.com/all?keyword=']
};
const hosts={xhs:'xiaohongshu.com',douyin:'douyin.com',toutiao:'toutiao.com',baijiahao:'baidu.com',om:'qq.com',weibo:'weibo.com',sohu:'sohu.com',zhihu:'zhihu.com',kuaishou:'kuaishou.com',bili:'bilibili.com'};
const peerPaths=[
 ['bili','space.bilibili.com',/^\/\d+\/?(?:video\/?)?$/],
 ['douyin','www.douyin.com',/^\/user\/[\w-]+\/?$/],
 ['xhs','www.xiaohongshu.com',/^\/user\/profile\/[\w-]+\/?$/],
 ['zhihu','www.zhihu.com',/^\/people\/[^/]+(?:\/posts)?\/?$/],
 ['toutiao','www.toutiao.com',/^\/c\/user\/token\/[\w=-]+\/?$/],
 ['weibo','weibo.com',/^\/u\/\d+\/?$/],
 ['sohu','www.sohu.com',/^\/a\/\d+_\d+\/?$/],
 ['baijiahao','author.baidu.com',/^\/home\/?$/],
 ['om','news.qq.com',/^\/omn\/author\/\d+\/?$/]
];
function peerLink(input){
 for(const platform of ['douyin','xhs','sph']){
   const url=require('./peer-pages').canonical(platform,input,true);if(url)return {platform,url};
 }
 if(/https:\/\/www\.(douyin|xiaohongshu)\.com\//i.test(input))throw Error('请填写完整的个人主页链接');
 let u;try{u=new URL(input)}catch{}
 if(u&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port){
  for(const [key,host,re] of peerPaths)if(host===u.hostname&&re.test(u.pathname)){
    const id=u.searchParams.get('id');if(key==='baijiahao'&&!/^\d+$/.test(id||''))break;
    return {platform:key,url:u.origin+u.pathname+(key==='baijiahao'?'?id='+id:'')};
  }
 }
 throw Error('请粘贴支持平台的公开个人主页 HTTPS 链接');
}
const feeds={
 guizang:['归藏','https://www.guizang.ai/rss.xml','图像与视频'],
 baoyu:['宝玉','https://s.baoyu.io/feed.xml','编程与工具'],
 yage:['Grapeot','https://yage.ai/feeds/atom.xml','技术实践'],
 bens:['Ben’s Bites','https://www.bensbites.com/feed','AI 工具']
};
const defaults=Object.entries(feeds).map(([id,[name,url,tag]])=>({id,name,url,tag,platform:'feed'})).concat([
 {id:'qiuzhi',name:'秋芝2046',url:'https://space.bilibili.com/385670211/video',platform:'bili',tag:'AI 科普'},
 {id:'yupi',name:'程序员鱼皮',url:'https://space.bilibili.com/12890453/video',platform:'bili',tag:'编程与自动化'}
]);
function cleanUrl(input){
 try{
 const u=new URL(input);
 if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
 for(const k of Array.from(u.searchParams.keys()))if(!(k==='i'&&u.hostname==='podcasts.apple.com'&&/^\d+$/.test(u.searchParams.get(k)))&&!['id','aid','item_id','note_id','article_id','bvid','v','mid'].includes(k))u.searchParams.delete(k);
 if(u.hostname==='www.bilibili.com'&&u.pathname.includes('/video/BV'))u.pathname=u.pathname.replace(/^\/zh-Hans\//,'/');u.hash='';return u.href.slice(0,700);
 }catch{return ''}
}
function plain(s){
 return String(s||'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,'').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/ig,(_,n)=>n.startsWith('#')?String.fromCodePoint(Math.min(1114111,n[1]==='x'?parseInt(n.slice(2),16):Number(n.slice(1)))):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '})[n]).replace(/\s+/g,' ').trim().slice(0,260);
}
async function readFeed(key,signal){
 const url=feeds[key]?.[1];if(!url)throw Error('没有这个订阅源');
 const response=await fetch(url,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(18000)]):AbortSignal.timeout(18000),redirect:'error'});
 if(!response.ok)throw Error('公开订阅暂不可用 '+response.status);
 let size=0,buf=[];for await(const chunk of response.body){size+=chunk.length;if(size>16000000)throw Error('订阅文件过大');buf.push(chunk)}
 const xml=Buffer.concat(buf).toString('utf8');
 const rows=[];
 for(const [,block] of xml.matchAll(/<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/ig)){
   const text=k=>plain(block.match(new RegExp('<'+k+'\\b[^>]*>([\\s\\S]*?)</'+k+'>','i'))?.[1]);
   const url=cleanUrl(text('link')||plain(block.match(/<link\b[^>]*href=["']([^"']+)/i)?.[1]));
   const title=text('title'),date=Date.parse(text('pubDate')||text('published')||text('updated'));
   if(title&&url)rows.push({title,url,time:isNaN(date)?'':new Date(date).toISOString()});
   if(rows.length>=200)break;
 }
 if(!rows.length)throw Error('订阅源没有可用作品');return rows;
}

// This function is serialized without user-provided script fragments.
function inspectPage(mode,platform){
 const txt=n=>String(n?.innerText||n?.textContent||'').trim();
 const body=txt(document.body);
 if(/安全验证|请完成验证|请完成安全|访问过于频繁|拖动滑块|访问受限|验证后继续/.test(body.slice(0,1300)))return {error:'平台要求验证，请在官方后台查看'};
 if(/\/(login|passport|signin)\b/.test(location.pathname)||/扫码登录|登录后查看|请先登录|验证码登录/.test(body.slice(0,650))&&body.length<1600)return {error:'需要在账号多开中确认登录'};
 const text=body.split(/\n/).map(x=>x.trim()).filter(Boolean);
 const number=/^(?:[¥￥]?\s*)?[\d,.]+(?:万|亿|[WwKk])?(?:%|元|人|次)?$/;
 const metric=(lines,re)=>{
   for(let i=0;i<lines.length;i++){
     const l=lines[i];if(l.length>46)continue;
     const m=l.match(re);if(!m)continue;
     let rest=l.replace(re,'').replace(/^[：:\s]+/,'').trim();
     if(number.test(rest))return rest;
     if(!rest&&number.test(lines[i+1]||''))return lines[i+1];
   }return null;
 };
 const stats={
   fans:metric(text,/^(?:累计粉丝数?|总粉丝数?|粉丝总数|粉丝量|关注者数?|粉丝数?)/),
   likes:metric(text,/^(?:总获赞数?|累计获赞数?|获赞数?|总点赞数?|获得赞同)/),
   works:metric(text,/^(?:累计作品数?|作品总数|全部作品|发布作品数|作品数|笔记数|稿件数|创作数)/),
   plays:metric(text,/^(?:累计播放量|总播放量)/),reads:metric(text,/^(?:累计阅读量|总阅读量)/),
   income:metric(text,/^(?:累计收益|总收益)/)
 };
 const pick=(root,q)=>{for(const sel of q.split('|')){const a=root.querySelector(sel);if(a&&txt(a))return txt(a)}return ''};
 if(mode==='stats'){
   // Only read labelled totals in a small card. Never interpret yesterday's change as a lifetime count.
   const common={fans:['粉丝','粉丝总量','粉丝总数','粉丝数','总粉丝','总粉丝数','累计粉丝数'],likes:['获赞','总获赞量','获赞总数','累计点赞数','总点赞量'],plays:['总播放','累计播放量','总播放量'],reads:['总阅读量','累计阅读量'],works:['作品总数','总作品数','已发布作品'],income:['总收益','累计收益']};
   const site={
    xhs:{works:['已发布笔记','笔记数','笔记总数']},douyin:{works:['作品数量','已发布作品数']},
    toutiao:{reads:['累计阅读数'],fans:['头条粉丝']},zhihu:{fans:['关注我的人','关注者'],likes:['获得赞同','获赞同数'],works:['创作总数']},
    weibo:{works:['微博数','全部微博']},baijiahao:{works:['已发布内容'],fans:['百家号粉丝']},
    om:{fans:['总粉丝量'],works:['已发布文章']},sohu:{reads:['总阅读'],works:['文章数']}
   }[platform]||{};
   const nodes=[...document.querySelectorAll('span,div,label,p,dt,dd,b,strong,li')].filter(n=>!n.childElementCount&&n.getClientRects().length);
   for(const k of Object.keys(common)){
     const labels=common[k].concat(site[k]||[]);
     for(const node of nodes){
       if(!labels.includes(txt(node)))continue;
       const values=txt(node.parentElement).split(/\n/).map(x=>x.trim()).filter(Boolean);
       if(values.length<2||values.length>8)continue;
       const idx=values.indexOf(txt(node));
       if(idx<0||values.some(x=>/^(昨日|昨天|较昨日|近[0-9]+天|本周|前日)$/.test(x))&&idx>0&&/昨日|昨天|前日/.test(values[idx-1]))continue;
       const val=values.length===2?values[1-idx]:values[idx+1];
       if(number.test(val)&&!val.includes('%')){stats[k]=val;break}
     }
   }
   return {stats};
 }
 const isPublic=mode==='public';
 const selectors={
  kuaishou:'.video-card,.short-video-card,[class*="video-card"],[class*="videoCard"]',
  douyin:'[class*="video-card"],[class*="videoCard"],[class*="video-item"],[data-e2e="user-post-list"] li,[data-e2e="search-card-video"]',
  xhs:'.note-item,.note-list > div,[class*="note-card"],[class*="noteItem"]',
  bili:'.bili-video-card,.small-item,.video-list-item,.upload-video-card,.video-card,.bili-video-card__wrap',
  toutiao:'.article-card,.article-item,.content-item,.feed-card-article,.result-content',
  baijiahao:'.article-item,.content-item,.c-container,.result',
  weibo:'article,.card-wrap,[class*="Feed_body"]',
  om:'.article-item,.content-item,.qq-list-item,.result',
  sohu:'.news-item,.article-item,.list-item,.result',
  zhihu:'.List-item,.ContentItem,.SearchResult-Card,.CreatorManageItem'
 };
 const list=Array.from(document.querySelectorAll((selectors[platform]||'article')+',tbody tr,[class*="articleItem"],[class*="content-item"],[class*="contentItem"],[class*="article-item"],[class*="manage-item"],[class*="work-item"],.arco-list-item,.ant-list-item,.semi-list-item,.el-table__row,.video-card,.content-card,[class*="note-item"],[class*="noteItem"],[class*="video-item"],[class*="videoItem"],[class*="workItem"],[class*="creation-item"],[class*="manageItem"],[class*="article_card"],[class*="article-list-item"],[class*="content_list_item"]'));
 const out=[];
 for(const el of list.slice(0,800)){
   const t=txt(el);if(!t||t.length>2300)continue;
   const lines=t.split(/\n|\t/).map(v=>v.trim()).filter(Boolean);
   const link=el.querySelector('a[href*="/short-video/"],a[href*="/video/"],a[href*="/explore/"],a[href*="/article/"],a[href*="/p/"],a[href*="/question/"],a[href*="/status/"],a[href*="/search_result/"],h3 a[href],a[href*="/a/"]')||el.querySelector('a[href]');
   let title=pick(el,'h3|h2|.title|.video-title|.note-title|[class*="article-title"]|[class*="videoTitle"]|[class*="title"]|[class*="Title"]|[class*="desc"]|[class*="Desc"]|[class*="content-text"]|.txt')||link?.title||txt(link);
   if(!title&&el.matches('tr'))title=lines.find(l=>l.length>5&&!number.test(l)&&!/^20\d\d[-/.]/.test(l))||'';
   title=title.split('\n')[0].trim().slice(0,240);
   if(title.length<2||number.test(title)||/^(编辑|删除|查看|已发布|发布|管理|预览|详情|全文|数据分析)$/.test(title))continue;
   const row={title,url:link?.href||'',time:t.match(/20\d\d[-/.年]\d{1,2}[-/.月]\d{1,2}日?(?:\s+\d\d:\d\d)?/)?.[0]||'',author:pick(el,'.author|.name|.bili-video-card__info--author|.user-name|[class*="author-name"]|.up-name').slice(0,65)};
   if(!isPublic){
     const status=lines.filter(x=>x!==title).join('\n');
     row.visibility=/审核中|待审核|未通过|已撤回|违规|仅自己|仅我|已下架|私密|不可见|草稿|定时中|已删除|好友可见|审核失败/.test(status)?'restricted':
       /(?:^|\n)(?:已公开|公开可见|所有人可见|公开)(?:\n|$)/.test(status)?'public':'unknown';
   }
   if(!isPublic&&row.url){
     try{
       const u=new URL(row.url),host={douyin:'douyin.com',xhs:'xiaohongshu.com',toutiao:'toutiao.com',baijiahao:'baidu.com',om:'qq.com',weibo:'weibo.com',sohu:'sohu.com',zhihu:'zhihu.com'}[platform];
       if(!host||!(u.hostname===host||u.hostname.endsWith('.'+host))||
          (u.pathname===location.pathname&&u.search===location.search)||/\/(?:edit|publish|create|manage|settings|analysis)(?:\/|$)/i.test(u.pathname))row.url='';
     }catch{row.url=''}
   }
   const fields={
    playN:['播放量?|观看量?|播放次数','.play-count|.play|.note-play|.bili-video-card__stats--item:first-child|[class*="play-count"]|[title="播放量"]'],
    reads:['阅读量?|浏览量?|阅读次数','.read-count|.view-count'],
    likeN:['点赞数?|获赞数?|赞','.like-count|.note-like|.like-wrapper .count|[class*="like-count"]'],
    commentN:['评论数?','.comment-count|.note-comment'],saveN:['收藏数?','.collect-count'],shareN:['转发数?|分享数?','.share-count'],finish:['完播率','[title="完播率"]'],expose:['曝光量?|展现量?','.exposure-count'],income:['收益','[title="收益"]']
   };
   const head=Array.from(el.closest('table')?.querySelectorAll('thead th')||[]).map(txt);
   for(const [k,[label,q]] of Object.entries(fields)){
     const re=new RegExp('^(?:'+label+')'),idx=head.findIndex(h=>re.test(h));
     let val=(idx>=0?txt(el.querySelectorAll('td')[idx]):'')||pick(el,q)||metric(lines,re);
     if(!val){const l=lines.find(s=>new RegExp('^[0-9.,万亿wWkK%]+\\s*(?:'+label+')$').test(s));if(l)val=l.replace(new RegExp('(?:'+label+')$'),'').trim()}
     if(number.test(val))row[k]=val;
   }
   if(isPublic?!row.url:!Object.keys(fields).some(k=>row[k]!=null)&&!row.time)continue;
   out.push(row);
 }
 if(isPublic&&!out.length)for(const a of document.querySelectorAll('a[href*="/short-video/"],a[href*="/video/"],a[href*="/article/"],a[href*="/explore/"],a[href*="/question/"],a[href*="/p/"],h3 a[href]')){
   const title=(a.title||txt(a)).trim().split('\n')[0];if(title?.length>=5)out.push({title:title.slice(0,220),url:a.href});
 }
 return {rows:out};
}

const wait=ms=>new Promise(r=>setTimeout(r,ms));
const manualOnly=new Set(['kuaishou','jianshu','yiche','dayu','yidian','xueqiu']);
async function browse({account,peer,platform,keyword,mode,limit=100,signal,sessionId,sort,confirmOwner,preview=false}){
 if(account&&preview===true&&manualOnly.has(account.platform)&&mode==='stats'){
  const home=require('./platforms/sites').ALL[account.platform].homeUrl;
  const site=Object.assign([account.platform,home,''],{manualHome:home});
  return require('./account-reader').collect({account,mode,site,limit,signal});
 }
 const key=account?.platform||peer?.platform||platform,site=sites[key];
 if(!site||account&&!site[1])throw Error('平台未接入采集');
 if(account&&key==='bili')return require('./bili-reader').collect({account,mode,site,limit,signal,confirmOwner});
 if(account)return require('./account-reader').collect({account,mode,site,limit,signal});
 if(['douyin','xhs','sph'].includes(key))return require('./peer-reader').browse({peer,platform:key,keyword,limit,signal,sessionId,sort});
 if(peer?.platform==='feed')throw Error('请使用订阅读取');
 const url=account?site[mode==='stats'?1:2]:peer?peerLink(peer.url).url:site[4]+encodeURIComponent(keyword);
 if(!process.versions.electron)throw Error('请在发了么桌面端采集');
 const {BrowserWindow,app}=require('electron');
 if(!app.isReady())throw Error('桌面端启动中');
 const partition=account?'persist:acct-'+String(account.id).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80):'studio-public-reader';
 const win=new BrowserWindow({show:false,width:1420,height:1050,skipTaskbar:true,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false,partition}});
 const wc=win.webContents,base=new URL(url);
 const allowed=u=>{try{const v=new URL(u);return v.protocol==='https:'&&(v.hostname===base.hostname||v.hostname.endsWith('.'+hosts[key])||v.hostname===hosts[key])}catch{return false}};
 wc.setWindowOpenHandler(()=>({action:'deny'}));
 for(const ev of ['will-navigate','will-redirect'])wc.on(ev,(e,u)=>{if(!allowed(u))e.preventDefault()});
 const abort=()=>{if(!win.isDestroyed())win.destroy()};
 let timeout=false;const timer=setTimeout(()=>{timeout=true;abort()},48000);
 signal?.addEventListener('abort',abort,{once:true});
 try{
  if(signal?.aborted)throw Error('已停止');
  await require('./publish-direct').confirm(wc.session,url);
  await Promise.race([wc.loadURL(url).catch(()=>{}),wait(13000)]);
  const rows=new Map();let unchanged=0,rounds=0,reason='达到读取轮次上限';
  for(let i=0;i<18;i++){
   rounds++;await wait(i?1050:1800);
   if(!allowed(wc.getURL()))throw Error('未进入目标页面，请核对登录与授权');
   const result=await wc.executeJavaScript('('+inspectPage.toString()+')('+JSON.stringify(mode)+','+JSON.stringify(key)+')');
   if(result.error){if(i<1)continue;throw Error(result.error)}
   if(mode==='stats'){
     if(Object.values(result.stats).some(v=>v!==null)&&i>=2)return result.stats;
     if(i>=8)break;continue;
   }
   const before=rows.size;
   for(const r of result.rows){
    if(key==='bili'&&mode==='public'&&!r.url?.includes('/video/BV'))continue;
    r.url=cleanUrl(r.url);
    if(mode==='public'&&!r.url)continue;
    if(key==='kuaishou'&&!/^https:\/\/(?:www\.)?kuaishou\.com\/short-video\/[\w-]+/.test(r.url))continue;
    if(r.url&&key==='bili'&&!/bilibili\.com\/video\/BV/.test(r.url))continue;
    const id=r.url||r.title+'|'+r.time;
    if(!rows.has(id)||Object.keys(rows.get(id)).length<Object.keys(r).length)rows.set(id,r);
   }
   if(rows.size>=limit){reason='达到数量上限';break}
   unchanged=before===rows.size?unchanged+1:0;
   if(unchanged>=(rows.size?3:7)){reason='未发现更多可见条目';break}
   if(rows.size)await wc.executeJavaScript('window.scrollBy(0, Math.max(650,innerHeight*0.9))');
   if(unchanged===2&&rows.size&&mode==='works'){
    await wc.executeJavaScript('('+function(){
     const next=document.querySelector('li.ant-pagination-next:not(.ant-pagination-disabled) button:not([disabled]),.el-pagination button.btn-next:not([disabled]),.arco-pagination-item-next:not(.arco-pagination-item-disabled),.semi-page-next:not(.semi-page-item-disabled)');
     if(next&&next.getBoundingClientRect().width>0)next.click();
    }.toString()+')()');
   }
  }
  if(rows.size){
    const result=[...rows.values()].slice(0,limit);
    result.coverage={rounds,limit,reason};
    return result;
  }
  throw Error(mode==='stats'?'未识别账号指标，请核对后台或导入报表':'当前页面没有可识别的作品，已保留上次结果');
 }catch(e){if(signal?.aborted)throw Error('已停止');if(timeout)throw Error('采集超时');throw e}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);abort()}
}
async function readPublicVideo(url,signal) {
 if(!/^https:\/\/www\.bilibili\.com\/video\/BV[a-zA-Z0-9]+\/?$/.test(url))return null;
 const response=await fetch(url,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000),redirect:'error'});
 if([403,412,429].includes(response.status))throw Error('平台暂时限制访问，请稍后手动更新');
 if(!response.ok)return null;
 const html=await response.text();
 const val=cls=>html.match(new RegExp('class="'+cls+'(?: [^"]*)?"[^>]*>\\s*([^<]{1,40})<'))?.[1].trim();
 const playN=val('view-text'),time=val('pubdate-ip-text');
 if(!playN||!/^\d/.test(playN)||!/^20\d\d-\d\d-\d\d/.test(time||''))return null;
 const author=html.match(/name="author" content="([^"]{1,64})"/)?.[1];
 const mid=html.match(/href="(?:https:)?\/\/space.bilibili.com\/(\d+)\/?\?[^"]*upinfo.head.click/)?.[1];
 return {playN,time,likeN:val('video-like-info'),saveN:val('video-fav-info'),shareN:val('video-share-info'),author,mid};
}

async function videoDetails(peer,rows,signal){
 const owner=new URL(peer.url).pathname.split('/')[1],accepted=[];
 let miss=0;
 for(const row of rows.slice(0,40)){
   if(signal.aborted)throw Error('已停止');
   if(accepted.length||miss)await wait(1700);
   let x;
   try{x=await readPublicVideo(row.url,signal)}catch(e){
    if(signal.aborted)throw Error('已停止');
    if(e.message.includes('限制')){if(accepted.length)break;throw e}
   }
   if(x?.mid===owner){accepted.push({...row,...x});miss=0}else miss++;
   if(miss>=3)break;
 }
 if(!accepted.length)throw Error('未能从详情页确认发布者，已保留原记录');
 return accepted;
}
module.exports={manualOnly,videoDetails,sites,peerLink,defaults,readFeed,cleanUrl,browse,inspectPage};
