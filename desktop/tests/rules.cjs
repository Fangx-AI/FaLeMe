const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict')
const root=process.env.REVIEWAPP||path.join(__dirname,'../app')
const src=fs.readFileSync(path.join(root,'ui/studio.js'),'utf8')
let found=true, values=[],conf
const api=vm.runInNewContext(src.slice(src.indexOf('async function saveAutoReply('),src.indexOf('async function runAutoReplyNow('))+'\nsaveAutoReply',{
 dy:()=>({rpc:async(m,{conf:save})=>{conf=save;return save},renderPage(){}}),
 arState:()=>({conf:{rules:['old']}}),document:{getElementById:()=>found},collectAutoReplyRows:()=>values
})
;(async()=>{
 await api({},'dm');assert.equal(conf.rules.length,0)
 values=['selected'];await api({},'dm');assert.equal(conf.rules[0],'selected')
 await api({rules:[]},'dm');assert.equal(conf.rules.length,0)
 found=false;await api({enabled:false},'comment');assert.equal(conf.rules[0],'old')
 console.log('PASS visible empty list, edits, explicit clear and absent rule card')
})().catch(e=>{console.log(e.message);process.exitCode=1})