'use strict';
const fs=require('fs'),path=require('path');
async function upload(t,file){
 const st=fs.statSync(file);
 if(!st.isFile()||st.size<1||st.size>512*1024*1024||!/\.(mp4|mov)$/i.test(file))throw Error('请选择 512 MB 内的 MP4 或 MOV');
 const input=()=>[...document.querySelectorAll('input[type=file]')].filter(e=>/video|mp4/i.test(e.accept)).length===1;
 await t.until(()=>t.call(input),'未找到唯一的视频上传入口');
 const key='__studioMedia'+require('crypto').randomBytes(8).toString('hex');
 try{
  await t.call(k=>{window[k]=[]},key);
  for await(const chunk of fs.createReadStream(file,{highWaterMark:768*1024})){
   await t.call(({k,data})=>{window[k].push(Uint8Array.from(atob(data),c=>c.charCodeAt(0)))},{k:key,data:chunk.toString('base64')})
  }
  const ok=await t.call(({k,name,size})=>{
    const inputs=[...document.querySelectorAll('input[type=file]')].filter(e=>/video|mp4/i.test(e.accept));
    if(inputs.length!==1||inputs[0].files.length)return false;
    const file=new File(window[k],[name].join(''),{type:/\.mov$/i.test(name)?'video/quicktime':'video/mp4'});
    if(file.size!==size)return false;
    const dt=new DataTransfer();dt.items.add(file);inputs[0].files=dt.files;inputs[0].dispatchEvent(new Event('change',{bubbles:true}));return true;
  },{k:key,name:path.basename(file),size:st.size});
  if(!ok)throw Error('媒体选择发生变化');
 }finally{await t.call(k=>{delete window[k]},key).catch(()=>{})}
}
module.exports=upload;