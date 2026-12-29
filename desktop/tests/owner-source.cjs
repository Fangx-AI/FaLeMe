'use strict'
const a=require('assert/strict'),p=require('path'),base=require('node:path').resolve(__dirname,'..')
const {setup,person,render}=require('./owner-fixture.cjs'),insights=require(p.join(base,'app/main/insights'))
const now=Date.now(),day=n=>new Date(now+288e5-864e5*n).toISOString().slice(0,10),stamp=n=>new Date(now-864e5*n-500).toISOString()
let ok=0,failed=0
async function test(issue){
 const account={...person(),platform:'sohu'},h=setup({accounts:[account]})
 const add=(n,extra={})=>h.center.ingest({kind:'mine',platform:'sohu',owner:account.id,method:'后台'},[{title:'虚拟标题',time:day(3),likeN:n?'0':'12',...extra}],stamp(n))
 add(1);add(0)
 const row=h.center.data().rows[0]
 const expected=issue==='direct'?12:null
 if(issue!=='direct'){
  delete row.sohuOwnerLike
  for(const s of Object.values(row.points))delete s.sohuOwnerLike
  if(issue==='evidence')row.evidence={likeN:'搜狐公开页点赞数'}
  if(issue==='point')row.points[day(1)].evidence={likeN:'搜狐公开页显示首赞'}
  if(issue==='replaced')add(0,{reads:8})
 }
 const original=JSON.stringify(row)
 const rendered=h.mine().rows[0]
 a.equal(insights.diff(row,'likeN',1,now)?.delta??null,expected)
 a.equal(insights.diff(rendered,'likeN',1,now)?.delta??null,expected)
 if(issue!=='direct'){a.ok(rendered.points[day(1)].likeN==null);a.ok(JSON.stringify(row)===original)}
 const ui=await render(h,'dash');a.equal(ui.text().includes('+12　1/1'),issue==='direct')
}
;(async()=>{
 for(const issue of ['direct','evidence','point','unknown','replaced']){
  try{await test(issue);ok++}catch(e){console.log(issue,e.message.slice(0,72));failed++}
 }
 console.log({ok,failed});if(failed)process.exitCode=1
})()
