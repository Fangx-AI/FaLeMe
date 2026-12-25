'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const app = process.env.REVIEWAPP || path.join(__dirname, '../app');
const src = require('node:fs').readFileSync(path.join(app, 'ui/app.js'), 'utf8');
const start = src.indexOf('async function submitDraftOnce(');
const end = src.indexOf('\n  }', start);
assert(start >= 0 && end > start);
const code = new vm.Script('(' + src.slice(start, end + 4) + ')');

async function test(opt = {}) {
  const pub = {title:'初稿',body:'正文',tags:'话题',media:[{path:'a.png'},{path:'b.png'}],
    accountIds:['b','a'],scheduledAt:opt.time || '',draftId:'original'};
  const state = {settings:{autoClick:true},accounts:['a','b'].map(id=>({id,name:'演练'+id,platform:'demo',loginState:'ok'}))};
  const calls = [], notices = [], dialogs = [];
  const key = require('node:crypto').randomUUID();
  const submit = code.runInNewContext({
    state, pubOf:()=>pub, kindOfPub:k=>k.slice(4), canDistribute:a=>a.loginState==='ok',
    PLATFORMS:{demo:{name:'演练平台'}}, toast:t=>notices.push(t),
    confirmBox:async (title,text,action)=>{
      dialogs.push({title,text,action});
      opt.edit?.(pub,state);
      return !opt.cancel;
    },
    mediaPreflight:async ()=>!opt.stop,
    preflightContent:async ()=>!opt.risk,
    checkTimeConflicts:async ()=>({conflicts:0}),
    refresh:async ()=>{},openTab:()=>calls.push('records'),
    rpc:async (name,p)=>{
      calls.push(name);
      if(name==='tasks.previewImage'){
        if(opt.offline) throw Error('不可用');
        assert.equal(p.draft.kind,'image');
        assert.equal(p.draft.body,'正文');
        assert.equal(p.draft.media.join(','),'a.png,b.png');
        assert.equal(p.accountIds.join(','),'b,a');
        const accounts = p.accountIds.map(id=>({...state.accounts.find(a=>a.id===id)}));
        if(opt.wrong) accounts.reverse();
        return {accounts,manualOnly:opt.manual!==false,scheduledAt:p.scheduledAt,
          confirmationId:opt.missing?'':key,expiresAt:new Date(Date.now()+(opt.expired?-1000:300000)).toISOString()};
      }
      if(name==='drafts.save'){if(opt.late)pub.title='改稿';return {id:'original'};}
      if(name==='tasks.create'){
        if(opt.reject)throw Error('已过期');
        if(opt.valid)assert(p.confirmationId===key && p.fromImagePreview===true);
        else if(opt.other)assert(!('confirmationId' in p || 'fromImagePreview' in p));
        return {id:'task'};
      }
      if(name==='tasks.cancelImagePreview')assert(p.confirmationId===key);
      return {ok:true};
    }
  });
  await submit(opt.other || 'pub-image',!opt.queue);
  return {calls,notices,dialogs,pub};
}

(async()=>{
  for(const edit of [p=>p.body='改后',p=>p.media.reverse(),p=>p.accountIds.reverse(),p=>p.tags='新话题',
    p=>p.scheduledAt='2030-01-01T08:00',(_,s)=>s.accounts[0].platformUid='changed',(_,s)=>s.settings.autoClick=false]){
    const r=await test({edit});
    assert(!r.calls.includes('tasks.create'),'确认框内发生变化仍调用 tasks.create');
    assert.match(r.notices.join(''),/重新核对/);
    assert.deepEqual(r.calls,['tasks.previewImage','tasks.cancelImagePreview']);
  }
  for(const opt of [{cancel:true},{stop:true},{risk:true},{wrong:true},{late:true},{offline:true},{reject:true},{expired:true},{missing:true}]){
    const r=await test(opt);
    assert(!r.calls.includes('tasks.run')&&!r.calls.includes('records'));
    assert.equal(r.calls.filter(n=>n==='tasks.create').length,opt.reject?1:0);
    if(!opt.offline&&!opt.missing)assert.equal(r.calls.at(-1),'tasks.cancelImagePreview');
    if(opt.reject||opt.late||opt.wrong||opt.offline||opt.expired||opt.missing)assert.match(r.notices.join(''),/重新核对/);
    assert.equal(r.pub.title,opt.late?'改稿':'初稿');
    assert.equal(r.pub.draftId,'original');
    r.pub.body='继续编辑';
    assert.equal(r.pub.body,'继续编辑');
  }
  for(const opt of [{},{queue:true,manual:false},{time:'2030-01-01T08:00'}]){
    const r=await test({...opt,valid:true});
    assert.deepEqual(r.calls,['tasks.previewImage','drafts.save','tasks.create',...(!opt.time&&!opt.queue?['tasks.run']:[]),'records']);
    assert.equal(r.dialogs[0].action,'继续检查并加入队列');
    assert.match(r.dialogs[0].text,/演练b.*演练a/s);
    assert.match(r.dialogs[0].text,opt.manual===false?/自动提交/:/手动确认/);
  }
  for(const other of ['pub-video','pub-article']){
    assert.deepEqual((await test({other})).calls,['drafts.save','tasks.create','tasks.run','records']);
  }
  console.log('图文确认 UI 隔离回归通过');
})().catch(e=>{console.error(e.message);process.exitCode=1});
