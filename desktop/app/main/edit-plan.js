'use strict';
const {hash,formFor,account}=require('./release');
const {inspectFiles}=require('./douyin-image');
const {local}=require('./video-background');
function original(db,id){
 const rows=(db.studioReleases||[]).filter(r=>r.id===id);
 if(rows.length!==1)throw Error('需要唯一原发布记录');
 const row=rows[0];
 account(db,row);
 if(!row.name||db.accounts.filter(a=>a.platform===row.platform&&a.name===row.name).length!==1)throw Error('账号名称不唯一或未登记');
 if(row.platform!=='xhs'||row.kind==='video'||row.phase!=='published'||!row.clickedAt||!row.media?.length||row.media.some(m=>!/\.(png|jpe?g)$/i.test(m.name)))throw Error('仅支持已有明确发布回执的小红书图文');
 const noteId=String(row.workUrl).match(/^https:\/\/www\.xiaohongshu\.com\/(?:explore|discovery\/item)\/([0-9a-f]{24})$/)?.[1];
 if(!noteId||!Number.isFinite(Date.parse(row.clickedAt)))throw Error('缺少原帖 ID 或发布时间，不能按标题猜测');
 if(db.studioReleases.some(r=>r!==row&&r.workUrl?.endsWith('/'+noteId)))throw Error('原帖绑定不唯一');
 return {row,noteId};
}
async function plan(db,id,doc){
 const {row,noteId}=original(db,id);
 const known=['account','platform','images','title','description','topics','collection','ai','original'];
 if(!doc||Object.keys(doc).some(k=>!known.includes(k))||doc.account!==row.name||doc.platform!==undefined&&doc.platform!=='xhs'||typeof doc.title!=='string'||typeof doc.description!=='string'||!Array.isArray(doc.topics)||doc.topics.some(x=>typeof x!=='string')||typeof doc.collection!=='string'||typeof doc.original!=='boolean')throw Error('请使用原账号的完整图文稿');
 const form=formFor('xhs',doc);
 for(const k of ['topics','collection','ai','original'])if(JSON.stringify(form[k])!==JSON.stringify(row.form[k]))throw Error('仅允许编辑标题、正文和追加图片，须保留话题、合集及声明');
 const media=await inspectFiles(doc.images),files=doc.images.map(p=>local(p,true));
 if(row.media.some((m,i)=>m.sha!==media[i]?.sha))throw Error('须按顺序保留原发布图片和封面');
 const version=hash(['edit-v1',row.id,row.accountId,row.name,noteId,form,media.map(m=>m.sha)]);
 const latest=db.studioEdits?.find(x=>x.noteId===noteId);
 return {row,noteId,files,form,media,version,lookupTitle:latest?.form?.title||row.form.title};
}
function summary(x){
 return {record:x.row.id,noteId:x.noteId,workUrl:x.row.workUrl,account:x.row.name,version:x.version,form:x.form,images:x.media.map(m=>m.name)};
}
module.exports={plan,summary,original};
