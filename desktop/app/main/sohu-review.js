'use strict';
const {identify}=require('./sohu-account'),{call,wait}=require('./sohu-editor');
function scan(titles){
 if(location.origin!=='https://mp.sohu.com'||location.pathname!=='/mpfe/v4/contentManagement/first/page')return [];
 const clean=x=>String(x||'').replace(/\s+/g,'').trim();
 const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible'&&Number(getComputedStyle(e).opacity)>0&&!e.closest('[hidden],[aria-hidden=true]');
 return titles.map(title=>{
  const nodes=[...document.querySelectorAll('.content-item .article-content-info .title a')].filter(e=>visible(e)&&clean(e.innerText)===clean(title));
  if(nodes.length!==1)return {matched:false,ambiguous:nodes.length>1};
  const node=nodes[0],r=node.closest('.content-item');
  const txt=r.innerText.replace(title,'').replace(/\s+/g,' ').trim();
  const times=txt.match(/20\d\d-\d{2}-\d{2}\s+\d\d:\d\d(?::\d\d)?/g)||[];
  const time=times.length===1?times[0]:'';
  let url='';
  try{const u=new URL(node.href);if(u.origin==='https://www.sohu.com'&&/^\/a\/\d+_\d+$/.test(u.pathname))url=u.origin+u.pathname}catch{}
  // A read counter or a permalink can exist before publication. Neither is a status.
  const labels=[...r.querySelectorAll('.status,.status-control,.article-header_status')].filter(e=>visible(e)&&!e.closest('.title,a[href]'));
  const label=labels.length===1?labels[0].innerText.trim():'';
  const negative=txt.match(/审核未通过|未通过|已撤回|已下架|审核失败|仅自己可见|仅我可见|审核中|待审核|发布中|私密|草稿|已删除|已提交|不可见|未发布/)?.[0];
  const status=negative||(/^(已发布|已发表|已上线)$/.test(label)&&url&&time?label:'已在作品列表');
  return {matched:true,title,status,time,url};
 });
}
async function review(wc,titles){
 const identity=await identify(wc);
 await wait(1700);
 return {name:identity.name,results:await call(wc,scan,titles)};
}
module.exports={review,scan};
// Only an unambiguous work published near this transaction can complete it.
function reconcile(store,taskId,identity,hit){
 const task=store.db.tasks.find(t=>t.id===taskId&&t.sohu?.clicked);
 if(!task||!['submitted','interrupted'].includes(task.status)||!hit?.matched||task.results.length!==1||!identity)return false;
 if(hit.title!==task.title)return false;
 const receipt=task.sohu;
 if(!receipt.publisher||identity!==receipt.publisher)return false;
 const at=Date.parse(String(hit.time).replace(' ','T')+'+08:00'),clicked=Date.parse(receipt.clickedAt);
 if(!Number.isFinite(at)||!Number.isFinite(clicked)||Math.abs(at-clicked)>10*60*1000)return false;
 if(!['审核中','发布中','待审核','已发布','已发表','已上线','未通过','审核未通过','审核失败','已下架'].includes(hit.status))return false;
 const live=['已发布','已发表','已上线'].includes(hit.status);
 if(live&&!/^https:\/\/www\.sohu\.com\/a\/\d+_\d+$/.test(hit.url))return false;
 if(live&&store.db.tasks.some(t=>t.id!==task.id&&t.sohu?.url===hit.url))return false;
 const when=new Date().toISOString();
 const next={...task,status:"submitted",sohu:{...receipt,received:true,receiptAt:receipt.receiptAt||when,publisher:identity,status:hit.status,checkedAt:when,listedAt:hit.time,url:live?hit.url:''},
  results:task.results.map(row=>({...row,state:'submitted',message:'搜狐号作品管理 · '+hit.status,...(live?{state:'ok',ok:true,platformVerified:true,workUrl:hit.url}:{})}))};
 if(live){next.status='done';next.finishedAt=when}
 const prev=store.db.tasks;
 store.db.tasks=prev.map(t=>t===task?next:t);
 try{store.save(true)}catch(e){store.db.tasks=prev;throw e}
 return true;
}
module.exports.reconcile=reconcile;
