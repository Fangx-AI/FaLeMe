'use strict';
require('./publish-direct').clearEnv();
const {execute}=require('./analysis-jobs');
const {openIndex}=require('./analytics-index');
let revision,rows,index,dbFailure=false;
if(!process.send)throw Error('需要本机进程通道');
process.once('disconnect',()=>{try{index?.close()}finally{process.exit(0)}});
process.on('message', async msg=>{
 const {id,type,meta,opts,now}=msg;
 try{
  let changed=0;
  if(meta.official && type==='export'){
   const data=await execute(type,{...meta,rows:msg.rows},opts,now);
   process.send({id,ok:true,data,storage:index?'sqlite':dbFailure?'memory':'cold',count:rows?.length||0,changed});return;
  }
  if(msg.rows){
   if(!index&&!dbFailure)try{index=openIndex(msg.dir)}catch{dbFailure=true}
   try{if(index)changed=index.replace(msg.rows)}
   catch{try{index?.close()}catch{}index=null;dbFailure=true}
   revision=msg.revision;
   rows=msg.rows;
  }
  if(!rows||msg.revision!==revision)throw Error('分析索引版本已变化');
  const data=await execute(type,{...meta,rows},opts,now,index);
  process.send({id,ok:true,data,storage:index?'sqlite':'memory',count:rows.length,changed});
 }catch(err){
  process.send({id,ok:false,error:String(err.message||'分析失败').slice(0,140)});
 }
});


