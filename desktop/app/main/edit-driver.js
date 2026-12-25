'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
const {page}=require('./edit-page'),thumb=require('./edit-images'),{hash}=require('./release');
const {withEditorFocus}=require('./xhs-options');
const normal=x=>x.normalize('NFC').replace(/\r\n?/g,'\n').replace(/\n+/g,'\n').replace(/\u00a0/g,' ').trim();
function same(a,b){return normal(a)===normal(b)}
function valid(scores){
 return scores.length>0&&scores.every((list,i)=>list[i]<18&&list.every((n,j)=>j===i||n>list[i]+3));
}
function driver(c,plan){
 const {row,noteId,media,files,form,version}=plan;
 const {t,wc}=c;
 const args={id:noteId,name:row.name,form};
 const refs=thumb.refs(files);
 const read=async action=>{
  const r=await t.call(page,{...args,...action});if(r.error)throw Error(r.error);return r
 };
 const full=async expected=>{
  const untilPreview=async()=>{
   const result=await t.call(page,{...args,expected});
   if(result.error==='图片预览未就绪')return false;
   if(result.error)throw Error(result.error);
   return result
  };
  const r=await t.until(untilPreview,'图片预览未就绪',12500);
  if(r.count<row.media.length||r.count>media.length)throw Error('原帖图片数量有变化，禁止覆盖');
  for(let n=0;n<6;n++){
   const scores=await thumb.measure(c,refs,noteId);
   if(scores.length===r.count&&valid(scores))return read({expected:r.stamp});
   await t.wait(1100)
  }
  throw Error('原图、封面或顺序未匹配，已停止')
 };
 const diff=r=>({
  revision:hash([version,r.title,r.description,r.ids,r.count]),before:r.count,after:media.length,append:media.length-r.count,
  titleChanged:r.title!==form.title,bodyChanged:!same(r.description,form.description),
  oldTitle:r.title,oldDescription:r.description,topics:form.topics,collection:r.album,ai:form.ai,original:r.original
 });
 const check=async()=>diff(await full());
 async function stage(revision){
  let r=await full();
  const before=diff(r);
  if(revision!==before.revision)throw Error('原帖与已核对版本不同，未修改');
  if(!before.titleChanged&&!before.bodyChanged&&!before.append)throw Error('原帖已是目标版本，无需提交');
  const ids=JSON.stringify(r.ids),urls=r.urls;
  if(before.append){
   const add=files.slice(r.count).map((f,i)=>{
    const b=fs.readFileSync(f);
    if(crypto.createHash('sha256').update(b).digest('hex')!==media[r.count+i].sha)throw Error('追加图片已变化');
    return {data:b.toString('base64'),size:b.length,png:/\.png$/i.test(f)}
   });
   await read({expected:r.stamp,add});
   await t.until(async()=>{
    const status=await t.call(page,args);
    if(status.error&&status.error!=='图片预览未就绪')throw Error(status.error);
    return status.count===media.length
   },'补图未就绪，未保存',90000);
   await t.wait(2000);const after=await full();
   if(r.title!==after.title||!same(r.description,after.description)||JSON.stringify(after.ids)!==ids||urls.some((url,i)=>after.urls[i]!==url))throw Error('原有内容变化，停止编辑');
   r=after;
  }
  await withEditorFocus(wc,async()=>{
   if(before.titleChanged){
    await read({expected:r.stamp,select:'title'});t.guard();await wc.insertText(form.title);await t.wait(780);r=await read();
    if(r.title!==form.title||before.oldDescription!==r.description)throw Error('标题回读不一致');
   }
   if(before.bodyChanged){
    await read({expected:r.stamp,select:'description'});t.guard();
    await t.wait(600);await read({expected:r.stamp,select:'paste'});
    await t.wait(1150)
   }
  });
  const ready=await full();
  const delta=diff(ready);
  if(delta.append||delta.bodyChanged||delta.titleChanged||ids!==JSON.stringify(ready.ids)||JSON.stringify(r.urls)!==JSON.stringify(ready.urls))throw Error('成稿回读不一致，未保存');
  return {stamp:ready.stamp,before,after:delta}
 }
 return {read,full,diff,check,stage}
}
module.exports={driver,same,valid};

