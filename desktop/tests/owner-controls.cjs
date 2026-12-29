'use strict'
const a=require('node:assert/strict'),sandbox=require('./owner-fixture.cjs')
const all=n=>n?.tag?[n,...n.children.flatMap(all)]:[]
const txt=n=>n?.tag?(n.textContent||n.children.map(txt).join('')):String(n??'')
;(async()=>{
 let count=0
 for(const platform of ['douyin','xhs',...Object.keys(require('../app/main/platforms/sites').ALL)].filter(p=>p!=='demo')){
 const row={...sandbox.person(),platform},x=sandbox.setup({accounts:[row]})
 const snapshot=JSON.stringify(x.store.db)
 let calls=0;x.observe.browse=async input=>{calls++;input.confirmOwner?.('555');return input.mode==='stats'?{fans:'0'}:[sandbox.work()]}
 const ui=await sandbox.render(x,'accounts')
 const detail=ui.nodes('button').find(n=>txt(n)==='详情');a.ok(detail,platform)
 await detail.props.onclick()
 const modal=ui.opened(),btn=all(modal).find(n=>n.tag==='button'&&txt(n)===(platform==='bili'?'只读预览':'只读预检'))
 if(platform==='qy'){a.ok(!btn);a.ok(txt(modal).includes('客户数不计作粉丝'))}
 else{
 a.ok(btn,platform);await btn.props.onclick();a.ok(txt(modal).includes(platform==='bili'?'粉丝 0':'粉丝总量 0'),platform+' '+txt(modal).slice(-90))
 a.equal(calls,platform==='bili'?2:1)
 }
 a.equal(JSON.stringify(x.store.db),snapshot);count++
 }
 console.log('virtual account detail controls and read-only state',count)
})().catch(e=>{console.error(e);process.exitCode=1})
