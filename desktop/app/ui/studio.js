const PLAT_NAME = { demo: "本地演练", xhs: "小红书", douyin: "抖音", gzh: "公众号" };
/* 发了么 —— 发布日历 / 公众号·图文编辑器 / 视频生成（分镜）
 * 单独一个文件，避免改动 app.js 主体。
 * 依赖 app.js 里的全局：state、el、rpc、toast、openTab、renderPage、refresh、modal、closeModal、fmtTime
 */

// app.js 是 IIFE，只把这几个能力挂在 window.DY 上；这里按调用时取，避免加载顺序问题
function dy() {
  const D = window.DY || {};
  return {
    state: D.state || {},
    el: D.el,
    rpc: D.rpc,
    toast: D.toast || (() => {}),
    openTab: D.openTab,
    goTo: D.goTo,
    renderPage: D.renderPage,
    refresh: D.refresh || (async () => {}),
    modal: D.modal,
    closeModal: D.closeModal || (() => {}),
    fmtTime: D.fmtTime || ((s) => String(s || '')),
    fmt: D.fmt,
    esc: D.esc,
  };
}

// ---------------- 发布日历（按月，真实排期） ----------------
async function loadOnboarding() {}
function pageOnboarding() {}
function onboardBanner() { return null; }
function calendarTitle(t,draft) {
  return t.release?.form?.title || t.title || draft?.title || '(内容已删除)';
}
function canMoveCalendarTask(t) {
  return t?.status==='pending'&&!t.release&&!t.articleEmbed&&!t.startedAt&&!t.finishedAt&&!t.results?.length;
}
function calendarStatus(t) {
  if(t.release)return window.ReleaseUI?.phases?.[t.release.phase]||'回执待核实';
  const states={done:'已完成',failed:'失败',partial:'部分失败',manual:'待人工核实',running:'进行中',pending:'待执行',
    unknown:'结果未知',review:'平台审核中',interrupted:'中断待核实',submitted:'已提交待核实',waiting:'未开始',cancelled:'已取消'};
  if(t.status==='interrupted')return states.interrupted;
  const labels=new Set((t.results||[]).map(r=>{
    if(r.state==='ok'){
      if(t.hbLocalDemo||r.platform==='demo')return '演练完成';
      if(r.platformVerified||r.userVerified||r.verify?.state==='online')return '已核实上线';
      return t.articleEmbed?'历史成功记录':'成功提示待核实';
    }
    if(r.retriedBy)return '已发起重试';
    return ({fail:'失败',paused:'已暂停',skipped:'已跳过'})[r.state]||states[r.state]||'待核实';
  }));
  return labels.size?[...labels].join(' / '):states[t.status]||'待核实';
}
function calendarFilter(state) {
  const cf=state.calFilter||{},ids=new Set(cf.accounts||[]),groups=new Set(cf.groups||[]);
  const enabled=ids.size||groups.size;
  if(groups.size)for(const a of state.accounts||[])if(a.groups?.some(g=>groups.has(g)))ids.add(a.id);
  return t=>(!cf.onlyPending||canMoveCalendarTask(t))&&(!enabled||t.accountIds?.some(id=>ids.has(id)));
}
function pageCalendarV2(box) {
  const { state, el, toast, openTab, renderPage, modal, closeModal, rpc, refresh, fmtTime } = dy();
  const now = new Date();
  const year = state.calYear || now.getFullYear();
  const month = state.calMonth == null ? now.getMonth() : state.calMonth;
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const pad = first.getDay();
  // 日历筛选：按账号 / 按分组 / 只看待发
  const cf = state.calFilter = state.calFilter || { accounts: [], groups: [], onlyPending: false };
  const hasFilter = !!(cf.accounts?.length||cf.groups?.length||cf.onlyPending);
  const matchFilter = calendarFilter(state);
  const byDay = {};
  (state.tasks || []).forEach((t) => {
    if (!matchFilter(t)) return;
    const at = t.scheduledAt || t.createdAt;
    if (!at) return;
    const d = new Date(at);
    if (d.getFullYear() === year && d.getMonth() === month) {
      const k = d.getDate();
      if (!byDay[k]) byDay[k] = [];
      byDay[k].push(t);
    }
  });
  const toggleIn = function (arr, v) { const k = arr.indexOf(v); if (k >= 0) arr.splice(k, 1); else arr.push(v); };
  const groupChips = (state.groups && state.groups.names ? state.groups.names : []).map(function (g) {
    return el('button', {
      class: 'chip' + ((cf.groups || []).indexOf(g) >= 0 ? ' on' : ''),
      onclick: function () { toggleIn(state.calFilter.groups, g); renderPage(); },
    }, '组·' + g);
  });
  const accChips = (state.accounts || []).map(function (a) {
    return el('button', {
      class: 'chip' + ((cf.accounts || []).indexOf(a.id) >= 0 ? ' on' : ''),
      onclick: function () { toggleIn(state.calFilter.accounts, a.id); renderPage(); },
    }, ((window.DY.PLATFORMS?.[a.platform]?.name||({wechat:'微信公众号',sph:'视频号',baijiahao:'百家号',toutiao:'头条号',zhihu:'知乎',om:'企鹅号',sohu:'搜狐号',weibo:'微博'})[a.platform]||PLAT_NAME[a.platform]||a.platform)+' · '+a.name));
  });
  const filterBar = el('div', { class: 'filters', style: 'margin-bottom:10px;flex-wrap:wrap;row-gap:6px' }, [el('span', { class: 'small', style: 'color:#5c6360' }, '筛选')].concat(groupChips, accChips, [
    el('label', { class: 'inline-check', style: 'margin-left:auto' }, [
      el('input', { type: 'checkbox', checked: !!cf.onlyPending, onchange: function (e) { state.calFilter.onlyPending = e.target.checked; renderPage(); } }),
      '只看待发',
    ]),
  ], hasFilter ? [el('button', { class: 'btn btn-sm', onclick: function () { state.calFilter = { accounts: [], groups: [], onlyPending: false }; renderPage(); } }, '清空筛选')] : []));

  const shift = (delta) => {
    let m = month + delta;
    let y = year;
    if (m < 0) { m = 11; y -= 1; }
    if (m > 11) { m = 0; y += 1; }
    state.calYear = y;
    state.calMonth = m;
    renderPage();
  };

  async function loadCalSkips(y, m) {
    if (state.calSkipLoading) return;
    state.calSkipLoading = true;
    try {
      const from = new Date(y, m, 1, 0, 0, 0).toISOString();
      const to = new Date(y, m + 1, 0, 23, 59, 59).toISOString();
      const res = await dy().rpc('schedule.skips', { from, to });
      const days = (res && res.days) || {};
      const before = JSON.stringify(state.calSkips || {});
      state.calSkips = days;
      if (before !== JSON.stringify(days) && !state.calSkipPainted) {
        state.calSkipPainted = true;
        dy().renderPage();
        setTimeout(() => { state.calSkipPainted = false; }, 60);
      }
    } catch (e) { state.calSkips = {}; } finally { state.calSkipLoading = false; }
  }
  function loadCalConflicts(y, m) {
    if (state.calConfLoading) return;
    state.calConfLoading = true;
    const { rpc } = dy();
    if (typeof y !== 'number' || typeof m !== 'number') return;
    const from = new Date(y, m, 1).toISOString();
    const to = new Date(y, m + 1, 0, 23, 59, 59).toISOString();
    rpc('schedule.dayConflicts', { from: from, to: to }).then((d) => {
      const days = (d && d.days) || {};
      const prev = JSON.stringify(state.calConflicts || {});
      state.calConflicts = days;
      if (JSON.stringify(days) !== prev && state.active === 'calendar') renderPage();
    }).catch(() => {}).then(() => { state.calConfLoading = false; });
  }
  const pad2 = (n) => (n < 10 ? '0' + n : String(n));
  loadCalConflicts(year, month);
  loadCalSkips(year, month);
  const dayCell = (d) => {
    const list = (byDay[d] || []).slice().sort((a, b) => ((a.scheduledAt || a.createdAt) > (b.scheduledAt || b.createdAt) ? 1 : -1));
    const today = year === now.getFullYear() && month === now.getMonth() && d === now.getDate();
    const cfd = (state.calConflicts || {})[year + '-' + pad2(month + 1) + '-' + pad2(d)];
    const skips = (state.calSkips?.[year+'-'+pad2(month+1)+'-'+pad2(d)]||[]).filter(matchFilter);
    const warnCls = cfd ? ' warn' : '';
    const cell = el('div', { class: 'cal-cell' + (today ? ' today' : '') + warnCls }, [
      el('div', { class: 'cal-day' }, [
        el('span', { class: 'cal-num', title: '看这天的全部排期', onclick: () => calDayList(year, month, d) }, String(d)),
        el('button', {
          class: 'cal-add',
          title: '这天新建一条发布',
          onclick: () => {
            const iso = year + '-' + pad2(month + 1) + '-' + pad2(d) + 'T10:00';
            state.draftForm = { scheduledAt: iso };
            openTab('pub-video');
            toast('已带上日期：' + iso.replace('T', ' '));
          },
        }, '+'),
      ]),
    ]);
    // 拖进来的排期改到这一天
    cell.addEventListener('dragover', (ev) => { ev.preventDefault(); cell.classList.add('drop-on'); });
    cell.addEventListener('dragleave', () => cell.classList.remove('drop-on'));
    cell.addEventListener('drop', async (ev) => {
      ev.preventDefault();
      cell.classList.remove('drop-on');
      const id = ev.dataTransfer.getData('text/plain');
      if (!id) return;
      const t = (state.tasks || []).find((x) => x.id === id);
      if (!canMoveCalendarTask(t)) return;
      const base = t.scheduledAt ? new Date(t.scheduledAt) : new Date();
      const nd = new Date(year, month, d, base.getHours(), base.getMinutes(), 0, 0);
      if(!(nd.getTime()>Date.now()))return toast('请选择未来时间');
      try {
        if (t.multipostOf) {
          const r = await rpc('tasks.rescheduleGroup', { multipostOf: t.multipostOf, at: nd.toISOString() });
          toast('多平台整组挪到 ' + (month + 1) + '月' + d + '日（' + r.count + ' 条，保持原有间隔）');
        } else {
          await rpc('tasks.reschedule', { id, scheduledAt: nd.toISOString() });
          toast('已挪到 ' + (month + 1) + '月' + d + '日');
        }
        await refresh();
        renderPage();
      } catch (e) { toast('挪期失败：' + e.message); }
    });
    list.slice(0, 3).forEach((t) => {
      const dr = (state.drafts || []).find((x) => x.id === t.draftId);
      const cls = t.status === 'done' ? 'ok' : t.status === 'failed' ? 'bad' : t.status === 'running' ? 'run' : '';
      const chip = el('div', {
        class: 'cal-chip ' + cls,
        title: calendarTitle(t,dr)+' · '+calendarStatus(t),
        draggable: canMoveCalendarTask(t)?'true':'false',
        onclick: () => calTaskModal(t, dr),
      }, (t.scheduledAt?fmtLocalShort(t.scheduledAt).slice(-5)+' ':'')+calendarTitle(t,dr));
      if(canMoveCalendarTask(t))chip.addEventListener('dragstart', (ev) => { ev.dataTransfer.setData('text/plain', t.id); ev.dataTransfer.effectAllowed = 'move'; });
      else chip.style.cursor='pointer';
      cell.appendChild(chip);
    });
    if (cfd) cell.appendChild(el('div', { class: 'cal-warn', title: '同一账号这天有多条排期：' + cfd.accounts.map((a) => a.name + '×' + a.count).join('、') }, '⚠ ' + cfd.total + ' 个账号同日多条'));
    if (skips.length) {
      const pset = {};
      skips.forEach((x) => { pset[x.platform] = (pset[x.platform] || 0) + 1; });
      const uniq = Array.from(new Set(skips.map((x) => (x.title || '') + '：' + x.reason)));
      cell.appendChild(el('div', { class: 'cal-skip', title: uniq.join(' / ') }, '✕ 跳过 ' + Object.keys(pset).map((k) => (PLAT_NAME[k] || k) + (pset[k] > 1 ? '×' + pset[k] : '')).join('/')));
    }
    if (list.length > 3) cell.appendChild(el('div', { class: 'cal-more', onclick: () => calDayList(year,month,d) }, '还有 ' + (list.length - 3) + ' 条'));
    return cell;
  };

  const grid = el('div', { class: 'cal-grid' });
  ['日', '一', '二', '三', '四', '五', '六'].forEach((w) => grid.appendChild(el('div', { class: 'cal-wd' }, w)));
  for (let i = 0; i < pad; i += 1) grid.appendChild(el('div', { class: 'cal-blank' }));
  for (let d = 1; d <= days; d += 1) grid.appendChild(dayCell(d));

  let total = 0;
  Object.keys(byDay).forEach((k) => { total += byDay[k].length; });

  // 今天 / 本周 / 待发 快照
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayEnd = dayStart + 86400000;
  const weekEnd = dayStart + 8 * 86400000;
  const all = (state.tasks || []).filter(matchFilter);
  const atOf = (t) => new Date(t.scheduledAt || t.createdAt).getTime();
  const todayList = all.filter((t) => { const v = atOf(t); return v >= dayStart && v < dayEnd; });
  const weekList = all.filter((t) => { const v = atOf(t); return v >= dayStart && v < weekEnd; });
  const pendingList = all.filter(canMoveCalendarTask);
  const nextThree = pendingList.slice().sort((a, b) => atOf(a) - atOf(b)).slice(0, 3);

  const stat = (label, n, hint) => el('div', { class: 'stat-card' }, [
    el('div', { class: 'stat-n' }, String(n)),
    el('div', { class: 'stat-l' }, label),
    hint ? el('div', { class: 'stat-h' }, hint) : null,
  ]);

  box.appendChild(el('div', { class: 'page' }, [
    el('div', { class: 'page-head' }, [
      el('div', {}, [
        el('h2', {}, '发布日历'),
        el('div', { class: 'sub' }, '点某天右上角 + 直接排一条；拖动排期条可以挪日子；点日期数字看当天全部'),
      ]),
      el('div', { class: 'page-acts' }, [
        el('button', { class: 'btn btn-sm btn-primary', onclick: () => openBatchSchedule() }, '批量排期'),
        el('button', { class: 'btn btn-sm', onclick: () => shift(-1) }, '‹ 上月'),
        el('div', { style: 'font-weight:600;min-width:110px;text-align:center' }, year + ' 年 ' + (month + 1) + ' 月'),
        el('button', { class: 'btn btn-sm', onclick: () => shift(1) }, '下月 ›'),
        el('button', { class: 'btn btn-sm', onclick: () => { state.calYear = now.getFullYear(); state.calMonth = now.getMonth(); renderPage(); } }, '回到本月'),
      ]),
    ]),
    el('div', { class: 'stat-row' }, [
      stat('今天要发', todayList.length, todayList.length ? '最近：' + cmpTitle(todayList[0]) : '今天没排期'),
      stat('本周（含今天）', weekList.length, '往后 7 天'),
      stat('待发总数', pendingList.length, nextThree.length ? '下一条：' + cmpTitle(nextThree[0]) : '队列空了'),
    ]),
    el('div', { class: 'card' }, [
      filterBar,
      el('div', { class: 'small', style: 'color:#5c6360;margin-bottom:8px' }, '本月共 ' + total + ' 条任务与回执' + (hasFilter ? '（已筛选）' : '')),
      grid,
    ]),
  ]));

  function cmpTitle(t) {
    const d = (state.drafts || []).find((x) => x.id === t.draftId);
    return calendarTitle(t,d);
  }
}

// 批量排期：多套内容 × 多账号，错峰建任务
function mediaNames(d) {
  return ((d && d.media) || []).map((m) => (typeof m === 'string' ? m.replace(/^.*[\\/]/, '') : (m && m.name) || '')).filter(Boolean).slice(0, 3).join('、');
}

function openBatchSchedule() {
  const { state, el, rpc, toast, modal, closeModal, refresh, renderPage, fmtTime } = dy();
  const drafts = (state.drafts||[]).filter(d=>d.kind!=='article');
  const accounts = (state.accounts||[]).filter(a=>a.loginState==='ok'&&['demo','douyin','xhs'].includes(a.platform)&&!(Date.parse(a.pauseUntil)>Date.now())&&a.health?.ok!==false);
  if (!drafts.length) {
    toast('先去「内容」里保存一套内容');
    return;
  }
  if (!accounts.length) {
    toast('先添加一个账号');
    return;
  }
  const pickedDrafts = new Set();
  const blockedSet = new Set();
  const pickedAccounts = new Set(accounts.filter((a) => a.platform !== 'demo').map((a) => a.id));
  if (!pickedAccounts.size) accounts.forEach((a) => pickedAccounts.add(a.id));

  const draftBox = el('div', { class: 'pick-list' });
  drafts.forEach((d) => {
    const row = el('label', { class: 'pick-row' }, [
      el('input', { type: 'checkbox', onchange: (e) => { if (e.target.checked) pickedDrafts.add(d.id); else pickedDrafts.delete(d.id); } }),
      el('span', { class: 'pick-name' }, d.title || d.id),
      el('span', { class: 'small', style: 'color:#8d938f;white-space:nowrap', title: '素材：' + (mediaNames(d) || '无') + ((d.media || []).length > 3 ? ' 等 ' + (d.media || []).length + ' 个' : '') }, (d.media || []).length ? ((d.media || []).length + ' 个素材') : '无素材'),
    ]);
    draftBox.appendChild(row);
  });
  const accBox = el('div', { class: 'pick-list' });
  accounts.forEach((a) => {
    const cb = el('input', { type: 'checkbox', checked: pickedAccounts.has(a.id) ? 'checked' : null, onchange: (e) => { if (e.target.checked) pickedAccounts.add(a.id); else pickedAccounts.delete(a.id); groupIds.splice(0,groupIds.length,...pickedAccounts);upd(); } });
    accBox.appendChild(el('label', { class: 'pick-row' }, [cb, el('span', { class: 'pick-name' }, a.name), el('span', { class: 'tag tag-gray' }, a.platform)]));
  });

const groupIds=Array.from(pickedAccounts);
  const groupQuick = el('div', { class: 'field' }, [
    el('label', {}, '按分组勾选'),
    groupChips(groupIds, () => {
      pickedAccounts.clear();for(const id of groupIds)if(accounts.some(a=>a.id===id))pickedAccounts.add(id);
      accBox.querySelectorAll('input').forEach((cb, idx) => { cb.checked = pickedAccounts.has(accounts[idx].id); });
      upd();
    }),
  ]);
  const pad2 = (n) => (n < 10 ? '0' + n : String(n));
  const d0 = new Date(Date.now() + 15 * 60000);
  const startVal = d0.getFullYear() + '-' + pad2(d0.getMonth() + 1) + '-' + pad2(d0.getDate()) + 'T' + pad2(d0.getHours()) + ':' + pad2(d0.getMinutes());
  const startIn = el('input', { class: 'input', type: 'datetime-local', value: startVal });
  const gapIn = el('input', { class: 'input', type: 'number', min: '1', max: '600', value: '30' });
  const summary = el('div', { class: 'small', style: 'color:#5c6360;margin-top:8px' }, '');
  const checkOut = el('div', { style: 'margin-top:8px;font-size:12px;color:#5c6360;white-space:pre-wrap;line-height:1.6' }, '');
  const mpPlats = Array.from(new Set(accounts.map((a) => a.platform || 'unknown')));
  const mpPick = {};
  const mpOver = {};
  let mpOn = false;
  const mpRows = mpPlats.map((k) => el('div', { style: 'display:flex;align-items:center;gap:8px;padding:4px 0' }, [
    el('input', { type: 'checkbox', checked: 'checked', onchange: (e) => { mpPick[k] = e.target.checked; } }),
    el('span', { style: 'flex:0 0 110px' }, (PLAT_NAME[k] || k)),
    el('input', { class: 'input', style: 'width:170px', placeholder: '标题覆盖（可空）', oninput: (e) => { (mpOver[k] = mpOver[k] || {}).title = e.target.value; } }),
  ]));
  mpPlats.forEach((k) => { mpPick[k] = true; });
  const mpBox = el('div', { style: 'display:none;margin-top:8px' }, [
    el('div', { class: 'small', style: 'color:#8d938f;margin-bottom:4px' }, '每套内容在每个平台各生成一条任务；没有可发账号的平台会自动跳过'),
    el('div', {}, mpRows),
  ]);
  const mpToggle = el('label', { style: 'display:flex;align-items:center;gap:6px;margin-top:8px;font-size:12px;color:#5c6360' }, [
    el('input', { type: 'checkbox', onchange: (e) => { mpOn = e.target.checked; mpBox.style.display = mpOn ? '' : 'none'; } }),
    el('span', {}, '按平台分发（仅使用上面已勾选的可用账号）'),
  ]);
  const runBatchCheck = async () => {
    if (!pickedDrafts.size) { toast('先选内容'); return; }
    if (!pickedAccounts.size) { toast('先选账号'); return; }
    checkOut.innerText = '正在体检：' + pickedDrafts.size + ' 套内容 × ' + pickedAccounts.size + ' 个账号…';
    try {
      const r = await rpc('publish.healthcheckMulti', { draftIds: [...pickedDrafts], accountIds: [...pickedAccounts], kind: 'pub-video', checkProxy: false });
      blockedSet.clear();
      const lines = [];
      (r.list || []).forEach((it) => {
        const res = it.result || {};
        const totals = res.totals || { accounts: 0, blocked: 0, ready: 0 };
        lines.push('· ' + (it.title || it.draftId) + '：' + (totals.blocked ? ('会被拦 ' + totals.blocked + ' 个账号') : '可发'));
        (res.rows || []).forEach((row) => {
          if (row.ok) return;
          blockedSet.add(row.accountId);
          lines.push('    ' + row.name + '：' + (row.blockers || []).join('；'));
        });
        (res.draftBlockers || []).forEach((b) => lines.push('    内容问题：' + b));
      });
      checkOut.innerText = lines.join(String.fromCharCode(10)) || '没有发现问题';
      accBox.querySelectorAll('input').forEach((cb, idx) => {
        const a = accounts[idx];
        const bad = blockedSet.has(a.id);
        const label = cb.closest('label');
        if (label) label.classList.toggle('blocked', bad);
        if (bad) { cb.checked = false; pickedAccounts.delete(a.id); }
      });
      upd();
      if (blockedSet.size) { toast('有 ' + blockedSet.size + ' 个账号体检不过，已取消勾选'); } else { toast('体检通过：' + pickedAccounts.size + ' 个账号可发'); }
    } catch (e) {
      checkOut.innerText = '体检失败：' + e.message;
    }
  };
  const upd = () => {
    const n = pickedDrafts.size;
    const g = Number(gapIn.value) || 30;
    const base = startIn.value ? new Date(startIn.value) : new Date();
    const last = new Date(base.getTime() + Math.max(0, n - 1) * g * 60000);
    summary.innerText = n
      ? '将生成 ' + n + ' 条任务，每条发到 ' + pickedAccounts.size + ' 个账号；从 ' + base.toLocaleString('zh-CN') + ' 到 ' + last.toLocaleString('zh-CN') + ' 错峰排开'
      : '还没选内容';
  };
  startIn.addEventListener('change', upd);
  gapIn.addEventListener('input', upd);
  [...draftBox.querySelectorAll('input'), ...accBox.querySelectorAll('input')].forEach((i) => i.addEventListener('change', upd));
  setTimeout(upd, 0);

  modal('批量排期', el('div', {}, [
    groupQuick,
    mpToggle,
    mpBox,
    el('div', { class: 'batch-cols' }, [
      el('div', {}, [el('div', { class: 'batch-h' }, '选内容（可多选）'), draftBox]),
      el('div', {}, [el('div', { class: 'batch-h' }, '发到哪些账号'), accBox]),
    ]),
    el('div', { class: 'form-row', style: 'margin-top:10px' }, [
      el('div', { class: 'field' }, [el('label', {}, '第一条从什么时候开始'), startIn]),
      el('div', { class: 'field' }, [el('label', {}, '相邻两条间隔（分钟）'), gapIn]),
    ]),
    summary,
    checkOut,
  ]), [
    { label: '取消', onClick: () => closeModal() },
    { label: '先体检', onClick: async () => { await runBatchCheck(); return true; } },
    {
      label: '生成排期',
      primary: true,
      onClick: async () => {
        if (!pickedDrafts.size) { toast('先选内容'); return true; }
        if(!pickedAccounts.size){toast('请先勾选账号');return true;}
      if (mpOn) {
          const plats = Object.keys(mpPick).filter((k) => mpPick[k]);
          if (!plats.length) { toast('至少勾一个平台'); return true; }
          try {
            const r = await rpc('tasks.batchMultipost', {
              draftIds: [...pickedDrafts], platforms: plats, perPlatform: mpOver, accountIds:[...pickedAccounts].filter(id=>!blockedSet.has(id)),
              startAt: startIn.value ? new Date(startIn.value).toISOString() : null,
              gapMinutes: Number(gapIn.value) || 30,
            });
            closeModal();
            const skMedia = (r.skipped || []).filter((s) => String(s.reason || '').indexOf('素材校验') >= 0).length;
            toast('已分发 ' + r.count + ' 条' + (r.skipped && r.skipped.length ? '，跳过 ' + r.skipped.length + ' 个平台' + (skMedia ? '（其中 ' + skMedia + ' 个是素材不达标）' : '') : ''));
            await refresh();
            renderPage();
          } catch (e) { toast('分发失败：' + e.message); }
          return true;
        }
        if (!pickedAccounts.size) { toast('先选账号'); return true; }
        const cleanIds = [...pickedAccounts].filter((id) => !blockedSet.has(id));
        if (!cleanIds.length) { toast('选中的账号都体检不过，先处理账号再来'); return true; }
        if (cleanIds.length !== pickedAccounts.size) toast('已剔除 ' + (pickedAccounts.size - cleanIds.length) + ' 个体检不过的账号');
        try {
          const r = await rpc('tasks.batch', {
            draftIds: [...pickedDrafts],
            accountIds: cleanIds,
            startAt: startIn.value ? new Date(startIn.value).toISOString() : null,
            gapMinutes: Number(gapIn.value) || 30,
          });
          closeModal();
          toast('已排 ' + r.count + ' 条');
          await refresh();
          renderPage();
        } catch (e) { toast('排期失败：' + e.message); return true; }
      },
    },
  ]);
}


function fmtLocalShort(v) {
  if (!v) return '';
  const d = new Date(v);
  const pad = (n) => (n < 10 ? '0' + n : String(n));
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function isoLocalFrom(v) {
  if (!v) return '';
  const d = new Date(v);
  const pad = (n) => (n < 10 ? '0' + n : String(n));
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function skipAccounts(item) {
  const ids = item.accountIds || [];
  return ids.length ? ids.map((id,i)=>(item.accountNames?.[i]||id)+'（'+id+'）').join('、') : '原账号未记录，需手动选择';
}

async function fixMediaThenReschedule(item) {
  const {state,openTab,closeModal,toast} = dy();
  // The review RPC can be newer than the editor cache. The server resolves
  // the exact draft again before saving, including its body and tags.
  if (!item.draftId || !['image','video'].includes(item.kind)) return toast('找不到关联的图文或视频草稿');
  const route = 'pub-'+item.kind;
  if (state.pub[route]?.replacement?.id===item.id) {
    closeModal();
    return openTab(route);
  }
  if (state.pub[route]?.replacement && !await window.DY.confirmEditorSwitch(route)) return;
  state.draftForm = null;
  window.DY.startReplacement(route,item);
  state.mediaCheck = null;
  state.lastCheck = null;
  state.skipSel = {};
  closeModal();
  openTab(route);
}
window.fixMediaThenReschedule = fixMediaThenReschedule;

function skipStatusTag(sk) {
  const {el} = dy();
  const s = String((sk && sk.status) || 'open');
  if (s === 'fixed') return el('span', { class: 'tag tag-green' }, '已换素材');
  if (s === 'ignored') return el('span', { class: 'tag' }, '已忽略');
  if (s === 'rescheduled') return el('span', { class: 'tag tag-blue' }, '已重排');
  return el('span', { class: 'tag tag-red' }, '未处理');
}

function rescheduleFromSkip(item) {
  const {state,el,modal,closeModal,rpc,toast,refresh,renderPage} = dy();
  if (!item?.draftId) return toast('这条记录没有关联内容，无法直接重排');
  if (Object.values(state.pub).some(pub=>pub?.replacement?.id===item.id)) {
    return toast('还有未保存的换素材操作，请先回到编辑器保存或取消');
  }
  const ids = item.accountIds || [];
  const choices = [];
  const time = new Date(Date.now()+864e5);
  time.setHours(10,0,0,0);
  const inp = el('input',{class:'input',type:'datetime-local',value:isoLocalFrom(time)});
  const body = el('div',{},[
    el('p',{},(PLAT_NAME[item.platform]||item.platform)+' · '+skipAccounts(item)),
    el('div',{class:'field'},[el('label',{},'时间'),inp]),
  ]);
  if (!ids.length) {
    for (const a of state.accounts.filter(a=>a.platform===item.platform)) {
      const box = el('input',{type:'checkbox',value:a.id});
      choices.push(box);
      body.append(el('label',{style:'display:block;padding:5px'},[box,a.name+'（'+a.id+'）']));
    }
  }
  const current = () => body.isConnected && !document.getElementById('modal').classList.contains('hidden');
  const selection = () => ids.length ? ids.slice() : choices.filter(x=>x.checked).map(x=>x.value);
  let busy = false;
  modal('重新排期 · '+(item.title||item.draftId),body,[
    {label:'取消'},
    {label:'核对排期',primary:true,onClick:async()=>{
      if (busy) return true;
      const accountIds = selection();
      if (!accountIds.length) { toast('请手动选择一个或多个原账号'); return true; }
      if (!(Date.parse(inp.value)>Date.now())) { toast('请选择未来时间'); return true; }
      const scheduledAt = new Date(inp.value).toISOString();
      const request = {skipId:item.id,draftId:item.draftId,accountIds,scheduledAt};
      let preview;
      busy = true;
      try {
        preview = await rpc(item.kind==='image'?'tasks.previewImage':'schedule.previewSkip',request);
        if (!current() || Date.parse(inp.value)!==Date.parse(scheduledAt) ||
            JSON.stringify(selection())!==JSON.stringify(accountIds)) return true;
        const fields = [
          ['账号',preview.accounts.map(a=>(PLAT_NAME[a.platform]||a.platform)+' · '+a.name+'（'+a.id+'）').join('\n')],
          ['时间',isoLocalFrom(preview.scheduledAt).replace('T',' ')],
          ['标题',preview.title||item.draftId],
          ['正文',preview.body],
          ['话题',String(preview.tags||'')],
          [preview.kind==='image'?preview.media.length+' 张图片':'视频',preview.media.join('\n')],
          ['封面',preview.cover ? '需手动添加 · '+preview.cover : '']
        ];
        const details=el('div',{class:'skip-confirmation'},[
          el('dl',{},fields.filter(([,v])=>v).flatMap(([k,v])=>[el('dt',{},k),el('dd',{},v)])),
          el('div',{class:'rf-note'},preview.manualOnly?'需本人在平台确认发布':'已开启自动提交，到期后将尝试发布'),
          ...preview.warnings.map(v=>el('div',{class:'skip-warning'},v))
        ]);
        if (!await window.DY.confirmBox('核对'+(preview.kind==='image'?'图文':'视频')+'重排',details,'排进去')) return true;
        const confirmationId = preview.confirmationId;
        await rpc('schedule.rescheduleSkip',{...request,confirmationId});
        preview = null;
        state.skipSel = {};
        state.calSkips = {};
        toast('已排入 · '+fmtLocalShort(scheduledAt));
        await refresh();
        renderPage();
      } catch (e) { toast(e.message); }
      finally {
        busy = false;
        if (preview) await rpc('schedule.cancelSkipPreview',{confirmationId:preview.confirmationId}).catch(()=>{});
      }
      return true;
    }},
  ]);
}
window.rescheduleFromSkip = rescheduleFromSkip;


function calDayList(year, month, day) {
  const { state, el, modal, closeModal, openTab, fmtTime } = dy();
  const start = new Date(year, month, day, 0, 0, 0, 0).getTime();
  const end = new Date(year,month,day+1).getTime();
  const list = (state.tasks || []).filter(calendarFilter(state)).filter((t) => {
    const at = t.scheduledAt || t.createdAt;
    if (!at) return false;
    const ts = new Date(at).getTime();
    return ts >= start && ts < end;
  }).sort((a, b) => String(a.scheduledAt || a.createdAt).localeCompare(String(b.scheduledAt || b.createdAt)));

  const body = el('div', {});
  const pad2s = (n) => (n < 10 ? '0' + n : String(n));
  const daySkips = (state.calSkips?.[year+'-'+pad2s(month+1)+'-'+pad2s(day)]||[]).filter(calendarFilter(state));
  if (!list.length) {
    body.appendChild(el('div', { class: 'empty-simple mid' }, [
      el('div', { class: 'es-icon' }, '🗓'),
      el('div', {}, '这天还没有排期'),
    ]));
  } else {
    list.forEach((t) => {
      const dr = (state.drafts || []).find((x) => x.id === t.draftId);
      body.appendChild(el('div', { class: 'day-row' }, [
        el('div', { class: 'day-time' }, fmtLocalShort(t.scheduledAt||t.createdAt).slice(-5)),
        el('div', { class: 'day-main' }, [
          el('div', { class: 'day-title' }, calendarTitle(t,dr)),
          el('div', { class: 'small', style: 'color:#607485' }, calendarStatus(t) + ' · ' + (t.release ? (PLAT_NAME[t.release.platform]||'视频号')+' · '+t.release.name : (t.accountIds || []).length + ' 个账号')),
        ]),
        el('button', { class: 'btn btn-sm', onclick: () => { closeModal(); calTaskModal(t, dr); } }, canMoveCalendarTask(t)?'改期':'详情'),
      ]));
    });
  }
  if (daySkips.length) {
    body.appendChild(el('div', { class: 'hint', style: 'margin:12px 0 6px;color:#8a6d3b' }, '这天被跳过的平台（素材不达标 / 没可发账号）'));
    daySkips.forEach((sk) => {
      body.appendChild(el('div', { class: 'tpl-row' }, [
        el('span', { class: 'tag tag-gray' }, sk.platform || '?'),
        el('div', {style:'flex:1;min-width:0;overflow-wrap:anywhere'}, [
          el('b',{},sk.title), el('div',{},skipAccounts(sk)), el('div',{class:'small'},sk.reason)
        ]),
        skipStatusTag(sk),
      ['ignored','rescheduled'].includes(sk.status) ? null : el('div', { class: 'row-acts', style: 'flex:0 0 auto' }, [
          el('button', { class: 'btn btn-sm', onclick: () => fixMediaThenReschedule(sk) }, '换素材'),
          el('button', { class: 'btn btn-sm', onclick: () => rescheduleFromSkip(sk) }, '重新排期'),
        ]),
      ]));
    });
  }
  modal(year + ' 年 ' + (month + 1) + ' 月 ' + day + ' 日（' + list.length + ' 条）', body, [
    { label: '去发布记录', onClick: () => { closeModal(); openTab('records'); } },
    { label: '关闭', primary: true, onClick: () => closeModal() },
  ]);
}

// 创作灵感 → 文案 → 编辑器：一条链
async function ideaToDraft(title) {
  const { state, toast, openTab, rpc } = dy();
  toast('正在按这个选题写文案…');
  try {
    const r = await rpc('ai.draft', { topic: title, platform: '小红书', tone: '自然口语', length: 400 });
    const d = r.data || r;
    const text = (d && d.text) || '';
    if (!text) throw new Error('模型没有返回内容');
    state.editor = state.editor || {};
    state.editor.gzh = { title, md: text };
    openTab('gzh');
    toast('文案写好了，去改一改再发');
  } catch (e) {
    const msg = String(e.message || e);
    if (msg.indexOf('key') >= 0) {
      toast('还没有配模型 key，去「运行设置 → 创作助手模型」填一个');
      openTab('env');
    } else {
      toast('写文案失败：' + msg);
    }
  }
}

function calTaskModal(t, draft) {
  const { el, rpc, toast, openTab, refresh, renderPage, modal, closeModal, fmtTime } = dy();
  if(!canMoveCalendarTask(t)){
    const body=t.release&&window.ReleaseUI?.detail ? window.ReleaseUI.detail(t.release) :
      el('div',{},[el('p',{},calendarStatus(t)),el('p',{},fmtTime(t.scheduledAt||t.createdAt)),...(t.results||[]).map(r=>el('p',{},[r.name||r.accountId,r.message].filter(Boolean).join(' · ')))]);
    return modal(calendarTitle(t,draft),body,[{label:'看发布记录',onClick:()=>{closeModal();window.focusTask(t.id)}},{label:'关闭'}]);
  }
  const pad2 = (n) => (n < 10 ? '0' + n : String(n));
  const toLocal = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  };
  const input = el('input', { class: 'input', type: 'datetime-local', value: toLocal(t.scheduledAt) });
  modal('排期：' + ((draft && draft.title) || t.id), el('div', {}, [
    el('div', { class: 'kv' }, [el('span', { class: 'k' }, '状态'), el('span', {}, calendarStatus(t))]),
    el('div', { class: 'kv' }, [el('span', { class: 'k' }, '账号'), el('span', {}, (t.accountIds || []).length + ' 个')]),
    el('div', { class: 'kv' }, [el('span', { class: 'k' }, '创建'), el('span', {}, fmtTime(t.createdAt))]),
    el('div', { class: 'kv' }, [el('span', { class: 'k' }, '原定'), el('span', {}, t.scheduledAt ? fmtTime(t.scheduledAt) : '立即')]),
    el('div', { class: 'field', style: 'margin-top:10px' }, [el('label', {}, '改到（留空 = 立即）'), input]),
  ]), [
    { label: '看发布记录', onClick: () => { closeModal(); window.focusTask(t.id); } },
    {
      label: '保存排期',
      primary: true,
      onClick: async () => {
        try {
          const iso = input.value ? new Date(input.value).toISOString() : null;
          await rpc('tasks.reschedule', { id: t.id, scheduledAt: iso });
          closeModal();
          toast('已改期：' + (iso ? fmtTime(iso) : '立即'));
          await refresh();
          renderPage();
        } catch (e) { toast('改期失败：' + e.message); }
      },
    },
  ]);
}

// ---------------- Markdown → 公众号 HTML ----------------
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function mdToHtml(md, theme, media = []) {
  const gzh = theme !== 'tuwen';
  const pStyle = gzh
    ? 'margin:0 0 18px;font-size:16px;line-height:1.9;letter-spacing:.4px;color:#2b2b2b;'
    : 'margin:0 0 14px;font-size:15px;line-height:1.8;color:#2b2b2b;';
  const h2Style = 'margin:26px 0 14px;font-size:19px;font-weight:700;color:#111;border-left:4px solid #3fae4a;padding-left:10px;';
  const h3Style = 'margin:20px 0 10px;font-size:17px;font-weight:700;color:#111;';
  const qStyle = 'margin:0 0 18px;padding:12px 14px;background:#f5f9f4;border-left:4px solid #3fae4a;color:#3c4a3a;font-size:15px;line-height:1.8;';
  const liStyle = 'margin:0 0 8px;font-size:' + (gzh ? '16px' : '15px') + ';line-height:1.85;color:#2b2b2b;';
  const imgStyle = 'max-width:100%;display:block;margin:0 auto 18px;border-radius:6px;';
  const lines = String(md || '').split(/\r?\n/);
  const out = [];
  let inUl = false;
  let inOl = false;
  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };
  const inline = (t) => {
    let s = escapeHtml(t);
    s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (m, alt, src) => {
      let url = src;
      if (!/^https?:/i.test(src)) {
        // 只允许当前编辑器里本人选中的图片。展示名称与本机副本的文件名不同。
        const file = media.find(f => !editorVideo(f) &&
          (editorImageRef(f) === src || escapeHtml(f.name) === src));
        if (!file) return m;
        url = '/api/uploads/' + encodeURIComponent(file.path.split(/[\\/]/).pop());
      }
      return '<img src="' + url.replace(/"/g, '&quot;') + '" alt="' + alt.replace(/"/g, '&quot;') + '" style="' + imgStyle + '">';
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
    return s;
  };
  lines.forEach((raw) => {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { closeLists(); out.push(''); return; }
    let m = line.match(/^###\s+(.*)$/);
    if (m) { closeLists(); out.push('<h3 style="' + h3Style + '">' + inline(m[1]) + '</h3>'); return; }
    m = line.match(/^##\s+(.*)$/);
    if (m) { closeLists(); out.push('<h2 style="' + h2Style + '">' + inline(m[1]) + '</h2>'); return; }
    m = line.match(/^#\s+(.*)$/);
    if (m) { closeLists(); out.push('<h2 style="' + h2Style + '">' + inline(m[1]) + '</h2>'); return; }
    m = line.match(/^>\s?(.*)$/);
    if (m) { closeLists(); out.push('<blockquote style="' + qStyle + '">' + inline(m[1]) + '</blockquote>'); return; }
    if (/^---+$/.test(line.trim())) { closeLists(); out.push('<hr style="border:none;border-top:1px solid #e6e6e6;margin:22px 0">'); return; }
    m = line.match(/^[-*]\s+(.*)$/);
    if (m) {
      if (!inUl) { closeLists(); out.push('<ul style="margin:0 0 18px;padding-left:22px">'); inUl = true; }
      out.push('<li style="' + liStyle + '">' + inline(m[1]) + '</li>');
      return;
    }
    m = line.match(/^\d+\.\s+(.*)$/);
    if (m) {
      if (!inOl) { closeLists(); out.push('<ol style="margin:0 0 18px;padding-left:22px">'); inOl = true; }
      out.push('<li style="' + liStyle + '">' + inline(m[1]) + '</li>');
      return;
    }
    closeLists();
    out.push('<p style="' + pStyle + '">' + inline(line) + '</p>');
  });
  closeLists();
  return out.join('\n');
}

// ---------------- 公众号 / 图文编辑器 ----------------
function editorVideo(file) {
  return /\.(mp4|mov|m4v|webm|avi|mkv|wmv|flv)$/i.test(file.name);
}
function editorImageRef(file) {
  return file.name.replace(/[%()&<>"]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

const EDITOR_TEMPLATE = {
  gzh: [
    '# 标题写在这里',
    '',
    '开头两句话把人留住：**痛点** + 你给什么。',
    '',
    '## 一、先说要解决的事',
    '',
    '- 观点一',
    '- 观点二',
    '',
    '> 引用一句你认同的话，会更像人在说话。',
    '',
    '## 二、给方法',
    '',
    '1. 第一步',
    '2. 第二步',
    '',
    '---',
    '',
    '最后一句收尾，引导留言。',
  ].join('\n'),
  tuwen: [
    '# 笔记标题',
    '',
    '第一句就抛结论。',
    '',
    '- 要点一',
    '- 要点二',
    '',
    '## 怎么做',
    '',
    '1. 第一步',
    '2. 第二步',
  ].join('\n'),
};

function pageEditor(box, kind) {
  const { state, el, rpc, toast, openTab, renderPage, refresh } = dy();
  const gzh = kind !== 'tuwen';
  if (!state.editor) state.editor = {};
  if (!state.editor[kind]) state.editor[kind] = { title: '', md: EDITOR_TEMPLATE[gzh ? 'gzh' : 'tuwen'] };
  const cur = state.editor[kind];
  const media = cur.media || (cur.media = []);

  const titleInput = el('input', { class: 'input', value: cur.title, placeholder: '内容标题（发出去用这个当标题）' });
  titleInput.addEventListener('input', () => { cur.title = titleInput.value; });
  const ta = el('textarea', {
    class: 'input',
    style: 'min-height:420px;font-family:ui-monospace,Consolas,monospace;font-size:13px;line-height:1.7',
    placeholder: '用 Markdown 写：## 小标题、**加粗**、- 列表、1. 有序、> 引用、![](图片文件名)',
  });
  ta.value = cur.md;
  const preview = el('div', { class: 'editor-preview' });
  const renderPreview = () => {
    preview.innerHTML = mdToHtml(ta.value, kind, media);
    cur.md = ta.value;
  };
  ta.addEventListener('input', renderPreview);

  const picker = el('input', { type: 'file', accept: '.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.m4v,.webm,.avi,.mkv,.wmv,.flv', hidden: true });
  const choose = el('button', { class: 'btn btn-sm', onclick: () => picker.click() }, '选择本机附件');
  const attachments = el('div', { 'aria-live': 'polite' });
  const transfer = el('button', { class: 'btn btn-sm', onclick: () => {
    if (cur.importing) return toast('请等待附件导入完成');
    state.draftForm = draft();
    openTab(media.some(editorVideo) ? 'pub-video' : gzh ? 'pub-article' : 'pub-image');
  } });
  function draft() {
    return {
      kind: media.some(editorVideo) ? 'video' : gzh || !media.length ? 'article' : 'image',
      title: titleInput.value, body: ta.value, tags: '', media: media.slice(),
    };
  }
  function drawAttachments() {
    choose.disabled = !!cur.importing;
    choose.textContent = cur.importing ? '正在导入…' : '选择本机附件';
    transfer.textContent = media.some(editorVideo) ? '拿去发视频' : gzh ? '拿去发文章' : '拿去发图文';
    attachments.replaceChildren(...media.map((file, index) => {
      const snippet = '![](' + editorImageRef(file) + ')';
      return el('div', { class: 'hs-row' }, [
        el('span', { class: 'hs-name', title: file.name }, file.name),
        editorVideo(file) ? null : el('button', { class: 'btn btn-sm', onclick: () => {
          ta.setRangeText(snippet + '\n', ta.selectionStart, ta.selectionEnd, 'end');
          ta.focus();
          renderPreview();
        } }, '插入正文'),
        el('button', { class: 'btn btn-sm', disabled: !!cur.importing, onclick: () => {
          media.splice(index, 1);
          if (!editorVideo(file)) ta.value = ta.value.split(snippet).join('');
          drawAttachments();
          renderPreview();
        } }, '移除'),
      ]);
    }));
  }
  picker.onchange = async () => {
    const file = picker.files?.[0];
    picker.value = '';
    if (!file || cur.importing) return;
    if (!editorVideo(file) && !/\.(png|jpe?g|webp|gif)$/i.test(file.name)) return toast('请选择图片或视频文件');
    if (media.length && (editorVideo(file) || media.some(editorVideo))) return toast('可添加多张图片或一个视频，请先移除当前附件');
    if (media.some(f => f.name === file.name)) return toast('已有同名附件，请先移除或重命名');
    cur.importing = true;
    drawAttachments();
    try {
      const r = await fetch('/api/upload?name=' + encodeURIComponent(file.name), { method: 'POST', body: file });
      const j = await r.json();
      if (!j.ok || !j.path || !j.name) throw new Error(j.error || '附件导入失败');
      if (state.editor[kind] !== cur) return;
      if (media.some(f => f.name === j.name)) return toast('已有同名附件，请先移除或重命名');
      media.push({ path: j.path, name: j.name, size: j.size });
    } catch (e) { toast(e.message); }
    finally {
      cur.importing = false;
      if (box.isConnected && picker.isConnected) { drawAttachments(); renderPreview(); }
      else if (state.editor[kind] === cur && state.active === kind) renderPage();
    }
  };
  drawAttachments();

  box.appendChild(el('div', { class: 'page' }, [
    el('div', { class: 'page-head' }, [
      el('div', {}, [
        el('h2', {}, gzh ? '公众号编辑器' : '图文编辑器'),
        el('div', { class: 'sub' }, '左边写 Markdown，右边就是发出去的样式（内联样式，粘到公众号后台不掉格式）'),
      ]),
      el('div', { class: 'page-acts' }, [
        el('button', {
          class: 'btn btn-sm',
          onclick: async (ev) => {
            const b = ev.target;
            const topic = (titleInput.value || '').trim();
            if (!topic) return toast('先在「标题」里写个题目');
            b.disabled = true;
            const old = b.innerText;
            b.innerText = '写…';
            try {
              const r = await rpc('ai.draft', { topic, platform: gzh ? '公众号' : '小红书', tone: '自然口语', length: 700 });
              const d = r.data || r;
              const text = (d && d.text) || '';
              if (!text) throw new Error('模型没有返回内容');
              ta.value = text;
              renderPreview();
              toast('已填入，可再手改');
            } catch (e) {
              toast('生成失败：' + e.message);
            }
            b.disabled = false;
            b.innerText = old;
          },
        }, '用模型写这篇'),
        el('button', { class: 'btn btn-sm', onclick: function () { checkDraftNow(); } }, '检查一遍'),
        el('button', { class: 'btn btn-sm', onclick: () => { state.editor[kind] = null; renderPage(); } }, '重置模板'),
        picker, choose,
      ]),
    ]),
    el('div', { class: 'card' }, [el('div', { class: 'field' }, [el('label', {}, '标题'), titleInput]), attachments]),
    el('div', { class: 'editor-grid' }, [
      el('div', {}, [
        el('div', { class: 'small', style: 'color:#5c6360;margin-bottom:6px' }, 'Markdown'),
        ta,
      ]),
      el('div', {}, [
        el('div', { class: 'small', style: 'color:#5c6360;margin-bottom:6px' }, '预览'),
        preview,
      ]),
    ]),
    el('div', { class: 'card', style: 'margin-top:12px' }, [
      el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
        el('button', {
          class: 'btn btn-sm btn-primary',
          onclick: async () => {
            try {
              const html = mdToHtml(ta.value, kind, media);
              await rpc('clipboard.write', { label: html });
              toast('HTML 已复制，去公众号后台粘贴');
            } catch (e) { toast('复制失败：' + e.message); }
          },
        }, '复制 HTML'),
        el('button', {
          class: 'btn btn-sm',
          onclick: async () => {
            try {
              if (cur.importing) return toast('请等待附件导入完成');
              const data = draft();
              if (!data.body.trim() && !data.media.length) return toast('请填写正文或选择本机附件');
              if (!data.title.trim()) data.title = '未命名内容';
              const r = await rpc('drafts.save', { draft: data });
              const d = r.data || r;
              toast('已保存到草稿箱：' + (d.id || ''));
              await refresh();
            } catch (e) { toast('保存失败：' + e.message); }
          },
        }, '保存为草稿'),
        transfer,
      ]),
      el('div', { class: 'small', style: 'margin-top:8px' }, '可添加多张本机图片或一个视频。未选附件时，正文保存为文章草稿。'),
    ]),
  ]));
  renderPreview();
}

// ---------------- 视频生成（分镜） ----------------
function pageVGen(box) {
  const { state, el, rpc, toast, openTab, modal, closeModal } = dy();
  if (!state.vgen) state.vgen = { topic: '', platform: '抖音', seconds: 30, style: '口播讲解', shots: [] };
  const st = state.vgen;
  const topic = el('input', { class: 'input', value: st.topic, placeholder: '这条视频讲什么，例如：小红书起号第一课' });
  const platform = el('select', { class: 'input' }, ['抖音', '小红书', '视频号', 'B站'].map((p) => el('option', { value: p, selected: st.platform === p ? 'selected' : null }, p)));
  const seconds = el('input', { class: 'input', type: 'number', min: '5', max: '180', value: String(st.seconds) });
  const style = el('select', { class: 'input' }, ['口播讲解', '情景剧', '图文快闪', '产品展示'].map((p) => el('option', { value: p, selected: st.style === p ? 'selected' : null }, p)));
  const out = el('div', {});
  const status = el('div', { class: 'small', style: 'color:#8d938f;margin-top:8px' }, '');

  const renderShots = () => {
    out.innerHTML = '';
    if (!st.shots.length) {
      out.appendChild(el('div', { class: 'empty-simple mid' }, [
        el('div', { class: 'es-icon' }, '🎬'),
        el('div', {}, '还没有分镜。填个主题，点「生成分镜」'),
      ]));
      return;
    }
    out.appendChild(el('table', { class: 'tbl' }, [
      el('thead', {}, [el('tr', {}, [
        el('th', { style: 'width:60px' }, '镜头'),
        el('th', {}, '画面 / 要拍什么'),
        el('th', {}, '台词或字幕'),
        el('th', { style: 'width:70px' }, '秒数'),
      ])]),
      el('tbody', {}, st.shots.map((s) => el('tr', {}, [
        el('td', {}, String(s.no)),
        el('td', {}, s.scene),
        el('td', {}, s.line),
        el('td', {}, String(s.seconds)),
      ]))),
    ]));
  };
  renderShots();

  box.appendChild(el('div', { class: 'page' }, [
    el('div', { class: 'page-head' }, [
      el('div', {}, [
        el('h2', {}, '视频分镜脚本'),
        el('div', { class: 'sub' }, '先用模型把分镜写出来（要模型 key）；真正出片需要视频模型额度'),
      ]),
      el('div', { class: 'page-acts' }, [
        el('button', { class: 'btn btn-sm', onclick: () => openTab('env') }, '模型设置'),
      ]),
    ]),
    el('div', { class: 'card' }, [
      el('div', { class: 'field' }, [el('label', {}, '主题'), topic]),
      el('div', { class: 'form-row' }, [
        el('div', { class: 'field' }, [el('label', {}, '平台'), platform]),
        el('div', { class: 'field' }, [el('label', {}, '时长（秒）'), seconds]),
        el('div', { class: 'field' }, [el('label', {}, '风格'), style]),
      ]),
      el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
        el('button', {
          class: 'btn btn-sm btn-primary',
          onclick: async (ev) => {
            const b = ev.target;
            if (!topic.value.trim()) return toast('先填主题');
            b.disabled = true;
            b.innerText = '生成中…';
            try {
              const r = await rpc('ai.storyboard', { topic: topic.value.trim(), platform: platform.value, seconds: Number(seconds.value) || 30, style: style.value });
              const d = r.data || r;
              st.topic = topic.value.trim();
              st.platform = platform.value;
              st.seconds = Number(seconds.value) || 30;
              st.style = style.value;
              st.shots = d.shots || [];
              status.innerText = '分镜 ' + st.shots.length + ' 个' + (st.shots.length ? '' : '（模型没按格式返回，可以再点一次）');
              renderShots();
            } catch (e) {
              status.innerText = '生成失败：' + e.message + (String(e.message).indexOf('key') >= 0 ? '（去「运行设置 → 创作助手模型」填 key）' : '');
            }
            b.disabled = false;
            b.innerText = '生成分镜';
          },
        }, '生成分镜'),
        el('button', {
          class: 'btn btn-sm',
          onclick: () => {
            if (!st.shots.length) return toast('先生成分镜');
            const body = st.shots.map((s) => '镜头' + s.no + '（' + s.seconds + 's）\n画面：' + s.scene + '\n台词：' + s.line).join('\n\n');
            state.draftForm = { title: (st.topic || '视频脚本') + ' · 分镜', body, tags: '分镜' };
            openTab('pub-video');
          },
        }, '存成内容去发布'),
        el('button', {
          class: 'btn btn-sm',
          onclick: () => {
            modal('关于「生成视频」', el('div', {}, [
              el('p', { style: 'margin:0 0 10px' }, '分镜已经能写了，但「真的生成一段视频」要视频模型额度。我没有替你接任何云端付费服务。'),
              el('p', { style: 'margin:0 0 10px' }, '现在能走的两条路：'),
              el('ol', { style: 'margin:0;padding-left:18px;line-height:1.9' }, [
                el('li', {}, '拿着分镜自己拍/剪（最快，不花钱）'),
                el('li', {}, '把分镜丢进「批量混剪」，用现有素材拼一条（立刻出片）'),
              ]),
            ]), [
              { label: '去批量混剪', primary: true, onClick: () => { closeModal(); openTab('mix'); } },
            ]);
          },
        }, '生成视频'),
      ]),
      status,
    ]),
    el('div', { class: 'card', style: 'margin-top:12px' }, [out]),
  ]));
}

// ---------------- 自动回复（私信 / 评论 共用一套规则引擎） ----------------
const AR_LABELS = {
  dm: { tab: '私信', peer: '会话', done: '已自动回过的会话数', fetch: '抓取私信' },
  comment: { tab: '评论', peer: '评论', done: '已自动回过的评论数', fetch: '抓取评论' },
};

function arState(kind) {
  const { state } = dy();
  const k = kind === 'comment' ? 'comment' : 'dm';
  if (!state.ar) state.ar = {};
  if (!state.ar[k]) state.ar[k] = { conf: null, doneCount: 0, last: null, loading: false, probe: null };
  return state.ar[k];
}

function loadAutoReply(kind) {
  const { rpc, renderPage } = dy();
  const ar = arState(kind);
  if (ar.loading) return;
  ar.loading = true;
  rpc('autoreply.get', { kind: kind }).then(function (r) {
    ar.conf = (r && r.conf) || {};
    ar.doneCount = (r && r.doneCount) || 0;
    ar.loading = false;
    renderPage();
  }).catch(function () { ar.loading = false; });
}

function collectAutoReplyRows(scopeId) {
  const root = scopeId ? document.getElementById(scopeId) : document;
  if (!root) return [];
  const rows = Array.from(root.querySelectorAll('.ar-row'));
  return rows.map(function (r) {
    const kw = r.querySelector('.ar-kw');
    const rp = r.querySelector('.ar-reply');
    const mt = r.querySelector('.ar-match');
    const on = r.querySelector('.ar-on');
    return {
      keyword: kw ? kw.value : '',
      reply: rp ? rp.value : '',
      match: mt ? mt.value : 'contains',
      on: on ? !!on.checked : true,
    };
  }).filter(function (x) { return x.keyword.trim() && x.reply.trim(); });
}

async function saveAutoReply(patch, kind) {
  const { rpc, renderPage } = dy();
  const ar = arState(kind);
  const conf = Object.assign({}, ar.conf || {}, patch || {});
  const cardId='arCard-'+(kind==='comment'?'comment':'dm');
  if(Array.isArray(patch?.rules))conf.rules=patch.rules;
  else if(document.getElementById(cardId))conf.rules=collectAutoReplyRows(cardId);
  const next = await rpc('autoreply.set', { kind: kind, conf: conf });
  ar.conf = next;
  renderPage();
  return next;
}

async function runAutoReplyNow(dryRun, cur, kind) {
  const { rpc, toast, renderPage } = dy();
  const ar = arState(kind);
  const label = (AR_LABELS[kind === 'comment' ? 'comment' : 'dm'] || AR_LABELS.dm).tab;
  let acquired=false;
  try {
    const allowed=()=>cur?.id&&cur.loginState==='ok'&&!cur.identityMismatch&&ar.conf?.enabled===true&&dy().state.accounts?.some(a=>a.id===cur.id&&a.loginState==='ok'&&!a.identityMismatch)&&dy().state.commentAcc===cur.id;
    if(!dryRun){
      if(!allowed())return toast('请先选择已登录账号并启用规则。');
      if(ar.running)return;
      if(!await window.DY.confirmBox('确认按规则回复？', '将以「'+cur.name+'」的身份，按当前启用的规则回复已读取的'+label+'。请核对账号和回复内容。','确认回复'))return;
      if(!allowed()||ar.running)return toast('状态已变化，请重新核对。');
    }
    if(ar.running)return;
    ar.running=true;acquired=true;
    await saveAutoReply({}, kind);
    if(!dryRun&&!allowed())return toast('状态已变化，请重新核对。');
    toast(dryRun ? (label + '演练中…（不会真发）') : ('正在回' + label + '…'));
    const res = await rpc('autoreply.run', { kind: kind, accountIds: cur ? [cur.id] : [], dryRun: !!dryRun, confirm: dryRun===false });
    ar.last = res;
    try {
      const fresh = await rpc('autoreply.get', { kind: kind });
      if (fresh && typeof fresh.doneCount === 'number') ar.doneCount = fresh.doneCount;
      if (fresh && fresh.conf) ar.conf = fresh.conf;
    } catch (e) { /* 保持旧值 */ }
    renderPage();
    const sum = (res && res.sum) || {};
    toast((dryRun ? '演练完成：' : '完成：') + '命中 ' + (sum.matched || 0)
      + '，已回 ' + (sum.replied || 0) + '，待核实 ' + (sum.pending || 0) + '，跳过 ' + (sum.skipped || 0) + '，失败 ' + (sum.failed || 0));
  } catch (e) {
    toast(e.message);
  } finally { if(acquired)ar.running=false; }
}

async function probeAutoReply(text, kind) {
  const { rpc, renderPage } = dy();
  const ar = arState(kind);
  const rules = collectAutoReplyRows('arCard-' + (kind === 'comment' ? 'comment' : 'dm'));
  try {
    const r = await rpc('autoreply.match', { kind: kind, text: text, rules: rules });
    ar.probe = { text: text, hit: !!(r && r.hit), keyword: r && r.keyword, reply: r && r.reply };
    renderPage();
  } catch (e) { toast(e.message); }
}

function autoReplyCard(cur, kind) {
  const { el, renderPage } = dy();
  const k = kind === 'comment' ? 'comment' : 'dm';
  const L = AR_LABELS[k];
  const ar = arState(k);
  if (!ar.conf && !ar.loading) loadAutoReply(k);
  const conf = ar.conf || { enabled: false, rules: [], limit: 20, delayMs: 600 };
  const rules = Array.isArray(conf.rules) ? conf.rules : [];
  const scope = 'arCard-' + k;

  const rows = rules.map(function (r, i) {
    return el('div', { class: 'ar-row' }, [
      el('input', { class: 'input ar-kw', value: r.keyword || '', placeholder: '关键词' }),
      el('input', { class: 'input ar-reply', value: r.reply || '', placeholder: '回复内容（可用 {{author}} 带对方名字）' }),
      el('select', { class: 'select ar-match' }, [
        el('option', { value: 'contains', selected: r.match !== 'exact' ? 'selected' : null }, '包含'),
        el('option', { value: 'exact', selected: r.match === 'exact' ? 'selected' : null }, '完全相同'),
      ]),
      el('label', { class: 'ar-onwrap' }, [
        el('input', { type: 'checkbox', class: 'ar-on', checked: r.on === false ? null : 'checked' }),
        el('span', {}, '启用'),
      ]),
      el('button', {
        class: 'btn btn-sm btn-danger',
        onclick: function () {
          rules.splice(i, 1);
          conf.rules = rules;
          renderPage();
        },
      }, '删'),
    ]);
  });

  const probeBox = ar.probe ? el('div', { class: 'ar-probe' }, [
    el('span', { class: 'tag ' + (ar.probe.hit ? 'tag-green' : 'tag-gray') }, ar.probe.hit ? '命中「' + ar.probe.keyword + '」' : '没命中'),
    el('span', { class: 'small', style: 'margin-left:8px' }, ar.probe.hit ? ('将回复：' + ar.probe.reply) : '这条不会自动回'),
  ]) : null;

  const last = ar.last ? el('div', { class: 'ar-last' }, [
    el('div', { style: 'font-weight:600;margin-bottom:4px' }, '上次结果' + (ar.last.dryRun ? '（演练，未真发）' : '')),
    el('div', { class: 'small' }, '读 ' + ((ar.last.sum && ar.last.sum.fetched) || 0)
      + ' 条 · 命中 ' + ((ar.last.sum && ar.last.sum.matched) || 0)
      + ' · 已回 ' + ((ar.last.sum && ar.last.sum.replied) || 0)
      + ' · 待核实 ' + ((ar.last.sum && ar.last.sum.pending) || 0)
      + ' · 跳过 ' + ((ar.last.sum && ar.last.sum.skipped) || 0)
      + ' · 失败 ' + ((ar.last.sum && ar.last.sum.failed) || 0)),
    el('div', { style: 'margin-top:6px' }, ((ar.last.results) || []).map(function (r) {
      return el('div', { class: 'ar-item' }, [
        el('span', { class: 'tag ' + (r.error || r.failed ? 'tag-red' : (r.replied ? 'tag-green' : 'tag-gray')) }, r.account || r.accountId),
        el('span', { class: 'small', style: 'margin-left:8px' }, r.error ? ('失败：' + r.error) : ('命中 ' + (r.matched || 0) + ' / 回 ' + (r.replied || 0) + ' / 待核实 ' + (r.pending || 0) + ' / 跳过 ' + (r.skipped || 0))),
      ]);
    })),
  ]) : null;

  return el('div', { class: 'card ar-card', id: scope }, [
    el('div', { class: 'ar-head' }, [
      el('div', {}, [
        el('div', { style: 'font-weight:600' }, L.tab + '自动回复'),
        el('div', { class: 'small' }, '命中关键词回一句；同一条' + L.peer + '默认只回一次。只处理已经读进来的' + L.tab + '（点上面「' + L.fetch + '」）。'),
      ]),
      el('div', { class: 'spacer' }),
      el('label', { class: 'ar-onwrap' }, [
        el('input', {
          type: 'checkbox',
          checked: conf.enabled ? 'checked' : null,
          onchange: function (e) { saveAutoReply({ enabled: !!e.target.checked }, k); },
        }),
        el('span', {}, '启用'),
      ]),
      el('button', { class: 'btn btn-sm', onclick: function () { rules.push({ keyword: '', reply: '', match: 'contains', on: true }); conf.rules = rules; renderPage(); } }, '+ 规则'),
      el('button', { class: 'btn btn-sm', onclick: function () { runAutoReplyNow(true, cur, k); } }, '演练一轮'),
      cur?.id&&dy().state.commentAcc===cur.id
        ?el('button', { class:'btn btn-sm btn-primary', disabled:conf.enabled&&cur.loginState==='ok'&&!cur.identityMismatch?null:'disabled',title:conf.enabled?'按规则回复当前账号':'请先启用规则', onclick:()=>runAutoReplyNow(false,cur,k) }, '按规则回复')
        :el('span',{class:'small'},cur?'先点选左侧账号，再按规则回复':'请到消息页选定账号后再回复'),
    ]),
    el('div', { class: 'ar-rows' }, rows.length ? rows : [el('div', { class: 'small' }, '还没有规则。点「+ 规则」，比如关键词「工合作」→「收到，方便说下预算吗」')]),
    el('div', { class: 'ar-probe-row' }, [
      el('input', { class: 'input', id: scope + 'Probe', placeholder: '拿一句话试一下匹配效果' }),
      el('button', {
        class: 'btn btn-sm',
        onclick: function () {
          const i = document.getElementById(scope + 'Probe');
          probeAutoReply(i ? i.value : '', k);
        },
      }, '试匹配'),
      el('button', { class: 'btn btn-sm', onclick: function () { saveAutoReply({}, k); } }, '保存规则'),
    ]),
    probeBox,
    el('div', { class: 'small', style: 'margin-top:6px' }, L.done + '：' + (ar.doneCount || 0)),
    last,
  ]);
}

// ---------------- 账号健康巡检 ----------------
function healthTag(a) {
  const { el } = dy();
  const h = a && a.health;
  if (!h) return el('span', { class: 'tag tag-gray' }, '未巡检');
  if (h.ok) return el('span', { class: 'tag tag-green', title: '最近巡检 ' + (h.at || '') }, '登录正常');
  return el('span', { class: 'tag tag-red', title: (h.message || '') + ' · ' + (h.at || '') }, '掉线');
}

function patrolState() {
  const { state } = dy();
  if (!state.patrol) state.patrol = { conf: null };
  return state.patrol;
}

function loadPatrolConf() {
  const { rpc, renderPage } = dy();
  const ps = patrolState();
  if (ps.conf !== null) return;
  ps.conf = { minutes: 0, lastAt: null };
  rpc('patrol.get').then(function (r) {
    ps.conf = r || { minutes: 0, lastAt: null };
    renderPage();
  }).catch(function () {});
}

function patrolSelect() {
  const { el, rpc, toast, renderPage } = dy();
  const ps = patrolState();
  loadPatrolConf();
  const minutes = (ps.conf && ps.conf.minutes) || 0;
  const opts = [[0, '自动巡检：关'], [120, '每 2 小时'], [360, '每 6 小时'], [1440, '每天一次']];
  // 后端被设成列表之外的值（比如手动调过接口）时，补一项，别显示成「关」
  if (minutes > 0 && !opts.some((o) => o[0] === minutes)) opts.push([minutes, '每 ' + minutes + ' 分钟']);
  return el('select', {
    class: 'select',
    style: 'width:132px;height:30px',
    title: ps.conf && ps.conf.lastAt ? ('上次巡检：' + String(ps.conf.lastAt).replace('T', ' ').slice(0, 16)) : '还没巡检过',
    onchange: async function (e) {
      const v = Number(e.target.value) || 0;
      try {
        const r = await rpc('patrol.set', { minutes: v });
        ps.conf = r || { minutes: v };
        toast(v ? ('已开启自动巡检：每 ' + v + ' 分钟') : '已关闭自动巡检');
      } catch (err) { toast(err.message); }
      renderPage();
    },
  }, opts.map(function (o) {
    return el('option', { value: String(o[0]), selected: minutes === o[0] ? 'selected' : null }, o[1]);
  }));
}

async function patrolAll() {
  const { el, rpc, toast, refresh, renderPage, modal } = dy();
  toast('巡检中…每个账号会开一次后台浏览器，可能要一会儿');
  try {
    const r = await rpc('health.check', {});
    await refresh();
    renderPage();
    const items = (r && r.items) || [];
    modal('账号巡检结果', el('div', {}, [
      el('div', { class: 'small', style: 'margin-bottom:8px' }, '共 ' + items.length + ' 个账号，需要处理 ' + items.filter(function (x) { return !x.ok; }).length + ' 个'),
      el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
        el('thead', {}, el('tr', {}, [el('th', {}, '账号'), el('th', {}, '平台'), el('th', {}, '结果'), el('th', {}, '说明')])),
        el('tbody', {}, items.map(function (x) {
          return el('tr', {}, [
            el('td', {}, x.name || x.accountId),
            el('td', {}, x.platform || '—'),
            el('td', {}, el('span', { class: 'tag ' + (x.ok ? 'tag-green' : 'tag-red') }, x.ok ? '正常' : '要处理')),
            el('td', { class: 'small' }, x.message || '—'),
          ]);
        })),
      ])),
    ]), [{ label: '知道了' }]);
  } catch (e) {
    toast(e.message);
  }
}

// ---------------- 通知中心 ----------------
function notifyState() {
  const { state } = dy();
  if (!state.notify) state.notify = { events: [], unread: 0, loaded: false, filter: 'all' };
  return state.notify;
}

function loadNotify() {
  const { rpc, renderPage } = dy();
  const st = notifyState();
  rpc('notify.list').then(function (r) {
    st.events = (r && r.events) || [];
    st.unread = (r && r.unread) || 0;
    st.loaded = true;
    updateNotifyBadge();
    if (state_currentRoute() === 'notify') renderPage();
  }).catch(function () {});
}

function state_currentRoute() {
  const { state } = dy();
  return state.active;
}

function updateNotifyBadge() {
  const st = notifyState();
  const dot = document.getElementById('notifyDot');
  if (!dot) return;
  const todo = (st.unread || 0) + Number(window.__reviewPending || 0);
        if (todo > 0) {
          dot.textContent = todo > 99 ? '99+' : String(todo);
          dot.title = '未处理通知 ' + (st.unread || 0) + ' 条 · 待判断复核 ' + Number(window.__reviewPending || 0) + ' 条';
          dot.hidden = false;
        } else {
          dot.hidden = true;
        }
}

function notiKindLabel(kind) {
  return ({
    health: '账号',
    task: '发布',
    comment: '评论',
    dm: '私信',
  trend: '数据',
  verify: '核对',
    precheck: '体检',
    digest: '汇总',
  })[kind] || '事件';
}

function pageNotify(box) {
  const { el, rpc, toast, renderPage, state, fmtTime, openTab } = dy();
  const st = notifyState();
  if (!st.loaded) loadNotify();
  const filters = [['all', '全部'], ['digest', '汇总'], ['health', '账号'], ['task', '发布'], ['verify', '核对'], ['precheck', '体检'], ['comment', '评论'], ['dm', '私信'], ['trend', '数据']];
  const list = st.events.filter(function (e) { return st.filter === 'all' || e.kind === st.filter; });

  const rows = list.map(function (e) {
    const dotCls = e.level === 'bad' ? 'noti-dot bad' : 'noti-dot';
    return el('div', { class: 'noti-row' }, [
      el('span', { class: 'tag ' + (e.level === 'bad' ? 'tag-red' : 'tag-gray') }, notiKindLabel(e.kind)),
      el('div', { class: 'noti-main' }, [
        el('div', { class: 'noti-title' }, e.title),
        el('div', { class: 'small' }, e.text),
        el('div', { class: 'small noti-meta' }, [e.account ? ('账号：' + e.account + ' · ') : '', e.at ? fmtTime(e.at) : '']),
      ]),
      el('div', { class: 'noti-acts' }, [
        e.action ? el('button', {
          class: 'btn btn-sm',
          onclick: function () {
            const parts = String(e.id || '').split(':');
            const tid = e.taskId || (parts.length > 1 ? parts[1] : null);
            const route = e.action.route;
            if (route === 'records' && tid && typeof window.focusTask === 'function') window.focusTask(tid,e.accountId);
            else if ((route === 'accounts' || route === 'panel') && typeof window.focusAccount === 'function') window.focusAccount((e.payload && e.payload.accountId) || (parts.length > 1 ? parts[1] : null));
            else if (route === 'comments' && typeof window.focusComment === 'function') window.focusComment((e.payload && e.payload.accountId) || (parts.length > 1 ? parts[1] : null), e.payload && e.payload.author, (e.payload && e.payload.text) || e.text, /私信/.test(e.title) ? 'dm' : 'comment');
            else openTab(route);
          },
        }, e.action.label) : null,
        el('button', {
          class: 'btn btn-sm btn-danger',
          onclick: async function () {
            try {
              await rpc('notify.dismiss', { ids: [e.id] });
              await loadNotify();
              renderPage();
            } catch (err) { toast(err.message); }
          },
        }, '忽略'),
      ]),
    ]);
  });

  const root = el('div', { id: 'pageNotify' }, [
    el('div', { class: 'page-head' }, [
      el('div', {}, [
        el('h2', {}, '通知中心'),
        el('div', { class: 'sub' }, '本地事件：掉线、发布失败、新评论/私信未处理。数据都在你自己机器上，不联网。'),
      ]),
      el('div', { class: 'spacer' }),
      el('div', { class: 'page-acts' }, [
        el('button', {
          class: 'btn btn-sm',
          onclick: async function () {
            try { await rpc('notify.read', {}); await loadNotify(); renderPage(); toast('已全部标为已读'); } catch (err) { toast(err.message); }
          },
        }, '全部已读'),
        el('button', {
          class: 'btn btn-sm btn-danger',
          onclick: async function () {
            try { await rpc('notify.dismiss', {}); await loadNotify(); renderPage(); toast('已清空通知'); } catch (err) { toast(err.message); }
          },
        }, '全部清空'),
      ]),
    ]),
    el('div', { class: 'segmented', style: 'margin-bottom:12px' }, filters.map(function (f) {
      return el('button', {
        class: st.filter === f[0] ? 'on' : '',
        onclick: function () { st.filter = f[0]; renderPage(); },
      }, f[1]);
    })),
    st.unread ? el('div', { class: 'small', style: 'margin-bottom:8px' }, '未读 ' + st.unread + ' 条') : null,
    rows.length ? el('div', { class: 'noti-list' }, rows) : el('div', { class: 'empty-simple' }, [
      el('div', { class: 'es-icon' }, '🔔'),
      el('div', {}, '暂时没有需要处理的事'),
      el('div', { class: 'small', style: 'margin-top:6px' }, '账号掉线、发布失败、抓取到的新评论/私信都会出现在这里'),
    ]),
  ]);
  box.appendChild(root);
  return root;
}

// ---------------- 数据看板 ----------------
function dashState() {
  const { state } = dy();
  if (!state.dash) state.dash = { weekly: null, loading: false };
  return state.dash;
}

function loadDash() {
  const { rpc, renderPage } = dy();
  const ds = dashState();
  if (ds.loading) return;
  ds.loading = true;
  Promise.all([
    rpc('report.weekly').catch(() => null),
    rpc('stats.history', { days: 30 }).catch(() => null),
  ]).then(function (out) {
    ds.weekly = out[0] || null;
    ds.history = (out[1] && out[1].list) || [];
    ds.loading = false;
    renderPage();
  }).catch(function () { ds.loading = false; });
}

function fmtDelta(n) {
  if(n==null||n===''||!Number.isFinite(Number(n)))return {text:'—',cls:''};
  const v = Number(n) || 0;
  if (v > 0) return { text: '+' + v.toLocaleString('zh-CN'), cls: 'up' };
  if (v < 0) return { text: v.toLocaleString('zh-CN'), cls: 'down' };
  return { text: '0', cls: '' };
}

// 极简 SVG 折线（不用图表库）
function sparkline(points, opts) {
  const { el } = dy();
  const o = opts || {};
  const w = o.width || 240;
  const h = o.height || 44;
  const vals = points.map((p) => Number(p) || 0);
  if (vals.length < 2) {
    return el('div', { class: 'spark-empty' }, '数据点不足（多抓几天才会成线）');
  }
  const min = Math.min.apply(null, vals);
  const max = Math.max.apply(null, vals);
  const span = max - min || 1;
  const stepX = w / (vals.length - 1);
  const coords = vals.map((v, i) => [i * stepX, h - 3 - ((v - min) / span) * (h - 8)]);
  const d = coords.map((c, i) => (i ? 'L' : 'M') + c[0].toFixed(1) + ' ' + c[1].toFixed(1)).join(' ');
  const area = d + ' L' + w + ' ' + h + ' L0 ' + h + ' Z';
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  const g = document.createElementNS(ns, 'path');
  g.setAttribute('d', area);
  g.setAttribute('fill', 'rgba(63,174,74,.12)');
  const line = document.createElementNS(ns, 'path');
  line.setAttribute('d', d);
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', '#3fae4a');
  line.setAttribute('stroke-width', '1.6');
  line.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(g);
  svg.appendChild(line);
  const lastDot = document.createElementNS(ns, 'circle');
  const last = coords[coords.length - 1];
  lastDot.setAttribute('cx', String(last[0]));
  lastDot.setAttribute('cy', String(last[1]));
  lastDot.setAttribute('r', '2.6');
  lastDot.setAttribute('fill', '#3fae4a');
  svg.appendChild(lastDot);
  return svg;
}

function kpi(label, value, hint, cls) {
  const { el } = dy();
  return el('div', { class: 'kpi' + (cls ? ' ' + cls : '') }, [
    el('div', { class: 'kpi-v' }, String(value)),
    el('div', { class: 'kpi-l' }, label),
    hint ? el('div', { class: 'kpi-h' }, hint) : null,
  ]);
}

// 失败归类看板
function faultsState() {
  const { state } = dy();
  state.faults = state.faults || { loaded: false, data: null };
  return state.faults;
}
async function loadFaults(cb) {
  const { rpc } = dy();
  const st = faultsState();
  try {
    st.data = await rpc('faults.report', { days: 7 });
    st.loaded = true;
    st.error = '';
  } catch (e) {
    st.loaded = true;
    st.error = e.message || String(e);
  }
  if (cb) cb();
}
function faultGo(it) {
  const { openTab, state, renderPage, toast } = dy();
  const key = (it && it.key) || 'other';
  if (key === 'login' || key === 'paused') { openTab('panel'); return; }
  if (key === 'structure') {
    openTab('tools');
    setTimeout(function () {
      const card = Array.prototype.find.call(document.querySelectorAll('.card'), function (c) { return c.innerText.indexOf('选择器体检') >= 0; });
      if (card) { card.scrollIntoView({ block: 'center' }); card.classList.add('focus-flash'); setTimeout(function () { card.classList.remove('focus-flash'); }, 3200); }
    }, 400);
    return;
  }
  // 剩下的都需要看发布记录里的现场
  openTab('records');
  state.recordsTab = 'sync';
  if (typeof renderPage === 'function') renderPage();
  if (it && it.examples && it.examples[0] && it.examples[0].taskId && typeof window.focusTask === 'function') {
    setTimeout(function () { window.focusTask(it.examples[0].taskId); }, 220);
  } else if (toast) { toast('已切到同步记录'); }
}
function faultCard() {
  const { el, renderPage, fmtTime } = dy();
  const st = faultsState();
  if (!st.loaded) loadFaults(function () { renderPage(); });
  const d = st.data || { days: 7, total: 0, items: [] };
  const list = (d.items || []).filter(function (x) { return x.count > 0; });
  const rows = list.map(function (it) {
    const ex = (it.examples || [])[0];
    return el('tr', {}, [
      el('td', {}, el('span', { class: 'tag ' + (it.key === 'network' ? 'tag-gray' : '') }, it.label)),
      el('td', { style: 'font-weight:600' }, String(it.count)),
      el('td', { class: 'small' }, ex ? (ex.message || '—') : '—'),
      el('td', { class: 'small' }, (it.accounts || []).map(function (a) { return a.name + ' ×' + a.count; }).join('、') || '—'),
      el('td', {}, el('button', { class: 'btn btn-sm', onclick: function () { faultGo(it); } }, it.action.label)),
    ]);
  });
  return el('div', { class: 'card' }, [
    el('div', { class: 'card-h' }, [
      el('div', { class: 'small', style: 'margin:2px 0 8px' }, (() => {
      let can = 0, gave = 0;
      (dy().state.tasks || []).forEach((t) => (t.results || []).forEach((r) => {
        if (r.ok) return;
        const st = String(r.state || '');
        if (st !== 'fail' && st !== 'paused' && st !== 'gave-up') return;
        if (st === 'gave-up' || Number(r.attempts || 0) >= 3) gave++; else can++;
      }));
      return '可重排 ' + can + ' 条 · 已放弃 ' + gave + ' 条（发布记录里可一键重排）';
    })()),
    el('h3', {}, '失败归类'),
      el('div', { class: 'small', style: 'margin-left:10px' }, '近 ' + d.days + ' 天共 ' + d.total + ' 条失败，按原因聚一下'),
      el('div', { class: 'grow' }),
      el('button', { class: 'btn btn-sm', onclick: function () { st.loaded = false; renderPage(); } }, '刷新'),
    ]),
    st.error ? el('div', { class: 'small', style: 'color:#b3261e' }, '读取失败：' + st.error) : null,
    !st.loaded ? el('div', { class: 'small' }, '正在统计…') : (rows.length
      ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
          el('thead', {}, el('tr', {}, ['原因', '条数', '典型报错', '涉及账号', '处理'].map(function (h) { return el('th', {}, h); }))),
          el('tbody', {}, rows),
        ]))
      : el('div', { class: 'empty-simple' }, [
          el('div', { class: 'es-icon' }, '✅'),
          el('div', {}, '近 ' + d.days + ' 天没有发布失败'),
        ])),
  ]);
}
function pageDash(box) {
  const { el, rpc, toast, refresh, renderPage, state, fmtTime, sizeText } = dy();
  const ds = dashState();
  if (typeof loadVerify === 'function' && !(state.verify && state.verify.review)) loadVerify(() => renderPage());
  if (typeof loadReview === 'function' && !(state.verify && state.verify.stats)) loadReview().then(() => renderPage()).catch(() => {});
  if (!ds.weekly && !ds.loading) loadDash();
  const w = ds.weekly || { tasks: 0, publishOk: 0, publishBad: 0, publishManual: 0, autoDm: 0, autoCmt: 0, accounts: [] };
  const hist = ds.history || [];

  const rows = (w.accounts || []).map(function (a) {
    const series = hist.filter(function (h) { return h.accountId === a.id; })
      .sort(function (x, y) { return String(x.day).localeCompare(String(y.day)); });
    // Never draw a continuous legacy sparkline through absent or rounded balances.
    const exactFan=h=>{
      const src=Object.hasOwn(h,'sources')?h.sources?.fans:h.source??h.method;
      const when=Object.hasOwn(h,'times')?h.times?.fans:h.at;
      return src==='后台'&&![h.source,h.method].some(v=>['报表','原记录','模拟'].includes(v))&&
       !h.simulated&&!h.demo&&!h.imported&&typeof when==='string'&&Number.isFinite(Date.parse(when))&&
       new Date(Date.parse(when)+28800000).toISOString().slice(0,10)===h.day&&
       Number.isSafeInteger(h.fans)&&h.fans>=0&&!h.approx?.fans;
    };
    const gap=a.platform==='demo'||series.some((h,i)=>!exactFan(h)||
      (i>0&&Date.parse(h.day)-Date.parse(series[i-1].day)!==86400000));
    const pts = gap?[]:series.map(function(h){return h.fans;});
    const d14 = fmtDelta(a.delta14 && a.delta14.fans);
    return el('tr', {}, [
      el('td', {}, a.name),
      el('td', {}, a.platform),
      el('td', {}, a.fans === null ? '—' : (a.approx?.fans?'约 ':'')+String(a.fans).replace(/\B(?=(\d{3})+(?!\d))/g, ',')),
      el('td', {}, a.likes === null ? '—' : (a.approx?.likes?'约 ':'')+String(a.likes).replace(/\B(?=(\d{3})+(?!\d))/g, ',')),
      el('td', {}, a.works === null ? '—' : (a.approx?.works?'约 ':'')+String(a.works)),
      el('td', {}, el('span', { class: 'delta ' + d14.cls }, d14.text)),
      el('td', {}, sparkline(pts, { width: 200, height: 38 })),
      el('td', { class: 'small' }, a.at ? fmtTime(a.at) : '未更新'),
      el('td', { class: 'small' }, (function () {
        const st2 = (state.verify && state.verify.stats) || null;
        const vx = st2 && st2.byAccount ? st2.byAccount[a.id] : null;
        if (!vx) return '—';
        const parts = [];
        if (vx.online) parts.push('在线 ' + vx.online);
        if (vx.manual) parts.push('人工 ' + vx.manual);
        if (vx.missing) parts.push('未找到 ' + vx.missing);
        if (vx.confirmed) parts.push('确认未发 ' + vx.confirmed);
        return parts.length ? parts.join(' · ') : '—';
      })()),
    ]);
  });

  const root = el('div', { id: 'pageDash' }, [
    el('div', { class: 'page-head' }, [
      el('div', {}, [
        el('h2', {}, '数据看板'),
        el('div', { class: 'sub' }, '本周概览 + 账号趋势（每次「更新数据」都会留一个点，趋势要攒几天才成形）'),
      ]),
      el('div', { class: 'spacer' }),
      el('div', { class: 'page-acts' }, [
        el('button', {
          class: 'btn btn-sm',
          onclick: async function () {
            const result=await rpc('center.run',{kind:'mine'});
            await refresh();
            ds.weekly = null;
            loadDash();
            toast('完成 '+result.ok+' 项，失败 '+result.fail+' 项，详情见数据中心');
          },
        }, '更新全部数据'),
        el('button', {
          class: 'btn btn-sm btn-primary',
          onclick: async function () {
            try {
              const r = await rpc('report.export');
              toast('已导出：' + r.file);
              await rpc('shell.openData', {});
            } catch (e) { toast(e.message); }
          },
        }, '导出周报 CSV'),
      ]),
    ]),
    el('div', { class: 'kpi-row' }, [
      kpi('本周发布任务', w.tasks),
      kpi('发布成功', w.publishOk, null, 'ok'),
      kpi('发布失败', w.publishBad, null, w.publishBad ? 'bad' : ''),
      kpi('待人工确认', w.publishManual),
      kpi('私信自动回复', w.autoDm),
      kpi('评论自动回复', w.autoCmt),
      kpi('待人工复核', (state.verify && state.verify.review && state.verify.review.pending) || 0, '发布后核对没找到、需要你判断', ((state.verify && state.verify.review && state.verify.review.pending) ? 'bad' : '')),
      kpi('核对未通过', (state.verify && state.verify.review && (state.verify.review.total || 0)) || 0, '复核队列里的总数（含已人工处理）'),
    ]),
    el('div', { class: 'card' }, [
      el('div', { class: 'small', style: 'margin-bottom:8px;font-weight:600;color:var(--text)' }, '账号趋势（粉丝）'),
      rows.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
        el('thead', {}, el('tr', {}, ['账号', '平台', '粉丝', '获赞', '作品', '近14天', '粉丝走势', '数据时间', '核对'].map(function (h) { return el('th', {}, h); }))),
        el('tbody', {}, rows),
      ])) : el('div', { class: 'empty-simple' }, [
        el('div', { class: 'es-icon' }, '📈'),
        el('div', {}, '还没有账号数据'),
        el('div', { class: 'small' }, '先在「账号空间」登录账号，再点右上角「更新全部数据」'),
      ]),
    ]),
    el('div', { class: 'card' }, (function () {
      const now2 = Date.now();
      const W = 7 * 864e5;
      const b = { cur: { ok: 0, bad: 0 }, prev: { ok: 0, bad: 0 } };
      (state.tasks || []).forEach(function (t) {
        const ts = new Date(t.createdAt || 0).getTime();
        if (!ts) return;
        const slot = (now2 - ts < W) ? b.cur : ((now2 - ts < 2 * W) ? b.prev : null);
        if (!slot) return;
        (t.results || []).forEach(function (r) {
          if (r.ok) slot.ok++;
          else if (r.state === 'manual' || r.state === 'cancelled') { /* 不计入成败 */ }
          else slot.bad++;
        });
      });
      const rateOf = function (x) { const s2 = x.ok + x.bad; return s2 ? Math.round(x.ok / s2 * 100) : 0; };
      const row = function (label, prev, cur, suffix) {
        const d = cur - prev;
        const arrow = d > 0 ? '\u2191' : d < 0 ? '\u2193' : '\u2192';
        const color = d > 0 ? '#1f9d55' : d < 0 ? '#e5484d' : '#8d938f';
        return el('div', { class: 'cmp-row' }, [
          el('div', { class: 'cmp-label' }, label),
          el('div', { class: 'cmp-prev' }, String(prev) + suffix),
          el('div', { class: 'cmp-cur' }, String(cur) + suffix),
          el('div', { class: 'cmp-delta', style: 'color:' + color }, arrow + ' ' + Math.abs(d) + suffix),
        ]);
      };
      const tp = b.prev.ok + b.prev.bad, tc = b.cur.ok + b.cur.bad;
      return [
        el('div', { class: 'card-h' }, [el('h3', {}, '本周 vs 上周'), el('div', { class: 'small' }, '按任务创建时间，对比最近 7 天与上一个 7 天')]),
        el('div', { class: 'cmp' }, [
          el('div', { class: 'cmp-row cmp-head' }, [el('div', {}, '指标'), el('div', {}, '上周'), el('div', {}, '本周'), el('div', {}, '变化')]),
          row('发布次数', tp, tc, ''),
          row('成功', b.prev.ok, b.cur.ok, ''),
          row('失败', b.prev.bad, b.cur.bad, ''),
          row('成功率', rateOf(b.prev), rateOf(b.cur), '%'),
        ]),
      ];
    })()),
    el('div', { class: 'card' }, [
      el('div', { class: 'small', style: 'margin-bottom:8px;font-weight:600;color:var(--text)' }, '近 7 天发布结果'),
      (function () {
        const days = [];
        const now = new Date();
        for (let i = 6; i >= 0; i--) {
          const d = new Date(now);
          d.setDate(now.getDate() - i);
          days.push({ key: d.toISOString().slice(0, 10), label: (d.getMonth() + 1) + '/' + d.getDate(), ok: 0, bad: 0, other: 0 });
        }
        let total = 0;
        (state.tasks || []).forEach(function (t) {
          const rs = t.results || [];
          if (!rs.length) return;
          const k = String(t.createdAt || '').slice(0, 10);
          const day = days.find(function (d) { return d.key === k; });
          rs.forEach(function (r) {
            total++;
            if (!day) return;
            if (r.ok) day.ok++;
            else if (r.state === 'manual' || r.state === 'cancelled') day.other++;
            else day.bad++;
          });
        });
        const max = Math.max(1, days.reduce(function (m, d) { return Math.max(m, d.ok + d.bad + d.other); }, 0));
        if (!total) {
          return el('div', { class: 'empty-simple' }, [el('div', { class: 'es-icon' }, '📊'), el('div', {}, '最近 7 天还没有发布结果'), el('div', { class: 'small' }, '去「一键发布」跑一次，这里就会有柱子')]);
        }
        return el('div', {}, [
          el('div', { class: 'bar7' }, days.map(function (d) {
            const sum = d.ok + d.bad + d.other;
            const h = Math.round((sum / max) * 96);
            return el('div', { class: 'bar7-col', title: d.label + '：成功 ' + d.ok + ' / 失败 ' + d.bad + (d.other ? ' / 其他 ' + d.other : '') }, [
              el('div', { class: 'bar7-num' }, sum ? String(sum) : ''),
              el('div', { class: 'bar7-stack', style: 'height:' + h + 'px' }, [
                d.ok ? el('div', { class: 'bar7-ok', style: 'flex:' + d.ok }) : null,
                d.bad ? el('div', { class: 'bar7-bad', style: 'flex:' + d.bad }) : null,
                d.other ? el('div', { class: 'bar7-other', style: 'flex:' + d.other }) : null,
              ]),
              el('div', { class: 'bar7-lb' }, d.label),
            ]);
          })),
          el('div', { class: 'bar7-legend' }, [
            el('span', {}, [el('i', { class: 'dot ok' }), '成功']),
            el('span', {}, [el('i', { class: 'dot bad' }), '失败']),
            el('span', {}, [el('i', { class: 'dot other' }), '人工/取消']),
          ]),
        ]);
      })(),
    ]),
    el('div', { class: 'card' }, [
      el('div', { class: 'small', style: 'margin-bottom:8px;font-weight:600;color:var(--text)' }, '账号成功率（近 7 天）'),
      (function () {
        const since = new Date(Date.now() - 7 * 86400000).toISOString();
        const byAcc = {};
        (state.tasks || []).forEach(function (t) {
          if (String(t.createdAt || '') < since) return;
          (t.results || []).forEach(function (r) {
            const aid = r.accountId || (t.accountIds || [])[0];
            if (!aid) return;
            byAcc[aid] = byAcc[aid] || { ok: 0, bad: 0 };
            if (r.ok) byAcc[aid].ok++;
            else if (r.state === 'manual' || r.state === 'cancelled') { /* 人工/取消不计入分母 */ }
            else byAcc[aid].bad++;
          });
        });
        const rows2 = Object.keys(byAcc).map(function (aid) {
          const a = (state.accounts || []).find(function (x) { return x.id === aid; }) || { name: aid, platform: '' };
          const ok = byAcc[aid].ok;
          const bad = byAcc[aid].bad;
          const total2 = ok + bad;
          return { a: a, ok: ok, bad: bad, total: total2, rate: total2 ? Math.round((ok / total2) * 100) : 0 };
        }).filter(function (x) { return x.total > 0; }).sort(function (x, y) { return y.total - x.total; });
        if (!rows2.length) {
          return el('div', { class: 'empty-simple' }, [el('div', { class: 'es-icon' }, '🏁'), el('div', {}, '近 7 天还没有可统计的发布结果')]);
        }
        return el('div', {}, rows2.map(function (r) {
          const cls = r.rate >= 80 ? 'ok' : (r.rate >= 50 ? 'warn' : 'bad');
          return el('div', { class: 'rate-row' }, [
            el('span', { class: 'pbadge p-' + (r.a.platform || 'demo') }, r.a.name),
            el('div', { class: 'rate-bar' }, el('div', { class: 'rate-fill ' + cls, style: 'width:' + r.rate + '%' })),
            el('span', { class: 'rate-num ' + cls }, r.rate + '%'),
            el('span', { class: 'small rate-sub' }, '成功 ' + r.ok + ' · 失败 ' + r.bad),
          ]);
        }));
      })(),
    ]),
    el('div', { class: 'card' }, [
      el('div', { class: 'small', style: 'margin-bottom:8px;font-weight:600;color:var(--text)' }, '周报导出'),
      el('div', { class: 'small' }, '导出的 CSV 里包含：本周概览、账号快照（粉丝/获赞/作品/近14天变化）、以及最近 500 条历史点。文件写在数据目录的 exports 下，Excel 直接打开（带 BOM，中文不乱码）。'),
    ]),
  ]);
  if (typeof faultCard === 'function') root.appendChild(faultCard());
  box.appendChild(root);
  return root;
}

// ---------------- 每日自动抓取数据 ----------------
function autoFetchState() {
  const { state } = dy();
  if (!state.autofetch) state.autofetch = { conf: null, loading: false, lastRes: null };
  return state.autofetch;
}

function loadAutoFetch(cb) {
  const { rpc } = dy();
  const st = autoFetchState();
  if (st.loading) return;
  st.loading = true;
  rpc('autofetch.get').then(function (c) {
    st.conf = c;
    st.loading = false;
    if (typeof cb === 'function') cb(c);
  }).catch(function () { st.loading = false; });
}

function limitsCard() {
  const { el, rpc, toast } = dy();
  const wrap = el('div', { class: 'card' });
  const head = el('div', { class: 'card-h' }, [el('h3', {}, '平台素材上限'), el('span', { class: 'spacer' }), el('button', { class: 'btn btn-sm', onclick: () => load() }, '刷新')]);
  const body = el('div', {});
  wrap.appendChild(head);
  wrap.appendChild(body);
  function row(pl, label, lim) {
    const sec = el('input', { class: 'input', type: 'number', min: '1', value: String(lim.videoMaxSec), style: 'width:130px' });
    const cnt = el('input', { class: 'input', type: 'number', min: '1', value: String(lim.imgMaxCount), style: 'width:110px' });
    return el('div', { class: 'hs-row', style: 'flex-wrap:wrap' }, [
      el('span', { class: 'hs-name', style: 'min-width:96px' }, label),
      el('span', { class: 'small' }, '视频 ≤'), sec,
      el('span', { class: 'small' }, '秒'),
      el('span', { class: 'small', style: 'margin-left:10px' }, '图片 ≤'), cnt,
      el('span', { class: 'small' }, '张'),
      el('button', { class: 'btn btn-sm', style: 'margin-left:auto', onclick: async () => {
        try {
          await rpc('media.limits.set', { platform: pl, videoMaxSec: Number(sec.value), imgMaxCount: Number(cnt.value) });
          toast(label + ' 的上限已保存');
          load();
        } catch (e) { toast(e.message); }
      } }, '保存'),
    ]);
  }
  async function load() {
    try {
      const d = await rpc('media.limits');
      body.innerHTML = '';
      body.appendChild(el('div', { class: 'small', style: 'margin-bottom:6px;color:#8d938f' }, '发布前「素材校验」按这里的上限判断；超长会先拦住（可强制继续）。'));
      const names = { xhs: '小红书', douyin: '抖音', gzh: '公众号', demo: '本地演练' };
      ['xhs', 'douyin', 'gzh', 'demo'].forEach((pl) => {
        const lim = Object.assign({}, d.defaults[pl] || {}, d.custom[pl] || {});
        body.appendChild(row(pl, names[pl] || pl, lim));
      });
    } catch (e) { body.appendChild(el('div', { class: 'small', style: 'color:#c0392b' }, '读取失败：' + e.message)); }
  }
  load();
  return wrap;
}
function autoFetchCard() {
  const { el, rpc, toast, fmtTime } = dy();
  const st = autoFetchState();
  const box = el('div', { class: 'card', style: 'margin-top:12px' });

  const enabled = el('input', { type: 'checkbox' });
  const time = el('input', { class: 'input', type: 'time', style: 'width:130px' });
  const lastLine = el('div', { class: 'small', style: 'margin-top:6px' }, '上次自动抓取：—');
  const resLine = el('div', { class: 'small', style: 'margin-top:4px;color:#5c6360' }, '');

  function fill(c) {
    enabled.checked = !!(c && c.enabled);
    time.value = (c && c.at) || '09:00';
    lastLine.textContent = '上次自动抓取：' + (c && c.lastRunAt ? fmtTime(c.lastRunAt) : '还没跑过');
  }

  const save = el('button', {
    class: 'btn btn-sm btn-primary',
    onclick: async function () {
      try {
        const c = await rpc('autofetch.set', { enabled: enabled.checked, at: time.value || '09:00' });
        fill(c);
        toast(c.enabled ? '已开启：每天 ' + c.at + ' 自动抓一次数据' : '已关闭自动抓取');
      } catch (e) { toast(e.message); }
    },
  }, '保存');

  const runNow = el('button', {
    class: 'btn btn-sm',
    onclick: async function () {
      runNow.disabled = true;
      resLine.textContent = '正在抓取，账号多的时候要等一会儿…';
      try {
        const r = await rpc('autofetch.runNow');
        st.lastRes = r;
        resLine.textContent = '完成：成功 ' + r.ok + ' 项，失败 ' + r.fail + ' 项，用时 ' + Math.round((r.ms || 0) / 1000) + ' 秒';
        loadAutoFetch(fill);
        toast('抓取完成');
      } catch (e) {
        resLine.textContent = '出错：' + e.message;
      } finally {
        runNow.disabled = false;
      }
    },
  }, '立即抓一次');

  box.appendChild(el('div', { style: 'font-weight:600;margin-bottom:8px' }, '每日自动抓取数据'));
  box.appendChild(el('div', { class: 'field' }, [
    el('label', {}, el('span', {}, [
      enabled,
      el('span', { style: 'margin-left:6px' }, '开启：每天到点自动抓一次粉丝/获赞/作品（程序需保持运行）'),
    ])),
    el('div', { class: 'field-row', style: 'margin-top:8px;align-items:center' }, [
      el('span', { class: 'small', style: 'width:70px' }, '时间'),
      time,
      save,
      runNow,
    ]),
    lastLine,
    resLine,
  ]));
  box.appendChild(el('div', { class: 'small' }, '抓到的数据会进入「数据看板」的历史点；如果发现掉粉、账号掉线、发布失败，会出现在通知中心。'));

  loadAutoFetch(fill);
  return box;
}

// ---------------- 发布前内容检查 ----------------
function riskListHtml(ck) {
  const { el } = dy();
  const wrap = el('div', {});
  wrap.appendChild(el('div', { class: 'small', style: 'margin-bottom:8px' }, '风险分 ' + ck.score + ' / 100（越高越容易被限流或判违规；这只是本地词表提示，不是平台判定）'));
  if (ck.html) {
    const pre = el('div', { class: 'risk-preview' });
    pre.innerHTML = ck.html;
    wrap.appendChild(pre);
  }
  const rows = (ck.hits || []).slice(0, 20).map(function (h) {
    return el('div', { class: 'risk-row' + (h.level === 'high' ? ' high' : '') }, [
      el('span', { class: 'risk-word' }, h.word),
      el('span', { class: 'tag ' + (h.level === 'high' ? 'tag-red' : 'tag-gray') }, h.category),
      el('span', { class: 'small' }, '第 ' + (h.index + 1) + ' 个字处 · ' + h.context),
    ]);
  });
  if (!rows.length) wrap.appendChild(el('div', { class: 'small' }, '没发现词表里的表述。'));
  else wrap.appendChild(el('div', { class: 'risk-list' }, rows));
  return wrap;
}

// 弹窗确认：返回 true 表示「仍然继续」
function confirmRisk(ck, title) {
  const { el, modal } = dy();
  return new Promise(function (resolve) {
    let decided = false;
    modal(title || '发布前检查', riskListHtml(ck), [
      { label: '返回修改', onClick: function () { decided = true; resolve(false); } },
      {
        label: '仍然继续', primary: true, onClick: function () { decided = true; resolve(true); },
      },
    ]);
    const foot = document.querySelector('#modalFoot');
    if (foot) {
      // 点右上角 × 或按 Esc 关闭时，视为「返回修改」
      const closeBtn = document.querySelector('#modalClose');
      if (closeBtn) {
        const old = closeBtn.onclick;
        closeBtn.onclick = function () {
          if (!decided) { decided = true; resolve(false); }
          if (typeof old === 'function') old();
          closeBtn.onclick = old;
        };
      }
    }
  });
}

// 检查并返回 true/false（false = 用户选择返回修改）
async function preflightContent(title, body) {
  const { rpc } = dy();
  let ck = null;
  try { ck = await rpc('content.check', { title: title || '', body: body || '', highlight: true }); } catch (e) { return true; }
  globalThis.__lastRisk = ck && ck.hits && ck.hits.length ? ck : null;
  if (!ck || ck.ok) return true;
  return confirmRisk(ck, '发布前检查：发现 ' + ck.hits.length + ' 处风险表述');
}

// 编辑器里的「检查一遍」
function checkDraftNow() {
  const { el, modal, state } = dy();
  const ed = (state.editor && state.editor.gzh) || {};
  const text = (ed.title || '') + '\n' + (ed.md || '');
  return dy().rpc('content.check', { title: ed.title || '', body: ed.md || '', highlight: true }).then(function (ck) {
    if (ck.ok) {
      modal('检查通过', el('div', {}, [
        el('div', {}, '没发现词表里的风险表述。'),
        el('div', { class: 'small', style: 'margin-top:6px' }, '共检查 ' + (text.length || 0) + ' 个字符；这只是本地词表，平台判定以平台为准。'),
      ]), [{ label: '好', primary: true }]);
    } else {
      modal('检查结果：' + ck.hits.length + ' 处', riskListHtml(ck), [{ label: '知道了', primary: true }]);
    }
  }).catch(function (e) { modal('检查失败', el('div', {}, e.message), [{ label: '关闭' }]); });
}

// ---------------- 检查词库 ----------------
function checkerState() {
  const { state } = dy();
  if (!state.checker) state.checker = { custom: [], defaults: [], word: '', level: 'high' };
  return state.checker;
}

function loadChecker() {
  const { rpc, renderPage, state } = dy();
  return rpc('checker.rules').then(function (r) {
    const conf = r.data || r;
    state.checker = Object.assign(checkerState(), { custom: conf.custom || [], defaults: conf.defaults || [] });
    if (state.active === 'tools') renderPage();
  }).catch(function () {});
}

function saveChecker(custom) {
  const { rpc, toast, state } = dy();
  return rpc('checker.rules.set', { custom: custom || [] }).then(function (r) {
    const conf = r.data || r;
    state.checker.custom = conf.custom || [];
    toast('词库已保存（自定义 ' + state.checker.custom.length + ' 个）');
    return conf;
  });
}

function checkerCard() {
  const { el, toast } = dy();
  const cur = checkerState();
  if (!cur.loaded) { cur.loaded = true; loadChecker(); }
  const rows = cur.custom.map(function (r, i) {
    return el('div', { class: 'dict-row' }, [
      el('span', { class: 'dict-word' }, r.word),
      el('span', { class: 'tag ' + (r.level === 'high' ? 'tag-red' : 'tag-gray') }, r.level === 'high' ? '高风险' : '中风险'),
      el('span', { class: 'small' }, r.category || '自定义'),
      el('button', {
        class: 'btn btn-sm btn-danger',
        onclick: function () {
          const next = cur.custom.slice();
          next.splice(i, 1);
          saveChecker(next).then(function () { dy().renderPage(); }).catch(function (e) { toast(e.message); });
        },
      }, '删'),
    ]);
  });
  const wordInput = el('input', {
    class: 'input',
    style: 'width:200px',
    placeholder: '加一个你自己的敏感词',
    value: cur.word || '',
    oninput: function (e) { cur.word = e.target.value; },
  });
  const levelSel = el('select', {
    class: 'select',
    style: 'width:110px',
    onchange: function (e) { cur.level = e.target.value; },
  }, [
    el('option', { value: 'high', selected: cur.level !== 'mid' ? 'selected' : null }, '高风险'),
    el('option', { value: 'mid', selected: cur.level === 'mid' ? 'selected' : null }, '中风险'),
  ]);
  return el('div', { class: 'card', style: 'margin-top:12px' }, [
    el('div', { class: 'row-between' }, [
      el('div', {}, [
        el('div', { style: 'font-weight:600' }, '检查词库'),
        el('div', { class: 'small' }, '内置六类词表之外，加你自己行业里容易被判违规的词；只在本机生效，不联网。'),
      ]),
      el('div', {}, [
        el('div', { class: 'small' }, '内置：' + (cur.defaults || []).map(function (d) { return d.category + ' ' + d.count; }).join(' · ')),
      ]),
    ]),
    el('div', { class: 'row', style: 'margin-top:10px;gap:8px;flex-wrap:wrap' }, [
      wordInput,
      levelSel,
      el('button', {
        class: 'btn btn-sm btn-primary',
        onclick: function () {
          const w = String(cur.word || '').trim();
          if (!w) return toast('先填一个词');
          if (cur.custom.some(function (r) { return r.word === w; })) return toast('这个词已经在里面了');
          const next = cur.custom.concat([{ word: w, level: cur.level || 'high', category: '自定义' }]);
          cur.word = '';
          saveChecker(next).then(function () { dy().renderPage(); }).catch(function (e) { toast(e.message); });
        },
      }, '加进去'),
    ]),
    rows.length ? el('div', { class: 'dict-list' }, rows) : el('div', { class: 'small', style: 'margin-top:8px' }, '还没有自定义词。'),
  ]);
}

// 任务上的风险摘要（发布记录用）
function riskDigest(risk) {
  const { el } = dy();
  if (!risk) return el('div', { class: 'small' }, '发布前没有风险提示。');
  return el('div', {}, [
    el('div', {}, '风险分 ' + risk.score + ' / 100，命中 ' + risk.count + ' 处'),
    el('div', { class: 'small', style: 'margin-top:4px' }, (risk.words || []).join('、')),
  ]);
}

// ---------------- 账号分组 ----------------
function groupState() {
  const { state } = dy();
  if (!state.groups) state.groups = { names: [], groups: [], loaded: false };
  return state.groups;
}

async function loadGroups() {
  const { rpc } = dy();
  const g = groupState();
  try {
    const r = await rpc('groups.list');
    g.groups = r.groups || [];
    g.names = r.names || [];
    g.loaded = true;
  } catch (e) { /* 静默：分组只是辅助功能 */ }
  return g;
}

// 给发布页/批量排期复用：点分组 = 勾选该组所有账号（再点一次取消该组）
function groupChips(targetIds, onChange) {
  const { el } = dy();
  const g = groupState();
  if (!g.names.length) return el('div', { class: 'small' }, '还没有分组：到「账号空间 → 新建列表」里建一个，之后这里能一键勾选整组。');
  return el('div', { class: 'group-chips' }, g.names.map(function (name) {
    const ids = (g.groups.find((x) => x.name === name) || {}).accounts || [];
    const on = ids.length && ids.every((id) => targetIds.indexOf(id) >= 0);
    return el('button', {
      class: 'chip' + (on ? ' on' : ''),
      title: ids.length ? '组内 ' + ids.length + ' 个账号' : '空分组',
      onclick: function () {
        if (on) {
          ids.forEach((id) => { const i = targetIds.indexOf(id); if (i >= 0) targetIds.splice(i, 1); });
        } else {
          ids.forEach((id) => { if (targetIds.indexOf(id) < 0) targetIds.push(id); });
        }
        onChange();
      },
    }, name + (ids.length ? ' · ' + ids.length : ' · 空'));
  }));
}

// 账号卡片上的「分组」按钮：勾选式弹窗
async function editAccountGroups(acc) {
  await loadGroups();
  const { el, rpc, modal, toast, renderPage } = dy();
  const g = groupState();
  const chosen = (acc.groups || []).slice();
  const box = el('div', {});
  const input = el('input', { class: 'input', placeholder: '输入新分组名，回车添加', style: 'max-width:260px' });
  const wrap = el('div', { class: 'group-pick' });
  function draw() {
    wrap.innerHTML = '';
    const names = Array.from(new Set(g.names.concat(chosen)));
    if (!names.length) wrap.appendChild(el('div', { class: 'small' }, '还没有分组，下面输入一个名字新建。'));
    names.forEach(function (name) {
      const on = chosen.indexOf(name) >= 0;
      wrap.appendChild(el('label', { class: 'group-pick-row' }, [
        el('input', {
          type: 'checkbox',
          checked: on ? 'checked' : null,
          onchange: function (ev) {
            const i = chosen.indexOf(name);
            if (ev.target.checked && i < 0) chosen.push(name);
            if (!ev.target.checked && i >= 0) chosen.splice(i, 1);
          },
        }),
        el('span', {}, name),
      ]));
    });
  }
  input.addEventListener('keydown', async function (ev) {
    if (ev.key !== 'Enter') return;
    const v = input.value.trim();
    if (!v) return;
    try {
      await rpc('groups.add', { names: [v] });
      if (chosen.indexOf(v) < 0) chosen.push(v);
      input.value = '';
      await loadGroups();
      draw();
    } catch (e) { toast(e.message); }
  });
  box.appendChild(el('div', { class: 'small', style: 'margin-bottom:8px' }, '勾上就属于这个分组；一个账号可以同时属于多个组。'));
  box.appendChild(wrap);
  box.appendChild(el('div', { style: 'margin-top:10px' }, [input]));
  draw();
  modal('分组：' + acc.name, box, [
    { label: '取消' },
    {
      label: '保存',
      primary: true,
      onClick: async function () {
        try {
          await rpc('accounts.groups', { id: acc.id, groups: chosen });
          await loadGroups();
          await dy().refresh();
          renderPage();
          toast('已保存分组');
        } catch (e) { toast(e.message); }
      },
    },
  ]);
}

// 分组管理（新建/改名/删除 + 每组账号数）
async function manageGroups() {
  await loadGroups();
  const { el, rpc, modal, toast, refresh, renderPage } = dy();
  const g = groupState();
  const box = el('div', {});
  const input = el('input', { class: 'input', placeholder: '新分组名', style: 'max-width:220px' });
  const rows = el('div', { class: 'group-manage' });
  function draw() {
    rows.innerHTML = '';
    if (!g.groups.length) rows.appendChild(el('div', { class: 'small' }, '还没有分组。'));
    g.groups.forEach(function (item) {
      const nameInput = el('input', { class: 'input', value: item.name, style: 'max-width:180px' });
      rows.appendChild(el('div', { class: 'group-manage-row' }, [
        nameInput,
        el('span', { class: 'small' }, item.count + ' 个账号'),
        el('button', {
          class: 'btn btn-sm',
          onclick: async function () {
            try {
              await rpc('groups.rename', { from: item.name, to: nameInput.value.trim() });
              await loadGroups(); draw(); await refresh(); renderPage();
            } catch (e) { toast(e.message); }
          },
        }, '改名'),
        el('button', {
          class: 'btn btn-sm btn-danger',
          onclick: async function () {
            if (!window.confirm('删除分组「' + item.name + '」？账号本身不会被删。')) return;
            try {
              await rpc('groups.remove', { name: item.name });
              await loadGroups(); draw(); await refresh(); renderPage();
              toast('已删除分组');
            } catch (e) { toast(e.message); }
          },
        }, '删除'),
      ]));
    });
  }
  box.appendChild(el('div', { style: 'display:flex;gap:8px;align-items:center' }, [
    input,
    el('button', {
      class: 'btn btn-sm btn-primary',
      onclick: async function () {
        const v = input.value.trim();
        if (!v) return toast('先写个分组名');
        try {
          await rpc('groups.add', { names: [v] });
          input.value = '';
          await loadGroups(); draw(); await refresh(); renderPage();
          toast('已新建分组');
        } catch (e) { toast(e.message); }
      },
    }, '新建'),
  ]));
  box.appendChild(el('div', { style: 'margin-top:12px' }, [rows]));
  draw();
  modal('账号分组', box, [{ label: '关闭', primary: true }]);
}

// ---------------- 内容模板 ----------------
function tplState() {
  const { state } = dy();
  if (!state.templates) state.templates = { list: [], loaded: false };
  return state.templates;
}

async function loadTemplates() {
  const { rpc } = dy();
  const st = tplState();
  try {
    const r = await rpc('templates.list');
    st.list = (r.data || r || []).slice();
    st.loaded = true;
  } catch (e) {
    st.list = [];
  }
  return st.list;
}

// 把模板套进某个发布页（kind: 'video' | 'article' | 'image'）
async function applyTemplate(tplId, pubKind) {
  const { rpc, toast, state, renderPage, openTab } = dy();
  try {
    const r = await rpc('templates.use', { id: tplId });
    const t = r.data || r;
    const key = 'pub-' + (pubKind || t.kind || 'video');
    const route = t.kind === 'article' ? 'pub-article' : (t.kind === 'image' ? 'pub-image' : 'pub-video');
    if (!await window.DY.confirmEditorSwitch(route)) return;
    if (route!=='pub-article') delete state.pub[route];
    if (!state.pub[route]) state.pub[route] = { media: [], title: '', body: '', tags: '', accountIds: [], scheduledAt: '', step: 'hero', draftId: null };
    const pub = state.pub[route];
    pub.title = t.title || '';
    pub.body = t.body || '';
    pub.tags = (Array.isArray(t.tags) ? t.tags.join(' ') : (t.tags || ''));
    if (t.media && t.media.length) {
      pub.media = t.media.slice();
      pub.step = 'form';
    }
    if ((t.groups || []).length) {
      const ids = (state.accounts || []).filter((x) => (x.groups || []).some((g) => t.groups.indexOf(g) >= 0)).map((x) => x.id);
      if (ids.length) pub.accountIds = Array.from(new Set(ids));
    }
    if (state.pub[route] !== pub) state.pub[route] = pub;
    openTab(route);
    renderPage();
    toast('已套用模板「' + t.name + '」' + ((t.groups || []).length && pub.accountIds.length ? ('，已勾选目标分组账号 ' + pub.accountIds.length + ' 个') : '') + (t.missing ? '（有 ' + t.missing + ' 个素材文件不在了，已跳过）' : ''));
  } catch (e) {
    toast(e.message);
  }
}

// 发布页顶部的「从模板载入」下拉
function templateSelect(pubKind) {
  const { el } = dy();
  const st = tplState();
  const sel = el('select', { class: 'select' });
  sel.appendChild(el('option', { value: '' }, st.list.length ? ('— 从模板载入（' + st.list.length + ' 套）—') : '— 还没有模板 —'));
  st.list.forEach(function (t) {
    const kindName = t.kind === 'article' ? '文章' : (t.kind === 'image' ? '图文' : '视频');
    sel.appendChild(el('option', { value: t.id }, t.name + ' · ' + kindName + ' · ' + (t.media || []).length + ' 素材'));
  });
  sel.addEventListener('change', function () {
    if (!sel.value) return;
    applyTemplate(sel.value, pubKind);
    sel.value = '';
  });
  return sel;
}

// 草稿箱里的模板区块
  const PLAT_CN = { demo: '本地演练', xhs: '小红书', douyin: '抖音', gzh: '公众号' };

function scheduleByTemplate(t) {
  const { el, rpc, toast, modal } = dy();
  const pad = function (n) { return n < 10 ? '0' + n : String(n); };
  const dft = new Date(); dft.setDate(dft.getDate() + 1); dft.setHours(10, 0, 0, 0);
  const iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const dt = el('input', { type: 'datetime-local', class: 'input', value: iso(dft) });
  const gap = el('input', { class: 'input', type: 'number', value: '30', min: '1', max: '600' });
  const selected=new Set();
  const ready=(dy().state.accounts||[]).filter(a=>a.loginState==='ok'&&['demo','xhs','douyin'].includes(a.platform)&&t.platforms?.includes(a.platform)&&!(Date.parse(a.pauseUntil)>Date.now())&&a.health?.ok!==false);
  const body = el('div', {}, [
    el('div',{class:'field'},[el('label',{},ready.length?'勾选本次排期账号':'模板暂无可用账号'),...ready.map(a=>el('label',{},[el('input',{type:'checkbox',onchange:e=>e.target.checked?selected.add(a.id):selected.delete(a.id)}),a.name+' · '+a.platform]))]),
    el('div', { class: 'field' }, [el('label', {}, '第一条从什么时候开始'), dt, el('div', { class: 'hint' }, '按模板记录的平台各生成一条任务')]),
    el('div', { class: 'field' }, [el('label', {}, '平台之间间隔（分钟）'), gap, el('div', { class: 'hint' }, '同一套内容在不同平台错峰发出，避免同一分钟连着发')]),
  ]);
  modal('按模板排期：' + t.name, body, [
    { label: '取消' },
    { label: '生成排期', primary: true, onClick: async function () {
      if(!selected.size){toast('请先勾选账号');return true;}
      document.getElementById('modal').classList.add('hidden');
      const at = new Date(dt.value);
      if (!dt.value || isNaN(at.getTime())) return toast('先选个时间');
      try {
        const r = await rpc('tasks.batchByTemplate', { templateId: t.id,accountIds:[...selected], at: at.toISOString(), gapMinutes: Number(gap.value) || 30 });
        toast('已按模板排期：' + r.count + ' 条' + (r.skipped && r.skipped.length ? '，跳过 ' + r.skipped.length + ' 个平台' : ''));
        await dy().refresh();
        dy().openTab('records');
      } catch (e) { toast('排期失败：' + e.message); }
    } },
  ]);
}

function templateCard() {
  const { el, rpc, toast, renderPage } = dy();
  const st = tplState();
  const rows = st.list.map(function (t) {
    const kindName = t.kind === 'article' ? '文章' : (t.kind === 'image' ? '图文' : '视频');
    return el('div', { class: 'tpl-row' }, [
      el('div', { class: 'tpl-name' }, t.name),
      el('span', { class: 'tag tag-gray' }, kindName),
      el('span', { class: 'small' }, (t.media || []).length + ' 个素材'),
      (t.platforms && t.platforms.length) ? el('span', { class: 'tag tag-blue' }, '多平台·' + t.platforms.map(function (k) { return PLAT_CN[k] || k; }).join('/')) : null,
      el('span', { class: 'small' }, String(t.tags || '').slice(0, 24)),
      el('div', { style: 'margin-left:auto;display:flex;gap:6px' }, [
        el('button', { class: 'btn btn-sm', onclick: function () { applyTemplate(t.id, t.kind); } }, '套用到发布'),
        (t.platforms && t.platforms.length) ? el('button', { class: 'btn btn-sm', onclick: function () { scheduleByTemplate(t); } }, '按模板排期') : null,
        el('button', {
          class: 'btn btn-sm btn-danger',
          onclick: async function () {
            try {
              await rpc('templates.remove', { id: t.id });
              await loadTemplates();
              toast('已删除模板');
              renderPage();
            } catch (e) { toast(e.message); }
          },
        }, '删'),
      ]),
    ]);
  });
  return el('div', { class: 'card' }, [
    el('div', { style: 'display:flex;align-items:center;gap:8px;margin-bottom:8px' }, [
      el('div', { style: 'font-weight:600' }, '内容模板'),
      el('div', { class: 'small' }, '把标题/正文/话题/素材存成骨架，下次一键套用'),
      el('div', { style: 'margin-left:auto' }, [
        el('button', { class: 'btn btn-sm', onclick: function () { dy().openTab('pub-video'); } }, '去发布页建'),
      ]),
    ]),
    rows.length ? el('div', { class: 'tpl-list' }, rows) : el('div', { class: 'small' }, '还没有模板：在发布页填好内容后点「存为模板」。'),
  ]);
}

// 发布页的「存为模板」按钮
function saveAsTemplate(pubKind) {
  const { el, rpc, toast, state, modal } = dy();
  const key = String(pubKind || '').indexOf('pub-') === 0 ? pubKind : ('pub-' + (pubKind || 'video'));
  const pub = state.pub[key];
  if (!pub) return;
  if (!pub.media.length) return toast('先选择文件再存模板');
  const nameIn = el('input', { class: 'input', value: (pub.title || '未命名模板').slice(0, 40), placeholder: '模板名字，例如「小红书日常口播」' });
  const tplGroups = new Set();
  const groupBox = el('div', { class: 'group-chips' }, (dy().state.uploadTagAll, (dy().state.groups && dy().state.groups.names) || []).map((g) => el('button', { class: 'chip', onclick: (e) => { if (tplGroups.has(g)) { tplGroups.delete(g); e.currentTarget.classList.remove('on'); } else { tplGroups.add(g); e.currentTarget.classList.add('on'); } } }, g)));
  modal('存为内容模板', el('div', {}, [
    el('div', { class: 'field' }, [el('label', {}, '模板名字'), nameIn]),
    el('div', { class: 'field' }, [el('label', {}, '目标分组（套用时自动勾选这些账号）'), groupBox]),
    el('div', { class: 'small' }, '会保存：标题、正文、话题、' + pub.media.length + ' 个素材的路径。素材文件不会复制，删了素材模板里就少了那一项。'),
  ]), [
    { label: '取消' },
    {
      label: '保存模板',
      primary: true,
      onClick: async function () {
        try {
          await rpc('drafts.save', {
            draft: {
              id: pub.draftId || undefined,
              title: pub.title || (pub.media[0] ? pub.media[0].name : '未命名内容'),
              body: pub.body,
              tags: pub.tags,
              media: pub.media.map(function (m) { return m.path; }),
              saveAsTemplate: true,
              templateName: nameIn.value,
              kind: pubKind,
              groups: Array.from(tplGroups),
            },
          });
          await loadTemplates();
          toast('已存为模板');
          dy().renderPage();
        } catch (e) { toast(e.message); }
      },
    },
  ]);
}

// ---------------- 导入数据（恢复） ----------------
function importState() {
  const { state } = dy();
  if (!state.import) state.import = { files: [], path: '', diff: null };
  return state.import;
}

async function loadImportFiles() {
  const { rpc } = dy();
  const st = importState();
  try {
    const r = await rpc('backup.files');
    st.files = r.data || r || [];
    if (!st.path && st.files.length) st.path = st.files[0].path;
  } catch (e) {
    st.files = [];
  }
  return st.files;
}

function diffTable(d) {
  const { el } = dy();
  const names = { accounts: '账号', drafts: '内容', tasks: '任务', templates: '模板', statsHistory: '历史点' };
  const rows = Object.keys(names).filter(function (k) { return d[k]; }).map(function (k) {
    const x = d[k];
    return el('tr', {}, [
      el('td', {}, names[k]),
      el('td', {}, String(x.incoming)),
      el('td', {}, x.add ? ('+' + x.add) : '0'),
      el('td', {}, x.update ? String(x.update) : '0'),
      el('td', {}, String(x.current)),
    ]);
  });
  const st = d.settings || {};
  return el('div', {}, [
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
      el('thead', {}, el('tr', {}, ['类型', '文件里', '将新增', '将更新', '本地现有'].map(function (h) { return el('th', {}, h); }))),
      el('tbody', {}, rows),
    ])),
    el('div',{class:'small'},'保留本机账号、分组、登录状态和运行设置。只增加缺少的分组与账号，新账号需登录。'),
    el('div',{class:'small'},'旧排期不会自动执行。导入会更新同名编号的内容和模板，待发稿件除外。'),
  ]);
}

async function previewImport(path) {
  const { rpc, toast, modal, el } = dy();
  const st = importState();
  const p = String(path || st.path || '').trim();
  if (!p) return toast('先选一个 JSON 文件');
  try {
    const r = await rpc('backup.import', { path: p, dryRun: true });
    const d = r.data || r;
    st.diff = d.diff;
    st.path = d.file;
    modal('导入预览：' + String(d.file).split(/[\\/]/).pop(), diffTable(d.diff), [
      { label: '取消' },
      {
        label: '确认导入',
        primary: true,
        onClick: function () { return doImport(false); },
      },
    ]);
  } catch (e) {
    toast(e.message);
  }
}

async function doImport(includeAiKey) {
  const { rpc, toast, refresh, renderPage } = dy();
  const st = importState();
  try {
    const r = await rpc('backup.import', { path: st.path, includeAiKey: !!includeAiKey });
    const res = (r.data || r).result || {};
    const parts = Object.keys(res).map(function (k) { return k + ' +' + (res[k].add || 0) + '/↻' + (res[k].update || 0); });
    toast('导入完成：' + parts.join('，'));
    await refresh();
    renderPage();
  } catch (e) {
    toast(e.message);
  }
}

function importCard() {
  const { el, toast } = dy();
  const st = importState();
  const sel = el('select', { class: 'select' });
  if (!st.files.length) sel.appendChild(el('option', { value: '' }, '（数据目录里还没有导出文件）'));
  st.files.forEach(function (f) {
    sel.appendChild(el('option', { value: f.path }, f.name + ' · ' + Math.round((f.size || 0) / 1024) + ' KB'));
  });
  sel.addEventListener('change', function () { st.path = sel.value; });
  const pathIn = el('input', { class: 'input', value: st.path || '', placeholder: '或者直接填 JSON 的完整路径' });
  pathIn.addEventListener('input', function () { st.path = pathIn.value.trim(); });
  return el('div', { class: 'card' }, [
    el('div', { style: 'display:flex;align-items:center;gap:8px;margin-bottom:10px' }, [
      el('div', { style: 'font-weight:600' }, '导入数据（恢复）'),
      el('div', { class: 'small' }, '选一个之前导出的 JSON，先看差异再决定要不要合并'),
      el('div', { style: 'margin-left:auto' }, [
        el('button', { class: 'btn btn-sm', onclick: async function () { await loadImportFiles(); dy().renderPage(); } }, '刷新文件列表'),
      ]),
    ]),
    el('div', { class: 'field' }, [el('label', {}, '数据目录里的导出文件'), sel]),
    el('div', { class: 'field' }, [el('label', {}, '文件路径'), pathIn]),
    el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
      el('button', { class: 'btn btn-sm btn-primary', onclick: function () { previewImport(pathIn.value); } }, '检查差异'),
      el('button', {
        class: 'btn btn-sm',
        onclick: async function () {
          const { rpc, toast: t } = dy();
          try { const r = await rpc('export.data'); t('已导出：' + (r.data || r).path); await loadImportFiles(); dy().renderPage(); } catch (e) { t(e.message); }
        },
      }, '先导出一份备份'),
    ]),
    el('div', { class: 'small', style: 'margin-top:8px' }, '备份不包含浏览器会话。新导入的账号需要重新登录。'),
  ]);
}

/* ---------------- 本机资料备份 ---------------- */

function packState() {
  const { state } = dy();
  if (!state.pack) state.pack = { includeProfiles: false, est: null, list: [], loaded: false, busy: false };
  return state.pack;
}

function packSize(n) {
  const v = Number(n) || 0;
  if (v >= 1024 * 1024 * 1024) return (v / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  if (v >= 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + ' MB';
  if (v >= 1024) return Math.round(v / 1024) + ' KB';
  return v + ' B';
}

async function loadPack(cb) {
  const { rpc } = dy();
  const st = packState();
  try { st.list = await rpc('pack.list'); } catch (e) { st.list = []; }
  try { st.est = await rpc('pack.estimate', { includeProfiles: st.includeProfiles }); } catch (e) { st.est = null; }
  st.loaded = true;
  if (typeof cb === 'function') cb();
}

function packEstimateText(est) {
  if (!est || !est.total) return '还没估算';
  const all = (est.items || []).filter((x) => x.files > 0).map((x) => x.name + ' ' + packSize(x.bytes));
  const parts = all.slice(0, 3).join('、') + (all.length > 3 ? ' 等 ' + all.length + ' 项' : '');
  return '约 ' + est.total.files + ' 个文件 / ' + packSize(est.total.bytes) + (parts ? '（' + parts + '）' : '');
}

async function createPack() {
  const { rpc, toast, renderPage } = dy();
  const st = packState();
  if (st.busy) return;
  st.busy = true;
  toast('正在打包，稍等…');
  try {
    const r = await rpc('pack.create', { includeProfiles: st.includeProfiles });
    toast('已备份：' + r.name + '（' + packSize(r.size) + '，' + r.ms + ' ms）');
    await loadPack(() => renderPage());
  } catch (e) {
    toast('打包失败：' + e.message);
  } finally {
    st.busy = false;
  }
}

async function restorePack(path) {
  const { rpc, el, toast, modal, renderPage, refresh } = dy();
  let info = null;
  try {
    info = await rpc('pack.inspect', { path: path });
  } catch (e) {
    return toast('打不开这个备份：' + e.message);
  }
  const lines = [
    '备份文件：' + info.name + '（' + packSize(info.size) + '，' + info.entries + ' 个条目）',
    '包含：' + (info.top || []).map(n=>({'douya-data.json':'账号和稿件','studio-official.json':'开放接口数据','studio-observations.json':'观测数据'}[n]||n)).join('、'),
    '',
    '恢复时保留本机账号、分组、会话和运行设置。旧授权、浏览器档案与旧开放接口数据将跳过。',
    '旧排期不会执行。恢复将覆盖稿件、任务、观测数据及同名素材，请先自行备份。',
    '恢复前请关掉「账号空间」里所有正在运行的会话。',
  ];
  modal('恢复备份：' + info.name, el('div', { class: 'small', style: 'white-space:pre-wrap;line-height:1.8' }, lines.join('\n')), [
    { label: '取消' },
    {
      label: '确认恢复',
      primary: true,
      onClick: async () => {
        try {
          const r = await rpc('pack.restore', { path: path });
          toast('已恢复：' + r.info.name + '（' + r.ms + ' ms）。建议重启客户端再操作');
          await loadPack();
          await refresh();
          renderPage();
        } catch (e) {
          toast('恢复失败：' + e.message);
        }
        return true;
      },
    },
  ]);
}


function cleanupCard() {
  const { el, rpc, toast, modal } = dy();
  const body = el('div', {}, [el('div', { class: 'small' }, '点「检查」看有哪些看着像测试/演示的数据，勾选后才会删。')]);
  const out = el('div', { style: 'margin-top:10px;max-height:340px;overflow:auto' });
  body.appendChild(out);
  const found = { drafts: [], tasks: [] };
  const withTasks = el('input', { type: 'checkbox', checked: true });
  const bar = el('div', { style: 'display:flex;align-items:center;gap:10px;margin:6px 0 2px;flex-wrap:wrap' }, [
    el('label', { class: 'small', style: 'display:flex;align-items:center;gap:4px' }, [withTasks, '一并删掉这些草稿关联的任务']),
    el('button', { class: 'btn btn-sm', onclick: function () { Array.prototype.forEach.call(out.querySelectorAll('input[type=checkbox]'), function (x) { x.checked = true; }); } }, '全选'),
    el('button', { class: 'btn btn-sm', onclick: function () { Array.prototype.forEach.call(out.querySelectorAll('input[type=checkbox]'), function (x) { x.checked = false; }); } }, '全不选'),
  ]);
  body.appendChild(bar);
  const scanner = async function () {
    out.innerText = '正在扫描…';
    try {
      const r = await rpc('cleanup.preview');
      found.drafts = r.drafts || [];
      found.tasks = r.tasks || [];
      out.innerHTML = '';
      out.appendChild(el('div', { class: 'small', style: 'margin-bottom:6px' }, '草稿 ' + r.totals.drafts + ' 条里命中 ' + r.totals.draftsHit + ' 条；任务 ' + r.totals.tasks + ' 条里命中 ' + r.totals.tasksHit + ' 条'));
      if (!found.drafts.length && !found.tasks.length) { out.appendChild(el('div', { class: 'empty-simple' }, '没有发现测试数据，很干净')); return; }
      found.drafts.forEach(function (d) {
        const cb = el('input', { type: 'checkbox', checked: true, 'data-id': d.id, 'data-kind': 'draft' });
        out.appendChild(el('label', { class: 'pick-row' }, [cb, el('span', { class: 'pick-name' }, d.title), el('span', { class: 'small', style: 'color:#8d938f' }, d.reason || ''), el('span', { class: 'tag tag-gray' }, '草稿'), el('span', { class: 'tag' }, d.kind)]));
      });
      if (found.tasks.length > 80) out.appendChild(el('div', { class: 'small', style: 'color:#8d938f;margin:6px 0 2px' }, '任务只列出前 80 条（共命中 ' + found.tasks.length + ' 条），删除时以勾选为准'));
      found.tasks.slice(0, 80).forEach(function (t) {
        const cb = el('input', { type: 'checkbox', checked: true, 'data-id': t.id, 'data-kind': 'task' });
        out.appendChild(el('label', { class: 'pick-row' }, [cb, el('span', { class: 'pick-name' }, t.title), el('span', { class: 'small', style: 'color:#8d938f' }, t.reason || ''), el('span', { class: 'tag tag-gray' }, '任务·' + t.status)]));
      });
    } catch (e) { out.innerText = '扫描失败：' + e.message; }
  };
  modal('清理测试数据', body, [
    { label: '取消' },
    { label: '检查', onClick: function () { scanner(); return true; } },
    { label: '删除勾选的', primary: true, onClick: function () {
      const draftIds = Array.prototype.slice.call(out.querySelectorAll('input[data-kind=draft]:checked')).map(function (x) { return x.getAttribute('data-id'); });
      const taskIds = Array.prototype.slice.call(out.querySelectorAll('input[data-kind=task]:checked')).map(function (x) { return x.getAttribute('data-id'); });
      if (!draftIds.length && !taskIds.length) { toast('先点「检查」再勾选'); return false; }
      (async function () {
      try {
        const r = await rpc('cleanup.apply', { draftIds: draftIds, taskIds: taskIds, withTasks: !!withTasks.checked });
        toast('已清理：草稿 ' + r.removedDrafts + ' 条，任务 ' + r.removedTasks + ' 条');
        await dy().refresh();
        const host = document.querySelector('#modal');
        if (host) host.classList.remove('hidden');
        scanner();
      } catch (e) { toast('清理失败：' + e.message); }
      })();
      return false; // 不关弹窗，删完就地刷新清单
    } },
  ]);
}

function cleanDataCard() {
  const { el } = dy();
  return el('div', { class: 'card' }, [
    el('div', { class: 'card-h' }, [el('h3', {}, '清理测试数据'), el('div', { class: 'spacer' })]),
    el('div', { class: 'small', style: 'color:#5c6360' }, '扫描草稿箱与发布记录里像测试/演示的条目，勾选后才删，删之前能看清名字。'),
    el('div', { style: 'margin-top:10px' }, el('button', { class: 'btn btn-sm', onclick: function () { cleanupCard(); } }, '打开清理面板')),
  ]);
}

function packCard() {
  const { state, el, rpc, fmtTime } = dy();
  const st = packState();
  const rows = (st.list || []).map((b) => el('div', { class: 'tpl-row' }, [
    el('div', { class: 'tpl-name' }, b.name),
    el('div', { class: 'small' }, packSize(b.size) + ' · ' + fmtTime(b.at)),
    el('div', { class: 'grow' }),
    el('button', { class: 'btn btn-sm', onclick: () => restorePack(b.path) }, '恢复'),
    el('button', { class: 'btn btn-sm', onclick: () => rpc('shell.openPath', { path: b.path }).catch(() => {}) }, '打开'),
  ]));
  return el('div', { class: 'card' }, [
    el('div', { class: 'card-h' }, [
      el('h3', {}, '本机资料备份'),
      el('div', { class: 'grow' }),
      el('button', { class: 'btn btn-sm', onclick: () => loadPack(() => dy().renderPage()) }, '刷新'),
    ]),
    el('div',{class:'small'},'备份资料、素材与混剪成片，跳过浏览器会话、密钥和旧导出目录。压缩包内的稿件和账号资料请妥善保管。'),
    el('div', { class: 'small', style: 'margin:8px 0' }, '当前将备份：' + packEstimateText(st.est)),
    el('div', { class: 'row' }, [
      el('button', { class: 'btn btn-primary btn-sm', disabled: st.busy, onclick: () => createPack() }, st.busy ? '打包中…' : '创建备份'),
      el('button', { class: 'btn btn-sm', onclick: () => rpc('shell.openPath', { path: (state.info && state.info.dataDir) || '' }).catch(() => {}) }, '打开数据目录'),
      el('span', { class: 'small' }, '用系统自带 tar.exe 打包，不联网'),
    ]),
    rows.length
      ? el('div', { class: 'tpl-list', style: 'margin-top:10px' }, rows)
      : el('div', { class: 'small', style: 'margin-top:10px' }, '还没有备份。点「创建备份」后，可在数据目录的 backups 文件夹中找到压缩包。'),
  ]);
}

/* ---------------- 发布后回访核对 ---------------- */

function verifyState() {
  const { state } = dy();
  if (!state.verify) state.verify = { conf: null, missing: [], loaded: false, busy: false };
  return state.verify;
}

async function loadVerify(cb) {
  const { rpc } = dy();
  const st = verifyState();
  try {
    const r = await rpc('verify.get');
    st.conf = r.conf || null;
    st.missing = r.missing || [];
  } catch (e) {
    st.conf = null;
    st.missing = [];
  }
  try {
    const { rpc } = dy();
    st.review = await rpc('verify.review.list', { onlyExhausted: false });
  } catch (e) {
    st.review = { items: [], pending: 0, total: 0 };
  }
  st.loaded = true;
  if (typeof cb === 'function') cb();
}

function verifyTag(r) {
  const { el } = dy();
  if (!r || r.state !== 'ok') return null;
  const v = r.verify || null;
  if (!v) return el('span', { class: 'tag tag-gray', title: '发布后还没核对过' }, '待核对');
  if (v.state === 'online') return el('span', { class: 'tag tag-green', title: '在作品列表里找到了这条：' + (v.title || '') }, '在线');
  if (v.state === 'online-manual') return el('span', { class: 'tag tag-green', title: '你手动标记为已发布' + (v.reviewedAt ? '（' + String(v.reviewedAt).slice(0, 16).replace('T', ' ') + '）' : '') }, '在线·人工');
  if (v.state === 'confirmed-missing') return el('span', { class: 'tag tag-red', title: '你确认过这条没发出去' }, '确认未发');
  if (v.state === 'missing') return el('span', { class: 'tag tag-red', title: r.verifyExhausted ? '多次核对都没找到，已停止重试' : '这次没找到，过一会再核对' }, '未找到');
  return el('span', { class: 'tag tag-gray', title: (v && v.message) || '' }, '核对中');
}

function verifyBlock(r) {
  const { el, fmtTime } = dy();
  if (!r || r.state !== 'ok') return null;
  const v = r.verify || null;
  if (!v) {
    return el('div', {}, [
      el('div', { class: 'label' }, '回访核对'),
      el('div', { class: 'small' }, '还没核对。开启后会在发布后若干分钟自动回到作品列表确认这条是否真的在线。'),
    ]);
  }
  const lines = [];
  if (v.state === 'online') lines.push('已确认在线（第 ' + v.tries + ' 次核对，' + fmtTime(v.at) + '）');
  else if (v.state === 'missing') lines.push((r.verifyExhausted ? '多次核对都没找到' : '这次没找到') + '（第 ' + v.tries + ' 次，' + fmtTime(v.at) + '）' + (v.message ? '：' + v.message : ''));
  else if (v.state === 'confirmed-missing') lines.push('你已确认这条没有发出去（' + fmtTime(v.reviewedAt || v.at) + '）');
  else if (v.state === 'online-manual') lines.push('你手动标记为已发布（' + fmtTime(v.reviewedAt || v.at) + '）' + (v.note ? '：' + v.note : ''));
  else lines.push('核对中断（第 ' + v.tries + ' 次，' + fmtTime(v.at) + '）' + (v.message ? '：' + v.message : ''));
  if (v.title) lines.push('匹配到的作品标题：' + v.title);
  if (v.publishedAt) lines.push('那条作品的发布时间：' + v.publishedAt);
  if (v.workUrl) lines.push('作品链接：' + v.workUrl);
  if (v.checkedCount != null) lines.push('这次看了 ' + v.checkedCount + ' 条作品' + (v.newestTime ? '，其中最新一条是 ' + fmtTime(v.newestTime) : ''));
  const kids = [
    el('div', { class: 'label' }, '回访核对'),
    el('div', { class: 'small', style: 'white-space:pre-wrap;line-height:1.7' }, lines.join('\n')),
  ];
  if (v.listUrl) {
    kids.push(el('div', { style: 'margin-top:6px;display:flex;gap:8px;align-items:center' }, [
      el('span', { class: 'small' }, '作品列表页：' + v.listUrl),
      el('button', { class: 'btn btn-sm', onclick: () => dy().rpc('shell.openUrl', { url: v.listUrl }).catch((e) => dy().toast(e.message)) }, '打开列表页'),
    ]));
  }
  return el('div', {}, kids);
}

async function reviewAction(item, action) {
  const { rpc, toast, refresh, renderPage } = dy();
  try {
    if (action === 'recheck') toast('正在重新核对这一条…');
    const r = await rpc('verify.review.act', { taskId: item.taskId, accountId: item.accountId, action });
    if (action === 'recheck') {
      toast(r && r.result && r.result.state === 'online' ? '这次找到了：已在线' : '还是没找到，已重置计数，会继续自动核对');
    } else if (action === 'confirm-missing') {
      toast('已记为「确认未发」');
    } else {
      toast('已记为「在线·人工」');
    }
    await loadVerify();
    await refresh();
    renderPage();
  } catch (e) {
    toast('复核失败：' + e.message);
  }
}

async function runVerifyNow(force) {
  const { rpc, toast, renderPage, refresh } = dy();
  const st = verifyState();
  if (st.busy) return;
  st.busy = true;
  toast(force ? '正在强制核对（会真的去开浏览器）…' : '正在核对到期的结果…');
  try {
    const r = await rpc('verify.runNow', { force: !!force, limit: 8 });
    const online = (r.items || []).filter((x) => x.state === 'online').length;
    const missing = (r.items || []).filter((x) => x.state === 'missing').length;
    toast('核对完成：在线 ' + online + ' 条，未找到 ' + missing + ' 条' + (r.pending > r.checked ? '，还有 ' + (r.pending - r.checked) + ' 条没处理' : ''));
    await loadVerify();
    await refresh();
    renderPage();
  } catch (e) {
    toast('核对失败：' + e.message);
  } finally {
    st.busy = false;
  }
}

async function saveVerifyConf(patch) {
  const { rpc, toast, renderPage } = dy();
  try {
    await rpc('verify.set', patch || {});
    await loadVerify(() => renderPage());
    toast('已保存回访核对设置');
  } catch (e) {
    toast('保存失败：' + e.message);
  }
}

function reviewFilterState() {
  const { state } = dy();
  if (!state.reviewFilter) state.reviewFilter = 'pending';
  return state.reviewFilter;
}

function reviewFiltered(items, filter) {
  if (filter === 'pending') return items.filter((x) => x.state === 'missing' && x.exhausted);
  if (filter === 'all') return items;
  return items.filter((x) => x.state === filter);
}

function reviewSelected() {
  const { state } = dy();
  if (!state.reviewSel) state.reviewSel = {};
  return state.reviewSel;
}

function reviewKey(m) { return m.taskId + '|' + m.accountId; }

async function reviewBatchAct(action, list) {
  const { rpc, toast, renderPage } = dy();
  const items = list || [];
  if (!items.length) return toast('先勾选几条');
  const act = { recheck: '再核一次', 'confirm-missing': '确认未发', 'confirm-online': '标记在线' }[action] || action;
  try {
    toast('正在批量' + act + '（' + items.length + ' 条）…');
    const r = await rpc('verify.review.batch', { items: items.map((x) => ({ taskId: x.taskId, accountId: x.accountId })), action });
    dy().state.reviewSel = {};
    await loadReview();
    renderPage();
    toast('批量' + act + '完成：' + r.ok + ' 条' + (r.failed && r.failed.length ? '，失败 ' + r.failed.length + ' 条' : ''));
  } catch (e) {
    toast('批量操作失败：' + e.message);
  }
}

async function loadReview() {
  const { rpc } = dy();
  const st = verifyState();
  st.review = await rpc('verify.review.list', {});
  st.stats = await rpc('verify.stats');
  const pending = (st.review && st.review.pending) || 0;
  if (window.__reviewPending !== pending) {
    window.__reviewPending = pending;
  if (typeof updateNotifyBadge === 'function') updateNotifyBadge();
    if (typeof window.__refreshNav === 'function') window.__refreshNav();
  }
  return st;
}

// Only selected, visible skips are updated. Replacing media never schedules a task.
function batchFixMedia(selKey='skipSel') {
  const {el,state,rpc,toast,refresh,renderPage} = dy();
  const rows = (state[selKey+'Rows']||[]).filter(x=>state[selKey]?.[x.id] && ['open','fixed'].includes(x.status));
  if (!rows.length) return toast('先勾选要换素材的跳过');
  if (new Set(rows.map(r=>r.kind)).size!==1) return toast('请分别选择图文和视频记录');
  if (rows.some(r=>Object.values(state.pub).some(p=>p?.replacement?.id===r.id))) return toast('请先保存或取消编辑器中的换素材操作');
  const input = el('input',{type:'file',accept:rows[0].kind==='video'?'video/*':'image/*'});
  input.onchange = async()=>{
    const file = input.files[0];
    if (!file) return;
    if (!await window.DY.confirmBox('批量换素材',file.name+' 将替换这些记录的全部素材及旧封面，原稿保留。保存后仍需逐条重排。\n'+
      rows.map(x=>x.title+' · '+skipAccounts(x)).join('\n'),'保存新素材')) return;
    try {
      const res = await fetch('/api/upload?name='+encodeURIComponent(file.name),{method:'POST',body:file});
      const asset = await res.json();
      if (!asset.ok) throw Error(asset.error||'上传失败');
      const items = rows.map(x=>({skipId:x.id,draftId:x.draftId}));
      await rpc('schedule.replaceSkipMedia',{items,media:[asset.path]});
      state[selKey] = {};
      toast('已保存 '+items.length+' 条新素材，请逐条核对重排');
      await refresh();
      renderPage();
    } catch (e) { toast(e.message); }
  };
  input.click();
}
window.batchFixMedia = batchFixMedia;

// 跳过清单卡片：复核队列和发布记录页共用，保证两处行为一致
function shortSkipReason(x) {
  const t = String(x.reason || '未写原因');
  if (t.indexOf('素材校验没过') >= 0) return '素材校验没过（超上限/格式不对）';
  if (t.indexOf('没有可发账号') >= 0) return '这个平台没有可发账号';
  return t.slice(0, 24);
}
// 记录页头部的小徽标：被挡 N 条，点一下切到同步记录并滚到跳过卡
window.skipBadge = function (onClick) {
  const { el, rpc } = dy();
  const btn = el('button', { class: 'btn btn-sm', title: '被平台上限/素材问题挡掉、还没处理的分发' }, '被挡 …');
  const day = 864e5;
  rpc('schedule.skips', { from: new Date(Date.now() - 30 * day).toISOString(), to: new Date(Date.now() + 90 * day).toISOString() })
    .then(function (r) {
      const days = (r && r.data ? r.data : r).days || {};
      let open = 0;
      Object.keys(days).forEach(function (k) {
        (days[k] || []).forEach(function (x) { if (String(x.status || 'open') === 'open') open++; });
      });
      btn.textContent = open > 0 ? '被挡 ' + open + ' 条' : '没有被挡';
      btn.className = open > 0 ? 'btn btn-sm btn-warn' : 'btn btn-sm';
      btn.disabled = !open;
      btn.onclick = function () { if (open && onClick) onClick(); };
    })
    .catch(function () { btn.textContent = '被挡 ?'; });
  return btn;
};
window.skipCard = function (opts) {
  opts = opts || {};
  const { el, state, toast, renderPage } = dy();
  const title = opts.title || '未处理的跳过';
  const subtitle = opts.subtitle || '按原因分组；被挡掉、还没重新排的分发';
  const foldKey = opts.foldKey || 'foldSkip';
  const selKey = opts.selKey || 'skipSel';
  const rerender = opts.rerender || function () { renderPage(); };
  const includeClosed = !!opts.includeClosed;
  const limit = opts.limit || 300;
  const sel = (state[selKey] = state[selKey] || {});
  const card = el('div', { class: 'card' + (state[foldKey] ? ' folded' : ''), style: 'margin-top:' + (opts.marginTop == null ? 12 : opts.marginTop) + 'px', 'data-skip-card': '1' });
  const head = el('div', { class: 'card-h' }, [
    el('h3', {}, title),
    el('div', { class: 'grow' }),
    el('div', { class: 'small', style: 'margin-right:8px' }, subtitle),
    el('button', { class: 'btn btn-sm', onclick: function () { state[foldKey] = !state[foldKey]; rerender(); } }, state[foldKey] ? '展开' : '收起'),
  ]);
  if (opts.bulkMedia !== false) head.appendChild(el('button', { class: 'btn btn-sm', title: '勾选几条跳过，选一个新素材，一起换上去（类型要对得上）', onclick: function () { if (window.batchFixMedia) window.batchFixMedia(selKey); else toast('批量换素材未加载'); } }, '批量换素材'));
  head.appendChild(el('button', { class: 'btn btn-sm', onclick: function () {
    const rows = state[selKey + 'Rows'] || [];
    const ids = rows.filter(function (x) { return sel[x.id]; }).map(function (x) { return x.id; });
    if (!ids.length) return toast('先勾选要忽略的跳过');
    dy().rpc('schedule.skipMark', { ids: ids, status: 'ignored' }).then(function () { state[selKey] = {}; toast('已忽略 ' + ids.length + ' 条'); rerender(); }).catch(function (e) { toast(e.message); });
  } }, '批量忽略'));
  if (includeClosed) head.appendChild(
    el('button', { class: 'btn btn-sm', onclick: function () {
      dy().rpc('schedule.skipPurge', { statuses: ['fixed', 'rescheduled', 'ignored'] }).then(function (r) {
        const d = (r && r.data) ? r.data : r;
        toast('清掉 ' + ((d && d.removed) || 0) + ' 条已处理记录');
        rerender();
      }).catch(function (e) { toast(e.message); });
    } }, '清空已处理'));
  card.appendChild(head);
  card.appendChild(el('div', { class: 'small', style: 'margin-top:6px' }, '读取中…'));
  dy().rpc('schedule.skips', { from: new Date(Date.now() - 30 * 864e5).toISOString(), to: new Date(Date.now() + 90 * 864e5).toISOString() }).then(function (r) {
    const d = (r && r.data) ? r.data : (r || {});
    const days = d.days || {};
    const all = [];
    Object.keys(days).forEach(function (k) { (days[k] || []).forEach(function (x) { all.push(x); }); });
    all.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
    const openRows = all.filter(function (x) { return String(x.status || 'open') === 'open'; });
    if (opts.trackNav !== false) {
      const prev = Number(window.__openSkips) || 0;
      window.__openSkips = openRows.length;
      if (prev !== openRows.length && typeof window.__refreshNav === 'function') setTimeout(function () { window.__refreshNav(); }, 0);
    }
    const statusFilter = state[selKey + 'Filter'] || (includeClosed ? 'all' : 'open');
    const rows = (statusFilter === 'all' ? all : all.filter(function (x) { return String(x.status || 'open') === statusFilter; })).slice(0, limit);
    state[selKey + 'Rows'] = rows;
    while (card.childNodes.length > 1) card.removeChild(card.lastChild);
    if (includeClosed) {
      card.appendChild(el('div', { class: 'filters' }, [['all', '全部'], ['open', '未处理'], ['fixed', '已换素材'], ['rescheduled', '已重排'], ['ignored', '已忽略']].map(function (p) {
        return el('button', { class: 'chip' + (statusFilter === p[0] ? ' on' : ''), onclick: function () { state[selKey + 'Filter'] = p[0]; rerender(); } }, p[1]);
      })));
    }
    if (!rows.length) {
      card.appendChild(el('div', { class: 'small', style: 'margin-top:6px' }, statusFilter === 'open' ? '没有未处理的跳过' : '这个筛选下没有记录'));
      return;
    }
    const allOn = rows.every(function (x) { return sel[x.id]; });
    card.appendChild(el('div', { class: 'row-acts', style: 'margin-top:8px' }, [
      el('span', { class: 'inline-check', style: 'margin-right:10px' }, [
        el('input', { type: 'checkbox', checked: allOn, onchange: function (e) {
          if (e.target.checked) rows.forEach(function (x) { sel[x.id] = true; });
          else rows.forEach(function (x) { delete sel[x.id]; });
          rerender();
        } }),
        el('span', {}, '全选（' + rows.length + '）'),
      ]),
      el('span', { class: 'small' }, '已选 ' + rows.filter(function (x) { return sel[x.id]; }).length + ' 条'),
    ]));
    const groups = {};
    rows.forEach(function (x) { const k = shortSkipReason(x); (groups[k] = groups[k] || []).push(x); });
    const gkeys = Object.keys(groups).sort(function (p1, p2) { return groups[p2].length - groups[p1].length; });
    const tbody = el('tbody', {});
    gkeys.forEach(function (k) {
      const g = groups[k];
      tbody.appendChild(el('tr', { class: 'grp' }, el('td', { colspan: 5 }, [
        el('span', {}, '原因：' + k + ' · ' + g.length + ' 条'),
        el('button', { class: 'btn btn-sm', style: 'margin-left:10px', onclick: function () {
          const ids = g.map(function (x) { return x.id; });
          dy().rpc('schedule.skipMark', { ids: ids, status: 'ignored' }).then(function () { g.forEach(function (x) { delete sel[x.id]; }); toast('这一组忽略 ' + ids.length + ' 条'); rerender(); }).catch(function (e) { toast(e.message); });
        } }, '整组忽略'),
        el('button', { class: 'btn btn-sm', style: 'margin-left:6px', onclick: function () { g.forEach(function (x) { sel[x.id] = true; }); rerender(); } }, '整组勾选'),
      ])));
      g.forEach(function (x) {
        const stt = String(x.status || 'open');
        tbody.appendChild(el('tr', {}, [
          el('td', {}, el('input', { type: 'checkbox', checked: !!sel[x.id], onchange: function (e) { if (e.target.checked) sel[x.id] = true; else delete sel[x.id]; rerender(); } })),
          el('td', { class: 'small' }, (x.at || x.targetAt) ? dy().fmtTime(x.at || x.targetAt) : ''),
          el('td', {style:'overflow-wrap:anywhere'}, [el('b',{},x.title),el('div',{},(PLAT_NAME[x.platform]||x.platform)+' · '+skipAccounts(x))]),
          el('td', { class: 'small' }, (stt === 'open' ? '' : ('[' + (stt === 'fixed' ? '已换素材' : stt === 'rescheduled' ? '已重排' : '已忽略') + '] ')) + String(x.reason || '').slice(0, 80)),
          el('td', {}, ['ignored','rescheduled'].includes(stt) ? '已处理' : el('div', { class: 'row-acts' }, [
            el('button', { class: 'btn btn-sm', onclick: function () { if (window.fixMediaThenReschedule) window.fixMediaThenReschedule(x); else toast('换素材功能未加载'); } }, '换素材'),
            el('button', { class: 'btn btn-sm', onclick: function () { if (window.rescheduleFromSkip) window.rescheduleFromSkip(x); else toast('重排功能未加载'); } }, '重新排期'),
            stt === 'open' ? el('button', { class: 'btn btn-sm', onclick: function () { dy().rpc('schedule.skipMark', { ids: [x.id], status: 'ignored' }).then(function () { delete sel[x.id]; toast('已忽略'); rerender(); }).catch(function (e) { toast(e.message); }); } }, '忽略') : null,
          ].filter(Boolean))),
        ]));
      });
    });
    card.appendChild(el('div', { class: 'tbl-wrap', style: 'margin-top:8px' }, el('table', { class: 'tbl' }, [
      el('thead', {}, el('tr', {}, ['', '时间', '稿件与原账号', '原因', '处理'].map(function (h) { return el('th', {}, h); }))),
      tbody,
    ])));
  }).catch(function (e) { card.appendChild(el('div', { class: 'small', style: 'margin-top:6px' }, '读取失败：' + e.message)); });
  return card;
};

function pageReview(box) {
  const { el, state, toast, renderPage, fmtTime } = dy();
  const st = verifyState();
  const filter = reviewFilterState();
  if (!st.review || !st.stats) {
    loadReview().then(() => renderPage()).catch((e) => toast('读取复核队列失败：' + e.message));
  }
  const all = (st.review && st.review.items) || [];
  const list = reviewFiltered(all, filter);
  const totals = (st.stats && st.stats.totals) || {};
  const fbtn = (key, label, n) => el('button', {
    class: filter === key ? 'on' : '',
    onclick: () => { state.reviewFilter = key; renderPage(); },
  }, label + '（' + n + '）');

  const root = el('div', {}, [
    el('div', { class: 'page-head' }, [
      el('h2', {}, '复核队列'),
      el('div', { class: 'sub' }, '自动核对没找到的发布结果：再核一次 / 确认没发出去 / 人工标记在线'),
      el('div', { class: 'spacer' }),
      el('div', { class: 'page-acts' }, [
        el('button', { class: 'btn btn-sm', onclick: () => loadReview().then(() => renderPage()) }, '刷新'),
        el('button', { class: 'btn btn-sm', onclick: () => dy().openTab('records') }, '去发布记录'),
      ]),
    ]),
    el('div', { class: 'card' + (state.foldReview ? ' folded' : '') }, [
      el('div', { class: 'card-h' }, [
        el('h3', {}, '概况'),
        el('div', { class: 'grow' }),
        el('div', { class: 'small' }, '在线 ' + (totals.online || 0) + ' · 未找到 ' + (totals.missing || 0) + ' · 确认未发 ' + (totals.confirmed || 0) + ' · 人工在线 ' + (totals.manual || 0)),
        el('button', { class: 'btn btn-sm', style: 'margin-left:10px', onclick: () => { state.foldReview = !state.foldReview; renderPage(); } }, state.foldReview ? '展开' : '收起'),
      ]),
      el('div', { class: 'row-acts', style: 'margin-top:8px' }, [
        (function () {
          const sel = reviewSelected();
          const picked = list.filter((x) => sel[reviewKey(x)]);
          const allChecked = list.length > 0 && picked.length === list.length;
          const box = el('input', {
            type: 'checkbox',
            checked: allChecked,
            onchange: (e) => {
              const sel2 = reviewSelected();
              if (e.target.checked) list.forEach((x) => { sel2[reviewKey(x)] = true; });
              else list.forEach((x) => { delete sel2[reviewKey(x)]; });
              renderPage();
            },
          });
          return el('span', { class: 'inline-check', style: 'margin-right:10px' }, [box, el('span', {}, '全选（' + list.length + '）')]);
        })(),
        (function () {
          const sel = reviewSelected();
          const picked = list.filter((x) => sel[reviewKey(x)]);
          return el('span', { class: 'small' }, '已选 ' + picked.length + ' 条');
        })(),
        el('button', { class: 'btn btn-sm', onclick: () => reviewBatchAct('recheck', list.filter((x) => reviewSelected()[reviewKey(x)])) }, '批量再核'),
        el('button', { class: 'btn btn-sm', onclick: () => reviewBatchAct('confirm-missing', list.filter((x) => reviewSelected()[reviewKey(x)])) }, '批量确认未发'),
        el('button', { class: 'btn btn-sm', onclick: () => reviewBatchAct('confirm-online', list.filter((x) => reviewSelected()[reviewKey(x)])) }, '批量标记在线'),
      ]),
      el('div', { class: 'segmented', style: 'margin-top:6px' }, [
        fbtn('pending', '待判断', all.filter((x) => x.state === 'missing' && x.exhausted).length),
        fbtn('all', '全部', all.length),
        fbtn('missing', '未找到', all.filter((x) => x.state === 'missing').length),
        fbtn('confirmed-missing', '确认未发', all.filter((x) => x.state === 'confirmed-missing').length),
        fbtn('online-manual', '人工在线', all.filter((x) => x.state === 'online-manual').length),
      ]),
      list.length
        ? el('div', { class: 'tbl-wrap', style: 'margin-top:8px' }, [
          el('table', { class: 'tbl' }, [
            el('thead', {}, el('tr', {}, ['', '内容', '账号', '状态', '核对次数', '最近核对', '操作'].map((h) => el('th', {}, h)))),
            el('tbody', {}, list.slice(0, 60).map((m) => el('tr', {}, [
              el('td', {}, el('input', {
                type: 'checkbox',
                checked: !!reviewSelected()[reviewKey(m)],
                onchange: (e) => {
                  const sel = reviewSelected();
                  if (e.target.checked) sel[reviewKey(m)] = true;
                  else delete sel[reviewKey(m)];
                  renderPage();
                },
              })),
              el('td', {}, m.title || '(无标题)'),
              el('td', {}, m.account || ''),
              el('td', {}, m.state === 'missing'
                ? el('span', { class: 'tag tag-red' }, m.exhausted ? '未找到（已停止）' : '未找到（会重试）')
                : (m.state === 'confirmed-missing' ? el('span', { class: 'tag tag-red' }, '确认未发') : el('span', { class: 'tag tag-green' }, '在线·人工'))),
              el('td', {}, String(m.tries || 0)),
              el('td', { class: 'small' }, m.at ? fmtTime(m.at) : ''),
              el('td', {}, el('div', { class: 'row-acts' }, [
                el('button', { class: 'btn btn-sm', onclick: () => reviewAction(m, 'recheck') }, '再核一次'),
                m.state === 'missing' ? el('button', { class: 'btn btn-sm', onclick: () => reviewAction(m, 'confirm-missing') }, '确认未发') : null,
                m.state !== 'online-manual' ? el('button', { class: 'btn btn-sm', onclick: () => reviewAction(m, 'confirm-online') }, '标记在线') : null,
                m.listUrl ? el('button', { class: 'btn btn-sm', onclick: () => dy().rpc('shell.openUrl', { url: m.listUrl }).catch((e) => dy().toast(e.message)) }, '列表页') : null,
                el('button', { class: 'btn btn-sm', onclick: () => window.focusTask(m.taskId,m.accountId) }, '记录'),
              ].filter(Boolean))),
            ]))),
          ]),
        ])
        : el('div', { class: 'empty-simple', style: 'padding:28px' }, [
          el('div', { class: 'es-icon' }, '🗂'),
          el('div', {}, filter === 'pending' ? '没有待判断的记录，清爽' : '这个筛选下没有记录'),
        ]),
    ]),
  ]);
  // 跳过清单：和发布记录页共用同一个组件
  box.appendChild(window.skipCard({ rerender: function () { renderPage(); }, marginTop: 12 }));
  box.appendChild(root);
}

// 失败策略：连续失败自动暂停账号
function policyState() {
  const { state } = dy();
  state.policy = state.policy || { loaded: false, value: null };
  return state.policy;
}
async function loadPolicy(cb) {
  const { rpc } = dy();
  const st = policyState();
  try {
    const s = await rpc('settings.get');
    st.value = Object.assign({ pauseAfterFailures: 3, pauseMinutes: 30 }, (s && s.retryPolicy) || {});
    st.retry = Object.assign({ maxAttempts: 2, backoffSec: 3, retryableOnly: true }, (s && s.retry) || {});
    st.loaded = true;
  } catch (e) {
    st.value = Object.assign({ pauseAfterFailures: 3, pauseMinutes: 30 }, st.value || {});
  }
  if (cb) cb();
}
async function saveRetry(patch) {
  const { rpc, toast } = dy();
  const st = policyState();
  st.retry = Object.assign({}, st.retry || {}, patch);
  try {
    await rpc('settings.set', { retry: st.retry });
    toast('重试策略已保存');
  } catch (e) { toast(e.message || String(e)); }
}
async function savePolicy(patch) {
  const { rpc, toast } = dy();
  const st = policyState();
  st.value = Object.assign({}, st.value || {}, patch);
  try {
    await rpc('settings.set', { retryPolicy: st.value });
    toast('失败策略已保存');
  } catch (e) { toast(e.message || String(e)); }
}
function policyCard() {
  const { el, renderPage } = dy();
  const st = policyState();
  if (!st.loaded) loadPolicy(() => renderPage());
  const v = st.value || { pauseAfterFailures: 3, pauseMinutes: 30 };
  const rt = st.retry || { maxAttempts: 2, backoffSec: 3, retryableOnly: true };
  const num = (key, label, hint) => el('div', { class: 'field' }, [
    el('label', {}, label),
    el('input', { class: 'input', type: 'number', value: v[key], onchange: (e) => savePolicy({ [key]: Number(e.target.value) || 0 }) }),
    el('div', { class: 'hint' }, hint),
  ]);
  return el('div', { class: 'card' }, [
    el('div', { class: 'card-h' }, [el('h3', {}, '失败策略'), el('div', { class: 'grow' })]),
    el('div', { class: 'small', style: 'margin-bottom:10px' }, '连续失败的账号会被自动暂停一段时间，避免同一个错误反复重试；成功发布一次就清零。暂停中的账号可在「账号空间」上点「恢复发布」。'),
    el('div', { class: 'small', style: 'margin:14px 0 6px;font-weight:600;color:#3d443f' }, '单次发布的自动重试'),
    el('div', { class: 'form-row' }, [
      el('div', { class: 'field' }, [
        el('label', {}, '最多再试几次'),
        el('input', { class: 'input', type: 'number', value: rt.maxAttempts, onchange: (e) => saveRetry({ maxAttempts: Math.max(0, Math.min(5, Number(e.target.value) || 0)) }) }),
        el('div', { class: 'hint' }, '0 = 不重试，默认 2 次（合计最多 3 次尝试）'),
      ]),
      el('div', { class: 'field' }, [
        el('label', {}, '重试间隔（秒）'),
        el('input', { class: 'input', type: 'number', value: rt.backoffSec, onchange: (e) => saveRetry({ backoffSec: Math.max(0, Math.min(60, Number(e.target.value) || 0)) }) }),
        el('div', { class: 'hint' }, '第 n 次重试等 n 倍间隔，默认 3 秒'),
      ]),
      el('div', { class: 'field' }, [
        el('label', {}, '只重试可恢复的错误'),
        el('label', { class: 'check', style: 'margin-top:6px' }, [
          el('input', { type: 'checkbox', checked: rt.retryableOnly !== false, onchange: (e) => saveRetry({ retryableOnly: !!e.target.checked }) }),
          el('span', {}, '开（未登录/被拒/素材不在不重试）'),
        ]),
        el('div', { class: 'hint' }, '关掉则不管什么错误都重试到上限'),
      ]),
    ]),
    el('div', { class: 'form-row' }, [
      num('pauseAfterFailures', '连续失败几次后暂停', '填 0 = 不自动暂停，默认 3 次'),
      num('pauseMinutes', '暂停多少分钟', '默认 30 分钟，到期自动恢复'),
    ]),
  ]);
}

function verifyCard() {
  const { el, state } = dy();
  const st = verifyState();
  const c = st.conf || { enabled: true, delayMinutes: 10, retryMinutes: 30, maxTries: 3 };
  const num = (key, label, hint) => el('div', { class: 'field' }, [
    el('label', {}, label),
    el('input', {
      class: 'input',
      type: 'number',
      value: c[key],
      onchange: (e) => saveVerifyConf({ [key]: Number(e.target.value) || c[key] }),
    }),
    el('div', { class: 'hint' }, hint),
  ]);
  const missing = st.missing || [];
  const reviewList = (st.review && st.review.items) || missing;
  return el('div', { class: 'card' }, [
    el('div', { class: 'card-h' }, [
      el('h3', {}, '发布后回访核对'),
      el('div', { class: 'grow' }),
      el('button', { class: 'btn btn-sm', onclick: () => runVerifyNow(false) }, st.busy ? '核对中…' : '核对到期的'),
      el('button', { class: 'btn btn-sm', onclick: () => runVerifyNow(true) }, '全部重核一次'),
    ]),
    el('div', { class: 'small', style: 'margin-bottom:8px' }, '发布成功后过一会儿回到该账号的作品列表，确认这条内容真的在线；没找到会在设定间隔后重试，超过次数就标成「未找到」并停止。'),
    el('label', { class: 'check' }, [
      el('input', { type: 'checkbox', checked: c.enabled, onchange: (e) => saveVerifyConf({ enabled: !!e.target.checked }) }),
      el('span', {}, '开启自动核对（关掉后只能用上面的按钮手动跑）'),
    ]),
    el('div', { class: 'form-row', style: 'margin-top:10px' }, [
      num('delayMinutes', '发布后多少分钟核对', '默认 10 分钟。太早平台还在审核，容易误判'),
      num('retryMinutes', '没找到时多久重试', '默认 30 分钟'),
      num('maxTries', '最多核对几次', '默认 3 次，达到后标「未找到」不再重试'),
    ]),
    reviewList.length
      ? el('div', { style: 'margin-top:12px' }, [
        el('div', { class: 'label' }, '复核队列（' + reviewList.length + ' 条，待你判断 ' + ((st.review && st.review.pending) || 0) + ' 条）'),
        el('div', { class: 'small', style: 'margin-bottom:6px' }, '自动核对没找到的会堆在这里：可以再核一次、确认确实没发出去，或者人工标记为已发布。'),
        el('div', { class: 'tpl-list' }, reviewList.slice(0, 10).map((m) => el('div', { class: 'tpl-row' }, [
          el('div', { class: 'tpl-name' }, m.title || '(无标题)'),
          el('div', { class: 'small' }, (m.account || '') + ' · 第 ' + m.tries + ' 次 · ' + (m.state === 'missing' ? (m.exhausted ? '已停止自动重试' : '会继续自动重试') : (m.state === 'confirmed-missing' ? '你确认未发' : '你标记在线')) + (m.checkedCount ? ' · 列表 ' + m.checkedCount + ' 条' : '')),
          el('div', { class: 'grow' }),
          el('button', { class: 'btn btn-sm', onclick: () => reviewAction(m, 'recheck') }, '再核一次'),
          el('button', { class: 'btn btn-sm', onclick: () => reviewAction(m, 'confirm-missing') }, '确认未发'),
          el('button', { class: 'btn btn-sm', onclick: () => reviewAction(m, 'confirm-online') }, '标记在线'),
          el('button', { class: 'btn btn-sm', onclick: () => window.focusTask(m.taskId,m.accountId) }, '记录'),
        ]))),
      ])
      : el('div', { class: 'small', style: 'margin-top:10px' }, '目前没有需要复核的记录。'),
  ]);
}

/* ---------------- 健康告警规则 ---------------- */
function hrState() { return (dy().state.healthRules = dy().state.healthRules || { warnRate: 60, staleHours: 24, streakWarn: 3, loaded: false }); }
function loadHealthRules() {
  const { rpc } = dy();
  const st = hrState();
  return rpc('health.rules').then((r) => { const c = (r && r.conf) || {}; st.warnRate = c.warnRate != null ? c.warnRate : 60; st.staleHours = c.staleHours != null ? c.staleHours : 24; st.streakWarn = c.streakWarn != null ? c.streakWarn : 3; st.loaded = true; return st; }).catch(() => st);
}
function healthRulesCard() {
  const { el, rpc, toast, renderPage } = dy();
  const st = hrState();
  if (!st.loaded) loadHealthRules().then(() => renderPage()).catch(() => {});
  const num = (label, key, hint) => el('div', { class: 'field' }, [
    el('label', {}, label),
    el('input', { class: 'input', value: String(st[key]), oninput: (e) => { st[key] = e.target.value; } }),
    el('div', { class: 'hint' }, hint),
  ]);
  return el('div', { class: 'card' }, [
    el('div', { class: 'card-h' }, [el('h3', {}, '健康告警规则'), el('div', { class: 'grow' }), el('span', { class: 'small' }, '只影响通知中心的提醒，不改变发布行为')]),
    el('div', { class: 'hr-grid' }, [
      num('成功率低于（%）告警', 'warnRate', '默认 60：近 7 天成功率低于它就提醒'),
      num('连续失败几次告警', 'streakWarn', '默认 3：连败达到就提醒（与自动暂停是两件事）'),
      num('多少小时没更新数据告警', 'staleHours', '默认 24：长时间没抓到数据也会提醒'),
    ]),
    el('div', { class: 'form-row', style: 'margin-top:6px' }, [
      el('button', { class: 'btn btn-primary', onclick: () => {
        Promise.resolve(rpc('health.rules.set', { warnRate: st.warnRate, pauseWarn: Number(st.staleHours) * 60, streakWarn: st.streakWarn })).then(() => { toast('健康规则已保存'); }).catch((e) => toast('保存失败：' + e.message));
      } }, '保存健康规则'),
    ]),
  ]);
}

window.healthRulesCard = healthRulesCard;

/* ---------------- 发布节奏（同账号间隔 / 同平台限流 / 定时抖动） ---------------- */
function ppState() {
  const s = dy().state;
  s.pubPace = s.pubPace || { pubMinGapSec: 60, pubPlatformPerMin: 3, jitterSec: 0, loaded: false };
  return s.pubPace;
}
function loadPubPace() {
  const { rpc } = dy();
  return rpc('settings.get', {}).then((v) => {
    const p = ppState();
    p.pubMinGapSec = v.pubMinGapSec == null ? 60 : v.pubMinGapSec;
    p.pubPlatformPerMin = v.pubPlatformPerMin == null ? 3 : v.pubPlatformPerMin;
    p.jitterSec = v.jitterSec == null ? 0 : v.jitterSec;
    p.loaded = true;
  });
}
function publishPaceCard() {
  const { el, rpc, toast, renderPage } = dy();
  const st = ppState();
  if (!st.loaded) loadPubPace().then(() => renderPage()).catch(() => {});
  const clamp = (v, lo, hi, def) => {
    const n = Number(v);
    if (!isFinite(n)) return def;
    return Math.max(lo, Math.min(hi, Math.round(n)));
  };
  const num = (label, key, hint, lo, hi, def) => el('div', { class: 'field' }, [
    el('label', {}, label),
    el('input', { class: 'input', type: 'number', min: String(lo), max: String(hi), value: String(st[key]), oninput: (e) => { st[key] = e.target.value; } }),
    el('div', { class: 'hint' }, hint),
  ]);
  const save = () => {
    const gap = clamp(st.pubMinGapSec, 0, 3600, 60);
    const per = clamp(st.pubPlatformPerMin, 0, 60, 3);
    const jit = clamp(st.jitterSec, 0, 600, 0);
    st.pubMinGapSec = gap; st.pubPlatformPerMin = per; st.jitterSec = jit;
    Promise.resolve(rpc('settings.set', { pubMinGapSec: gap, pubPlatformPerMin: per, jitterSec: jit }))
      .then(() => { toast('发布节奏已保存：间隔 ' + gap + 's · 每平台每分钟 ' + (per || '不限') + ' 条 · 抖动 ±' + jit + 's'); renderPage(); })
      .catch((e) => toast('保存失败：' + (e.message || e)));
  };
  return el('div', { class: 'card' }, [
    el('div', { class: 'card-h' }, [el('h3', {}, '发布节奏'), el('div', { class: 'grow' }), el('span', { class: 'small' }, '超过节奏会被拦下并写明原因，不会静默丢弃')]),
    el('div', { class: 'hr-grid' }, [
      num('同账号最小间隔（秒）', 'pubMinGapSec', '默认 60；填 0 = 不限制。拦截文案会显示还差几秒', 0, 3600, 60),
      num('同平台每分钟最多发几条', 'pubPlatformPerMin', '默认 3；填 0 = 不限制。多账号同平台也一起算', 0, 60, 3),
      num('定时发布随机抖动（秒）', 'jitterSec', '默认 0；比如填 120 = 实际时刻在设定值前后 2 分钟内随机', 0, 600, 0),
    ]),
    el('div', { class: 'form-row', style: 'margin-top:6px' }, [
      el('button', { class: 'btn btn-primary', onclick: save }, '保存发布节奏'),
    ]),
  ]);
}

window.publishPaceCard = publishPaceCard;

