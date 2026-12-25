'use strict'
// No system profile, no real database. Trap every attempted write, including directory probes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm')
const app=process.env.REVIEWAPP||path.resolve(__dirname,'../app'),src=fs.readFileSync(path.join(app,'main/data-location.js'),'utf8')
const root=path.resolve(__dirname,'virtual-user'),local=path.join(root,'local'),expected=path.join(root,'daily/resources/app/data')
const mock=path.join(root,'test-empty')
const old=[path.join(local,'DouyaStudio'),path.join(local,'FaLeMeHarbor2'),path.join(root,'daily/resources/app/data'),path.join(root,'DouyaStudio')]
function load({env={},deny=false,bad=false}={}){
 const touched=[],files=new Map()
 for(const dir of old){
   files.set(path.join(dir,'douya-data.json'),JSON.stringify({accounts:[{id:'a',groups:['sample','work']},{id:'b',groups:['sample']}],settings:{groups:['sample','work','empty']}}))
   files.set(path.join(dir,'electron/Partitions/acct-a'),'placeholder')
 }
 const before=JSON.stringify([...files])
 function track(f){touched.push(f);if(deny)throw Error('read-only fixture')}
 const stub={existsSync:f=>files.has(f),mkdirSync:track,writeFileSync(f,v){track(f);files.set(f,v)},unlinkSync(f){track(f);files.delete(f)}}
 const m={exports:{}}
 const sandbox={module:m,__dirname:path.join(root,'daily/resources/app/main'),process:{pid:0,env:{LOCALAPPDATA:local,...env}},require:id=>{
   assert(['fs','path','os'].includes(id))
   return {fs:stub,path,os:{homedir:()=>root}}[id]
 }}
 let err
 try{vm.runInNewContext(bad?src.replace('if(packed && hasLibrary(bundled))','if(false)'):src,sandbox,{timeout:2000})}catch(e){err=e}
 const target=env.DOUYA_ALLOW_DIR_OVERRIDE==='1'?mock:expected
 assert(touched.length&&touched.every(f=>f===target||f.startsWith(target+path.sep)),'touched a different account library')
 assert.equal(JSON.stringify([...files]),before)
 if(deny){assert.match(err?.message||'',/停止启动/);return}
 if(err)throw err
 assert.equal(m.exports.dir,target)
}
assert.throws(()=>load({bad:true}),/touched a different account library/)
console.log('PASS a deliberately redirected library is detected')
load();console.log('PASS installed account library takes priority, no alternate storage writes')
load({env:{DOUYA_DATA_DIR:old[0]}});console.log('PASS inherited path alone cannot select the old library')
load({deny:true});console.log('PASS unwritable account library stops instead of falling back')
load({env:{DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_DATA_DIR:mock}});console.log('PASS explicit empty sandbox')