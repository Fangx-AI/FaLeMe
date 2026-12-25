'use strict';
// Only the official, visible comments tab. Never read private conversations.
function readPage({p,name,mode,me,face,find}){
 const all=(s,e=document)=>[...e.querySelectorAll(s)].filter(x=>x.getClientRects().length&&getComputedStyle(x).visibility!=='hidden');
 const txt=e=>e?.innerText?.trim()||'';
 const pick=(s,e)=>txt(all(s,e)[0]);
 const body=txt(document.body);
 if(!body)return;
 if(/扫码登录|请先登录|验证码登录|请完成安全验证|拖动滑块|安全验证中/.test(body)||all('[class*="captcha"],iframe[src*=captcha]').length)return {error:'请在多开面板完成登录或验证'};
 const wrong={error:'登录账号与所选账号不一致，请先核对'};
 const who=sel=>{const a=all(sel).map(txt).filter(Boolean);return a.length===1?a[0].replace(/^@/,''):''};
 const portrait=()=>{const imgs=all('[class*="avatar-wrapper-"] [class^="avatar-"]');if(imgs.length!==1)return '';
  try{const url=new URL(getComputedStyle(imgs[0]).backgroundImage.split('"')[1]);return /(^|\.)douyinpic\.com$/i.test(url.hostname)&&!url.pathname.includes('default')?url.pathname.split('~')[0]:''}catch{return ''}};
 if(mode==='identity'){
  const id=who(p==='xhs'?'.user-nickname .user-name':p==='toutiao'?'.auth-avator-name':'.creator-home-redesign [class^="header-"] [class^="left-"] [class^="name-"]');
  if(!id)return;
  if(id!==name)return wrong;
  if(p==='douyin'&&!portrait())return;
  return {ok:true,face:p==='douyin'?portrait():''};
 }
 const rows=[];
 const result=(nodes,empty)=>rows.length?{rows,omitted:nodes.length-rows.length}:!nodes.length&&empty?{rows:[],omitted:0}:null;
 if(p==='xhs'){
  if(mode==='detail'){
   if(!/^\/explore\/[a-f0-9]{24}$/.test(location.pathname))return;
   const author=document.querySelector('.note-detail-mask .author a.name,.note-detail-mask .author .name');
   if(!author?.pathname)return;
   if(author.pathname!==me||txt(author)!==name)return wrong;
   const cards=all('.comments-container .comment-item').filter(e=>e.querySelector('.author a')?.pathname===find.person&&txt(e.querySelector('.content .note-text'))===find.text);
   const item=cards.length===1&&cards[0],key=item&&/^comment-[a-f0-9]{24}$/.test(item.id)?item.id.slice(8):'';
   const answered=!!(key&&!item.classList.contains('comment-item-sub')&&[...item.closest('.parent-comment')?.querySelectorAll('.comment-item-sub .author a')||[]].some(a=>a.pathname===me));
   return {url:location.origin+location.pathname,work:pick('#detail-title')||'小红书笔记',ref:key,answered};
  }
  if(location.pathname!=='/notification')return;
  const ids=[...new Set(all('a[href]').filter(x=>txt(x)==='我'&&/^\/user\/profile\/[a-f0-9]{24}$/.test(x.pathname)).map(a=>a.pathname))];
  if(ids.length!==1)return;
  if(mode==='self')return {me:ids[0]};
  if(ids[0]!==me)return wrong;
  const tabs=all('.notification-page .reds-tab-item').filter(e=>txt(e).startsWith('评论和@'));
  if(tabs.length!==1)return;
  if(!tabs[0].classList.contains('active')){if(mode==='switch')tabs[0].click();return}
  if(mode==='switch')return {ok:true};
  const nodes=all('.notification-page .tabs-content-container .container');
  for(const el of nodes){
   const author=pick('.user-info a',el),person=el.querySelector('.user-info a')?.pathname;
   const n=el.querySelector('.interaction-content'),text=txt(n)||[...n?.querySelectorAll('img[alt]')||[]].map(e=>e.alt).join('')||(n?.querySelector('img.note-content-emoji')?'[表情]':'');
   const hint=pick('.interaction-hint>span:first-child',el);
   if(!person||!author||!text||person===me||!['评论了你的笔记','回复了你的评论'].includes(hint))continue;
   const img=el.querySelector('.extra-image'),cover=img?.src?new URL(img.src).pathname.split('!')[0]:'';
   if(find){
    if(person===find.person&&cover===find.cover&&text===find.text&&hint===find.hint&&img)rows.push(img);
    continue;
   }
   rows.push({author,text,person,cover,hint,time:pick('.interaction-time',el),quote:pick('.quote-info',el)});
  }
  if(find){if(rows.length!==1)return {error:'找不到唯一的原评论，请在官方评论页核对'};rows[0].click();return {ok:true}}
  return result(nodes,/暂无评论|暂时没有消息|暂无消息/.test(body));
 }
 if(p==='toutiao'){
  if(location.pathname!=='/profile_v4/manage/comment/all')return;
  const id=who('.auth-avator-name');if(!id)return;if(id!==name)return wrong;
  const nodes=all('.all-comment-wrap .all-comment-item-wrap .comment-item');
  for(const el of nodes){
   const author=pick('.comment-item-title',el),text=pick('.comment-item-content',el),link=el.querySelector('.comment-item-header-extra-title');
   if(!author||!text)continue;
   const url=link&&/^(www\.)?toutiao\.com$/.test(link.hostname)&&/^\/i\d+\/$/.test(link.pathname)?'https://www.toutiao.com'+link.pathname:'';
   rows.push({author,text,work:txt(link),url,time:pick('.comment-item-timer',el),answered:pick('.comment-item-actions .comment',el)==='已回复'});
  }
  return result(nodes,/暂无评论|暂无相关评论|还没有评论/.test(body));
 }
 if(p==='douyin'){
  const legacy=location.pathname==='/creator-micro/data/following/comment'&&!!all('.creator-legacy-comment-redesign').length;
  if(!legacy&&(location.pathname!=='/creator-micro/interactive/comment'||!body.includes('评论管理')))return;
  if(!portrait())return;
  if(!face||portrait()!==face)return wrong;
  const nodes=all('.comment-item,.comment-list li,[class^=commentItem-],[class^=comment-item-],[class^=commentListItem-]');
  for(const el of nodes){
   const author=pick('.nickname,.user-name,[class^=nickname-],[class^=userName-],[class^=authorName-]',el);
   const text=pick('.comment-content,[class^=commentContent-],[class^=commentText-],.content,[class^=content-]',el);
   if(!author||!text)continue;
   const link=el.querySelector('a[href*="/video/"],a[href*="/note/"]');
   const url=link?.hostname==='www.douyin.com'&&/^\/(video|note)\/\d+$/.test(link.pathname)?link.origin+link.pathname:'';
   rows.push({author,text,time:pick('.time,[class^=time-]',el),work:pick('[class^=workTitle-],[class^=videoTitle-]',el)||txt(link),url,answered:!!all('[class^=replied-]',el).length});
  }
  const empty=legacy?all('.creator-legacy-comment-redesign [class^=empty-]').some(e=>/^暂无评论(?:\s*点击刷新)?$/.test(txt(e))):all('[class^=empty-refresh-]').some(e=>/^暂无(更多)?评论/.test(txt(e)))&&!all('[class^=commentCard-] [class^=reply-]').length;
  return result(nodes,empty);
 }
}
module.exports={readPage};

