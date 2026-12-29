'use strict'
const a=require('node:assert/strict'),{setup,person,work}=require('./owner-fixture.cjs')
const br=require('../app/main/bili-reader')
let pass=0,fail=0
const uid='96754321',id='original-bili'
async function test(issue,overrides={},request={}){
 const row={...person(id),name:'主站',...overrides},x=setup({accounts:[row]})
 if(issue==='duplicates')x.store.db.accounts.push(person('another'))
 if(issue==='hidden')x.center.setOwnerCheck(()=>false)
 const prior=JSON.stringify(x.store.db);x.mock.onSave=()=>a.fail('write')
 let calls=0
 x.mock.read=async args=>{
  calls++;a.notEqual(args.account,row);a.equal(args.account.id,id);a.equal(args.account.platformUid,uid)
  if(issue==='actual-driver'){
   return br.run(args,()=>({go:async()=>{},close(){},inspect:async(where,action,expected)=>{
    a.deepEqual(expected.names,[]);a.equal(expected.mid,uid);
    return {identity:'ok',observedMid:uid,stats:{fans:0},works:{rows:[work()],expected:1,hasNext:false}}
   }}))
  }
  if(issue===args.mode+'-error')throw Error('需验证')
  if(issue==='during'&&args.mode==='works')row.switching=true
  if(issue!==args.mode+'-unknown')args.confirmOwner(issue===args.mode+'-wrong'?'22222222':issue===args.mode+'-blank'?'':uid)
  return args.mode==='stats'?{fans:issue==='no-fans'?undefined:0,private:uid}:issue==='empty'?[]:[work({title:uid})]
 }
 try{
  const result=await x.rpc('center.checkBiliOnce',{id,uid,confirmed:true,...request})
  const ok=['ok','actual-driver'].includes(issue)
  a.equal(result.ok,ok);a.ok(!JSON.stringify(result).includes(uid))
  if(issue==='during')delete row.switching;
  a.equal(JSON.stringify(x.store.db),prior);a.equal(x.center.progress(),null)
  if(ok){a.equal(result.count,1);a.equal(result.stats.fans,0);a.equal(calls,2)}
  else if(issue.startsWith('stats-'))a.equal(calls,1)
  else if(!['during','no-fans','empty'].includes(issue)&&!issue.startsWith('works-'))a.equal(calls,0)
  pass++
 }catch(e){fail++;console.log('FAIL',issue,e.message.slice(0,65))}
}
;(async()=>{
 for(const k of ['ok','stats-error','works-error','during','no-fans','empty','stats-unknown','works-unknown','stats-blank','works-blank','stats-wrong','works-wrong','duplicates','hidden','actual-driver'])await test(k)
 for(const key of ['uid','platformUid','identityMismatch','identityUnverified','hidden','provisional','switching','loginRequired','biliReadIdentity'])await test(key,{[key]:true})
 for(const v of [{confirmed:false},{uid:'0'},{uid:'1.5'},{uid:' 981'},{url:'https://example.invalid'},{id:'wrong'}])await test('invalid',{},v)
 console.log({pass,fail});if(fail)process.exitCode=1
})().catch(e=>{console.error(e);process.exitCode=2})
