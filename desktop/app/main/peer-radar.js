'use strict';
const {canonical}=require('./peer-pages');
const {day,qualified}=require('./peer-time');
function shares(text,peers,hash){
 if(typeof text!=='string'||text.length>20000)throw Error('请粘贴分享链接，每次最多 20 条');
 const input=text.trim().split(/\s+/).filter(Boolean);
 if(!input.length||input.length>20)throw Error('请每行填写一个微信视频号作品链接，每次最多 20 条');
 const urls=input.map((s,i)=>{
  const url=canonical('sph',s);
  if(!url||!/^https:\/\/weixin\.qq\.com\/sph\/[a-zA-Z0-9_-]{6,64}\/?(?:[?#].*)?$/.test(s))throw Error('第 '+(i+1)+' 条不是有效的微信视频号分享链接，本批未添加');
  return url
 });
 const next=peers.slice(),batch=[],added=[];
 for(const url of new Set(urls)){
  let ref=next.find(x=>x.platform==='sph'&&x.url===url);
  if(!ref){
   ref={platform:'sph',name:'视频号 · '+url.split('/').pop().slice(-6),url,group:'ai',id:hash(url),tag:'作品分享页',shared:true};
   next.push(ref);added.push(ref.id)
  }
  batch.push(ref.id);
 }
 if(next.length>80)throw Error('来源总数超过 80，请先移除不需要的来源');
 return {next,batch,added,duplicates:input.length-added.length}
}
function schedule(d,mode){
 const site=mode||'all';
 if(!['all','douyin','xhs','sph'].includes(site))throw Error('请核对更新平台');
 const match=k=>site==='all'||site===k;
 const native=x=>x.platform==='xhs'||x.platform==='douyin'&&d.logs.find(l=>l.id===x.id)?.ok;
 const queries=d.queries.filter(x=>match(x.platform)&&x.sort&&!x.local&&native(x)).map(x=>x.id);
 const peers=d.peers.filter(x=>match(x.platform)&&!x.archive&&!(x.platform==='xhs'&&x.digest)&&(x.digest||x.platform==='sph'||native(x)&&x.group==='ai')).map(x=>x.id);
 if(!queries.length&&!peers.length)throw Error('该平台还没有可直接更新的来源');
 return {queries,peers}
}
function likeTrace(old,source,vals,approx,at){
 if(!source.radar||source.digest||source.archive||source.local||!Number.isFinite(vals.likeN)||approx.likeN)return;
 const stamp=day(Date.parse(at)),matches=t=>Number.isFinite(Date.parse(t))&&day(Date.parse(t))===stamp&&t<at;
 let first=old?.likeTrace?.first;
 if(!first||!matches(first.at)){
  first=old?.measured?.includes('likeN')&&!old.approx?.likeN&&Number.isFinite(old.likeN)&&matches(old.at)?{at:old.at,n:old.likeN}:{at,n:vals.likeN}
 }
 return {first,last:{at,n:vals.likeN}}
}
function rising(rows,today){
 const best=new Map();
 for(const r of rows){
  if(!qualified(r,today)||!r.radar||r.digest||r.archive||r.local||r.kind==='mine'||r.format!=='视频'||!r.url||!r.measured?.includes('likeN')||r.approx?.likeN)continue;
  const {first,last}=r.likeTrace||{};
  if(!first||!last||last.at!==r.at||last.n!==r.likeN||last.n<=first.n||Date.parse(last.at)-Date.parse(first.at)<120000)continue;
  if(![first,last].every(p=>Number.isFinite(p.n)&&Number.isFinite(Date.parse(p.at))&&day(Date.parse(p.at))===today))continue;
  const prev=best.get(r.url);
  if(!prev||prev.at<r.at)best.set(r.url,r)
 }
 const gain=r=>r.likeTrace.last.n-r.likeTrace.first.n;
 return [...best.values()].sort((a,b)=>gain(b)-gain(a)||b.at.localeCompare(a.at)).map(r=>r.id)
}
module.exports={shares,schedule,likeTrace,rising};

