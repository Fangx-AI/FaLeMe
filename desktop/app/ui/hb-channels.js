// Channel manager. The host owns account sessions, editor state and snapshot refreshes.
'use strict';
window.hbChannels = function hbChannels({
  accountDisplayLabel, state, rpc, refresh, scheduleEmbed, toast, PLATFORMS, PLATFORM_CATALOG, PLATFORM_LOGOS,
  railAvatar, platformPick, login, openTab, inPanelList, useEmbed
}) {
  const node = (tag, cls, ...children) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.append(...children.filter(x => x != null));
    return e;
  };
  const box = (cls,...xs) => node('div','hc-'+cls,...xs);
  const text = (t,cls='') => node('span',cls,t);
  const icon = (name,size=17) => {
    const i = node('i','hc-icon');
    i.innerHTML = window.hbIcon(name,size); // only fixed, built-in icon names
    i.setAttribute('aria-hidden','true');
    return i;
  };
  function button(label, glyph, action, cls='', disabled=false) {
    const b = node('button',cls,glyph && icon(glyph),text(label));
    b.type = 'button';
    b.disabled = disabled;
    b.onclick = action;
    return b;
  }
  const action = (label,glyph,fn,cls) => {
    const b = button('',glyph,fn,cls);
    b.setAttribute('aria-label',label);
    b.title = label;
    return b;
  };
  function input(label, value, update) {
    const e = node('input','hc-input');
    e.type = 'text';
    e.value = value;
    e.placeholder = label;
    e.setAttribute('aria-label',label);
    e.oninput = () => update(e.value);
    return e;
  }
  function select(label, options, value, change) {
    const e = node('select','hc-input');
    e.setAttribute('aria-label',label);
    for (const [id,name] of options) e.add(new Option(name,id));
    e.value = value;
    e.onchange = () => change(e.value);
    return e;
  }
  function checkbox(label,checked,onchange) {
    const e=node('input','hc-check');
    e.type='checkbox';
    e.setAttribute('aria-label',label);
    e.checked=checked;
    e.onchange=()=>onchange(e.checked);
    return e;
  }
  const catalog = Object.values(PLATFORM_CATALOG).flat().filter(p=>p.on && p.key!=='demo');
  const practice=Object.values(PLATFORM_CATALOG).flat().find(p=>p.on && p.key==='demo');
  const featured = ['xhs','douyin','sph','bili','wechat','kuaishou'].map(k=>catalog.find(p=>p.key===k)).filter(Boolean);
  function logo(p) {
    const src=PLATFORM_LOGOS[p.key];
    const t=text(p.name.slice(0,1),'hc-logo');
    if (src) {
      const img=node('img');
      img.alt='';
      img.onerror=()=>{ t.textContent=p.name.slice(0,1); };
      img.src=src;
      t.replaceChildren(img);
    }
    return t;
  }
  const platformName = k=>PLATFORMS[k]?.name || catalog.find(p=>p.key===k)?.name || k || '其他';
  const dialog=node('dialog','hb-channels');
  dialog.setAttribute('aria-labelledby','hc-title');
  const area=box('area');
  const alerts=box('alerts');
  alerts.setAttribute('role','status');
  const selected=new Set();
  let query='', site='', status='', group=null, screen='list', history=[], scroll=0;
  let rows=[], names=[], visible=[], fingerprint='', form={}, target=null, additive=false;
  let busy=false, pickQuery='', opener, cancelStats=false, refreshingStats=false;
  const label=a=>accountDisplayLabel(a) || platformName(a.platform);
  const isLive=a=>a.loginState==='ok' && inPanelList(a) && a.health?.ok!==false && a.platform!=='demo';
  const availability=a=>a.platform==='demo'?'演练':a.loginState==='expired'?'登录过期':isLive(a)?'已登录':'待核对';
  const inGroup=(a,g)=>g==null || (g===''?!a.groups.length:a.groups.includes(g));
  const activeRows=()=>rows.filter(a=>selected.has(a.id));
  const err=e=>String(e?.message||e||'操作失败');
  function read() {
    const map=new Map();
    for (const a of [...(state.accounts||[]),...(state.pendingLogins||[])]) {
      if (map.has(a.id)) continue;
      const groups=Array.isArray(a.groups)?a.groups:(state.groups?.groups||[]).filter(g=>g.accounts?.includes(a.id)).map(g=>g.name);
      map.set(a.id,{...a,groups});
    }
    rows=[...map.values()];
    names=[...new Set([...(state.groups?.names||state.settings?.groups||[]),...rows.flatMap(a=>a.groups)])].filter(Boolean);
    if(group && !names.includes(group)) group=null;
    if(target && !names.includes(target)) target=null;
    for (const id of selected) if(!map.has(id)) selected.delete(id);
    return JSON.stringify([names,rows.map(a=>[a.id,a.name,a.platform,a.groups,a.avatar,a.loginState,a.health?.ok,a.stats?.fans,a.stats?.times?.fans,a.lastCheckAt])]);
  }
  function notify(message) {
    alerts.textContent=message;
    alerts.hidden=!message;
  }
  function close() {
    if (busy && !refreshingStats) return;
    if (refreshingStats) cancelStats=true;
    dialog.close();
    dialog.remove();
    area.replaceChildren();
    if(opener?.isConnected) opener.focus({preventScroll:true});
    scheduleEmbed();
  }
  function exit(fn) {
    close();
    if(!dialog.open) Promise.resolve().then(fn).catch(e=>toast(err(e)));
  }
  function open(which='list') {
    if (refreshingStats) return toast('正在完成上一轮频道刷新，请稍后再试。');
    if (busy || state.loginPopup || document.querySelector('#modal:not(.hidden)')) return;
    if (!dialog.open) {
      opener=document.activeElement;
      document.body.append(dialog);
      dialog.showModal();
      if(useEmbed()) Promise.resolve(window.dyWin.embed.hide()).catch(e=>toast(err(e)));
    }
    fingerprint=read();
    selected.clear();
    query=site=status=pickQuery='';
    group=null;
    form={};
    history=[];
    scroll=0;
    screen='list';
    go(['pick','groups'].includes(which)?which:'list');
    dialog.querySelector('.hc-close').focus({preventScroll:true});
  }
  function sync() {
    if(!dialog.open || busy) return;
    const next=read();
    if(next===fingerprint) return;
    fingerprint=next;
    if(screen==='delete' || (screen==='move' && !selected.size)) {
      history=[];
      screen='list';
      notify('频道信息已变化，请重新核对。');
    }
    draw();
  }
  function go(to) {
    if (busy) return;
    if (screen==='list') scroll=area.querySelector('.hc-grid')?.scrollTop||0;
    if (to==='list') history=[];
    else if(screen!==to) history.push(screen);
    screen=to;
    if(to==='groups') form={name:''};
    if(to==='move') { target=null; additive=false; }
    notify('');
    draw();
    area.querySelector('.hc-edit input,.hc-picker input')?.focus();
  }
  function back() {
    if (refreshingStats) return close();
    if (busy) return;
    if (screen==='list') return close();
    if(screen==='groups' && form.mode) form={name:form.name};
    else screen=history.pop() || 'list';
    notify('');
    draw();
  }
  dialog.oncancel=e=>{ e.preventDefault(); back(); };
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='Escape'&&!e.isComposing){e.preventDefault(); back();}
  };
  function filter(g) {
    group=g;
    selected.clear();
    scroll=0;
    go('list');
    area.querySelector('.hc-grid')?.scrollTo(0,0);
  }
  function connect(p) { exit(()=>platformPick(p.key)); }
  function sidebar() {
    const groupBtn=(g,name,ico)=>{
      const b=button(name,ico,()=>filter(g),'hc-nav'+(screen==='list'&&g===group?' chosen':''));
      b.append(text(rows.filter(a=>inGroup(a,g)).length,'hc-count'));
      b.title=name;
      return b;
    };
    return box('side',
      groupBtn(null,'我的频道','PanelsTopLeft'),
      ...(state.active==='panel'?[
        button('账号列表','ListChecks',()=>exit(()=>openTab('acc-data')),'hc-nav'),
        button('账号健康','Activity',()=>exit(()=>openTab('health')),'hc-nav'),
      ]:[]),
      box('legend','分组',button('管理','Settings2',()=>go('groups'),'hc-link')),
      box('groups',...names.map(t=>groupBtn(t,t,'Folder')),groupBtn('','未分组','Inbox')),
      box('legend','可连接的平台',button('更多','ChevronRight',()=>go('pick'),'hc-link')),
      ...featured.map(p=>{
        const b=button(p.name,null,()=>connect(p),'hc-nav hc-network');
        b.prepend(logo(p));
        b.append(icon('Plus'));
        b.title='添加'+p.name+'账号';
        return b;
      }),box('stretch'),
      practice?button('本地演练','ShieldCheck',()=>connect(practice),'hc-practice'):null,
      button('连接新频道','Plus',()=>go('pick'),'hc-primary hc-connect'));
  }
  function identity(a) {
    const p=PLATFORMS[a.platform]||{name:platformName(a.platform),color:'#006a83'};
    const holder=box('portrait',railAvatar(a,p),logo({key:a.platform,name:p.name}));
    const id=box('identity',holder,box('label',node('b','',label(a)),text(p.name)));
    id.title=label(a)+' · '+p.name;
    return id;
  }
  function openAccount(a) {
    exit(()=>{
      if (!isLive(a) && a.platform!=='demo') return login(a);
      state.panelSel=a.id;
      state.openAccountTabs=[...new Set([...(state.openAccountTabs||[]),a.id])];
      openTab('panel');
    });
  }
  function card(a) {
    const cb=checkbox('选择'+label(a),selected.has(a.id),on=>{
      if(on) selected.add(a.id); else selected.delete(a.id);
      updateSelected();
    });
    cb.dataset.id=a.id;
    const known=a.stats?.fans;
    const fans=Number.isFinite(known)?(a.stats?.approx?.fans?'约 ':'')+known.toLocaleString('zh-CN'):'—';
    const stat=box('fans',text('粉丝数'),node('b','',fans));
    const at=a.stats?.times?.fans;
    stat.title=at?'数据更新于 '+new Date(at).toLocaleString('zh-CN'):fans==='—'?'暂未读取粉丝数':'最近一次读取结果';
    const groups=a.groups.join(' / ')||'未分组';
    const g=text(groups);
    g.title=groups;
    const run=isLive(a)||a.platform==='demo';
    const c=box('card',box('top',identity(a),cb),
      box('tags',icon('Folder',16),g,text(availability(a),run?'hc-good':'hc-warn')),
      box('bottom',stat,button(run?'打开窗口':'重新登录',run?'SquareArrowOutUpRight':'LogIn',()=>openAccount(a),'hc-link'),
        action('移除'+label(a),'Trash2',()=>{ selected.clear(); selected.add(a.id); go('delete'); },'hc-trash')));
    c.dataset.id=a.id;
    return c;
  }
  function updateSelected() {
    const count=selected.size;
    area.querySelectorAll('.hc-card').forEach(c=>{
      const check=c.querySelector('input');
      check.checked=selected.has(check.dataset.id);
      c.classList.toggle('chosen',check.checked);
    });
    const all=area.querySelector('.hc-all');
    if(!all) return;
    all.checked=count>0 && count===visible.length;
    all.indeterminate=count>0&&!all.checked;
    all.disabled=!visible.length;
    area.querySelector('.hc-total').textContent='共 '+visible.length+' 个'+(count?' · 已选 '+count+' 个':'');
    area.querySelectorAll('.hc-bulk').forEach(el=>el.disabled=!count);
    const stats=area.querySelector('.hc-stats');
    stats.disabled=!(count?activeRows():visible).some(isLive);
    stats.title=count?'刷新已选的已登录频道':'刷新当前列表中已登录的频道';
  }
  function empty() {
    const plane=node('img');
    plane.src='/ui/faleme.png';
    plane.alt='';
    return box('empty',box('orbit',plane,...featured.map(logo)),
      node('h3','','连接你的第一个频道'),text('选择平台，登录自己的账号，就能在这里管理和切换频道。'),
        button('连接新频道','Plus',()=>go('pick'),'hc-primary'),box('hint',icon('ShieldCheck'),'登录状态保存在本机，发布前请核对账号和内容。'));
  }
  function listing() {
    const grid=box('grid');
    const prompt=box('pending');
    const all=checkbox('全选当前结果',false,checked=>{
      selected.clear();
      if(checked) visible.forEach(a=>selected.add(a.id));
      updateSelected();
    });
    all.classList.add('hc-all');
    const match=()=>{
      const term=query.trim().toLowerCase();
      visible=rows.filter(a=>inGroup(a,group) && (!site||a.platform===site) &&
        (!status || (status==='live'?isLive(a):!isLive(a)&&a.platform!=='demo')) &&
        [label(a),platformName(a.platform),a.platform,...a.groups].join(' ').toLowerCase().includes(term));
      for(const id of selected) if(!visible.some(a=>a.id===id)) selected.delete(id);
      grid.replaceChildren(...visible.map(card));
      if(!visible.length) grid.append(box('no',text('没有符合条件的频道'),button('清空筛选',null,()=>{ query=site=status=''; filter(null); },'hc-link')));
      const pending=visible.filter(a=>!isLive(a)&&a.platform!=='demo');
      prompt.hidden=!pending.length;
      if (pending.length) {
        const a=pending[0];
        const msg=pending.length===1?platformName(a.platform)+'「'+label(a)+'」'+availability(a):pending.length+' 个频道需要核对登录状态';
        prompt.replaceChildren(icon('CircleAlert'),text(msg+'，暂时无法刷新粉丝数。'),box('stretch'),
          button(pending.length===1?'重新登录':'查看频道','LogIn',()=>{
            if(pending.length===1) openAccount(a);
            else {status='pending';selected.clear();draw();}
          },'hc-link'));
      }
      updateSelected();
    };
    const reset=()=>{ selected.clear(); match(); grid.scrollTop=0; notify(''); };
    const search=input('搜索频道、平台或分组',query,t=>{query=t; reset();});
    const options=[...new Set(rows.map(a=>a.platform))].map(k=>[k,platformName(k)]);
    if(!options.some(([k])=>k===site)) site='';
    const tools=box('tools',button('新建分组','FolderPlus',()=>go('groups')),
      button('刷新粉丝数','RefreshCw',()=>batch('stats'),'hc-stats',true),
      button('移动分组','FolderInput',()=>go('move'),'hc-bulk',true),
      button('批量移除','Trash2',()=>go('delete'),'hc-bulk',true),box('search',icon('Search'),search));
    area.append(tools);
    if (!rows.length) { search.disabled=true; area.append(empty()); return; }
    const labelAll=node('label','',all,'全选');
    area.append(box('filters',node('h3','',group??'我的频道'),text('','hc-total'),box('stretch'),
      select('筛选平台',[['','全部平台'],...options],site,t=>{site=t;reset();}),
      select('筛选登录状态',[['','全部状态'],['live','已登录'],['pending','需核对']],status,t=>{status=t;reset();}),labelAll),grid,prompt);
    match();
    grid.scrollTop=scroll;
  }
  function picker() {
    const list=box('choices');
    const drawList=()=>{
      const platforms=catalog.filter(p=>(p.name+' '+p.key).toLowerCase().includes(pickQuery.trim().toLowerCase()));
      list.replaceChildren(...platforms.map(p=>{
        const b=button(p.name,null,()=>connect(p),'hc-choice');
        const capability={xhs:'图文、视频排期 · 长文预检',douyin:'图文、视频排期',sph:'视频专用核对',wechat:'文章预检',weibo:'微博预检',baijiahao:'文章填稿 · 专用核对',toutiao:'文章填稿 · 专用核对',sohu:'文章填稿 · 专用核对',zhihu:'文章填稿 · 专用核对',om:'文章填稿'}
        b.querySelector('span:last-child').append(node('small','hc-level',capability[p.key]||'登录管理 · 未接入通用排期'));
        b.prepend(logo(p));
        b.append(icon('Plus'));
        return b;
      }));
      if(!platforms.length) list.append(text('没有找到这个平台'));
    };
    drawList();
    area.append(box('picker',input('搜索平台',pickQuery,t=>{pickQuery=t;drawList();}),text(catalog.length+' 个平台 · 每次连接一个账号。')),list);
    if(practice) area.append(box('sandbox',icon('ShieldCheck'),text('本地演练使用模拟站点，无需扫码，不连接真实平台。'),
      box('stretch'),button('添加演练频道','Plus',()=>connect(practice),'hc-link')));
  }
  function move() {
    const chosen=activeRows();
    const set=box('selected',...chosen.map(a=>box('item',identity(a),text(a.groups.join(' / ')||'未分组'))));
    const choices=box('targets',...[...names,''].map(name=>{
      const opt=node('input');
      opt.type='radio';
      opt.name='hc-target';
      opt.checked=target===name;
      opt.onchange=()=>{target=name;if(!target) additive=false; draw();};
      const n=rows.filter(a=>inGroup(a,name)).length;
      const add=chosen.filter(a=>!inGroup(a,name)).length;
      return node('label',opt.checked?'chosen':'',opt,text(name||'未分组'),text(n+' → '+(n+add),'hc-count'));
    }));
    const keep=checkbox('保留原有分组',additive,x=>{additive=x;draw();});
    keep.disabled=!target;
    area.append(box('split',set,box('destination',node('h4','','将 '+chosen.length+' 个频道移至'),choices,
      button('新建分组','FolderPlus',()=>go('groups'),'hc-link'),node('label','',keep,'保留原有分组'),
      text(additive?'添加新分组，不移出原有分组。':'确认后将替换所选频道的全部原分组。'),
      box('buttons',button('取消',null,back),button(additive?'确认添加':'确认移动','Check',()=>batch('move'),'hc-primary',target===null)))));
  }
  function removal() {
    area.append(box('danger',node('h4','','确定移除这 '+selected.size+' 个频道？'),
      text('将从本机移除以下账号，清除关联的登录会话并解除环境绑定。此操作不可撤销，请先核对账号与已有排期。')),
      box('selected',...activeRows().map(a=>box('item',identity(a),text(availability(a))))),
      box('buttons',button('取消',null,back),button('确认移除 '+selected.size+' 个频道','Trash2',()=>batch('remove'),'hc-red',!selected.size)));
  }
  function manage() {
    const add=input('新分组名称',form.name,v=>form.name=v);
    add.maxLength=20;
    const save=()=>saveGroup('add',form.name);
    add.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)save();};
    const list=box('selected');
    for(const name of names) {
      const count=rows.filter(a=>inGroup(a,name)).length;
      const change=mode=>{ form={name:form.name,mode,current:name,value:name}; notify(''); draw(); area.querySelector('.hc-rename')?.select(); };
      if(form.current===name && form.mode==='remove') {
        list.append(box('item',text('删除「'+name+'」分组？保留其中的账号。'),box('stretch'),button('取消',null,back),
          button('确认删除',null,()=>saveGroup('remove',name),'hc-red')));
      } else if(form.current===name && form.mode==='rename') {
        const rename=input('修改分组名称',form.value,t=>form.value=t);
        rename.maxLength=20;
        rename.classList.add('hc-rename');
        const submit=()=>saveGroup('rename',form.value);
        rename.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit();};
        list.append(box('item',rename,box('stretch'),button('取消',null,back),button('保存',null,submit,'hc-primary')));
      } else {
        list.append(box('item',icon('Folder'),text(name),text(count+' 个频道','hc-count'),box('stretch'),
          button('重命名',null,()=>change('rename'),'hc-link'),button('删除','Trash2',()=>change('remove'),'hc-link')));
      }
    }
    if(!names.length) list.append(box('no','还没有分组。新建分组后，勾选频道就能批量移动。'));
    area.append(box('edit',add,button('新建分组','Plus',save,'hc-primary')),list);
  }
  function draw() {
    const previous=document.activeElement;
    const key=previous?.getAttribute('aria-label');
    const pos=previous?.selectionStart;
    const old=area.querySelector('.hc-grid,.hc-selected,.hc-choices');
    const oldScroll=old?.scrollTop;
    const n=rows.filter(isLive).length;
    const unverified=rows.filter(a=>!isLive(a)&&a.platform!=='demo').length;
    const title=node('h2','','频道管理');
    title.id='hc-title';
    const img=node('img');
    img.src='/ui/faleme.png'; img.alt='';
    const header=box('header',img,title,text('发了么'),box('stretch'),text(n+' 个已登录','hc-good'),
      unverified?text(unverified+' 个需核对','hc-warn'):null,action('关闭频道管理','X',close,'hc-close'));
    area.replaceChildren();
    dialog.replaceChildren(header,sidebar(),area);
    if(screen!=='list') area.append(box('heading',button('返回','ArrowLeft',back,'hc-link'),
      node('h3','',({pick:'选择连接平台',groups:'管理分组',move:'移动分组',delete:'移除频道'})[screen])));
    ({list:listing,pick:picker,groups:manage,move,delete:removal})[screen]();
    area.append(alerts);
    if(old && oldScroll) {
      const updated=area.querySelector('.'+old.className);
      if(updated) updated.scrollTop=oldScroll;
    }
    if(key && previous.tagName==='INPUT') {
      const next=[...area.querySelectorAll('input')].find(e=>e.getAttribute('aria-label')===key);
      if(next){ next.focus({preventScroll:true}); if(pos!=null)next.setSelectionRange(pos,pos); }
    }
  }
  async function perform(fn) {
    if(busy || !dialog.open) return;
    busy=true;
    dialog.setAttribute('aria-busy','true');
    const controls=dialog.querySelectorAll('button,input,select');
    controls.forEach(e=>e.disabled=!(refreshingStats && e.classList.contains('hc-close')));
    notify('正在处理…');
    let message;
    try { message=await fn(); } catch(e) { message=err(e); }
    try { await refresh(); } catch(e) { message+=' · 无法同步最新状态，请重新核对。'+err(e); }
    busy=false;
    refreshingStats=false;
    dialog.removeAttribute('aria-busy');
    if(!dialog.open) { toast(message); return; }
    fingerprint=read();
    notify(message);
    draw();
  }
  function saveGroup(mode,value) {
    const name=value.trim();
    if(!name || name.length>20) return notify('分组名称需要 1 至 20 个字符。');
    if(mode!=='remove' && (name==='未分组'||names.includes(name))) return notify('此名称已被使用，请换一个分组名。');
    perform(async()=>{
      const params=mode==='add'?{names:[name]}:mode==='rename'?{from:form.current,to:name}:{name};
      const result=await rpc('groups.'+mode,params);
      if(result?.names) state.groups=result;
      if(mode==='rename' && group===form.current) group=name;
      form={name:mode==='add'?'':form.name};
      return '已'+({add:'新建',remove:'删除',rename:'重命名为'})[mode]+'「'+name+'」';
    });
  }
  function batch(kind) {
    if (busy || !dialog.open) return;
    const stats=kind==='stats';
    const list=stats?(selected.size?activeRows():visible).filter(isLive):activeRows();
    if(!list.length || (kind==='move' && target===null)) return;
    cancelStats=false;
    refreshingStats=stats;
    perform(async()=>{
      let done=0;
      const failed=[],cleanup=[];
      for (const a of list) {
        if(stats && cancelStats) break;
        notify('正在处理 '+(done+failed.length+1)+' / '+list.length+' · '+label(a));
        if(stats) alerts.append(button('停止后续刷新',null,()=>{cancelStats=true;notify('当前频道完成后停止。');},'hc-link'));
        try {
          if(stats) {
            const out=await rpc('stats.fetch',{id:a.id});
            if(!Number.isFinite(out?.fans)||(out.measured&&!out.measured.includes('fans'))) throw Error('本次没有读取到粉丝数');
          } else if(kind==='move') {
            const groups=target===''?[]:additive?[...new Set([...a.groups,target])]:[target];
            await rpc('accounts.groups',{id:a.id,groups});
          } else {
            const removed=await rpc('accounts.remove',{id:a.id});
            if(!removed?.ok) throw Error('未确认移除结果');
            // An unsuccessful removal must not wipe the user's existing session.
            if(useEmbed()) {
              try {
                const result=await window.dyWin.embed.destroy(a.id);
                if(result?.ok===false) cleanup.push(label(a));
              } catch { cleanup.push(label(a)); }
            }
            state.openAccountTabs=(state.openAccountTabs||[]).filter(id=>id!==a.id);
            if(state.panelSel===a.id) state.panelSel=null;
          }
          done++;
          if(!stats) selected.delete(a.id);
        } catch(e) { failed.push(label(a)+' · '+err(e)); }
      }
      history=[];
      screen='list';
      return '已'+({stats:'刷新粉丝数',move:'更新分组',remove:'移除'})[kind]+' '+done+' / '+list.length+
        (cancelStats?'，已停止':'')+(failed.length?'，未完成 '+failed.length+' 个。'+failed.join('。'):'')+
        (cleanup.length?'。这些账号已移除，但未能确认登录会话清理结果：'+cleanup.join('、'):'');
    });
  }
  return {open,close,sync};
};
