'use strict'
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict')
const file=path.resolve(__dirname,'../app/ui/app.js')
let src=fs.readFileSync(file,'utf8')
if(!src.includes('function imageActions('))src=require('./image-order.cjs').src
const cut=(a,b)=>{let i=src.indexOf(a),j=src.indexOf(b,i+1);assert(i>=0&&j>i);return src.slice(i,j)}
const scripts=cut('const removedImages','function pagePublish(')+cut('async function submitDraftOnce(','// ---------------- 页面：发布记录')
const m=n=>({name:n,path:n})
const kind='pub-image'
async function run(){
 const pub={media:['A','B','C'].map(m),accountIds:['id'],title:'测试',body:'正文',step:'form'}
 const calls=[],acc={name:'虚拟',id:'id',platform:'demo',loginState:'ok'}
 const paths=()=>pub.media.map(x=>x.path).join('')
 let edit=()=>{},late=()=>{}
 const ctx={el:(tag,p,c)=>({...p,c}),pubOf:()=>pub,renderPage:()=>{},state:{accounts:[acc],settings:{}},
  PLATFORMS:{},kindOfPub:()=> 'image',canDistribute:()=>true,toast:()=>{},refresh:()=>{},openTab:()=>{},
  confirmBox:async()=>true,mediaPreflight:async()=>{edit();return true},rpc:async(name,p)=>{
    calls.push(name)
    if(name==='tasks.previewImage')return {accounts:[acc],manualOnly:true,scheduledAt:null,confirmationId:'proof',expiresAt:Date.now()+60000}
    if(name==='drafts.save'){assert.equal(p.draft.media.join(''),paths());late();return {id:'saved'}}
    if(name==='tasks.create'){assert.equal(p.confirmationId,'proof');return {id:'job'}}
    assert.equal(name,'tasks.cancelImagePreview')
  }}
 vm.runInNewContext(scripts,ctx)
 const a=()=>ctx.imageActions(pub,kind)
 const click=(i,j)=>a().tools(i).c[j].onclick()
 assert(a().tools(0).c[1].disabled&&a().tools(2).c[2].disabled)
 click(2,0);assert.equal(paths(),'CAB')
 click(0,2);assert.equal(paths(),'ACB')
 click(2,1);assert.equal(paths(),'ABC')
 click(1,3);assert.equal(paths(),'AC');a().undo().onclick();assert.equal(paths(),'ABC');assert(!a().undo())
 a().clear();assert.equal(paths(),'');assert.equal(pub.step,'hero');a().undo().onclick();assert.equal(paths(),'ABC')
 pub.media=[m('D')];click(0,3);assert.equal(pub.step,'hero');let undo=a().undo()
 pub.media=[m('X'),m('Y')];undo.onclick();assert.equal(paths(),'XY');assert(!a().undo())
 edit=()=>{click(1,0);click(1,0)}
 await ctx.submitDraftOnce(kind,false);assert.deepEqual(calls.splice(0),['tasks.previewImage','tasks.cancelImagePreview'])
 edit=()=>{};late=()=>{pub.draftId='other';pub.media=pub.media.slice()}
 await ctx.submitDraftOnce(kind,false);assert.deepEqual(calls.splice(0),['tasks.previewImage','drafts.save','tasks.cancelImagePreview']);assert.equal(pub.draftId,'other')
 late=()=>{};click(1,0);await ctx.submitDraftOnce(kind,false);assert.equal(paths(),'YX')
 assert.deepEqual(calls,['tasks.previewImage','drafts.save','tasks.create'])
 console.log('PASS cover, reorder, first/last, undo, clear, empty, draft switch, revoked preview on reverse edits and save race, stable ordered submission')
}
run().catch(e=>{console.error(e);process.exitCode=1})
