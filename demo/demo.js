'use strict'
const el = id => document.getElementById(id)
const keys = ['douyin','xhs','wx-sph','tiktok','youtube','bilibili']
const translations = {
 'zh-CN':{
  mode:'离线演示',hero:'视频分发清单',sub:'选择目标平台，为这条视频生成一份待发布清单。文件只留在本机。',
  source:'视频预览',pick:'选择本机视频',reset:'恢复示例',targets:'目标平台',nameLabel:'视频标题',
  save:'导出清单',all:'全选',none:'清空',status:'尚未上传',number:n=>'已选 '+n+' 个平台',
  hint:'仅生成 TXT 文件，不连接账号或提交视频。',error:'浏览器无法读取这条视频，请更换文件或恢复示例。',
  example:'发了么｜第一次选演练账号',platforms:['抖音','小红书','视频号','TikTok','YouTube','Bilibili']
 },
 en:{
  mode:'Offline demo',hero:'Video publishing checklist',sub:'Choose destinations for one video. Your file stays on this device.',
  source:'Preview',pick:'Choose video',reset:'Use sample',targets:'Destinations',nameLabel:'Video title',
  save:'Export checklist',all:'Select all',none:'Clear',status:'Not uploaded',number:n=>n+' selected',
  hint:'Exports a TXT file. No accounts are connected and nothing is uploaded.',error:'Cannot play this video. Choose another file or use the sample.',
  example:'FaLeMe | Selecting a practice account',platforms:['Douyin','RedNote','Channels','TikTok','YouTube','Bilibili']
 },
 ja:{
  mode:'オフライン',hero:'動画投稿チェックリスト',sub:'投稿先を選んでリストを作成します。動画は端末内に保存したままです。',
  source:'プレビュー',pick:'動画を選択',reset:'サンプルに戻す',targets:'投稿先',nameLabel:'タイトル',
  save:'リストを書き出す',all:'すべて選択',none:'選択を解除',status:'未送信',number:n=>n+' 件を選択',
  hint:'TXT ファイルを作成します。ログインや動画の送信は行いません。',error:'再生できません。動画を変更するかサンプルに戻してください。',
  example:'FaLeMe｜練習用アカウントの選び方',platforms:['抖音','小紅書','動画号','TikTok','YouTube','Bilibili']
 }
}
let t, localURL='', filename='walkthrough.mp4', edited=false
const video=el('player'), title=el('title'), menu=el('language')
const checks=keys.map((key,i)=>{
 const row=document.createElement('label')
 row.className='option'
 const logo=new Image()
 logo.src='../assets/platforms/'+key+'.svg'
 logo.alt=''
 const label=document.createElement('span')
 const box=document.createElement('input')
 box.type='checkbox'
 box.checked=i<2
 box.addEventListener('change',update)
 row.append(logo,label,box)
 el('options').append(row)
 return {box,label}
})
const selected=()=>checks.filter(x=>x.box.checked).map(x=>x.label.textContent)
function update(){
 const n=selected().length
 const ready=video.readyState>=1 && !video.error && Number.isFinite(video.duration) && video.duration>0 && video.videoWidth>0
 el('count').textContent=t.number(n)
 el('toggle').textContent=n===keys.length?t.none:t.all
 el('save').disabled=!n||!title.value.trim()||!ready
 el('hint').textContent=video.error||(video.readyState>=1&&!ready)?t.error:t.hint
 el('details').textContent=filename+(ready?'  ·  '+video.videoWidth+' × '+video.videoHeight+'  ·  '+Math.round(video.duration)+' s':'')
}
function language(){
 document.documentElement.lang=menu.value
 t=translations[menu.value]
 for(const id of ['mode','hero','sub','source','pick','reset','targets','nameLabel','save','status']) el(id).textContent=t[id]
 checks.forEach(({label},i)=>label.textContent=t.platforms[i])
 if(!edited&&!localURL)title.value=t.example
 update()
}
function load(file){
 if(localURL) URL.revokeObjectURL(localURL)
 localURL=file?URL.createObjectURL(file):''
 filename=file?file.name:'walkthrough.mp4'
 video.src=localURL||'video/walkthrough.mp4'
 video.load()
 title.value=file?file.name.replace(/\.[^.]+$/,'').slice(0,120):t.example
 edited=false
 el('upload').value=''
 update()
}
menu.onchange=language
title.oninput=()=>{edited=true;update()}
el('toggle').onclick=()=>{
 const all=selected().length!==keys.length
 checks.forEach(({box})=>box.checked=all)
 update()
}
el('pick').onclick=()=>el('upload').click()
el('upload').onchange=e=>{if(e.target.files[0])load(e.target.files[0])}
el('reset').onclick=()=>load(null)
el('save').onclick=()=>{
 update()
 if(el('save').disabled)return
 const text=[t.hero+' · '+t.status,title.value.trim(),el('details').textContent,'',...selected().map(item=>'[ ] '+item),'',t.hint].join('\r\n')
 const link=document.createElement('a')
 link.download='FaLeMe.txt'
 link.href=URL.createObjectURL(new Blob(['\uFEFF',text],{type:'text/plain;charset=utf-8'}))
 document.body.append(link)
 link.click()
 link.remove()
 setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
language()
for(const event of ['error','loadedmetadata','durationchange','emptied'])video.addEventListener(event,update)
