const cp=require('child_process'),fs=require('fs'),path=require('path'),os=require('os')
const list=[['protect','local-library','resize','login-dept','login-protocol','stats-dept --strict','rules','inbox-dept'],['core-delivery','h5-login','h5-inbox','h5-core','h5-accept','h5-ui'],['accept-delivery','accept-delivery --bypass','accept-delivery --editor','accept-delivery --restore'],['owner app','06-03','manual-demo','dual-ui'],['h5-cross','pages full']]
const env={...process.env,REVIEWAPP:path.resolve('app'),NO_PROXY:'*'}
for(const k of Object.keys(env))if(/^(?:https?|all)_proxy$|^DOUYA_|^DY_SHOT|^ELECTRON_|^STUDIO_|^NODE_OPTIONS$|^FALEME_/i.test(k))delete env[k]
if(!env.BROWSER_BIN||!fs.existsSync(env.REVIEWAPP+'/ui/app.js'))throw Error('environment')
const results=[]
async function run(spec){
 const [file,...args]=spec.split(' '),id=spec.replaceAll(' ','-')
 if(process.argv[2]&&!new RegExp(process.argv[2]).test(id))return
 const start=Date.now()
 await new Promise(done=>cp.execFile(process.execPath,['tests/'+file+'.cjs',...args],{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:5500000,env},(e,out,err)=>{
  const log=[out,err].join('\n');fs.writeFileSync('audit/'+id+'.log',log)
  console.log(e?'FAIL':'PASS',id,Date.now()-start,e?log.slice(-265):'')
  results.push({id,ok:!e,exit:e?.code||0,ms:Date.now()-start})
  if(e)process.exitCode=1;done()
 }))
}
Promise.all(list.map(async batch=>{for(const name of batch)await run(name)})).then(()=>fs.writeFileSync('audit/'+(process.argv[2]?'subset':'all')+'.json',JSON.stringify(results,null,2)))
