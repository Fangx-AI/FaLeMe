'use strict'
// Exercise the renderer only. There is no network, native bridge or publish API.
const fs=require('node:fs'), path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict')
const source=fs.readFileSync(path.resolve(process.env.REVIEWAPP||path.resolve(__dirname,'../app'),'ui/release.js'),'utf8')
const draw=(name,props,kids)=>({name,props,children:[].concat(kids||[]),dataset:{},classList:{add(){}},append(k){this.children.push(k)}})
const text=node=>!node?'':typeof node==='string'?node:(node.children||[]).map(text).join(' ')
const window={};let dialog
const DY=window.DY={el:draw,modal:(title,area,actions)=>{dialog={title,area,actions}},fmt:s=>s,state:{tasks:[],accounts:[]}}
vm.runInNewContext(source.replace('window.ReleaseUI={mount,detail,phases}', 'window.ReleaseUI={mount,detail,phases,progress}'),
  {DY,window,clearInterval(){},setInterval(){}})
const rows=['douyin','sph'].map((platform,i)=>({platform,id:'task-'+i,batchId:'one',phase:'ready',name:'演示频道'+i,kind:'video',
  form:{title:'场馆探访 '+i,description:'第'+i+'个场馆',topics:[]},media:[{name:i+'.mp4'}]}))
DY.state.tasks=rows.map(release=>({release}))
for (const pair of [rows,[...rows].reverse()]) {
  window.ReleaseUI.progress({rows:pair,phase:'ready',stage:'请核对'})
  const overview=text(dialog.area)
  for (const r of rows) for (const v of [r.name,r.form.title,r.form.description])assert(overview.includes(v),'批量确认缺少 '+v)
  assert(dialog.actions.some(x=>x.label==='确认公开发布 2 条'))
  for (const r of rows) {
    const scoped=text(window.ReleaseUI.detail(r,{single:true}))
    assert(!scoped.includes(rows.find(x=>x!==r).name))
    assert(scoped.includes(r.form.description))
  }
}
console.log('PASS both orders, full confirmation, scoped detail')
