'use strict';
const {call,wait}=require('./bjh-editor');
async function identify(wc){
 wc.loadURL('https://baijiahao.baidu.com/builder/rc/content').catch(()=>{});
 await wait(1800);
 for(let n=0;n<95;n++){
  if(wc.isDestroyed())break;
  const pos=await call(wc,()=>{
   const e=document.querySelector('[class$="-avatar"] [class*="avatar-inner"]')||document.querySelector('[class$="-avatar"]');
   const r=e?.getBoundingClientRect();
   if(!r?.width||!document.body.innerText.includes('发布作品'))return null;
   return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)];
  },{}).catch(()=>null);
  if(!pos){await wait(500);continue}
  wc.sendInputEvent({type:'mouseMove',x:pos[0],y:pos[1]});await wait(1200);
  const identity=await call(wc,()=>{
   const label=document.querySelector('.avatar-top-area .user-name')?.innerText||document.querySelector('.user-name')?.innerText||'';
   const portrait=document.querySelector('img[class*="-portrait"]')?.src?.split('?')[0]||'';
   const name=label.trim().replace(/^.{1,6}好[，,！!、\s]+/,'').trim();
   const titles=[...document.querySelectorAll('.article-info .title')].map(e=>e.innerText.trim());
   return {name,portrait,titles};
  },{});
  wc.sendInputEvent({type:'mouseMove',x:130,y:130});
  if(identity.name&&identity.name.length<45&&identity.portrait){for(let i=0;i<48;i++){await wait(700);identity.titles=await call(wc,()=>[...document.querySelectorAll('.article-info .title')].map(e=>e.innerText.trim()),{});if(identity.titles.length)break}return identity}
  await wait(600)
 }
 throw Error('无法确认百家号后台昵称，请检查登录');
}
module.exports={identify};