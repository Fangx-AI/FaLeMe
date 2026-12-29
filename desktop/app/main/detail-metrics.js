'use strict';
// Serialized into the creator analysis page. Never infer an author from table text.
function detail(p,name){
 const route={xhs:'https://creator.xiaohongshu.com/statistics/data-analysis',baijiahao:'https://baijiahao.baidu.com/builder/rc/analysiscontent/single'}[p]
 if(!route||location.origin+location.pathname.replace(/\/$/,'')!==route||/login|captcha|verify|passport/i.test(location.hash))return {gate:true}
 const excluded='aside,article,table,.peer-card,.recommend,.feed-item,.note-card,.comment-list,[contenteditable=true],[class*="recommend" i],[class*="peer-" i],[data-owner="other"]'
 function visible(el){
  if(!el||!Array.from(el.getClientRects()).some(r=>r.width>0&&r.height>0))return false
  for(let a=el;a;a=a.parentElement){
   const s=getComputedStyle(a)
   if(a.hidden||a.getAttribute('aria-hidden')==='true'||s.visibility!=='visible'||s.contentVisibility==='hidden'||+s.opacity===0)return false
  }
  return true
 }
 const all=(q,root=document)=>Array.from(root.querySelectorAll(q)).filter(visible)
 // Reject mixed cells rather than joining digits separated by invisible markup.
 const transparent=el=>{
  const css=getComputedStyle(el);
  return [css.color,css.webkitTextFillColor].some(c=>/^rgba\([^)]*,\s*0\)$/.test(c));
 };
 function txt(el){
  if(!visible(el))return ''
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
  for(let n=walker.nextNode();n;n=walker.nextNode())if(n.data.trim()&&(!visible(n.parentElement)||transparent(n.parentElement)))return ''
  return (el.innerText||'').trim()
 }
 if(all('.login-box,#loginWrap,.captcha,.yidun_popup,input[type=password],[class*="login-mask"],iframe[src*="captcha"],dialog[open],[role=dialog],[aria-modal=true]').length)return {gate:true}
 const gate=/正在切换账号|切换中|请先登录|请完成验证|安全验证|访问过于频繁|扫码登录|登录后查看|请进行身份验证|验证后继续|拖动滑块|访问受限|请完成安全|选择登录方式/
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
 for(let n=walker.nextNode();n;n=walker.nextNode()){
  if(gate.test(n.data)&&visible(n.parentElement)&&!n.parentElement.closest('tbody,article,.note-card'))return {gate:true}
 }
 const scope='header,[role=banner],.header,.creator-header,.header-container,.header-right,.top-bar,.topbar,.user-menu,.avatar-top-area,.creator-info,.account-info,.account-card,.creator-card,.profile-card,.user-info'
 const nodes=all(p==='xhs'?'.name-box,.account-name,.profile-display,.user-name,.nickname,.nick-name,.user-nickname':'.avatar-top-area .user-name,header .user-name,.account-info .user-name,.profile-card .user-name')
  .filter(el=>el.closest(scope)&&!el.closest(excluded))
 const names=nodes.map(el=>p==='xhs'?txt(el):txt(el).replace(/^.{1,6}好[，,！!、\s]+/,'').trim())
 if(!names.length)return {data:[]}
 if(!name||names.some(v=>v!==name))return {conflict:true}
 const fields=p==='xhs'?{'曝光':'expose','封面点击率':'ctr','涨粉':'gained','人均观看时长':'seconds','弹幕':'bullet'}:{'推荐量':'recommend'}
 const data=[]
 for(const table of all('table')){
  if(table.parentElement?.closest(excluded)||table.querySelector('table,[colspan],[rowspan]'))continue
  const headers=Array.from(table.querySelectorAll('thead th'),el=>txt(el).replace(/\s/g,''))
  if(!headers[0]||!/(标题|作品|笔记|稿件|文章|内容)/.test(headers[0])||new Set(headers).size!==headers.length||!headers.some(h=>Object.hasOwn(fields,h)))continue
  for(const row of all('tbody tr',table)){
   const cells=Array.from(row.cells)
   if(cells.length!==headers.length)continue
   const text=txt(cells[0]),stamps=[...text.matchAll(/20\d\d-\d\d-\d\d (?:[01]\d|2[0-3]):[0-5]\d(?!\d)/g)]
   if(stamps.length!==1)continue
   const stamp=stamps[0],dt=stamp[0].slice(0,10)
   if(!Number.isFinite(Date.parse(dt))||new Date(dt).toISOString().slice(0,10)!==dt)continue
   const title=p==='xhs'?txt(cells[0].querySelector('.note-title')):text.slice(0,stamp.index).trim()
   if(!title)continue
   const metrics={}
   headers.forEach((h,i)=>{
    if(!Object.hasOwn(fields,h))return
    const raw=txt(cells[i]).replaceAll('，',','),k=fields[h]
    if(k==='ctr'){
     if(/^\d+(?:\.\d+)?%$/.test(raw)&&Number(raw.slice(0,-1))<=100)metrics[k]=raw
    }else if(k==='seconds'){
     if(/^\d+(?:\.\d+)?秒?$/.test(raw))metrics[k]=raw.replace(/秒$/,'')
    }else if(/^(?:\d+|\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?[万亿])$/.test(raw)){
     const value=raw.replaceAll(',','')
     if(/[万亿]/.test(value)||Number.isSafeInteger(Number(value)))metrics[k]=value
    }
   })
   data.push({title,time:stamp[0],metrics})
  }
 }
 return {data,who:name}
}
function merge(rows,data,source){
 const key=r=>r.time.slice(0,16)+'|'+r.title.normalize('NFKC').trim().replace(/\s+/g,' ')
 const index=arr=>{const m=new Map();for(const r of arr){if(!r.title||!r.time)continue;const k=key(r);m.set(k,m.has(k)?null:r)}return m}
 const known=index(rows);let count=0
 for(const [k,x] of index(data)){
  const r=known.get(k);if(!x||!r||r.visibility==='restricted')continue
  for(const [field,v] of Object.entries(x.metrics))if(r[field]==null){r[field]=v;(r.evidence??={})[field]=source;count++}
 }
 return count
}
module.exports={detail,merge};
