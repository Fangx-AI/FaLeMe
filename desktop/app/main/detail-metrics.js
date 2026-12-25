'use strict';
function detail(p,name){
 const body=document.body?.innerText||''
 if(/请先登录|请完成验证|安全验证|访问过于频繁|扫码登录|登录后查看/.test(body.slice(0,700)))return {gate:true}
 const txt=e=>e?.innerText?.trim()||''
 const fields=p==='xhs'?{'曝光':'expose','封面点击率':'ctr','涨粉':'gained','人均观看时长':'seconds','弹幕':'bullet'}:{'推荐量':'recommend'}
 const data=[]
 for(const table of document.querySelectorAll('table')){
  if(!table.getClientRects().length)continue
  const headers=Array.from(table.querySelectorAll('thead th')).map(x=>txt(x).replace(/\s/g,''))
  if(!headers.some(h=>Object.hasOwn(fields,h)))continue
  for(const row of table.querySelectorAll('tbody tr')){
   const cells=Array.from(row.cells)
   if(!cells.length||cells.length!==headers.length||!row.getClientRects().length)continue
   const text=txt(cells[0])
   const stamp=text.match(/20\d\d-\d\d-\d\d \d\d:\d\d/)
   if(!stamp)continue
   const title=p==='xhs'?txt(cells[0].querySelector('.note-title')):text.slice(0,stamp.index).trim()
   if(!title)continue
   const metrics={}
   headers.forEach((h,i)=>{
    if(!Object.hasOwn(fields,h))return
    const raw=txt(cells[i]).replace(/[\s,，]/g,''),k=fields[h]
    if((k==='ctr'?/^\d+(?:\.\d+)?%$/:k==='seconds'?/^\d+(?:\.\d+)?秒?$/:/^\d+(?:\.\d+)?[万亿]?$/).test(raw))metrics[k]=raw.replace(/秒$/,'')
   })
   data.push({title,time:stamp[0],metrics})
  }
 }
 return {data,who:p==='xhs'?txt(document.querySelector('.name-box')):txt(document.querySelector('.avatar-top-area .user-name')).replace(/^.{1,6}好[，,！!、\s]+/,'').trim()}
}
function merge(rows,data,source){
 const key=r=>r.time.slice(0,16)+'|'+r.title.normalize('NFKC').replace(/\s/g,'')
 const index=arr=>{const m=new Map();for(const r of arr){const k=key(r);m.set(k,m.has(k)?null:r)}return m}
 const known=index(rows);let count=0
 for(const [k,x] of index(data)){
  const r=known.get(k);if(!x||!r||!r.title||!r.time||r.visibility==='restricted')continue
  for(const [field,v] of Object.entries(x.metrics))if(r[field]==null){r[field]=v;(r.evidence??={})[field]=source;count++}
 }
 return count
}
module.exports={detail,merge};
