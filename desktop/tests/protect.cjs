'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm')
const app=path.resolve(process.argv[2]||'app'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'fm07-fake-'))
process.on('exit',()=>{if(path.dirname(dir)===os.tmpdir()&&path.basename(dir).startsWith('fm07-fake-'))fs.rmSync(dir,{recursive:true,force:true})})
Object.assign(process.env,{LOCALAPPDATA:dir,APPDATA:dir,DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_DATA_DIR:dir,DOUYA_TEST_NO_LISTEN:'1',DOUYA_NO_OPEN:'1',NO_PROXY:'*'})
function stop(){throw Error('no external action')}
for(const f of ['exec','execFile','fork','spawn','execSync','execFileSync','spawnSync'])require('node:child_process')[f]=stop
require('node:net').Server.prototype.listen=require('node:net').Socket.prototype.connect=global.fetch=stop
const store=require(path.join(app,'main/store')), {db}=store
assert.equal(store.DATA_DIR,dir)
const {api}=require(path.join(app,'main/server'))
const groups=['展览','运动','出版']
db.accounts=Array.from({length:17},(_,i)=>({name:['南风茶室','青叶书店','明河设计'][i%3],id:'a'+i,platform:i%2?'xhs':'douyin',loginState:'ok',groups:i<12?[groups[i<5?0:i<7?1:2]]:[]}))
db.settings.groups=groups
const ids=db.accounts.map(a=>a.id),snap=()=>db.accounts.map(a=>[a.id,a.groups])
db.environments[0].accountIds=ids.slice()
const orig=snap(), folder=id=>path.join(dir,'electron/Partitions/acct-'+id)
for(const id of [...ids,'orphan']){fs.mkdirSync(folder(id),{recursive:true});fs.writeFileSync(path.join(folder(id),'placeholder'),'test')}
store.save(true)
let failed=0
function check(desc,fn){try{fn();console.log('PASS',desc)}catch(e){failed++;console.log('FAIL',desc,e.message.slice(0,100))}}
check('all original groups visible',()=>{assert.equal(api['accounts.list']().length,17);assert.deepEqual(api['groups.list']().names,groups)})
check('cancel expired login keeps saved account, groups and directory',()=>{
 db.accounts[2].loginState='unknown';store.save(true)
 const r=api['accounts.abandon']({id:ids[2]});assert.ok(r.kept&&fs.existsSync(folder(ids[2])));assert.deepEqual(snap(),orig);assert.deepEqual(db.environments[0].accountIds,ids)
})
check('stale dismissal cannot clear an unknown directory',()=>{api['accounts.abandon']({id:'orphan'});assert.ok(fs.existsSync(folder('orphan')))})
check('pending dismissal only cleans unused session',()=>{const a=api['accounts.add']({platform:'xhs',name:'临时频道'});assert(a.provisional);fs.mkdirSync(folder(a.id));api['accounts.abandon']({id:a.id});assert(!fs.existsSync(folder(a.id)))})
check('late cancellation after successful login keeps original session',()=>{const id=ids[1];assert(api['accounts.abandon']({id}).kept);assert(fs.existsSync(folder(id)))})
check('setting save uses the real server schema',()=>{
 const js=fs.readFileSync(path.join(app,'ui/app.js'),'utf8')
 const code=js.slice(js.lastIndexOf("await rpc('settings.set', {",js.indexOf('autoClick: !!fields.autoClick.checked')),js.indexOf('await refresh();',js.indexOf('autoClick: !!fields.autoClick.checked')))
 const fields=Object.fromEntries(['autoClick','showBrowser','stepDelayMs','maxRetries','videoWaitSeconds','chromePath'].map(k=>[k,{checked:false,value:k==='chromePath'?'':'1482'}]))
 vm.runInNewContext(code.trim().replace(/^await /,''),{rpc:(name,p)=>api[name](p),fields})
 assert.equal(JSON.parse(fs.readFileSync(store.DB_FILE,'utf8')).settings.stepDelayMs,1482)
})
check('failed settings write cannot report success or leave dirty state',()=>{
 const before=JSON.stringify(db.settings),real=fs.writeFileSync
 try{fs.writeFileSync=(p,...args)=>{if(p===store.DB_FILE+'.tmp')throw Error('fixture full');return real(p,...args)}
 assert.throws(()=>api['settings.set']({stepDelayMs:672}),/未保存/);assert.equal(JSON.stringify(db.settings),before)}finally{fs.writeFileSync=real}
})
check('disk account membership survives all actions',()=>{const saved=JSON.parse(fs.readFileSync(store.DB_FILE,'utf8'));assert.deepEqual(saved.accounts.map(a=>[a.id,a.groups]),orig);assert.deepEqual(saved.settings.groups,groups);assert(ids.every(id=>fs.existsSync(folder(id))))})
if(failed)process.exitCode=1
check('support report only exports counts and boolean checks',()=>{
 const pathName=api['support.export']().path
 const report=JSON.parse(fs.readFileSync(pathName,'utf8'))
 assert.deepEqual(Object.keys(report),['version','platform','arch','at','checks','accounts','queued','waiting'])
 assert(report.checks.length>=5)
 assert.equal(report.accounts,17)
 for(const item of report.checks){
  assert.deepEqual(Object.keys(item),['name','ok']); assert(/^[a-z]+$/.test(item.name));assert.equal(typeof item.ok,'boolean')
 }
})
if(failed)process.exitCode=1
