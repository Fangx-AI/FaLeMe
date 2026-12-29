'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {setup,person,render}=require('./owner-fixture.cjs');
const insights=require('../app/main/insights');
const text=n=>n?.tag?n.children.map(text).join(''):String(n??'');
test('跨两次午夜的 26 小时样本不能冒充相邻日',()=>{
  const point=(at,playN)=>({source:'后台',at,playN});
  const end=point('2025-02-02T17:00:00Z',9);
  const row={kind:'mine',method:'后台',points:{'2025-02-01':point('2025-02-01T15:00:00Z',1),'2025-02-03':end}};
  assert.equal(insights.diff(row,'playN',1,Date.parse(end.at)),null);
  row.points={'2025-02-02':point('2025-02-01T17:00:00Z',0),'2025-02-03':end};
  assert.equal(insights.diff(row,'playN',1,Date.parse(end.at)).delta,9);
});
test('读取范围区分未配置、待登录、暂不支持、仅预览和可更新',async()=>{
  const h=setup({accounts:[{...person('fake-a'),platform:'xhs',loginRequired:true},
    {...person('fake-b'),platform:'qy'}, {...person('fake-c'),platform:'jianshu'},person('fake-d')]});
  const ui=await render(h,'accounts');
  const btn=ui.nodes('button').find(n=>text(n)==='读取范围');
  assert.ok(btn);await btn.props.onclick();
  const msg=text(ui.opened());
  for(const label of ['抖音未配置','小红书待登录','企微暂不支持','简书号仅预览','哔哩哔哩可手动更新'])assert.ok(msg.includes(label),label);
  assert.equal(h.calls.length,0);
});
