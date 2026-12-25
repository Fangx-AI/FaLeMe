'use strict';
const crypto=require('crypto');
const key=s=>crypto.createHash('sha256').update(s.normalize('NFC').replace(/\s+/g,'')).digest('hex');
function plan(db,params){
 const a=db.accounts.find(a=>a.id===params.id&&['zhihu','toutiao'].includes(a.platform)&&a.loginState==='ok');
 if(!a||!a.name||!a.id||a.health?.ok===false||Date.parse(a.pauseUntil)>Date.now())throw Error('需先核对图文账号状态');
 if(!Array.isArray(params.items)||params.items.length<1||params.items.length>5)throw Error('请选 1 至 5 篇图文');
 const seen=new Set(),submitted=new Set(),sentTitles=new Set();
 for(const task of db.tasks){
   if(!task.articleEmbed)continue;
   const row=task.results?.find(r=>r.accountId===a.id);
   if(!row||!(['ok','submitted','running','manual','interrupted'].includes(row.state)||task.dual?.clicked))continue;
   if(task.title)sentTitles.add(key(task.title));
   if(task.dual?.hash)submitted.add(task.dual.hash);
   const d=db.drafts.find(d=>d.id===task.draftId);if(d?.body)submitted.add(key(d.body));
 }
 const items=params.items.map((entry,index)=>{
   const {title,body}=entry;
   if(typeof title!=='string'||typeof body!=='string'||!title.trim()||!body.trim()||title.trim().length<2||title.trim().length>(a.platform==='zhihu'?100:30)||body.length>20000||/[\r\n]/.test(title))throw Error('第 '+(index+1)+' 篇需非空标题及正文，标题知乎 2 至 100 字、头条 2 至 30 字，正文最多 20000 字');
   if(entry.media?.length||/<(?:img|video|iframe|p|div)\b/i.test(body))throw Error('目前仅支持纯文本');
   const hash=key(body),tk=key(title);
   if(submitted.has(hash)||sentTitles.has(tk))throw Error('第 '+(index+1)+' 篇已有提交或待核对记录，请先检查作品管理');
   if(seen.has(hash)||seen.has(tk))throw Error('稿件标题或正文重复');
   seen.add(tk);seen.add(hash);
   if((a.works||[]).some(w=>w.title&&key(w.title)===tk))throw Error('本机作品列表中有同名作品');
   return {title:title.trim(),body:body.trim(),index,hash,ai:entry.ai!==false,cover:entry.cover};
 });
 return {items,account:a,gap:Math.max(60,Number(db.settings?.pubMinGapSec??60),Number(params.gap)||0)};
}
module.exports={plan,key};