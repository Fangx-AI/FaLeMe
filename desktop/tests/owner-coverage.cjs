'use strict'
const fs=require('fs'),p=require('path'),a=require('node:assert/strict')
const root=require('node:path').resolve(__dirname,'..'),ins=require(p.join(root,'app/main/insights.js'))
const {setup,render,person}=require('./owner-fixture.cjs')
const now=Date.parse('2026-12-28T06:00:00Z'),stamp=n=>new Date(now-n*86400000).toISOString(),day=n=>stamp(n).slice(0,10)
let passed=0,failed=0
async function t(k,fn){try{await fn();passed++}catch(e){console.log(k,e.message.slice(0,70));failed++}}
;(async()=>{
for(const platform of ['sph','douyin','xhs','bili','wechat','netease','om','sohu','weibo','toutiao','zhihu','baijiahao']){
 const user={...person(),platform}
 for(const [label,patch,ok] of [
 ['precise',{},true],['report',{sources:{fans:'报表',playN:'报表'}},false],['cache',{sources:{}},false],
 ['wrong time',{times:{fans:stamp(2),playN:stamp(2)}},false],['missing field',{times:{likes:stamp(1)}},false],
 ['unknown',{sources:undefined},false],['test',{simulated:true},false],['approx',{approx:{playN:'1万',fans:'1万'}},false]]){
 const sample=(n,x,extra)=>({accountId:user.id,day:day(n),at:stamp(n),times:{fans:stamp(n),playN:stamp(n)},sources:{fans:'后台',playN:'后台'},fans:x,playN:x,...extra})
 const l=sample(1,0,patch),r=sample(0,17,{})
 const row={kind:'mine',owner:user.id,platform,method:'后台',points:{[day(0)]:r,[day(1)]:l}}
 await t(platform+' '+label+' diff',()=>a.equal(ins.diff(row,'playN',1,now)?.delta??null,ok?17:null))
 await t(platform+' '+label+' account',()=>a.equal(ins.build({accounts:[user],logs:[],history:[l,r],rows:[]},{days:1},now).accounts[0].delta,ok?17:null))
 }
}
console.log({passed,failed});if(failed)process.exitCode=1
})().catch(e=>{console.error(e);process.exitCode=2})
