/* 侧栏和发布页共用 groups.* / accounts.groups。默认列表只展示未分组账号。 */
(() => {
  const key = 'faleme.rail.collapsed.v1';
  const fallback = '默认列表';
  const folded = new Set();
  try {
    const names = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(names)) names.forEach(n => folded.add(n));
  } catch {}
  function collapse(name, yes) {
    if (yes) folded.add(name); else folded.delete(name);
    try { localStorage.setItem(key, JSON.stringify([...folded])); } catch {}
  }
  const memberships = a => Array.isArray(a.groups) ? a.groups : [];
  let saving = false;
  window.createAccountLists = function({ state, el, glyph, rpc, modal, toast, renderPage, listed, row, platform, logo, onChange }) {
    const names = [...new Set([...(state.settings?.groups || []), ...state.accounts.flatMap(memberships)])].filter(Boolean);
    const lists = el('div',{class:'rail-list'});
    // 预留列表标题高度，在常用尺寸下优先完整展示十个账号。
    lists.style.setProperty('--fl-space', (3.2*(names.length+1))+'px');
    const sections = [];
    const defaultLabel = names.includes(fallback) ? '未分组' : fallback;
    const labelOf = name => name || defaultLabel;
    const isMember = (a,name) => name ? memberships(a).includes(name) : !memberships(a).length;
    const checked = () => listed.filter(a => state.railSel[a.id]);
    const error = text => { throw new Error(text); };
    const current = async () => {
      const snapshot = await rpc('groups.list');
      if (!Array.isArray(snapshot?.groups) || !Array.isArray(snapshot?.names)) error('列表读取失败，请重新打开后再试');
      return snapshot;
    };
    function sync(snapshot) {
      state.groups = {...snapshot, loaded:true};
      state.settings.groups = snapshot.names.slice();
      for (const a of state.accounts) {
        a.groups = snapshot.groups.filter(g => g.accounts.includes(a.id)).map(g => g.name);
      }
      state.railSel = {};
      state.railPicking=false;
      if (state.active === 'panel') renderPage();
    }
    function validate(value, old, snapshot) {
      const name = value.trim();
      if (!name || name.length > 20) error('请输入 1 至 20 个字符的列表名称');
      if (name !== old && (name === fallback || name === defaultLabel || snapshot.names.includes(name))) error('列表名称已存在，请换一个名称');
      if (old && !snapshot.names.includes(old)) error('列表已变更，请重新打开');
      return name;
    }
    // 只提交发生变化的账号，保存前读取最新分组，避免覆盖无关列表。
    function submit(box, operation) {
      return async () => {
        if (saving) return true;
        const feedback = box.querySelector('.fl-error');
        feedback.textContent = '';
        saving = true;
        const buttons = [...document.querySelectorAll('#modalFoot button, #modalClose, .fl-dialog button')];
        buttons.forEach(b => b.disabled = true);
        let changed = false, completed = 0;
        try {
          const snapshot = await current();
          const write = async (method,params) => {
            changed = true;
            const result = await rpc(method,params);
            if (method === 'accounts.groups') completed++;
            return result;
          };
          const message = await operation(snapshot, write);
          sync(await current());
          toast(message);
          return !box.isConnected;
        } catch (e) {
          let message = e.message || '保存失败';
          if (changed) {
            try { sync(await current()); } catch {}
            message = (completed ? '已更新 '+completed+' 个账号。' : '') + message + '，请核对列表后重试';
            toast(message);
            if (!completed && box.isConnected) {
              feedback.textContent=message;
              return true;
            }
            return !box.isConnected;
          }
          feedback.textContent = message;
          return true;
        } finally {
          saving = false;
          buttons.forEach(b => b.disabled = false);
        }
      };
    }
    const warning = () => el('div',{class:'fl-error',role:'alert'});
    const groupsOf = (snapshot,id) => snapshot.groups.filter(g=>g.accounts.includes(id)).map(g=>g.name);
    function remove(name,back) {
      const box = el('div',{class:'fl-dialog'},[
        el('strong',{},'确定删除「'+name+'」？'),
        el('p',{},'账号和登录状态会保留。仅属于这个列表的账号将回到默认列表。'),
        warning()
      ]);
      modal('删除列表',box,[{label:'取消',onClick:()=>{back();return true}},{label:'删除列表',primary:true,onClick:submit(box,async(snapshot,write)=>{
        if (!snapshot.names.includes(name)) error('列表已变更，请重新打开');
        await write('groups.remove',{name});
        collapse(name,false);
        return '列表已删除，账号已保留';
      })}]);
      box.classList.add('fl-delete');
    }
    function edit(old='', initial=[]) {
      const chosen = new Set(old ? listed.filter(a=>isMember(a,old)).map(a=>a.id) : initial.map(a=>a.id));
      const original = new Set(chosen);
      const name = el('input',{class:'fl-name',value:old,maxlength:20,placeholder:'例如，个人品牌、商业账号','aria-label':'列表名称'});
      const summary = el('span',{class:'fl-summary'});
      const search = el('input',{class:'fl-query',type:'search',placeholder:'搜索账号或平台','aria-label':'筛选列表成员',oninput:update});
      const all = el('input',{type:'checkbox',onchange:()=>{
        for (const item of items) if (!item.node.hidden) {
          if (all.checked) chosen.add(item.id); else chosen.delete(item.id);
        }
        update();
      }});
      const empty = el('p',{class:'fl-empty'},listed.length?'没有匹配的账号':'登录账号后即可加入列表');
      const items = listed.map(a=>{
        const tick = el('input',{type:'checkbox',onchange:()=>{
          if (tick.checked) chosen.add(a.id); else chosen.delete(a.id);
          update();
        }});
        const node = el('label',{class:'fl-option'},[tick,logo(a.platform),el('span',{class:'fl-person'},a.name),el('span',{class:'fl-platform'},platform(a))]);
        return {id:a.id,node,tick,text:[a.name,platform(a)].join(' ').toLowerCase()};
      });
      function update() {
        const q = search.value.trim().toLowerCase();
        let total=0, n=0;
        for (const item of items) {
          item.node.hidden = !item.text.includes(q);
          item.tick.checked = chosen.has(item.id);
          if (!item.node.hidden) {total++; if (item.tick.checked) n++;}
        }
        summary.textContent = '已选 '+chosen.size+' 个账号';
        all.disabled = total===0;
        all.checked = total>0 && n===total;
        all.indeterminate = n>0 && n<total;
        empty.hidden = total>0;
      }
      update();
      const box = el('div',{class:'fl-dialog'},[
        el('label',{class:'fl-label'},['列表名称',name]),
        el('div',{class:'fl-label'},['列表成员',summary]),
        search,
        el('div',{class:'fl-members'},[
          el('label',{class:'fl-all'},[all,'全选当前结果']),...items.map(i=>i.node),empty
        ]),
        el('p',{},'同一账号可加入多个列表。移除最后一个列表后，账号会回到默认列表。'),
        warning(),
        old ? el('button',{class:'fl-remove',onclick:()=>remove(old,show)},[glyph('Trash2',14),'删除列表']) : null
      ]);
      name.addEventListener('keydown',e=>{
        if(e.key==='Enter'&&!e.isComposing&&!saving){e.preventDefault();document.querySelector('#modalFoot button:last-child').click()}
      });
      function show(){
      modal(old?'编辑列表':'新建列表',box,[{label:'取消'},{label:old?'保存':'创建列表',primary:true,onClick:submit(box,async(snapshot,write)=>{
        const next = validate(name.value,old,snapshot);
        if (!old) await write('groups.add',{names:[next]});
        else if (old!==next) await write('groups.rename',{from:old,to:next});
        for (const a of listed) {
          const want = chosen.has(a.id);
          if (old ? want===original.has(a.id) : !want) continue;
          const rest = groupsOf(snapshot,a.id).filter(n=>n!==old);
          await write('accounts.groups',{id:a.id,groups:want?[...rest,next]:rest});
        }
        collapse(old||next,false);
        collapse(next,false);
        state.railQuery='';
        return old?'列表已更新':'已创建「'+next+'」';
      })}]);
      name.focus();
      }
      show();
    }
    function move(accounts) {
      if (!accounts.length) return;
      const target = el('select',{class:'fl-target','aria-label':'目标列表'},[
        el('option',{value:'?',disabled:true,selected:true},'选择目标列表'),
        ...[...names,''].map((n,i)=>el('option',{value:i},labelOf(n))),
        el('option',{value:'+'},'＋ 新建列表')
      ]);
      const name = el('input',{class:'fl-name',maxlength:20,placeholder:'输入新列表名称',hidden:true,'aria-label':'新列表名称'});
      target.onchange=()=>{name.hidden=target.value!=='+';if (!name.hidden) name.focus();};
      const who = accounts.length===1 ? accounts[0].name+' · '+platform(accounts[0]) : '已选 '+accounts.length+' 个账号';
      const box = el('div',{class:'fl-dialog'},[
        el('strong',{},who),
        accounts.length>1?el('div',{class:'ux-move-review'},accounts.map(a=>el('div',{},platform(a)+' · '+a.name))):null,
        target,name,
        el('p',{},'移动后只保留目标列表。如需同时加入多个列表，请用列表旁的「编辑列表」。'),warning()
      ]);
      modal('移至列表',box,[{label:'取消'},{label:'移动',primary:true,onClick:submit(box,async(snapshot,write)=>{
        const value = target.value;
        if (value==='?') error('请选择目标列表');
        const next = value==='+'?validate(name.value,'',snapshot):[...names,''][Number(value)];
        if (value==='+') await write('groups.add',{names:[next]});
        else if (next && !snapshot.names.includes(next)) error('目标列表已变更，请重新打开');
        for (const a of accounts) {
          const previous = groupsOf(snapshot,a.id);
          if (previous.length===Number(!!next) && (!next||previous.includes(next))) continue;
          await write('accounts.groups',{id:a.id,groups:next?[next]:[]});
        }
        collapse(next,false);
        state.railQuery='';
        return '已移至「'+labelOf(next)+'」';
      })}]);
      if (!names.length) {target.value='+';target.onchange();}
    }
    for (const name of [...names,'']) {
      const records = listed.filter(a=>isMember(a,name));
      const count = el('span',{class:'fl-count'});
      const title = el('button',{class:'fl-toggle',title:labelOf(name),onclick:()=>{
        if (state.railQuery?.trim()) section.searchClosed = !section.searchClosed;
        else collapse(name,!folded.has(name));
        onChange(false);
      }},[glyph('ChevronRight',14),el('span',{class:'fl-title'},labelOf(name)),count]);
      const check = el('input',{class:'fl-check',type:'checkbox','aria-label':'全选'+labelOf(name),title:'全选本列表',onchange:()=>{
        if (check.checked) {
          if (state.railQuery?.trim()) section.searchClosed=false;
          else collapse(name,false);
        }
        for (const a of section.matches) {
          if (check.checked) state.railSel[a.id]=true; else delete state.railSel[a.id];
        }
        onChange(false);
      }});
      const head = el('div',{class:'fl-head'},[title,check,
        name ? el('button',{class:'fl-edit',title:'编辑列表','aria-label':'编辑列表 '+name,onclick:()=>edit(name)},glyph('SquarePen',15)) : null]);
      const rows = records.map(a=>row(a,()=>move([a])));
      const empty = el('div',{class:'fl-empty'},name?'暂无账号':'暂无未分组账号');
      const node = el('section',{class:'fl-section'},[head,...rows,empty]);
      const section = {name,records,rows,empty,node,check,title,count,matches:[]};
      sections.push(section);
      lists.append(node);
    }
    function filter(matches, reveal) {
      const ids = new Set(matches.map(a=>a.id));
      const searching = !!state.railQuery?.trim();
      const visible = new Set();
      for (const s of sections) {
        s.matches = s.records.filter(a=>ids.has(a.id));
        const n = s.matches.length;
        s.node.hidden = searching && !n;
        s.count.textContent = String(n);
        if (reveal) s.searchClosed=false;
        const open = searching ? !s.searchClosed : !folded.has(s.name);
        s.title.setAttribute('aria-expanded',String(open));
        s.empty.hidden = !!n || !open;
        s.rows.forEach((r,i)=>{
          r.hidden = !open || !ids.has(s.records[i].id);
          if (!r.hidden) visible.add(s.records[i].id);
        });
        s.check.disabled = !n;
      }
      return visible;
    }
    function update() {
      for (const s of sections) {
        const n = s.matches.filter(a=>state.railSel[a.id]).length;
        s.check.checked = n>0 && n===s.matches.length;
        s.check.indeterminate = n>0 && n<s.matches.length;
      }
    }
    return {lists,filter,update,create:()=>edit('',checked()),move:()=>move(checked())};
  };
})();
