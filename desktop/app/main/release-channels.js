'use strict';
const {safe,wait}=require('./bridge-kit');
const {check,match,feedback,clickText}=require('./release-page');
const frame=(page,suffix)=>safe('sph',page.url())&&page.frames().find(f=>safe('sph',f.url())&&new URL(f.url()).pathname==='/micro/content/post/'+suffix);
async function review(page,row){
 await page.goto('https://channels.weixin.qq.com/platform/post/list',{waitUntil:'domcontentloaded',timeout:30000});
 for(let i=0;i<24;i++){
  const fr=frame(page,'list');
  const r=fr&&await fr.evaluate(match,{p:'sph',form:row.form,createdAt:row.clickedAt});
  if(r){
   // A matching description alone is not enough. Read the actual short title.
   const opened=await fr.evaluate(({body,at})=>{
    const els=[...document.querySelectorAll('.post-feed-item')].filter(e=>e.querySelector('.post-title')?.innerText.trim()===body);
    if(els.length!==1)return false;
    const edit=els[0].querySelector('.edit-cover-item .opr-item');if(!edit)return false;
    edit.click();return true;
   },{body:row.form.body,at:row.clickedAt});
   if(!opened)return null;
   for(let k=0;k<14;k++){
    await wait(500);const ed=frame(page,'coverEdit');
    if(ed&&await ed.evaluate(({title,body})=>document.querySelector('.edit-shorttitle-content')?.innerText.trim()===title&&document.querySelector('.edit-desc-content')?.innerText.trim()===body,row.form))return r;
   }
   return null;
  }
  await wait(600);
 }
 return null;
}
function session(page,row){
 let stamp,sent=false;
 const inspect=async(commit=false)=>{
  const f=frame(page,'create');if(!f)throw Error('视频号编辑器已切换');
  const result=await f.evaluate(check,{p:'sph',form:row.form,name:row.name,expected:stamp,commit});
  if(result.error)throw Error(result.error);stamp=result.stamp;return {detail:result.detail,cover:result.cover};
 };
 return async type=>{
  if(type==='inspect')return await inspect();
  if(type!=='submit'||sent||!stamp)throw Error('没有有效的确认，请检查记录');
  sent=true;
  const clickedAt=new Date().toISOString();
  await inspect(true);
  let confirmed=false,hint='';
  for(let i=0;i<34;i++){
   await wait(500);
   if(frame(page,'list'))break;
   const ed=frame(page,'create');if(!ed)continue;
   if(!confirmed&&await ed.evaluate(()=>document.body.innerText.includes('声明原创的视频有机会获得广告分成')&&document.querySelector('.post-position-wrap')?.innerText.trim()==='不显示位置')){
    confirmed=true;await ed.evaluate(clickText,{label:'直接发表',selector:'button'});
   }
   hint=await ed.evaluate(feedback,'sph').catch(()=>hint);
   if(hint==='verify')return {phase:'unknown',verify:true};
   if(hint==='unknown')return {phase:'unknown'};
  }
  if(!frame(page,'list'))return {phase:hint==='submitted'?'submitted':'unknown'};
  return await review(page,{...row,clickedAt}).catch(()=>null)||{phase:'unknown'};
 };
}
module.exports={session,review};