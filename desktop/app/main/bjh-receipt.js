'use strict';
module.exports=function receipt({title,confirm}){
 if(location.origin!=='https://baijiahao.baidu.com')return {error:'页面已离开百家号'};
 if(location.pathname==='/builder/rc/clue'&&/提交成功[，, ]*正在审核中/.test(document.body.innerText))return {submitted:true,status:'审核中'};
 const clean=v=>String(v||'').replace(/\s+/g,'').trim();
 const shown=e=>e&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const dialogs=[...document.querySelectorAll('.cheetah-modal,[role=dialog],.cheetah-popconfirm,.cheetah-popover')].filter(shown);
 const notices=[...document.querySelectorAll('[role=alert],.cheetah-message-notice,.cheetah-notification-notice,[class*=toast],[class*="error-message"],.cheetah-form-item-explain-error,[class*="publishSuccess"]')].filter(shown);
 const words=[...notices,...dialogs].map(e=>clean(e.innerText)).join(' ');
 if(/验证码|拖动滑块|安全验证|身份验证|请先登录/.test(words)||document.querySelector('iframe[src*="captcha"]'))return {error:'需要本人完成平台验证'};
 if(/发布失败|发布上限|无法发布|次数已用完|剩余0篇|发文量已达|额度不足|操作频繁|请先上传|内容重复|字数不足|未通过|标题不符合/.test(words))return {error:'百家号提示未通过或有发布限制，请核对'};
 if(/发布成功|发表成功|已提交审核|提交成功|已成功发布/.test(words)&&!/草稿/.test(words))return {submitted:true};
 if(location.pathname==='/builder/rc/content'){
   const matches=[...document.querySelectorAll('a,span,div,h3,p')].filter(e=>shown(e)&&clean(e.innerText)===clean(title));
   for(const el of matches){
    let root=el;
    for(let i=0;i<7&&root;i++,root=root.parentElement){
     const s=clean(root.innerText);if(s.length>480)break;
     if(/未通过|已下架|已撤回|已删除/.test(s))return {error:'作品已撤回、下架或未通过'};
     if(/审核中|待审核|发布中|已发布|已发表/.test(s)&&!s.includes('草稿箱'))return {submitted:true,status:s.match(/审核中|待审核|发布中|已发布|已发表/)[0]};
    }
   }
   return {list:true,matched:matches.length>0};
 }
 if(dialogs.length){
  const dialog=dialogs.at(-1),text=clean(dialog.innerText);
  const buttons=[...dialog.querySelectorAll('button')].filter(shown).filter(e=>!e.disabled);
  const yes=buttons.filter(e=>/^(确认发布|确定发布)$/.test(clean(e.innerText)));
  if(confirm&&yes.length===1&&!/权益|协议|授权|原创|承诺|声明|同步到|风险|违规|验证|扣除|费用/.test(text)&&!dialog.querySelector('input,textarea')&&text.includes(clean(title))){yes[0].click();return {confirmed:true}}
  return {attention:true,buttons:buttons.map(e=>clean(e.innerText).slice(0,15))};
 }
 return {pending:true};
};