'use strict';
function isMetric(value){
 return /^(?:(?:累计|昨日|今日|近期|本月|总|近[0-9]+天)?(?:百度搜索量|投稿量|发文量|总览|推荐量|阅读(?:[（(]播放[）)])?量|播放量|互动量|粉丝数|收益|展现量|年度累计总收益|作品数|阅读数|数据总览|数据概览)|最新作品|近期数据|更多|切换|退出账号|账号设置|百家号设置|当前等级)$/.test(String(value??'').replace(/\s/g,''));
}
// Executed only against the creator's top-level page. No card text or positional guesses.
function menu(hover){
 const empty={name:'',avatar:'',confident:false};
 if(location.origin!=='https://baijiahao.baidu.com'||/login|passport/.test(location.pathname))return empty;
 const nodes=s=>[...document.querySelectorAll(s)];
 const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible'&&!e.closest('[aria-hidden=true],[hidden]');
 const clean=s=>String(s||'').replace(/[\u200b\ufeff]/g,'').trim();
 const names=new Set();
 const pick=s=>{
  const name=clean(s).replace(/^(?:早上好|上午好|中午好|下午好|晚上好|你好)\s*[,，]\s*/,'');
  if(name&&name.length<=24&&!/[\r\n]|退出账号|当前等级|账号设置|切换账号|百家号设置|验证码|登录|1[3-9]\d{9}/.test(name))names.add(name);
 };
 for(const e of nodes('.avatar-top-area .user-name,.avatar-top-area .nickname,.account-menu .user-name,.avatar-popover .user-name,.user-popover .user-name')){
  if(visible(e))pick(e.innerText);
 }
 for(const e of nodes('header span,header div,.avatar-top-area span,.avatar-top-area div,[role=menu] span,[role=menu] div,.ant-popover span,.ant-popover div')){
  if(!visible(e)||e.childElementCount>2)continue;
  const text=clean(e.innerText);
  if(!/^(?:早上好|上午好|中午好|下午好|晚上好|你好)\s*[,，]\s*[^\n]{1,24}$/.test(text))continue;
  let host=e.parentElement;
  for(let i=0;i<6&&host;i++,host=host.parentElement){
   const body=host.innerText||'';
   if(body.length>700)break;
   if(/退出账号|当前等级|百家号设置/.test(body)){pick(text);break}
  }
 }
 if(names.size===1)return {name:[...names][0],confident:true,avatar:''};
 if(!names.size&&hover){
  const anchors=nodes('[class$="-avatar"] [class*="avatar-inner"]').filter(visible);
  const controls=anchors.length?anchors:nodes('.avatar-top-area,header .avatar-wrapper,header .user-avatar,.header .avatar-wrapper').filter(visible);
  if(controls.length===1)for(const type of ['mouseover','mouseenter'])controls[0].dispatchEvent(new MouseEvent(type,{bubbles:type==='mouseover',view:window}));
 }
 return empty;
}
module.exports={menu,isMetric};
