'use strict'
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict')
const f=path.resolve(__dirname,'../app/ui/app.js')
const read=()=>fs.readFileSync(f,'utf8')
const raw=read(),src=raw.replace(/\r\n/g,'\n')
assert(src.includes('function imageActions('),'apply image-order first')
const gate='const checkedMedia = pub.media;'
function build(){
 let s=src
 for(const [name,end] of [['mediaPreflight','async function mediaCheckNow('],['mediaCheckNow','const activeDraftSubmissions=']]){
   const i=s.indexOf('async function '+name+'('),j=s.indexOf(end,i+1)
   assert(i>0&&j>i)
   let body=s.slice(i,j)
   if(!body.includes(gate)){
     const patch=(a,b)=>{assert.equal(body.split(a).length,2,a);body=body.replace(a,b)}
     patch('const pub = pubOf(kind);',`const pub = pubOf(kind);
    const checkedMedia = pub.media;
    const changed = () => kind==='pub-image' && (pubOf(kind)!==pub || checkedMedia!==pub.media);
    const outdated = () => { toast('稿件或图片顺序已变化，请重新核对。'); return false; };`)
     patch('      pub.draftId = d.id;', '      if (changed()) return outdated();\n      pub.draftId = d.id;')
     patch('      state.mediaCheck = ck;', '      if (changed()) return outdated();\n      state.mediaCheck = ck;')
     s=s.slice(0,i)+body+s.slice(j)
   }
 }
 return s
}
async function test(s){
 const block=s.slice(s.indexOf('async function mediaPreflight('),s.indexOf('const activeDraftSubmissions='))
 for(const name of ['mediaPreflight','mediaCheckNow'])for(const step of ['drafts.save','media.check']){
  const pub={media:[{name:'X',path:'X'}],accountIds:['mock'],draftId:'old'}
  const ctx={state:{},kindOfPub:()=> 'image',pubOf:()=>pub,toast:()=>{},rpc:async m=>{
    if(m===step)Object.assign(pub,{media:[{name:'Y',path:'Y'}],draftId:'new'})
    return {id:'old',ok:true,items:[]}
  }}
  vm.runInNewContext(block,ctx)
  const ok=await ctx[name]('pub-image')
  assert.equal(pub.draftId,'new',name+' '+step+' retained current draft')
  assert.equal(ctx.state.mediaCheck,undefined)
  assert.equal(ok,false)
 }
}
;(async()=>{
 if(!src.includes(gate))await assert.rejects(test(src),/retained current draft/)
 const next=build()
 new vm.Script(next)
 await test(next)
 assert.equal(read(),raw)
 if(!process.argv.includes('--check') && next!==src)fs.writeFileSync(f,next)
 console.log('PASS stale preflight saves and checks never change the newly opened draft (4 cases)')
})().catch(e=>{console.error(e);process.exitCode=1})
