'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {setup,work,render,person,clone}=require('./owner-fixture.cjs');
const all=n=>n?.tag?[n,...n.children.flatMap(all)]:[];
const text=n=>n?.tag?n.children.map(text).join(''):String(n??'');
const click=(root,label)=>all(root).find(n=>n.tag==='button'&&text(n)===label).props.onclick();
function reader({mode,confirmOwner}){
  confirmOwner('121212121');
  if(mode==='stats')return {fans:0,plays:12000,approx:{plays:'1.2万'}};
  const rows=[work({coin:0,bullet:12})];
  rows.coverage={expected:4,reason:'达到单次上限'};
  return rows;
}
test('预览只展示本次有效覆盖，缺失、零值和历史不混用',async()=>{
  const h=setup();h.mock.read=reader;
  const before=clone(h.store.db),ui=await render(h,'accounts');
  await ui.nodes('button').find(n=>text(n)==='详情').props.onclick();
  await click(ui.opened(),'只读预览');
  assert.match(text(ui.opened()),/粉丝 0.*1 条稿件.*总数 4.*5 \/ 7.*未确认完整覆盖/);
  assert.deepEqual(clone(h.store.db),before);
});
test('手动更新只影响本人，重新载入保留单日快照和字段精度',async()=>{
  const disk=memory(),h=setup({disk,accounts:[person(),person('fake-b')]});
  const other=clone(h.accounts[1]);h.mock.read=reader;
  for(const mode of ['stats','works'])assert.equal((await h.run(mode)).ok,1);
  const h2=setup({disk,saved:clone(h.store.db)});
  const d=h2.mine();
  assert.deepEqual(clone(h2.accounts[1]),other);
  assert.equal(d.history.length,1);
  assert.equal(d.history[0].fans,0);
  assert.equal(d.accounts[0].stats.approx.plays,'1.2万');
  assert.equal(d.rows.length,1);
  assert.equal(d.rows[0].bullet,12);
  assert.equal(d.rows[0].coin,0);
  assert.equal(d.rows[0].shareN,undefined);
  const ui=await render(h2,'accounts');
  await ui.nodes('button').find(n=>text(n)==='详情').props.onclick();
  await click(ui.opened(),'B 站本人概况');
  assert.match(text(ui.opened()),/粉丝 0.*播放 约 12,000.*1 条稿件.*排行仅含本批有播放数的 1 条/);
});
test('缺少两页本人校验或中途变更时不更新账号和历史',async()=>{
  for(const mode of ['stats','works'])for(const conflict of [false,true]){
    const h=setup(),before=clone(h.store.db);
    h.mock.read=args=>{
      if(conflict){args.confirmOwner('121212121');args.confirmOwner('343434343')}
      return reader({...args,confirmOwner:()=>{}});
    };
    assert.equal((await h.run(mode)).ok,0);
    assert.deepEqual(clone(h.store.db),before);
    assert.equal(h.mine().rows.length,0);
  }
});
function memory(){return require('./owner-fixture.cjs').memoryDisk()}
