'use strict';
function refs(files){
 const {nativeImage}=require('electron');
 return files.map(f=>{
  const image=nativeImage.createFromPath(f),{width:w,height:h}=image.getSize();
  if(!w||!h)throw Error('图片无法解码');
  const side=Math.min(w,h);
  return image.crop({x:Math.floor((w-side)/2),y:Math.floor((h-side)/2),width:side,height:side}).resize({width:16,height:16,quality:'best'}).toBitmap();
 });
}
function scores(sample,refs){
 return refs.map(ref=>{
  let diff=0,n=0;
  for(let y=2;y<=13;y++)for(let x=2;x<=13;x++)for(let c=0;c<3;c++){
   const i=(y*16+x)*4+c;
   diff+=Math.abs(ref[i]-sample[i]);n++
  }
  return Math.round(10*diff/n)/10;
 });
}
async function measure({t,wc},refs,noteId){
 const results=[];
 t.guard();wc.sendInputEvent({type:'mouseMove',x:120,y:65});
 const count=await t.call(()=>document.querySelectorAll('.format-img img.preview').length);
 if(!count||count>refs.length)throw Error('原帖图片数量超出预期，禁止删除');
 for(let i=0;i<count;i++){
  const box=await t.call(({i,noteId})=>{
   if(location.pathname!=='/publish/update'||new URLSearchParams(location.search).get('id')!==noteId)return null;
   const img=document.querySelectorAll('.format-img img.preview')[i];
   if(!img?.naturalWidth)return null;
   img.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
   const r=img.getBoundingClientRect();
   if(r.width<45||r.height<45||Math.abs(r.width-r.height)>2||r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight)return null;
   return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)};
  },{i,noteId});
  if(!box)throw Error('无法读取第 '+(i+1)+' 张预览');
  await t.wait(190);t.guard();
  const pic=await wc.capturePage(box);
  if(pic.isEmpty())throw Error('预览不可见');
  results.push(scores(pic.resize({width:16,height:16,quality:'best'}).toBitmap(),refs));
 }
 return results;
}
module.exports={refs,measure,scores};
