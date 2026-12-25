'use strict';
const crypto=require('node:crypto'),{readPage}=require('./comment-page');
const wait=n=>new Promise(r=>setTimeout(r,n));
const pages={xhs:'https://www.xiaohongshu.com/notification',douyin:'https://creator.douyin.com/creator-micro/data/following/comment',toutiao:'https://mp.toutiao.com/profile_v4/manage/comment/all'};
const key=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const identity=(a,r)=>key([a.id,a.platform,a.name,r.person||r.author,r.cover||r.url||r.work,r.hint,r.text,r.quote]);
// Notification image URLs can rotate. Only the original comment id survives
// those changes. Older records have the pending marker on the row alone.
const replyKey=(a,ref)=>key([a.id,a.platform,ref]);
function pendingFor(a,ref){
 if(!ref)return;
 const sentAt=a.commentReplyLedger?.[replyKey(a,ref)];
 return sentAt?{sentAt}:a.comments?.find(x=>x.ref===ref&&x.sending);
}
const busy=new Set();
function account(store,id){
 const a=store.db.accounts.find(a=>a.id===id);
 if(!a||!a.name||a.provisional)throw Error('账号已变化，请重新选择');
 return a
}
function save(store,a,data){
 const prev={...a};Object.assign(a,data);
 try{store.save(true)}catch(err){for(const f in data)if(!Object.hasOwn(prev,f))delete a[f];Object.assign(a,prev);throw err}
}
function merge(a,items,at){
 const prev=new Map((a.comments||[]).map(r=>[r.key||identity(a,r),r]));
 const counts=new Map(),out=[];
 for(const r of items){const id=identity(a,r);counts.set(id,(counts.get(id)||0)+1)}
 // An emoji can be text on the first paint and a replaced image on the next.
 // Only coalesce within the same displayed time and unique person/work scope.
 const scope=r=>a.platform==='xhs'&&r.person&&r.time&&r.cover?key([r.person,r.cover,r.hint,r.quote,r.time]):'';
 const byScope=(arr,s)=>arr.filter(r=>scope(r)===s);
 const variants=(x,y)=>{
  if(x===y)return false;
  const plain=v=>String(v).replace(/\[[^\[\]\s]{1,8}\]$/u,'').trim();
  return plain(x)===plain(y)&&(x==='[表情]'||y==='[表情]'||x===plain(y)||y===plain(x))
 };
 const used=new Set();
 for(const r of items){
  const base=identity(a,r),ambiguous=counts.get(base)>1;
  let id=ambiguous?key([base,r.time,out.length]):base;
  const token=scope(r);
  if(!ambiguous&&!prev.has(id)){const exact=[...prev.values()].filter(x=>identity(a,x)===base&&!x.ambiguous);if(exact.length===1)id=exact[0].key}
  if(token&&!ambiguous&&byScope(items,token).length===1){
   const older=byScope([...prev.values()],token).filter(x=>variants(x.text,r.text)&&!x.ambiguous);
   if(older.length===1){const other=older[0];if(!prev.has(id))id=other.key;else if(!other.handled&&!other.star&&!other.sending&&!other.ref)used.add(other.key)}
  }
  const old=prev.get(id);
  const item={...old,...r,key:id,seenAt:at,firstAt:old?.firstAt||at,ambiguous,answered:!!(old?.answered||r.answered)};
  if(ambiguous){delete item.ref;delete item.handled;delete item.star}
  out.push(item);used.add(id)
 }
 for(const [id,old] of prev)if(!used.has(id)&&(!old.ambiguous||old.star))out.push({...old,key:id});
 return out.filter((r,i)=>i<500||r.star||r.sending)
}
// Only the exact notification row may supply the editor and submit control.
function sendStep({me,row,text,step}){
 const all=(s,e=document)=>[...e.querySelectorAll(s)].filter(x=>x.getClientRects().length&&getComputedStyle(x).visibility==='visible');
 const get=(s,e)=>all(s,e)[0]?.innerText.trim();
 if(location.origin!=='https://www.xiaohongshu.com'||location.pathname!=='/notification'||!get('.notification-page .active')?.startsWith('评论和@')||
 !all('a').some(x=>x.innerText.trim()==='我'&&x.pathname===me)||all('[role=dialog],.reds-alert-mask,[class*=captcha]').length)return false;
 const found=all('.notification-page .tabs-content-container .container').filter(e=>{
  const src=e.querySelector('.extra-image')?.src;
  return src&&new URL(src).pathname.split('!')[0]===row.cover&&e.querySelector('.user-info a')?.pathname===row.person&&get('.user-info a',e)===row.author&&get('.interaction-hint>span:first-child',e)===row.hint&&get('.interaction-content',e)===row.text
 });
 if(found.length!==1)return false;
 const el=found[0];
 if(step==='open'){
  const btn=all('.action-reply',el);if(btn.length!==1||btn[0].innerText.trim()!=='回复')return false;
  btn[0].click();return true;
 }
 const inputs=all('textarea,[contenteditable=true]',el);
 if(inputs.length!==1)return false;
 const input=inputs[0],value=(input.value??input.innerText).trim();
 if(step==='focus'){if(value)return false;input.focus();return document.activeElement===input}
 const send=all('button,[role=button],.send-btn,.submit',el).filter(e=>e.innerText.trim()==='发送'&&!e.disabled&&e.getAttribute('aria-disabled')!=='true');
 if(send.length!==1||value!==text)return false;
 if(step==='send')send[0].click();
 return true;
}

async function session(a,fn){
 const {BrowserWindow}=require('electron');
 if(!BrowserWindow)throw Error('请从发了么桌面版同步评论');
 const p=a.platform,name=a.name,base=pages[p],origin=new URL(base).origin;
 const w=new BrowserWindow({width:1440,height:930,show:false,skipTaskbar:true,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false,partition:'persist:acct-'+a.id.replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80)}});
 const wc=w.webContents;wc.setAudioMuted(true);wc.setWindowOpenHandler(()=>({action:'deny'}));w.on('show',()=>w.destroy());
 const end=Date.now()+110000;
 function guard(){
  if(w.isDestroyed()||Date.now()>end)throw Error('同步超时，已保留本机记录');
  const url=new URL(wc.getURL());
  if(url.origin!==origin||/login|passport|signin|verify/.test(url.pathname))throw Error('请在多开面板核对登录或验证');
  return url;
 }
 async function go(url){
  if(new URL(url).origin!==origin)throw Error('评论入口不匹配');
  await require('./publish-direct').confirm(wc.session,url);
  const loading=wc.loadURL(url).catch(()=>null);
  await Promise.race([loading,wait(6500)]);await wait(450);guard();
 }
 let me,face;
 async function read(mode,find){
  guard();const r=await wc.mainFrame.executeJavaScript('('+readPage+')('+JSON.stringify({p,name,mode,me,face,find})+')');
  if(r?.error)throw Error(r.error);
  return r
 }
 async function until(mode,find,ms=23000){
  const limit=Date.now()+ms;
  while(Date.now()<limit){
   let r;try{r=await read(mode,find)}catch(e){if(!/context|disposed|frame|navigation/i.test(e.message))throw e}
   if(r)return r;
   await wait(520)
  }
  throw Error(mode==='identity'?'未能确认登录昵称，请打开账号核对':'未识别评论列表，原记录已保留，请到官方页核对')
 }
 try{
  if(p==='xhs'){
   await go(base);me=(await until('self')).me;
   await go(origin+me);await until('identity');
   await go(base);await until('switch');await wait(900)
  }else if(p==='douyin'){
   await go(require('./platforms').get(p).homeUrl);face=(await until('identity')).face;await go(base);
  }else await go(base);
  let rows=await until('rows');
  if(!rows.rows.length){await wait(1700);rows=await until('rows')}
  const locate=async r=>{
   if(p!=='xhs'||!r.cover||!r.person||r.ambiguous)throw Error('无法定位唯一笔记');
   await until('locate',r);await wait(1600);
   let info=await until('detail',r,13000);
   const limit=Date.now()+14500;
   while(!info.ref&&Date.now()<limit){await wait(850);const next=await until('detail',r,3000);if(next.url!==info.url)throw Error('笔记已切换，请重新定位');info=next}
   return info;
  };
  const respond=async(row,text,before)=>{
   const step=async step=>{guard();const ok=await wc.mainFrame.executeJavaScript('('+sendStep+')('+JSON.stringify({row,me,text,step})+')');if(!ok)throw Error('无法核实唯一的回复框，请复制草稿到原页回复')};
   await step('open');await wait(650);await step('focus');await wc.insertText(text);await wait(650);await step('check');
   before();await step('send')
  };
  return await fn({rows,locate,respond})
 }finally{if(!w.isDestroyed())w.destroy()}
}
function list(store){
 return {platforms:pages,accounts:store.db.accounts.map(a=>({id:a.id,rows:a.comments||[],at:a.commentsAt||'',status:a.commentSync||null}))}
}
async function run(store,q,guard){
 const a=account(store,q.id);
 if(q.action==='mark'){
  const row=a.comments?.find(r=>r.key===q.key);
  if(!row||row.ambiguous||!['handled','star'].includes(q.field)||typeof q.value!=='boolean')throw Error('未找到目标评论');
  save(store,a,{comments:a.comments.map(r=>r===row?{...r,[q.field]:q.value}:r)});
  return {ok:true}
 }
 if(!['sync','locate','reply'].includes(q.action)||!Object.hasOwn(pages,a.platform))throw Error('此平台暂仅支持打开官方后台');
 if(busy.size)throw Error('有评论正在同步，请稍后再试');
 if(a.loginState!=='ok'||a.health?.ok===false)throw Error('请在多开面板重新登录');
 const check=[a.id,a.name,a.platform].join('|');
 if(store.db.tasks.some(t=>t.status==='running')||require('./release-desktop').busy())throw Error('有发布任务进行中，稍后再试');
 busy.add(a.id);
 try{
  return await session(a,async({rows,locate,respond})=>{
   const validate=()=>{if(account(store,q.id)!==a||check!==[a.id,a.name,a.platform].join('|')||a.loginState!=='ok'||a.health?.ok===false||a.identityMismatch)throw Error('账号已变化')};
   validate();
   if(q.action==='reply'){
    const r=a.comments?.find(x=>x.key===q.key);
    const matches=rows.rows.filter(x=>identity(a,x)===identity(a,a.comments.find(r=>r.key===q.key)||{}));
    const text=String(q.text||'').trim();
    if(pendingFor(a,r?.ref))throw Error('该原评论已有待核实的回复，请打开原文核对，勿重复发送');
    if(!r||r.hint!=='评论了你的笔记'||a.platform!=='xhs'||!r.ref||!r.url||matches.length!==1||r.author!==q.author||r.text!==q.match||r.answered||r.sending||r.handled||r.ambiguous||q.confirm!==true||!text||text.length>300)throw Error('请先定位唯一的原评论并核对回复');
    let reserved=false;
    const flag=()=>{
     validate();if(guard)guard();
     if(!a.comments.includes(r)||pendingFor(a,r.ref)||Date.parse(a.pauseUntil)>Date.now())throw Error('账号或评论已更新，请重新核对');
     const sentAt=new Date().toISOString();
     save(store,a,{commentReplyLedger:{...a.commentReplyLedger,[replyKey(a,r.ref)]:sentAt},
      comments:a.comments.map(x=>x.ref===r.ref?{...x,sending:true,sentAt}:x)});
     reserved=true;
    };
    if(matches[0].author!==r.author)throw Error('评论信息有变化，请重新同步');
    if(guard)guard();
    try{await respond(matches[0],text,flag)}catch(e){if(!reserved)throw e}
    return {verified:false,pending:true,message:'发送结果待核实，请打开原文确认，切勿重复发送'}
   }
   if(q.action==='locate'){
    const item=a.comments?.find(x=>x.key===q.key);
    const matches=rows.rows.filter(x=>identity(a,x)===identity(a,a.comments.find(r=>r.key===q.key)||{}));
    if(!item||matches.length!==1)throw Error('未定位到唯一评论，请打开官方页核对');
    const detail=await locate(matches[0]);validate();
    if(item.url&&item.url!==detail.url||item.ref&&detail.ref!==item.ref)throw Error('原评论已变化，请到原页核对');
    const pending=pendingFor(a,detail.ref);
    save(store,a,{comments:a.comments.map(x=>x.key===q.key?{...x,...detail,answered:x.answered||detail.answered,...(pending?{sending:true,sentAt:pending.sentAt}:{})}:x)});
    return {work:detail.work,url:detail.url,matched:!!detail.ref}
   }
   const at=new Date().toISOString(),items=rows.rows.slice(0,100),comments=merge(a,items,at);
   const added=comments.filter(r=>r.firstAt===at).length;
   const status={at,count:items.length,added,omitted:rows.omitted+rows.rows.length-items.length};
   save(store,a,{comments,commentsAt:at,commentSync:status});return status
  })
 }catch(e){
  const msg=/^[一-龥]/.test(e.message)?e.message:'官方评论页加载失败，请稍后重试';
  if(q.action==='sync'&&store.db.accounts.includes(a))save(store,a,{commentSync:{...a.commentSync,error:msg,attempt:new Date().toISOString()}});
  throw Error(msg)
 }finally{busy.delete(a.id)}
}
module.exports={list,run,merge,identity,pages,sendStep};

