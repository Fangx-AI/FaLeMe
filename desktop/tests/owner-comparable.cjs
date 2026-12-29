'use strict';
// Synthetic in-memory checks only. Replays dashboard and account display separately.
const fs=require('node:fs'),p=require('node:path'), root=require('node:path').resolve(__dirname,'..');
const {setup,person,render}=require('./owner-fixture.cjs');
const day=n=>new Date(Date.now()+28800000-n*86400000).toISOString().slice(0,10),stamp=n=>day(n)+'T00:00:00Z';
const checks=[];
function record(platform,name,expected,found){checks.push({platform,name,expected,found,pass:expected===found})}
(async()=>{
for(const platform of ['sph','xhs','douyin','bili','netease','baijiahao','toutiao','om','weibo','wechat','zhihu','sohu']){
 const user={...person(),platform},h=setup({accounts:[user]});
 const rec=(n,fans,opts={})=>({day:day(n),at:stamp(n),times:{fans:stamp(n)},sources:{fans:'后台'},accountId:user.id,fans,...opts});
 const cases=[
  ['two known values',rec(30,5),rec(0,12),7],
  ['known zero',rec(30,0),rec(0,0),0],
  ['negative case',rec(30,5),rec(0,0),-5],
  ['approximate baseline',rec(30,5,{approx:{fans:'5k'}}),rec(0,12),null],
  ['mixed origin',rec(30,5,{sources:{fans:'报表'}}),rec(0,12),null],
  ['unknown origin mixed with backend',rec(30,5,{sources:undefined}),rec(0,12),null],
  ['explicit missing time mixed with backend',rec(30,5,{times:{likes:stamp(30)},sources:{likes:'后台',fans:'后台'}}),rec(0,12),null],
  ['wrong field date',rec(30,5,{times:{fans:stamp(31)}}),rec(0,12),null],
  ['different account',rec(30,5,{accountId:'wrong'}),rec(0,12),null],
  ['no time',rec(30,5,{times:undefined,at:undefined}),rec(0,12),null],
  ['rounding to zero',rec(30,0,{approx:{fans:'不足1万'}}),rec(0,2),null],
  ['short interval',rec(29,5),rec(0,12),null],
 ];
 for(const [name,l,r,want] of cases){
  h.store.db.statsHistory=[l,r];record(platform,name,want,h.mine().accounts[0].net30??null)
 }
 const scenarios=[
  ['ordinary',{},true],['imported',{sources:{fans:'报表'}},false],['simulated',{simulated:true},false],
  ['wrong timestamp',{times:{fans:stamp(2)}},false],['source absent',{sources:undefined},false],['approx',{approx:{fans:'1.2万'}},false]
 ];
 for(const [name,patch,want] of scenarios){
   h.store.db.statsHistory=[rec(1,123,patch),rec(0,140)];
   const acct=await render(h,'accounts'),dash=await render(h,'dash');
   record(platform,'account change '+name,want,acct.cells().includes('+17'));
   record(platform,'dashboard change '+name,want,dash.text().includes('+17　1/1'));
 }
 record(platform,'no unmocked activity',0,h.blocked.length)
}
const fail=checks.filter(x=>!x.pass),allNames=[...new Set(fail.map(x=>x.name))];

console.log(checks.length,fail.length,allNames.map(n=>n+' '+fail.filter(x=>x.name===n).length));
process.exitCode=fail.length?1:0;
})().catch(e=>{console.error(e.message);process.exitCode=2})
