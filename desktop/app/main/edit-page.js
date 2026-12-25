'use strict';
// Only the original-note route may be inspected or changed. No link to new publication.
function page({id,name,form,expected,add,select,scroll}){
 const clean=s=>String(s||'').normalize('NFC').replace(/[\u200b\ufeff]/g,'').replace(/\u00a0/g,' ').replace(/\r\n?/g,'\n').trim();
 const text=e=>clean(e?.innerText);
 const all=s=>[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible');
 const one=s=>{const xs=all(s);return xs.length===1?xs[0]:null};
 const params=new URLSearchParams(location.search);
 if(location.origin!=='https://creator.xiaohongshu.com'||location.pathname!=='/publish/update'||params.getAll('id').length!==1||params.get('id')!==id||params.get('noteType')!=='normal'||text(one('.name-box'))!==name)return {error:'原帖 ID、类型或账号不符'};
 if(all('[role=dialog],.d-modal,.d-dialog,.d-modal-mask,[class*=captcha],iframe[src*=verify]').length||/安全验证|请扫码|正在审核|审核中无法|修改次数已/.test(document.body.innerText))return {error:'平台弹窗、审核或验证，已停止'};
 const ed=one('.tiptap.ProseMirror[contenteditable=true]'),head=one('input.d-text[placeholder*="填写标题"]');
 if(!ed||!head||ed.querySelector('img:not(.ProseMirror-separator),video,iframe,[data-mention]'))return {error:'非标准图文编辑器'};
 const links=[...ed.querySelectorAll('a.tiptap-topic[data-topic]')],topics=[],ids=[];
 for(const link of links){
  let tag;try{tag=JSON.parse(link.dataset.topic)}catch{}
  if(!tag?.id||!tag.name||!['#'+tag.name,'#'+tag.name+'[话题]#'].includes(text(link)))return {error:'话题标记不明确'};
  topics.push(tag.name);ids.push(tag.id)
 }
 if(ed.querySelectorAll('a').length!==links.length||JSON.stringify(topics)!==JSON.stringify(form.topics))return {error:'原帖话题有变化'};
 const whole=text(ed),idx=whole.indexOf('#'),description=idx<0?whole:clean(whole.slice(0,idx));
 if((idx<0?'':whole.slice(idx).replace(/\s/g,''))!==links.map(text).join(''))return {error:'仅可编辑话题位于末尾的正文'};
 const ai=text(one('.declaration-control'));
 const album=text(one('.collection-plugin-wrapper .collection-name'))||text(one('.collection-plugin-wrapper .collection-plugin-button'));
 const cards=all('.custom-switch-card').filter(e=>text(e.querySelector('.custom-switch-text-content .has-tips'))==='原创声明');
 const orig=cards.length===1?cards[0].querySelector('input[type=checkbox]'):null;
 if(!orig||orig.checked!==form.original||album!==(form.collection||'选择合集')||!(form.ai?ai==='笔记含AI合成内容':['添加内容类型声明','请选择内容声明','请选择声明','请选择自主声明','请选择'].includes(ai))||!document.body.innerText.includes('公开可见'))return {error:'原帖合集、可见范围、AI 或原创声明未核实'};
 const imgs=all('.format-img img.preview');
 if(!imgs.length||!imgs.every(e=>e.complete&&e.naturalWidth>0&&e.naturalHeight>0)||/^(正在上传|上传中|图片上传失败|上传失败)/m.test(document.body.innerText))return {error:'图片预览未就绪'};
 const urls=imgs.map(e=>e.src);
 const title=clean(head.value);
 const stamp=JSON.stringify([title,description,ids,urls]);
 if(expected&&expected!==stamp)return {error:'编辑页已变化，需重新核对'};
 if((add||select)&&!expected)return {error:'未绑定原帖预检'};
 if(scroll)one('xhs-publish-btn')?.scrollIntoView({block:'nearest',behavior:'instant'});
 if(add){
  const inputs=[...document.querySelectorAll('.img-list input[type=file]')].filter(e=>e.multiple&&!e.disabled&&!e.files.length&&/png/i.test(e.accept)&&/jpg|jpeg/i.test(e.accept));
  if(inputs.length!==1||imgs.length+add.length>9||!add.length)return {error:'追加图片入口不可用'};
  const dt=new DataTransfer();
  for(const [i,x] of add.entries()){
   const bytes=Uint8Array.from(atob(x.data),v=>v.charCodeAt(0));
   if(bytes.length!==x.size)return {error:'补图文件异常'};
   dt.items.add(new File([bytes],String(i+imgs.length+1)+(x.png?'.png':'.jpg'),{type:x.png?'image/png':'image/jpeg'}))
  }
  inputs[0].files=dt.files;inputs[0].dispatchEvent(new Event('change',{bubbles:true}));
 }
 if(select==='title'){head.focus();head.select();if(document.activeElement!==head)return {error:'标题未选中'}}
 if(select==='description'){
  ed.focus();const range=document.createRange();range.selectNodeContents(ed);if(links.length){
   const walker=document.createTreeWalker(ed,NodeFilter.SHOW_TEXT);
   let last;
   while(walker.nextNode()){
    if(links[0].contains(walker.currentNode))break;
    if(clean(walker.currentNode.nodeValue))last=walker.currentNode;
   }
   if(!last)return {error:'找不到独立正文'};
   range.setEnd(last,last.nodeValue.trimEnd().length);
  }
  const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
  if(document.activeElement!==ed||clean(selection.toString()).replace(/\s/g,'')!==description.replace(/\s/g,''))return {error:'无法精确选中正文'};
 }
 if(select==='paste'){
  if(document.activeElement!==ed||clean(getSelection().toString()).replace(/\s/g,'')!==description.replace(/\s/g,''))return {error:'正文选区已变化'};
  const data=new DataTransfer();data.setData('text/plain',form.description);
  if(ed.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true})))return {error:'编辑器未接受正文替换'};
 }
 return {title,description,stamp,ids,count:imgs.length,urls,album,ai,original:orig.checked};
}
module.exports={page};
