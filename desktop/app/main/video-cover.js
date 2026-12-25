'use strict';
// Only the cover dialog may receive the image. Never click an editor-level confirmation.
function control({platform,name,action,bytes,filename}){
 const red=platform==='xhs',visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible'&&!e.closest('[inert],[hidden],[aria-hidden=true]');
 const many=(s,root=document)=>[...root.querySelectorAll(s)].filter(visible);
 const who=many(red?'.name-box':'[class^=user-name-]');
 if(location.origin!==(red?'https://creator.xiaohongshu.com':'https://creator.douyin.com')||location.pathname!==(red?'/publish/publish':'/creator-micro/content/post/video')||
    who.length!==1||who[0].innerText.trim()!==(red?name:'@'+name))return {error:'封面页或账号已变化'};
 const sel='[class*="cover" i]',modal='[role=dialog],.d-modal,.d-dialog,[class*="modal-content" i],[class*="modal-wrap" i],[class*="cover-dialog" i],[class*="cover-editor" i]';
 const leaves=a=>a.filter(e=>!a.some(o=>o!==e&&e.contains(o)));
 const dialogs=leaves(many(modal).filter(e=>/封面|裁剪/.test(e.innerText)));
 const other=many('[role=dialog],.d-modal,.d-dialog').some(e=>!dialogs.some(d=>e.contains(d)||d.contains(e)));
 if(other||dialogs.length>1||many('[class*=captcha],iframe[src*=captcha]').length)return {error:'存在其他弹窗，请本人检查'};
 const dialog=dialogs[0];
 const options=(root,pattern)=>leaves(many('span,button,div,[role=button]',root).filter(e=>pattern.test(e.innerText?.trim())&&!e.closest('label,[disabled],[aria-disabled=true],xhs-publish-btn,[contenteditable=true]')));
 if(action==='read'||action==='scroll'){
  if(dialog)return {pending:true};
  const primary=many('[class^=coverControl-]').filter(e=>e.innerText.includes('竖封面3:4'));
  const imgs=red?many('.cover-plugin-preview .cover > .default:not(.operator)'):primary.length===1?[...primary[0].querySelectorAll('img')].filter(e=>e.naturalWidth>0&&e.getClientRects().length&&getComputedStyle(e).visibility==='visible'&&!e.closest('[hidden],[inert]')):many(sel+' img,img'+sel+',video[poster],'+sel).filter(e=>e.offsetWidth>=42&&e.offsetHeight>=42);
  const src=e=>e.currentSrc&&e.tagName==='IMG'&&e.naturalWidth?e.currentSrc:e.poster||getComputedStyle(e).backgroundImage;
  const a=leaves(imgs.filter(e=>src(e)&&src(e)!=='none'&&!e.closest('[class*=avatar i]')&&e.tagName!=='INPUT'));
  if(!a.length)return {pending:true};
  const stamp=JSON.stringify(a.map(src));
  if(action==='scroll')a[0].scrollIntoView({block:'center',behavior:'instant'});
  return {stamp,boxes:a.map(e=>{const r=e.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)}})
    .filter(r=>r.x>=0&&r.y>=0&&r.width+r.x<=innerWidth&&r.y+r.height<=innerHeight)};
 }
 if(action==='open'){
  if(dialog)return {ok:true};
  if(red){
   const a=many('.cover-plugin-preview .cover-edit-entry').filter(e=>e.innerText.trim()==='编辑封面');
   if(!a.length)return {pending:true};
   if(a.length!==1)return {error:'未找到唯一小红书封面入口'};
   a[0].click();return {ok:true};
  }
  const vertical=many('[class^=coverControl-]').filter(e=>e.innerText.includes('竖封面3:4'));
  if(vertical.length===1){
   const b=vertical[0].querySelector('[class^=cover-]');
   if(!b||!visible(b))return {error:'竖封面入口未就绪'};
   b.click();return {ok:true};
  }
  const hits=options(document,/^(编辑封面|设置封面|修改封面|选择封面|更换封面|上传封面)$/).filter(e=>e.closest(sel));
  if(hits.length!==1)return {error:'未找到唯一封面编辑入口'};
  hits[0].click();return {ok:true};
 }
 if((action==='find'||action==='attach')&&!dialog)return {pending:true};
 const root=dialog||document;
 if(action==='apply'){
  if(!dialog)return {closed:true};
  if(red){
   const controls=many('.cover-modal.main-cover-editor-modal .bottom-content button').filter(e=>e.innerText.trim()==='完成'&&!e.disabled);
   if(controls.length!==1||!many('.cover-modal .uploaded-thumbnail').length)return {pending:true};
   controls[0].click();return {ok:true};
  }
  if(dialog.innerText.includes('设置竖封面')){
   const buttons=many('button',dialog).filter(e=>e.innerText.trim()==='完成'&&!e.disabled);
   if(buttons.length!==1||/发布|协议|验证码/.test(dialog.innerText))return {pending:true};
   buttons[0].click();return {ok:true};
  }
  const hits=options(dialog,/^(确定|完成|保存封面|应用|确认)$/);
  if(hits.length!==1||/发布|声明|协议|验证码/.test(dialog.innerText))return {pending:true};
  hits[0].click();return {ok:true};
 }
 const videoDialog=!red&&dialog?.innerText.includes('设置竖封面')&&dialog.innerText.includes('上传封面');
 if(!red&&!videoDialog)return {pending:true};
 const scope=videoDialog?'[class^=selectArea-] .semi-upload input.semi-upload-hidden-input[type=file]':'input[type=file]';
 const inputs=[...root.querySelectorAll(scope)].filter(e=>!e.disabled&&!e.multiple&&(dialog||e.closest(sel))&&/image|png|jpe?g/i.test(e.accept)&&!/video|mp4/i.test(e.accept));
 if(inputs.length!==1||inputs[0].files.length)return {pending:true};
 if(action==='find')return {ok:true};
 if(action!=='attach'||!bytes)return {error:'封面入口已变化'};
 const dt=new DataTransfer(),input=inputs[0];
 dt.items.add(new File([Uint8Array.from(atob(bytes),v=>v.charCodeAt(0))],filename,{type:/\.png$/i.test(filename)?'image/png':'image/jpeg'}));
 input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return {ok:true};
}
// Compare a downsampled centre crop against the hidden editor screenshot.
// Reject a placeholder, a different frame or a heavily obscured preview.
function similar(a,b){
 let err=0,n=0,total=0;
 for(let y=2;y<14;y++)for(let x=2;x<14;x++){
  const i=4*(y*16+x);
  const diff=(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]))/3;
  n++;err+=diff;total+=diff<30?1:0;
 }
 return err/n<21&&total/n>0.8;
}
function matches(image,shot){
 const {width:w,height:h}=image.getSize(),s=shot.getSize();
 if(!w||!h||!s.width||!s.height)return false;
 const scale=Math.min(w/s.width,h/s.height),width=Math.round(s.width*scale),height=Math.round(s.height*scale);
 const cropped=image.crop({x:Math.floor((w-width)/2),y:Math.floor((h-height)/2),width,height});
 const sample=i=>i.resize({width:16,height:16,quality:'best'}).toBitmap();
 return similar(sample(cropped),sample(shot));
}
async function apply(t,wc,row,file){
 const {platform,name}=row;
 const step=async(action,data)=>{const r=await t.call(control,{platform,name,action,...data});if(r.error)throw Error(r.error);return r};
 if(!file)return null;
 const bytes=require('fs').readFileSync(file);
 if(require('crypto').createHash('sha256').update(bytes).digest('hex')!==row.form.cover.sha)throw Error('封面已变更');
 const image=require('electron').nativeImage.createFromBuffer(bytes);
 if(image.isEmpty())throw Error('无法读取封面');
 if(!(await step('find')).ok){
  if(platform==='xhs'){
   await t.until(async()=>{
   const pt=await t.call(()=>{
    const a=[...document.querySelectorAll('.cover-plugin-preview .cover > .default:not(.operator)')].filter(e=>e.getClientRects().length);
    if(a.length!==1)return null;
    const e=a[0];e.scrollIntoView({block:'center',behavior:'instant'});
    const r=e.getBoundingClientRect();
    const x=Math.floor(r.left+r.width/2),y=Math.floor(r.top+r.height/2);
    if(!e.closest('.cover')?.contains(document.elementFromPoint(x,y)))return null;
    return {x,y};
   });
   if(!pt)return false;
   wc.sendInputEvent({type:'mouseMove',...pt});await t.wait(500);
   return (await step('open')).ok;
   },'小红书主封面编辑入口未就绪或被遮挡',15000);
  }else await step('open');
 }
 await t.until(async()=>(await step('find')).ok,'未找到唯一的自定义封面上传框',platform==='xhs'?30000:10000);
 if(!(await step('attach',{filename:row.form.cover.name,bytes:bytes.toString('base64')})).ok)throw Error('封面输入框变化，已停止');
 await t.wait(platform==='xhs'?4500:2200);
 await t.until(async()=>{const r=await step('apply');return r.ok||r.closed},'封面需额外确认，已停止',platform==='xhs'?45000:12000);
 if(platform==='douyin'){
  await t.wait(650);
  await t.until(async()=>t.call(()=>{
   const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible';
   const modals=[...document.querySelectorAll('[class*="modal-content"],[role=dialog]')].filter(visible);
   const prompt=modals.filter(e=>e.className.includes('verticalSupoortDualCoverModal')&&e.innerText.includes('设置横封面获更多流量'));
   if(prompt.length===1){
    const skip=[...prompt[0].querySelectorAll('button')].filter(e=>visible(e)&&e.innerText.trim()==='暂不设置'&&!e.disabled);
    if(skip.length===1)skip[0].click();
    return false;
   }
   if(modals.length)return false;
   const tabs=[...document.querySelectorAll('[class^=tabContainer-] [class^=tabItem-]')].filter(e=>visible(e)&&e.innerText==='预览视频');
   if(![...document.querySelectorAll('[class^=user-name-]')].some(visible)&&tabs.length===1){tabs[0].click();return false}
   return true;
  }),'竖封面设置或视频预览未恢复',25000);
 }
 await t.until(async()=>!(await step('read')).pending,'封面仍在编辑中，已停止',35000);
 return verify(t,wc,row,image);
}
async function verify(t,wc,row,image){
 const step=async action=>{const r=await t.call(control,{platform:row.platform,name:row.name,action});if(r.error)throw Error(r.error);return r};
 wc.sendInputEvent({type:'mouseMove',x:10,y:10});await t.wait(950);
 const stamp=await t.until(async()=>{
  if(!(await step('scroll')).stamp)return false;
  await t.wait(250);
  const r=await step('read');
  for(const box of r.boxes||[]){
   t.guard();
   if(matches(image,await wc.capturePage(box,{stayHidden:true}))&&r.stamp===(await step('read')).stamp)return r.stamp;
  }
  return false;
 },'自定义封面与平台预览未能匹配，未提交',65000);
 return async()=>{if((await step('read')).stamp!==stamp)throw Error('自定义封面预览发生变化，未提交')};
}
module.exports={control,similar,apply,verify,matches};
