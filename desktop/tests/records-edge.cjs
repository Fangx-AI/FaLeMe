'use strict'
const id=i=>i===4?'photo-A123456':i===5?'event-B123456':'empty-'+i
const button=key=>'#content button[data-account="'+key+'"]'
const rows=p=>p.locator('#content article[data-task-id]').evaluateAll(nodes=>nodes.map(n=>n.dataset.taskId).sort())
const choose=async(p,key)=>{
 if(await p.isVisible('#content .rv-switch'))await p.click('#content .rv-switch')
 await p.click(button(key))
}
const collision=async({start,raw,eq,obs})=>{
 for(let i=4;i<17;i++){
  const a={id:id(i),name:i<6?'山城摄影工作室城市徒步户外活动与纪实摄影展播':'首发课程 '+i,groups:[i<6?'影像':'授课'],platform:i<6?'xhs':'douyin'}
  raw.accounts.push(a)
  if(i>5)continue
  const t=structuredClone(raw.tasks[i===4?1:2])
  const at='2026-12-13T06:00:00+08:00'
  t.id='photo-'+i;t.title='沿江周记';t.accountIds=[a.id];t.createdAt=t.updatedAt=at
  Object.assign(t.release,{id:t.id,accountId:a.id,name:a.name,platform:a.platform,at,clickedAt:at})
  t.release.form.title=t.title
  Object.assign(t.results[0],{platform:a.platform,accountId:a.id})
  raw.tasks.push(t)
 }
 const p=await start(raw)
 eq('17 virtual accounts',await p.locator('#content button[data-account]').count(),17)
 for(const [width,height] of [[1040,660],[1280,800],[825,660]]){
  await p.setViewportSize({width,height})
  const view=obs[width]={}
  for(const i of [4,5]){
   await choose(p,id(i))
   const state=await p.evaluate(()=>{
    const scopes=['.rv-profile h2','.rv-profile','.rv-head','.rv-panel','.rv-feed','.records-view']
    const over=scopes.filter(s=>{const n=document.querySelector(s);return n.scrollWidth>n.clientWidth+1})
    return {over,title:document.querySelector('.rv-profile h2').innerText,selected:document.querySelector('.rv-account[aria-pressed=true]').dataset.account,
     pickerVisible:getComputedStyle(document.querySelector('.rv-picker')).display!=='none'}
   })
   view[i]=state
   eq('correct short id '+width+' '+i,state.title.includes(id(i).slice(-7)),true)
   eq('no clipping '+width+' '+i,state.over,[])
   eq('right account '+width+' '+i,state.selected,id(i))
   eq('right task '+width+' '+i,await rows(p),['photo-'+i])
  }
  await choose(p,id(16))
  eq('empty '+width,await rows(p),[])
  eq('explicit empty '+width,(await p.innerText('#content .rv-feed')).includes('还没有'),true)
 }
}
const navigation=async({start,raw,eq,obs})=>{
 const p=await start(raw)
 await choose(p,'a3')
 await p.fill('#content input[aria-label="搜索发布标题"]','衣')
 await p.evaluate(()=>window.focusTask('t2_0','a0'))
 await p.locator('#content article[data-task-id="t2_0"]').waitFor()
 obs.focus=await rows(p)
 eq('focusTask switches scoped list',obs.focus,raw.tasks.filter(t=>t.release.accountId==='a0').map(t=>t.id).sort())
 await p.evaluate(()=>window.focusTask(null,'a1'))
 await p.locator('#content article[data-task-id="t2_1"]').waitFor()
 obs.focusAccount=await rows(p)
 eq('account only',obs.focusAccount,raw.tasks.filter(t=>t.release.accountId==='a1').map(t=>t.id).sort())
 await p.locator('#content .rv-sync').click()
 await p.getByRole('button',{name:'返回发布记录'}).click()
 eq('sync and back',await rows(p),obs.focusAccount)
}
module.exports={collision,navigation}
