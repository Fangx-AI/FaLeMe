'use strict';
module.exports=function page({phase,title,body,name,ai}){
 const one=(s,txt)=>{const all=[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length&&(!txt||e.innerText.trim()===txt));return all.length===1?all[0]:null};
 if(location.pathname!=='/mpfe/v4/contentManagement/news/addarticle'||one('.user-head .user-name')?.innerText.trim()!==name)return {error:'编辑页账号不符'};
 const clean=s=>s.normalize('NFC').replace(/[\s\u200b]/g,'');
 const t=one('input[placeholder*="请输入标题"]'),b=one('.ql-editor[contenteditable=true]');
 const label=one('label.el-radio',ai?'含有AI生成内容':'无需声明');
 const quota=document.body.innerText.match(/今天还能发\s*(\d+)\s*篇文章/);
 if(!t||!b||!label||!quota)return {error:'编辑页加载未完成'};
 if(!+quota[1])return {error:'今日文章额度用完'};
 const publish=one('li.publish-report-btn.active','发布');
 const okT=t.value===title,okB=clean(b.innerText)===clean(body),declared=!!label.querySelector('input:checked');
 if((t.value&&!okT)||(clean(b.innerText)&&!okB)||b.querySelector('img,iframe,video'))return {error:'有其他草稿或正文回读不符，已停止'};
 if(phase==='resume')return {match:okT&&okB};
 if(phase==='title'||phase==='body'){
  if(phase==='title'?okT:okB)return {done:true};
  const e=phase==='title'?t:b;e.focus();
  if(e===b){const range=document.createRange();range.selectNodeContents(b);range.collapse(true);getSelection().removeAllRanges();getSelection().addRange(range)}
  return {focus:document.activeElement===e}
 }
 if(!okT||!okB)return {error:'稿件回读不完整'};
 if(phase==='declare'){if(!declared)label.click();return {}}
 if(!declared)return {error:'未确认创作声明'};
 if(phase==='cover'){if(one('.cover-button .pic-cover')?.style.backgroundImage.length>20)return {existing:true};const btn=one('.cover-button .upload-tip','上传图片');if(!btn)return {error:'封面入口未就绪'};btn.click();return {}}
 if(phase==='local'){const tab=one('.select-dialog h3','本地上传');if(!tab)return {error:'本地上传入口未就绪'};tab.click();return {}}
 if(phase==='crop'){
   const d=one('.select-dialog .el-dialog'),btn=one('.select-dialog .bottom-buttons .button','确定');
   if(!d)return {closed:true};
   if(/上传失败|格式不支持/.test(d.innerText))return {error:'封面上传失败'};
   if(!btn||/disable/.test(btn.className)||!d.innerText.match(/已选择\s*1\s*张/)||/图片上传中/.test(d.innerText))return {waiting:true};
   btn.click();return {done:true}
 }
 const cover=one('.cover-button .pic-cover');
 const modal=[...document.querySelectorAll('.el-dialog,.mt-dialog,.el-message-box,.v-modal,[role=dialog]')].some(e=>e.getClientRects().length);
 const ready=!!publish&&cover?.style.backgroundImage.length>20&&!modal&&!one('.check-visible-box .mp-check.checked')&&!/保存中|保存失败/.test(document.body.innerText);
 if(phase==='publish'&&ready){publish.click();return {clicked:true}}
 return {ready}
}