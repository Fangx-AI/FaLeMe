'use strict';
// Runs only within the Baijiahao article editor in the selected FaLeMe account.
function page({phase,title,body,ai,index,cover}){
 if(location.origin!=='https://baijiahao.baidu.com'||location.pathname!=='/builder/rc/edit')return {error:'已离开发文编辑器'};
 const many=(sel,root=document)=>[...root.querySelectorAll(sel)];
 const visible=e=>!!(e&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none');
 const clean=v=>String(v||'').normalize('NFC').replace(/[\u200b\ufeff]/g,'').replace(/\s+/g,' ').trim();
 const one=(s,label,root)=>{const items=many(s,root).filter(e=>visible(e)&&clean(e.innerText)===label);return items.length===1?items[0]:null};
 const btn=(label,root)=>one('button',label,root);
 const label=s=>one('label',s);
 const checked=s=>label(s)?.querySelector('input')?.checked;
 const dialog=many('.cheetah-modal,[role=dialog]').filter(visible).at(-1);
 const ts=many('div[class*="FeEditorApp"][contenteditable=true]').filter(visible);
 const t=ts.length===1?ts[0]:null;
 const frames=many('iframe[id^=ueditor]').filter(visible);
 const b=frames.length===1?frames[0].contentDocument?.body:null;
 const text=e=>clean(e?.innerText);
 const words=document.querySelector('.word-count-holder')?.innerText||'';
 const count=Number(words.match(/字数\s*(\d+)/)?.[1]||0);
 const tv=text(t),bv=text(b),okT=tv===clean(title),okB=bv.replace(/\u200d+$/,'').replace(/\s/g,'')===clean(body).replace(/\s/g,'');
 const coverImage=document.querySelector('img[class*="coverImg"]');
 const state={editor:!!t&&!!b?.isContentEditable,okT,okB,nTitle:tv.length,nBody:bv.length,count,hasCover:!!coverImage?.naturalWidth,ai:checked('采用AI生成内容'),podcast:checked('自动生成播客'),saved:words.includes('已保存'),dialog:!!dialog};
 if(phase==='state')return state;
 if(!state.editor)return {error:'未找到可用的标题或正文编辑器'};
 if(phase==='focus'){
   if((tv&&!okT)||(bv&&!okB))return {error:'编辑器中有另一篇稿件，已保留'};
   if(dialog)return {error:'请先处理页面提示'};
   const el=okT?b:t;
   if(okB&&okT)return {done:true};
   const doc=el.ownerDocument;el.focus();
   const sel=doc.getSelection(),range=doc.createRange();range.selectNodeContents(el);sel.removeAllRanges();sel.addRange(range);
   return {target:doc.activeElement===el?(el===b?'body':'title'):null};
 }
 if(!okT||!okB)return {error:'标题或正文不一致，停止提交'};
 if(phase==='settings'){
  if(dialog)return {error:'页面有弹窗，未修改设置'};
  for(const [name,value] of [['自动生成播客',false],['采用AI生成内容',ai],['单图',true]]){
   const node=label(name)?.querySelector('input');
   if(node&&node.checked!==value){if(node.disabled)return {error:name+'无法调整'};node.click();return {changed:name}}
  }
  if(ai&&state.ai!==true)return {error:'未找到 AI 声明'};
  if(checked('来源说明'))return {error:'需核实已选的来源说明'};
  return {done:true};
 }
 if(phase==='cover'){
   if(dialog)return {error:'封面窗口被遮挡'};
   const root=label('单图')?.closest('.cheetah-form-item');
   const change=btn('更换',root||document)||many('button[class*="btn"]').find(e=>e.innerText.trim()==='更换'&&e.closest('[class*="hoverOverlay"]'));
   const upload=root&&many('[class*="upload"],[class*="Upload"],[class*="coverAdd"],[class*="addCover"]').find(e=>root.contains(e)&&visible(e)&&/添加封面|上传封面|选择封面|添加图片|上传图片/.test(e.innerText));
   const pick=root&&many('span,div,button',root).filter(e=>visible(e)&&clean(e.innerText)==='选择封面').at(-1);const target=change||pick||upload;
   if(!target)return {error:'未识别封面入口'};
   target.click();return {done:true};
 }
 if(phase==='upload'){
   const input=dialog?.querySelector('input[type=file][accept*="image"]');
   if(!input)return {error:'未找到封面上传框'};
   const c=document.createElement('canvas');c.width=1440;c.height=1080;
   const g=c.getContext('2d');
   const [bg,accent]=[['#142638','#f9c669'],['#203c38','#d1e59a'],['#312e4e','#c4b7fc'],['#552725','#ffbd8a'],['#0a3950','#90dcd6']][index%5];
   g.fillStyle=bg;g.fillRect(0,0,1440,1080);
   g.fillStyle=accent;g.fillRect(106,128,58,10);g.font='bold 43px "Microsoft YaHei"';
   g.fillText(cover?.series||'创作笔记',106,214,1220);
   const lines=cover?.lines||Array.from(title).join('').match(/.{1,10}/gu);
   g.textBaseline='middle';g.font='bold 118px "Microsoft YaHei"';
   lines.forEach((x,i)=>{g.fillStyle=i===lines.length-1?accent:'#fffdf4';g.fillText(x,98,540+(i-(lines.length-1)/2)*162,1240)});
   g.fillStyle=accent;g.fillRect(108,871,1220,2);g.font='38px "Microsoft YaHei"';g.fillText(cover?.footer||'图文',108,941,1200);
   const bytes=Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]),ch=>ch.charCodeAt(0));
   const dt=new DataTransfer();dt.items.add(new File([bytes],'cover-'+(index+1)+'.png',{type:'image/png'}));
   input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
   return {bytes:bytes.length};
 }
 if(phase==='crop'){
   if(!dialog)return {closed:true};
   const done=btn('确定 (1)',dialog)||btn('确定(1)',dialog)||btn('确定',dialog);
   if(!done||done.disabled||/上传中|正在处理|上传失败/.test(dialog.innerText))return {waiting:true};
   done.click();return {done:true};
 }
 if(phase==='publish'){
   if(dialog||!count||!state.hasCover||state.podcast||!!state.ai!==ai||!checked('单图'))return {error:'封面、字数、声明或页面状态不符合要求'};
   const publish=btn('发布');
   if(!publish||publish.disabled||publish.getAttribute('aria-disabled')==='true'||!publish.closest('.op-btn-outter-content'))return {error:'发布按钮不唯一或不可用'};
   publish.click();return {clicked:true};
 }
 return {error:'未知操作'};
}
module.exports=page;