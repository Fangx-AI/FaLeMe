'use strict';
require('./publish-direct').clearEnv();
// An authenticated loopback channel between this launcher and its FaLeMe child.
const {spawn,fork}=require('child_process'),path=require('path'),crypto=require('crypto'),net=require('net'),readline=require('readline');
const root=path.resolve(__dirname,'../../..');
const key=crypto.randomBytes(32).toString('hex');
let worker,client,shell;
const send=m=>{if(client?.writable)client.write(JSON.stringify(m)+'\n')};
function stop(){if(worker?.connected)worker.send({type:'stop'},()=>{})}
function exit(){stop();client?.destroy();server.close();setTimeout(()=>process.exit(),1800).unref()}
const server=net.createServer(socket=>{
 if(client)return socket.destroy();
 socket.setTimeout(3000,()=>{if(client!==socket)socket.destroy()});
 socket.on('error',()=>socket.destroy());
 socket.on('close',()=>{if(client===socket){stop();client=null}});
 readline.createInterface({input:socket}).on("error",()=>socket.destroy()).on('line',line=>{
  if(!client){
   if(line!==key)return socket.destroy();
   socket.setTimeout(0);client=socket;return
  }
  if(client!==socket)return socket.destroy();
  let msg;try{msg=JSON.parse(line)}catch{return}
  const {id,type}=msg;
  if(type==='hello')return send({id,hello:true});
  if(type==='start'){
   if(worker)return send({id,error:'上次视频号窗口正在退出，请稍后重试',fatal:true});
   const child=worker=fork(path.join(__dirname,'bridge-channels.js'),[],{stdio:['ignore','ignore','ignore','ipc'],windowsHide:true});
   child.on('message',m=>send({...m,id}));
   child.once('error',()=>send({id,error:'视频号服务启动失败',fatal:true}));
   child.once('exit',()=>{worker=null;send({id,closed:true})});
   child.job=id;
  }
  if(worker?.connected&&worker.job===id)worker.send(msg,()=>{});
 });
});
server.listen(0,'127.0.0.1',()=>{
 shell=spawn(path.join(root,'发了么.exe'),process.argv.slice(2),{cwd:root,env:{...process.env,STUDIO_ANALYSIS_NODE:process.execPath,STUDIO_PARENT:key,STUDIO_HELPER_PORT:String(server.address().port)},stdio:'ignore',windowsHide:true});
 shell.on('exit',exit);shell.on('error',exit);
});