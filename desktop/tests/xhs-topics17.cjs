'use strict';
const assert=require('node:assert/strict');
const {addTopics}=require('../app/main/xhs-topics');
async function probe(topic,mode){
 const written=[],picks=[];
 const tools={
  guard(){},
  async call(_,x){
   const {action,topics,query}=x;
   assert.deepEqual(topics,[topic]);
   if(action==='focus')return {prefix:''};
   if(action==='pick'){
    picks.push(query);
    if(mode==='duplicate')return {error:'平台有多个同名话题'};
    return {ok:mode==='late'&&picks.length===2};
   }
   if(action==='verify')return {ok:mode==='late'};
   return {ok:mode!=='changed'};
  },
  async until(fn,msg){
   if(!await fn())throw Error(msg);
  }
 };
 const run=()=>addTopics(tools,{insertText:v=>written.push(v)},'样例',{topics:[topic],description:'示例'});
 if(mode==='late'){
  await run();
  assert.deepEqual(picks,[topic,Array.from(topic).slice(0,-1).join('')]);
 }else if(mode==='miss'){
  await assert.rejects(run,e=>e.message==='未找到已有话题 #'+topic&&e.code==='XHS_TOPIC_MISS'&&e.topic===topic);
 }else{
  await assert.rejects(run,e=>!e.code&&/同名|变化|未找到/.test(e.message));
 }
 assert.equal(written[0],'#'+topic);
 assert(written.length<=2);
}
(async()=>{
 for(const topic of ['AI提示词','城市漫游','手作🧶'])for(const mode of ['miss','late','duplicate','changed'])await probe(topic,mode);
 await probe('花','miss');
 console.log('PASS xhs-topics17 13 scenarios');
})().catch(e=>{console.error(e);process.exitCode=1});
