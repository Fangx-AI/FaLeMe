'use strict'
const fs=require('fs'),cp=require('child_process'),path=require('path'),assert=require('assert/strict'),crypto=require('crypto')
process.chdir(__dirname)
const dir=path.resolve('app'),legacy=process.env.LEGACYAPP
const regression=['safety-fixes-15','xhs-topics17','xhs-series17','xhs-series-ui17','series-pack17','series-boundaries17','bridge17','drafts17','reschedule17'].map(name=>'tests/'+name+'.cjs')
function verify(){
 const hash=crypto.createHash('sha256')
 const paths=fs.readdirSync(dir,{recursive:true}).sort().filter(x=>fs.statSync(path.join(dir,x)).isFile())
 for(const x of paths)hash.update(x.replaceAll('/','\\')).update(fs.readFileSync(path.join(dir,x)))
 const expected=fs.readFileSync('audit/accepted.sha256','utf8').trim()
 assert.equal(hash.digest('hex'),expected)
 const record=JSON.parse(fs.readFileSync('audit/final.json'))
 assert.equal(record.suites.length,24)
 assert(record.suites.every(x=>x.ok&&x.exit===0))
 assert.equal(expected,record.digest)
 assert.equal(record.navigation?.checks,71)
 assert.equal(record.navigation?.failed,0)
 assert.deepEqual(record.records?.checks,[120,37])
 assert(record.navigation?.oldFailures>0)
 assert.deepEqual(record.login?.checks,[93,21])
 assert.equal(record.login.penguinScenarios,7)
 assert.equal(record.recovery.files,paths.length)
 assert.equal(record.recovery.results.length,15+regression.length)
 assert(record.recovery.results.every(x=>x.ok&&x.exit===0))
 for(const cmd of regression)assert(record.recovery.results.some(x=>x.cmd===cmd),cmd)
 for(const file of [...regression,'build-series.cjs','run.cjs','verify-build.cjs'])assert(record.recovery.scripts[file],file)
 for(const [file,expected] of Object.entries(record.recovery.scripts))
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),expected,file)
 for (const [file,expected] of Object.entries(record.login.tests)) {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),expected,file)
 }
 console.log('PASS',paths.length,'files',record.suites.length,'recorded suites',record.recovery.results.length,'extra checks',expected)
}
verify()
if(process.argv.includes('--test')){
 assert(legacy&&fs.existsSync(path.join(legacy,'main/server.js')))
 const env={...process.env,NO_PROXY:'*',REVIEWAPP:dir}
 fs.mkdirSync('output/playwright',{recursive:true})
 for(const k of Object.keys(env))if(/^(?:https?|all)_proxy$|^DOUYA_|^DY_SHOT|^ELECTRON_|^STUDIO_|^NODE_OPTIONS$|^FALEME_/i.test(k))delete env[k]
 const base=process.argv.includes('--serial')?JSON.parse(fs.readFileSync('audit/final.json')).suites.map(x=>['run.cjs','^'+x.id+'$']):[['run.cjs','^(?!pages-full|h5-cross)'],['run.cjs','^(h5-cross)$'],['run.cjs','^(pages-full)$']]
 for(const cmd of [...base,['tests/login-expiry.cjs'],['tests/login-penguin.cjs'],['tests/login-feedback.cjs'],['tests/login-feedback.cjs','--transitions'],['tests/navigation.cjs','current'],['tests/order-ui.cjs'],['tests/record-confirm.cjs'],['tests/records.cjs'],['tests/records.cjs','--edge'],['tests/retry.cjs','app'],['ux/06-02.cjs'],['ux/06-05.cjs'],['ux/test-image-order.cjs'],['ux/image-preflight.cjs','--check'],['legacy/check.cjs'],...regression.map(x=>[x])]){
  cp.execFileSync(process.execPath,cmd,{env,windowsHide:true,stdio:'inherit'})
 }
 verify()
}
