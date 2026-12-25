'use strict'

// One in-memory form per browser page wrapper. A second attempt needs a fresh readback.
const forms = new WeakMap()
const origins = {douyin:'https://creator.douyin.com', xhs:'https://creator.xiaohongshu.com'}

// Runs inside the editor. Never search across arbitrary inputs, toolbars or the
// whole body for a piece of the draft. Verify and click in the same browser turn.
function inspect({origin, path, key, name, title, content, head, body, phase}) {
  if (location.origin !== origin || location.pathname !== path) return '编辑页与目标平台或稿件类型不符'
  const clean = value => String(value ?? '').normalize('NFC').replace(/[\u200b\ufeff]/g,'')
    .replace(/\u00a0/g,' ').replace(/\r\n?/g,'\n').trim()
  const visible = e => {
    const r = e.getBoundingClientRect(), style = getComputedStyle(e)
    return r.width > 0 && r.height > 0 && style.visibility === 'visible' && Number(style.opacity)>0 &&
      !e.closest('[hidden],[inert],[aria-hidden=true]')
  }
  const all = (sel, root=document) => [...root.querySelectorAll(sel)].filter(visible)
  const who = all(key==='xhs'?'.name-box':'[class^="user-name-"],[class*="account-trigger"] [class^="name-"]')
  if (!who.length) return phase==='ready'?false:'未找到账号标识'
  if (!who.every(e=>clean(e.innerText).replace(/^@/,'')===name)) return '编辑页账号不匹配'
  const names = all(head), editors = all(body)
  if (!names.length || !editors.length) return phase==='ready'?false:'未找到标题或正文编辑区'
  if (names.length!==1 || editors.length!==1) return '标题或正文编辑区不唯一'
  const n = names[0], ed = editors[0]
  if (document.querySelector(head)!==n || document.querySelector(body)!==ed) return '编辑区存在不可见的同名字段'
  if ([n,ed].some(e=>e.readOnly||e.matches(':disabled,[aria-disabled=true],[aria-readonly=true]'))) return '标题或正文不可编辑'
  if (phase==='ready') return true
  if (clean(n.value)!==title) return '标题回读不一致'
  if (clean(ed.value ?? ed.innerText)!==content) return '正文或话题回读不一致'
  if (phase!=='submit') return true
  if (all('[role=dialog],.d-modal,.d-dialog,[class*=captcha],iframe[src*=captcha]').length) return '需先处理弹窗或验证'
  const hosts = key==='xhs'?all('xhs-publish-btn'):[]
  const host = hosts[0]
  const disabled = el => el.matches(':disabled,[disabled],[aria-disabled=true]') || getComputedStyle(el).pointerEvents==='none'
  if (hosts.length>1 || (host && disabled(host))) return '发布控件不可用'
  const labels = key==='xhs'?['发布','发布笔记']:['发布','立即发布']
  const buttons = all('button,[role=button]',host?.shadowRoot||host||document)
    .filter(el=>labels.includes(clean(el.innerText)) && !el.closest('[contenteditable=true]'))
  if (buttons.length!==1 || disabled(buttons[0])) return '找不到唯一可用的发布按钮'
  buttons[0].click()
  return true
}

// Only an unambiguous creator-management record can report publication.
// Missing metadata, generic toast text and an in-review card never qualify.
function published({origin,key,name,title,isVideo,at}) {
  if (location.origin!==origin) return false
  const red=key==='xhs'
  const paths=red?['/creator/notemanage','/new/note-manager']:['/creator-micro/content/manage']
  if (!paths.includes(location.pathname)) return false
  const clean=s=>String(s??'').normalize('NFC').replace(/[\u200b\ufeff]/g,'').trim()
  const all=(s,root=document)=>[...root.querySelectorAll(s)].filter(e=>e.getClientRects().length &&
    getComputedStyle(e).visibility==='visible' && Number(getComputedStyle(e).opacity)>0)
  const who=all(red?'.name-box':'[class*="account-trigger"] [class^="name-"],[class^="user-name-"]')
  if (!who.length || !who.every(e=>clean(e.innerText).replace(/^@/,'')===name)) return false
  const rows=all(red?'.note-card':'[class^="creator-work-card-"]')
    .filter(e=>!e.className.includes('creator-work-card__') && all('[class*=title],a[href]',e).some(t=>clean(t.innerText)===title))
  if (rows.length!==1) return false
  const card=rows[0], text=card.innerText
  if (/审核|私密|仅自己|违规|已删除|下架|失败|未发布|未通过|不通过|定时发布|部分可见/.test(text)) return false
  const statuses=all('[role=status],[class*=status]',card)
  if (statuses.length!==1 || !['已发布','已发表'].includes(clean(statuses[0].innerText))) return false
  const links=all('a[href]',card).map(a=>a.href.split(/[?#]/)[0])
  const pattern=red?/^https:\/\/(?:www\.)?xiaohongshu\.com\/explore\/[a-z0-9]+$/i
    :isVideo?/^https:\/\/(?:www\.)?douyin\.com\/video\/\d+$/:/^https:\/\/(?:www\.)?douyin\.com\/note\/\d+$/
  if (new Set(links.filter(s=>pattern.test(s))).size!==1) return false
  const dates=[...text.matchAll(/(20\d\d)[年/.-](\d{1,2})[月/.-](\d{1,2})日?\s+(\d\d?):(\d\d)/g)]
  if (dates.length!==1) return false
  const [,y,m,d,h,min]=dates[0]
  const minute=Date.UTC(+y,m-1,+d,+h-8,+min)
  return minute>=Math.floor(at/60000)*60000 && minute<=Date.now() && minute-at<=900000
}

const normalizeField=s=>String(s??'').normalize('NFC').replace(/\r\n?/g,'\n').trim()
function editorText({title,body,tags=[]}) {
  return {
    title:normalizeField(title),
    content:[normalizeField(body),...tags.map(v=>v.startsWith('#')?v:'#'+v)].filter(Boolean).join(' ')
  }
}

async function fill(P, key, {title,body,tags=[],isVideo,accountName}, selectors) {
  forms.delete(P)
  const limit=key==='xhs'?20:30
  const {title:t,content}=editorText({title,body,tags})
  if (!t || /\n/.test(t) || [...t].length>limit) throw Error('标题为空、含换行或超过 '+limit+' 字，请修改后再试')
  const name=normalizeField(accountName).replace(/^@/,'')
  if (!name) throw Error('缺少待核对的账号名称')
  const path=key==='xhs'?'/publish/publish':isVideo?'/creator-micro/content/post/video':'/creator-micro/content/post/image'
  const data={origin:origins[key],path,key,name,title:t,content,isVideo:!!isVideo,...selectors}
  try {
    const ready=await P.page.waitForFunction(inspect,{timeout:30000,polling:250},{...data,phase:'ready'})
    await ready.dispose()
  } catch { throw Error('未找到账号标识或标题、正文编辑区，已停止') }
  const check=await P.page.evaluate(inspect,{...data,phase:'ready'})
  if (check!==true) throw Error(check||'编辑区未就绪')
  await P.fill([data.head],t,6000)
  if (content) await P.fill([data.body],content,6000)
  const verified=await P.page.evaluate(inspect,{...data,phase:'read'})
  if (verified!==true) throw Error(verified||'无法核对稿件')
  forms.set(P,{...data,at:Date.now()})
}

async function submit(P) {
  const data=forms.get(P)
  if (!data || data.attempted) throw Error('缺少本次表单核对记录或已经尝试提交，请先核实')
  data.attempted=true
  data.at=Date.now()
  const result=await P.page.evaluate(inspect,{...data,phase:'submit'})
  if (result!==true) throw Error(result||'无法完成提交前核对')
}

async function waitPublished(P,timeoutMs) {
  const data=forms.get(P)
  forms.delete(P)
  if (!data) return false
  const {origin,key,name,title,isVideo,at}=data
  try {
    const handle=await P.page.waitForFunction(published,{timeout:Math.min(timeoutMs||600000,600000),polling:650},{origin,key,name,title,isVideo,at})
    try {return await handle.jsonValue()===true} finally {await handle.dispose()}
  } catch {return false}
}
module.exports={ fill,submit,waitPublished,editorText }
