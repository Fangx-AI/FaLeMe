'use strict'
window.hbShell=ctx=>{
 const {state,openTab,channels,PLATFORMS,PAGES,selectPane,renderPage,toast,scheduleEmbed}=ctx
 const $=s=>document.querySelector(s),I=window.hbIcon,esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
 const B=(cmd,text,icon,cls='',attrs='')=>`<button type="button" class="hb-b ${cls}" data-hb="${esc(cmd)}" ${attrs}>${icon?I(icon,17):''}${esc(text)}</button>`
 const {rpc,confirmBox,uploadFiles}=ctx
 const nudge=toast, E=esc,logos=ctx.PLATFORM_LOGOS,plats=PLATFORMS
 let busy=false
 const name=p=>plats[p]?.name||p
 const logo=(k,n=30)=>logos[k]?`<img width="${n}" height="${n}" class="hb-icon" src="${E(logos[k])}" alt="${E(name(k))}">`:I('PanelsTopLeft',n-5)
 function file(){
   const picker=document.createElement('input')
   picker.type='file';picker.multiple=true;picker.accept='.jpg,.jpeg,.png,.gif,.webp,.mp4,.mov,.webm,.avi,.mkv,.m4v,.md,.txt'
   picker.onchange=()=>attach([...picker.files]).catch(e=>toast(e.message))
   picker.click()
 }


 function folder(){
  const picker=document.createElement('input')
  picker.type='file';picker.multiple=true;picker.webkitdirectory=true
  picker.onchange=()=>attach([...picker.files],true).catch(e=>nudge(e.message))
  picker.click()
 }
 function parseCopy(text,fallback){
  const value=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  const explicit=value.match(/^\s*(?:标题\s*[:：]\s*|#\s+)([^\n]+)\n?/)
  const title=explicit?explicit[1].trim():fallback
  const body=explicit?value.slice(explicit[0].length).replace(/^\s*正文\s*[:：]\s*/,'').trim():value
  if(!title||title.length>120)throw Error('请把稿件标题调整为 1–120 字，避免截断。')
  return {title,body}
 }
 function folderFiles(all){
  const files=all.filter(f=>!/^(\.|desktop\.ini$|thumbs\.db$)/i.test(f.name))
  if(files.some(f=>f.webkitRelativePath?.split('/').length!==2))throw Error('文件夹包含子目录。请直接选择一篇成稿所在的文件夹，避免把其他稿件合并。')
  if(!files.length)throw Error('没有可导入的文件。')
  return files.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
 }

 async function attach(files,folderMode=false){
  if(folderMode)files=folderFiles(files)
  if(!files.length||busy)return
  busy=true
  try{
   const media=files.filter(f=>!/\.(txt|md)$/i.test(f.name)),texts=files.filter(f=>!media.includes(f))
   const videos=media.filter(m=>/\.(mp4|m4v|mov|avi|mkv|webm)$/i.test(m.name))
   if(videos.length&&videos.length!==media.length)throw Error('请把图片和视频分成不同稿件导入。')
   if(texts.length>1||files.length>40||media.some(f=>!/\.(png|jpe?g|webp|gif|mp4|m4v|mov|avi|mkv|webm)$/i.test(f.name)))throw Error('支持一份 TXT / Markdown 正文，最多 40 个文件。')
   if(texts[0]?.size>1024*1024)throw Error('正文文件超过 1 MB。')
   if(files.some(f=>!f.size))throw Error('发现空文件，请重新选择。')
   const raw=texts[0]?await texts[0].text():''
   if(texts[0]&&!raw.trim())throw Error('正文为空，请重新选择。')
   if(raw.includes('\uFFFD'))throw Error('正文含有无法识别的字符，请保存为 UTF-8。')
   const initial=folderMode?(files[0].webkitRelativePath||'').split('/')[0]:(texts[0]||files[0]).name.replace(/\.[^.]+$/,'')
   const {title,body}=parseCopy(raw,initial)
   if(!media.length&&!body.trim())throw Error('正文只有标题，请补充成稿正文。')
   if(!await confirmBox('导入这一份成稿？',[title,media.length+' 个媒体文件 · '+texts.length+' 份正文',files.map(f=>f.name).join('、'),'文件会保存到本机草稿箱，请确认只有本次稿件。'].join('\n'),'确认导入'))return
   const kind=!media.length?'article':media.some(m=>/\.(mp4|m4v|mov|avi|mkv|webm)$/i.test(m.name))?'video':'image'
   nudge('正在保存到本机草稿箱…')
   const imported=media.length?await uploadFiles(media):[]
   const result=await rpc('drafts.save',{draft:{title,kind,body,media:imported}})
   await ctx.refresh()
   const draft=state.drafts.find(d=>d.id===result.id)
   if(!draft){openTab('drafts');return toast('请在草稿箱核对已保存的稿件。')}
   if(state.active==='harbor')ctx.useDraft(draft)
   toast('成稿已存入草稿箱。')
  }finally{busy=false}
 }

 const groups=[
  ['harbor','LayoutDashboard','工作台',['harbor']],
  ['panel','Users','账号空间',['panel','acc-data','health']],
  ['pub-video','SquarePen','一键分发',['pub-video','pub-image','pub-article']],
  ['drafts','Files','草稿箱',['drafts']],
  ['calendar','CalendarDays','发布日历',['calendar']],
  ['records','History','发布记录',['records','review']],
  ['comments','MessagesSquare','互动消息',['comments','dm','monitor','notify']],
  ['dash','ChartColumn','数据统计',['dash','accounts','works','center','insights','olddata','olddash']],
  ['inspire','Shapes','更多工具',['inspire','mix','mixtask','vgen','gzh','tuwen']],
  ['env','Settings2','设置',['env','envs','tools','connect']]
 ]
 const choose=(arr,r)=>arr.find(g=>g[3].includes(r))||arr[0]
 const label={harbor:'工作台',panel:'账号空间',notify:'通知中心','acc-data':'账号列表','pub-image':'图文发布'}
 let last='',atRoute=''
 function nav(){
   const r=state.active,cur=choose(groups,r),item=([k,ic,name])=>`<button type="button" data-hb="${k}" class="hb-nav-btn ${cur[0]===k?'is-on':''}" ${cur[0]===k?'aria-current="page"':''}>${I(ic,19)}<span>${name}</span>${k==='channels'?I('ChevronRight',15):k==='drafts'&&state.drafts.length?`<small>${state.drafts.length}</small>`:k==='records'&&state.tasks.some(t=>t.status==='pending')?'<i></i>':''}</button>`
   $('#nav').innerHTML=groups.slice(0,-2).map(group=>
     (['pub-video','comments'].includes(group[0])?'<div class="nv-div"></div>':'')+item(group)).join('')
   $('#hb-bottom').innerHTML=groups.slice(-2).map(item).join('')
   // A section has just one primary entrance. Keep only its own modes here.
   let tabs=cur[3].length>1?cur[3]:[]
   if(cur[0]==='panel')tabs=r==='panel'?[]:tabs.slice(1)
   if(cur[0]==='records')tabs=r==='records'?['review']:[]
   if(cur[0]==='dash'&&!['olddata','olddash'].includes(r))tabs=tabs.slice(0,5)
   const title=tabs.length<2?'<strong class="nv-title">'+esc(PAGES[r]?.title||'')+'</strong>':''
   $('#hb-pages').innerHTML=title+tabs.map(k=>B(k,label[k]||PAGES[k].title,'',k===r?'is-on':'')).join('')
   const active=$('#hb-pages .is-on')
   if(active)active.parentElement.scrollLeft=Math.max(0,active.offsetLeft-active.parentElement.offsetLeft+active.offsetWidth-active.parentElement.clientWidth+10)
 }
 function mount(){
   $('#nv-accounts').innerHTML=B('channels','管理账号','Settings2')
   const hot=$('#btnNotify')
   hot.insertAdjacentHTML('afterbegin',I('Bell',18))
   const ctrl=$('#hb-winctrl')
   if(window.dyWin?.isElectron){
    document.body.classList.add('hb-electron')
    for(let [k,title,ic] of [['min','最小化','Minus'],['max','最大化或还原','Square'],['close','收起到托盘','X']]){
     const a=document.createElement('button')
     a.innerHTML=I(ic,k==='max'?13:16);a.title=title;a.setAttribute('aria-label',title);a.onclick=()=>window.dyWin[k]();ctrl.append(a)
    }
   }
   for(const n of [$('#hb-pages'),$('#winTabs')])n.addEventListener('wheel',e=>{if(n.scrollWidth>n.clientWidth&&!e.ctrlKey&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();n.scrollLeft+=e.deltaY}},{passive:false})
   document.addEventListener('click',e=>{
    const b=e.target.closest('[data-hb]')
    if(!b||b.disabled)return
    const k=b.dataset.hb
    if(k==='channels')return channels.open()
    if(k==='add')return channels.open('pick')
    if(k==='file')return file()
    if(k==='folder')return folder()
    if(k==='records' && b.closest('.hb-stats')){
     state.recordsTab='list'
     state.recordTarget={attention:true,latest:true}
     return openTab(k)
    }
    if(k==='resume'){
     const draft=state.drafts.find(d=>d.id===b.dataset.id)
     if(draft)return ctx.useDraft(draft)
     return toast('草稿已变更，请重新打开。')
    }
    if(k===state.active && b.closest('#hb-left,#hb-pages'))return
    if(k==='account'){
     const a=state.accounts.find(x=>x.id===b.dataset.id)
     if(!a)return
     state.panelSel=a.id;openTab('panel');selectPane(a.id);return
    }
    if(Object.hasOwn(PAGES,k))return openTab(k)
   })
 }
 function home(box){
  const tasks=state.tasks||[],drafts=state.drafts||[],ch=state.accounts.filter(a=>a.loginState==='ok')
  const due=tasks.filter(t=>t.status==='pending'),review=window.RecordPage.attentionCount(ctx.recordsContext())
  const cards=[['channels','PanelsTopLeft','已登录频道',ch.length],['drafts','Files','已存草稿',drafts.length],['calendar','CalendarDays','等待执行',due.length],['records','ListChecks','异常任务',review]]
  const files=drafts.slice().sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt)).slice(0,5)
  box.innerHTML=`<div class="hb-view hb-dashboard">
   <div class="hb-title"><div><h1>分发工作台</h1><p>${new Date().toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'long'})}　 ·　 本机工作区</p></div><div class="hb-imports">${files.length?B('file','选择本机文件','FilePlus2'):''}${B('folder','导入成稿文件夹','FolderInput','prime')}</div></div>
   <div class="hb-stats">${cards.map(([k,ic,name,n])=>`<button data-hb="${k}">${I(ic,21)}<span>${name}</span><strong>${n}</strong></button>`).join('')}</div>
   <div class="hb-sect"><h2>快速开始</h2></div>
   <div class="hb-short">${[['panel','账号空间','Monitor'],['pub-image','图文发布','Images'],['pub-video','视频发布','Video'],['pub-article','文章发布','FileText']].map(c=>B(...c)).join('')}</div>
   <div class="hb-panes"><section><div class="hb-sect"><h2>最近草稿</h2>${B('drafts','全部草稿','ArrowUpRight','flat')}</div>
   ${files.length?files.map(d=>`<button class="hb-line" data-hb="resume" data-id="${esc(d.id)}">${I(({article:'FileText',video:'Video',image:'Images'})[d.kind]||'Files',22)}<span><b>${esc(d.title||'未命名')}</b><small>${esc(ctx.fmt(d.updatedAt))}　·　${d.media?.length||0} 个附件</small></span>${I('ChevronRight',16)}</button>`).join(''):`<div class="hb-empty">${I('FilePlus2',38)}<b>导入第一份成稿</b><p>选择图片、视频或文稿，导入后保存在草稿箱。</p>${B('file','选择本机文件','Plus','prime')}</div>`}
   </section><section><div class="hb-sect"><h2>我的频道</h2>${B('channels','管理','Settings2','flat')}</div>
   ${ch.length?ch.slice(0,6).map(a=>`<button class="hb-line" data-hb="account" data-id="${esc(a.id)}">${logo(a.platform)}<span><b>${esc(ctx.accountDisplayLabel(a))}</b><small>${esc(PLATFORMS[a.platform]?.name||a.platform)}</small></span>${I('ArrowUpRight',16)}</button>`).join(''):`<div class="hb-empty">${I('PanelsTopLeft',38)}<b>连接第一个频道</b><p>各账号独立登录，可在账号空间切换。</p>${B('add','连接新频道','Plus')}</div>`}
   </section></div>
</div>`
 }
 return {mount,nav,home,
   beforeRender(route){atRoute=route},finishRender(route){let switched=last!==atRoute;last=route;return switched}}
}
