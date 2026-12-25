'use strict';
const {identify}=require('./bjh-account'),{call,wait}=require('./bjh-editor');
function scan(titles){
 if(location.origin!=='https://baijiahao.baidu.com'||location.pathname!=='/builder/rc/content')return [];
 const clean=x=>String(x||'').replace(/\s+/g,'').trim();
 return titles.map(title=>{
  const nodes=[...document.querySelectorAll('.article-info .title')].filter(e=>e.getClientRects().length&&clean(e.innerText)===clean(title));
  if(nodes.length!==1)return {matched:false,ambiguous:nodes.length>1};
  const node=nodes[0];
  let r=node.closest('.article-info')||node,txt='';
  for(let i=0;i<5&&r;i++){
    const parent=r.parentElement;
    if(!parent||parent.querySelectorAll('.article-info .title').length!==1||parent.innerText.length>680)break;
    r=parent;
  }
  txt=r.innerText.replace(title,'').replace(/\s+/g,' ').trim();
  const status=txt.match(/审核未通过|未通过|已撤回|已下架|审核失败|仅自己可见|审核中|待审核|发布中|已发布|已发表|已上线|已推荐|推荐中|已通过|草稿/)?.[0]||'已在作品列表';
  const time=txt.match(/20\d\d[-/.年]\d{1,2}[-/.月]\d{1,2}日?\s+\d\d:\d\d(?::\d\d)?/)?.[0]||'';
  let url='';
  for(const link of r.querySelectorAll('a[href]')){
   try{
    const u=new URL(link.href);if(!['http:','https:'].includes(u.protocol)||u.hostname!=='baijiahao.baidu.com'||u.pathname!=='/s')continue;
    const id=u.searchParams.get('id');if(id&&/^[a-zA-Z0-9_-]{6,45}$/.test(id)){url='https://baijiahao.baidu.com/s?id='+id;break}
   }catch{}
  }
  return {matched:true,status,time,url};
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
 const task=store.db.tasks.find(t=>t.id===taskId&&t.bjh?.received);
 if(!task||task.status!=='submitted'||!hit?.matched||task.results.length!==1||!identity)return false;
 const receipt=task.bjh;
 if(receipt.publisher&&identity!==receipt.publisher)return false;
 const at=Date.parse(String(hit.time).replace(' ','T')+'+08:00'),clicked=Date.parse(receipt.clickedAt);
 if(!Number.isFinite(at)||!Number.isFinite(clicked)||Math.abs(at-clicked)>10*60*1000)return false;
 if(!['审核中','发布中','待审核','已发布','已发表','已上线','未通过','审核未通过','审核失败','已下架'].includes(hit.status))return false;
 const live=['已发布','已发表','已上线'].includes(hit.status);
 if(live&&!/^https:\/\/baijiahao\.baidu\.com\/s\?id=[a-zA-Z0-9_-]{6,45}$/.test(hit.url))return false;
 if(live&&store.db.tasks.some(t=>t.id!==task.id&&t.bjh?.url===hit.url))return false;
 const when=new Date().toISOString();
 const next={...task,bjh:{...receipt,publisher:identity,status:hit.status,checkedAt:when,listedAt:hit.time,url:live?hit.url:''},
  results:task.results.map(row=>({...row,message:'百家号作品管理 · '+hit.status,...(live?{state:'ok',ok:true,platformVerified:true,workUrl:hit.url}:{})}))};
 if(live){next.status='done';next.finishedAt=when}
 const prev=store.db.tasks;
 store.db.tasks=prev.map(t=>t===task?next:t);
 try{store.save(true)}catch(e){store.db.tasks=prev;throw e}
 return true;
}
module.exports.reconcile=reconcile;
