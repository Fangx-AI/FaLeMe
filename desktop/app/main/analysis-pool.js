'use strict';
const path=require('node:path'),fork=require('node:child_process').fork;
const direct=require('./publish-direct');
const {execute}=require('./analysis-jobs');
function createPool(dir,{timeout=45000,idle=180000}={}){
 let child=null,loaded='',counter=0,timer,active=null,stopped=false;
 const waiting=[],coalesced=new Map();
 const stats={starts:0,retries:0,completed:0,fallbacks:0,storage:'cold',rows:0,changed:0};
 function retire(proc){
  if(!proc||proc!==child)return;
  child=null;loaded='';
  try{if(proc.connected)proc.disconnect()}catch{}
 }
 function connection(){
  if(child?.connected)return child;
  const exe=process.versions.electron?process.env.STUDIO_ANALYSIS_NODE:process.execPath;
  if(!exe||!path.isAbsolute(exe)||!/^node(\.exe)?$/i.test(path.basename(exe)))throw Error('未找到本机分析运行环境');
  const env={};
  for(const k of ['SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','LOCALAPPDATA','LANG','TZ'])if(process.env[k])env[k]=process.env[k];
  direct.clearEnv(env);
  const proc=fork(path.join(__dirname,'analysis-worker.js'),[],{
   execPath:exe,execArgv:[],cwd:__dirname,windowsHide:true,serialization:'advanced',
   env,stdio:['ignore','ignore','ignore','ipc']
  });
  stats.starts++;
  child=proc;loaded='';
  proc.on('error',()=>retire(proc));
  proc.once('exit',()=>retire(proc));
  return proc;
 }
 function request(job){
  const proc=connection(),id=++counter;
  proc.channel?.ref();proc.ref();
  return new Promise((resolve,reject)=>{
   let done=false;
   const finish=(err,result)=>{
    if(done)return;done=true;
    clearTimeout(deadline);
    proc.off('message',reply);proc.off('exit',lost);proc.off('disconnect',lost);proc.off('error',lost);
    if(err){retire(proc);reject(err)}else resolve(result);
   };
   const lost=()=>finish(Error('分析进程已退出'));
   function reply(m){
    if(m.id!==id)return;
    if(!m.ok)return finish(Error(m.error));
    if(!job.meta.official)loaded=job.revision;
    stats.storage=m.storage;stats.rows=m.count;stats.changed=m.changed;
    finish(null,m.data);
   }
   const deadline=setTimeout(()=>{finish(Error('分析超时'));try{proc.kill()}catch{}},timeout);
   proc.on('message',reply);proc.once('exit',lost);proc.once('disconnect',lost);proc.once('error',lost);
   try{
    const {revision,type,meta,opts,now}=job;
    proc.send({id,revision,type,meta,opts,now,dir,rows:loaded===revision?undefined:job.rows()},err=>{if(err)lost()});
   }catch(e){finish(e)}
  });
 }
 async function run(job){
  for(let attempt=0;attempt<2&&!stopped;attempt++){
   try{return await request(job)}catch{if(!attempt)stats.retries++}
  }
  if(stopped)throw Error('正在退出');
  stats.fallbacks++;stats.storage='inline';
  return execute(job.type,{...job.meta,rows:job.rows()},job.opts,job.now);
 }
 async function drain(){
  if(active||stopped)return;
  clearTimeout(timer);
  while(waiting.length&&!stopped){
   const job=active=waiting.shift();
   try{job.resolve(await run(job));stats.completed++}catch(err){job.reject(err)}
   finally{if(job.key)coalesced.delete(job.key);active=null}
  }
  child?.channel?.unref();child?.unref();
  timer=setTimeout(()=>{if(!active)retire(child)},idle);timer.unref();
 }
 function submit(spec){
  if(stopped)return Promise.reject(Error('正在退出'));
  if(spec.key&&coalesced.has(spec.key))return coalesced.get(spec.key);
  if(waiting.length>=10)return Promise.reject(Error('分析任务较多，请稍后重试'));
  const job={...spec,now:spec.now??Date.now()};
  const promise=new Promise((resolve,reject)=>Object.assign(job,{resolve,reject}));
  if(job.key)coalesced.set(job.key,promise);
  waiting.push(job);
  void drain();
  return promise;
 }
 function close(){
  stopped=true;clearTimeout(timer);
  for(const j of waiting.splice(0))j.reject(Error('正在退出'));
  coalesced.clear();retire(child);
 }
 return {submit,close,status:()=>({...stats,connected:!!child?.connected,active:active?.type||null,queued:waiting.length})};
}
module.exports={createPool};

