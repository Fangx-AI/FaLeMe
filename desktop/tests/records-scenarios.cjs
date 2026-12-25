'use strict'
const acct=id=>'#content button[data-account="'+id+'"]'
const key=k=>'#content button[data-key="'+k+'"]'
const query='#content input[aria-label="搜索发布标题"]'
const find='#content input[aria-label="搜索账号、平台或分组"]'
const list='#content article[data-task-id]'
const ids=rows=>rows.map(r=>r.id).sort()
const shown=p=>p.locator(list).evaluateAll(els=>els.map(n=>n.dataset.taskId).sort())
const accountRows=(raw,id)=>raw.tasks.filter(t=>t.release.accountId===id)
const states={check:['unknown'],stopped:['stopped'],wait:['submitted','review'],done:['published','manual']}
const modal=async(p,id)=>{
 await p.locator(list+'[data-task-id="'+id+'"] button.open').click()
 await p.locator('#modal:not(.hidden)').waitFor()
 const text=await p.innerText('#modalBody')
 await p.locator('#modalClose').click()
 await p.locator('#modal:not(.hidden)').waitFor({state:'hidden'})
 return text
}
const answer=async(p,title)=>{
 await p.fill(query,title)
 await p.press(query,'Enter')
 await p.waitForTimeout(250)
}
const readNumber=async(p,k)=>Number((await p.innerText(key(k))).match(/\d+/)?.[0]??NaN)
const taskBindings=p=>p.evaluate(()=>JSON.stringify({pub:DY.state.pub,railSel:DY.state.railSel,activeAccount:DY.state.activeAccount,ids:DY.state.tasks.map(t=>[t.id,t.accountIds,t.release?.accountId,t.results?.map(r=>r.accountId)])}))
const shape=async(p,eq,w,h)=>{
 await p.setViewportSize({width:w,height:h})
 const counts=await p.evaluate(()=>{
  const visible=el=>{
   const b=el.getBoundingClientRect()
   return b.x>=0&&b.y>=0&&b.width>0&&b.height>0&&b.right<=innerWidth&&b.bottom<=innerHeight&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
  }
  const content=document.querySelector('#content')
  return {ids:[...content.querySelectorAll('button[data-account]')].filter(visible).map(b=>b.dataset.account).sort(),overflow:Math.max(content.scrollWidth-content.clientWidth,document.documentElement.scrollWidth-innerWidth)}
 })
 eq('visible account buttons '+w,counts.ids,['a0','a1','a2','a3'])
 eq('overflow '+w,counts.overflow,0)
 return counts
}
async function sample({raw,start,eq,obs}){
 const p=await start(raw)
 obs.visible={}
 for(const [w,h] of [[1040,660],[1280,800],[1600,900]])obs.visible[w]=await shape(p,eq,w,h)
 await p.setViewportSize({width:1280,height:800})
 obs.first=await shown(p)
 eq('start on first account',obs.first,ids(accountRows(raw,'a0')))
 await p.evaluate(()=>{
  DY.state.pub['pub-image']={accountIds:['a1','a2'],media:[],draftId:'fixture'}
  DY.state.pub['pub-video']={accountIds:['a2'],media:[],draftId:'fixture-video'}
  DY.state.railSel={a0:true,a2:true}
 })
 const before=await taskBindings(p)
 obs.scoped={}
 for(const a of raw.accounts){
  await p.click(acct(a.id))
  const rows=accountRows(raw,a.id)
  obs.scoped[a.id]=await shown(p)
  eq(a.id+' IDs',obs.scoped[a.id],ids(rows))
  eq(a.id+' total',await readNumber(p,'all'),rows.length)
  for(const [k,phases] of Object.entries(states)){
   const expected=rows.filter(t=>phases.includes(t.release.phase))
   eq(a.id+' '+k+' count',await readNumber(p,k),expected.length)
   if(!expected.length&&await p.isDisabled(key(k)))continue
   await p.click(key(k))
   eq(a.id+' '+k+' list',await shown(p),ids(expected))
  }
  await p.click(key('all'))
  for(const t of rows.filter(t=>t.id.startsWith('t2_'))){
   const text=await modal(p,t.id)
   obs[t.id]=text
   eq(t.id+' own nickname',text.includes(a.name),true)
   eq(t.id+' no other account',raw.accounts.filter(b=>b.id!==a.id&&text.includes(b.name)).map(b=>b.id),[])
   eq(t.id+' unknown',text.includes('结果未知'),t.release.phase==='unknown')
   eq(t.id+' published',text.includes('平台已发布'),t.release.phase==='published')
  }
 }
 await p.click(acct('a0'))
 await answer(p,'第44期')
 eq('title+period',await shown(p),['t2_0'])
 await p.click(key('check'))
 await p.click(acct('a3'))
 eq('reset after account change',await p.inputValue(query),'')
 eq('same platform without stale filters',await shown(p),ids(accountRows(raw,'a3')))
 for(const [term,expected] of [['小红书',['a0','a3']],['工作室',['a0','a1','a2']],['衣橱',['a3']],['无此项目',[]]]){
  await p.fill(find,term)
  await p.waitForTimeout(220)
  const matches=await p.locator('#content button[data-account]:visible').evaluateAll(nodes=>nodes.map(b=>b.dataset.account).sort())
  eq('find '+term,matches,expected)
  eq('changing filter retains current rows '+term,await shown(p),ids(accountRows(raw,'a3')))
 }
 await p.fill(find,'')
 eq('publishing selection and task target retention',await taskBindings(p),before)
}
async function sameBatch({raw,start,eq,obs}){
 for(const t of raw.tasks.filter(t=>t.id.startsWith('t2_')))t.release.batchId='fixture-both-platforms'
 const p=await start(raw)
 for(const [id,task,other] of [['a0','t2_0','a1'],['a1','t2_1','a0']]){
  await p.click(acct(id))
  const text=await modal(p,task)
  obs[task]=text
  eq(task+' same release.batchId no foreign account',text.includes(raw.accounts.find(a=>a.id===other).name),false)
  eq(task+' no other status',text.includes(id==='a0'?'平台已发布':'结果未知'),false)
 }
}
async function acrossPages({raw,start,eq,obs}){
 const extra=[]
 for(let i=0;i<15;i++){
  const t=structuredClone(raw.tasks[1])
  const date=new Date(Date.parse('2026-12-25T12:00:00+08:00')-1000*i).toISOString()
  t.id='extra-'+i;t.title='城市慢跑 '+i;t.hbRequestId='more-'+i;t.createdAt=t.updatedAt=date
  Object.assign(t.release,{id:t.id,clickedAt:date,at:date,createdAt:date})
  t.release.form.title=t.title
  t.results[0].at=date
  extra.push(t)
 }
 raw.tasks.unshift(...extra)
 const p=await start(raw)
 await p.click(acct('a0'))
 const rows=accountRows(raw,'a0')
 const current=await shown(p)
 obs.first=current
 eq('page size',current.length,20)
 eq('all count',await readNumber(p,'all'),rows.length)
 eq('later stopped sample absent on first page',current.includes('t22_0'),false)
 eq('stopped across pages',await readNumber(p,'stopped'),2)
 await p.click(key('stopped'))
 eq('all stopped rows',await shown(p),['t0_0','t22_0'])
 await p.click(key('all'))
 await answer(p,'毛呢半裙')
 eq('search old manual record',await shown(p),['t21_0'])
 await p.click(acct('a1'))
 await p.click(acct('a0'))
 await p.getByRole('button',{name:'下一页',exact:true}).click()
 obs.second=await shown(p)
 eq('all rows once',[...obs.first,...obs.second].sort(),ids(rows))
 await p.click(acct('a3'))
 eq('new account page one',await shown(p),ids(accountRows(raw,'a3')))
}
async function legacy({raw,start,eq,obs}){
 const at='2026-12-21T15:00:00+08:00'
 raw.drafts=[{id:'bike',title:'山野骑行',body:'骑行地图',kind:'article',media:[],createdAt:at,updatedAt:at},{id:'untouched',title:'本地草稿不归属具体账号',body:'不会提交',kind:'article',media:[],createdAt:at,updatedAt:at}]
 raw.tasks=[
 {id:'old-1',accountIds:['a0','a3'],createdAt:at,updatedAt:at,draftId:'bike',status:'partial',results:[
  {accountId:'a0',platform:'xhs',state:'ok',at,platformVerified:true,ok:true,message:'早报收录成功'},
  {accountId:'a3',platform:'xhs',state:'unknown',at,ok:false,message:'晚报断网待核实'}
 ]},
 {id:'old-2',accountIds:['a0','a1'],createdAt:at,updatedAt:at,draftId:'bike',status:'pending',scheduledAt:'2026-12-21T15:30:00+08:00',results:[]}
 ]
 const p=await start(raw)
 for(const [id,want] of [['a0',['old-1','old-2']],['a3',['old-1']],['a1',['old-2']],['a2',[]]]){
  await p.click(acct(id))
  const got=await shown(p)
  eq(id+' legacy rows',got,want)
  eq(id+' legacy total',await readNumber(p,'all'),want.length)
  if(got.includes('old-1')){
   const text=await modal(p,'old-1')
   obs[id]=text
   eq(id+' legacy other receipt absent',text.includes(id==='a0'?'晚报断网待核实':'早报收录成功'),false)
   eq(id+' legacy other nickname absent',text.includes(raw.accounts[id==='a0'?3:0].name),false)
  }
 }
}
async function collision({raw,start,eq,obs}){
 const name='海滨摄影联合工作室城市徒步活动纪实与街头访问'
 raw.accounts[0].name=raw.accounts[3].name=name
 raw.accounts[3].groups=raw.accounts[0].groups
 const p=await start(raw,1040,660)
 const labels=[]
 for(const id of ['a0','a3']){
  await p.click(acct(id))
  eq(id+' same platform same nickname',await shown(p),ids(accountRows(raw,id)))
  const label=(await p.innerText(acct(id))).replace(/\d+\s*条/g,'')
  labels.push(label)
  obs[id]=label
 }
 eq('same nickname controls differ even without counts',labels[0]===labels[1],false)
}
async function calendar({raw,start,eq,obs}){
 raw.tasks=raw.tasks.filter(t=>t.id==='t2_0'||t.id==='t7_0')
 const p=await start(raw)
 await p.click(acct('a0'))
 await answer(p,'针织开衫')
 await p.evaluate(()=>{DY.state.calYear=2026;DY.state.calMonth=11;DY.openTab('calendar')})
 await p.locator('.cal-chip').filter({hasText:'冬日色彩笔记'}).first().click()
 await p.locator('#modal').getByRole('button',{name:'看发布记录',exact:true}).click()
 await p.locator('#content[data-route=records] button[data-account]').first().waitFor()
 obs.current=await shown(p)
 eq('navigate from single calendar item to its own account',obs.current,['t7_0'])
}

async function dates({raw,start,eq,obs}){
 const p=await start(raw)
 await p.click(acct('a0'))
 await p.click('#content .rv-more')
 const kind='#content select[aria-label="发布类型"]',from='#content input[aria-label="开始日期"]',to='#content input[aria-label="结束日期"]'
 eq('default kind',await p.inputValue(kind),'')
 await p.fill(from,'2026-12-23')
 await p.fill(to,'2026-12-23')
 const day=accountRows(raw,'a0').filter(t=>t.release.at.slice(0,10)==='2026-12-23')
 obs.sameDay=await shown(p)
 eq('exact day',obs.sameDay,ids(day))
 await p.selectOption(kind,'视频')
 eq('video on selected day',await shown(p),ids(day.filter(t=>t.kind==='video')))
 await p.fill(from,'2026-12-24')
 eq('invalid interval empty',await shown(p),[])
 eq('invalid interval stated',/结束日期|日期范围/.test(await p.innerText('#content .rv-feed')),true)
 await p.click(acct('a3'))
 eq('clear type date',await Promise.all([kind,from,to].map(s=>p.inputValue(s))),['','',''])
 eq('reset after invalid interval',await shown(p),ids(accountRows(raw,'a3')))
}
async function orphans({raw,start,eq,obs}){
 const t=raw.tasks[0]
 const orphan=(id,accountId,platform)=>{
  const x=structuredClone(t)
  x.id=id;x.accountIds=accountId?[accountId]:[]
  x.title='已归档 '+id
  Object.assign(x.release,{id,accountId,platform})
  Object.assign(x.results[0],{accountId,platform})
  return x
 }
 const archived=[orphan('removed-task','removed','xhs'),orphan('no-id',undefined,'xhs'),orphan('mismatch','a0','douyin')]
 const p=await start({...raw,tasks:raw.tasks.concat(archived)})
 for(const id of ['a0','a1','a2','a3']){
  await p.click(acct(id))
  eq('archive not assigned '+id,await shown(p),ids(accountRows(raw,id)))
 }
 const archiveButtons=await p.locator('#content button[data-account]').evaluateAll(els=>els.map(n=>n.dataset.account).filter(id=>!/^a[0-3]$/.test(id)))
 const found=[]
 for(const id of archiveButtons){await p.click(acct(id));found.push(...await shown(p))}
 obs.archivedIds=found.sort()
 eq('unowned records retained',obs.archivedIds,ids(archived))
}
async function partial({raw,start,eq,obs}){
 const at='2026-12-21T15:00:00+08:00'
 raw.tasks=[{id:'teaching',accountIds:['a0','a3'],createdAt:at,updatedAt:at,draftId:'math',status:'partial',results:[
  {accountId:'a0',platform:'xhs',state:'ok',at,platformVerified:true,ok:true,message:'数学课完成'}
 ]}]
 raw.drafts=[{id:'math',title:'线性代数',body:'矩阵',kind:'article',media:[],createdAt:at,updatedAt:at}]
 const p=await start(raw)
 await p.click(acct('a3'))
 obs.noReceipt=await shown(p)
 eq('not hidden by sibling success',obs.noReceipt,['teaching'])
 eq('missing receipt is not success',await readNumber(p,'done'),0)
 eq('missing receipt needs check',await readNumber(p,'check'),1)
 obs.detail=await modal(p,'teaching')
 eq('own missing result does not show other receipt',obs.detail.includes('数学课完成'),false)
 await p.click(acct('a0'))
 eq('actual success still retained',await readNumber(p,'done'),1)
}
async function sparse({raw,start,eq,obs}){
 raw.tasks=[raw.tasks[0]]
 delete raw.tasks[0].release.form.topics
 delete raw.tasks[0].release.media
 const p=await start(raw)
 const row=p.locator(list+'[data-task-id="t0_0"] button.open')
 await row.click()
 await p.waitForTimeout(300)
 obs.shows=await p.locator('#modal:not(.hidden)').isVisible()
 eq('legacy sparse release visible',obs.shows,true)
}

async function recheck({raw,start,eq,obs}){
 const at='2026-12-21T15:00:00+08:00'
 raw.tasks=[{id:'city',accountIds:['a0','a1'],createdAt:at,updatedAt:at,kind:'image',draftId:'city-photo',status:'partial',results:[
  {accountId:'a0',platform:'xhs',state:'unknown',at,ok:false,message:'点击后断网'},
  {accountId:'a1',platform:'douyin',state:'ok',at,platformVerified:true,ok:true,message:'抖音作品已确认'}
 ]}]
 raw.drafts=[{id:'city-photo',title:'周末街拍',body:'摄影',kind:'image',media:[],createdAt:at,updatedAt:at}]
 const p=await start(raw)
 obs.calls=[]
 await p.route('**/api/rpc',async route=>{
   const {method,params}=route.request().postDataJSON()
   if(method!=='verify.review.act')return route.fallback()
   obs.calls.push(params)
   return route.fulfill({json:{ok:true,data:{result:{state:'unknown',message:'等待平台结果'}}}})
 })
 await p.click(acct('a0'))
 await p.locator(list+'[data-task-id="city"] button.open').click()
 await p.locator('#modalBody').getByRole('button',{name:'仅核对此账号',exact:true}).click()
 await p.waitForTimeout(500)
 eq('read-only verify target',obs.calls,[{taskId:'city',accountId:'a0',action:'recheck'}])
 obs.text=await p.innerText('#modalBody')
 eq('post-refresh no other account',obs.text.includes(raw.accounts[1].name),false)
 eq('post-refresh no other result',obs.text.includes('抖音作品已确认'),false)
 eq('post-refresh same account',await p.getAttribute(acct('a0'),'aria-pressed'),'true')
}
module.exports={recheck,sample,sameBatch,acrossPages,legacy,collision,calendar,dates,orphans,partial,sparse}
