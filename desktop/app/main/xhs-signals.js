'use strict';
// Collect only known visual feedback categories; never retain draft text, URLs or account data.
function watch({start=false}={}){
 const key=Symbol.for('studio:editor-signals');
 if(!start&&window[key])return window[key].read();
 const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const modal='[role="dialog"],.d-modal,.d-dialog,[class*="dialog-content"],[class*="modal-content"]';
 const selector=modal+',[role=alert],[role=status],[aria-live],.d-message,.d-toast,.d-notification,[class*=toast],[class*=message-content],[class*=error-tip],[class*=error-msg],[class*=verify],[class*=captcha],[class*=tips-content]';
 const classify=value=>{
  const s=String(value||'').trim();
  if(!s||s.length>800)return '';
  if(/扫码验证|安全验证|请用.*扫码|需要验证身份|请扫码|身份验证|验证后发布|请完成验证|请进行验证|滑动验证|验证已过期|请在.*确认身份/.test(s))return 'verify';
  if(/发布频繁|发布次数|发布上限|操作频繁|发布过于频繁|明天再试/.test(s))return 'limit';
  if(/重复发布|内容重复|已发布过|笔记已存在/.test(s))return 'duplicate';
  if(/未通过|违规|违禁|敏感词|不符合|内容存在问题|请修改后/.test(s))return 'content';
  if(/上传失败|图片异常|请上传图片|图片还在上传|素材处理中/.test(s))return 'media';
  if(/请填写|请输入标题|请先选择|请添加|超出.*限制|字数超过|请先阅读|未勾选/.test(s))return 'validation';
  if(/网络异常|网络错误|网络连接|服务异常|系统繁忙|请稍后再试|发布失败|提交失败|发布异常/.test(s))return 'failed';
  if(/确认发布|继续发布|确定发布|是否发布/.test(s))return 'dialog';
  if(/^(发布成功|笔记发布成功|已发布成功|提交成功|作品已提交审核|笔记已提交审核)[！!。]?$/m.test(s))return 'submitted';
  return '';
 };
 const found=new Set();
 const roots=()=>[document,...[...document.querySelectorAll('xhs-publish-btn')].map(e=>e.shadowRoot).filter(Boolean)];
 const inspect=()=>{
  for(const root of roots()){
   for(const e of root.querySelectorAll(selector)){
    if(!visible(e)||e.closest('.ProseMirror,[contenteditable=true]'))continue;
    const code=classify(e.innerText);
    if(code)found.add(code);else if(e.matches(modal))found.add('dialog');
   }
   for(const e of root.querySelectorAll('iframe'))if(visible(e)&&e.clientHeight>90&&/captcha|verify/i.test(e.src))found.add('verify');
  }
 };
 const read=()=>{
  inspect();
  const signal=['verify','limit','duplicate','content','validation','media','failed','dialog','submitted'].find(k=>found.has(k))||'';
  const button=document.querySelector('xhs-publish-btn');
  return {signal,editor:location.pathname==='/publish/publish',hasButton:!!button,disabled:!!button?.matches('[disabled],[aria-disabled=true]'),focused:document.hasFocus()};
 };
 const first=read();
 if(start){
  window[key]?.stop?.();
  const observer=new MutationObserver(inspect);
  for(const root of roots())observer.observe(root===document?document.body:root,{subtree:true,childList:true,characterData:true});
  const stop=()=>observer.disconnect();
  setTimeout(stop,95000);
  window[key]={read,stop};
 }
 return first;
}
const meaning={verify:'平台要求本人验证',limit:'平台提示发布频率或次数限制',duplicate:'平台提示内容重复，请查原笔记',content:'平台提示内容需调整',validation:'平台提示必填项或确认项未完成',media:'平台提示素材尚未就绪',failed:'平台提示发布或网络异常',dialog:'编辑页有待确认弹窗',submitted:'平台提示提交成功'};
module.exports={watch,meaning};