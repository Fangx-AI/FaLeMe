'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {diff}=require('../app/main/insights');
const H=3600000,DAY=24*H;
const day=t=>new Date(t+8*H).toISOString().slice(0,10);
function point(t,n,extra={}){
  const at=new Date(t).toISOString();
  return [day(t),{at,playN:n,times:{playN:at},sources:{playN:'后台'},...extra}];
}
for(const days of [1,3,7]){
  // Beijing 00:30 and 23:30 across year and month boundaries.
  for(const late of [false,true]){
    const end=Date.parse(late?'2025-03-01T23:30:00+08:00':'2026-01-01T00:30:00+08:00');
    const target=end-days*DAY,dir=late?-1:1;
    const correct=point(target+dir*2*H,4);
    const closer=point(target-dir*31*60000,3);
    const last=point(end,12);
    const read=(starts,kind='mine')=>diff({kind,platform:'douyin',method:'后台',
      points:Object.fromEntries([...starts,last])},'playN',days,end+1000);
    const prefix=days+'d '+(late?'late':'early');
    test(prefix+' selects the correct date before ranking by time',()=>{
      // The day after yesterday is the endpoint itself. Only one point per day is stored.
      const starts=day(end)===closer[0]?[correct]:[closer,correct];
      for(const items of [starts,starts.slice().reverse()]){
        const result=read(items);
        assert.equal(result?.delta,8);
        assert.equal(result.from,target+dir*2*H);
        assert.equal(result.hours,days*24-dir*2);
      }
    });
    test(prefix+' rejects missing, conflicting and out-of-tolerance endpoints',()=>{
      assert.equal(read([closer]),null);
      for(const extra of [{times:{}},{sources:{playN:'报表'}},{approx:{playN:true}},
        {times:{playN:new Date(target-dir*H).toISOString()}}]){
        assert.equal(read([point(target+dir*2*H,4,extra),closer]),null);
      }
      const limit=days===1?5:12;
      assert.equal(read([point(target+dir*limit*H,12)])?.delta,0);
      assert.equal(read([point(target+dir*(limit*H+1),4)]),null);
      assert.equal(read([point(target,13)]),null);
      if(closer[0]!==day(end))assert.equal(read([correct,closer],'peer')?.delta,9);
    });
  }
}
