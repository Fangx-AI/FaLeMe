module.exports=function page({p,name,title,body,phase,ai}){
 const z=p==='zhihu',many=s=>[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length);
 const one=(s,text)=>{const r=many(s).filter(e=>!text||e.innerText.trim()===text);return r.length===1?r[0]:null};
 const urlOk=z?location.origin==='https://zhuanlan.zhihu.com'&&/^\/(write|p\/\d+\/edit)\/?$/.test(location.pathname):location.origin==='https://mp.toutiao.com'&&location.pathname==='/profile_v4/graphic/publish';
 const who=z?document.querySelector('.AppHeader-profileAvatar')?.alt==='点击打开'+name+'的主页':document.querySelector('.user-panel')?.textContent.includes('，'+name+'查看成长权益');
 const t=one(z?'.WriteIndex-titleInput textarea':'.editor-title textarea'),b=one(z?'.public-DraftEditor-content':'.ProseMirror');
 if(!urlOk||!who||!t||!b)return {error:'编辑器或昵称未确认'};
 const clean=v=>v.normalize('NFC').replace(/[\s\u200b]/g,'');
 const copy=b.cloneNode(true);if(!z)copy.querySelectorAll(".syl-placeholder").forEach(e=>e.remove());const val=copy.textContent,okT=t.value===title,okB=clean(val)===clean(body);
 const info={okT,okB,chars:val.length,lines:b.children.length,tail:document.body.innerText.slice(-190)};
 if(phase==='state')return info;
 if((t.value&&!okT)||(clean(val)&&!okB)||b.querySelector('img,video,iframe'))return {error:'稿件回读不符或已有其他内容'};
 if(phase==='title'||phase==='body'){
  if(phase==='title'?okT:okB)return {done:true};
  const e=phase==='title'?t:b;e.focus();
  if(e===b){const range=document.createRange();range.selectNodeContents(b);range.collapse(true);getSelection().removeAllRanges();getSelection().addRange(range)}
  return {focus:document.activeElement===e};
 }
 if(!okT||!okB)return {error:'标题或正文不完整'};
 if(z){
  const mark=many('button.InputLike').find(e=>/包含\s*AI\s*辅助创作|无声明/.test(e.innerText));
  if(!mark||!!ai!==/包含\s*AI\s*辅助创作/.test(mark.innerText))return {error:'知乎声明未确认'};
 }else{
  const label=txt=>one('label.byte-checkbox,label.byte-radio',txt),checked=e=>e?.matches('.byte-radio')?!!e.querySelector('.byte-radio-inner.checked'):!!e?.querySelector('input')?.checked;
  const fields=[[label('无封面'),true],[label('不投放广告'),true],[label('头条首发'),false],[one('.form-tuwen_wtt_trans label'),false],[label('引用AI'),!!ai]];
  for(const [e,on] of fields){
    if(!e)return {error:'缺少头条设置'};
    if(checked(e)!==on){
     
     return {error:'请检查'+e.innerText};
    }
  }
 }
 const count=z?/字数：\s*[1-9]\d*/.test(document.body.innerText):/共\s*[1-9]\d*\s*字/.test(document.body.innerText);
 if(!z&&(phase==='confirm'||phase==='final')){const end=one('.publish-footer-content button','确认发布');const preview=!!end&&!end.disabled&&count&&!!one('.publish-footer-content button','返回编辑')&&!many('.byte-modal').length;if(phase==='final'&&preview){end.click();return {clicked:true}}return {preview}} const btn=z?one('button','发布'):one('button.publish-btn','预览并发布');
 const ready=!!btn&&!btn.disabled&&count&&!/保存失败|保存中|验证码|安全验证/.test(document.body.innerText)&&!many('[role=dialog],.byte-modal,.Modal').length;
 if(phase==='publish'&&ready){btn.click();return {clicked:true}}
 return {ready,count};
}