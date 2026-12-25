/* Presentation only. The original editors own every input, preflight and submit handler. */
(() => {
  'use strict';
  const pages = new Set(['pub-video','pub-image','pub-article','records','drafts','calendar']);
  const views = {drafts:0, calendar:0};
  let filtersOpen=false;
  const make = (tag, cls, text) => {
    const n = document.createElement(tag);
    n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const icon = (name, size=17) => {
    const n = make('span','hbp-ic');
    n.setAttribute('aria-hidden','true');
    n.innerHTML = window.hbIcon?.(name,size) || '';
    return n;
  };
  function keyable(el,label) {
    if (!el) return;
    el.tabIndex = 0;
    el.setAttribute('role','button');
    el.setAttribute('aria-label',label);
    el.addEventListener('keydown',e => {
      if (e.target === el && ['Enter',' '].includes(e.key)) { e.preventDefault(); el.click(); }
    });
  }
  function section(label, glyph, cls='') {
    const t = make('h3','hbp-section '+cls,label);
    t.prepend(icon(glyph,18));
    return t;
  }
  function switcher(root,route,parent,items) {
    const group = make('div','hbp-view');
    group.setAttribute('role','group');
    group.setAttribute('aria-label','视图切换');
    const draw = () => {
      root.classList.toggle('hbp-rows',!!views[route]);
      [...group.children].forEach((el,i) => el.setAttribute('aria-pressed',String(i===views[route])));
    };
    items.forEach(([name,glyph],i) => {
      const b = make('button','',name);
      b.type='button'; b.prepend(icon(glyph,16));
      b.onclick = () => { views[route]=i; draw(); };
      group.append(b);
    });
    parent.append(group);
    draw();
  }
  function composer(root,route) {
    const isVideo = route === 'pub-video', isImage = route === 'pub-image';
    const one = s => root.querySelector(s);
    const head = make('header','hbp-top');
    const title = make('h2','',isVideo?'视频发布':isImage?'图文发布':'文章发布');
    head.append(title);
    const pub = window.DY?.state?.pub?.[route];
    const flag = make('span','hbp-flag',pub?.draftId?'编辑草稿':'手动编辑');
    flag.prepend(icon('PenLine',14)); head.append(flag);
    const acts = one('.pub-head-acts');
    if (acts) {
      const batch = [...acts.querySelectorAll('.btn-primary')];
      if (batch.length) {
        const block = make('div','hbp-batch');
        block.append(section('另选稿件批量发布','Files'),...batch);
        one('.pub-head').after(block);
      }
      head.append(acts);
    }
    root.prepend(head);
    const bar = one('.rf-bar');
    if (bar) {
      head.after(bar);
      bar.querySelector('button')?.prepend(icon('ListChecks'));
    }
    const side = one('.pub-side-h');
    if (side) side.prepend(icon('UsersRound'));
    root.querySelectorAll('button.pub-acc-row[title]').forEach(row => {
      const platform = row.title.split(' · ')[0];
      const name = row.children[1];
      if(name && platform) name.append(make('small','hbp-platform',platform));
    });
    root.querySelectorAll('.pub-plats-grid .plat-tile[title]').forEach(tile => {
      tile.append(make('span','hbp-site',tile.title));
    });
    const empty = one('.pub-acc-ico');
    if (empty) empty.replaceChildren(icon('UserRoundPlus',26));
    one('.pub-foot .btn')?.prepend(icon('FilePenLine',16));
    if (isVideo) {
      const main = one('.pub-main');
      if (!main) return;
      const fields = one('.pub-main textarea')?.parentElement;
      const pool = one('.vpool');
      const cover = one('.vcover');
      const modes = one('.vmodes');
      if (fields && pool && cover && modes) {
        const wrap = make('div','hbp-assets');
        pool.before(wrap); wrap.append(pool,cover);
        wrap.after(fields,modes);
        fields.classList.add('hbp-fields');
        fields.prepend(section('稿件信息','FileText'));
        const inputs = fields.querySelectorAll(':scope > input,:scope > textarea');
        inputs.forEach((v,i) => {
          const label = make('label','hbp-field',['视频标题','视频描述','话题'][i]);
          v.before(label); label.append(v);
        });
        const at = fields.querySelector('[type="datetime-local"]');
        if (at) { at.parentElement.classList.add('hbp-time'); at.setAttribute('aria-label','首次排期'); }
        const media = pool.querySelector('.vpool-h b');
        if(media) media.textContent = '视频素材 · '+(pub?.media?.length||0);
        const upload = pool.querySelector('.vpool-arrow');
        if (upload) upload.replaceChildren(icon('Upload',24));
        keyable(one('.vpool-drop'),'选择本地视频');
        pool.querySelectorAll('.vpool-x').forEach(b => b.setAttribute('aria-label','移除 '+b.previousElementSibling.textContent));
        modes.querySelectorAll('.vmode').forEach(n => {
          keyable(n,n.querySelector('.vmode-t').textContent);
          n.setAttribute('aria-pressed',String(n.classList.contains('on')));
        });
      }
    } else if (isImage) {
      const hero = one('.page-center');
      if (hero) {
        one('.hero-tit').textContent='把图片拖到这里';
        one('.hero-sub').textContent='也可以从本机选择图片，再核对内容和分发账号。';
        hero.prepend(icon('Images',36));
      }
      const caption = one('.pw-side-h');
      if (caption) caption.prepend(icon('SlidersHorizontal'));
      const gallery = one('.pw-rows');
      if (gallery) {
        gallery.querySelectorAll('.pw-thumb').forEach((t,i) => { t.dataset.hbpNo=String(i+1); });
        gallery.querySelectorAll('.pw-add').forEach(b => b.setAttribute('aria-label','为稿件添加账号'));
        const selected = make('div','hbp-summary');
        selected.append(icon('Images'),make('b','',(pub?.media?.length||0)+' 张图片'),make('span','', '通用分发已选 '+(pub?.accountIds?.length||0)+' 个账号'));
        one('.pw-foot')?.prepend(selected);
      }
    } else {
      const heading = one('.pub-head h2');
      if(heading) heading.textContent='文章填稿与批量发布';
      const tools = ['Undo2','Redo2','Bold','Italic','Underline','Strikethrough','List','Quote','Link','Image','Eye'];
      root.querySelectorAll('.art-tool').forEach((button,i) => {
        if(!tools[i]||!window.hbIcon) return;
        const mark = icon(tools[i],16);
        if(!mark.firstElementChild) return;
        button.setAttribute('aria-label',button.title);
        button.replaceChildren(mark);
      });
    }
  }
  function records(root) {
    const head = root.querySelector('.rec-page');
    if (!head) return;
    head.classList.add('hbp-top');
    head.prepend(make('h2','','发布记录'));
    const table = root.querySelector('.rec-tbl');
    if(!table) return;
    const cols = [...table.tHead.rows[0].cells].map(c=>c.textContent);
    const rows = [...table.tBodies[0].rows].filter(tr=>tr.cells.length===8);
    const states = new Set();
    const split = tr => tr.cells[6].textContent.split(' / ').map(s=>s.replace(/\s+\d+$/,''));
    for(const tr of rows) {
      [...tr.cells].forEach((c,i) => { c.dataset.hbpLabel=cols[i]; c.title=c.textContent; });
      const status = tr.cells[6].querySelector('.tag');
      const text = tr.cells[6].textContent;
      if (status && /待核|待人工|未知|核对|审核中|待.*确认/.test(text)) status.classList.add('hbp-review');
      split(tr).forEach(s=>states.add(s));
    }
    const empty = table.querySelector('.empty-box');
    if (empty) empty.prepend(icon('ClipboardList',32));
    const filters = root.querySelector('.filters');
    filters?.querySelector('.select')?.setAttribute('aria-label','发布类型');
    if(!rows.length||!filters) return;
    const strip = make('div','hbp-rstrip');
    const summary = make('span','');
    summary.setAttribute('aria-live','polite');
    const select = make('select','select');
    select.setAttribute('aria-label','按本页状态筛选');
    select.append(new Option('本页全部状态',''));
    states.forEach(s => select.append(new Option(s,s)));
    function draw() {
      let n=0;
      rows.forEach(tr=>{
        tr.hidden=!!select.value&&!split(tr).includes(select.value);
        if(!tr.hidden) n++;
      });
      summary.textContent = '本页显示 '+n+' / '+rows.length+' 条';
    }
    select.onchange=draw;
    strip.append(select,summary,make('span','hbp-tip','打开详情，核对各账号回执'));
    filters.after(strip); draw();
  }
  function calendar(root,head) {
    const bar = root.querySelector('.page-acts');
    const grid = root.querySelector('.cal-grid');
    if(!grid||!bar) return;
    const filters=root.querySelector('.filters');
    if(filters){
      const details=make('details','calendar-filters');
      const summary=make('summary','', '筛选分组、账号和状态');
      summary.prepend(icon('ListFilter',15));
      details.append(summary);
      details.open=filtersOpen;
      details.ontoggle=()=>{if(details.isConnected) filtersOpen=details.open};
      filters.before(details);
      details.append(filters);
    }
    const note = head.querySelector('.sub');
    if(note) note.textContent='点日期查看当天任务，用 ＋ 新增排期。拖动任务可改期，多平台任务整组移动。';
    const month = bar.querySelector('div')?.textContent || '';
    const tool = make('div','hbp-calendarbar');
    tool.append(bar);
    switcher(root,'calendar',tool,[['月历','CalendarDays'],['列表','List']]);
    grid.before(tool);
    grid.querySelectorAll('.cal-cell').forEach(cell=>{
      const day = cell.querySelector('.cal-num');
      const date = month+' '+day.textContent+' 日';
      keyable(day,'查看 '+date+' 排期');
      cell.querySelector('.cal-add')?.setAttribute('aria-label',date+' 新增排期');
      cell.querySelectorAll('.cal-chip,.cal-more').forEach(n => keyable(n,date+' '+n.textContent));
      if (!cell.querySelector('.cal-chip,.cal-warn,.cal-skip')) cell.append(make('span','hbp-vacant','无排期'));
    });
    root.querySelectorAll('.stat-card').forEach((n,i)=>{
      n.prepend(icon(['CalendarCheck','CalendarRange','Clock3'][i],19));
      const label = n.querySelector('.stat-l');
      if(i===0) label.textContent='今日任务';
      if(i===1) label.textContent='今日及未来 7 天';
      if(i===2) label.textContent='全部待发';
      const hint = n.querySelector('.stat-h');
      if(hint) hint.title=hint.textContent;
    });
  }
  window.hbPublish = route => {
    const root=document.getElementById('content');
    if(!root) return;
    const active=pages.has(route);
    root.classList.toggle('hb-pub',active);
    if(!active) {root.classList.remove('hbp-rows'); return;}
    if(root.querySelector('.hbp-top')) return;
    root.classList.remove('hbp-rows');
    if(route.startsWith('pub-')) composer(root,route);
    else if(route==='records') records(root);
    else {
      const head=root.querySelector('.page-head');
      if(!head) return;
      head.classList.add('hbp-top');
      if(route==='drafts') {
        const acts=head.querySelector('.page-acts');
        if(acts) {
          head.after(acts);
          switcher(root,'drafts',head,[['卡片','LayoutGrid'],['列表','List']]);
        }
      } else calendar(root,head);
    }
  };
})();

