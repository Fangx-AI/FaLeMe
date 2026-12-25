'use strict';
// Turn a sequence of *new* image manuscripts into a local data file.
// No platform connection, application startup, account store, locks or publishing.
const fs=require('node:fs'),path=require('node:path');
const {loadPlan}=require('./app/main/xhs-series-plan');
async function assemble({out,startAt,endAt,intervalMinutes,allowSkip,group,files}){
 if(!out||!files?.length||!out.endsWith('.json')||[out,...files].some(f=>/^[\\/]{2}/.test(f)))throw Error('请指定本机输出 JSON 和按顺序排列的逐篇稿件');
 if(Date.parse(endAt)<=Date.now())throw Error('排期已过期，请保留为历史记录');
 const dir=fs.realpathSync(path.dirname(path.resolve(out))),target=path.join(dir,path.basename(out));
 const items=files.map(name=>{
  if(!/\.json$/i.test(name)||fs.statSync(name).size>2*1024*1024)throw Error('只接受本地稿件 JSON');
  const file=fs.realpathSync(name),folder=path.dirname(file);
  const rel=path.relative(dir,file);
  if(path.isAbsolute(rel)||rel.startsWith('..'+path.sep))throw Error('请把批次清单放在稿件的共同上级目录');
  if(['提交锁','二次预检锁','发布回执.jsonl'].some(k=>fs.existsSync(path.join(folder,k))))throw Error('所选稿件已有历史锁或回执，不能创建新排期');
  const doc=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  if(!doc?.account||!Array.isArray(doc.images))throw Error('稿件需要账号和图片列表');
  const images=doc.images.map(f=>{
   if(typeof f!=='string'||/^[\\/]{2}/.test(f))throw Error('图片需为本机文件');
   return path.relative(dir,path.resolve(folder,f)).split(path.sep).join('/');
  });
  return {...doc,images};
 });
 const account=items[0].account;
 if(typeof account!=='string'||items.some(x=>x.account!==account))throw Error('一份清单只能对应一个账号');
 const spec={format:'faleme-xhs-1',account,group,startAt,endAt,intervalMinutes,allowSkip,items};
 const body=JSON.stringify(spec,null,2)+'\n';
 // Use the production validator with no real accounts. Never replace an existing file.
 const tmp=path.join(dir,'.preview-'+require('node:crypto').randomUUID()+'.json');
 fs.writeFileSync(tmp,body,{encoding:'utf8',flag:'wx',mode:0o600});
 try{
  await loadPlan(tmp,{db:{accounts:[{platform:'xhs',name:account,id:'local-check',loginState:'ok',groups:group?[group]:[]}]}});
  fs.writeFileSync(target,body,{encoding:'utf8',flag:'wx',mode:0o600});
 }finally{fs.unlinkSync(tmp)}
 return items.length;
}
if(require.main===module){
 const [out,startAt,endAt,minutes,mode,group,...files]=process.argv.slice(2);
 if(!['ordered','allow-skip'].includes(mode)){
  console.error('node build-series.cjs 输出.json 开始时间 截止时间 间隔分钟 ordered或allow-skip 分组或- 稿件1.json 稿件2.json ...');
  process.exitCode=1;
 }else assemble({out,startAt,endAt,intervalMinutes:Number(minutes),allowSkip:mode==='allow-skip',group:group==='-'?undefined:group,files})
  .then(n=>console.log('已写入 '+n+' 篇，未授权、未排期、未上传。请从桌面图文发布页核对。'))
  .catch(e=>{console.error(e.code==='EEXIST'?'文件已存在，未覆盖':/^[一-龥]/.test(e.message)?e.message:'请核对本机稿件和图片路径');process.exitCode=1});
}
module.exports={assemble};
