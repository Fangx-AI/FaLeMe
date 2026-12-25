'use strict';
// Runs on the new-note page. A tab must actually be reachable at its centre.
function entry({name,switchTab=false,imgs}){
 if(location.origin!=='https://creator.xiaohongshu.com'||location.pathname!=='/publish/publish')return {state:'page'};
 const all=s=>[...document.querySelectorAll(s)];
 const visible=e=>{
  const r=e.getBoundingClientRect(),s=getComputedStyle(e);
  return r.width>0&&r.height>0&&s.visibility==='visible'&&Number(s.opacity)>0&&!e.closest('[hidden],[inert],[aria-hidden="true"]');
 };
 const names=all('.name-box').filter(visible);
 if(names.length!==1||names[0].innerText.trim()!==name)return {state:'account'};
 if(all('[role="dialog"],.d-modal,.d-dialog,.d-modal-mask').some(visible))return {state:'dialog'};
 if(document.querySelector('.format-img img.preview,.tiptap.ProseMirror[contenteditable=true]')||all('input[type=file]').some(e=>e.files?.length))return {state:'occupied'};
 const hits=all('.upload-container .header-tabs .creator-tab').filter(e=>{
  if(!visible(e)||e.innerText.trim()!=='上传图文'||e.matches(':disabled,[aria-disabled="true"]'))return false;
  const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
  return x>=0&&y>=0&&x<innerWidth&&y<innerHeight&&e.contains(document.elementFromPoint(x,y));
 });
 if(hits.length!==1)return {state:hits.length?'ambiguous':'loading'};
 const tab=hits[0];
 if(!tab.classList.contains('active')&&tab.getAttribute('aria-selected')!=='true'){
  if(!switchTab||imgs)return {state:'inactive'};
  tab.click();return {state:'switching'};
 }
 const panel=tab.closest('.upload-container');
 const inputs=[...panel.querySelectorAll('input[type=file]')].filter(e=>e.multiple&&!e.disabled&&!e.closest('[hidden],[inert],[aria-hidden="true"]')&&/png|image\/\*/i.test(e.accept)&&/jpe?g|image\/\*/i.test(e.accept)&&!/video|mp4/i.test(e.accept));
 if(inputs.length!==1)return {state:inputs.length?'inputs':'waiting'};
 const input=inputs[0];
 if(!input.files||input.files.length)return {state:'occupied'};
 if(!imgs)return {state:'ready',multiple:true,files:0};
 const dt=new DataTransfer();
 for(const {name:filename,data} of imgs)dt.items.add(new File([Uint8Array.from(atob(data),v=>v.charCodeAt(0))],filename,{type:/png$/i.test(filename)?'image/png':'image/jpeg'}));
 if(dt.files.length!==imgs.length||!imgs.length)return {state:'invalid'};
 input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
 return {state:'attached'};
}
const problems={
 page:'未进入新建笔记页',account:'发布页账号未核实',dialog:'平台有弹窗，请本人核对',
 occupied:'检测到已有素材或编辑器，保留原稿',ambiguous:'存在多个可操作的图文标签',
 loading:'图文标签未就绪或被遮挡',inactive:'图文标签未激活',inputs:'图文上传框不唯一',
 waiting:'图片上传框尚未就绪'
};
async function openEntry(t,name){
 let switched=false,ready=false,last='loading';
 try{
  return await t.until(async()=>{
   const res=await t.call(entry,{name,switchTab:!switched});
   last=res.state;
   if(last==='ready'&&ready)return res;
   ready=last==='ready';
   if(ready||last==='switching')switched=true;
   if(['occupied','ambiguous','inputs','dialog'].includes(last))throw Error(problems[last]);
   return false;
  },'图文入口等待超时',75000);
 }catch(e){
  if(e.message==='图文入口等待超时')throw Error((problems[last]||'未核实图文入口')+'，未上传');
  throw e;
 }
}
module.exports={entry,openEntry};