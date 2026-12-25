// 统一失败分类：让界面能给出「去登录 / 平台改版 / 太频繁」三种指引，而不是一句技术错误
function failWith(code, message, hint) {
  const e = new Error(message);
  e.code = code;
  e.hint = hint || '';
  return e;
}

'use strict';
// 账号数据 / 评论抓取：借账号自己的浏览器会话打开创作者中心对应页面，按候选选择器取值
const store = require('./store');
const history = require('./history');
const appendLog = store.appendLog;
const platforms = require('./platforms');
const live = require('./live');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// "1.2万" / "8,600" / "1.1亿" → 数字
function toNumber(text) {
  if (text === null || text === undefined) return null;
  const s = String(text).replace(/[,，\s]/g, '');
  const m = s.match(/(\d+(?:\.\d+)?)\s*(万|亿|w|W|k|K)?/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (Number.isNaN(n)) return null;
  const unit = m[2];
  if (unit === '万' || unit === 'w' || unit === 'W') return Math.round(n * 10000);
  if (unit === '亿') return Math.round(n * 100000000);
  if (unit === 'k' || unit === 'K') return Math.round(n * 1000);
  return Math.round(n);
}

// 复用账号已开的会话；没开就临时开一个，抓完关掉
async function withAccountPage(accountId, fn) {
  const account = store.db.accounts.find((a) => a.id === accountId);
  if (!account) throw failWith('account', '账号不存在', '检查这个账号是否还在账号管理器里');
  const adapter = platforms.get(account.platform);
  const wasRunning = live.sessions.has(accountId);
  if (!wasRunning) await live.start(accountId);
  try {
    const page = live.sessions.get(accountId).page;
    return await fn(page, account, adapter);
  } finally {
    if (!wasRunning) await live.stop(accountId);
  }
}

// 在页面里按候选选择器抓一组文本
async function grab(page, selectorGroups, waitMs) {
  await sleep(waitMs || 1500);
  return page.evaluate((groups) => {
    const pick = (cands) => {
      for (const sel of cands || []) {
        let els = [];
        try { els = Array.from(document.querySelectorAll(sel)); } catch (e) { els = []; }
        if (els.length) return els;
      }
      return [];
    };
    const out = {};
    for (const key of Object.keys(groups || {})) {
      const els = pick(groups[key]);
      out[key] = els.length ? els.map((e) => (e.innerText || e.textContent || '').trim()).filter(Boolean)[0] || '' : '';
    }
    return out;
  }, selectorGroups);
}

async function fetchStats(accountId) {
  return require('./center').run({kind:'mine',mode:'stats',id:accountId},true);
}

// 打开页面后先判断「是不是停在登录页 / 是不是改版了」，再决定解析
async function checkPageState(page, adapter, kind) {
  const sel = (kind === 'dm' ? adapter.dmSelectors : adapter.commentSelectors) || {};
  const cands = sel.item || [];
  let info = null;
  for (let __i = 0; __i < 16; __i++) {
    info = await page.evaluate((groups) => {
    const pick = (list) => {
      for (const q of list || []) {
        let els = [];
        try { els = Array.from(document.querySelectorAll(q)); } catch (e) { els = []; }
        if (els.length) return els.length;
      }
      return 0;
    };
    const text = (document.body && document.body.innerText) || '';
    return {
      url: location.href,
      rows: pick(groups),
      textLen: text.length,
      head: text.slice(0, 400),
    };
    }, cands).catch(() => ({ url: page.url(), rows: 0, textLen: 0, head: '' }));
    const __t = String(info && info.head || '');
  try { console.log('[scrape] page-state', kind, JSON.stringify({ url: info && info.url, rows: info && info.rows, textLen: info && info.textLen })); } catch (e) {}
    if (info && info.rows > 0) break;
    if (/\/login|login\?|passport|signin/i.test(String((info && info.url) || ''))) break;
    if (/扫码登录|手机号登录|请先登录|立即登录/.test(__t)) break;
    await sleep(500);
  }

  const loginUrl = /\/login|login\?|passport|signin/i.test(String(info.url || ''));
  const loginText = /扫码登录|手机号登录|登录后|请先登录|立即登录/.test(info.head || '');
  if (loginUrl || (loginText && !info.rows)) {
    throw failWith('login', '这个账号现在停在登录页，没读到列表', '去「多开面板」点「登录（打开窗口）」扫码，再回来重试');
  }
  if (!info.rows && info.textLen > 400) {
    throw failWith('changed', '页面打开了，但找不到列表（多半是平台改版）', '点「检查更新」，或手动打开页面确认还能看到列表');
  }
  if (!info.rows) {
    throw failWith('login', '页面是空白的，多半是登录失效被弹回登录页', '去「多开面板」点「登录（打开窗口）」扫码，再回来重试');
  }
  return info;
}

async function fetchComments(accountId, limit) {
  const a=store.db.accounts.find(x=>x.id===accountId);
  if(process.versions.electron&&a&&a.platform!=='demo'){
    const result=await require('./comment-inbox').run(store,{action:'sync',id:a.id});
    const list=a.comments.filter(x=>x.seenAt===result.at).slice(0,limit||50);return {list,count:list.length,at:result.at}
  }
  return withAccountPage(accountId, async (page, account, adapter) => {
    if (!adapter.commentsUrl) throw failWith('unsupported', '这个平台还没有配置评论页地址', '目前只有小红书/抖音/本地演练支持评论');
    await page.goto(adapter.commentsUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    const sel = adapter.commentSelectors || {};
    await sleep(2500);
    await checkPageState(page, adapter, 'comment');
    const rows = await page.evaluate((s) => {
      const pick = (cands) => {
        for (const q of cands || []) {
          let els = [];
          try { els = Array.from(document.querySelectorAll(q)); } catch (e) { els = []; }
          if (els.length) return els;
        }
        return [];
      };
      const items = pick(s.item);
      const grabOne = (el, cands) => {
        for (const q of cands || []) {
          const hit = el.querySelector ? el.querySelector(q) : null;
          if (hit) return (hit.innerText || hit.textContent || '').trim();
        }
        return '';
      };
      return items.map((el) => ({
        author: grabOne(el, s.author),
        text: grabOne(el, s.text),
        time: grabOne(el, s.time),
      })).filter((r) => r.text || r.author);
    }, sel);
    const seen = new Set();
    const list = [];
    for (const r of rows) {
      const key = (r.author || '') + '|' + (r.text || '');
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(r);
      if (limit && list.length >= limit) break;
    }
    account.comments = list;
    account.commentsAt = new Date().toISOString();
    store.save();
    return { list, count: list.length, at: account.commentsAt };
  });
}

// 作品列表：按账号打开作品管理页，抓标题 / 播放 / 点赞 / 评论 / 时间
async function fetchWorks(accountId) {
  return require('./center').run({kind:'mine',mode:'works',id:accountId},true);
}

// Real comments are handled only by comment-inbox. The local fixture uses
// the same scoped controls and before/after evidence checks as the DM fixture.
async function replyComment(accountId, opts={}, guard) {
  const a=store.db.accounts.find(x=>x.id===accountId);
  if(!a||a.platform!=='demo')throw Error('请在评论管理核对唯一原评论后回复，禁止按片段盲发');
  const text=String(opts.text||'').trim();
  if(!text||!opts.match||!opts.author||opts.confirm!==true)throw Error('请先选择并确认演练评论');
  if(dmBusy.has(accountId))throw Error('此账号已有互动任务');
  dmBusy.add(accountId);
  try{
    return await withAccountPage(accountId,async(page,account,adapter)=>{
      const url=adapter.commentsUrl,expected=new URL(url);
      if(expected.hostname!=='127.0.0.1'||expected.pathname!=='/fixture/comments')throw Error('未找到本地演练页');
      const run=(action,fields={})=>{
        if(account!==a||a.id!==accountId||a.platform!=='demo'||!store.db.accounts.includes(a))throw Error('演练账号已变化');
        if(guard)guard();
        return page.evaluate(dmPage,{s:adapter.commentSelectors,url,demo:true,comment:true,action,...fields});
      };
      await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
      const {rows}=await run('read');
      const matches=rows.filter(x=>x.author===opts.author&&x.text===opts.match);
      if(matches.length!==1)throw Error('未定位到唯一的演练评论');
      const args={target:matches[0],text};
      await run('open',args);await run('type',args);await run('check',args);
      try{
        const before=await run('send',args);
        if(await run('verify',{...args,before})===true){
          a.lastReplyAt=new Date().toISOString();store.save(true);
          return {ok:true,verified:true,message:'已核实本条演练回复'};
        }
      }catch{}
      return {ok:false,verified:false,pending:true,message:'本条演练回复结果待核实'};
    });
  }finally{dmBusy.delete(accountId)}
}

// 私信读取与回复共用下方的会话核验。


/**
 * 选择器体检：在当前页面上逐组统计「候选选择器」命中数。
 * 平台改版后，用它一眼看出哪一组失效了（命中 0 = 需要更新选择器）。
 */
async function probeSelectors(accountId, opts) {
  const db2 = require('./store').db;
  const account = db2.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error('账号不存在');
  const adapter = platforms.get(account.platform);
  const groups = [
    { name: '账号统计', url: adapter.statsUrl, sel: adapter.statsSelectors },
    { name: '作品列表', url: adapter.worksUrl, sel: adapter.workSelectors },
    { name: '评论', url: adapter.commentsUrl, sel: adapter.commentSelectors },
    { name: '私信', url: adapter.dmUrl, sel: adapter.dmSelectors },
  ].filter((g) => g.sel && Object.keys(g.sel).length);

  return withAccountPage(accountId, async (page) => {
    const items = [];
    let current = '';
    for (const g of groups) {
      const url = (opts && opts.url && groups.length === 1) ? opts.url : g.url;
      if (url && url !== current) {
        try {
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
          await new Promise((r) => setTimeout(r, 2200));
          current = url;
        } catch (e) {
          items.push({ group: g.name, field: '(打开页面)', selector: '', count: 0, url, error: e.message });
          continue;
        }
      }
      for (const [field, cands] of Object.entries(g.sel)) {
        if (!Array.isArray(cands)) continue;
        let hit = '';
        let count = 0;
        for (const s of cands) {
          try {
            const n = await page.$$eval(s, (els) => els.length);
            if (n > 0) { hit = s; count = n; break; }
          } catch (e) { /* 无效选择器跳过 */ }
        }
        items.push({ group: g.name, field, selector: hit, count, url });
      }
    }
    const byGroup = {};
    items.forEach((it) => {
      const g = byGroup[it.group] || (byGroup[it.group] = { group: it.group, total: 0, hit: 0 });
      g.total++;
      if (it.count) g.hit++;
    });
    return {
      url: page.url(),
      items,
      groups: Object.values(byGroup),
      missing: items.filter((x) => !x.count).length,
      ok: items.every((x) => x.count > 0),
    };
  });
}




// A stable thread and incoming message are required for every reply. These selectors
// deliberately do not fall back to conversation text, page-wide buttons or Enter.
function dmPage({action,s,url,name,nicknames,demo,comment,target,text,before}) {
  const expected=new URL(url);
  if(location.origin!==expected.origin||location.pathname!==expected.pathname||
    (demo&&(expected.hostname!=='127.0.0.1'||expected.pathname!==(comment?'/fixture/comments':'/fixture/dm'))))throw Error('互动页面已变化，请重新读取');
  const visible=n=>n.getClientRects().length&&getComputedStyle(n).visibility==='visible';
  const find=(root,query)=>[...root.querySelectorAll(query)].filter(visible);
  const label=n=>String(n?.innerText??n?.textContent??'').trim();
  const first=(root,queries)=>{
    for(const q of queries||[]){const matches=find(root,q);if(matches.length)return matches}
    return [];
  };
  const field=(el,queries)=>{const nodes=first(el,queries);return nodes.length===1?label(nodes[0]):''};
  const attr=(el,names)=>names.map(k=>el.getAttribute(k)?.trim()).find(Boolean)||'';
  const elements=[...new Set((s.item||[]).flatMap(q=>find(document,q)))];
  const rows=elements.map(el=>({
    author:field(el,s.author),text:field(el,s.text),time:field(el,s.time),
    threadId:demo?attr(el,['data-i']):attr(el,['data-conversation-id','data-thread-id','data-chat-id','data-peer-id']),
    messageId:demo?attr(el,['data-i']):attr(el,['data-message-id','data-msg-id'])
  }));
  const identities=demo?[]:first(document,nicknames).filter(n=>!elements.some(el=>el.contains(n)));
  const identityOK=demo||identities.length===1&&label(identities[0])===name;
  if(action==='read')return {rows,identityOK};
  if(!identityOK||find(document,'[role=dialog],[class*=captcha],[class*=login-mask]').length)throw Error('未核实当前账号或页面出现遮挡，请到官方页核对');
  const indices=rows.map((r,i)=>r.threadId===target.threadId&&r.messageId===target.messageId?i:-1).filter(i=>i>=0);
  const i=indices[0],r=rows[i];
  if(indices.length!==1||!r.threadId||!r.messageId||r.author!==target.author||r.text!==target.text)
    throw Error('私信内容或会话有变化，请重新读取');
  const root=elements[i];
  if(elements.some(el=>el!==root&&root.contains(el)))throw Error('会话范围不明确，请到官方页核对');
  const enabled=n=>!n.disabled&&n.getAttribute('aria-disabled')!=='true';
  function button(queries,words){
    const list=[...new Set(queries.flatMap(q=>find(root,q)))].filter(n=>enabled(n)&&words.includes(label(n)));
    if(list.length!==1)throw Error('当前会话没有唯一的操作按钮，请到官方页核对');
    return list[0];
  }
  function receipts(){
    const nodes=q=>action==='verify'?find(root,q):[...root.querySelectorAll(q)];
    if(demo)return nodes(comment?'.cmt-replied':'.dm-replied').map(label).filter(Boolean);
    return nodes('[data-direction="outgoing"][data-message-id]').map(el=>({
      id:attr(el,['data-message-id']),state:attr(el,['data-status']),value:label(el)
    }));
  }
  if(action==='verify'){
    const after=receipts();
    if(demo)return !before.length&&after.length===1&&after[0]===(comment?'已回复：':'已发送：')+text;
    const added=after.filter(x=>x.id&&!before.some(y=>y.id===x.id));
    return added.length===1&&added[0].value===text&&['sent','delivered','read'].includes(added[0].state);
  }
  const editors=[...new Set((s.replyInput||[]).flatMap(q=>find(root,q)))].filter(n=>enabled(n)&&!n.readOnly);
  if(action==='open'){
    if(!editors.length)button(s.replyButton,['回复','回覆','Reply']).click();
    return;
  }
  if(editors.length!==1)throw Error('请在官方页确认会话和输入框');
  const input=editors[0],value=String(input.value??input.innerText??'').trim();
  if(action==='type'){
    if(value)throw Error('输入框已有内容，未覆盖');
    input.focus();
    if(document.activeElement!==input)throw Error('会话焦点已变化');
    if(input.isContentEditable)input.textContent=text;
    else{
      const proto=input.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(input,text);
    }
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
    return;
  }
  if(value!==text||document.activeElement!==input)throw Error('输入内容或焦点已变化，未发送');
  const send=button(s.replySend,['发送','傳送','Send']);
  if(action==='check')return;
  if(action!=='send')throw Error('未知私信操作');
  const previous=receipts();
  send.click();
  return previous;
}

const dmBusy=new Set();
const digest=v=>require('node:crypto').createHash('sha256').update(JSON.stringify(v)).digest('hex');
const dmScope=(a,r)=>digest([a.id,a.platform,r.threadId,r.messageId]);
const dmKey=(a,r)=>digest([dmScope(a,r),a.name,r.author,r.text]);
const pendingHint='发送结果待核实，请在官方会话查看，勿重复发送';
function dmRows(a,{rows,identityOK},limit){
  const counts=new Map();
  for(const r of rows){const k=dmScope(a,r);counts.set(k,(counts.get(k)||0)+1)}
  return rows.filter(r=>r.author||r.text).slice(0,limit||50).map(r=>{
    const scope=dmScope(a,r),old=store.db.dmReplyLedger?.[scope];
    if(!identityOK||!r.author||!r.text||!r.messageId||!r.threadId||counts.get(scope)!==1)
      return {...r,replyState:'unavailable',replyHint:'未核实唯一会话，请到官方页回复'};
    const replyState=old?(old.state==='verified'?'verified':'pending'):'ready';
    return {...r,messageKey:dmKey(a,r),replyState,replyHint:replyState==='ready'?'':replyState==='verified'?'已核实回复':pendingHint};
  });
}
function rememberDm(a,row,state){
  const ledger=store.db.dmReplyLedger ||= {};
  const key=dmScope(a,row),prev=ledger[key],old={...row},last=a.lastReplyAt;
  const at=new Date().toISOString();
  ledger[key]={state,at};row.replyState=state;
  row.replyHint=state==='verified'?'已核实回复':pendingHint;
  if(state==='verified')a.lastReplyAt=at;
  try{store.save(true)}catch(e){
    if(prev)ledger[key]=prev;else delete ledger[key];
    Object.assign(row,old);a.lastReplyAt=last;throw e;
  }
}
async function dmSession(id,fn){
  const a=store.db.accounts.find(x=>x.id===id);
  if(!a||!a.name||a.loginState!=='ok'||a.provisional)throw Error('请先登录并核对私信账号');
  const name=a.name,p=a.platform,adapter=platforms.get(p);
  if(!adapter.dmUrl)throw failWith('unsupported','该平台尚未配置私信页','请到官方页查看');
  if(dmBusy.has(id))throw Error('当前账号的私信正在处理中');
  const validate=()=>{
    if(!store.db.accounts.includes(a)||a.id!==id||a.name!==name||a.platform!==p||a.loginState!=='ok'||a.provisional||a.identityMismatch)
      throw Error('账号已变化，请重新读取私信');
  };
  dmBusy.add(id);
  try{
    return await withAccountPage(id,async page=>{
      validate();
      await page.goto(adapter.dmUrl,{waitUntil:'domcontentloaded',timeout:45000});
      await checkPageState(page,adapter,'dm');
      const run=(action,fields={})=>{
        validate();
        return page.evaluate(dmPage,{s:adapter.dmSelectors||{},url:adapter.dmUrl,name,nicknames:adapter.statsSelectors?.nickname||[],demo:p==='demo',action,...fields});
      };
      return fn(a,run,validate);
    });
  }finally{dmBusy.delete(id)}
}
async function fetchDm(accountId,limit){
  return dmSession(accountId,async(a,run,validate)=>{
    const list=dmRows(a,await run('read'),limit);
    validate();a.dms=list;a.dmsAt=new Date().toISOString();store.save(true);
    return {list,count:list.length,at:a.dmsAt};
  });
}
async function replyDm(accountId,opts,guard){
  const o=opts||{},text=String(o.text||'').trim();
  if(o.confirm!==true||!text||!o.author||!o.match||!o.messageKey)throw Error('请先读取并确认唯一的私信和回复内容');
  const a=store.db.accounts.find(x=>x.id===accountId);
  const candidates=(a?.dms||[]).filter(x=>x.messageKey===o.messageKey);
  const row=candidates[0];
  function check(){
    if(candidates.length!==1||!a?.dms?.includes(row)||!row.threadId||!row.messageId||
       dmKey(a,row)!==o.messageKey||row.author!==o.author||row.text!==o.match)
      throw Error('私信或账号有变化，请重新读取');
    if(a.health?.ok===false||a.identityMismatch||Date.parse(a.pauseUntil)>Date.now())throw Error('账号已暂停或需要检查');
    if(row.replyState!=='ready'||store.db.dmReplyLedger?.[dmScope(a,row)])
      throw Error(row.replyHint||pendingHint);
    if(guard)guard();
  }
  check();
  return dmSession(accountId,async(account,run,validate)=>{
    if(account!==a)throw Error('当前账号已变化');
    const args={target:row,text};
    check();await run('open',args);await sleep(500);
    check();await run('type',args);await sleep(300);
    check();await run('check',args);
    validate();check();
    // Reserve on disk before the only point that may send. Even a page crash or
    // an interrupted verification may not permit a second click after restart.
    rememberDm(a,row,'pending');
    try{
      const before=await run('send',args);
      await sleep(1500);
      if(await run('verify',{...args,before})===true){
        validate();rememberDm(a,row,'verified');
        return {ok:true,verified:true,message:'已核实当前会话的新回复'};
      }
    }catch{ /* A dispatched click cannot be safely retried. */ }
    return {ok:false,verified:false,pending:true,message:pendingHint};
  });
}

module.exports = { fetchDm, replyDm, fetchStats, fetchComments, replyComment, fetchWorks, fetchDms:fetchDm, probeSelectors, withAccountPage, toNumber };
