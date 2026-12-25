'use strict';
const {call,wait}=require('./sohu-editor'),page=require('./sohu-page'),upload=require('./sohu-upload'),{identify}=require('./sohu-account');
async function prepare({wc,item,identity,stop,progress}){
 const guard=()=>{if(stop()||wc.isDestroyed())throw Error('已停止')};
 const run=async phase=>{guard();const r=await call(wc,page,{...item,phase,name:identity.name});if(r.error)throw Error(r.error);return r};
 progress('正在打开图文编辑器');
 if(!wc.getURL().startsWith('https://mp.sohu.com/mpfe/v4/contentManagement/first/page')){
  const actual=await identify(wc);
  if(actual.name!==identity.name||actual.titles.includes(item.title))throw Error('账号变化或已有同名作品');
 }
 guard();
 const resume=identity.drafts?.includes(item.title);
 if(resume){
  if(!await call(wc,title=>{
   const nodes=[...document.querySelectorAll('.content-item .title a')].filter(e=>e.innerText.trim()===title);
   if(nodes.length!==1)return false;
   const e=nodes[0].closest('.content-item');
   if(e?.querySelector('.status-view-icon')?.innerText!=='草稿')return false;
   const edit=[...e.querySelectorAll('.item-btn')].find(e=>e.innerText==='编辑');
   edit?.click();return !!edit
  },item.title))throw Error('草稿状态变化');
 }else if(!await call(wc,({name,title})=>{
  if([...document.querySelectorAll(".content-item .title a")].some(e=>e.innerText.trim()===title))return false;
  const btn=document.querySelector('button.publish-btn');
  if(document.querySelector('.user-name')?.innerText.trim()!==name||btn?.innerText.trim()!=='发布内容')return false;
  btn.click();return true;
 },{name:identity.name,title:item.title}))throw Error('已有同名作品或未找到发布内容入口');
 for(let i=0;i<95;i++){guard();await wait(540);if(await call(wc,()=>!!document.querySelector('.ql-editor')&&/今天还能发\s*[1-9]\d*\s*篇/.test(document.body.innerText)).catch(()=>false))break}
 await wait(1300);
 progress('正在填写并回读稿件');
 if(resume){await wait(3000);const check=await run('resume');if(!check.match)throw Error('同名草稿内容不同')}
 for(const field of ['title','body']){
  const r=await run(field);if(r.done)continue;
  if(!r.focus)throw Error('编辑器未获得焦点');
  await wc.insertText(field==='body'?item.body.replace(/\n{2,}/g,'\n'):item.title);await wait(850);
 }
 await run('declare');await wait(720);progress('设置创作声明和封面');
 if(!(await run('cover')).existing){await wait(1250);
 await run('local');await wait(1000);guard();
 await call(wc,upload,item);
 for(let i=0;i<62;i++){await wait(650);const s=await run('crop');if(s.closed||s.done)break}
 await wait(3100); }
 for(let n=0;n<54;n++){if((await run('ready')).ready)return;await wait(650)}
 throw Error('封面、可见范围或保存状态未确认，未提交')
}
async function submit({wc,item,identity,stop,progress,beforeClick}){
 const payload={...item,name:identity.name};
 if(stop())throw Error('已停止');
 const state=await call(wc,page,{...payload,phase:'ready'});
 if(!state.ready)throw Error(state.error||'未就绪');
 progress('正在提交至搜狐号');
 beforeClick();
 const action=await call(wc,page,{...payload,phase:'publish'});
 if(!action.clicked)throw Error(action.error||'请检查作品管理');
 for(let i=0;i<110;i++){
  await wait(i<12?280:600);
  if(stop())throw Error('点击后已中断，请核实');
  const r=await call(wc,({title,name})=>{
   const visible=e=>e.getClientRects().length;
   if(document.querySelector('.user-name')?.innerText.trim()!==name)return null;
   const alerts=[...document.querySelectorAll('.el-message,.mt-message,.el-notification,.mt-notification,.el-dialog,.el-message-box,.mt-dialog,[role=alert],[role=dialog],[class*=toast]')].filter(visible).map(e=>e.innerText.trim()).join(' ');
   if(/发布失败|未能发布|请填写|请上传|请设置|超出上限|验证码|安全验证/.test(alerts))return {error:'平台提示 '+alerts.slice(0,58)};
   if(/发布成功|提交成功|已提交审核|发表成功|文章发布成功/.test(alerts))return {submitted:true,status:'已提交，待核实上线'};
   const links=[...document.querySelectorAll('.content-item .article-content-info .title a')].filter(e=>visible(e)&&e.innerText.trim()===title);
   if(links.length===1&&/审核中|已发布|待审核|发布中|阅读|未通过/.test(links[0].closest('.content-item').querySelector('.status')?.innerText||''))return {submitted:true,status:'已在作品列表，待核实上线'};
   if(iAmDialog())return {notice:alerts.slice(0,90)};
   function iAmDialog(){return !!alerts&&[...document.querySelectorAll('.el-dialog,.el-message-box,.mt-dialog,[role=dialog]')].some(visible)}
  },payload).catch(()=>null);
  if(r?.submitted)return r;
  if(r?.error||r?.notice&&i>15)throw Error(r.error||r.notice);
 }
 if(!stop()&&wc.getURL().startsWith('https://mp.sohu.com/mpfe/v4/contentManagement/first/page')){
  progress('正在重新读取作品列表，未重复提交');
  const {name,results:[hit]}=await require('./sohu-review').review(wc,[item.title]);
  if(name===identity.name&&hit?.matched&&['已发布','审核中','发布中','待审核','未通过'].includes(hit.status)&&Math.abs(Date.now()-Date.parse(hit.time.replace(' ','T')+'+08:00'))<600000)return {submitted:true,status:hit.status};
 }
 throw Error('未确认平台回执，请检查作品列表，勿重发');
}
module.exports={prepare,submit};