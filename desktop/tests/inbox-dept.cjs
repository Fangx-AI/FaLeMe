'use strict';
// Run node tests/inbox-dept.cjs. Pure memory, no shell, profile, login, network or real messages.
// Before the change, an offline fixture choosing 乙 clicked 甲 and reported verified=true
// with no new receipt. An unselected, disabled two-account run made four calls in two rounds.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
function moduleFrom(name,deps,locals={}){
  const source=fs.readFileSync(path.resolve(process.env.REVIEWAPP||path.resolve(__dirname,'../app'),'main',name+'.js'),'utf8');
  const module={exports:{}};
  function shadow(id){if(!Object.hasOwn(deps,id))throw Error('Unexpected dependency '+id);return deps[id]}
  // The comment inbox uses a separate Electron session. Substitute only that transport.
  const code=source+(locals.mockSession?'\nsession=mockSession;':'');
  vm.runInNewContext(code,{module,require:shadow,global:{},setTimeout:fn=>fn(),console:{log(){}},...locals},{filename:name+'.js',timeout:1200});
  return module.exports;
}
const text='请问怎么合作',reply='收到，感谢关注',confirmed={confirm:true,dryRun:false};
const rule={keyword:'合作',reply,match:'contains',on:true};
function create(options={}){
  const calls=[],persist=[],seen=[];
  let failSave=false;
  const serviceName='离线测试频道';
  const account={id:'offline',name:serviceName,platform:options.demo?'demo':'sim',loginState:'ok'};
  const store={db:{accounts:[account,{...account,id:'second'}],settings:{autoReply:{enabled:false,rules:[rule]}}},appendLog(){},
    save(strict){if(strict&&failSave)throw Error('模拟存储失败');persist.push(JSON.stringify(this.db))}};
  const location=new URL(options.demo?'http://127.0.0.1:9999/fixture/dm':'https://memory.invalid/inbox');
  const adapter={dmUrl:location.href,statsSelectors:{nickname:['.me']},dmSelectors:{
    item:['.thread'],author:['.author'],text:['.text'],time:['.time'],replyButton:['.reply','button'],
    replyInput:['.box','input'],replySend:['.send','button']
  }};
  if(options.comment){
    location.pathname='/fixture/comments';adapter.commentsUrl=location.href;adapter.commentSelectors=adapter.dmSelectors;
  }
  const node=(content='',attrs={})=>({innerText:content,attrs,visible:true,getClientRects(){return this.visible?[{}]:[]},
    getAttribute(k){return this.attrs[k]??null},contains(){return false},querySelectorAll(){return []}});
  const me=node(serviceName);
  const document={body:{innerText:'旧消息 '+reply},activeElement:null,
    querySelectorAll(q){
      if(q==='.thread')return rows;
      if(q==='.me')return [me];
      if(['.send','button','input','.box'].includes(q))throw Error('不可选择全局控件');
      return [];
    }};
  const outgoing=(id,content=reply,state='sent')=>node(content,{'data-message-id':id,'data-status':state});
  function line(author,k){
    const row=node(author+' '+text,{'data-i':String(k),'data-conversation-id':'thread'+k,'data-message-id':'msg'+k});
    row.author=node(author);row.text=node(text);row.time=node('10:00');row.history=[];
    const box=Object.assign(node(),{isContentEditable:true,visible:false,focus(){document.activeElement=this},dispatchEvent(){}});
    Object.defineProperty(box,'textContent',{set(v){this.innerText=v},get(){return this.innerText}});
    const open=Object.assign(node('回复'),{click(){box.visible=true;send.visible=true}});
    const result=node('');
    const send=Object.assign(node('发送'),{visible:false,click(){
      calls.push({author,content:box.innerText});
      if(options.throwOnClick)throw Error('模拟断开');
       if(options.demo&&!options.noReceipt)result.innerText=(options.comment?'已回复：':'已发送：')+box.innerText;
       else if(options.receipt==='hidden')row.history[0].visible=true;
      else if(options.receipt==='sent')row.history.push(outgoing('new',box.innerText));
      else if(options.receipt==='other')rows[1].history.push(outgoing('new',box.innerText));
      else if(options.receipt==='optimistic')row.history.push(outgoing('new',box.innerText,'sending'));
      else if(options.receipt==='changed')row.history.push(outgoing('new','不同的内容'));
      box.innerText='';
    }});
    row.box=box;
    row.querySelectorAll=q=>({
      '.author':[row.author],'.text':[row.text],'.time':[row.time],'.reply':[open],
       '.box':options.noEditor?[]:[box],'.send':options.noSend?[]:[send],'.dm-replied':[result],'.cmt-replied':[result],
      '[data-direction="outgoing"][data-message-id]':row.history
    })[q]||[];
    return row;
  }
  const rows=[line('甲',0),line('乙',1)];
  const page={goto:async url=>{assert.equal(url,adapter.commentsUrl||adapter.dmUrl)},
    evaluate:async(fn,p)=>{if(p.action)seen.push(p.action);if(options.hook)options.hook(p.action,{rows,store,me,location});return fn(p)}
  };
  const live={sessions:new Map(store.db.accounts.map(a=>[a.id,{page}]))};
  const scrape=moduleFrom('scrape',{'node:crypto':require('node:crypto'),'./store':store,'./history':{},'./platforms':{get:()=>adapter},'./live':live},
    {URL,location,document,Event:class{},getComputedStyle:()=>({visibility:'visible'})});
  const auto=moduleFrom('auto',{'./store':store,'./scrape':scrape,'./publisher':{sleep:async()=>{}}});
  const read=async()=>Array.from((await scrape.fetchDms('offline',50)).list);
  const send=(row,extra={})=>scrape.replyDm('offline',{author:row.author,match:row.text,text:reply,messageKey:row.messageKey,confirm:true,...extra});
  return {store,account,auto,scrape,read,send,rows,me,location,calls,persist,seen,outgoing,
    diskFail(){failSave=true},enable(){store.db.settings.autoReply.enabled=true},run(ids,o=confirmed){return auto.runMany('dm',ids,o)}};
}
const cases=[];
const test=(title,fn)=>cases.push([title,fn]);
test('旧接口片段、未确认、错作者、内容被截断，均不操作',async()=>{
  const m=create(),r=(await m.read())[1];
  await assert.rejects(m.scrape.replyDm('offline',{match:text,text:reply}));
  for(const q of [{confirm:false},{author:'甲'},{match:'合作'},{messageKey:'伪造'}])await assert.rejects(m.send(r,q));
  assert.deepEqual(m.calls,[]);assert(!m.seen.includes('open'));
});
test('甲乙同文，选乙后顺序变化，仍只操作乙，必须取得乙的新回执',async()=>{
  const m=create({receipt:'sent'}),r=(await m.read())[1];m.rows.reverse();
  const result=await m.send(r);
  assert.equal(result.verified,true);assert.deepEqual(m.calls,[{author:'乙',content:reply}]);
  await assert.rejects(m.send(r));assert.equal(m.calls.length,1);
});
test('已存在同文、其他会话新增、发送中、内容不同或提交断连均为待核，重载后阻止重发',async()=>{
  for(const opt of [{},{receipt:'other'},{receipt:'optimistic'},{receipt:'changed'},{receipt:'hidden'},{throwOnClick:true}]){
    const m=create(opt);m.rows[0].history.push(m.outgoing('old'));
    if(opt.receipt==='hidden')m.rows[0].history[0].visible=false;
    const result=await m.send((await m.read())[0]);
    assert.equal(result.verified,false);assert.equal(result.pending,true);assert.equal(m.account.lastReplyAt,undefined);
    const n=create();n.store.db=JSON.parse(m.persist.at(-1));
    const r=(await n.read())[0];assert.equal(r.replyState,'pending');
    await assert.rejects(n.send(r));assert.equal(n.calls.length,0);
  }
});
test('无稳定编号、同编号重复、登录身份不符保持只读',async()=>{
  for(const alter of [m=>delete m.rows[0].attrs['data-message-id'],m=>m.rows[1].attrs=m.rows[0].attrs,m=>m.me.innerText='他人']){
    const m=create();alter(m);const r=(await m.read())[0];assert.equal(r.replyState,'unavailable');
    await assert.rejects(m.send(r));assert.deepEqual(m.calls,[]);
  }
});
test('读取后作者、正文、账号、页面或目标数量变化，全部阻断',async()=>{
  for(const alter of [m=>m.rows[0].author.innerText='另一个人',m=>m.rows[0].text.innerText+='？',
    m=>m.account.name+='已改名',m=>m.account.loginState='expired',m=>m.account.identityMismatch=true,m=>m.location.pathname='/login',
    m=>m.rows[0].contains=el=>el===m.rows[1],m=>m.rows.unshift({...m.rows[0]})]){
    const m=create(),r=(await m.read())[0];alter(m);await assert.rejects(m.send(r));assert.equal(m.calls.length,0);
  }
});
test('缺会话输入框、发送键或存储失败，不点发送、不用全局控件和回车兜底',async()=>{
  for(const opt of [{noEditor:true},{noSend:true},{}]){
    const m=create(opt),r=(await m.read())[0];if(!Object.keys(opt).length)m.diskFail();
    await assert.rejects(m.send(r));assert.equal(m.calls.length,0);
  }
});
test('同账号并发调用只有一次内存发送',async()=>{
  const m=create({receipt:'sent'}),r=(await m.read())[0];
  const attempts=await Promise.allSettled([m.send(r),m.send(r)]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);assert.equal(m.calls.length,1);
});
test('发送瞬间登录身份变化，禁止点击并保守保留待核',async()=>{
  const m=create({hook:(action,{me})=>{if(action==='send')me.innerText='他人'}});
  const res=await m.send((await m.read())[0]);
  assert.equal(res.pending,true);assert.equal(m.calls.length,0);
});
test('规则关闭、未确认、漏传执行方式、未明确指定账号、重复或无效账号均不执行',async()=>{
  const m=create();await assert.rejects(m.run(['offline']));
  m.auto.setConf({enabled:'false'},'dm');await assert.rejects(m.run(['offline']));m.enable();
  for(const ids of [null,[],['missing'],['offline','missing'],['offline','offline']])await assert.rejects(m.run(ids));
  for(const o of [{},{dryRun:false},{confirm:true}])await assert.rejects(m.run(['offline'],o));
  m.auto.setConf({rules:[],enabled:true},'dm');assert.equal(m.auto.conf('dm').rules.length,0);
  await assert.rejects(m.run(['offline'],{...confirmed,rules:[rule]}));
  assert.equal(m.calls.length,0);assert.equal(m.seen.length,0);
});
test('规则演练可查多个账号但不会发送，真跑只使用已保存规则',async()=>{
  const m=create({receipt:'sent'});
  await m.run(null,{dryRun:true});assert.equal(m.calls.length,0);m.enable();
  const r=await m.run(['offline'],{...confirmed,rules:[{...rule,reply:'未保存的新回复'}]});
  assert.equal(r.sum.replied,2);assert.equal(r.results.length,1);assert(m.calls.every(x=>x.content===reply));
});
test('运行中关闭规则后，不再发送；结果未知时停止本轮并保留待核',async()=>{
  const off=create({hook:(action,{store})=>{if(action==='type')store.db.settings.autoReply.enabled=false}});
  off.enable();await off.run(['offline']);assert.equal(off.calls.length,0);
  const m=create();m.enable();const result=await m.run(['offline','second']);
  assert.equal(result.sum.pending,1);assert.equal(result.sum.replied,0);assert.equal(result.sum.failed,0);
  assert.equal(m.calls.length,1);assert.equal(result.results.length,1);
});
test('本机演练只认本条内新增的已发送提示',async()=>{
  const m=create({demo:true}),r=(await m.read())[0];
  assert.equal((await m.send(r)).verified,true);
});
test('演练评论同文不同作者时只回选中的作者，整页出现同文不算已回复',async()=>{
  for(const noReceipt of [false,true]){
    const m=create({demo:true,comment:true,noReceipt});
    const q={author:'乙',match:text,text:reply,confirm:true};
    await assert.rejects(m.scrape.replyComment('offline',{...q,author:''}));
    const result=await m.scrape.replyComment('offline',q);
    assert.equal(result.verified,!noReceipt);assert.deepEqual(m.calls,[{author:'乙',content:reply}]);
  }
});
function comments(){
  const account=id=>({id,name:id,platform:'xhs',loginState:'ok'});
  const calls=[],store={db:{accounts:[account('甲'),account('乙')],tasks:[]},save(strict){assert.strictEqual(strict,true);this.disk=JSON.stringify(this.db)}};
  const row={author:'来访者',person:'/user/profile/'+'c'.repeat(24),cover:'/cover1',hint:'评论了你的笔记',text,time:'12:34',quote:''};
  const detail={ref:'a'.repeat(24),work:'原文',url:'https://memory.invalid/explore/'+'b'.repeat(24),answered:false};
  const options={};
  const mockSession=async(a,fn)=>fn({
    rows:{rows:[{...row}],omitted:0},locate:async()=>({...detail}),
    respond:async(target,msg,before)=>{options.hook?.();before();calls.push([a.id,detail.ref,msg]);if(options.disconnect)throw Error('模拟断开')}
  });
  function load(){
    return moduleFrom('comment-inbox',{'node:crypto':require('node:crypto'),'./comment-page':{},'./release-desktop':{busy:()=>false}},{mockSession});
  }
  let mod=load();
  const current=(id='甲')=>store.db.accounts.find(a=>a.id===id).comments[0];
  const run=(action,id='甲',guard)=>mod.run(store,{id,action,key:action==='sync'?'':current(id).key,author:row.author,match:row.text,confirm:true,text:reply},guard);
  async function refresh(id='甲'){await run('sync',id);await run('locate',id);return current(id)}
  return {store,row,detail,run,refresh,current,calls,options,reload(){store.db=JSON.parse(store.disk);mod=load()}};
}
test('评论待核时封面路径变化，刷新及重开均不能二次提交；不同评论或不同账号不受影响',async()=>{
  for(const restart of [false,true]){
    const m=comments();await m.refresh();assert.equal((await m.run('reply')).verified,false);
    if(restart)m.reload();
    m.row.cover='/cover2';await m.refresh();
    await assert.rejects(m.run('reply'),/待核实/);
    assert.equal(m.calls.length,1,'封面变化后同一原评论的发送次数');
    assert.equal(m.current().sending,true);
    await m.refresh('乙');await m.run('reply','乙');
    m.row.cover='/cover3';m.detail.ref='d'.repeat(24);await m.refresh();await m.run('reply');
    assert.equal(m.calls.length,3);
  }
});
test('评论断连只记待核实，清除行标志或重载均不能越过原评论编号防重',async()=>{
  const m=comments();await m.refresh();m.options.disconnect=true;
  assert.equal((await m.run('reply')).pending,true);
  m.reload();delete m.current().sending;await assert.rejects(m.run('reply'),/待核实/);
  m.detail.ref='';await assert.rejects(m.run('locate'));
  assert.equal(m.calls.length,1);
});
test('旧评论只有行内待核标记时，封面变化后也能阻断重复提交',async()=>{
  const m=comments();const r=await m.refresh();
  r.sending=true;m.row.cover='/cover_new';await m.refresh();
  await assert.rejects(m.run('reply'),/待核实/);assert.equal(m.calls.length,0);
});
test('评论点击前关闭规则、登录失效或待核写入失败，一律不点发送',async()=>{
  for(const type of ['disable','logout','save']){
    const m=comments();await m.refresh();let enabled=true;
    m.options.hook=()=>{
      if(type==='disable')enabled=false;
      if(type==='logout')m.store.db.accounts[0].loginState='expired';
      if(type==='save')m.store.save=()=>{throw Error('模拟磁盘异常')};
    };
    await assert.rejects(m.run('reply','甲',()=>{if(!enabled)throw Error('规则已关闭')}));
    assert.equal(m.calls.length,0);assert(!m.current().sending);
  }
});
(async()=>{for(const [title,fn]of cases){await fn();console.log('PASS '+title)}console.log('离线通过 '+cases.length+' 项，仅内存模拟。')})().catch(e=>{console.error(e);process.exitCode=1});

