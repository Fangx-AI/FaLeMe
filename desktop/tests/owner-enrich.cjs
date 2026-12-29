'use strict'
const fs=require('fs'),vm=require('vm'),path=require('path'),a=require('assert/strict')
const root=require('node:path').resolve(__dirname,'..'),base=path.join(root,'app/main'),{setup,person}=require('./owner-fixture.cjs')
const {sites}=require(path.join(base,'observe')),detail=require(path.join(base,'detail-metrics'))
let pass=0,fail=0
async function run(platform,issue){
 const who={...person('local1'),platform,name:'虚拟甲'},ctx=setup({accounts:[who]})
 const title='合成稿件',time='2026-05-09 12:04',key=platform==='xhs'?'expose':'recommend'
 const row={title,time,reads:'10'}
 let closed=0,browse=0,calls=0,other=0,url='',detailPage=false
 const frame={
  async executeJavaScript(s){
   if(s.includes('querySelector(\'[class$="-avatar"]'))return [4,8]
   if(!detailPage){
    if(platform==='baijiahao'&&s.includes('document.querySelector(\'[class$="-avatar"]'))return [4,8]
    return {identity:'ok',stats:{fans:'2',works:'1'},rows:[row],length:200}
   }
   calls++
   if(issue==='redirect')url='https://example.invalid/'
   if(issue==='throw')throw Error('testing')
   if(issue==='missing')return {}
   if(issue==='conflict')return {conflict:true}
   if(issue==='wrong')return {who:'别人',data:[]}
   if(issue==='login')return {gate:true}
   return {who:who.name,data:issue==='no-data'?[]:[{title,time,metrics:{[key]:'0'}}]}
  }}
 class Window{
  constructor(opts){a.equal(opts.webPreferences.partition,'persist:acct-local1');this.webContents={
   mainFrame:frame,sendInputEvent(){},getURL:()=>url,session:{},setWindowOpenHandler(){},on(){},once(){},
   loadURL:async u=>{url=u;detailPage=/data-analysis|analysiscontent/.test(u)},isLoadingMainFrame:()=>issue==='switch'&&detailPage}}
  isDestroyed(){return closed>0}destroy(){closed++}
 }
 const guest={module:{exports:{}},URL,require:k=>{
  if(k==='electron')return {BrowserWindow:Window}
  if(k==='./publish-direct')return {confirm:async()=>{}}
  if(k==='./detail-metrics')return detail
  if(k==='./sohu-metrics')return {supplement:async()=>{other++}}
  throw Error(k)
 },setTimeout:(fn,t)=>setTimeout(fn,t<3000?1:t).unref(),clearTimeout}
 vm.runInNewContext(fs.readFileSync(path.join(base,'account-reader.js'),'utf8'),guest)
 ctx.observe.browse=async args=>{browse++;return guest.module.exports.collect({...args,site:sites[platform],limit:1})}
 const result=await ctx.run('works')
 const rows=ctx.mine().rows
 a.equal(closed,1);a.equal(other,0);a.equal(browse,1)
 if(['ok','no-data'].includes(issue)){
  a.equal(rows.length,1)
  if(platform==='sohu'){a.equal(calls,0);a.ok(rows[0].likeN==null)}
  else if(issue==='ok')a.equal(rows[0][key],0)
  else a.ok(rows[0][key]==null)
 }else{a.equal(rows.length,0);a.equal(who.works,undefined);if(issue!=='missing')a.equal(calls,1)}
}
;(async()=>{
 const keep=setInterval(()=>{},1000)
 try{
 for(const p of ['xhs','baijiahao','sohu'])for(const v of p==='sohu'?['ok']:['ok','no-data','wrong','conflict','login','redirect','switch','throw','missing']){
  try{await run(p,v);pass++}catch(e){fail++;console.log(p,v,e.message.slice(0,90))}
 }
 }finally{clearInterval(keep)}
 console.log({pass,fail});if(fail)process.exitCode=1
})()
