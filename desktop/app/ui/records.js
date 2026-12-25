/* 发布记录按账号隔离。只读当前快照，页面选择和发稿对象互不共用。 */
(() => {
  'use strict';
  const PAGE_SIZE = 20;
  const sections = { all:'全部', check:'待核实', stopped:'未提交 / 异常', wait:'进行中', done:'已确认', other:'其他' };
  const normalize = s => String(s ?? '').normalize('NFKC').trim().toLowerCase();
  const titleKey = s => normalize(s).replace(/第?\s*(\d+)\s*期/g, '$1期').replace(/\s/g, '');
  const asList = a => Array.isArray(a) ? a : [];
  const tuple = (...args) => JSON.stringify(args);
  const time = s => Date.parse(s) || 0;

  function status(r, label) {
    const { task:t, result:x, state:s } = r;
    const phase = t.release?.phase;
    const verified = x?.verify?.state;
    let key = 'check', note = '';
    if (t.release) {
      if (phase === 'published' || phase === 'manual') key = 'done';
      else if (['review','submitted','preparing','ready','sending'].includes(phase)) key = 'wait';
      else if (phase === 'stopped') {
        // 专用发布的预检失败和本人取消都映射为 cancelled，须区分原始停止原因。
        if (r.rechecked) {
          key = 'other';
          label = '首次未提交 · 已重检';
          note = '同篇已有后续预检记录，请以最新回执为准';
        } else if (/^(?:已取消|(?:用户|本人)(?:已)?取消)(?:[，,。\s]|$)/.test(String(r.msg||'').trim())) {
          key = 'other';
          label = '已取消';
        } else key = 'stopped';
      }
      else if (phase === 'archive') key = 'other';
      if (phase === 'ready') note = '等待本人确认';
    } else if (r.missing) {
      label = '缺少账号回执';
    } else if (t.hbLocalDemo || r.platform === 'demo') {
      key = 'other';
      if (s === 'ok') label = '演练完成';
    } else if (verified === 'online-manual' || verified === 'online') {
      key = 'done';
      label = verified === 'online' ? '已核实上线' : '本人已核实';
    } else if (['confirmed-missing','missing'].includes(verified)) {
      label = verified === 'missing' ? '暂未查到作品' : '已确认未找到作品';
    } else if (s === 'ok' && (x?.platformVerified || x?.userVerified)) {
      key = 'done';
      if (x.userVerified) label = '本人已核实';
    } else if (['pending','waiting','running','submitted','review','scheduled','queued'].includes(s)) {
      key = 'wait';
      if (!x && t.scheduledAt && s !== 'running') label = '已排期';
    } else if (s === 'cancelled') {
      key = 'other';
    } else if (['fail','failed','error','blocked','skipped','paused'].includes(s)) {
      key = 'stopped';
    }
    if (key === 'check' && !note) {
      note = /连接中断|断网/.test(r.msg || '') ? '连接中断，暂勿重发' : '请先核实，暂勿重发';
    }
    if (key === 'stopped' && r.msg) note = String(r.msg).split(/[。；\n]/)[0].slice(0,80);
    return { key, label, note, attention:key==='check' || key==='stopped' };
  }

  function model(ctx) {
    const { state, accountDisplayLabel, recordKindOf, recordLabel, mediaFirst, fmt, PLATFORMS } = ctx;
    const drafts = new Map(state.drafts.map(d => [d.id,d]));
    const accounts = new Map(), byId = new Map();
    function create(a, key, historical = false) {
      const groups = historical ? ['历史账号'] : asList(a.groups).filter(Boolean);
      const name = a.name || '未命名账号';
      const caption = historical ? name : accountDisplayLabel(a) || name;
      const site = PLATFORMS[a.platform]?.name || a.platform || '平台未知';
      const item = { key, id:a.id, account:a, name, caption, site, historical,
        groups:groups.length ? groups : ['默认列表'], rows:[], color:accounts.size % 6 };
      accounts.set(key,item);
      return item;
    }
    for (const a of state.accounts) {
      if (!a.id) continue;
      const item = create(a, tuple(a.id,a.platform));
      byId.set(a.id, byId.has(a.id) ? null : item);
    }
    // Only a unique, explicitly linked second attempt replaces the first
    // in the alert count. Both receipts remain available in the full list.
    const rechecks = new Map();
    for (const {release:x} of state.tasks) {
      if (x?.channel!=='xhs-series'||x.seriesAttempt!==2||!x.reopenedFrom) continue;
      rechecks.set(x.reopenedFrom,rechecks.has(x.reopenedFrom)?null:x);
    }
    for (const t of state.tasks) {
      const release = t.release;
      const next = release && rechecks.get(release.id);
      const rechecked = !!next && release.channel==='xhs-series' && release.stopCode==='XHS_TOPIC_MISS' &&
        release.seriesAttempt===1 && !!release.seriesId && release.seriesId===next.seriesId && release.seriesIndex===next.seriesIndex &&
        release.accountId===next.accountId && release.platform===next.platform && release.key===next.key && release.version===next.version &&
        !release.clickedAt && !release.attemptStartedAt && !release.dispatchedAt && !release.workUrl && !release.buttonEvent && !release.platformSignal &&
        asList(release.history).every(h=>h?.phase==='stopped');
      const draft = release ? { kind:t.kind || release.kind, title:t.title || release.form?.title,
        body:release.form?.body, media:release.media } : drafts.get(t.draftId) || { title:t.title,kind:t.kind };
      const reported = new Set();
      function add(id, platform, x, index) {
        if (id) reported.add(id);
        const owned = id && (platform ? accounts.get(tuple(id,platform)) : byId.get(id));
        const historyKey = tuple('archive',id,platform,id ? null : [t.id,index]);
        const owner = owned || accounts.get(historyKey) || create({
          id, platform, name:release?.name || x?.name || (id ? '已移除的账号' : '归属待核实')
        },historyKey,true);
        const missing = !release && !x && !['pending','waiting','running','scheduled','queued','cancelled','paused','skipped'].includes(t.status);
        const at = release?.clickedAt || release?.at || x?.at || x?.finishedAt || t.scheduledAt || t.createdAt;
        const row = { task:t, draft, result:x, state:x?.state || t.status, ok:x?.ok, rechecked,
          account:owned?.account, accountId:id, platform:owner.account.platform, missing, at,
          stamp:fmt(at), msg:release?.message || x?.message || (!x && !missing && !asList(t.results).length ? t.error : ''),
          title:t.title || draft.title || mediaFirst(draft) || '未命名内容', kind:recordKindOf(draft),
          file:mediaFirst(draft), scope:owner.key, index };
        row.display = status(row,recordLabel(row));
        owner.rows.push(row);
      }
      if (release) {
        const x = asList(t.results).find(v=>v.accountId===release.accountId && (!v.platform || v.platform===release.platform));
        add(release.accountId,release.platform,x,0);
        continue;
      }
      asList(t.results).forEach((x,i)=>add(x.accountId,x.platform,x,i));
      // 已经收到部分账号的回执时，其他目标仍须可查，不能沿用任务总结果。
      for (const id of asList(t.accountIds)) if (id && !reported.has(id)) add(id, null, null, -1);
      if (!asList(t.results).length && !reported.size) add(null,null,null,-1);
    }
    const items = [...accounts.values()];
    for (const a of items) {
      a.rows.sort((x,y)=>time(y.at)-time(x.at));
      a.alerts = a.rows.filter(r=>r.display.attention);
      if (a.historical) a.caption = a.name + ' · 历史 ' + (items.indexOf(a)+1);
      a.search = normalize([a.caption,a.site,...a.groups].join(' '));
    }
    return items;
  }

  function attentionCount(ctx) {
    return model(ctx).reduce((n,a)=>n+a.alerts.length,0);
  }

  function pickRow(ctx, old) {
    const owner = model(ctx).find(a=>a.key===old.scope);
    const rows = owner?.rows.filter(r=>r.task.id===old.task.id && r.accountId===old.accountId && r.platform===old.platform) || [];
    return rows.length===1 ? rows[0] : null;
  }

  const view = {scope:null, find:'', bucket:'all', expanded:false, folded:new Set(), top:0, rail:0};
  function remember(box) {
    const root = box.querySelector('.records-view');
    if (!root) return;
    view.top = root.querySelector('.rv-feed')?.scrollTop || 0;
    view.rail = root.querySelector('.rv-accounts').scrollTop;
    const input = document.activeElement;
    view.focus = root.contains(input) && input.dataset.field ? [input.dataset.field,input.selectionStart,input.selectionEnd] : null;
  }
  function render(box, ctx) {
    const { state, el, platIco, showGroupRecord, renderPage, toast } = ctx;
    const items = model(ctx);
    const intent = state.recordTarget;
    delete state.recordTarget;
    const hit = a => a.rows.some(r=>r.task.id===intent?.taskId);
    const needsAttention = a => a.alerts.some(r=>r.task.id===intent?.taskId);
    const last = items.find(a=>a.key===view.scope);
    const target = intent?.attention ? items.filter(a=>a.alerts.length).sort((a,b)=>time(b.alerts[0].at)-time(a.alerts[0].at))[0] :
      intent?.accountId && !intent.taskId ? items.find(a=>a.id===intent.accountId) : intent?.taskId && (intent.accountId ? items.find(a=>a.id===intent.accountId && hit(a)) :
      items.find(needsAttention) || (last && hit(last) ? last : items.find(hit)));
    const newest = items.reduce((x,y)=>!x || time(y.rows[0]?.at)>time(x.rows[0]?.at) ? y : x,null);
    let current = target || (!intent?.latest && last) || newest || items[0];
    function reset() {
      Object.assign(state,{recPage:1,recFrom:'',recTo:'',recordKind:'',recordQuery:''});
      Object.assign(view,{bucket:'all',top:0});
    }
    const reveal = !!intent || view.scope!==current?.key;
    if (reveal) {
      reset();
      Object.assign(view,{find:'',expanded:false,focus:null,scope:current?.key});
      view.folded.clear();
      if (intent?.attention && target) view.bucket='attention';
      if (target && intent.taskId) state.recPage=1+Math.floor(current.rows.findIndex(r=>r.task.id===intent.taskId)/PAGE_SIZE);
      else if (intent?.taskId) toast('未找到对应账号的记录，请核对任务');
    }
    const node=(tag,cls,kids)=>el(tag,{class:cls},kids);
    const icon=(name,size=16)=>el('i',{html:window.hbIcon(name,size),'aria-hidden':'true'});
    const btn=(cls,kids,onclick,props={})=>el('button',{type:'button',class:cls,onclick,...props},kids);
    const query=(field,label,placeholder,value,change)=>node('label','rv-search',[
      icon('Search'),el('input',{type:'search','data-field':field,'aria-label':label,placeholder,value,
        oninput:e=>change(e.target.value)})]);
    const badge=(a,large)=>node('span','rv-avatar tone'+a.color+(large?' rv-large':''),[
      Array.from(a.name)[0], large?null:platIco(a.account.platform)]);
    const rail=node('div','rv-accounts'), feed=el('div',{class:'rv-feed',tabindex:'0','aria-label':'发布记录列表'});
    const root=node('div','records-view'), stage=node('div','rv-stage');
    const closeMenu=()=>{root.classList.remove('rv-choose');stage.inert=false;switcher.setAttribute('aria-expanded','false')};
    const switcher=btn('rv-switch',['换账号',icon('ChevronDown')],()=>{
      root.classList.add('rv-choose');stage.inert=true;switcher.setAttribute('aria-expanded','true');
      finder.querySelector('input').focus();
    },{'aria-expanded':'false'});
    const finder=query('accounts','搜索账号、平台或分组','搜账号、平台或分组',view.find,v=>{
      view.find=v;view.folded.clear();drawRail();
    });
    const picker=node('section','rv-picker',[
      node('div','rv-heading',[node('strong','','发布账号'),node('span','',String(items.length)),btn('rv-close',icon('X'),closeMenu,{'aria-label':'关闭账号列表'})]),
      finder,rail,btn('rv-sync',[icon('History'),'同步记录'],()=>{state.recordsTab='sync';renderPage()})
    ]);
    box.append(root);
    root.append(picker,stage);
    root.onkeydown=e=>{if (e.key==='Escape' && root.classList.contains('rv-choose')){closeMenu();switcher.focus()}};
    if (!current) {stage.append(node('div','rv-empty','暂无发布账号或历史记录'),btn('rv-sync','同步记录',()=>{state.recordsTab='sync';renderPage()}));return}
    function choose(a) {
      if (current!==a) {
        const alerts=view.bucket==='attention';
        reset();view.expanded=false;
        if(alerts && a.alerts.length)view.bucket='attention';
      }
      current=a;view.scope=a.key;view.find='';finder.querySelector('input').value='';
      closeMenu();drawRail();drawStage();
      rail.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
    }
    function drawRail() {
      const groups=new Map();
      const matches=items.filter(a=>a.search.includes(normalize(view.find)));
      const known=asList(state.settings?.groups);
      for(const name of known) groups.set(name,[]);
      for(const a of matches) for(const name of new Set(a.groups)) {
        if(!groups.has(name)) groups.set(name,[]);
        groups.get(name).push(a);
      }
      const pos=rail.scrollTop;
      rail.replaceChildren();
      for(const [name,group] of groups) {
        if(!group.length) continue;
        const open=!view.folded.has(name);
        rail.append(btn('rv-group',[icon(open?'ChevronDown':'ChevronRight',14),node('b','',name),node('small','',String(group.length))],()=>{
          if(open)view.folded.add(name);else view.folded.delete(name);drawRail();
        },{'aria-expanded':String(open),title:name}));
        if(open) for(const a of group) {
          const suffix=a.caption===a.name?'':a.caption.split(' · ').at(-1);
          rail.append(btn('rv-account',[badge(a,false),node('span','rv-name',[node('b','',a.name),
            node('small','',a.site+(suffix?' · '+suffix:''))]),node('span','rv-total',view.bucket==='attention'?'异常 '+a.alerts.length:a.rows.length+' 条')],
            ()=>choose(a),{'data-account':a.historical?'history-'+items.indexOf(a):a.id,'aria-pressed':String(a===current),
              title:[a.caption,a.site,...a.groups].join(' · ')}));
        }
      }
      if(!matches.length)rail.append(node('p','rv-none','没有匹配的账号'));
      rail.scrollTop=pos;
    }

    let tabs, filtered;
    function drawStage() {
      const search = query('title','搜索发布标题','搜标题或期数',state.recordQuery||'',value=>{
        state.recordQuery=value; state.recPage=1; drawFeed();
      });
      const kind = el('select',{'aria-label':'发布类型','data-field':'kind',onchange:e=>{
        state.recordKind=e.target.value; state.recPage=1; drawFeed();
      }},['','图片','视频','文章','内容'].map(k=>el('option',{value:k,selected:k===state.recordKind},k||'全部类型')));
      const date = (field,name)=>el('input',{type:'date','data-field':field,title:name,'aria-label':name,value:state[field]||'',
        onchange:e=>{state[field]=e.target.value;state.recPage=1;drawFeed()}});
      const extra=node('div','rv-extra',[kind,'记录日期',date('recFrom','开始日期'),'至',date('recTo','结束日期')]);
      const more=btn('rv-more',[icon('SlidersHorizontal'),'筛选'],()=>{
        view.expanded=!view.expanded;extra.hidden=!view.expanded;more.setAttribute('aria-expanded',String(view.expanded));
      },{'aria-expanded':String(view.expanded)});
      extra.hidden=!view.expanded;
      tabs=el('div',{class:'rv-tabs',role:'group','aria-label':'当前账号的记录状态'});
      filtered=node('div','rv-filtered');
      const profile=node('div','rv-profile',[
        node('div','rv-pair',[node('h2','',current.caption),node('span','rv-site',[platIco(current.account.platform),current.site])]),
        node('div','rv-description',current.groups.join(' / ')+' · 共 '+current.rows.length+' 条发布记录')
      ]);
      const head=node('div','rv-head',[badge(current,true),profile,switcher,node('div','rv-tools',[search,more])]);
      stage.replaceChildren(node('div','rv-panel',[head,extra,tabs,filtered]),feed);
      drawFeed();
    }
    function card(row) {
      const { key,label,note }=row.display;
      const media=asList(row.draft.media);
      const form=row.kind==='图片'?'图文'+(media.length?' · '+media.length+' 张':''):row.kind;
      const mark={done:'CircleCheck',wait:'Clock3',check:'CircleHelp',stopped:'CircleX',other:'Info'}[key];
      const glyph={视频:'Video',文章:'FileText'}[row.kind]||'Images';
      const title=node('h3','',String(row.title));
      title.title=row.file && row.file!==row.title?row.title+' · '+row.file:row.title;
      const open=()=>showGroupRecord({rows:[row],owner:current,scope:row.scope});
      const action=key==='check'?'如何核实':key==='stopped'?'查看原因':'查看回执';
      const posted=el('time',{title:row.stamp},row.stamp.slice(11,16)||'—');
      const tag=node('span','rv-status',[icon(mark,14),String(label)]);
      return el('article',{'data-task-id':row.task.id,'data-state':key,onclick:open},[
        posted,node('div','rv-post',[title,node('div','rv-sub',[icon(glyph,14),form])]),
        node('div','rv-result',[tag,note?node('span','rv-note',note):null]),
        btn('open',[action,icon('ChevronRight',15)],e=>{e.stopPropagation();open()},{'aria-label':'详情', title:action+' · '+row.title})
      ]);
    }
    function drawFeed() {
      const q=titleKey(state.recordQuery), kind=state.recordKind||'',lo=state.recFrom||'',hi=state.recTo||'';
      const invalid=lo && hi && lo>hi;
      const criteria=current.rows.filter(r=>{
        const day=r.stamp.slice(0,10);
        return !invalid && (!q || titleKey(r.title).includes(q) || titleKey(r.file).includes(q))
          && (!kind || r.kind===kind) && (!(lo||hi) || (day!=='—' && (!lo || day>=lo) && (!hi || day<=hi)));
      });
      const counts={all:criteria.length}, dates=new Map();
      for(const r of criteria) counts[r.display.key]=(counts[r.display.key]||0)+1;
      const alerts=view.bucket==='attention';
      const rows=criteria.filter(r=>alerts?r.display.attention:view.bucket==='all'||r.display.key===view.bucket);
      for(const r of rows) {
        const day=r.stamp.slice(0,10);
        dates.set(day,(dates.get(day)||0)+1);
      }
      tabs.replaceChildren();
      for (const [k,label] of Object.entries(sections)) {
        if(k==='other' && !counts[k] && view.bucket!==k)continue;
        tabs.append(btn('',[label,node('b','',String(counts[k]||0))],()=>{
          state.recPage=1;view.bucket=k;if(alerts)drawRail();drawFeed();
          tabs.querySelector('[aria-pressed=true]').focus({preventScroll:true});
        },{'data-key':k,'aria-pressed':String(view.bucket===k)}));
      }
      const clear=()=>{reset();if(alerts)drawRail();drawStage()};
      filtered.hidden=!(q||kind||lo||hi||view.bucket!=='all');
      filtered.replaceChildren(el('span',{'aria-live':'polite'},[alerts?'仅看异常':'',kind,lo||hi?(lo||'不限')+' 至 '+(hi||'不限'):'',rows.length+' 条结果'].filter(Boolean).join(' · ')),btn('','重置筛选',clear));
      const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));
      const page=state.recPage=Math.min(pages,Math.max(1,state.recPage||1));
      feed.replaceChildren();
      if(!rows.length)feed.append(node('div','rv-empty',[icon('History',32),
        node('strong','',invalid?'结束日期不能早于开始日期':current.rows.length?'当前账号没有符合筛选条件的记录':'这个账号还没有发布记录'),
        !filtered.hidden?btn('','重置筛选',clear):null]));
      let lastDay='';
      for (const row of rows.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE)) {
        const day=row.stamp.slice(0,10);
        if(day!==lastDay) {
          lastDay=day;
          feed.append(node('div','rv-day',[node('b','',day==='—'?'时间未记录':day.replace(/^(\d+)-(\d+)-(\d+)$/,'$1 年 $2 月 $3 日')),
            node('span','',dates.get(day)+' 条')]));
        }
        feed.append(card(row));
      }
      if(pages>1) {
        const turn=n=>{state.recPage=n;drawFeed()};
        feed.append(node('div','rv-pager',[
          btn('','上一页',()=>turn(page-1),{disabled:page===1}),
          node('span','',page+' / '+pages+' 页 · 共 '+rows.length+' 条'),
          btn('','下一页',()=>turn(page+1),{disabled:page===pages})]));
      }
      feed.scrollTop=0;
    }
    drawRail();drawStage();
    if(reveal)rail.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
    else {rail.scrollTop=view.rail;feed.scrollTop=view.top}
    if(target && intent.taskId) {
      const article=[...feed.querySelectorAll('article')].find(n=>n.dataset.taskId===String(intent.taskId));
      if(article) {
        article.classList.add('rv-highlight');
        article.scrollIntoView({block:'center'});
      }
    }
    if(view.focus) {
      const [name,start,end]=view.focus;
      const input=root.querySelector('[data-field="'+name+'"]');
      input?.focus({preventScroll:true});
      if(input?.type==='search' && start!=null)input.setSelectionRange(start,end);
    }
  }
  window.RecordPage = {render,remember,pickRow,attentionCount};
})();
