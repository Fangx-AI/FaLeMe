'use strict'
const a=require('node:assert/strict'),sandbox=require('./owner-fixture.cjs')
const all=n=>n?.tag?[n,...n.children.flatMap(all)]:[]
const txt=n=>n?.tag?(n.textContent||n.children.map(txt).join('')):String(n??'')
;(async()=>{

 const row={...sandbox.person(),platform:'bili',name:'主站'},x=sandbox.setup({accounts:[row]})
 const before=JSON.stringify(x.store.db);let calls=0
 x.mock.read=args=>{calls++;args.confirmOwner('778899');return args.mode==='stats'?{fans:0}:[sandbox.work()]}
 const ui=await sandbox.render(x,'accounts')
 const detail=ui.nodes('button').find(n=>txt(n)==='详情');a.ok(detail);await detail.props.onclick()
 const modal=ui.opened(),btn=all(modal).find(n=>n.tag==='button'&&txt(n)==='确认是本人并预览')
 a.ok(btn);a.ok(!all(modal).some(n=>txt(n)==='只读预检'))
 const input=all(modal).find(n=>n.tag==='input')
 input.value='bad';await btn.props.onclick();a.equal(calls,0)
 input.value='778899';await btn.props.onclick();a.equal(input.value,'');a.equal(calls,2)
 a.ok(txt(modal).includes('粉丝 0'));a.ok(txt(modal).includes('1 条稿件'));a.ok(!txt(modal).includes('778899'));a.equal(JSON.stringify(x.store.db),before)
 console.log('PASS navigation-only account detail, invalid and valid UID, no binding, field cleared')
})().catch(e=>{console.error(e);process.exitCode=1})
