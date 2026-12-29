'use strict'
const fs=require('node:fs'),p=require('node:path'),vm=require('node:vm'),a=require('node:assert/strict')
const folder=require('node:path').resolve(__dirname,'..')
const {setup,render,work,person}=require('./owner-fixture.cjs')
const src=fs.readFileSync(p.join(folder,'app/main/history.js'),'utf8')
const date=n=>new Date(Date.now()+28800000-n*86400000).toISOString().slice(0,10)
let total=0,failed=0
async function t(label,f){++total;try{await f()}catch(e){failed++;console.log('FAIL',label,e.message.slice(0,110))}}
function fixture(platform){
 const db={accounts:[{id:'1',platform}],statsHistory:[]},module={exports:{}}
 vm.runInNewContext(src,{module,require:k=>k==='./store'?{db,save:()=>{}}:{}})
 return {db,h:module.exports}
}
;(async()=>{
 for(const platform of ['sph','xhs','douyin','bili','netease','baijiahao','toutiao','om','weibo','wechat','zhihu','sohu']){
  const {db,h}=fixture(platform)
  const row=(n,fans,opts={})=>({accountId:'1',day:date(n),fans,at:date(n)+'T04:00:00Z',sources:{fans:'后台'},...opts})
  for(const [label,rows,want] of [
   ['empty',[],null],['short',[row(7,9),row(0,11)],null],['one',[row(0,0)],null],
   ['zero',[row(30,0),row(0,0)],0],['signed',[row(30,11),row(0,0)],-11],
   ['approx',[row(30,10,{approx:{fans:true}}),row(0,11)],null],['duplicate',[row(30,1),row(30,1),row(0,1)],null],
   ['import',[row(30,2,{sources:{fans:'报表'}}),row(0,9)],null],
   ['simulated',[row(30,2,{sources:{fans:'模拟'}}),row(0,9)],null],
   ['stale',[row(30,2),row(1,9)],null],['future',[row(30,2),row(0,7),row(-1,11)],5]
  ])await t(platform+' '+label,()=>{db.statsHistory=rows;a.equal(h.delta(h.series('1',30),'1',30).fans,want)})
 }
 const x=setup({accounts:[{...person(),platform:'douyin',stats:{fans:7,at:date(5)+'T00:00:00Z'}}]})
 x.observe.browse=async({mode})=>mode==='stats'?{likes:0}:[work({playN:'1.2万',likeN:'0'})]
 await x.run('stats');await x.run('works')
 await t('old fan time retained',()=>a.equal(x.mine().accounts[0].stats.times.fans,date(5)+'T00:00:00Z'))
 await t('precision retained',()=>a.ok(x.mine().rows[0].approx.playN))
 await t('source recorded',()=>a.equal(x.mine().rows[0].points[date(0)].sources.likeN,'后台'))
 const id=x.accounts[0].id
 const baseline={accountId:id,at:date(30)+'T00:00:00Z',sources:{fans:'后台'}}
 x.store.db.statsHistory=[{...baseline,day:date(30),fans:12},{...baseline,at:date(0)+'T00:00:00Z',day:date(0),fans:0}]
 const view=await render(x,'dash')
 await t('net30 visible',()=>{a.match(view.text(),/近 30 天粉丝净增/);a.match(view.text(),/-12/)})
 await t('no invented daily',()=>a.match(view.text(),/缺少可比|尚无可比/))
 console.log({total,failed});if(failed)process.exitCode=1
})().catch(e=>{console.error(e);process.exitCode=2})
