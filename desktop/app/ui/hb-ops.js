/* Presentation layer for the existing local workspace. Keep each business
 * control, its listeners, value and identity intact, including on rerenders. */
(() => {
  'use strict'
  const routes = new Set(('dash accounts works center insights comments dm monitor notify env envs tools '
    + 'inspire mix vgen mixtask gzh tuwen connect').split(' '))
  const groups = [
    [['dash','仪表盘'],['accounts','账号数据'],['works','作品数据'],['center','对标与采集'],['insights','运营分析']],
    [['inspire','创作灵感'],['gzh','公众号编辑器'],['tuwen','图文编辑器'],['vgen','视频分镜'],['mix','批量混剪'],['mixtask','混剪任务']],
  ]
  const el = (type, cls, ...children) => {
    const node = document.createElement(type)
    node.className = cls
    node.append(...children)
    return node
  }
  function symbol(name, size = 18) {
    const mark = el('span', 'hbo-mark')
    mark.setAttribute('aria-hidden', 'true')
    const glyph = window.hbIcon?.(name, size)
    if (glyph instanceof Node) mark.append(glyph)
    else if (typeof glyph === 'string') mark.innerHTML = glyph
    return mark
  }
  const button = (label, run, icon) => {
    const b = el('button', 'hbo-button', label)
    if (icon) b.prepend(symbol(icon, 16))
    b.type = 'button'
    b.addEventListener('click', run)
    return b
  }
  function jump(label, route) {
    return button(label, () => window.DY.openTab(route), 'ArrowUpRight')
  }
  function heading(name, title, text, ...actions) {
    return el('div', 'hbo-head', symbol(name, 24),
      el('div', 'hbo-intro', el('h2', '', title), el('p', '', text)), ...actions)
  }
  function band(items) {
    return el('div', 'hbo-band', ...items.map(([ico, text, value]) =>
      el('div', '', symbol(ico), el('span', '', text), el('strong', '', String(value)))))
  }
  function groupNav(group, route) {
    const nav = el('nav', 'hbo-tabs')
    nav.setAttribute('aria-label', group === groups[0] ? '数据中心' : '创作助手')
    for (const [key, label] of group) {
      const item = button(label, () => { if (key !== route) window.DY.openTab(key) })
      if (key === route) item.setAttribute('aria-current', 'page')
      nav.append(item)
    }
    return nav
  }
  const addLabel = (field, text) => {
    if (field && text && !field.hasAttribute('aria-label') && !field.labels?.length)
      field.setAttribute('aria-label', text)
  }
  function fieldNames(body) {
    for (const title of body.querySelectorAll('.kv > .k,.field > label')) {
      const field = title.nextElementSibling
      if (!field) continue
      addLabel(field.matches('input,select,textarea') ? field : field.querySelector('input,select,textarea'), title.textContent.trim())
    }
  }
  function modelCard(root) {
    const pw = root.querySelector('.kv input[type=password]')
    if (!pw) return
    pw.autocomplete = 'new-password'
    pw.spellcheck = false
    const card = pw.closest('.card')
    card.classList.add('hbo-model')
    const detail = card.querySelector(':scope > .sub')
    if (detail) detail.textContent = '密钥保存在本机。测试连接和调用模型时，请求将发往所填的接口地址。'
  }
  function guide(root) {
    const page = root.querySelector('.page')
    const cards = [...page.querySelectorAll(':scope > .card')]
    const links = el('nav', 'hbo-guide', el('strong', '', '设置目录'))
    links.setAttribute('aria-label', '设置目录')
    links.style.gridRow = '2 / span ' + cards.length
    const form = cards.find(c => c.querySelector('.kv input[type=checkbox]'))
    if (form) form.prepend(el('h3', '', '发布与浏览器'))
    const icons = ['BookOpen','MousePointer2','Activity','Sparkles','Bell','Clock3','RefreshCw','Image','Repeat','ListChecks','ShieldCheck','Monitor']
    const labels = []
    cards.forEach((card, i) => {
      const name = card.querySelector('h3')?.textContent || card.querySelector(':scope > div:first-child > div:first-child')?.textContent || card.firstElementChild?.textContent
      if (!name) return
      const title = card.classList.contains('hbo-model') ? '创作助手模型' : name.startsWith('检查词库') ? '检查词库' : name.trim().slice(0, 12)
      const control = button(title, () => {
        card.scrollIntoView({ block: 'start' })
        card.focus({ preventScroll: true })
      }, icons[i] || 'Settings')
      card.tabIndex = -1
      links.append(control)
      labels.push([control,card])
    })
    page.classList.add('hbo-config')
    page.querySelector('.page-head').after(links)
    let previous
    const update = () => {
      const top = root.getBoundingClientRect().top + 110
      const entry = root.scrollTop + root.clientHeight >= root.scrollHeight - 3
        ? labels.at(-1) : labels.findLast(([,card]) => card.getBoundingClientRect().top <= top) || labels[0]
      if (!entry || previous === entry[0]) return
      previous?.removeAttribute('aria-current')
      previous = entry[0]
      previous.setAttribute('aria-current', 'location')
      const r = previous.getBoundingClientRect(), bounds = links.getBoundingClientRect()
      if (r.left < bounds.left || r.right > bounds.right) links.scrollLeft = previous.offsetLeft - 12
      if (r.top < bounds.top || r.bottom > bounds.bottom) links.scrollTop = previous.offsetTop - 15
    }
    update()
    root.addEventListener('scroll', update, { passive:true })
    return () => root.removeEventListener('scroll', update)
  }
  function tools(root) {
    const grid = root.querySelector('.tool-grid')
    if (!grid) return
    const icons = ['Play','ScanLine','ListChecks','Trash2','FileOutput','FolderOpen']
    ;[...grid.children].forEach((card,i) => {
      card.firstElementChild.prepend(symbol(icons[i] || 'Wrench',20))
    })
    const result = grid.parentNode.lastElementChild
    result.classList.add('hbo-result')
    const backup = el('div','hbo-subhead',symbol('Archive',22),el('h3','','备份与恢复'))
    result.closest('.page').after(backup)
    const locate = (node) => {
      node.tabIndex = -1
      node.scrollIntoView({block:'start'})
      node.focus({preventScroll:true})
    }
    grid.before(el('div','hbo-commands',el('h3','','自检与维护'),
      button('查看结果',()=>locate(result),'ListChecks'),button('备份与恢复',()=>locate(backup),'Archive')))
  }
  function replies(root) {
    for (const card of root.querySelectorAll('.ar-card')) {
      const isDM = card.id.endsWith('dm')
      const head = card.querySelector('.ar-head')
      head.firstElementChild.prepend(symbol(isDM ? 'Mail' : 'MessageCircle',21))
      head.querySelector('.small').textContent = '只处理已读取的' + (isDM ? '私信，每个会话' : '评论，每条评论') + '默认只回一次。演练不会发送。'
      const body = card.querySelector('.ar-rows')
      if (!body.querySelector('.ar-row')) {
        const note = body.querySelector('.small')
        if (note) note.textContent = '还没有规则。点击「+ 规则」，设置收到什么关键词、回复哪句话。'
      }
      for (const row of body.querySelectorAll('.ar-row')) {
        addLabel(row.querySelector('.ar-kw'), '关键词')
        addLabel(row.querySelector('.ar-reply'), '回复内容')
        addLabel(row.querySelector('.ar-match'), '匹配方式')
      }
      addLabel(card.querySelector('.ar-probe-row input'), '试匹配内容')
    }
  }
  function enhance(root, route, state) {
    const group = groups.find(entries => entries.some(([key]) => key === route))
    if (group) root.prepend(groupNav(group, route))
    fieldNames(root)
    if (route === 'env' || route === 'connect') modelCard(root)
    if (route === 'env') return guide(root)
    if (route === 'tools') tools(root)
    if (route === 'connect') {
      root.prepend(heading('Sparkles','创作助手模型','设置用于选题、文案和分镜的模型接口。',jump('打开创作灵感','inspire')))
      root.append(el('div','hbo-help',
        el('h3','','连接步骤'),
        ...[['01','填写地址','使用兼容 OpenAI 的接口地址及模型名称。'],['02','保存设置','粘贴密钥后保存。复用原有密钥时留空。'],['03','测试连接','发起一次模型请求，服务商可能计费。']].map(([n,title,desc]) =>
          el('div','hbo-step',el('b','',n),el('div','',el('strong','',title),el('p','',desc))))))
    }
    if (route === 'envs') {
      const all = state.environments || []
      const used = all.filter(e => e.accountIds?.length).length
      root.querySelector('.page-head').after(band([['Monitor','环境总数',all.length],['Users','已绑定账号的环境',used],['Network','网络连接','仅直连']]))
    }
    if (route === 'notify') {
      const page = root.querySelector('#pageNotify')
      const st = state.notify || {}
      const rows = [...page.querySelectorAll('.noti-row')]
      page.querySelector('.page-head').after(band([['Bell','全部未读',st.loaded?st.unread:'—'],['ListFilter','当前筛选',rows.length],['CircleAlert','当前异常',rows.filter(r=>r.querySelector('.tag-red')).length]]))
      const unread = page.querySelector(':scope > .small')
      if (unread) unread.hidden = true
      page.querySelector('.page-head .sub').textContent = '查看账号状态、发布回执和未处理的互动。'
      const mark = page.querySelector('.es-icon')
      if (mark) mark.replaceChildren(symbol('Bell',30))
    }
    if (route === 'dm' || route === 'monitor') {
      replies(root)
      if (route === 'monitor') root.prepend(heading('ListChecks','监测与自动回复','先试匹配，再演练一轮。真实回复将使用对应的平台账号。',jump('评论管理','comments'),jump('私信管理','dm')))
      else {
        const current = root.querySelector('.cmt-acc.on .cmt-acc-name')?.textContent
        const n = root.querySelectorAll('[data-cmt]').length
        root.prepend(heading('Mail','私信管理',current ? current+' · 已读取 '+n+' 条私信' : '添加并登录账号后，可以读取私信。',jump('监测设置','monitor')))
        root.querySelectorAll('.cmt-acc').forEach(item => {
          item.tabIndex = 0
          item.setAttribute('role','button')
          item.addEventListener('keydown', e => {
            if (e.key==='Enter' || e.key===' ') { e.preventDefault(); item.click() }
          })
        })
      }
    }
  }
  let cleanup
  window.hbOps = route => {
    cleanup?.()
    cleanup = undefined
    const root = document.getElementById('content')
    delete root.dataset.hbo
    if (!routes.has(route) || root.querySelector('.err-card')) return
    root.dataset.hbo = route
    if (root.firstElementChild && !root.querySelector(':scope > .hbo-tabs,:scope > .hbo-head,.hbo-guide,.hbo-commands,.hbo-band'))
      cleanup = enhance(root, route, window.DY?.state || {})
  }
})()
