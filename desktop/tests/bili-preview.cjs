'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {setup,work,person}=require('./owner-fixture.cjs');
const probe=(h,p={id:'fake-a'})=>h.rpc('center.biliPreview',p);
function fixture(sets={}){
 const h=setup(sets),counter={n:0};
 h.mock.onSave=()=>{counter.n++;throw Error('unexpected write')};
 h.mock.read=({mode,account,confirmOwner})=>{
   assert.equal(account.id,'fake-a');confirmOwner('121212121');
   if(mode==='stats')return {fans:0,likes:10,plays:12000,approx:{plays:'1.2万'},secret:'fake_secret'};
   const w=[work({coin:0,bullet:12}),work({title:'无关的作品',url:'https://www.bilibili.com/video/BV1TEST00002',playN:43,likeN:undefined})];
   w.coverage={expected:8,rounds:1,limit:100,reason:'达到单次上限'};
   return w;
 };
 const before=JSON.stringify([h.mine(),h.store.db]);
 h.verify=()=>{assert.equal(h.center.progress(),null);assert.equal(counter.n,0);assert.equal(JSON.stringify([h.mine(),h.store.db]),before)};
 return h;
}
test('只读试取不更新身份、快照、历史、日志或其他账号，不返回作者与作品标识',async()=>{
 const h=fixture({accounts:[person(),person('fake-b')]});
 const x=await probe(h);h.verify();
 assert.equal(x.ok,true);assert.equal(x.stats.fans,0);assert.equal(x.stats.plays,12000);assert.equal(x.stats.approx.plays,'1.2万');
 assert.equal(x.rows.length,2);assert.equal(x.coverage.expected,8);
 assert.equal(x.rows[0].bullet,12);assert.equal(x.rows[0].coin,0);
 assert.equal(x.rows[0].playN,0);assert.equal(x.rows[1].playN,43);assert(!('likeN' in x.rows[1]));
 assert.equal(h.calls.map(x=>x.mode).join(','),'stats,works');
 assert.doesNotMatch(JSON.stringify(x),/fake_secret|虚拟|无关|样例|BV1TEST|121212121|fake-a|https:/);
});
test('空账号、错误平台、账号丢失、批量、非正常登录均不打开窗口',async()=>{
 for(const p of [{},{id:''},{id:'fake-x'},{batch:['fake-a']},{id:'fake-a',batch:['fake-b']},{id:'fake-b'},{id:'fake-c'},{id:'fake-d'}]){
  const h=fixture({accounts:[person(),{...person('fake-b'),platform:'douyin'},{...person('fake-c'),loginState:'unknown'},{...person('fake-d'),loginRequired:true}]});
  const out=await probe(h,p);assert.equal(out.ok,false);assert.equal(h.calls.length,0);h.verify();
 }
});
test('同名换号、缺 UID、登录或验证门槛、中断、保存过的错误身份应停止且不污染数据',async()=>{
 for (const k of ['change','missing','login','verify','stop','pin','unconfirmed','mutated']) {
  const a=person(); if(k==='pin')a.biliReadIdentity='different';
  const h=fixture({accounts:[a]});const prev=h.mock.read;
  h.mock.read=job=>{
    if(k==='login')throw Error('需要登录 fake_secret');
    if(k==='verify')throw Error('需要验证 fake_secret');
    if(k==='stop')h.rpc('center.stop');
    if(k==='unconfirmed')return {fans:1};
    if(k==='mutated')a.name='changed';
    if(job.mode==='works')job.confirmOwner(k==='missing'?'':'121299999');
    return prev(job);
  };
  const x=await probe(h);
  if(k==='mutated')a.name=person().name;
  assert.equal(x.ok,false,k);assert(!x.rows&&!x.stats);assert.doesNotMatch(JSON.stringify(x),/fake_secret/);
  if(!['change','missing'].includes(k))assert.equal(h.calls.length,1,k);
  h.verify();
 }
});
test('一项试读期间拒绝并发试读，停止后释放原采集锁',async()=>{
 const h=fixture();let next;
 h.mock.read=({confirmOwner})=>{confirmOwner('999');return new Promise(resolve=>{next=()=>resolve({fans:1})})};
 const first=probe(h);const other=await probe(h);assert.equal(other.ok,false);assert.equal(h.calls.length,1);
 h.rpc('center.stop');next();assert.equal((await first).ok,false);h.verify();
});
test('只有昵称一致时可读，身份依据单独标注，首次试读不触发日更',async()=>{
 const h=fixture();h.mock.read=({mode,confirmOwner})=>{confirmOwner('');return mode==='stats'?{fans:31}:[work()]};
 const x=await probe(h);assert(x.ok);assert.equal(x.identity,'nickname');h.verify();
 const before=h.calls.length;await assert.rejects(h.center.run({kind:'daily'}),/没有可采集/);
 assert.equal(h.calls.length,before);
});
test('已确认身份但缺粉丝总量时，仍可核实作品。重试窗口失败保留可验证的账号值',async()=>{
 const h=fixture();const read=h.mock.read;
 h.mock.read=p=>{if(p.mode==='stats'){p.confirmOwner('121212121');throw Error('B 站粉丝总量未取得，保留历史')}return read(p)};
 let x=await probe(h);assert.equal(x.ok,true);assert.equal(x.rows.length,2);assert.equal(x.stats,null);h.verify();
 h.mock.read=p=>{if(p.mode==='works'){p.confirmOwner('121212121');throw Error('未识别稳定的本人视频列表，保留历史')}return read(p)};
 x=await probe(h);assert.equal(x.ok,true);assert.equal(x.rows,null);assert.equal(x.stats.fans,0);h.verify();
});
