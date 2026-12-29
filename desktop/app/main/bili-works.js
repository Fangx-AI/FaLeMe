'use strict';

// Serialized by the caller. Only rendered management cards are evidence of a work.
// A next click is a request; the caller must verify that the page actually changed.
function readWorks(action) {
 const advance=action==='next';
 const fail=error=>advance?{advanced:false}:{rows:[],error};
 const ink = el => ![getComputedStyle(el).color,getComputedStyle(el).webkitTextFillColor].some(c=>c==='rgba(0, 0, 0, 0)'||c.startsWith('rgba(')&&c.endsWith(', 0)'));
 const visible=e=>!e.closest('[aria-hidden="true"],[data-owner="other"],[hidden]')&&ink(e)&&e.getClientRects().length>0 && (e.checkVisibility ?
   e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) :
   getComputedStyle(e).visibility==='visible' && getComputedStyle(e).opacity!=='0');
 const all=(root,q)=>Array.from(root.querySelectorAll(q)).filter(visible);
 const text=e=>(e?.innerText||'').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/\s+/g,' ').trim();
 const pick=(root,q)=>all(root,q)[0];
 const body=document.body;
 if(!body)return fail('稿件管理页未加载');
 const page=new URL(location.href);
 if(page.hostname==='passport.bilibili.com'||/\/(?:login|signin)(?:\/|$)/i.test(page.pathname))
   return fail('登录已失效，请重新登录哔哩哔哩');
 if(page.origin!=='https://member.bilibili.com'||!/^\/platform\/upload-manager\/article\/?$/.test(page.pathname))
   return fail('未进入哔哩哔哩视频稿件管理页');

 const cardQ='.article-card,.video-card,.archive-card,.archive-item,.video-item,.article-item';
 const titleQ='.meta-title,.video-title,.article-title,.archive-title,.title,h3';
 const pagerQ='.bcc-pagination,.pagination,.el-pagination,[role="navigation"][aria-label*="分页"],nav[aria-label*="分页"]';
 // Ignore unrelated lists and popovers, including pagers that belong to those lists.
 const outside='aside,dialog,[role="dialog"],.bcc-popover,.ui-modal,.select-box,.dropdown-menu,'+
   '[class*="recommend" i],[class*="ranking" i],.rank,[class*="rank-"],[class*="promo" i],'+
   '[class*="banner" i],[class*="advert" i],.ad,.ads,.hot-list,.summary,.overview,.carousel';
 const relevant=e=>!e.closest(outside);
 const find=(root,q)=>all(root,q).filter(relevant);
 const cards=find(body,cardQ);
 // A video title such as “请先登录” must not turn into a login alert.
 let screen=body.innerText||'';
 for(const card of cards)screen=screen.replace(card.innerText,' ');
 screen=screen.replace(/[ \t]+/g,' ');
 if(/切换中|正在切换账号|安全验证|请完成验证|请进行身份验证|滑块验证|拖动滑块|访问(?:过于频繁|受限)|请求过于频繁|验证后继续|人机验证/.test(screen) ||
    pick(body,'.geetest_panel,.geetest_panel_box,iframe[title*="验证"]'))return fail('平台要求安全验证');
 if(/扫码登录|扫描二维码登录|请(?:先|重新)?登录|登录(?:后查看|已?失效|已?过期|状态已?失效)|账号登录|密码登录|未登录|(?:^|\n)\s*登录\s*(?:\n|$)/.test(screen))
   return fail('登录已失效，请重新登录哔哩哔哩');
 if(/网络(?:异常|错误|开小差)|系统(?:繁忙|错误|异常)|服务(?:器)?(?:异常|错误)|加载失败|请求失败|获取失败|页面不存在|出错了|暂无权限|无权访问|\b(?:403 Forbidden|404 Not Found|50[0234] [A-Z])/i.test(screen))
   return fail('哔哩哔哩稿件页加载失败');
 if(pick(body,'[aria-modal="true"],.bcc-dialog,.ui-modal,[aria-busy="true"]')||/正在加载|加载中[.…。]*/.test(screen))
   return fail('稿件管理页尚未就绪');
 const active=find(body,'[role="tab"][aria-selected="true"],.tabs .active,.tab-item.active,.article-header .selected');
 if(active.some(e=>/^(?:专栏|图文|音频|视频播客|互动视频草稿|草稿箱|合集|动态)(?:管理|稿件|\s|\(|（|$)/.test(text(e))))
   return fail('当前不是视频稿件列表');
 const root=find(body,'.cc-article-wrp.is-article,.cc-article-wrp,.upload-manage,.video-manage,.archive-manage')[0] ||
   find(body,'main,[role="main"]')[0] || body;
 const isManager=!!find(root,'.article-list_wrap,.article-card .meta-wrp,.article-header')[0] ||
   root.matches('.cc-article-wrp.is-article,.upload-manage') || /稿件管理|视频管理|视频稿件/.test(screen);
 if(!isManager)return fail('未确认视频稿件管理页');
 const listQ='.article-list_wrap,.article-list,.archive-list,.video-list,.manuscript-list,.work-list';
 const lists=find(root,listQ);
 function listingSection(e){
   for(let n=e;n&&n!==root;n=n.parentElement){
     const heading=pick(n,':scope > :is(h1,h2,h3,.section-title,.list-title,.header,.label)');
     if(heading&&/推荐|排行|推广|热门榜|广告|热榜|总览/.test(text(heading))&&!(n===e&&heading.matches(titleQ)))return false;
   }
   return true;
 }
 const own=cards.filter(e=>{
   if(!root.contains(e)||e.parentElement.closest(cardQ))return false;
   if(lists.length&&!e.closest(listQ))return false;
   if(!e.matches('.article-card,.archive-card,.archive-item,.article-item')&&!e.closest(listQ))return false;
   return listingSection(e);
 });
 const counts=new Set();
 for(const el of find(root,'.article-header,.article-header *,[role="tab"],.tabs > *,.total,.bcc-pagination-total,'+pagerQ+',h1,h2')){
   if(el.closest(cardQ))continue;
   const m=text(el).replace(/[,，\s]/g,'').match(/^(?:(?:全部(?:视频|稿件|投稿)?|视频稿件|稿件管理|视频管理)[(（:：]?(\d+)[)）]?|共(\d+)(?:条|个|篇)(?:稿件|视频|记录)?)$/);
   if(m)counts.add(Number(m[1]||m[2]));
 }
 const expected=counts.size===1?[...counts][0]:undefined;
 if(!own.length){
   if(advance)return {advanced:false};
   const empty=/^(?:暂无(?:视频)?(?:稿件|投稿|视频|作品)|(?:你|您)?还没有(?:发布|上传|投稿)?(?:任何)?(?:视频|稿件|作品|投稿)|尚未投稿|暂无数据)(?:哦|呢|啦|[~～！!。])*$/;
   const blank=find(root,'.empty,.empty-state,.empty-text,.bcc-empty,[class*="empty"] *,p,span,div')
     .some(e=>!e.closest(cardQ)&&empty.test(text(e))&&(e.closest(listQ+',.cc-article-wrp,.upload-manage')||/稿件|投稿|视频/.test(text(e))));
   const filtered=active.some(e=>/^(?:审核|进行中|已通过|已发布|已退回|未通过|已锁定|仅自己可见)/.test(text(e)));
   // A local empty state says nothing about the account total on another page.
   const pageNumbers=[...page.searchParams].filter(([k])=>/^(?:p|pn|page|pageNo|pageNum|currentPage)$/i.test(k)).map(([,v])=>v);
   for(const pager of find(root,pagerQ)){
     for(const current of find(pager,'[aria-current="page"],.selected,.active,.is-active')){
       if(/^\d+$/.test(text(current)))pageNumbers.push(text(current));
     }
   }
   if(blank&&expected===0&&pageNumbers.every(v=>v==='1')&&!filtered&&!/搜索结果|未找到|没有符合|筛选结果/.test(screen))
     return {rows:[],empty:true,expected:0,hasNext:false};
   return fail('未识别视频稿件列表');
 }

 function videoUrl(link) {
   try {
     const u=new URL(link.getAttribute('href'),page);
     if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.port||
        !/^(?:(?:www|m)\.)?bilibili\.com$/.test(u.hostname))return '';
     const id=u.pathname.match(/^\/(?:zh-Hans\/)?video\/(BV[A-Za-z0-9]{10}|av[1-9]\d{0,17})\/?$/)?.[1];
     if(id)return 'https://www.bilibili.com/video/'+id;
   }catch{}
   return '';
 }
 function date(s){
   const pad=v=>String(v).padStart(2,'0');
   const m=s.match(/(?:^|\D)(20\d{2})[年.\/-](\d{1,2})[月.\/-](\d{1,2})日?(?!\d)(?:[ T]*(\d{1,2}):(\d\d)(?::(\d\d))?)?/);
   const rel=s.match(/(今天|昨天|前天)\s*(?:(\d{1,2}):(\d\d))?/);
   if(!m&&!rel)return '';
   const day=m?m[1]+'-'+pad(m[2])+'-'+pad(m[3]):new Date(Date.now()+28800000-86400000*['今天','昨天','前天'].indexOf(rel[1])).toISOString().slice(0,10);
   const d=new Date(day+'T00:00:00Z');
   if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==day)return '';
   const [h,min,sec]=m?m.slice(4):rel.slice(2);
   return day+(h&&+h<24&&+min<60&&!(+sec>=60)?' '+pad(h)+':'+min:'');
 }

 // Require a label on each value. Nothing depends on icon order or the number of counters.
 const labels={
   playN:'播放量|播放数|播放次数|播放|观看量|观看次数|观看',
   likeN:'点赞数|点赞量|点赞|获赞数|获赞|赞', commentN:'评论数|评论量|评论|回复数',
   saveN:'收藏数|收藏量|收藏', shareN:'分享数|分享量|分享|转发数|转发量|转发',
   bullet:'弹幕数|弹幕量|弹幕', coin:'投币数|投币量|投币|硬币数|硬币'
 };
 const names=new Map(Object.entries(labels).flatMap(([k,v])=>v.split('|').map(s=>[s,k])));
 const icons={play:'playN',view:'playN',bofang:'playN',like:'likeN',dianzan:'likeN',zan:'likeN',
   comment:'commentN',reply:'commentN',pinglun:'commentN',favorite:'saveN',fav:'saveN',collect:'saveN',shoucang:'saveN',
   share:'shareN',fenxiang:'shareN',danmu:'bullet',danmaku:'bullet',danmakus:'bullet',coin:'coin',toubi:'coin'};
 const label='('+[...names.keys()].join('|')+')';
 const value='((?:\\d{1,3}(?:[,，]\\d{3})+|\\d+)(?:\\.\\d+)?\\s*[万亿wWkK]?)';
 const classifier='\\s*([次枚个条]?)';
 const forward=new RegExp('^'+label+'\\s*[:：]?\\s*'+value+classifier+'$');
 const reverse=new RegExp('^'+value+classifier+'\\s*'+label+'$');
 const bare=new RegExp('^'+value+classifier+'$');
 const allowed={playN:'次',likeN:'次个',commentN:'次条个',saveN:'次个',shareN:'次',bullet:'条个',coin:'枚次个'};
 // A parent wrapping another card cannot supply a combined title, date or counter.
 const fields=(card,q)=>find(card,q).filter(el=>el.closest(cardQ)===card&&!el.querySelector(cardQ));
 // The scale can be a sibling of the numeric cell, including a plain text node.
 function counterText(el,card){
   const s=text(el);
   if(!/\d$/.test(s))return s;
   for(let part=el;part.parentElement!==card;part=part.parentElement){
     for(let n=part.nextSibling;n;n=n.nextSibling){
       const unit=n.nodeType===3?n.nodeValue.trim():n.nodeType===1&&visible(n)?text(n):'';
       if(!unit)continue;
       if(n.nodeType===1&&(!relevant(n)||n.closest(cardQ)!==card))return s;
       if(/^(?:[万亿wWkK]\s*)?[次枚个条%％]?$/.test(unit))return s+unit;
       return s;
     }
     if(text(part.parentElement)!==s)break;
   }
   return s;
 }
 function metrics(card,row){
   const found=new Map();
   function record(k,raw,suffix){
     if(!k||!raw||!allowed[k].includes(suffix))return;
     const v=raw.replace(/[,，\s]/g,'');
     const unit=v.match(/[万亿wWkK]$/)?.[0];
     if(!unit&&v.includes('.'))return;
     // Shift the decimal exactly. Fractional counts must never round into a measured zero.
     const scale=unit?({万:4,亿:8,w:4,W:4,k:3,K:3}[unit]):0;
     const [whole,fraction='']=(unit?v.slice(0,-1):v).split('.');
     if(/[1-9]/.test(fraction.slice(scale)))return;
     const n=Number(whole+fraction.slice(0,scale).padEnd(scale,'0'));
     if(!Number.isSafeInteger(n)||n>1e14)return;
     if(found.has(k)&&found.get(k)?.n!==n){found.set(k,null);return}
     found.set(k,{n,approx:unit?v:undefined});
   }
   function pair(s){
     const m=s.match(forward);
     if(m){record(names.get(m[1]),m[2],m[3]);return true}
     const r=s.match(reverse);
     if(r){record(names.get(r[3]),r[1],r[2]);return true}
     return false;
   }
   const stats='.view-stat,.meta-footer,.stats,.statistics,.video-stat,.stat-list,.metrics,.stat-item,.icon-text,.data-item';
   const ignore=titleQ+',.desc,.description,.meta-status,.more-btn,.bili-btn,.actions,.total,.date,.time,button';
   for(const el of fields(card,stats+',.view-stat *,.stats *,.statistics *,.metrics *,.meta-footer *,.video-stat *,.stat-list *')){
     // Never join adjacent counters, hidden values or promotional text through a parent.
     if(el.closest(ignore)||el.querySelector(ignore+','+outside))continue;
     const counters=el.querySelectorAll(stats);
     if(counters.length>1||counters.length&&(!counters[0].matches('.icon-text')||!el.matches('[title],[aria-label]')&&!el.querySelector('i,svg,img')))continue;
     const children=[...el.children];
     if([...el.querySelectorAll('*')].some(child=>!visible(child)))continue;
     if(children.filter(child=>/\d/.test(text(child))).length>1)continue;
     const s=counterText(el,card);
     if(!s||s.length>180)continue;
     if(pair(s))continue;
     const m=s.match(bare);
     if(m){
       const keys=new Set();
       for(const icon of [el,...find(el,'i,svg,img,[title],[aria-label],.bcc-iconfont,[class*="icon"]')]){
         for(const attr of ['aria-label','title','alt']){
           const desc=icon.getAttribute(attr)?.trim();
           if(names.has(desc))keys.add(names.get(desc));
         }
         for(const token of icon.classList){
           const key=token.toLowerCase().match(/^(?:(?:bcc|bili)-)?(?:icon[-_])?([a-z]+)(?:[-_](?:icon|count|num|fill|line))?$/)?.[1];
           if(Object.hasOwn(icons,key))keys.add(icons[key]);
         }
       }
       if(keys.size===1)record([...keys][0],m[1],m[2]);
       continue;
     }
     // Text-only counters separated by whitespace or vertical dividers.
     if(el.matches(stats)&&!find(el,'.icon-text,.stat-item,.data-item').length){
       for(const part of s.split(/\s*[|｜·]\s*|\s+(?=(?:播放|观看|点赞|评论|弹幕|投币|收藏|分享|转发))/))
         pair(part.trim());
     }
   }
   for(const [key,v] of found)if(v){
     row[key]=v.n;
     if(v.approx)(row.approx??={})[key]=v.approx;
   }
 }

 const rows=[],seen=new Set();
 for(const card of own){
   const first=q=>fields(card,q)[0];
   const name=first('.meta-title .name,.meta-title .ellipsis')||first(titleQ)||first('a[href*="/video/"]');
   const title=text(name);
   if(!title||/^(?:编辑|删除|更多|查看数据|查看视频|数据详情|立即推广|草稿)$/.test(title))continue;
   if(card.matches('.article-card')&&!first('.meta-wrp,.meta-middle,.meta-title,.view-stat,.cover-wrp,.meta-footer'))continue;
   const titleLink=name.closest('a[href]')||pick(name,'a[href]');
   if(titleLink&&!videoUrl(titleLink)&&!['','#','javascript:void(0)','javascript:;'].includes(titleLink.getAttribute('href')))continue;
   const links=fields(card,'a[href]').filter(a=>!a.closest('.desc,.description,.actions'));
   const urls=[...new Set(links.map(videoUrl).filter(Boolean))];
   if(urls.length>1||(!urls.length&&links.some(a=>a.getAttribute('href').includes('/video/'))))continue;
   const url=urls[0]||'';
   const meta=card.querySelector(cardQ+','+outside)?'':text(card).replace(title,' ');
   const stamp=first('time,.publish-time,.pub-time,.pubdate,.date,.time,.ctime,.create-time');
   const time=date(text(stamp))||date(text(first('.meta-middle')))||date(meta);
   if(!url&&(!time||!card.matches('.article-card')||!first('.meta-wrp,.meta-middle,.view-stat,.cover-wrp')))continue;
   const id=url||title+'\n'+time;
   if(seen.has(id))continue;
   seen.add(id);
   const status=fields(card,'.status,.meta-status,.status-tag,.only-self-tag,.article-only-self-tag,.visibility,.state').map(text).join(' ')||meta;
   const visibility=/仅自己|仅我|自见|不可见|未公开|私密|审核中|待审核|未通过|退回|已锁定|已撤回|转码中|定时发布|待发布|已下架|已删除|草稿/.test(status)?
     'restricted':/已公开|公开可见|所有人可见|^公开$/.test(status)?'public':'unknown';
   const row={title,url,time,visibility,format:'视频'};
   if(!advance)metrics(card,row);
   rows.push(row);
 }
 if(!rows.length)return fail('未识别有效视频稿件');

 function enabledNext(el){
   if(!listingSection(el))return false;
   const style=getComputedStyle(el);
   if(el.closest(cardQ+',form,[inert],[hidden],[aria-hidden="true"],[disabled],[aria-disabled="true"],[class*="disabled" i]')||
      el.matches(':disabled,[download],[form]')||style.pointerEvents==='none'||style.cursor==='not-allowed')return false;
   if(el.querySelector('button,[role="button"],a[href],input,[form]'))return false;
   const hints=[text(el),el.getAttribute('title'),el.getAttribute('aria-label')].filter(Boolean);
   const bcc=el.matches('.bcc-pagination-item.bcc-pagination-next');
   if(!bcc&&(!el.closest(pagerQ)||!hints.some(s=>/^(?:下一页|下页|下一頁|next(?: page)?)$/i.test(s))))return false;
   if(hints.some(s=>!/^(?:下一页|下页|下一頁|next(?: page)?|[>›»→])$/i.test(s.trim())))return false;
   const link=el.closest('a[href]');
   if(link){
     try{
       const target=new URL(link.getAttribute('href'),page);
       if(target.origin!==page.origin||target.pathname!==page.pathname||target.username||target.password||
          target.hash||link.target&&link.target!=='_self'||link.hasAttribute('download'))return false;
       const match=target.search.match(/^\?(page|pn|p)=(\d+)$/);
       if(!match||Number(match[2])!==Number(page.searchParams.get(match[1])||1)+1)return false;
     }catch{return false}
   }
   return !el.querySelector('[disabled],[aria-disabled="true"],[class*="disabled" i]');
 }
 const candidates=find(root,'.bcc-pagination-item.bcc-pagination-next,'+
   pagerQ.split(',').map(q=>q+' :is(button,a,[role="button"],li.next,.btn-next)').join(',')).filter(enabledNext);
 const next=candidates.filter(e=>!candidates.some(child=>e!==child&&e.contains(child)));
 const hasNext=next.length===1;
 if(advance){
   if(hasNext)next[0].click();
   return {advanced:hasNext};
 }
 return {rows,...(expected!=null&&expected>=rows.length?{expected}:{}),hasNext};
}

module.exports={readWorks};
