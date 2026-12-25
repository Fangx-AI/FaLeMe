'use strict';
require('./publish-direct').clearEnv();
const fs=require('fs');
const {readName}=require('./bridge-editor'),{wait,safe}=require('./bridge-kit');
async function fill(page,f,sel,value){
 const ok=await f.evaluate(s=>{const a=[...document.querySelectorAll(s)].filter(e=>e.clientWidth);if(a.length!==1)return false;const e=a[0];if((e.value??e.innerText).trim())return false;e.focus();return document.activeElement===e},sel);
 if(!ok)throw Error('编辑器非空或不可用，已停止');
 await page.keyboard.sendCharacter(value);
 await new Promise(r=>setTimeout(r,450));
 if(!await f.evaluate(({s,v})=>{const e=document.querySelector(s);return (e.value??e.innerText).replace(/[\u200b\ufeff]/g,'').trim()===v},{s:sel,v:value}))throw Error('回读失败，请核对稿件');
}
async function prepare(page,{form,file,name,login,watch},stage){
 const home='https://channels.weixin.qq.com/platform/home';
 const navigate=url=>page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
 const poll=async(fn,ms,msg)=>{
  const end=Date.now()+ms;
  while(Date.now()<end&&!page.isClosed()){
   try{const result=await fn();if(result)return result}catch(e){if(!/context|navigat|detached/i.test(e.message))throw e}
   await wait(550);
  }
  throw Error(msg)
 };
 stage(login?'请在 Chrome 视频号助手扫码并在手机上确认':'核对视频号昵称');
 await navigate(home);
 const nick=await poll(()=>safe('sph',page.url())&&page.evaluate(readName,'sph'),login?240000:25000,'未能确认视频号，请先扫码登录');
 if(name&&nick!==name)throw Error('视频号昵称不匹配，请检查账号');
 if(login)return {nick};
 if(watch)return {nick,receipt:await require('./release-channels').review(page,watch)};
 const size=fs.statSync(file).size;
 if(!size||size>512*1024*1024||!/\.(mp4|mov)$/i.test(file))throw Error('请选择 512 MB 内的 MP4 或 MOV');
 stage('正在打开视频号编辑器');
 const target='https://channels.weixin.qq.com/platform/post/create';
 await navigate(target);
 const frame=()=>safe('sph',page.url())&&page.frames().find(f=>safe('sph',f.url())&&new URL(f.url()).pathname==='/micro/content/post/create');
 const f=await poll(frame,30000,'未找到官方编辑器');
 const unique=()=>document.querySelectorAll('input[type=file][accept*="video"]').length===1;
 await poll(()=>f.evaluate(unique),30000,'未找到上传入口');
 const input=await f.evaluateHandle(()=>document.querySelector('input[type=file][accept*="video"]'));
 if(f!==frame()||!await input.evaluate(e=>e&&!e.files.length&&!document.querySelector('.post-media-preview-wrap')&&!document.querySelector('input[placeholder*="短标题"]')?.value&&!document.querySelector('.input-editor')?.innerText.trim()))throw Error('已有其他内容，已停止');
 stage('正在上传视频，等待平台生成封面');
 await input.asElement().uploadFile(file);
 await poll(()=>f.evaluate(()=>document.querySelector('.cover-preview-wrap img')?.naturalWidth>0&&[...document.querySelectorAll('video')].some(e=>e.videoWidth&&e.clientWidth)),180000,'视频尚未就绪，请检查官方页面');
 if(frame()!==f)throw Error('编辑器已切换');
 await fill(page,f,'input[placeholder*="短标题"]',form.title);
 if(form.body)await fill(page,f,'.input-editor[contenteditable]',form.body);
 await require('./release-page').setOptions((fn,v)=>f.evaluate(fn,v),wait,'sph',form);
 stage('核对标题、描述和视频预览');
 const result=await f.evaluate(require('./release-page').check,{form,p:'sph',name});
 if(result.error)throw Error(result.error);
 const detail=result.detail;
 return {nick,detail};
}
async function launch({profile,exe,login}){
 const b=await require('puppeteer-core').launch({executablePath:exe,userDataDir:profile,headless:false,defaultViewport:null,args:['--window-size=1420,900','--no-first-run','--disable-sync','--no-proxy-server',...(login?[]:['--start-minimized'])]});
 const page=(await b.pages())[0]||await b.newPage();
 return {b,page};
}
if(require.main===module&&process.send){
 let browser,page,closing=false,act;
 const send=msg=>{if(process.connected)process.send(msg)};
 const close=async()=>{if(closing)return;closing=true;await browser?.close().catch(()=>{});process.exit(0)};
 process.once('disconnect',close);
 process.on('message',async m=>{
  if(m.type==='stop')return close();
  if(m.type==='show'&&page){
   try{
    const client=await page.createCDPSession();
    const {windowId}=await client.send('Browser.getWindowForTarget');
    await client.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'normal'}});
    await client.detach();await page.bringToFront();
   }catch{}
   return;
  }
  if(m.type==='action'&&act){
   try{send({answer:m.seq,value:await act(m.action)})}catch(e){send({answer:m.seq,problem:/^[一-龥]/.test(e.message)?e.message.slice(0,90):'视频号回执未核实'})}
   return;
  }
  if(m.type!=='start'||browser)return;
  try{
   const r=await launch(m);browser=r.b;page=r.page;
   browser.once('disconnected',close);page.once('close',close);
   const result=await prepare(page,m,stage=>send({stage}));
   if(m.release&&!m.watch)act=require('./release-channels').session(page,m);
   send({result});
  }catch(e){
   const msg=/already running/.test(e.message)?'此账号窗口正被使用，请先关闭视频号窗口':e.message.split('\n')[0];
   send({error:/^[一-龥][^:/\\]{0,70}$/.test(msg)?msg:'视频号窗口未就绪，请检查 Chrome 或登录状态',fatal:!browser});
  }
 });
}
module.exports={launch,prepare};
