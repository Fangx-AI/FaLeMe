'use strict';
const indexes=[
 ...['douyin','xhs'].map(site=>[site,'AI 情报站','https://lab.ytdeepsea.com/radar/','digest']),
 ['douyin','AI 周报 · Vol.24','https://damien-wang.com/notes/weekly-24','weekly'],
 ['douyin','AI 周报 · Vol.10','https://damien-wang.com/notes/weekly-10','weekly'],
 ['douyin','CinePrompt · 公开拆解','https://vegaseek.com/20260829-cineprompt-laper-script/','review'],
 ['xhs','WaytoAGI · AI 工具','https://www.waytoagi.com/qa/97189','qa']
];
const samples=['AwWjqoXn5','A523fBxLQ','AA6fqzTkO','AbxoSWedA'].map(x=>'https://weixin.qq.com/sph/'+x);
function canonical(site,input,profile=false){
 let u;try{u=new URL(input)}catch{return ''}
 if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
 const path=u.pathname.replace(/\/$/,'');
 if(site==='sph'&&u.hostname==='weixin.qq.com'&&/^\/sph\/[a-zA-Z0-9_-]{6,64}$/.test(path))return u.origin+path;
 if(site==='douyin'&&/^(?:www\.)?douyin\.com$/.test(u.hostname)){
  if(profile&&/^\/user\/[\w-]{6,150}$/.test(path))return 'https://www.douyin.com'+path;
  if(!profile&&/^\/(video|note)\/\d{12,22}$/.test(path))return 'https://www.douyin.com'+path;
 }
 if(site==='xhs'&&/^(?:www\.)?xiaohongshu\.com$/.test(u.hostname)){
  if(profile&&/^\/user\/profile\/[a-f0-9]{24}$/i.test(path))return 'https://www.xiaohongshu.com'+path;
  const m=path.match(/^\/(?:explore|discovery\/item|search_result|user\/profile\/[a-f0-9]{24})\/([a-f0-9]{24})$/i);
  if(!profile&&m)return 'https://www.xiaohongshu.com/explore/'+m[1];
 }
 return ''
}
// Only material visibly rendered in the page is eligible. No cookies or page state exported.
function inspect(site,mode,target){
 const text=e=>e?.innerText?.trim()||'',body=text(document.body),head=(document.title+'\n'+body.slice(0,640)).trim();
 const all=(sel,root=document)=>Array.from(root.querySelectorAll(sel)).filter(n=>n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden');
 const pick=(el,s)=>text(all(s,el)[0]);
 if(/验证码中间页|安全限制|当前网络存在风险|请完成验证|验证后继续|访问受限|安全验证|拖动滑块|操作频繁|访问过于频繁/.test(head)||all('iframe[src*="captcha"],[id*="captcha_container"]').length)return {error:'平台要求验证或限制访问，已停止该平台的读取'};
 if(/\/(login|passport|signin|website-login)([/.]|$)/.test(location.pathname)||/扫码登录|登录后查看|登录后搜索|请先登录|验证码登录/.test(head))return {error:'公开网页需要登录，请在对标页打开平台并自行确认'};
 if(/此内容暂时无法播放|笔记暂时无法浏览|作品已删除|该用户不存在|内容已失效/.test(head))return {error:'作品不可查看或分享链接已失效'};
 const rows=[];
 function put(row,k,t,src){
  const x=String(t||'').replace(/\s/g,'');
  if(!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?[万亿wWkK]?$/.test(x))return;
  row[k]=x;(row.evidence??={})[k]=src;
  if(/[万亿wWkK]/.test(x))(row.approx??={})[k]=x;
 }

 if(mode==='digest'){
  const issue=body.match(/LATEST\s*·\s*(20\d\d\.\d\d\.\d\d)/i)?.[1]?.replaceAll('.','-');
  if(!issue)return {error:'来源未标明日期，无法确认榜期'};
  for(const a of all('.sample .s-body a.s-title[href]')){
   const meta=text(a.closest('.s-body')).split('\n').pop().split(/\s*·\s*/);
   if(meta[1]!==({douyin:'抖音',xhs:'小红书'})[site]||!meta[0])continue;
   const row={url:a.href,title:text(a),author:meta[0],issue,format:a.pathname.startsWith('/video/')?'视频':'笔记'};
   if(/赞$/.test(meta[2]))put(row,'likeN',meta[2].replace(/赞$/,''),'AI 情报站公开精选');
   rows.push(row)
  }
  if(!rows.length)return {error:'本期暂无该平台作品'};
  return {rows}
 }
 if(mode==='weekly'||mode==='qa'){
  for(const a of all('a[href]')){
   if(mode==='weekly'&&!/^\/(video|note)\/\d+$/.test(a.pathname))continue;
   if(mode==='qa'&&!/^\/explore\/[a-f0-9]{24}$/i.test(a.pathname))continue;
   const block=a.parentElement;
   const title=mode==='qa'?text(a).replace(/-小红书$/,''):text(block.previousElementSibling).replace(/^\d+[.、]\s*/,'');
   if(!title||title.length>260||/^https?:|douyin\.com|Open on Douyin|^#/.test(title))continue;
   if(mode==='weekly'&&(!['FIGURE','P'].includes(block.tagName)||!/^\d+[.、]/.test(text(block.previousElementSibling))))continue;
   const item={title,url:a.href};
   if(mode==='qa'&&block.querySelectorAll('a').length===1){
    put(item,'likeN',text(block).match(/点赞\s*([\d,.]+\s*万?)/)?.[1],'WaytoAGI 引述的历史点赞，日期未披露');
   }
   rows.push(item);
  }
 }else if(mode==='review'){
  const header=body.slice(0,800),m=header.match(/生成日期\s*(\d{4}-\d\d-\d\d).*?作品ID\s*(\d{16,22}).*?作者\s*([^\s（]+)/);
  const name=header.match(/《([^》]+)》/);
  if(m&&name){
   const item={title:name[1],url:'https://www.douyin.com/video/'+m[2],author:m[3],time:header.match(/发布\s*(\d{4}-\d\d-\d\d)/)?.[1]||''};
   for(const [key,label] of Object.entries({likeN:'点赞',saveN:'收藏',shareN:'转发',commentN:'评论'})){
    put(item,key,body.split('数据总览')[1]?.slice(0,390).match(new RegExp('(?:^|\\n)\\s*([\\d,]+)\\s*'+label+'(?:\\s|$)'))?.[1],m[1]+' 公开报告引用，非实时');
   }
   rows.push(item)
  }
 }else if(site==='sph'){
  const el=all('.page-feed')[0];if(!el)return {rows};
  const title=pick(el,'.feed-desc-wrap'),author=pick(el,'.author-name');
  if(title&&author){
   const item={title,author,url:target,time:pick(el,'.feed-create-time-wrap').match(/20\d\d年\d{1,2}月\d{1,2}日/)?.[0]||''};
   for(const op of all('.operate-item',el)){
    const key={thumb:'likeN',share:'shareN',heart:'heart',bubble:'commentN'}[op.querySelector('i')?.className?.match(/:(thumb|share|heart|bubble)-/)?.[1]];
    if(key)put(item,key,pick(op,'.operate-item-text'),'视频号分享页 · '+({likeN:'拇指',shareN:'分享',heart:'爱心',commentN:'评论'})[key]+'图标');
   }
   rows.push(item)
  }
 }else{
  const dy=site==='douyin',isProfile=mode==='profile';
  const profile=dy?'/user/':'/user/profile/';
  const anchor=dy?'a[href*="/video/"],a[href*="/note/"]':'a[href*="/explore/"],a[href*="/search_result/"],a[href*="/user/profile/"]';
  const parent=dy?'[data-e2e="search-card-video"],[data-e2e="user-post-list"] li,[data-e2e="user-post-list"] > div > div,li[class*="video"],[class*="video-card"]':'.note-item,[class*="note-card"],[class*="noteItem"]';
  const nick=pick(document,dy?'[data-e2e="user-info"] h1,[data-e2e="user-name"] h1,h1':'[class*="user-info"] .user-name,.user-name-box .user-name');
  for(const a of all(anchor)){
   const el=a.closest(parent)||a;if(!text(el)&&!a.title)continue;
   if(isProfile&&!el.closest(dy?'[data-e2e="user-post-list"],[data-e2e="user-post-container"]':'.feeds-tab-container,.user-page,.user-notes,.feeds-container,.note-list'))continue;
   const authorLink=all('a[href*="'+profile+'"]',el).find(l=>l!==a&&l.pathname.split('/').length===(dy?3:4));
   if(isProfile&&authorLink&&authorLink.pathname.replace(/\/$/,'')!==new URL(target).pathname.replace(/\/$/,''))continue;
   const author=(pick(el,'.author .name,.author-wrapper .name,[data-e2e="video-author"],.author-name')||text(authorLink)|| (isProfile?nick:'')).split('\n')[0].replace(/^@/,'');
   const title=(pick(el,'.title,.note-title,[data-e2e="video-desc"],[data-e2e="search-card-desc"],[class*="video-title"],[class*="videoTitle"],h3')||a.title||a.querySelector('img[alt]')?.alt||text(a).split('\n').find(x=>x.length>3&&!/^(@|\d{1,2}:|\d+(\.\d+)?万?$)/.test(x))||'').trim();
   if(!title||title===author||!author)continue;
   const item={title,url:a.href,author,dateText:pick(el,'time,.date,[data-e2e="video-publish-time"],.video-time').slice(0,30),profile:authorLink?.href||(isProfile?target:''),time:pick(el,'time,.date,[data-e2e="video-publish-time"]').match(/20\d\d[-./年]\d{1,2}[-./月]\d{1,2}日?/)?.[0]||''};
   for(const [k,sel] of Object.entries({likeN:'.like-wrapper .count,.like-count,[data-e2e="video-like-count"],[data-e2e="like-count"]',playN:'.play-count,[data-e2e="video-play-count"]',commentN:'.comment-count,[data-e2e="video-comment-count"]',saveN:'.collect-count,[data-e2e="video-collect-count"]',shareN:'.share-count,[data-e2e="video-share-count"]'})){
    put(item,k,pick(el,sel),'公开作品卡片');
   }
   // Read explicitly labelled counts only. Do not infer playback from an unlabeled icon.
   for(const node of all('[aria-label],[title],.interaction-count',el)){
    const label=node.getAttribute('aria-label')||node.title||text(node);
    const match=label.trim().match(/^(播放|点赞|收藏|评论|分享|转发)(?:量|数)?[：:\s]*([\d,.]+[万亿WwKk]?)?$/);
    if(!match)continue;
    const key={播放:'playN',点赞:'likeN',收藏:'saveN',评论:'commentN',分享:'shareN',转发:'shareN'}[match[1]];
    if(item[key]==null)put(item,key,match[2]||text(node),'公开卡片 · '+match[1]);
   }
   rows.push(item);
  }
 }
 return {rows}
}
module.exports={inspect,canonical,indexes,samples};

