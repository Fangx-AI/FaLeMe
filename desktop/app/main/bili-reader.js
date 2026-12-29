'use strict';
// Only current-account, visible creator pages. No public search or profile fallback.
const {readProfile}=require('./bili-profile');
const {readWorks}=require('./bili-works');
const HOME='https://member.bilibili.com/platform/home';
const WORKS='https://member.bilibili.com/platform/upload-manager/article';
const LOGIN='B 站读取窗口提示登录，请先核对原账号页面';
const WRONG='B 站账号身份不符，已保留原数据';
const UNKNOWN='未确认 B 站本人身份，未读到可核对的本人昵称或编号';
const failure=(biliReason,message)=>Object.assign(Error(message),{biliReason});
function route(url){
  try{
    const u=new URL(url);
    if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
    if(u.hostname==='passport.bilibili.com'||(u.hostname==='member.bilibili.com'&&/\/(?:login|passport|signin)\b/.test(u.pathname)))return 'login';
    const base=u.origin+u.pathname.replace(/\/$/,'');
    return base===HOME?'home':base===WORKS?'works':'';
  }catch{return ''}
}
function expectedFor(a){
  if(!a||a.platform!=='bili'||!a.id||!/^[\w-]{1,80}$/.test(a.id))throw Error('B 站账号标识无效');
  if(a.loginState!=='ok'||a.loginRequired||a.provisional)throw failure('login',LOGIN);
  if(a.identityMismatch||a.identityUnverified)throw failure('identity',WRONG);
  const ids=[a.platformUid,a.uid].filter(n=>n!=null&&n!=='').map(v=>String(v).trim());
  if(ids.some(v=>!/^[1-9]\d{0,22}$/.test(v))||new Set(ids).size>1)throw failure('identity',WRONG);
  const label=String(a.loginNickname||a.name||'').trim();
  const name=/^(?:主站|B\s*站|bilibili|哔哩哔哩|创作中心|创作助手小B|未登录|账号|未知账号|新账号|未知用户)\s*\d*$/i.test(label)?'':label;
  if(!ids.length&&!name)throw failure('identity',UNKNOWN);
  return {names:name?[name]:[],mid:ids[0]||''};
}
function evaluateVisible(where, action, expected, profileFn, worksFn){
  const here=location.origin+location.pathname.replace(/\/$/,'');
  if(here!==where||location.origin!=='https://member.bilibili.com')return {error:'入口已变化'};
  if(!document.body)return {pending:true};
  // A preloaded login frame can have a layout box without being presented.
  // Only inspect the visible frame element, never a login document or its inputs.
  for(const frame of (document.documentElement||document.body).querySelectorAll('iframe[src]')){
    let src;
    try{src=new URL(frame.getAttribute('src'),location.origin)}catch{continue}
    if(src.origin!=='https://passport.bilibili.com')continue;
    let hidden=false;
    const r=frame.getBoundingClientRect();
    let left=Math.max(0,r.left),top=Math.max(0,r.top),right=Math.min(innerWidth,r.right),bottom=Math.min(innerHeight,r.bottom);
    for(let el=frame;el;el=el.parentElement){
      const css=getComputedStyle(el);
      if(el.hidden||css.display==='none'||css.visibility!=='visible'||Number(css.opacity)===0||css.contentVisibility==='hidden'){
        hidden=true;break;
      }
      if(el===frame)continue;
      const clip=el.getBoundingClientRect();
      if(/^(?:hidden|clip|auto|scroll)$/.test(css.overflowX)){left=Math.max(left,clip.left);right=Math.min(right,clip.right)}
      if(/^(?:hidden|clip|auto|scroll)$/.test(css.overflowY)){top=Math.max(top,clip.top);bottom=Math.min(bottom,clip.bottom)}
    }
    if(!hidden&&right-left>=16&&bottom-top>=16)return {error:'读取窗口提示登录'};
  }
  const profile=profileFn(expected);
  if(profile.error||profile.identity!=='ok')return profile;
  if(action==='stats')return profile;
  return {identity:profile.identity,observedMid:profile.observedMid,works:worksFn(action)};
}
// The only input values interpolated into this script are JSON literals.
function pageCode(where,action,expected){
  if(![HOME,WORKS].includes(where)||!['stats','read','next'].includes(action))throw Error('读取参数错误');
  const args=[where,action,expected].map(v=>JSON.stringify(v));
  return '('+evaluateVisible.toString()+')('+args.concat('('+readProfile.toString()+')','('+readWorks.toString()+')').join(',')+')';
}
function rowKey(r){return r.url?r.url.replace(/\/$/,''):r.title+'\n'+r.time}
function guard(x){
  if(x?.identity==='mismatch')throw failure('identity',WRONG);
  const e=x?.error||x?.works?.error||'';
  if(/验证|频繁|权限|受限|校验|限制|403/.test(e))throw failure('verification','B 站需本人验证或确认访问权限');
  if(/登录昵称|账号身份|本人身份/.test(e))throw failure('identity',UNKNOWN);
  if(/登录|登陆/.test(e))throw failure('login',LOGIN);
  if(/入口已变化|未进入/.test(e))throw failure('route','B 站后台入口已变化');
}
function openWindow(account){
  const {BrowserWindow}=require('electron');
  const win=new BrowserWindow({show:false,skipTaskbar:true,width:1420,height:1000,
    webPreferences:{partition:'persist:acct-'+account.id,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false}});
  const wc=win.webContents;
  let refused='';
  const close=()=>{if(!win.isDestroyed())win.destroy()};
  try{
    wc.setWindowOpenHandler(()=>({action:'deny'}));
    for(const ev of ['will-navigate','will-redirect']){
      wc.on(ev,(e,url,_inPage,main)=>{
        if(main===false)return;
        const dest=route(typeof url==='object'?url.url:url);
        if(dest!=='home'&&dest!=='works'){
          refused=dest==='login'?LOGIN:'B 站创作中心跳转到未知入口，已停止';
          e.preventDefault();
        }
      });
    }
    const verify=where=>{
      if(refused)throw Error(refused);
      const current=route(wc.getURL());
      if(current==='login')throw Error(LOGIN);
      if(!current||current!==route(where))throw Error('未进入指定的 B 站创作中心页面');
    };
    return {
      async go(url){
        if(url!==HOME&&url!==WORKS)throw Error('仅允许本人创作中心');
        await require('./publish-direct').confirm(wc.session,url);
        if(win.isDestroyed())throw Error('已停止');
        try{await wc.loadURL(url)}catch{
          if(refused)throw Error(refused);
          if(route(wc.getURL())==='login')throw Error(LOGIN);
          throw Error('B 站后台加载失败，保留此前记录');
        }
        verify(url);
      },
      async inspect(where,action,expected){
        verify(where);
        let out;
        try{out=await wc.mainFrame.executeJavaScript(pageCode(where,action,expected))}
        catch{verify(where);throw Error('B 站后台读取中断')}
        verify(where);
        return out;
      },
      close
    };
  }catch(e){close();throw e}
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(input,open,wait=pause){
  const {account,mode,site,signal}=input;
  if(!['stats','works'].includes(mode)||site?.[1]!==HOME||site?.[2]!==WORKS)throw Error('B 站后台配置不匹配');
  const limit=Number.isInteger(input.limit)&&input.limit>0?Math.min(input.limit,300):100;
  const expected=expectedFor(account),id=account.id;
  let pinned=expected.mid;
  const deadline=Date.now()+120000;
  function check(){
    if(signal?.aborted)throw Error('已停止');
    if(Date.now()>deadline)throw Error('B 站采集超时');
    if(account.id!==id||JSON.stringify(expectedFor(account))!==JSON.stringify(expected))throw Error(WRONG);
  }
  check();
  const driver=open(account);
  async function step(operation,ms=10000){
    check();
    let timer,onCancel;
    const stop=new Promise((_,reject)=>{
      onCancel=()=>reject(Error('已停止'));
      signal?.addEventListener('abort',onCancel,{once:true});
      timer=setTimeout(()=>reject(Error('B 站读取超时')),Math.min(ms,Math.max(1,deadline-Date.now())));
    });
    try{
      const result=await Promise.race([operation(),stop]);
      check();return result;
    }catch(e){check();throw e}
    finally{clearTimeout(timer);signal?.removeEventListener('abort',onCancel)}
  }
  const inspect=async(where,action)=>{
    const x=await step(()=>driver.inspect(where,action,{...expected,mid:pinned,observeUid:true,observeDate:action==='stats'}));
    guard(x);
    if(x?.identity==='ok'&&x.observedMid){
      if(pinned&&pinned!==x.observedMid)throw Error(WRONG);
      pinned=x.observedMid;
    }
    if(x?.identity==='ok')input.confirmOwner?.(x.observedMid||'');
    return x;
  };
  async function ready(where,priorKeys){
    let confirmed='',identified=false,partial=false;
    for(let i=0;i<22;i++){
      await step(()=>wait(i===0?250:450));
      const x=await inspect(where,where===HOME?'stats':'read');
      if(x?.identity!=='ok'){confirmed='';identified=false;continue}
      identified=true;
      if(where===HOME){
        if(mode==='stats'&&!Number.isSafeInteger(x.stats?.fans)){confirmed='';continue}
        const tag=mode==='stats'?JSON.stringify([x.stats,x.overviewAsOf]):'identity';
        if(confirmed===tag)return x.overviewAsOf?{...x.stats,overviewAsOf:x.overviewAsOf}:x.stats;
        confirmed=tag;
      }else{
        const y=x.works;
        if(!y||y.error){confirmed='';continue}
        if(y.empty===true&&y.expected===0&&!y.rows?.length){
          if(confirmed==='empty')throw Error('本人后台没有视频稿件，保留原数据');
          confirmed='empty';continue;
        }
        if(!Array.isArray(y.rows)||!y.rows.length){confirmed='';continue}
        if(priorKeys&&!y.rows.some(r=>!priorKeys.has(rowKey(r)))){confirmed='';partial=true;continue}
        const tag=JSON.stringify([y.rows,y.hasNext,y.expected]);
        if(tag===confirmed)return y;
        confirmed=tag;
      }
    }
    if(!identified)throw failure('identity',UNKNOWN);
    if(partial&&priorKeys)return null;
    throw Error(where===HOME?'B 站粉丝总量未取得，保留历史':'未识别稳定的本人视频列表，保留历史');
  }
  try{
    await step(()=>driver.go(HOME),24500);
    const profile=await ready(HOME);
    if(mode==='stats'){check();return profile}
    await step(()=>driver.go(WORKS),24500);
    const rows=new Map();
    let expectedCount,rounds=0,reason='';
    while(rounds<60){
      const y=await ready(WORKS,rows.size?rows:null);
      if(!y){reason='翻页内容没有变化，未读完';break}
      rounds++;
      if(Number.isSafeInteger(y.expected)&&y.expected>=0){
        if(expectedCount!==undefined&&expectedCount!==y.expected)throw Error('稿件总数发生变化，请重新读取');
        expectedCount=y.expected;
      }
      for(const r of y.rows)if(r.title&&(r.url||r.time)&&!rows.has(rowKey(r)))rows.set(rowKey(r),r);
      if(expectedCount!=null&&rows.size>expectedCount)throw Error('稿件数量与后台总数冲突，请重新读取');
      if(expectedCount!=null&&rows.size>=expectedCount&&rows.size<=limit&&!y.hasNext){
        reason='已到后台末页';break;
      }
      if(rows.size>=limit){reason='达到单次上限';break}
      if(!y.hasNext){
        reason=expectedCount==null||expectedCount>rows.size?'未读完，无法确认列表末尾':'已到后台末页';break;
      }
      if(Date.now()>deadline-18000||rounds===60){reason='达到时长上限，未读完';break}
      const next=await inspect(WORKS,'next');
      if(next.identity!=='ok')throw failure('identity',UNKNOWN);
      if(!next.works?.advanced){reason='未读完，未确认下一页入口';break}
    }
    check();
    if(!rows.size)throw Error('没有可确认的本人稿件，保留原数据');
    const out=Array.from(rows.values()).slice(0,limit);
    out.coverage={rounds,limit,expected:expectedCount,reason};
    return out;
  }finally{driver.close()}
}
module.exports={collect:input=>run(input,openWindow),run,openWindow,expectedFor,route,pageCode,HOME,WORKS};
