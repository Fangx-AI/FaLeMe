'use strict'
const {setup,person,render}=require('./owner-fixture.cjs'),a=require('node:assert/strict')
const day=n=>new Date(Date.now()+28800000-n*86400000).toISOString().slice(0,10),stamp=n=>day(n)+'T02:00:00Z'
async function compare(platform,sourceA,sourceB,old,fresh,want,second=false){
 const who={...person(),platform},h=setup({accounts:[who]})
 const add=(method,row,n,title='合成记录')=>h.center.ingest({owner:who.id,kind:'mine',platform,method},[{title,time:day(2),...row}],stamp(n))
 if(old)add(sourceA,old,1)
 add(sourceB,fresh,0)
 if(second)add('后台',{likeN:0},0,'其他作品')
 const v=await render(h,'dash'),s=v.text()
 if(want===null)a.ok(s.includes('尚无可比'),s.slice(-210))
 else{a.ok(!s.includes('尚无可比'),s.slice(-210));a.ok(s.includes(want+'　1/'+(second?2:1)),s.slice(-210))}
 a.equal(h.blocked.length,0)
}
;(async()=>{
 for(const p of ['douyin','sph','bili','xhs','netease','wechat','om','weibo','baijiahao','zhihu','sohu','toutiao']){
  const pair=(x,y,out,m='后台',n='后台',other=false)=>compare(p,m,n,x,y,out,other)
  await pair(null,{playN:98},null)
  await pair({playN:0},{playN:0},'0')
  await pair({reads:7},{reads:11},'+4','后台','后台',true)
  await pair({playN:'1.2万'},{playN:12001},null)
  await pair({playN:1},{reads:12},null)
  await pair({likeN:1},{likeN:5},null,'报表')
  await pair({commentN:1},{commentN:5},null,'后台','报表')
  await pair({playN:11},{playN:21},null,'原记录')
  await pair({shareN:11},{shareN:21},null,'模拟')
 }
 console.log('108 synthetic daily dashboard cases passed')
})().catch(e=>{console.error(e);process.exitCode=1})
