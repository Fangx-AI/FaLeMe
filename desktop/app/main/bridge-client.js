'use strict';
const key=process.env.STUDIO_PARENT;
delete process.env.STUDIO_PARENT;
let lines,socket;
function connect(){
 if(lines&&!socket.destroyed)return lines;
 socket=require('net').connect(Number(process.env.STUDIO_HELPER_PORT),'127.0.0.1');
 socket.on('error',()=>socket.destroy());
 socket.write(key+'\n');
 lines=require('readline').createInterface({input:socket});lines.on('error',()=>socket.destroy());
 return lines
}
function start(job,params,onClose){
 if(!/^[a-f0-9]{64}$/.test(key||''))throw Error('请通过发了么新版桌面快捷方式启动视频号');
 const id=require('crypto').randomUUID();
 const send=data=>socket.writable&&socket.write(JSON.stringify({id,...data})+'\n');
 const stream=connect();
 return new Promise((resolve,reject)=>{
  let closed=false,pending;
  job.command=action=>new Promise((ok,fail)=>{
    if(closed||pending)return fail(Error('视频号窗口忙或已关闭'));
    const seq=require('crypto').randomUUID();
    pending={seq,ok,fail,timer:setTimeout(()=>{pending=null;fail(Error('视频号未返回结果，请核对平台'))},85000)};
    send({type:'action',seq,action});
  });
  const timer=setTimeout(()=>{reject(Error('视频号服务未连接'));close()},8000);
  function close(){
   if(closed)return;
   closed=true;if(pending){clearTimeout(pending.timer);pending.fail(Error('视频号窗口已关闭'));pending=null}clearTimeout(timer);stream.removeListener('line',receive);stream.removeListener('close',end);
   send({type:'stop'});reject(Error('视频号窗口已关闭'));
  }
  job.view={isDestroyed:()=>closed,destroy:close,isMinimized:()=>false,show:()=>send({type:'show'}),focus:()=>{}};
  function end(){close();onClose()}
  function receive(line){
   let m;try{m=JSON.parse(line)}catch{return}
   if(m.id!==id||closed)return;
   if(m.answer&&m.answer===pending?.seq){const p=pending;pending=null;clearTimeout(p.timer);if(m.problem)p.fail(Error(m.problem));else p.ok(m.value);return}
   if(m.hello){clearTimeout(timer);send({type:'start',...params})}
   if(m.stage)job.stage=m.stage;
   if(m.result)resolve(m.result);
   if(m.error){reject(Error(m.error));if(m.fatal)close()}
   if(m.closed){close();onClose()}
  }
  stream.once('close',end);stream.on('line',receive);send({type:'hello'});
 });
}
module.exports={start};
