'use strict';
const {canonical}=require('./peer-pages');
const {when,MIN_LIKES}=require('./peer-time');
const {confirm}=require('./publish-direct');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function pageTask(op,value){
 const visible=e=>e&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const list=(s,root=document)=>Array.from(root.querySelectorAll(s)).filter(visible);
 const tx=(node,sel)=>list(sel,node)[0]?.innerText?.trim()||'';
 const body=document.body?.innerText||'';
 const head=document.title+'\n'+body.slice(0,920);
 if(/验证码中间页|安全限制|当前网络存在风险|请完成验证|验证后继续|访问受限|安全验证|拖动滑块|操作(?:过于)?频繁|访问(?:过于)?频繁|请求(?:过于)?频繁|请先验证|异常访问|人机验证|访问异常|网络环境异常|请稍后再试/.test(head)||list('iframe[src*="captcha"],[id*="captcha_container"]').length)return {stop:'平台要求验证或限制访问，本轮已停止'};
 if(/扫码登录|请先登录|登录后搜索|登录后查看|验证码登录/.test(head)||location.pathname.includes('website-login'))return {stop:'公开网页需要登录'};
 if(op==='list'){
  const rows=[];
  for(const n of list('.feeds-container .note-item')){
   const a=n.querySelector('a.cover[href]'),author=n.querySelector('a.author');
   if(!a||!author||!visible(a))continue;
   const video=!!n.querySelector('.play-icon');
   const title=tx(n,'.title')||n.querySelector('img[alt]')?.alt||'';
   if(!title)continue;
   rows.push({url:a.origin+a.pathname,title:title.slice(0,245),author:tx(n,'.author .name'),profile:author.origin+author.pathname,
     dateText:tx(n,'.time'),like:tx(n,'.like-wrapper .count'),format:video?'视频':'笔记',pinned:n.innerText.split('\n').includes('置顶')});
  }
  const state=/没有找到|未找到相关|没有相关|暂无结果|暂无相关内容/.test(body)?'无结果':/网络错误|网络开小差|网络异常|加载失败|加载出错/.test(body)?'加载失败':list('.note-item').length?'卡片字段未匹配':list('.channel').length?'未返回作品卡片':'未加载作品区';
  return {state,rows,nick:tx(document,'.user-name'),tabs:list('.channel.active,.tab.active,.tag-container .tags.active').map(n=>n.innerText).slice(0,12)}
 }
 if(op==='detail'){
  const root=list('.note-container,.note-detail-mask').find(n=>tx(n,'#detail-title,.note-content .title'));
  if(!root)return {};
  const metrics={};
  for(const [k,sel] of Object.entries({likeN:'.like-wrapper',saveN:'.collect-wrapper',commentN:'.chat-wrapper,.comment-wrapper'})){
   const bar=list('.interact-container,.buttons',root).find(n=>n.querySelector('.like-wrapper'));
   if(bar){const box=list(sel,bar)[0];if(box)metrics[k]=tx(box,'.count')}
  }
  return {id:location.pathname.split('/').pop(),title:tx(root,'#detail-title,.note-content .title'),dateText:tx(root,'.note-content .date,.bottom-left .date'),metrics}
 }
 if(op==='visit'){
  const a=list('.note-item a.cover[href]').find(x=>x.pathname.endsWith('/'+value));
  if(!a||a.origin!==location.origin)return {};
  return {href:a.href}
 }
 if(op==='month'){
  const nodes=list('.tag-container .tags');
  const tags=nodes.map(x=>x.innerText.trim());
  // Some clients expose no month chip. Use the narrowest superset, then verify each date locally.
  for(const label of ['近30天','30天内','一个月内','一月内','近一个月','半年内','一年内','不限']){
   const item=nodes[tags.indexOf(label)];
   if(!item)continue;
   if(label!=='不限'&&!item.classList.contains('active'))item.click();
   return {found:true,label}
  }
  return {found:nodes.length>0,label:'不限'}
 }

 const options={video:['.channel','视频'],menu:['.search-layout__top .filter','筛选'],sort:['.tag-container .tags','最多点赞'],newest:['.tag-container .tags','最新']};
 if(!Object.hasOwn(options,op))return {};
 const [sel,label]=options[op];
 const node=list(sel).find(e=>e.innerText.trim()===label);
 if(!node)return {};
 if(!node.classList.contains('active'))node.click();
 return {found:true}
}
function metric(row,k,raw){
 const val=String(raw??'').replace(/[\s,，]/g,'');
 if(!/^\d+(?:\.\d+)?[万亿wWkK]?$/.test(val))return;
 row[k]=val;(row.evidence??={})[k]='小红书公开作品';
 if(/[万亿wWkK]/.test(val))(row.approx??={})[k]=val
}
const checked=new Map();
function likes(value){
 const m=String(value||'').match(/^(\d+(?:\.\d+)?)([万亿wWkK]?)$/);
 return m?Number(m[1])*({万:1e4,亿:1e8,w:1e4,W:1e4,k:1e3,K:1e3}[m[2]]||1):0
}
function rangeOK(tabs,range){
 return !tabs.some(x=>/一天内|一周内|三天内|7天内/.test(x))&&(range.label==='不限'||tabs.includes(range.label))
}

async function collect(wc,{peer,keyword,limit,signal,mode}){
 const exec=async(op,v='')=>{
  if(signal?.aborted||wc.isDestroyed())throw Error('已停止');
  const r=await wc.executeJavaScript('('+pageTask+')('+JSON.stringify(op)+','+JSON.stringify(v)+')');
  if(r.stop)throw Error(r.stop);
  return r
 };
 let result;
 for(let i=0;i<23;i++){result=await exec('list');if(result.rows.length||i>=5&&['无结果','加载失败'].includes(result.state))break;await wait(850)}
 if(!result?.rows.length)throw Error('小红书'+(peer?'主页':'搜索页')+' · '+(result?.state||'无可核实作品')+'，已保留上次结果');
 if(peer){
  if(canonical('xhs',wc.getURL(),true)!==peer.url||result.nick&&result.nick!==peer.name)throw Error('主页或昵称不符，请核实同行');
 }else{
  if(new URL(wc.getURL()).searchParams.get('keyword')!==keyword)throw Error('搜索关键词与页面不符');
  if(mode==='hot'||mode==='latest'){
   if(!(await exec('video')).found)throw Error('没有找到视频分类');
   const videoSet=[];
   const remember=r=>{
    if(!r?.tabs.includes('视频')||!r.rows.length)return;
    for(const x of r.rows)if(x.format==='视频'&&x.dateText&&x.author)videoSet.push(x);
   };
   await wait(1800);
   for(let i=0;i<8;i++){
    const current=await exec('list');remember(current);
    if(videoSet.length)break;
    await wait(450)
   }
   if(!(await exec('menu')).found)throw Error('没有找到筛选入口');
   await wait(650);
   const ensure=async op=>{if((await exec(op)).found)return;await exec('menu');await wait(700);if(!(await exec(op)).found)throw Error('没有找到日期或排序选项')};
   const range=await exec('month');if(!range.found)throw Error('没有可确认的发布时间筛选');
   await wait(1800);
   const dated=await exec('list');if(rangeOK(dated.tabs,range))remember(dated);
   await ensure('sort');await wait(2400);
   let sorted=false;
   for(let i=0;i<20;i++){
    result=await exec('list');
    if(result.rows.some(x=>x.format==='视频'&&x.author)&&result.tabs.includes('视频')&&rangeOK(result.tabs,range)&&result.tabs.includes('最多点赞')){sorted=true;break}
    await wait(650)
   }
   if(!sorted&&(!videoSet.length||['加载失败','未加载作品区'].includes(result.state)))throw Error('未能读取视频列表，保留上次结果');
   // Merge only visible video cards read in this search. Local admission still checks every date and like count.
   result.rows=[...(sorted?result.rows:[]),...videoSet];
   result.order=sorted?'平台点赞优先和视频页':'视频页本地筛选';

  }
  const u=new URL(wc.getURL());
  if(!['/search_result','/search_result/'].includes(u.pathname)||u.searchParams.get('keyword')!==keyword)throw Error('平台搜索已跳转，停止采集')
 }
 const seen=new Map();
 for(const x of result.rows){
  const url=canonical('xhs',x.url),profile=canonical('xhs',x.profile,true);
  if(!url||!profile||!x.author||peer&&(profile!==peer.url||x.author!==peer.name)||mode&&x.format!=='视频')continue;
  if(seen.has(url))continue;
  const t=when(x.dateText);
  const row={title:x.title,author:x.author,url,profile,format:x.format,time:t,dateText:x.dateText,pinned:x.pinned,position:seen.size};
  metric(row,'likeN',x.like);seen.set(url,row);
 }
 let rows=[...seen.values()];
 if(peer){
  for(const x of rows)if(!x.time&&peer.knownDates?.has(x.url))x.time=peer.knownDates.get(x.url);
  const recent=rows.filter(x=>x.format==='视频'&&!x.time&&likes(x.likeN)>=MIN_LIKES)
    .sort((a,b)=>Number(a.pinned)-Number(b.pinned)||a.position-b.position);
  const candidates=recent.filter(x=>!checked.has(x.url)||Date.now()-checked.get(x.url)>86400000).slice(0,3);
  const targets=[];
  for(const r of candidates){
   const href=(await exec('visit',r.url.split('/').pop())).href;
   if(href&&canonical('xhs',href)===r.url)targets.push([r,href]);
  }
  for(const [r,href] of targets){
   if(signal?.aborted)throw Error('已停止');
   await confirm(wc.session,href);
   try{await Promise.race([wc.loadURL(href),wait(4800)])}catch{break}
   for(let i=0;i<7;i++){
    await wait(550);const d=await exec('detail');
    if(!d.dateText||!r.url.endsWith('/'+d.id))continue;
    if(checked.size>=1500)checked.delete(checked.keys().next().value);checked.set(r.url,Date.now());
    r.dateText=d.dateText.replace(/^编辑于\s*/,'').match(/^(?:发布于\s*)?(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}-\d{1,2}|\d+(?:分钟|天|小时|秒)前|今天|昨天|刚刚)(?:\s+\d\d:\d\d)?/)?.[0]||'';
    r.time=/编辑/.test(d.dateText)?'':when(r.dateText);if(!r.time)r.dateText='';for(const [k,v] of Object.entries(d.metrics))metric(r,k,v);
    break
   }
  }
 }
 if(!rows.length)throw Error('未读到符合条件的作品');
 const output=rows.slice(0,limit);if(result.order)output.searchOrder=result.order;return output
}
module.exports={collect,pageTask,metric};

