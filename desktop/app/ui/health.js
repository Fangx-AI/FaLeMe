/* 发了么 · 账号健康度看板（依赖 window.DY） */
(function () {
  'use strict';
  const dy = () => window.DY || {};
  const KEY = 'healthSort';

  function healthState() {
    const { state } = dy();
    state.health = state.health || { rows: [], totals: null, trend: [], at: null, loading: false };
    state[KEY] = state[KEY] || { key: 'recentFail', dir: -1 };
    return state.health;
  }

  async function loadHealth() {
    const { rpc, state, renderPage } = dy();
    const hs = healthState();
    hs.loading = true;
    try {
      const res = await rpc('health.report', { days: 7 });
      hs.rows = res.rows || [];
      hs.totals = res.totals || null;
      hs.trend = res.trend || [];
      hs.byGroup = res.byGroup || [];
    hs.byHour = res.byHour || [];
      hs.at = res.at || null;
    } catch (e) {
      const { toast } = dy();
      if (toast) toast(e.message || String(e));
    } finally {
      hs.loading = false;
      if (state.active === 'health' && renderPage) renderPage();
    }
  }

  function rateText(v) {
    return v == null ? '—' : v + '%';
  }
  function rateCls(v) {
    if (v == null) return 'small';
    return v >= 80 ? 'delta up' : v >= 50 ? 'small' : 'delta down';
  }
  function fmtWhen(iso) {
    if (!iso) return '—';
    const { fmtTime } = dy();
    return fmtTime ? fmtTime(iso) : String(iso);
  }

  function sortRows(rows) {
    const { state } = dy();
    const s = state[KEY] || { key: 'recentFail', dir: -1 };
    const get = (r) => {
      switch (s.key) {
        case 'name': return String(r.name || '');
        case 'platform': return String(r.platform || '');
        case 'recentAttempts': return r.recentAttempts || 0;
        case 'recentOk': return r.recentOk || 0;
        case 'recentFail': return r.recentFail || 0;
        case 'recentRate': return r.recentRate == null ? -1 : r.recentRate;
        case 'failStreak': return r.failStreak || 0;
        case 'pauseCount': return r.pauseCount || 0;
        case 'lastSuccessAt': return r.lastSuccessAt ? new Date(r.lastSuccessAt).getTime() : 0;
        default: return 0;
      }
    };
    return rows.slice().sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (typeof va === 'string' || typeof vb === 'string') return s.dir * String(va).localeCompare(String(vb));
      return s.dir * (va - vb);
    });
  }

  function headCell(label, key) {
    const { el, state, renderPage } = dy();
    const s = state[KEY] || {};
    const mark = s.key === key ? (s.dir > 0 ? ' ↑' : ' ↓') : '';
    return el('th', {
      style: 'cursor:pointer;user-select:none',
      title: '点一下按这一列排序',
      onclick: function () {
        const cur = state[KEY] || {};
        state[KEY] = { key, dir: cur.key === key ? -cur.dir : (key === 'name' || key === 'platform' ? 1 : -1) };
        if (renderPage) renderPage();
      },
    }, label + mark);
  }

  function kpi(label, value, hint, cls) {
    const { el } = dy();
    return el('div', { class: 'kpi' }, [
      el('div', { class: 'kpi-v' + (cls ? ' ' + cls : '') }, String(value)),
      el('div', { class: 'kpi-l' }, label),
      hint ? el('div', { class: 'kpi-h' }, hint) : null,
    ]);
  }

  function pageHealth(box) {
    const { el, state, rpc, toast, refresh, renderPage } = dy();
    const hs = healthState();
    if (!hs.rows.length && !hs.loading) loadHealth();

    box.appendChild(el('div', { class: 'page-head' }, [
      el('div', {}, [
        el('h2', {}, '账号健康'),
        el('div', { class: 'sub' }, '从本机任务历史算出来的（默认最近 7 天），点表头可以排序' + (hs.at ? ' · 统计于 ' + fmtWhen(hs.at) : '')),
      ]),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', onclick: () => loadHealth() }, hs.loading ? '统计中…' : '重新统计'),
      el('button', { class: 'btn', onclick: () => { (async () => { await rpc('actions.patrol', {}).catch(() => null); await loadHealth(); })(); } }, '巡检一次'),
      el('button', {
        class: 'btn',
        onclick: async function () {
          try {
            const r = await rpc('health.export', { days: 7 });
            toast('已导出 ' + r.name + '（' + r.rows + ' 个账号）');
            await rpc('shell.openPath', { path: r.path }).catch(() => null);
          } catch (e) { toast(e.message || String(e)); }
        },
      }, '导出 CSV'),
    ]));

    const t = hs.totals;
    if (t) {
      box.appendChild(el('div', { class: 'kpi-row' }, [
        kpi('账号数', t.accounts),
        kpi('近 7 天发布', t.attempts, '含重试'),
        kpi('成功', t.ok, '', 'up'),
        kpi('失败', t.fail, '', t.fail ? 'down' : ''),
        kpi('成功率', rateText(t.rate), '成功 /（成功+失败）'),
        kpi('暂停中', t.pausedNow, '连败触发的冷却'),
      ]));
    }

    if (!hs.rows.length) {
      box.appendChild(el('div', { class: 'card' }, el('div', { class: 'empty-simple mid' }, [el('div', { class: 'es-icon' }, '📊'), el('div', {}, '还没有数据，先去「一键发布」发一条')])));
      return;
    }

    const rows = sortRows(hs.rows);
    const tbl = el('table', { class: 'tbl' }, [
      el('thead', {}, el('tr', {}, [
        el('th', {}, '账号'), headCell('平台', 'platform'),
        el('th', {}, '登录'), headCell('近7天发布', 'recentAttempts'), headCell('成功', 'recentOk'), headCell('失败', 'recentFail'),
        headCell('成功率', 'recentRate'), headCell('连败', 'failStreak'), headCell('暂停次数', 'pauseCount'),
        headCell('体检不过', 'checkFail'), headCell('最近成功', 'lastSuccessAt'), el('th', {}, '操作'),
      ])),
      el('tbody', {}, rows.map((r) => {
        const h = r.health || {};
        const healthTag = !h.at ? el('span', { class: 'tag tag-gray' }, '未巡检')
          : h.ok ? el('span', { class: 'tag tag-green' }, '登录正常')
            : el('span', { class: 'tag tag-red' }, '掉线');
        const paused = r.pauseUntil && new Date(r.pauseUntil).getTime() > Date.now();
        return el('tr', {}, [
          el('td', {}, [
            el('div', { style: 'font-weight:600' }, r.name),
            paused ? el('span', { class: 'tag tag-red', style: 'margin-left:6px' }, '暂停中') : null,
          ]),
          el('td', {}, r.platform),
          el('td', {}, healthTag),
          el('td', {}, String(r.recentAttempts)),
          el('td', {}, String(r.recentOk)),
          el('td', {}, r.recentFail ? el('span', { class: 'delta down' }, String(r.recentFail)) : '0'),
          el('td', {}, el('span', { class: rateCls(r.recentRate) }, rateText(r.recentRate))),
          el('td', {}, r.failStreak ? el('span', { class: 'delta down' }, String(r.failStreak)) : '0'),
          el('td', {}, String(r.pauseCount)),
          el('td', {}, r.checkFail ? el('span', { class: 'tag tag-red', title: r.lastBlockReason || '' }, String(r.checkFail) + '/' + String(r.checkCount)) : '—'),
          el('td', { class: 'small' }, fmtWhen(r.lastSuccessAt)),
          el('td', {}, el('div', { class: 'row-acts' }, [
            el('button', {
              class: 'btn btn-sm',
              onclick: async function () {
                try {
                  await rpc('stats.fetch', { id: r.id });
                  await refresh();
                  await loadHealth();
                  toast('已更新 ' + r.name + ' 的数据');
                } catch (e) { toast(e.message || String(e)); }
              },
            }, '更新数据'),
            el('button', { class: 'btn btn-sm', onclick: () => { dy().openTab('panel'); renderPage && renderPage(); } }, '去面板'),
          ])),
        ]);
      })),
    ]);
    const groups = (hs.byGroup || []);
  if (groups.length) {
    box.appendChild(el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, el('h3', {}, '按分组')),
      el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
        el('thead', {}, el('tr', {}, ['分组', '账号', '近 7 天发布', '成功', '失败', '成功率', '暂停中'].map((x) => el('th', {}, x)))),
        el('tbody', {}, groups.map((g) => el('tr', {}, [
          el('td', {}, g.group),
          el('td', {}, String(g.accounts)),
          el('td', {}, String(g.attempts)),
          el('td', {}, String(g.ok)),
          el('td', { style: 'color:#c0392b' }, String(g.fail)),
          el('td', {}, g.rate + '%'),
          el('td', {}, String(g.paused)),
        ]))),
      ])),
    ]));
  }
  box.appendChild(el('div', { class: 'card' }, [el('h3', { style: 'margin:0 0 10px' }, '按账号'), el('div', { class: 'tbl-wrap' }, tbl)]));

    if (hs.trend && hs.trend.length) {
      box.appendChild(el('div', { class: 'card' }, [
        el('div', { class: 'card-h' }, [el('h3', {}, '按时段的效果'), el('div', { class: 'grow' }), el('span', { class: 'small' }, '按结果产生的小时归段；只算成功/失败，不含待人工')]),
        el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
          el('thead', {}, el('tr', {}, ['时段', '成功', '失败', '成功率'].map((t) => el('th', {}, t)))),
          el('tbody', {}, (hs.byHour || []).map((b) => el('tr', {}, [
            el('td', {}, b.label),
            el('td', {}, String(b.ok)),
            el('td', { style: b.fail ? 'color:#ff4d4f' : '' }, String(b.fail)),
            el('td', { class: b.rate == null ? '' : (b.rate >= 60 ? 'ok' : 'bad') }, b.rate == null ? '—' : (b.rate + '%')),
          ]))),
        ])),
      ]));
      box.appendChild(el('div', { class: 'card' }, [
        el('h3', { style: 'margin:0 0 10px' }, '按天（最近 7 天）'),
        el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
          el('thead', {}, el('tr', {}, [el('th', {}, '日期'), el('th', {}, '成功'), el('th', {}, '失败'), el('th', {}, '待人工'), el('th', {}, '暂停')])),
          el('tbody', {}, hs.trend.map((d) => el('tr', {}, [
            el('td', {}, d.day), el('td', {}, String(d.ok)),
            el('td', {}, d.fail ? el('span', { class: 'delta down' }, String(d.fail)) : '0'),
            el('td', {}, String(d.manual)), el('td', {}, String(d.paused)),
          ]))),
        ])),
      ]));
    }
  }

  window.pageHealth = pageHealth;
  window.loadHealth = loadHealth;
})();
