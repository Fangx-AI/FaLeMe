'use strict';
// Serialized into an isolated, read-only view. Return only published metadata.
function read({platform:p,name,advance=false,child=false,manualHome}){
 const visible=e=>{
  if(!Array.from(e.getClientRects()).some(r=>r.width>0&&r.height>0))return false;
  for(let x=e;x;x=x.parentElement){
   const style=getComputedStyle(x);
   if(style.contentVisibility==='hidden'||x.hidden||x.getAttribute('aria-hidden')==='true'||style.visibility!=='visible'||Number(style.opacity)===0)return false;
  }
  return true;
 };
 const all=(q,n=document)=>Array.from(n?.querySelectorAll(q)||[]).filter(visible);
 const transparent=el=>{
  const css=getComputedStyle(el);
  return [css.color,css.webkitTextFillColor].some(c=>/^rgba\([^)]*,\s*0\)$/.test(c));
 };
 const mixed=new WeakSet();
 const text=n=>(!n?'':mixed.has(n)?Array.from(n.childNodes,x=>x.nodeType===3?x.data:x.nodeType===1&&visible(x)&&!transparent(x)&&!x.closest(foreign)?(getComputedStyle(x).display==='inline'?text(x):'\n'+text(x)+'\n'):'').join(''):n.innerText||'').replace(/[\u200b-\u200d\ufeff]/g,'').trim();
 const first=(q,n)=>all(q,n)[0],body=text(document.body);
 const selectors={netease:'.article-item,.content-item,.article-list tbody tr,.content-list tbody tr',xhs:'.note-card',douyin:'[class^="creator-work-card-"]:not([class^="creator-work-card__"]),.video-card',baijiahao:'[class$="components_articleItem"]',toutiao:'.genre-item-in-all-tab',zhihu:'.CreationManage-CreationCard',wechat:'.weui-desktop-mass-appmsg',sohu:'.content-item',weibo:'article',om:'.article-item,.content-item,.qq-list-item,tbody tr',sph:'.post-feed-item'};
 const foreign='aside,.feed-item,.peer-card,.recommend,.comment-list,.user-feed,.activity-item,.suggestion-list,.ranking-list,[class*="recommend" i],[class*="peer-" i],[data-owner="other"]';
 const cards=all(selectors[p]||'article').filter(e=>!e.closest(foreign)&&!e.parentElement?.closest(selectors[p]||'article'));

 // Never let work titles, messages or recommendations attest the owner, a gate or account totals.
 const gate=[],lines=[],groups=[];
 const excluded=foreign+','+(selectors[p]||'article')+',article,.recommend,.comment-list,[contenteditable=true],script,style,template,textarea';
 const periodLabel=/今天|今日|昨天|昨日|净增|新增|(?:近|过去|最近)\s*[\d一二两三四五六七八九十百零〇]+\s*(?:个)?[天日周月季年]|[本上这当](?:个)?(?:周|月|季|年)|(?:\d{4}[年./-])?\d{1,2}[月./-]\d{1,2}日?\s*(?:至|到|[-—–~～])\s*(?:\d{4}[年./-])?\d{1,2}[月./-]\d{1,2}日?/;
 const metricBox='.account-total,.metric-card,.data-card,[class^="metricCard-"]';
 const region='section,[role=region],'+metricBox;
 const dates=new WeakMap();
 // An inner tile inherits its section's period, but never a sibling tile's period.
 function dated(el){
  for(let box=el.closest(region);box;box=box.parentElement?.closest(region)){
   if(!dates.has(box)){
    const heads=all('h1,h2,h3,h4,h5,h6,[role=heading],.period,.date-range,.card-title,.section-title,.title',box);
    dates.set(box,heads.some(h=>h.closest(region)===box&&!h.closest(excluded)&&!transparent(h)&&periodLabel.test(text(h))));
   }
   if(dates.get(box))return true;
  }
  return false;
 }
 const cells=[],cardItems=new Map();
 const outdated='del,s,strike,[data-stale="true"],.old-value,.previous-value';
 const stale=new WeakSet();
 const struck=el=>{
  for(let x=el;x&&x!==document.body;x=x.parentElement){
   if(getComputedStyle(x).textDecorationLine?.includes('line-through'))return true;
  }
  return false;
 };
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
 for(let node=walker.nextNode();node;node=walker.nextNode()){
  const el=node.parentElement,v=node.data.trim();
  if(!v||!el)continue;
  if(!visible(el)||transparent(el)||el.closest(foreign)){
   for(let x=el;x&&!mixed.has(x);x=x.parentElement)mixed.add(x);
   if(!visible(el)||transparent(el))continue;
  }
  if(el.closest('[role=dialog],dialog,.login-box,.captcha'))gate.push(v);
  if(el.closest(excluded))continue;
  gate.push(v);
  if(dated(el))continue;
  if(el.closest(outdated)||struck(el)){
   for(let x=el;x&&!stale.has(x);x=x.parentElement)stale.add(x);
   continue;
  }
  for(const item of v.split(/[\n\t]+/).map(x=>x.trim()).filter(Boolean)){
   const box=el.closest(metricBox),entry={el,value:item,box};
   if(box){
    if(!cardItems.has(box))cardItems.set(box,[]);
    cardItems.get(box).push(entry);
   }
   cells.push(entry);lines.push(item);groups.push(el.parentElement);
  }
 }
 const top=gate.join('\n');
 if(first('.login-box,.captcha,.captcha-container,#loginWrap,[class*="login-mask"],input[type=password],iframe[src*="captcha"],.yidun_popup'))return {error:'当前有登录或验证遮罩，未读取'};
 if(/\/(?:login|passport|signin|userAuth)(?:[./]|$)/i.test(location.pathname)||/登录视频号助手|请先登录|选择登录方式|扫码登录|登录后查看|请使用微信扫码登录/.test(top))return {error:'登录已失效，请在多开面板重新登录'};
 if(/正在切换账号|切换中|安全验证|请完成验证|请完成安全|访问过于频繁|拖动滑块|访问受限|验证后继续|请进行身份验证/.test(top))return {error:'平台要求验证，请在官方后台确认'};

 if(p==='netease'&&(location.origin!=='https://mp.163.com'||!/^\/subscribe_v[34]\/index\.html$/.test(location.pathname)||/login|passport|verify|captcha|register|signup|signin/i.test(location.hash)))return {error:'未进入网易号本人后台'};
 const stats={},rows=[];
 // Keep the unit until it has been checked against the metric.
 const number=(x,k)=>{
  const m=String(x??'').trim().replaceAll('，',',').match(/^([¥￥]?)(\d+|\d{1,3}(?:,\d{3})+)(\.\d+)?\s*([万亿wWkK]?)\s*([人元次篇个条%]?)$/);
  if(!m)return;
  const [,money,group,fraction='',abbr,unit]=m;
  const allowed=k==='income'?'元':k==='finish'?'%':k==='fans'||k==='gained'?'人':k==='works'?'篇条个':k==='likes'||k==='likeN'?'次个':'次';
  if((money&&k!=='income')||(unit&&!allowed.includes(unit))||(fraction&&!abbr&&!['income','finish'].includes(k)))return;
  const digits=group.replaceAll(',','')+fraction;
  if(k==='finish'&&(abbr||unit!=='%'||Number(digits)>100))return;
  const scaled=Number(digits)*({万:1e4,亿:1e8,w:1e4,W:1e4,k:1e3,K:1e3}[abbr]||1);
  if(!Number.isFinite(scaled)||scaled>1e14)return;
  return digits+abbr+(unit==='%'?'%':'');
 };
 const conflicts=new Set();
 const put=(obj,k,x)=>{
   const v=number(x,k);if(!v||v.endsWith('%')&&k!=='finish')return;
   if(obj===stats){
    if(conflicts.has(k))return;
    if(obj[k]!=null&&obj[k]!==v){conflicts.add(k);delete obj[k];return}
   }
   obj[k]=v;
 };
 // Only an explicitly labelled personal card at the registered creator home.
 // No work list, public search, customer count or navigation inferred here.
 if(manualHome){
  if(!['kuaishou','jianshu','yiche','dayu','yidian','xueqiu'].includes(p)||location.href!==manualHome||advance)return {error:'未进入指定本人后台'};
  const boxes=all('[aria-label="当前账号"],[aria-label="我的账号"]').filter(x=>!x.closest(excluded+',form,[role=dialog]'));
  const names='.account-name,.user-name,.nickname,.user-nickname,.nick-name';
  if(boxes.length!==1)return {identity:'unknown',stats,rows,length:body.length};
  const root=boxes[0],owners=all(names,root).filter(x=>!x.closest(excluded));
  const tops=all(names).filter(x=>x.closest('header,[role=banner],.creator-header,.topbar')&&!x.closest(excluded));
  if(owners.length!==1||[...owners,...tops].some(x=>mixed.has(x)||text(x)!==name))return {identity:'mismatch',stats,rows,length:body.length};
  const labels={'累计粉丝数':'fans','总粉丝数':'fans','粉丝总数':'fans','累计播放量':'plays','总播放量':'plays','累计阅读量':'reads','总阅读量':'reads','作品总数':'works','累计点赞数':'likes'};
  for(const el of all('*',root)){
   if(el.closest(excluded+',table,form,[role=dialog]')||el.childElementCount)continue;
   const label=text(el),next=el.nextElementSibling,group=el.parentElement;
   if(!Object.hasOwn(labels,label)||!next||!visible(next)||next.closest(excluded)||next.querySelector(excluded)||periodLabel.test(text(group)))continue;
   const v=text(next).trim();
   if(!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?[万亿])$/.test(v))continue;
   put(stats,labels[label],v);
  }
  for(const [key,v] of Object.entries(stats))if(/[万亿]/.test(v))(stats.approx??={})[key]=v;
  return {identity:'ok',stats,rows,length:body.length};
 }
 const nameLink=all('a[href*="/u/"]').find(e=>!e.closest(excluded)&&e.hostname==='weibo.com'&&(e.title===name||text(e)===name)&&/^\/u\/\d+/.test(e.pathname));
 const who={weibo:'header a[href*="/u/"],.woo-avatar-wrap a[href*="/u/"],.user-info a[href*="/u/"]',zhihu:'.ProfileHeader-name,header .UserLink-link,.CreatorHeader-userName',netease:'header .media-name,.topbar .user-name,.header .nickname,header .account-name,.user-info .user-name,.header .media-name',xhs:'.name-box,.account-name',toutiao:'.auth-avator-name',baijiahao:'.avatar-top-area .user-name,.user-name',wechat:'.acount_box-nickname,.weui-desktop_name',sohu:'.user-head .user-name',sph:'.finder-nickname,.account-name,.finder-name',douyin:'[class*=account-trigger] [class^=name-]',om:'.user-name,.account-name,.nick-name'}[p];
 const candidates=who?all(who):[];
 if(p==='xhs'){
  const scope='header,[role=banner],.header,.creator-header,.header-container,.header-right,.top-bar,.topbar,.user-menu,.creator-info,.user-info,.account-info,.account-card,.creator-card,.profile-card';
  candidates.length=0;
  for(const el of all('.name-box,.account-name,.user-name,.nickname,.nick-name,.user-nickname,.name')){
   const box=el.closest(scope);
   if(box&&(!el.matches('.name')||box.matches('.creator-info,.user-info,.account-info,.account-card,.creator-card,.profile-card'))||
      el.matches('body>.account-name')||el.matches('.name-box')&&!el.closest('main,[role=main]')&&el.getBoundingClientRect().top<=120&&el.parentElement?.querySelector('img,[class*="avatar" i]'))candidates.push(el);
  }
  for(const status of all('.creator-info *,.user-info *,.account-info *,.account-card *,.creator-card *,.profile-card *')){
   if(text(status)!=='账号状态正常'||status.closest(excluded))continue;
   const nick=status.previousElementSibling,box=status.closest(scope),s=text(box);
   if(!nick||!visible(nick)||!box||s.length>460||box.querySelector('article,aside,.note-card,.comment-list')||nick.childElementCount>2||nick.querySelector('button,input,article,[role=dialog]'))continue;
   if(/小红书账号\s*[:：]/.test(s)&&s.includes('关注数')&&s.includes('粉丝数'))candidates.push(nick);
  }
 }
 // Dropping a hidden suffix can turn another creator into the expected account.
 if(candidates.some(e=>!e.closest(excluded)&&mixed.has(e)))return {identity:'unknown',stats,rows,length:body.length};
 const users=new Set(candidates.filter(e=>!e.closest(excluded)&&(p!=='weibo'||e.hostname==='weibo.com'&&/^\/u\/\d+\/?$/.test(e.pathname))).map(x=>text(x).replace(/^.{1,6}好[，,！!、\s]+/,'').trim()).filter(Boolean));
 const identity=users.size?(users.size===1&&users.has(name)?'ok':'mismatch'):'unknown';
 if(identity!=='ok'&&!(child&&p==='sph'&&identity==='unknown'))return {identity,stats,rows,length:body.length};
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

 let route=p==='weibo'?nameLink?.href:p==='wechat'?[...document.querySelectorAll('a[href]')].find(x=>text(x)==='发表记录'&&x.pathname==='/cgi-bin/appmsgpublish')?.href:null;
 if(p==='netease'){
  const links=all('a[href]').filter(e=>/^(内容管理|作品管理|文章管理)$/.test(text(e))).map(e=>new URL(e.href)).filter(u=>u.origin===location.origin&&!u.username&&!u.password&&u.pathname===location.pathname&&!u.search&&/^#\/(?:article|content|works?|manage)(?:\/(?:manage|list|article|content))*\/?$/.test(u.hash));
  const unique=[...new Set(links.map(u=>u.href))];if(unique.length===1)route=unique[0];
 }
 // Only accept a platform-labelled net figure. Gross follows, percentages and rounded sums are not comparable.
 const reported=new Set();
 for(const box of all('.account-total,.metric-card,.data-card,[class^="metricCard-"]')){
  if(box.closest(excluded)||box.querySelector('table'))continue;
  const phrase=text(box);if(/\d\s+\d/.test(phrase))continue;
  const value=phrase.replace(/\s/g,'').match(/^(?:近30[天日](?:净增粉丝数?|粉丝净增数?)|(?:净增粉丝数?|粉丝净增数?)[（(]近30[日天][)）])[:：]?([+-]?(?:\d+|\d{1,3}(?:,\d{3})+))人?$/);
  if(!value)continue;
  const number=Number(value[1].replaceAll(',',''));
  if(Number.isSafeInteger(number))reported.add(number);
 }
 if(reported.size===1)stats.reportedNet30=[...reported][0];
 // Accept a label and a value from separate subtrees only within one unambiguous card.
 const safePair=(card,items)=>{
  if(items?.length!==2||mixed.has(card)||stale.has(card)||card.querySelector(outdated+','+metricBox+','+excluded))return false;
  const [a,b]=items;
  return a.el!==b.el&&!a.el.contains(b.el)&&!b.el.contains(a.el)&&
   !a.el.closest(outdated)&&!b.el.closest(outdated)&&!periodLabel.test(text(card));
 };
 const grouped=new Set();
 for(const [box,items] of cardItems){
  if(!safePair(box,items))continue;
  grouped.add(box);
 }
 const total=(k,re)=>{for(let i=0;i<lines.length;i++){if(periodLabel.test(lines[i-1]||''))continue;const m=lines[i].match(re);if(m)put(stats,k,m[1])}};
 for(const [k,labels] of Object.entries({fans:['总用户数','总粉丝量','总粉丝','总粉丝数','粉丝总数','累计粉丝数','粉丝数','总关注人数','关注者总数'],works:['作品总数','已发布作品数','总作品数','总内容量','累计投稿量','已发布内容数','全部作品数'],likes:['总获赞量','累计点赞数','获赞总数','获赞'],income:['累计收益','总收益'],plays:['总播放量','累计播放量'],reads:['累计阅读量','总阅读量','总阅读数']})){
  for(const box of grouped){
   const [label,value]=cardItems.get(box);
   if(labels.includes(label.value))put(stats,k,value.value);
  }
  for(let i=0;i<lines.length;i++){
   if(cells[i].box||cells[i+1]?.box||stale.has(groups[i]))continue;
   if(p==='xhs'&&lines[i]==='粉丝数'&&lines[i-2]==='关注数')continue;
   if(!labels.includes(lines[i])||periodLabel.test(lines[i-1]||'')||groups[i]!==groups[i+1])continue;
   put(stats,k,lines[i+1]);
  }
 }
 if(p==='xhs'){
   // In the owner summary each of the three counters can be its own sibling group.
   // Verify the complete sequence before accepting a number preceding its label.
   for(const label of cells){
    if(label.value!=='粉丝数')continue;
    const unit=label.el.parentElement,root=unit?.parentElement;
    if(!root?.closest('.creator-info,.user-info,.account-info,.account-card,.creator-card,.profile-card'))continue;
    const units=[unit.previousElementSibling,unit,unit.nextElementSibling];
    const pair=(x,key)=>{
     if(!x||mixed.has(x)||stale.has(x)||dated(x)||x.closest(excluded+','+outdated)||x.querySelector(excluded+','+outdated)||
       x.children.length!==2||Array.from(x.childNodes).some(n=>n.nodeType===3&&n.data.trim()))return;
     const [value,caption]=x.children;
     if(!visible(value)||!visible(caption)||transparent(value)||transparent(caption)||
       value.childElementCount||caption.childElementCount||text(caption)!==key)return;
     return number(text(value),'fans');
    };
    if(pair(units[0],'关注数')!=null&&pair(units[2],'获赞与收藏')!=null)put(stats,'fans',pair(unit,'粉丝数'));
   }
   for(let i=0;i<lines.length;i++){
    if(!stale.has(groups[i])&&lines[i]==='粉丝数'&&lines[i-2]==='关注数'&&groups[i]===groups[i-1]&&groups[i]===groups[i-2])put(stats,'fans',lines[i-1]);
    const inline=lines[i].match(/^[\d.,万亿]+\s*关注数\s*([\d.,万亿]+)\s*粉丝数\s*[\d.,万亿]+\s*获赞与收藏$/);
    if(inline&&groups[i]?.closest('.creator-info,.user-info,.account-info,.account-card,.creator-card,.profile-card'))put(stats,'fans',inline[1]);
   }
   total('works',/^全部\s*(\d+)$/)
 }
 if(p==='weibo'){total('fans',/^([\d,.万亿]+)粉丝$/);total('works',/^全部微博[（(](\d+)[）)]$/)}
 if(p==='douyin')total('works',/^作品\s*[（(](\d+)[）)]$/);
 if(['zhihu','toutiao'].includes(p))total('works',/^共\s*(\d+)\s*条内容/);
 if(p==='sohu'){
   for(const el of all('.read-info-info-item').filter(e=>!e.closest(excluded))){
    const m=text(el).match(/^(总阅读量|总内容量)\s*([\d,，.万亿]+)$/);if(m)put(stats,m[1]==='总阅读量'?'reads':'works',m[2])
   }
   if(!stats.works&&cards.length)put(stats,'works',text(first('.status-control.published .font-arial')))
 }
 if(p==='baijiahao'&&!stats.fans)total('fans',/^粉丝数[：:]\s*([\d,万.]+)$/);
 if(p==='wechat')put(stats,'fans',text(all('.weui-desktop-user_sum:not(.original_cnt) > span').find(e=>!e.closest(excluded))));
 const date=s=>{
  if(/\d+:\d+/.test(s)&&!/(?:^|\D)(?:[01]?\d|2[0-3]):[0-5]\d(?!\d)/.test(s))return '';
  const m=s.match(/(?:(20\d\d)[年.\/-])?(\d{1,2})[月.\/-](\d{1,2})日?(?:\s+(\d{1,2}:\d\d))?/);
  const now=new Date(Date.now()+28800000),today=now.toISOString().slice(0,10);
  if(m){
    let y=Number(m[1]||today.slice(0,4));const tail='-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
    if(!m[1]&&y+tail>today)y--;
    if(+m[2]>12||+m[3]>31||!+m[2]||!+m[3]||new Date(y+tail+'T00:00:00Z').toISOString().slice(0,10)!==y+tail)return '';
    return y+tail+(m[4]?' '+m[4].padStart(5,'0'):'')
  }
  const wd=s.match(/(?:星期|周)([一二三四五六日天])\s*(\d{1,2}:\d\d)?/);
  if(wd){const ago=(now.getUTCDay()-'日一二三四五六天'.indexOf(wd[1])+7)%7;return new Date(now.getTime()-ago*86400000).toISOString().slice(0,10)+(wd[2]?' '+wd[2].padStart(5,'0'):'')}
  const a=s.match(/(今天|昨天|前天)\s*(\d{1,2}:\d\d)?/);
  return a?new Date(now.getTime()-['今天','昨天','前天'].indexOf(a[1])*86400000).toISOString().slice(0,10)+(a[2]?' '+a[2].padStart(5,'0'):''):'';
 };
 for(const c of cards){
  if(all(selectors[p]||'article',c).some(inner=>p!=='om'||!inner.matches('tbody tr')||inner.querySelector('.article-title,.title,h3,td a')))continue;
  const get=q=>all(q,c).find(el=>!el.closest(foreign)),tx=q=>text(get(q)),t=text(c);
  if(p==='sohu'&&tx('.status-view-icon')==='草稿')continue;
  const titleSelector={netease:'.article-title,.content-title,.title,td a',xhs:'.note-card__title',douyin:'[class*="creator-work-card__title"],[class*=videoTitle],.title',wechat:'.weui-desktop-mass-appmsg__title',zhihu:'.CreationCardTitle-wrapper a,.CreationCardContent-text',weibo:'[class*="_wbtext_"]',toutiao:'.title,.article-title',baijiahao:'.article-info .title',sohu:'.article-content-info .title a,.article-content-info .title,.article-content-info a',sph:'.post-title',om:'.article-title,.title,h3,td a'}[p];
  const e=get(titleSelector);if(!e)continue;
  const title=(p==='sohu'?tx('.article-content-info .title a')||text(e).replace(tx('.date-common'),''):text(e)).split('\n').filter(x=>!['原创','视频','文章','回答','图文'].includes(x.trim())).join(' ').replace(/\s+/g,' ').trim().slice(0,240);
  if(!title||/^(审核中|未通过|审核失败|编辑|发布|删除|更多|已发布|查看数据|数据详情)$/.test(title))continue;
  if(p==='weibo'&&!all('a[href*="/u/"]',c).some(x=>text(x)===name||x.title===name))continue;
  const tm={netease:'.publish-time,.article-time,.date',xhs:'.note-card__time',douyin:'[class*="publish-"]',toutiao:'.create-time',baijiahao:'.time',zhihu:'.CreationCardTitle-wrapper + *',sohu:'.date-common',weibo:'a[class*="_time_"]',sph:'.post-time'}[p];
  const stamp=p==='wechat'?text(c.closest('.weui-desktop-mass__content')?.querySelector('.weui-desktop-mass__time')):tm?(get(tm)?.title||tx(tm)):'';
  const workText=all('table',c).reduce((v,node)=>v.replace(text(node),''),t);
  const time=date(stamp||workText.replace(text(e),''));
  const link=p==='weibo'?get('a[class*="_time_"]'):e.closest('a')||e.querySelector('a')||get('a[href*="/article/"],a[href*="/video/"],a[href*="/explore/"]');
  let url='';
  if(link?.href)try{
   const u=new URL(link.href);
   const hosts={xhs:['www.xiaohongshu.com','xiaohongshu.com'],douyin:['www.douyin.com','douyin.com'],baijiahao:['baijiahao.baidu.com'],wechat:['mp.weixin.qq.com'],sph:['channels.weixin.qq.com'],toutiao:['toutiao.com','www.toutiao.com','m.toutiao.com'],weibo:['weibo.com','www.weibo.com','m.weibo.com'],zhihu:['www.zhihu.com','zhuanlan.zhihu.com','zhihu.com'],sohu:['sohu.com','www.sohu.com','m.sohu.com'],om:['news.qq.com','new.qq.com'],netease:['www.163.com','m.163.com']};
   if(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&hosts[p]?.includes(u.hostname)&&/^(?:\/(?:a|article|p|question|video|explore|s|status|w)\/|\/\d+\/[a-zA-Z0-9]+|\/s\?id=)/.test(u.pathname+u.search)&&!/edit|manage|preview|token=/i.test(u.href))url=u.href;
  }catch{}
  const other=workText.replace(text(e),'');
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
    const digit='([¥￥]?[\\d,，.]+(?:\\s*[万亿wWkK])?(?:\\s*[人元次篇个条%])?)(?=$|\\s)(?!\\s*[\\d.,，])';
    const re='(?:^|\\s)(?:'+label+')[:：]?\\s*'+digit;
    const m=(p==='toutiao'?all('.count li,.count .count-item',c).map(text).join(' '):other).replace(/(\d)\s+([万亿%])/g,'$1$2').match(new RegExp(re));if(m)put(r,key,m[1])
   }
  }
  if(p==='sohu')for(const [q,k] of [['.status-view-icon','reads'],['.status-comment-icon','commentN']]){const v=get(q)?.nextElementSibling;if(v&&visible(v))put(r,k,text(v))}
  // A table must belong to this work, identify dates and explicitly report daily values.
  const daily={},duplicates=new Set(),today=new Date(Date.now()+28800000).toISOString().slice(0,10);
  const fields={'当日播放量':'playN','当日阅读量':'reads','当日点赞数':'likeN','当日评论数':'commentN','当日收藏数':'saveN','当日分享数':'shareN'};
  for(const table of all('table',c)){
   if(table.closest(selectors[p])!==c||table.closest(foreign)||table.querySelector('table,[colspan],[rowspan]'))continue;
   const heads=all('thead th',table).map(text);
   if(heads[0]!=='日期'||new Set(heads).size!==heads.length)continue;
   for(const tr of all('tbody tr',table).slice(0,91)){
    const cells=all('td',tr).map(text),day=cells[0];
    if(cells.length!==heads.length||!/^20\d\d-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day||day>today||time&&day<time.slice(0,10))continue;
    if(daily[day]||duplicates.has(day)){delete daily[day];duplicates.add(day);continue}
    const row={};
    for(let i=1;i<heads.length;i++){
     const key=Object.hasOwn(fields,heads[i])?fields[heads[i]]:null;
     if(!key||! /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(cells[i]))continue;
     const value=Number(cells[i].replaceAll(',',''));
     if(Number.isSafeInteger(value))row[key]=value;
    }
    if(Object.keys(row).length)daily[day]=row;
   }
  }
  if(Object.keys(daily).length)r.daily=daily;
  if(time||url||Object.keys(r).length>5)rows.push(r)
 }
 let period;
 if(p==='douyin'&&location.pathname==='/creator-micro/data-center/operation'){
  delete stats.fans;
  for(const node of all('[class^=metricCard-]')){
   if(node.closest(excluded)||dated(node)||stale.has(node)||mixed.has(node)||node.querySelector(outdated)||!/^总粉丝量\s/.test(text(node)))continue;
   const value=text(node).replace(/^总粉丝量\s*/,'').split(/\n/)[0].trim();
   put(stats,'fans',value);
   period=text(node.closest('[class*=dashboardCard-]')).match(/\d\d\.\d\d-\d\d\.\d\d/)?.[0];
  }
 }
 for(const item of [stats,...rows])for(const [key,value] of Object.entries(item)){
  if(typeof value==='string'&&/^\d+(?:\.\d+)?[万亿wWkK]$/.test(value)&&!['title','time','url','format'].includes(key))(item.approx??={})[key]=value;
 }
 return {identity,stats,rows,route,period,empty:/暂无作品|还未发表|暂无内容|还未发布作品/.test(body),length:body.length};
}
module.exports={read};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function collect({account,mode,site,limit=100,signal}){
 const p=account.platform,name=(account.loginNickname||account.name)?.trim();
 if(!/^[a-zA-Z0-9_-]{1,80}$/.test(account.id||''))throw Error('账号分区标识无效');
 if(!name)throw Error('请先核对账号昵称');
 const origin=new URL(site[1]).origin;
 const allowed=u=>{try{return site.manualHome?new URL(u).href===site.manualHome:new URL(u).origin===origin}catch{return false}};
 let wc,win,expired=false;
 const cleanup=()=>{if(win&&!win.isDestroyed())win.destroy();};
 const begin=Date.now(),budget=p==='wechat'?195000:p==='sohu'?210000:125000;
 const timer=setTimeout(()=>{expired=true;cleanup()},budget);
 const check=()=>{if(signal?.aborted||expired)throw Error(expired?'采集超时':'已停止')};
 signal?.addEventListener('abort',cleanup,{once:true});
 let loadFailure='';
 const go=async u=>{
  loadFailure='';
  check();if(!allowed(u))throw Error('未找到同一平台的管理入口');
  await Promise.race([new Promise(resolve=>{wc.once('dom-ready',resolve);wc.loadURL(u).catch(e=>{if(e.code!=='ERR_ABORTED')loadFailure=e.code||'unknown'}).then(resolve)}),wait(21000)]);
  check()
 };
 const bounded=async (fn,ms=9000)=>{let id;try{return await Promise.race([fn(),new Promise((_,reject)=>{id=setTimeout(()=>reject(Error('页面读取超时')),ms)})])}finally{clearTimeout(id)}};
 const call=(advance=false)=>bounded(()=>evaluate(advance));
 const evaluate=async(advance=false)=>{
  check();const args={platform:p,name,advance,manualHome:site.manualHome};
  const url=wc.getURL();if(!allowed(url))return {};
  const root=wc.mainFrame,run=(frame,opts)=>frame.executeJavaScript('('+read.toString()+')('+JSON.stringify(opts)+')');
  if(p!=='sph')return run(root,args);
  const sameFrame=f=>allowed(f.url)&&new URL(f.url).pathname==='/micro/content/post/list';
  const frames=(root.framesInSubtree||[]).filter(f=>f!==root&&sameFrame(f));
  if(frames.length>1)return {error:'多个作品列表，无法确认来源'};
  const guard=await run(root,{...args,advance:false});
  if(guard.error||guard.identity!=='ok')return guard;
  if(!frames.length)return advance?run(root,args):guard;
  const frame=frames[0],initial=frame.url;
  const data=await run(frame,{...args,child:true});
  const end=await run(root,{...args,advance:false});
  if(wc.getURL()!==url||initial!==frame.url||end.error||end.identity!=='ok'||data?.identity==='mismatch')return {error:'账号身份变化，停止采集'};
  if(data?.error||advance)return data;
  return {...data,identity:end.identity,stats:end.stats};
 };
 const failed=(ownerReason,message)=>Object.assign(Error(message),{ownerReason});
 const poll=async(test,ms=p==='sohu'?56000:32000)=>{
  const end=Date.now()+ms;let last={},unavailable=false,unknown=false;
  do{
   await wait(700);check();
   let x;try{x=await call()}catch{check();last={};unavailable=true;unknown=false;continue}
   if(x.error)throw Error(x.error);
   if(loadFailure&&!x.length)throw failed('page-unavailable','页面网络连接超时，请稍后重试');
   if(x.identity==='mismatch')throw Error('后台昵称与所选账号不一致，未写入');
   if(!x.length||x.identity!=='ok'){last={};unknown=!!x.length;continue;}
   last=x;if(test(x))return x;
  }while(Date.now()<end);
  if(!last.length&&unknown)throw failed('identity-unknown','页面可见但本人身份未确认，未写入');
  if(!last.length)throw failed('page-unavailable',unavailable?'页面读取超时，未取得可见内容':'后台加载超时，未取得可见内容');
  return last
 };
 try{
  check();
  {
    const {BrowserWindow}=require('electron');
    win=new BrowserWindow({show:false,focusable:false,skipTaskbar:true,width:1420,height:1000,webPreferences:{partition:'persist:acct-'+account.id.replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80),sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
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
    if(x.identity==='mismatch')throw Error('账号身份冲突，未写入');
    const pos=await bounded(()=>wc.mainFrame.executeJavaScript('('+function(){const a=document.querySelector('[class$="-avatar"] [class*="avatar-inner"],[class$="-avatar"]'),r=a?.getBoundingClientRect();return r?.width?[Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]:null}.toString()+')()')).catch(()=>null);
    if(pos){wc.sendInputEvent({type:'mouseMove',x:pos[0],y:pos[1]});await wait(1200);break}
   }while(Date.now()<end)
  }
  let current=await poll(x=>x.identity==='ok'&&(p!=='wechat'||mode==='stats'||x.route)&&(managementFirst?x.rows.length:!!Object.keys(x.stats).length||x.route||p==='sph'||p==='sohu'&&x.rows.length||p==='om'));
  if(current.identity!=='ok')throw Error('未核实后台昵称，请检查登录和账号');
  if(p==='xhs'&&mode==='stats'){
   current=await poll(x=>x.identity==='ok'&&Number(x.stats.fans)>0,16000);
   if(current.identity!=='ok'||current.stats.fans==null||(+current.stats.fans===0&&account.stats?.fans>0))throw failed('fans-missing','粉丝数字尚未加载，保留历史');
  }
  const stats={...current.stats};
  let target=site[2];
  if(p==='weibo'||p==='wechat'||p==='netease')target=current.route;
  const needsTarget=mode==='works'||['weibo','zhihu','douyin','xhs','toutiao'].includes(p);
  if(needsTarget&&start!==target){
   if(!target&&mode==='works')throw Error('未找到本人作品入口，请检查登录');
   if(target){
    // Every visited page must pass its own identity check, including optional panels.
    await go(target);current=await poll(x=>x.rows.length||x.empty||mode==='stats'&&p!=='xhs'&&Number(x.stats.works)>0);if(p==='xhs'&&mode==='stats'&&!(current.empty&&current.stats.works==='0')&&(!current.rows.length||!(Number(current.stats.works)>=current.rows.length)))throw failed('works-missing','笔记总数仍在加载');if(p==='xhs'&&mode==='stats'){if(current.stats.works!=null)stats.works=current.stats.works}else for(const [key,value] of Object.entries(current.stats))if(key!=='approx'&&stats[key]==null){stats[key]=value;if(current.stats.approx?.[key])(stats.approx??={})[key]=current.stats.approx[key]}
   }
  }else if(mode==='works'&&!current.rows.length)current=await poll(x=>x.rows.length||x.empty);
  if(mode==='stats'){
    if(p==='douyin'){
      await go(origin+'/creator-micro/data-center/operation');const panel=await poll(x=>x.stats?.fans!=null,19000);
        if(panel.identity==='ok'&&panel.stats?.fans!=null&&(!panel.stats.approx?.fans||stats.fans==null)){stats.fans=panel.stats.fans;if(stats.approx)delete stats.approx.fans;if(panel.stats.approx?.fans)(stats.approx??={}).fans=stats.fans;stats.fanPeriod=panel.period}
    }
    if(!Object.keys(stats).some(k=>k!=='reportedNet30'&&k!=='approx'))throw failed('missing','已核对昵称，未读到明确标注的累计指标');
    return stats
  }
  const rows=new Map();let rounds=0,reason='达到翻页上限',stalled=0;
  for(;rounds<60;rounds++){
    check();if(current.error)throw Error(current.error);
    if(current.identity!=='ok')throw Error('账号身份未核实，停止采集');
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
    if(stalled&&['xhs','douyin'].includes(p)&&Number(current.stats?.works)>rows.size){const back=await call('back');if(back?.error)throw Error(back.error);if(typeof back!=='string')throw Error('翻页身份无法确认，未写入');await wait(540)}
    const move=await call(true);
    if(move?.error)throw Error(move.error);
    if(typeof move!=='string')throw Error('翻页身份无法确认，未写入');
    const priorCount=p==='wechat'?Math.min(limit,account.works?.length||0):0;
    const missing=Number(current.stats?.works)>rows.size||priorCount>rows.size;
    if(move==='end'&&stalled&&!missing){reason='当前可见列表已读完';break}
    await wait(move==='page'?1950:1200);
    try{current=await poll(x=>x.empty||x.rows.length&&(!missing&&move==='end'||x.rows.some(r=>!rows.has(r.url||r.title+'|'+r.time))),missing&&p==='wechat'?12000:missing?7600:4200)}catch(e){if(!e.ownerReason&&rows.size&&/超时|未进入账号后台/.test(e.message)){reason='翻页中断，已保留前页';break}throw e}
  }
  if(!rows.size)throw Error('本人后台未取得作品，保留原数据');
  const out=[...rows.values()].slice(0,limit);out.coverage={rounds:Math.min(60,rounds+1),limit,reason,expected:Number(current.stats?.works)||undefined};
  if(['xhs','baijiahao'].includes(p)&&Date.now()-begin<90000){
   const {detail,merge}=require('./detail-metrics')
   const route=p==='xhs'?'/statistics/data-analysis':'/builder/rc/analysiscontent/single'
   try{
    await go(origin+route)
    let verified=false
    for(let i=0;i<16&&Date.now()-begin<118000;i++){
     await wait(1100);check()
     const here=wc.getURL();
     if(!allowed(here)||new URL(here).pathname.replace(/\/$/,'')!==route)throw Error('分析页地址变化，未写入');
     const result=await bounded(()=>wc.mainFrame.executeJavaScript('('+detail.toString()+')('+JSON.stringify(p)+','+JSON.stringify(name)+')'))
     check();
     if(wc.getURL()!==here||wc.isLoadingMainFrame?.())throw Error('分析页已切换，未写入');
     if(result.gate)throw Error('分析页需登录或验证，未写入');
     if(result.conflict)throw Error('分析页账号身份冲突，未写入');
     if(!result.who){if(i===15)throw Error('分析页身份未确认，未写入');continue;}
     if(result.who!==name)throw Error('分析页昵称不符，未写入')
     verified=true;
     if(!result.data?.length){out.coverage.note='本人分析页未取得可归属的明细';continue}
     delete out.coverage.note;
     out.coverage.details=merge(out,result.data,p==='xhs'?'小红书内容分析':'百家号单篇数据')
     out.coverage.detailRows=result.data.length
     break
    }
    if(!verified)throw Error('分析页身份未确认，未写入');
   }catch(e){check();if(/未写入/.test(e.message))throw e;throw Error('分析页未能核实，未写入')}
  }

  check();
  return out
 }catch(e){
  check();
  if(/^[一-龥][^:/\\]{0,75}$/.test(e.message))throw e;
  throw Error(/running|profile/i.test(e.message)?'账号窗口占用中':'页面连接中断，请稍后重试')
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cleanup);if(win&&!win.isDestroyed())win.destroy();}
}
module.exports.collect=collect;
