'use strict';
const article=require('./article-publish');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const host='https://baijiahao.baidu.com';
function isEditor(raw){
 try{const u=new URL(raw);return u.origin===host&&u.pathname==='/builder/rc/edit'&&(!u.searchParams.has('type')||u.searchParams.get('type')==='news')}catch{return false}
}
async function call(wc,fn,payload){
 if(wc.isDestroyed()||new URL(wc.getURL()).origin!==host)throw Error('请重新检查百家号登录状态');
 return wc.mainFrame.executeJavaScript('('+fn.toString()+')('+JSON.stringify(payload)+')',true);
}
function layout(){
 const seen=e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;
 return {
  editors:[...document.querySelectorAll('input,textarea,[contenteditable=true],iframe')].filter(seen).slice(0,16).map(e=>[e.tagName,String(e.className).slice(0,70),String(e.placeholder||e.dataset.placeholder||'').slice(0,25),e.clientWidth,e.clientHeight]),
  buttons:[...document.querySelectorAll('button,[role=button]')].filter(seen).map(e=>e.innerText.trim()).filter(t=>t.length<16&&/发布|封面|预览|声明|保存|检查|提交|确认|知道|关闭|图文|确定/.test(t)),
  labels:[...document.querySelectorAll('label,[role=radio],.ant-radio-wrapper,.cheetah-radio-wrapper')].filter(seen).map(e=>e.innerText.trim()).filter(t=>t.length<26&&/封面|单图|三图|无图|AI|智能|声明|自动|原创/.test(t)),
  dialogs:document.querySelectorAll('[role=dialog],.ant-modal,.cheetah-modal').length,
  login:/请登录|扫码登录|安全验证|拖动滑块/.test(document.body.innerText)
 };
}
async function inspect(wc){
 if(!isEditor(wc.getURL()))return {ready:false,reason:'非文章编辑页，请检查登录'};
 const view=await call(wc,article.pageRun,{phase:'look',platform:'baijiahao'});
 const extra=await call(wc,layout,{});
 return {ready:view.title&&view.body&&!view.list,view,extra};
}
module.exports={isEditor,inspect,call,wait};