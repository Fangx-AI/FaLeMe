/* 发了么 前端：多标签 + 账号空间 + 一键发布 + 记录 */
(() => {
  'use strict';

  // ---------------- 基础 ----------------
  const $ = (sel, root) => (root || document).querySelector(sel);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const sizeText = (n) => (!n ? '0 B' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.round(n / 1024) + ' KB' : n + ' B');
  const el = (tag, props, kids) => {
    const node = document.createElement(tag);
    if (props) {
      const entries = Object.entries(props);
      for (const [k, v] of entries) {
        if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      }
      for (const [k, v] of entries) {
        if (k.startsWith('on') && typeof v === 'function') continue;
        if (k === 'class') node.className = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'text') node.textContent = v;
        else if (v === false) continue; // 布尔属性传 false 时不要留 checked/disabled 之类的空属性
        else if (v !== undefined && v !== null) node.setAttribute(k, v);
      }
    }
    for (const kid of [].concat(kids || [])) {
      if (kid == null) continue;
      node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    }
    return node;
  };

  let toastTimer = null;
  function prettyName(n) { return String(n || '').replace(/^\d{10,}-/, ''); }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  let offTimer = null, offAttempts = 0;
  const LIVE_SEQ_MS = 380;
  function useEmbed() { return !!(window.dyWin && window.dyWin.embed); }
  const EMBED_LOGIN = { xhs: 'https://creator.xiaohongshu.com/login', douyin: 'https://creator.douyin.com/' };
  const EMBED_HOME = { xhs: 'https://creator.xiaohongshu.com/creator/home', douyin: 'https://creator.douyin.com/creator-micro/home' };
  function platformUrls(platform) {
    const list = (state.info && state.info.platforms) || [];
    const meta = list.filter((p) => p && p.key === platform)[0] || null;
    const login = (meta && (meta.loginUrl || meta.qrLoginUrl || meta.homeUrl)) || EMBED_LOGIN[platform] || EMBED_HOME[platform] || '';
    const home = (meta && (meta.homeUrl || meta.loginUrl || meta.qrLoginUrl)) || EMBED_HOME[platform] || EMBED_LOGIN[platform] || '';
    return { login: login, home: home };
  }
  function embedUrlFor(a, forceLogin) {
    if (!a || a.platform === 'demo') return '';
    const urls = platformUrls(a.platform);
    const pinned = state.loginEntry && state.loginEntry[a.id];
    const opening = state.openingAccounts && state.openingAccounts[a.id];
    if (pinned && (forceLogin || opening || a.loginState !== 'ok')) return pinned;
    if (forceLogin || a.loginState !== 'ok') return urls.login;
    return urls.home;
  }
  let embedFrame = null;
  // A user selection can submit its bounds this turn. Resize/layout still wait for a frame.
  let selectionQueued=false;
  function selectEmbed(){
    if(!useEmbed() || selectionQueued)return;
    if(embedFrame!==null){cancelAnimationFrame(embedFrame);embedFrame=null}
    selectionQueued=true;
    queueMicrotask(()=>{
      selectionQueued=false;
      if(state.artPublishing || state.loginPopup){scheduleEmbed();return}
      syncEmbed().catch(()=>{});
    });
  }
  function scheduleEmbed() {
    if (!useEmbed() || embedFrame !== null) return;
    embedFrame = requestAnimationFrame(() => {
      embedFrame = null;
      if (state.artPublishing) { placeArticleView().catch(() => {}); return; }
      if (state.loginPopup) { placeLoginView().catch(() => {}); return; }
      syncEmbed().catch(() => {});
    });
  }
  function blankEmbedId(id) {
    return 'tab-' + String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  }
  function normalizeNavUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (/^(javascript|data|file|blob):/i.test(s)) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
    try {
      const u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return u.href;
    } catch (e) { return ''; }
  }
  function paintUrlBar(text) {
    const ub = document.querySelector('input.url-text');
    if (!ub || document.activeElement === ub) return;
    ub.value = text || '';
  }
  function shownUrl(id) {
    if (isBlankSel(id)) return (state.blankUrls && state.blankUrls[id]) || '';
    if (state.embedUrls && state.embedUrls[id]) return state.embedUrls[id];
    const info = state.live && state.live[id];
    if (info && info.url && info.url !== 'about:blank') return info.url;
    const cur = (state.accounts || []).filter((a) => a.id === id)[0];
    if (!cur) return '';
    try { return embedUrlFor(cur, false) || ''; } catch (e) { return ''; }
  }
  async function syncEmbed() {
    if (!useEmbed()) return;
    if (state.artPublishing) return { ok: false, publishing: true };
    if (state.loginPopup) return { ok: false, login: true };
    const modal = document.querySelector('#modal');
    const modalOpen = modal && !modal.classList.contains('hidden');
    const blank = isBlankSel(state.panelSel);
    const blankUrl = blank ? ((state.blankUrls && state.blankUrls[state.panelSel]) || '') : '';
    const acc = blank ? null : ((typeof paneAcc === 'function') ? paneAcc() : null);
    const hide = document.hidden || state.active !== 'panel' || modalOpen || !!document.querySelector('dialog[open]') || (blank ? !blankUrl : !acc);
    if (hide) { await window.dyWin.embed.hide(); return { ok: false, url: '', hidden: true }; }
    const host = document.querySelector(blank ? '.nt-home.sel.browsing .embed-host' : '.live-pane.sel .embed-host');
    if (!host) { await window.dyWin.embed.hide(); return { ok: false, url: '', hidden: true }; }
    const r = host.getBoundingClientRect();
    if (r.width < 80 || r.height < 80) { await window.dyWin.embed.hide(); return { ok: false, url: '', hidden: true }; }
    const embedId = blank ? blankEmbedId(state.panelSel) : acc.id;
    const typed = !blank && state.navWant && state.navWant[acc.id];
    const force = window.__embedForce === embedId || window.__embedForce === state.panelSel || !!typed;
    if (window.__embedForce === embedId || window.__embedForce === state.panelSel) window.__embedForce = null;
    if (typed) delete state.navWant[acc.id];
    const want = blank ? blankUrl : (typed || embedUrlFor(acc, force));
    const selected = state.panelSel;
    const showFailure = () => {
      if(blank || state.active!=='panel' || state.panelSel!==selected || state.loginPopup || state.artPublishing ||
         !host.isConnected || host!==document.querySelector('.live-pane.sel .embed-host')) return;
      const bar=document.querySelector('.panel-split .url-bar');
      if(!bar || bar.querySelector('.space-retry')) return;
      const retry=el('button',{type:'button',class:'space-retry',title:'重新打开当前账号的平台页面',onclick:()=>{
        if(state.panelSel!==selected || !host.isConnected || state.active!=='panel')return;
        retry.remove();
        if(want){
          if(!state.navWant)state.navWant={};
          state.navWant[selected]=want;
        }
        scheduleEmbed();
      }},'页面未打开，重试');
      bar.querySelector('.url-text')?.after(retry);
      toast('当前账号的平台页面未打开，可在地址栏旁重试。');
    };
    let res;
    try { res = await window.dyWin.embed.show({
      id: embedId,
      accountId: blank ? embedId : acc.id,
      partitionId: blank ? embedId : acc.id,
      url: want,
      force: !!force,
      bounds: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
    });
    } catch {
      showFailure();
      return {ok:false};
    }
    if (selected !== state.panelSel || state.active !== 'panel' || state.loginPopup || state.artPublishing) return {ok:false,stale:true};
    if (res && res.login) return res;
    if (!blank && res?.ok===false && res.error) { showFailure(); return res; }
    if (res?.ok && host.isConnected) document.querySelector('.panel-split .space-retry')?.remove();
    if (res && res.url && res.url !== 'about:blank') paintUrlBar(res.url);
    if (!blank && res && res.loggedIn) applyEmbedPayload({ id: acc.id, url: res.url, loggedIn: true, nickname: res.nickname, avatar: res.avatar });
    return res || { ok: false, url: '' };
  }
  let refreshCoalesce = null;
  function scheduleRefresh() {
    if (refreshCoalesce) return;
    refreshCoalesce = setTimeout(() => {
      refreshCoalesce = null;
      refresh(true).catch(() => {});
    }, 450);
  }

  function reconnectOverlay(text) {
    let ov = document.querySelector('.reconnect');
    if (!ov) {
      ov = el('div', { class: 'reconnect' }, [
        el('div', { class: 'rc-card' }, [
          el('div', { class: 'rc-spin' }, ''),
          el('h3', {}, '正在重新连接内网服务'),
          el('p', { class: 'rc-text' }, text || '数据服务没有响应，正在自动重试…'),
          el('div', { class: 'rc-acts' }, [
            el('button', { class: 'btn primary', onclick: () => { if (offTimer) { clearTimeout(offTimer); offTimer = null; } markOffline(); } }, '立即重试'),
          ]),
        ]),
      ]);
      document.body.appendChild(ov);
    }
    const t = ov.querySelector('.rc-text');
    if (t) t.textContent = text || '数据服务没有响应，正在自动重试…';
  }

  function markOffline() {
    if (offTimer) return;
    offAttempts = 0;
    reconnectOverlay('数据服务没有响应，正在自动重试…');
    const probe = async () => {
      offAttempts += 1;
      try {
        const r = await fetch('/api/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ method: 'accounts.list', params: {} }),
        });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        await r.json();
      } catch (e) {
        reconnectOverlay('数据服务没有响应，正在自动重试…（第 ' + offAttempts + ' 次）');
        return false;
      }
      clearTimeout(offTimer);
      offTimer = null;
      const ov = document.querySelector('.reconnect');
      if (ov) ov.remove();
      try { await refresh(); renderAll(); toast('已重新连上内网服务'); } catch (e) {}
      return true;
    };
    const scheduleProbe = () => {
      const wait = offAttempts < 4 ? 2000 : offAttempts < 10 ? 5000 : 10000;
      offTimer = setTimeout(async () => {
        offTimer = null;
        const ok = await probe();
        if (!ok) scheduleProbe();
      }, wait);
    };
    scheduleProbe();
  }

  // 把服务端的失败分类翻译成「下一步该做什么」，而不是把技术错误甩给用户
  function describeErr(e) {
    const code = e && e.code;
    const hint = e && e.hint;
    const map = {
      login: '这个账号看起来没登录：先去「账号空间」点「登录（打开窗口）」扫码，再回来抓取。',
      changed: '平台页面结构变了（改版）：先点「检查更新」，或手动打开页面确认还能看到列表。',
      'not-found': '页面上没找到这条（可能已删除，或不在当前列表里）：刷新列表再试。',
      unsupported: '这个平台还不支持评论/私信。',
      account: '账号不存在：去账号管理器核对。',
    };
    const base = map[code] || (e && e.message) || '操作失败';
    return hint ? base + '（' + hint + '）' : base;
  }
  window.__describeErr = describeErr;

  async function rpc(method, params) {
    let r;
    try {
      r = await fetch('/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, params: params || {} }),
      });
    } catch (netErr) {
      markOffline();
      throw netErr;
    }
    const j = await r.json().catch(() => ({ ok: false, error: '返回不是 JSON' }));
    if (!j.ok) { const e = new Error(j.error || '调用失败'); e.code = j.code || ''; e.hint = j.hint || ''; throw e; }
    if (document.querySelector('.reconnect')) {
      const ov = document.querySelector('.reconnect');
      if (ov) ov.remove();
      if (offTimer) { clearTimeout(offTimer); offTimer = null; }
    }
    return j.data;
  }

  let returnTo;
  const dialogBox=$('#modal');
  new MutationObserver(()=>{
    if(dialogBox.classList.contains('hidden')&&returnTo){const previous=returnTo;returnTo=null;if(previous.isConnected)previous.focus({preventScroll:true})}
  }).observe(dialogBox,{attributes:true,attributeFilter:['class']});
  dialogBox.addEventListener('keydown',e=>{
    if(e.key!=='Tab')return;
    const list=[...dialogBox.querySelectorAll('button,input,select,textarea,a[href],[tabindex="0"]')].filter(x=>x.getClientRects().length&&!x.disabled);
    if(!list.length)return;
    if(e.shiftKey&&[list[0],dialogBox].includes(document.activeElement)){e.preventDefault();list.at(-1).focus()}
    else if(!e.shiftKey&&document.activeElement===list.at(-1)){e.preventDefault();list[0].focus()}
  });
  function modal(title, bodyNode, buttons) {
    if(dialogBox.classList.contains('hidden'))returnTo=document.activeElement;
    $('#modalTitle').textContent = title;
    const body = $('#modalBody');
    body.innerHTML = '';
    body.appendChild(bodyNode);
    const foot = $('#modalFoot');
    foot.innerHTML = '';
    (buttons || [{ label: '关闭' }]).forEach((b) => {
      foot.appendChild(el('button', {
        class: 'btn ' + (b.primary ? 'btn-primary' : ''),
        onclick: async () => {
          if (b.onClick) {
            try { const keep = await b.onClick(); if (keep) return; } catch (e) { toast(e.message); return; }
          }
          $('#modal').classList.add('hidden');
        },
      }, b.label));
    });
    $('#modal').classList.remove('hidden');
    body.scrollTop=0;dialogBox.focus({preventScroll:true});
  }
  $('#modalClose').onclick = () => $('#modal').classList.add('hidden');
  // Esc 关弹窗；点弹窗外的遮罩也关（弹窗内点按钮不冒泡到这里）
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]') && !$('#modal').classList.contains('hidden')) {
      e.preventDefault();
      $('#modal').classList.add('hidden');
    }
  });
  (function () {
    const host = $('#modal');
    if (host && !host.dataset.maskBound) {
      host.dataset.maskBound = '1';
      host.addEventListener('mousedown', (e) => { if (e.target === host) host.classList.add('hidden'); });
    }
  })();

  async function uploadFiles(fileList) {
    const out = [];
    for (const f of Array.from(fileList || [])) {
      const r = await fetch('/api/upload?name=' + encodeURIComponent(f.name), { method: 'POST', body: f });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || '上传失败');
      out.push({ path: j.path, name: j.name, size: j.size });
    }
    return out;
  }

  // ---------------- 状态 ----------------
  let renderToken = 0;
  const state = {
  noAutoStartUntil: {},
  railQuery: '',
  railSort: 'recent',
  railSel: {},
  pubMore: false,
    pubOnlyReady: false,
  ai: null,
  cmtTab: 'comment',
  inspire: null,
    info: {},
    accounts: [],
    environments: [],
    drafts: [],
    tasks: [],
    settings: {},
    uploads: [],
    live: {},
    tabs: [{ route: 'panel' }],
    blankTabs: [{ id: 'home' }],
    panelSel: 'home',
    openingAccounts: {},
    loginEntry: {},
    active: 'panel',
    openGroups: { pub: true },
    pub: {},
    recordsTab: 'list',
    recordQuery: '',
    recordType: '',
  recordPlat: '',
  recordRange: '',
  };

  const PLATFORMS = {
    xhs: { name: '小红书', color: '#ff2e4d', short: '红' },
    douyin: { name: '抖音', color: '#161823', short: '抖' },
    wechat: { name: '微信公众号', color: '#07c160', short: '公' },
    bili: { name: '哔哩哔哩', color: '#fb7299', short: 'B' },
    sph: { name: '微信视频号', color: '#f5a623', short: '视' },
    qy: { name: '企微', color: '#2a9d54', short: '企' },
    kuaishou: { name: '快手', color: '#ff5000', short: '快' },
    baijiahao: { name: '百家号', color: '#2932e1', short: '百' },
    om: { name: '企鹅号', color: '#2fa84f', short: '鹅' },
    toutiao: { name: '头条号', color: '#f04142', short: '头' },
    weibo: { name: '微博', color: '#e6162d', short: '微' },
    zhihu: { name: '知乎', color: '#0084ff', short: '知' },
    sohu: { name: '搜狐号', color: '#f7b500', short: '搜' },
    jianshu: { name: '简书号', color: '#e74c3c', short: '简' },
    yiche: { name: '易车号', color: '#1a6cff', short: '易' },
    netease: { name: '网易号', color: '#d81e06', short: '网' },
    dayu: { name: '大鱼号', color: '#ff7300', short: '鱼' },
    yidian: { name: '一点号', color: '#e74c3c', short: '点' },
    xueqiu: { name: '雪球号', color: '#0a5fd8', short: '雪' },
    demo: { name: '本地演练', color: '#3fae4a', short: '演' },
  };
  const PLATFORM_LOGOS = {
    xhs: '/ui/platforms/xhs.png', douyin: '/ui/platforms/douyin.png',
    wechat: '/ui/platforms/wechat.png', gzh: '/ui/platforms/wechat.png',
    bili: '/ui/platforms/bili.png', bilibili: '/ui/platforms/bili.png',
    sph: '/ui/platforms/sph.png', shipinhao: '/ui/platforms/sph.png',
    qy: '/ui/platforms/qy.png', kuaishou: '/ui/platforms/kuaishou.png',
    baijiahao: '/ui/platforms/baijiahao.png', om: '/ui/platforms/om.png',
    toutiao: '/ui/platforms/toutiao.png', weibo: '/ui/platforms/weibo.png',
    zhihu: '/ui/platforms/zhihu.png', sohu: '/ui/platforms/sohu.png',
    jianshu: '/ui/platforms/jianshu.png', yiche: '/ui/platforms/yiche.png',
    netease: '/ui/platforms/netease.png', dayu: '/ui/platforms/dayu.png',
    yidian: '/ui/platforms/yidian.png', xueqiu: '/ui/platforms/xueqiu.png',
  };
  function markNativeLogo(ev) {
    const img = ev.currentTarget || ev.target;
    if (!img) return;
    // 账号列圆头像、本人头像、名字旁平台标固定铺满，不按原图像素缩小。
    if (img.classList.contains('rr-plat-ico') || img.classList.contains('acct-photo') || img.classList.contains('rail-fill')) return;
    const w = img.naturalWidth || 0;
    const h = img.naturalHeight || 0;
    if (w < 1 || h < 1 || (w >= 128 && h >= 128)) return;
    img.classList.add('logo-native');
    img.style.width = w + 'px';
    img.style.height = h + 'px';
    img.style.objectFit = 'none';
    img.style.maxWidth = 'none';
    img.style.maxHeight = 'none';
  }
  function accountMark(a) {
    const plat = PLATFORMS[a && a.platform] || {};
    const letter = (a && a.name || plat.short || '?').slice(0, 1);
    const src = PLATFORM_LOGOS[a && a.platform];
    if (!src) return letter;
    return el('img', {
      class: 'plat-logo',
      src: src,
      alt: '',
      onload: markNativeLogo,
      onerror: (ev) => {
        const n = ev.currentTarget || ev.target;
        const box = n && n.parentNode;
        if (!box || box.getAttribute('data-fallback') === '1') return;
        box.setAttribute('data-fallback', '1');
        box.textContent = letter;
      },
    });
  }
  function safeAvatarUrl(raw) {
    const s = String(raw || '').trim();
    if (!/^https?:\/\//i.test(s) || s.length > 2000) return '';
    return s;
  }
  function platIco(platform, cls) {
    const src = PLATFORM_LOGOS[platform];
    if (!src) return null;
    const name = cls || 'rr-plat-ico';
    const props = {
      class: name,
      src: src,
      alt: '',
      onerror: (ev) => {
        const n = ev.currentTarget || ev.target;
        if (n && n.parentNode) n.remove();
      },
    };
    // 名字旁的平台小标固定 14×14。添加账号大格子等其它位置仍不拉大小图。
    if (name !== 'rr-plat-ico') props.onload = markNativeLogo;
    return el('img', props);
  }
  function railLogo(a, plat) {
    const logo = PLATFORM_LOGOS[a && a.platform];
    const letter = ((a && a.name) || (plat && plat.short) || '?').slice(0, 1);
    if (!logo) {
      return el('div', { class: 'rr-avatar', style: 'background:' + plat.color + '1a;color:' + plat.color }, letter);
    }
    return el('div', { class: 'rr-avatar has-logo' }, el('img', {
      class: 'plat-logo rail-fill',
      src: logo,
      alt: '',
      onerror: (ev) => {
        const n = ev.currentTarget || ev.target;
        const box = n && n.parentNode;
        if (!box || box.getAttribute('data-fallback') === '1') return;
        box.setAttribute('data-fallback', '1');
        box.classList.remove('has-logo');
        box.style.background = plat.color + '1a';
        box.style.color = plat.color;
        box.textContent = letter;
      },
    }));
  }
  function railAvatar(a, plat) {
    const photo = safeAvatarUrl(a && a.avatar);
    const logo = PLATFORM_LOGOS[a && a.platform];
    if (!photo) return railLogo(a, plat);
    return el('div', { class: 'rr-avatar has-photo' }, el('img', {
      class: 'acct-photo',
      src: photo,
      alt: '',
      referrerpolicy: 'no-referrer',
      onerror: (ev) => {
        const img = ev.currentTarget || ev.target;
        const box = img && img.parentNode;
        if (!box || box.getAttribute('data-fallback') === '1') return;
        box.setAttribute('data-fallback', '1');
        box.classList.remove('has-photo');
        if (logo) {
          box.classList.add('has-logo');
          box.replaceChildren(el('img', { class: 'plat-logo rail-fill', src: logo, alt: '' }));
        } else {
          box.style.background = plat.color + '1a';
          box.style.color = plat.color;
          box.textContent = (a.name || plat.short || '?').slice(0, 1);
        }
      },
    }));
  }

  const KINDS = {
    'pub-video': { title: '视频发布', media: '视频', accept: 'video/*', sub: '支持多视频、多平台、多账号同时发布', mode: 'video' },
    'pub-article': { title: '文章发布', media: '封面图', accept: 'image/*', sub: '支持多篇文章、多平台、多账号同时发布', mode: 'image' },
    'pub-image': { title: '图片发布', media: '图片', accept: 'image/*', sub: '支持多图、多平台、多账号同时发布', mode: 'image' },
  };

  function icon(name) {
    const paths = {
      panel: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.4"/>',
      create: '<path d="M12 20h8"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4 11.5-11.5z"/>',
      pub: '<path d="M8 5.5v13l11-6.5L8 5.5z"/>',
      data: '<path d="M4 19.5h16"/><path d="M7 16.5v3"/><path d="M12 10.5v9"/><path d="M17 13.5v6"/>',
      market: '<path d="M4.5 9.5h15l-1.2 9.5H5.7L4.5 9.5z"/><path d="M8.5 9.5V7.2a3.5 3.5 0 0 1 7 0V9.5"/>',
      grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2"/>',
      spark: '<path d="M12 3.5 13.4 8.6 18.5 10 13.4 11.4 12 16.5 10.6 11.4 5.5 10 10.6 8.6 12 3.5z"/>',
      cut: '<circle cx="6.5" cy="7" r="2.2"/><circle cx="6.5" cy="17" r="2.2"/><path d="M8.4 8.4 19 17.5M8.4 15.6 19 6.5"/>',
      play: '<path d="M8 5.5v13l11-6.5L8 5.5z"/>',
      image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.3"/><path d="m4.5 16 4.2-3.6 2.8 2.4 2.2-2 5.8 4.2"/>',
      gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3.8v2M12 18.2v2M3.8 12h2M18.2 12h2M6.1 6.1l1.4 1.4M16.5 16.5l1.4 1.4M17.9 6.1 16.5 7.5M7.5 16.5 6.1 17.9"/>',
      layers: '<path d="M12 4 4 8l8 4 8-4-8-4z"/><path d="m4 12 8 4 8-4"/><path d="m4 16 8 4 8-4"/>',
      back: '<path d="M14.5 6.5 9 12l5.5 5.5"/>',
      fwd: '<path d="M9.5 6.5 15 12l-5.5 5.5"/>',
      reload: '<path d="M19.5 12a7.5 7.5 0 1 1-2.1-5.2"/><path d="M19.5 4.5v4.2h-4.2"/>',
      up: '<path d="M12 18V6M7 11l5-5 5 5"/>',
      bulb: '<path d="M9 18h6M10 21h4"/><path d="M8.2 14.2a5.2 5.2 0 1 1 7.6 0C15 15.2 14.2 16 14.2 17H9.8c0-1-.8-1.8-1.6-2.8z"/>',
      list: '<path d="M9 7h10M9 12h10M9 17h10"/><circle cx="5" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="5" cy="17" r="1" fill="currentColor" stroke="none"/>',
    };
    return el('span', {
      class: 'ni-svg',
      html: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || '') + '</svg>',
    });
  }

  function glyph(id,size=18) {
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    const attrs={width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':true,class:'ds-icon'};
    for(const [k,v] of Object.entries(attrs))svg.setAttribute(k,v);
    for(const [tag,props] of window.studioGlyphs[id]||window.studioGlyphs.CircleHelp){
      const child=document.createElementNS(ns,tag);
      for(const [k,v] of Object.entries(props))child.setAttribute(k,v);
      svg.appendChild(child);
    }
    return svg;
  }

  const NAV = [
    { type: 'item', route: 'panel', title: '账号空间', icon: 'panel' },
    {
      type: 'group', key: 'create', title: '创作助手', icon: 'create',
      items: [['inspire', '创作灵感'], ['mix', '批量混剪'], ['vgen', '视频生成'], ['mixtask', '混剪任务'], ['gzh', '公众号编辑器'], ['tuwen', '图文编辑器']],
    },
    {
      type: 'group', key: 'pub', title: '一键发布', icon: 'pub',
      items: [['pub-video', '视频发布'], ['pub-article', '文章发布'], ['pub-image', '图片发布'], ['records', '发布记录'], ['calendar', '发布日历'], ['drafts', '草稿箱']],
    },
    {
      type: 'group', key: 'data', title: '数据中心', icon: 'data',
      items:[['dash','仪表盘'],['accounts','账号数据'],['works','作品数据'],['center','对标与采集'],['insights','运营分析']],
    },
    {type:'group',key:'comm',title:'评论私信',icon:'chat',items:[['comments','评论管理'],['dm','私信管理'],['monitor','监测设置']]},
    {type:'divider'},
    {type:'item',route:'gift',title:'邀请有礼',icon:'gift'},
    {type:'item',route:'market',title:'任务市场',icon:'market'},
    {type:'item',route:'connect',title:'连接AI',icon:'layers'}
  ];
  function originalService(b){
    b.append(el('div',{class:'empty-simple mid'},[el('h2',{},PAGES[state.active].title),
      el('p',{},'当前未启用这项服务。')]));
  }
  const PAGES = {
    harbor:{title:'工作台',render:b=>hb.home(b)},
    notify: { title: '通知', render: (b) => (typeof pageNotify === 'function' ? pageNotify(b) : b.appendChild(el('div', { class: 'placeholder' }, '通知页未加载'))) },
    panel: { title: '账号空间', render: pagePanel },
    'pub-video': { title: '视频发布', render: (b) => pagePublish(b, 'pub-video') },
    'pub-article': { title: '文章发布', render: (b) => pagePublish(b, 'pub-article') },
    'pub-image': { title: '图片发布', render: (b) => pagePublish(b, 'pub-image') },
    records: { title: '发布记录', render: pageRecords },
    calendar: { title: '发布日历', render: pageCalendarV2 },
    drafts: { title: '草稿箱', render: pageDrafts },
    health: { title: '账号健康', render: (b) => pageHealth(b) },
    review: { title: '复核队列', render: (b) => (typeof pageReview === 'function' ? pageReview(b) : b.appendChild(el('div', { class: 'placeholder' }, '复核页未加载'))) },
  dash: {title:'仪表盘',render:b=>window.replicaData(b,'dash')},
  'acc-data': { title: '账号管理', render: pageAccData },
    env: { title: '运行设置', render: pageEnv },
    envs: { title: '环境管理', render: pageEnvs },
    inspire: { title: '创作灵感', render: pageInspire },
    mix: { title: '批量混剪', render: pageMix },
    vgen: { title: '视频生成', render: pageVGen },
    mixtask: { title: '混剪任务', render: pageMixTasks },
    gzh: { title: '公众号编辑器', render: (b) => pageEditor(b, 'gzh') },
    tuwen: { title: '图文编辑器', render: (b) => pageEditor(b, 'tuwen') },
    works: { title: '作品数据', render:b=>window.replicaData(b,'works') },
    accounts:{title:'账号数据',render:b=>window.replicaData(b,'accounts')},
    insights:{title:'运营分析',render:b=>window.drawInsights(b)},
    center:{title:'对标与采集',render:b=>window.drawCenter(b)},
    olddata:{title:'旧版账号数据',render:pageWorks},
    olddash:{title:'数据看板',render:pageDash},
    dm:{title:'私信管理',render:b=>{state.cmtTab='dm';pageComments(b)}},
    monitor:{title:'监测设置',render:b=>{b.append(autoReplyCard(null,'comment'),autoReplyCard(null,'dm'))}},
    connect:{title:'模型设置',render:b=>b.append(aiCard())},
    gift:{title:'邀请有礼',render:originalService},
    comments: { title: '评论管理', render:b=>{state.cmtTab='comment';window.drawComments(b,{state,rpc,modal,toast,glyph,accountMark,PLATFORMS,openTab,autoReplyCard,visit(a,url){state.navWant=state.navWant||{};if(url)state.navWant[a.id]=url;state.panelSel=a.id;openTab('panel');selectPane(a.id)}})} },
    market: { title: '任务市场', render: originalService },
    tools: { title: '工具', render: pageTools },
  };

  // ---------------- 标签页 ----------------
  function openTab(route) {
    const parent=NAV.find(n=>n.items?.some(([k])=>k===route));if(parent)state.openGroups={[parent.key]:true};
    if(!Object.hasOwn(PAGES,route))route='harbor';
    if (!state.tabs.some((t) => t.route === route)) state.tabs.push({ route });
    state.active = route;
    try { history.replaceState(null, '', '#/' + route); } catch (e) {}
    renderAll();
  }
  // 跳到某个页签，并把要点的按钮高亮一下（引导页「去做」用）
  function goTo(route, opts) {
    opts = opts || {};
    openTab(route);
    const started = Date.now();
    const want = [].concat(opts.btn || []);
    const tick = function () {
      let target = null;
      if (opts.sel) target = document.querySelector(opts.sel);
      if (!target && want.length) {
        const list = Array.from(document.querySelectorAll('button, a, .link'));
        target = list.find(function (b) { return want.indexOf(b.innerText.trim()) >= 0; }) || null;
      }
      if (target) {
        // 页面可能还在异步渲染，重新找到节点就补一次高亮
        if (!target.classList.contains('focus-flash')) target.classList.add('focus-flash');
        try { target.scrollIntoView({ block: 'center' }); } catch (e) {}
        if (!opts.__cleared) {
          opts.__cleared = true;
          const __node = target;
          setTimeout(function () { try { __node.classList.remove('focus-flash'); } catch (e) {} }, 3600);
        }
      }
      if (Date.now() - started < 4200) { setTimeout(tick, 200); return; }
      // 兜底：目标没找到就把页面标题亮一下，起码让人知道已经跳过来了
      const head = document.querySelector('.page-head h2') || document.querySelector('.page h2');
      if (head) {
        head.classList.add('focus-flash');
        try { head.scrollIntoView({ block: 'center' }); } catch (e) {}
        setTimeout(function () { head.classList.remove('focus-flash'); }, 2600);
      }
    };
    tick();
  }

  // 从通知/别处跳到某一条发布记录：清掉筛选、定位到那一行并闪一下
  window.focusTask = function (taskId, accountId) {
    if (!taskId && !accountId) return;
    state.recordsTab = 'list';
    state.recordTarget = { taskId, accountId };
    openTab('records');
  };
  // 从通知跳到某条评论/私信：切到账号、滚到那一行并闪一下
  window.focusComment = function (accountId, author, text, kind) {
    if(kind!=='dm'){window.commentTarget={accountId,author,text};openTab('comments');renderPage();return}
    if(kind==='dm'){state.commentAcc=accountId;openTab('dm');return}
    openTab('comments');
    if (accountId) state.commentAcc = accountId;
    if (kind) state.cmtTab = kind;
    renderPage();
    const started = Date.now();
    const key = String(author || '') + '|' + String(text || '').slice(0, 24);
    function tick() {
      if (state.active !== 'comments') { if (Date.now() - started < 4200) setTimeout(tick, 150); return; }
      let row = key && key !== '|' ? document.querySelector('tr[data-cmt="' + key.replace(/"/g, '\\"') + '"]') : null;
      if (!row) {
        const rows = Array.prototype.slice.call(document.querySelectorAll('tr[data-cmt]'));
        row = rows.find(function (r) { return author && r.getAttribute('data-cmt').indexOf(String(author)) === 0; })
          || rows.find(function (r) { return text && r.getAttribute('data-cmt').indexOf(String(text).slice(0, 8)) > 0; })
          || rows.find(function (r) { return text && r.innerText.replace(/\s+/g, '').indexOf(String(text).replace(/^[^：:]*[：:]/, '').slice(0, 10)) >= 0; })
          || rows[0] || null;
      }
      if (row) {
        // 页面随时可能被 refresh 重渲染：只要还在时间窗内就补回高亮
        if (!row.classList.contains('focus-flash')) {
          row.classList.add('focus-flash');
          try { row.scrollIntoView({ block: 'center' }); } catch (e) {}
        }
        if (Date.now() - started < 3600) {
          setTimeout(tick, 150);
        } else {
          Array.prototype.forEach.call(document.querySelectorAll('tr.focus-flash'), function (n) { n.classList.remove('focus-flash'); });
        }
        return { ok: true, text: row.innerText.replace(/\s+/g, ' ').slice(0, 30) };
      }
      if (Date.now() - started < 4200) { setTimeout(tick, 150); return; }
      toast('没找到这条评论/私信，可能账号还没抓过');
      return { ok: false };
    }
    setTimeout(tick, 120);
    return { ok: true, pending: true };
  };
  // 从通知跳到某个账号：滚到那张卡，先闪卡片，再闪「启动」
  window.focusAccount = function (accountId) {
    if (!accountId) return { ok: false, why: 'no-id' };
    openTab('panel');
    const started = Date.now();
    let cardBlinked = false;
    function findCard() {
      return document.querySelector('#acct-' + accountId) || document.querySelector('.live-pane[data-id="' + accountId + '"]');
    }
    function tick() {
      if (state.active !== 'panel') { if (Date.now() - started < 4200) setTimeout(tick, 150); return; }
      const card = findCard();
      if (card) {
        if (!cardBlinked) {
          cardBlinked = true;
          card.classList.add('focus-flash');
          try { card.scrollIntoView({ block: 'center' }); } catch (e) {}
          setTimeout(function () { try { card.classList.remove('focus-flash'); } catch (e) {} }, 2400);
        }
        const btn = Array.prototype.slice.call(card.querySelectorAll('button')).find(function (b) { return b.innerText.trim() === '启动'; });
        if (btn) {
          if (!btn.classList.contains('focus-flash')) {
            btn.classList.add('focus-flash');
            const __b = btn;
            setTimeout(function () { try { __b.classList.remove('focus-flash'); } catch (e) {} }, 3800);
          }
          return { ok: true, accountId: accountId, btn: btn.innerText.trim() };
        }
      }
      if (Date.now() - started < 4200) { setTimeout(tick, 150); return; }
      toast('没找到这个账号的卡片或「启动」按钮，可能已登录或已删除');
      return { ok: false, why: 'not-found' };
    }
    setTimeout(tick, 120);
    return { ok: true, pending: true };
  };
  function closeTab(route) {
    const i = state.tabs.findIndex((t) => t.route === route);
    if (i < 0) return;
    state.tabs.splice(i, 1);
    if (!state.tabs.length) state.tabs.push({ route: 'panel' });
    if (state.active === route) return openTab(state.tabs[Math.max(0, i - 1)].route);
    renderAll();
  }
  function plusTab(){return el('button',{class:'tab-add',title:'新建标签页',onclick:()=>{if(state.active!=='panel')openTab('panel');addBlankTab()}},'+')}
  // Opening order and last-used order are independent, local to the current window.
  const recentPanes=[], paneOrder=[];
  function rememberPane(id) {
    if(!isBlankSel(id)){
      if(!state.accounts.some(a=>a.id===id && inPanelList(a)))return;
      state.openAccountTabs??=[];
      if(!state.openAccountTabs.includes(id))state.openAccountTabs.push(id);
    }
    if(!paneOrder.includes(id))paneOrder.push(id);
    const i=recentPanes.indexOf(id);
    if(i!==-1)recentPanes.splice(i,1);
    recentPanes.unshift(id);
  }
  function forgetPane(id){
    for(const list of [recentPanes,paneOrder]){
      const at=list.indexOf(id);
      if(at!==-1)list.splice(at,1);
    }
  }
  function previousPane(){
    const valid=id=>state.openAccountTabs?.includes(id)&&state.accounts.some(a=>a.id===id&&inPanelList(a));
    const account=recentPanes.find(valid);
    if(account)return account;
    if(!state.blankTabs.length)state.blankTabs.push({id:'home'});
    return recentPanes.find(isBlankSel)||state.blankTabs[0].id;
  }
  function closeAccountTab(id){
    releaseClosedTab(id);
    state.openAccountTabs=state.openAccountTabs.filter(k=>k!==id);
    forgetPane(id);
    if(state.panelSel===id)state.panelSel=previousPane();
    renderPage();
  }
  function topTabs(){
    const list=[];
    for(const t of state.blankTabs||[{id:'home'}]){
      if(t.id==='home' && state.panelSel!==t.id && !t.searchForm?.q && !state.blankUrls?.[t.id])continue;
      list.push(el('div',{class:'acc-tab home'+(state.active==='panel'&&state.panelSel===t.id?' on':''),'data-acc':t.id,onclick:()=>{if(state.panelSel!==t.id){state.panelSel=t.id;renderPage()}}},[
        icon('grid'),el('span',{class:'at-nm'},t.searchForm?.q?.trim()||'新标签页'),el('button',{class:'at-x',type:'button',onclick:e=>{e.stopPropagation();closeBlankTab(t.id)}},'×')]));
    }
    for(const a of state.accounts.filter(a=>state.openAccountTabs?.includes(a.id)&&inPanelList(a))){
      list.push(el('div',{class:'acc-tab'+(state.active==='panel'&&state.panelSel===a.id?' on':''),'data-acc':a.id,onclick:()=>{if(state.active==='panel')selectPane(a.id);else{state.panelSel=a.id;openTab('panel')}autoLoginOnSelect(a)}},[
        platIco(a.platform,'nt-plat'),el('span',{class:'at-nm'},accountDisplayLabel(a)),
        el('button',{class:'at-x',type:'button',onclick:e=>{e.stopPropagation();closeAccountTab(a.id)}},'×')]));
    }
    list.sort((a,b)=>paneOrder.indexOf(a.dataset.acc)-paneOrder.indexOf(b.dataset.acc));
    for(const tab of list){
      tab.tabIndex=0;
      tab.title=tab.querySelector('.at-nm').textContent;
      const x=tab.querySelector('.at-x');
      x.setAttribute('aria-label','关闭 '+tab.title);
      tab.addEventListener('keydown',e=>{
        if(e.target!==tab)return;
        if(['Enter',' '].includes(e.key)){e.preventDefault();tab.click();document.querySelector('.acc-tab.on')?.focus()}
        if(e.key==='Delete'){x.click();document.querySelector('.acc-tab.on')?.focus()}
        if(['ArrowRight','ArrowLeft'].includes(e.key)){
          e.preventDefault();(e.key==='ArrowRight'?tab.nextElementSibling:tab.previousElementSibling)?.focus();
        }
      });
    }
    revealSelectedTab();
    return list;
  }
  function revealSelectedTab(){
    queueMicrotask(()=>{
      const tab=document.querySelector('#winTabs .acc-tab.on');
      if(!tab)return;
      const bar=tab.parentElement, a=tab.getBoundingClientRect(),r=bar.getBoundingClientRect();
      if(a.right>r.right-48)bar.scrollLeft+=a.right-r.right+48;
      else if(a.left<r.left)bar.scrollLeft-=r.left-a.left+6;
    });
  }
  function renderTabs() {}
  function renderNav() { hb.nav(); }
  window.__refreshNav=renderNav;
  function groupTags(a) {
    const list = Array.isArray(a.groups) ? a.groups : [];
    if (!list.length) return el('span', { class: 'tag tag-gray' }, '未分组');
    return el('span', { class: 'tag tag-green', title: '账号分组' }, list.join(' / '));
  }
  function paneAcc() {
    return (state.accounts || []).filter((a) => a.id === state.panelSel)[0] || null;
  }
  function isBlankSel(id) {
    return Array.isArray(state.blankTabs) && state.blankTabs.some((t) => t.id === id);
  }
  function addBlankTab() {
    if (!Array.isArray(state.blankTabs)) state.blankTabs = [];
    const id = 'blank-' + Date.now().toString(36);
    state.blankTabs.push({ id: id });
    state.panelSel = id;
    renderPage();
  }
  function markOpening(id) {
    if (!id) return;
    if (!state.openingAccounts) state.openingAccounts = {};
    state.openingAccounts[id] = true;
  }
  function inPanelList(a) {
    if (!a) return false;
    if (a.platform === 'demo' && a.loginState === 'ok') return true;
    // Account membership survives a login redirect. Publishing still requires 'ok'.
    return !!((a.loginState === 'ok' || (a.loginRequired && a.loginState === 'expired')) && stablePersonalName(a.name, a.platform));
  }
  function releaseClosedTab(id) {
    if (useEmbed() && window.dyWin.embed.releaseTab) window.dyWin.embed.releaseTab(id).catch(()=>{});
  }
  function closeBlankTab(id) {
    releaseClosedTab(blankEmbedId(id));
    state.blankTabs = (state.blankTabs || []).filter((t) => t.id !== id);
    forgetPane(id);
    if (state.panelSel === id) state.panelSel=previousPane();
    if(state.blankUrls)delete state.blankUrls[id];
    renderPage();
  }
  function paneUrlText(id) {
    if (isBlankSel(id)) return '新标签页 · 一次搜索，全网聚合';
    const info = state.live && state.live[id];
    if (info && info.running && info.url) return info.url;
    const cur = (state.accounts || []).filter((a) => a.id === id)[0];
    if (!cur) return '选择左侧账号';
    const p = PLATFORMS[cur.platform] || {};
    return cur.platform === 'demo' ? '本地演练站点（假页面，练手用）' : (p.name || cur.platform) + ' 后台（点「启动」后在这里操作）';
  }
  function setUrlBar(id) {
    paintUrlBar(shownUrl(id));
  }
  async function navCurrent(action) {
    if (state.loginPopup) { toast('先完成或关闭中间的登录窗口'); return; }
    const blank = isBlankSel(state.panelSel);
    if (blank && !(state.blankUrls && state.blankUrls[state.panelSel])) { toast('先输入网址'); return; }
    const acc = blank ? null : paneAcc();
    const id = blank ? blankEmbedId(state.panelSel) : (acc && acc.id);
    if (!id) { toast('先选一个账号'); return; }
    try {
      const r = await window.dyWin.embed.nav({ id: id, action: action });
      if (r && r.login) return;
      if (r && r.url) {
        if (blank) state.blankUrls[state.panelSel] = r.url;
        else { if (!state.embedUrls) state.embedUrls = {}; state.embedUrls[id] = r.url; }
        paintUrlBar(r.url);
      }
    } catch (e) { toast((e && e.message) || String(e)); }
  }
  async function submitUrlBar(ev) {
    if (!ev || ev.key !== 'Enter') return;
    ev.preventDefault();
    if (state.loginPopup) { toast('先完成或关闭中间的登录窗口'); return; }
    const url = normalizeNavUrl(ev.target && ev.target.value);
    if (!url) { toast('请输入网址'); return; }
    if (ev.target) ev.target.value = url;
    if (isBlankSel(state.panelSel)) {
      if (!state.blankUrls) state.blankUrls = {};
      state.blankUrls[state.panelSel] = url;
      window.__embedForce = blankEmbedId(state.panelSel);
      renderPage();
      return;
    }
    const acc = paneAcc();
    if (!acc) { toast('先选一个账号'); return; }
    if (!state.embedUrls) state.embedUrls = {};
    state.embedUrls[acc.id] = url;
    try {
      const r = await window.dyWin.embed.nav({ id: acc.id, url: url });
      if (r && r.login) return;
      if (r && r.ok && r.url) { paintUrlBar(r.url); return; }
    } catch (e) {}
    if (!state.navWant) state.navWant = {};
    state.navWant[acc.id] = url;
    window.__embedForce = acc.id;
    scheduleEmbed();
  }
  async function checkAllAccounts() {
    const list = (state.accounts || []).slice();
    if (!list.length) return toast('先添加账号');
    toast('开始逐个检测登录状态（' + list.length + ' 个）…');
    let ok = 0; let bad = 0;
    for (const a of list) {
      try { const r = await checkAccount(a); if (r && r.ok) ok += 1; else bad += 1; } catch (e) { bad += 1; }
    }
    toast('检测完成：正常 ' + ok + ' 个，异常 ' + bad + ' 个');
  }
  function selectPane(id) {
    if(!isBlankSel(id)&&!state.accounts.some(a=>a.id===id))return;
    if(id!==state.panelSel)document.querySelector('.panel-split .space-retry')?.remove();
    const fromBlank=isBlankSel(state.panelSel);
    state.panelSel=id;
    rememberPane(id);
    if(!isBlankSel(id)){
      const bar=document.getElementById('winTabs');
      if(fromBlank || !Array.from(bar?.children||[]).some(t=>t.dataset.acc===id)){
        if(bar)bar.replaceChildren(...topTabs(),plusTab());
      }else revealSelectedTab();
    }
    if (isBlankSel(id)) {
      state.panelSel = id;
      document.querySelectorAll('.rail-row').forEach((r) => r.classList.remove('on'));
      document.querySelectorAll('.acc-tab').forEach((t) => t.classList.toggle('on', t.dataset.acc === id));
      document.querySelectorAll('.live-stack > *').forEach((n) => {
        if (n.classList.contains('nt-home')) n.classList.toggle('sel', n.dataset.blank === id);
        else n.classList.remove('sel');
      });
      setUrlBar(id);
      selectEmbed();
      return;
    }
    const acc = (state.accounts || []).filter((a) => a.id === id)[0];
    if (!acc) return;
    state.panelSel = id;
    const stack = document.querySelector('.live-stack');
    if (useEmbed() && stack && stack.querySelector('.live-pane')?.dataset.acc !== id) {
      // Only replace the local toolbar. Electron keeps the web contents and unsaved forms.
      stack.querySelectorAll('.live-pane').forEach(p => p.remove());
      stack.appendChild(livePane(acc));
    }
    document.querySelectorAll('.rail-row').forEach((r) => r.classList.toggle('on', r.dataset.acc === id));
    document.querySelectorAll('.acc-tab').forEach((t) => t.classList.toggle('on', t.dataset.acc === id));
    document.querySelectorAll('.live-stack .live-pane').forEach((p) => p.classList.toggle('sel', p.dataset.acc === id));
    document.querySelectorAll('.nt-home').forEach((h) => h.classList.remove('sel'));
    setUrlBar(id);
    selectEmbed();
  }
  function openAccountMenu(a) {
  const fp = a.fingerprint || {};
  const body = el('div', {}, [
    el('div', { class: 'field' }, [el('label', {}, '备注'), el('input', { id: 'am-note', class: 'input', placeholder: '例如：美妆主号 / 公司共用', value: a.note || '' })]),
    el('div', { class: 'field' }, [el('label', {}, '标签（逗号分隔）'), el('input', { id: 'am-tags', class: 'input', placeholder: '美妆,日更', value: (a.tags || []).join(',') })]),
    el('div', { class: 'card-h', style: 'margin:14px 0 6px' }, [el('h4', {}, '指纹（每个账号独立）')]),
    el('div', { class: 'row2' }, [
      el('div', { class: 'field' }, [el('label', {}, 'User-Agent'), el('input', { id: 'am-ua', class: 'input', placeholder: '留空=默认 Chrome UA', value: fp.ua || '' })]),
      el('div', { class: 'field' }, [el('label', {}, '时区'), el('input', { id: 'am-tz', class: 'input', placeholder: 'Asia/Shanghai', value: fp.timezone || '' })]),
    ]),
    el('div', { class: 'row2' }, [
      el('div', { class: 'field' }, [el('label', {}, '视口宽'), el('input', { id: 'am-vw', class: 'input', type: 'number', placeholder: '1280', value: (fp.viewport && fp.viewport.width) || '' })]),
      el('div', { class: 'field' }, [el('label', {}, '视口高'), el('input', { id: 'am-vh', class: 'input', type: 'number', placeholder: '800', value: (fp.viewport && fp.viewport.height) || '' })]),
    ]),
    el('div', { class: 'small', style: 'color:#8a9a92' }, '保存后下次启动这个账号时生效（UA/时区/视口/语言）。'),
  ]);
  modal('账号设置 · ' + a.name, body, [
    { label: '取消', onClick: () => { closeModal(); } },
    { label: '保存', primary: true, onClick: async () => {
      const val = (id) => { const n = document.getElementById(id); return n ? String(n.value || '').trim() : ''; };
      const tags = val('am-tags').split(',').map((x) => x.trim()).filter(Boolean);
      const vw = Number(val('am-vw') || 0), vh = Number(val('am-vh') || 0);
      const patch = {

        note: val('am-note'),
        tags: tags,
        fingerprint: {
          ua: val('am-ua'),
          timezone: val('am-tz'),
          viewport: (vw && vh) ? { width: vw, height: vh } : null,
          locale: 'zh-CN',
        },
      };
      try { await rpc('accounts.update', Object.assign({ id: a.id }, patch)); closeModal(); toast('账号设置已保存'); refresh(); }
      catch (e) { toast('保存失败：' + (e && e.message ? e.message : e)); }
    } },
  ]);
}

function personalFrom(raw) {
  const s = String(raw || '').replace(/[\u200b\ufeff]/g, '').trim();
  const m = /(?:早上好|上午好|中午好|下午好|晚上好|你好)\s*[,，]\s*([^\s,，]{1,24})/.exec(s);
  return (m ? m[1] : s).trim().slice(0, 24);
}
function isUiNick(name) {
  const flat = String(name || '').replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, '');
  if (!flat) return true;
  if (/^(切换|充钻石|钻石|首页|发布|登录|扫码|退出账号|设置|数据中心|作品发布|内容管理|百家号|小红书|抖音)$/.test(flat)) return true;
  if (flat.indexOf('切换') >= 0 || flat.indexOf('充钻石') >= 0 || flat.indexOf('退出账号') >= 0) return true;
  if (/^(首页|全部关注|最新微博|特别关注|好友圈|自定义分组|名人明星|同学|同事|展开|微博|热门|推荐|视频|消息|写微博|发微博|我的主页|账号设置|退出|退出登录|切换账号|关注|热榜|知乎|写回答)$/.test(flat)) return true;
  if (/[?？]/.test(flat)) return true;
  if (flat.indexOf('点击打开') >= 0 || flat.toLowerCase().indexOf('undefined') >= 0 || flat.indexOf('平台公告') >= 0 || flat.indexOf('发布内容') >= 0) return true;
  if (/系统将|根据|公告|违规|开展|搜狐网|总内容量|内容量/.test(flat)) return true;
  const core = flat.replace(/[-—–－]/g, '');
  if (/^昨日/.test(core) || /^(粉丝数|总阅读|总阅读量|累计收益|开始创作|主页|创作)$/.test(core)) return true;
  if (/^(发布内容|创作中心|互动管理|数据分析|平台公告|精选|我的订阅|搜狐号|微信公众号|哔哩哔哩|视频号|企微|快手|企鹅号|头条号|简书号|易车号|网易号|大鱼号|一点号|雪球号|搜狐|名家沙龙|活动广场|搜狐号百科|全部|全部0|推荐|热门|最新)$/.test(flat)) return true;
  return false;
}
function isGreetingName(name) {
  return /(?:早上好|上午好|中午好|下午好|晚上好|你好)\s*[,，]/.test(String(name || ''));
}
function stablePersonalName(name, platform) {
  return !!name && !isPlaceholderName(name, platform) && !isUiNick(name) && !isGreetingName(name);
}
function isPlaceholderName(name, platform) {
  const n = String(name || '').trim();
  const plat = (PLATFORMS[platform] || {}).name || '';
  if (!n || n.length > 24) return true;
  if (/待登录|未命名|一站式|创作与服务|创作服务|创作者中心|创作者的|我是创作者|我是MCN机构|MCN机构|扫码登录|验证码登录|^创作者$|服务平台|数据中心|作品发布|内容管理|收入变现|智能创作/.test(n)) return true;
  if (/创作者/.test(n) && /平台|服务|一站/.test(n)) return true;
  if (/^(首页|通知|消息|设置|发布|登录)$/.test(n)) return true;
  if (plat && n === plat) return true;
  if (plat && n.indexOf(plat) === 0 && /(\d|号|待登录|创作者)/.test(n.slice(plat.length))) return true;
  return false;
}
function tempAccountName(platformKey) {
  const plat = (PLATFORMS[platformKey] || {}).name || '新账号';
  const base = platformKey === 'demo' ? plat : (plat + ' · 待登录');
  const names = (state.accounts || []).map((a) => a.name);
  if (names.indexOf(base) < 0) return base;
  let n = 2;
  while (names.indexOf(base + ' ' + n) >= 0) n += 1;
  return base + ' ' + n;
}
function railAccounts(query=state.railQuery) {
  const q = String(query || '').trim().toLowerCase();
  let list = state.accounts.filter((a) => inPanelList(a));
  if (q) {
    list = list.filter((a) => {
      const plat = (PLATFORMS[a.platform] || {}).name || a.platform || '';
      return String(a.name || '').toLowerCase().indexOf(q) >= 0 || String(plat).toLowerCase().indexOf(q) >= 0 || String(a.note || '').toLowerCase().indexOf(q) >= 0;
    });
  }
  const sel = state.railSort || 'recent';
  if (sel === 'name') list.sort((x, y) => String(x.name || '').localeCompare(String(y.name || ''), 'zh'));
  else if (sel === 'platform') list.sort((x, y) => String(x.platform || '').localeCompare(String(y.platform || '')) || String(x.name || '').localeCompare(String(y.name || ''), 'zh'));
  return list;
}

function selectedAccountIds() {
  return Object.keys(state.railSel || {}).filter((k) => state.railSel[k]);
}

async function batchStartSelected() {
  const ids = selectedAccountIds();
  if (!ids.length) { toast('先在左栏勾选要启动的账号'); return; }
  let ok = 0, bad = 0;
  for (const id of ids) {
    try {
      const r = await rpc('live.start', { id: id });
      if (r && r.ok) ok++; else bad++;
    } catch (e) { bad++; }
  }
  toast('批量启动：成功 ' + ok + ' 个' + (bad ? '，失败 ' + bad + ' 个' : ''));
  setTimeout(() => { refresh(); }, 600);
}

async function batchStopSelected() {
  const ids = selectedAccountIds();
  if (!ids.length) { toast('先在左栏勾选要关闭的账号'); return; }
  let ok = 0;
  for (const id of ids) {
    try { await rpc('live.stop', { id: id }); ok++; } catch (e) {}
  }
  ids.forEach((id) => { state.noAutoStartUntil[id] = Date.now() + 120000; state.autoStart[id] = true; });
  toast('已关闭 ' + ok + ' 个会话，2 分钟内不会再自动拉起');
  setTimeout(() => { refresh(); }, 400);
}

function pagePanel(box) {
    const pb = pauseBar();
    if (pb) box.appendChild(pb);

    if (!Array.isArray(state.blankTabs)) state.blankTabs = [{ id: 'home' }];
    const panelAccounts = (state.accounts || []).filter((a) => inPanelList(a));
    const available=new Set(panelAccounts.map(a=>a.id));
    state.openAccountTabs=(state.openAccountTabs||[]).filter(id=>available.has(id));
    for(const id of [...paneOrder])if(!isBlankSel(id)&&!available.has(id))forgetPane(id);
    const selId = (isBlankSel(state.panelSel) || panelAccounts.some((x) => x.id === state.panelSel))
      ? state.panelSel
      : previousPane();
    state.panelSel = selId;
    rememberPane(selId);

    const HOME_TOOLS = [
      ['账号分析', 'grid', 'accounts', 'tone-a'],
      ['AI 文案创作', 'spark', 'inspire', 'tone-b'],
      ['文案改写', 'cut', 'pub-article', 'tone-c'],
      ['AI 视频拆解', 'play', 'vgen', 'tone-d'],
      ['封面图制作', 'image', 'pub-image', 'tone-e'],
    ];
    function makeHome(tab, selected) {
      const tabId=tab.id;
      const opened = !!(state.blankUrls && state.blankUrls[tabId]);
      const prefs=tab.searchForm || (tab.searchForm={q:'',mode:0,platforms:['douyin','xhs','kuaishou','bili']});
      const titleForSearch=()=>{
        const tab=document.querySelector('.acc-tab.home.on');
        const name=prefs.q.trim()||'新标签页';
        if(tab?.dataset.acc===tabId){
          tab.querySelector('.at-nm').textContent=name;
          tab.title=name;
          tab.querySelector('.at-x').setAttribute('aria-label','关闭 '+name);
        }
      };
      const input=el('input',{class:'nt-input','aria-label':'搜索关键词',autocomplete:'off',value:prefs.q,oninput:e=>{prefs.q=e.target.value;titleForSearch()}});
      let {mode,platforms}=prefs;
      const chooser=el('button',{class:'nt-plats',title:'选择搜索平台',onclick:()=>window.DYQuick.search(input,platforms,apply,false)});
      function apply(next){
        platforms=prefs.platforms=next.slice();
        const label=p=>PLATFORMS[p]?.name||p;
        chooser.setAttribute('aria-label','选择搜索平台，当前为'+next.map(label).join('、'));
        chooser.replaceChildren(...next.slice(0,4).map(p=>el('span',{class:'fm-site'},[platIco(p,'rr-plat-ico'),label(p)])));
        if(next.length>4)chooser.append(el('span',{class:'fm-more'},'+'+(next.length-4)));
        chooser.append(glyph('ChevronDown',14));
      }
      apply(platforms);

      const search=async()=>{
       const keyword=input.value.trim();if(!keyword)return toast('先输入关键词');
       if(mode===0){window.searchSeed={keyword,runSearch:true,platforms};openTab('center');return}
       const url=mode===1?'https://www.baidu.com/s?wd='+encodeURIComponent(keyword):'https://www.doubao.com/chat/';
       if(mode===2){
         modal('AI搜索',el('div',{},[el('p',{},'打开豆包后，可粘贴以下问题。'),el('p',{},keyword)]),[{label:'取消'},{label:'复制问题并打开',primary:true,onClick:async()=>{await navigator.clipboard.writeText(keyword);await submitUrlBar({key:'Enter',preventDefault(){},target:{value:url}})}}]);return
       }
       await submitUrlBar({key:'Enter',preventDefault(){},target:{value:url}});
      };
      input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)search()};
      const modes=['新媒体搜索','搜索引擎','AI 搜索'];
      const hints=['输入关键词，搜索热门内容或对标账号','输入关键词，在百度中搜索','输入问题，复制后前往豆包提问'];
      const examples=[['AI 工具','商业博主','霸王茶姬'],['行业报告','新媒体趋势'],['帮我想 5 个 AI 工具选题','怎么分析一篇热门笔记？']];
      const batch=el('button',{class:'nt-count',onclick:()=>window.DYQuick.search(input,platforms,apply,true)},[glyph('Rows3',15),'批量搜索']);
      const scope=el('div',{class:'fm-scope'},[chooser,batch]);
      const sample=el('div',{class:'fm-examples'});
      const run=el('button',{class:'nt-go',onclick:search});
      const tabs=modes.map((label,i)=>el('button',{class:'nt-mode',onclick:()=>change(i,true)},label));
      function change(i,focus=false){
        mode=prefs.mode=i;
        tabs.forEach((b,n)=>{b.classList.toggle('on',i===n);b.setAttribute('aria-pressed',String(i===n))});
        input.placeholder=hints[i];
        run.replaceChildren(glyph(i===2?'Sparkles':'Search',17),i===2?'提问':'搜索');
        scope.hidden=i!==0;
        sample.replaceChildren(el('span',{},i===2?'试试问':'试试搜'),...examples[i].map(word=>el('button',{onclick:()=>{input.value=prefs.q=word;titleForSearch()}},word)));
        if(focus)input.focus();
      }
      change(mode);
      return el('div',{class:'nt-home'+(selected?' sel':'')+(opened?' browsing':''),'data-blank':tabId},[
        el('div',{class:'embed-host'}),
        el('div',{class:'nt-col'},[
          el('div',{class:'fm-heading'},[
            el('img',{src:'/ui/faleme.png',alt:''}),
            el('h1',{},'跨平台搜索')
          ]),
          el('div',{class:'fm-search'},[
            el('div',{class:'fm-modes',role:'group','aria-label':'搜索方式'},tabs),
            el('div',{class:'fm-line'},[input,run]),
            scope
          ]),
          sample,
          el('div',{class:'fm-tools-heading'},'常用工具'),
          el('div', { class: 'nt-tools' }, HOME_TOOLS.map((t) => el('button', { class: 'nt-tool', onclick: () => {
            if(t[2]==='pub-image')return window.DYQuick.cover();
            if(t[2]==='pub-article'||t[2]==='vgen')return window.DYQuick.ai(t[2]==='vgen'?'analysis':'rewrite');
            if(t[2]==='inspire')state.inspire={topic:'',platform:'小红书',count:8,list:[],text:'',tone:'像朋友聊天，具体、有细节',length:'200 字左右',...state.inspire,mode:'copy'};
            return window.DY.openTab(t[2])
          } }, [
            el('span',{class:'fm-tool-icon '+t[3]},glyph(({grid:'ChartColumn',spark:'Sparkles',cut:'FilePenLine',play:'Clapperboard',image:'Image'})[t[1]],25)),
            el('span', { class: 'nt-tool-nm' }, t[0]),
          ]))),
        ]),
      ]);
    }

    const stack = el('div', { class: 'live-stack' });
    state.blankTabs.forEach((t) => stack.appendChild(makeHome(t, t.id === selId)));
    state.accounts.forEach((a) => {
      if (!inPanelList(a) || (useEmbed() && a.id !== selId)) return;
      const pane = livePane(a);
      if (a.id === selId) pane.classList.add('sel');
      stack.appendChild(pane);
    });

    const urlBox = el('input', {
      class: 'url-text',
      type: 'text',
      spellcheck: 'false',
      placeholder: '输入网址，按 Enter 打开', 'aria-label':'网址',
      value: shownUrl(selId),
      onkeydown: (ev) => submitUrlBar(ev),
    });

    const listed = railAccounts('');
    const loggedCount = listed.length;
    const noMatches=el('div',{class:'fm-no-match'},['没有匹配的账号',el('button',{class:'ux-link',onclick:()=>{
      const q=rail.querySelector('#rail-q');q.value=state.railQuery='';filterRail();q.focus();
    }},'清空搜索')]);
    const accountCount=el('span',{class:'rg-n'});
    let visible=[];
    const allCheck=el('input',{type:'checkbox','aria-label':'全选当前可见账号',onchange:e=>{
      for(const a of visible){
        if(e.target.checked)state.railSel[a.id]=true;else delete state.railSel[a.id];
      }
      updateBatch();
    }});
    const selection=el('span',{class:'bb-n'});
    const batchBar=el('div',{class:'batch-bar'},[
      el('label',{class:'bb-all',title:'全选当前可见账号'},[allCheck,selection]),
      el('button',{class:'btn btn-x fl-batch',title:'移至列表',onclick:()=>groups.move()},'移动'),
      el('button',{class:'btn btn-x',onclick:batchStartSelected},'启动'),
      el('button',{class:'btn btn-x',onclick:batchStopSelected},'关闭'),
      el('button',{class:'fm-clear',title:'取消选择',onclick:()=>{state.railSel={};state.railPicking=false;updateBatch()}},glyph('X',14))
    ]);
    function updateBatch(){
      const count=selectedAccountIds().length;
      groups.update();
      const matches=visible;
      const n=matches.filter(a=>state.railSel[a.id]).length;
      allCheck.checked=n>0&&n===matches.length;
      allCheck.indeterminate=n>0&&n<matches.length;
      allCheck.disabled=!matches.length;
      selection.textContent='已选 '+count;
      batchBar.hidden=!count;
      rail.classList.toggle('fm-selecting',count>0||!!state.railPicking);
      const pick=rail.querySelector('.ux-pick');
      pick.setAttribute('aria-pressed',String(!!state.railPicking||count>0));
      pick.title=count||state.railPicking?'退出批量选择':'批量选择账号';
      rail.querySelectorAll('.rail-row').forEach(row=>{row.querySelector('.rr-chk').checked=!!state.railSel[row.dataset.acc]});
    }
    function filterRail(reveal=true){
      const matches=railAccounts();
      const ids=new Set(matches.map(a=>a.id));
      const shown=groups.filter(matches,reveal);
      visible=matches.filter(a=>shown.has(a.id));
      for(const id of selectedAccountIds()) if(!shown.has(id)) delete state.railSel[id];
      noMatches.hidden=!!ids.size||!loggedCount;
      accountCount.textContent=ids.size===loggedCount?String(loggedCount):ids.size+'/'+loggedCount;
      updateBatch();
    }
    const groups=window.createAccountLists({
      state,el,glyph,rpc,modal,toast,renderPage,listed,onChange:filterRail,
      platform:a=>PLATFORMS[a.platform]?.name||a.platform,
      logo:p=>platIco(p,'rr-plat-ico'),
      row(a,move){
        const plat = PLATFORMS[a.platform] || { name: a.platform, color: '#666' };
        const live = state.live[a.id];
        const running = !!(live && live.running);
        return el('div', { class: 'rail-row' + (a.id === selId ? ' on' : ''), 'data-acc': a.id, title: accountDisplayLabel(a)+' · '+plat.name,tabindex:0,onkeydown:ev=>{if(ev.target===ev.currentTarget&&['Enter',' '].includes(ev.key)){ev.preventDefault();ev.currentTarget.click()}}, onclick: () => { selectPane(a.id); autoLoginOnSelect(a); } }, [
          el('input', { class: 'rr-chk', type: 'checkbox', checked: state.railSel[a.id] ? '' : null, title: '选中后可用批量操作', 'aria-label': '选择'+plat.name+'账号'+accountDisplayLabel(a),
            onclick: (ev) => { ev.stopPropagation(); },
            onchange: (ev) => {
              ev.stopPropagation();
              if (ev.target.checked) state.railSel[a.id] = true; else delete state.railSel[a.id];
              updateBatch();
            } }),
          railAvatar(a, plat),
          el('div', { class: 'rr-main' }, [
            el('div', { class: 'rr-name' }, [
              el('span', { class: 'rr-name-t',title:accountDisplayLabel(a) }, accountDisplayLabel(a)),
              (Number(a.unread) > 0) ? el('span', { class: 'rr-badge', title: '未读评论/私信 ' + a.unread }, Number(a.unread)>99?'99+':String(a.unread)) : null,
            ]),
            el('div', { class: 'rr-plat' }, [
              platIco(a.platform, 'rr-plat-ico'),
              el('span', { class: 'rr-plat-t' }, plat.name),
            ]),
          ]),
          el('span',{class:'fm-status'+(a.loginRequired?' expired':running?' running':'')},a.loginRequired?'需登录':running?'运行中':'已登录'),
          el('button',{class:'fl-move',title:'移至列表','aria-label':'移动'+plat.name+'账号'+accountDisplayLabel(a),onclick:e=>{e.stopPropagation();move()}},glyph('FolderOpen',16)),
          el('button', { class: 'rr-gear', title: running ? '运行中' : (a.loginState === 'ok' ? '已登录 · 账号设置' : '待登录 · 账号设置'), onclick: (ev) => { ev.stopPropagation(); openAccountMenu(a); } }, icon('gear')),
        ]);
      }
    });
    const rail=el('div',{class:'acc-rail'},[

      el('div',{class:'fm-rail-head'},[
        el('strong',{},'我的账号'),accountCount,
        el('button',{class:'fl-new',title:'新建列表',onclick:groups.create},[glyph('Plus',14),'新建列表'])
      ]),
      el('div',{class:'fm-filter'},[glyph('Search',15),
        el('input',{id:'rail-q',type:'search',class:'rt-search',placeholder:'搜索账号或平台','aria-label':'搜索账号或平台',value:state.railQuery||'',oninput:e=>{state.railQuery=e.target.value;filterRail()}}),
        el('button',{class:'ux-pick',title:'批量选择账号','aria-label':'批量选择账号',onclick:()=>{
          state.railPicking=!state.railPicking&&!selectedAccountIds().length;
          if(!state.railPicking)state.railSel={};
          updateBatch();
        }},glyph('ListChecks',17))
      ]),
      state.pendingLogins?.length?el('button',{class:'ux-pending',onclick:()=>openTab('acc-data')},'待核对 '+state.pendingLogins.length+' 个账号 · 查看'):null,
      batchBar,
      !loggedCount?el('div',{class:'ux-start'},[
        el('strong',{},'登录后在这里切换账号'),
        el('button',{class:'ux-link',onclick:openAddAccount},'添加账号')
      ]):null,
      groups.lists,
    ]);

    rail.querySelector('.rail-list').append(noMatches);
    filterRail();
    rail.append(el('button',{class:'r3-check',title:'一键检测登录状态',onclick:()=>checkAllAccounts()},[glyph('RefreshCw',15),'检测登录状态']));
    rail.classList.toggle('r3-hide',!!state.railCollapsed);
    const bar = el('div', { class: 'url-bar' }, [
      el('button', { class: 'ub', title: '后退', onclick: () => navCurrent('back') }, icon('back')),
      el('button', { class: 'ub', title: '前进', onclick: () => navCurrent('forward') }, icon('fwd')),
      el('button', { class: 'ub', title: '刷新', onclick: () => navCurrent('reload') }, icon('reload')),
      urlBox,
      el('button', { class: 'ub ub-check', title: '检测当前账号的登录状态', onclick: () => { const a = paneAcc(); if (a) checkAccount(a); else toast('先选一个账号'); } }, [glyph('CircleCheck',15),'检测登录']),
    ]);

    const toggle=el('button',{class:'ub r3-toggle',title:'收起或展开账号列表','aria-expanded':String(!state.railCollapsed),onclick:()=>{
      state.railCollapsed=rail.classList.toggle('r3-hide');
      toggle.setAttribute('aria-expanded',String(!state.railCollapsed));scheduleEmbed();
    }},glyph('PanelLeft',17));
    bar.prepend(toggle);
    const tabItems=topTabs();tabItems.push(plusTab());
    const winTabs = document.getElementById('winTabs');
    if (winTabs) {
      winTabs.replaceChildren.apply(winTabs, tabItems);
    }
    const tabs = winTabs ? null : el('div', { class: 'tab-strip' }, tabItems);
    const workKids = winTabs ? [bar, stack] : [tabs, bar, stack];
    box.appendChild(el('div', { class: 'panel-split' }, [
      rail,
      el('div', { class: 'work-wrap' }, workKids),
    ]));
  }

  function pausedList() {
    const now = Date.now();
    return (state.accounts || []).filter((a) => a.pauseUntil && new Date(a.pauseUntil).getTime() > now);
  }
  function leftText(iso) {
    const ms = new Date(iso).getTime() - Date.now();
    if (!(ms > 0)) return "已到期";
    const m = Math.round(ms / 60000);
    return m >= 60 ? (Math.floor(m / 60) + " 小时 " + (m % 60) + " 分") : (m + " 分钟");
  }
  function resumeAllPaused() {
    const list = pausedList();
    if (!list.length) return toast("没有暂停中的账号");
    Promise.all(list.map((a) => rpc("accounts.pause", { id: a.id, resume: true }))).then(() => {
      refresh(); renderPage(); toast("已恢复 " + list.length + " 个账号");
    }).catch((e) => toast(e.message || String(e)));
  }
  function pauseBar() {
    const list = pausedList();
    if (!list.length) return null;
    return el("div", { class: "pause-bar" }, [
      el("span", { class: "pb-txt" }, "有 " + list.length + " 个账号在暂停中（连续发布失败）："),
      el("div", { class: "pb-items" }, list.map((a) => el("span", { class: "pb-item" }, [
        el("b", {}, a.name),
        el("span", { class: "small" }, " 剩余 " + leftText(a.pauseUntil)),
        el("button", { class: "btn btn-sm", onclick: () => resumeAccount(a) }, "恢复"),
      ]))),
      el("button", { class: "btn btn-sm", onclick: () => resumeAllPaused() }, "全部恢复"),
    ]);
  }
  async function startAllSessions() {
    if (state.startAll && state.startAll.total) return;
    const running = new Set(Object.keys(state.live || {}).filter((id) => state.live[id] && state.live[id].running));
    const todo = (state.accounts || []).filter((a) => a.platform !== "demo" && !running.has(a.id));
    if (!todo.length) return toast("没有需要启动的账号（已在运行或只有演练账号）");
    state.startAll = { total: todo.length, done: 0, failed: [] };
    renderPage();
    for (const a of todo) {
      try {
        await rpc("live.start", { id: a.id });
      } catch (e) {
        state.startAll.failed.push((a.name || a.id) + "：" + (e.message || e));
      }
      state.startAll.done += 1;
      renderPage();
    }
    const res = state.startAll;
    state.startAll = null;
    await refresh();
    renderPage();
    if (res.failed.length) toast("启动完成：" + (res.total - res.failed.length) + " 个成功，" + res.failed.length + " 个失败（" + res.failed[0] + "…）");
    else toast("全部启动完成：" + res.total + " 个账号会话已就绪");
  }
  async function stopAllSessions() {
    try {
      const res = await rpc('live.stopAll', {});
      await refresh();
      renderPage();
      toast('已关闭 ' + (res.stopped || 0) + ' 个会话');
    } catch (e) { toast(e.message || String(e)); }
  }
  async function pauseAccount(a, minutes) {
    try { await rpc('accounts.pause', { id: a.id, minutes }); await refresh(); renderPage(); toast('账号已暂停发布 ' + minutes + ' 分钟'); } catch (e) { toast(e.message || String(e)); }
  }
  async function resumeAccount(a) {
    try { await rpc('accounts.pause', { id: a.id, resume: true }); await refresh(); renderPage(); toast('账号已恢复发布'); } catch (e) { toast(e.message || String(e)); }
  }
  async function showCookieProbe(a) {
  const wasRunning = !!(state.live[a.id] && state.live[a.id].running);
  toast('正在体检 cookie（会临时打开无界面浏览器，约 5–10 秒）…');
  try {
    const r = await rpc('diag.cookies', { accountId: a.id });
    const d = (r && r.data) || r || {};
    const hit = d.hit || [];
    const names = d.cookieNames || [];
    const need = d.hasCookieKeys || [];
    const box = el('div', {}, [
      el('div', { class: 'small', style: 'margin-bottom:10px' }, hit.length ? ('✓ 命中了登录 cookie：' + hit.join(' / ')) : ('✗ 没有命中任何登录 cookie（' + need.join(' / ') + '）')),
      el('div', { class: 'small' }, '当前页面：' + (d.url || '') + (d.title ? ' · ' + d.title : '')),
      el('div', { class: 'small', style: 'margin-top:6px' }, '页面里出现登录字样：' + (d.loginTextHit ? '是' : '否')),
      el('div', { class: 'small', style: 'margin-top:10px' }, '浏览器里现有 cookie（' + names.length + ' 个）：'),
      el('div', { class: 'hint', style: 'max-height:180px;overflow:auto;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;line-height:1.7' }, names.length ? names.join('\n') : '（空）'),
      d.error ? el('div', { class: 'hint', style: 'margin-top:8px;color:#c0392b' }, '错误：' + d.error) : null,
    ]);
    modal('cookie 体检 · ' + a.name, box, [{ label: '去登录', primary: true, onClick: () => { login(a); } }, { label: '关闭' }]);
    toast(hit.length ? ('cookie 正常：' + hit.join('/')) : '还没登录：没读到登录 cookie，请点「登录」扫码');
  } catch (e) { toast('体检失败：' + (e.message || e)); }
  if (!wasRunning) { rpc('live.stop', { id: a.id }).catch(() => {}); }
}
async function checkAccount(a) {
    try {
      const r = await rpc('accounts.check', { id: a.id });
      const d = (r && r.data) || r || {};
      const result = state.loginRedirects?.has(a.id) ? {ok:false,loginRequired:true} : d;
      toast(result.identityMismatch ? result.reason : result.ok ? '登录有效' : '需要重新登录');
      await refresh();
      return result;
    } catch (e) { toast(e.message || String(e)); }
  }

async function openAccountWindow(a) {
  toast('正在打开独立窗口…');
  try {
    const r = await rpc('live.openWindow', { id: a.id });
    const d = (r && r.data) || r || {};
    toast('窗口已打开（若没看到，请看任务栏里的 Chrome）：' + (d.title || d.url || ''));
  } catch (e) { toast('打开失败：' + (e.message || e)); }
}

async function closeAccountWindow(a) {
  try {
    const r = await rpc('live.closeWindow', { id: a.id });
    const d = (r && r.data) || r || {};
    toast(d.ok ? '已关掉独立窗口' : (d.message || '没有打开的窗口'));
  } catch (e) { toast('关闭失败：' + (e.message || e)); }
}

function nextText(iso) {
  try {
    const d = new Date(iso);
    const p = (n) => (n < 10 ? '0' + n : String(n));
    return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  } catch (e) { return ''; }
}

  // 未启动/未登录时的工作区引导卡：告诉用户「重点在哪」，别留一块空白让人发懵
  
  // 点账号时：没登录且没在跑 → 直接弹登录窗口（对齐官方「点一下就扫码」），每个账号每轮只自动弹一次
  function autoLoginOnSelect(a) {
    try {
      if (!a || a.platform === 'demo' || a.loginRequired) return;
      const running = !!(state.live && state.live[a.id] && state.live[a.id].running);
      if (running) return;
      if (a.loginState === 'ok') return;
      state.autoLoginTried = state.autoLoginTried || {};
      if (state.autoLoginTried[a.id]) return;
      state.autoLoginTried[a.id] = Date.now();
      toast('正在打开登录窗口：' + a.name + '，登完会自动变成「已登录」');
      loginWindowFor(a);
    } catch (e) {}
  }

function loginGuide(a) {
    const plat = PLATFORMS[a.platform] || { name: a.platform, color: '#666', short: '?' };
    const ok = a.loginState === 'ok';
    const steps = ok
      ? ['点「启动」把这个账号的后台开起来', '进去之后就像平时一样发内容', '需要重登就点「登录（打开窗口）」']
      : ['点「打开登录窗口」，会弹出一个浏览器窗口', '在窗口里扫码或输手机号登录（小红书/抖音都支持扫码）', '登完不用回来点别的，这里会自动变成「已登录」'];
    return el('div', { class: 'lg-wrap' }, [
      el('div', { class: 'lg-card' }, [
        el('div', { class: 'lg-head' }, [
          el('div', { class: 'lg-ava', style: `background:${plat.color}1a;color:${plat.color}` }, (a.name || '?').slice(0, 1)),
          el('div', { class: 'lg-title' }, [
            el('div', { class: 'lg-name' }, a.name),
            el('div', { class: 'lg-sub' }, ok ? '这个账号已经登录，直接启动就能用' : '还没登录，扫码一次就好，之后不用再登'),
          ]),
          el('div', { class: 'lg-badge ' + (ok ? 'ok' : 'bad') }, ok ? '已登录' : '未登录'),
        ]),
        el('ol', { class: 'lg-steps' }, steps.map((t) => el('li', {}, t))),
        el('div', { class: 'lg-acts' }, ok
          ? [
              el('button', { class: 'btn btn-primary', onclick: () => startLive(a) }, '启动这个账号'),
              el('button', { class: 'btn', onclick: () => loginWindowFor(a) }, '重新登录'),
            ]
          : [
              el('button', { class: 'btn btn-primary', onclick: () => loginWindowFor(a) }, '打开登录窗口'),
            ]),
      ]),
    ]);
  }

function embedPane(a, plat) {
    const ok = a.loginState === 'ok';
    return el('div', { class: 'live-pane on', 'data-id': a.id, 'data-acc': a.id, id: 'acct-' + a.id }, [
      el('div', { class: 'live-head' }, [
        el('div', { class: 'acc-avatar' + (PLATFORM_LOGOS[a.platform] ? ' has-logo' : ''), style: PLATFORM_LOGOS[a.platform] ? null : `background:${plat.color}1a;color:${plat.color}` }, accountMark(a)),
        el('div', { class: 'live-name' }, [
          el('span', { class: 'nm',title:accountDisplayLabel(a) }, accountDisplayLabel(a)),
          el('span', { class: 'tag', style: `margin-left:6px;background:${plat.color}12;color:${plat.color}` }, plat.name),
          el('span', { class: 'tag ' + (ok ? 'tag-green' : 'tag-red') }, ok ? '已登录' : a.loginRequired ? '需登录' : '未登录'),
        ]),
        el('div', { class: 'live-acts' }, [
          el('button', { class: 'btn btn-sm', 'data-duplicate-nav':'true', onclick: () => navLive(a, 'reload') }, '刷新'),
          el('button', { class: 'btn btn-sm', 'data-duplicate-nav':'true', onclick: () => navLive(a, 'back') }, '后退'),
          el('button', { class: 'btn btn-sm '+(ok?'space-relogin':'btn-primary'), onclick: () => loginWindowFor(a) }, ok ? '重新登录' : '打开登录页'),
        ]),
      ]),
      el('div', { class: 'embed-host', 'data-acc': a.id }),
    ]);
  }
function livePane(a) {
    const plat = PLATFORMS[a.platform] || { name: a.platform, color: '#666', short: '?' };
    return embedPane(a, plat);
  }
  document.addEventListener('click', function () {
    Array.prototype.forEach.call(document.querySelectorAll('.live-pane.menu-open'), function (n) { n.classList.remove('menu-open'); });
    Array.prototype.forEach.call(document.querySelectorAll('.hd-more.open'), function (n) { n.classList.remove('open'); });
  });

  // ---- 画面轮询：只拉变化过的帧 ----
  const tickers = new Map();
  function stopTicker(id) {
    const t = tickers.get(id);
    if (t) { clearInterval(t); tickers.delete(id); }
  }
  function stopAllTickers() {
    for (const id of Array.from(tickers.keys())) stopTicker(id);
  }
  function startTicker(accountId, img) {
    if (useEmbed()) return;
    stopTicker(accountId);
    let last = -1;
    let fails = 0;
    let zeros = 0;
    const tick = async () => {
      // 窗口最小化/切到别的页签时不打请求，回来时自然接上（seq 不连续也没关系）
      if (typeof document !== 'undefined' && (document.hidden || state.active !== 'panel')) return;
      try {
        const r = await fetch('/api/live/' + accountId + '/seq', { cache: 'no-store' });
        if (!r.ok) {
          if (++fails >= 6) {
            stopTicker(accountId);
            if (state.live[accountId]) state.live[accountId].stale = true;
            if (typeof renderPage === 'function') renderPage();
          }
          return;
        }
        fails = 0;
        const j = await r.json();
        const seq = (j && j.data && j.data.seq) || 0;
        // 会话已经没了：/seq 仍返回 200 但 seq 恒为 0，1 秒内拿到 6 次 0 就认定掉线
        if (!seq) {
          if (++zeros >= 6) {
            stopTicker(accountId);
            if (state.live[accountId]) state.live[accountId].stale = true;
            if (typeof renderPage === 'function') renderPage();
          }
          return;
        }
        zeros = 0;
        if (seq && seq !== last && img.isConnected) {
          last = seq;
          img.src = '/api/live/' + accountId + '/frame.jpg?seq=' + seq;
        }
      } catch (e) { /* 忽略单次失败 */ }
    };
    tick();
    tickers.set(accountId, setInterval(tick, LIVE_SEQ_MS));
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      tickers.forEach(function (timer) { clearInterval(timer); });
      tickers.clear();
      if (useEmbed() && !state.artPublishing) window.dyWin.embed.hide().catch(() => {});
      return;
    }
    tickers.forEach(function (timer) { clearInterval(timer); });
    tickers.clear();
    if (state.artPublishing) {
      placeArticleView().catch(() => {});
      return;
    }
    if (state.active === 'panel' && typeof renderPage === 'function') renderPage();
  });
  function reloadNative(a) {
    const wv = document.querySelector('#acct-' + a.id + ' webview');
    if (wv && wv.reload) wv.reload();
  }
  const NATIVE_LOGIN = { xhs: 'https://creator.xiaohongshu.com/login', douyin: 'https://creator.douyin.com/' };
  const NATIVE_HOME = { xhs: 'https://creator.xiaohongshu.com/creator/home', douyin: 'https://creator.douyin.com/' };
  const NATIVE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
  function nativeLiveView(a) {
    const src = a.loginState === 'ok'
      ? (NATIVE_HOME[a.platform] || NATIVE_LOGIN[a.platform] || 'about:blank')
      : (NATIVE_LOGIN[a.platform] || NATIVE_HOME[a.platform] || 'about:blank');
    const wrap = el('div', { class: 'live-view native-view' });
    const wv = el('webview', {
      class: 'live-webview',
      src: src,
      partition: 'persist:acct-' + a.id,
      allowpopups: 'true',
      useragent: NATIVE_UA,
    });
    let marked = a.loginState === 'ok';
    const watch = () => {
      if (marked) return;
      let url = '';
      try { url = wv.getURL() || ''; } catch (e) { return; }
      if (!url || /\/login|passport|signin/i.test(url)) return;
      if (!/xiaohongshu\.com|douyin\.com/.test(url)) return;
      marked = true;
      rpc('accounts.update', { id: a.id, loginState: 'ok' }).then(() => { if (typeof refresh === 'function') refresh(); }).catch(() => {});
    };
    wv.addEventListener('did-navigate', watch);
    wv.addEventListener('did-navigate-in-page', watch);
    wrap.appendChild(wv);
    return wrap;
  }
  function liveView(a) {
    const expired = a.loginState === 'expired';
    const wrap = el('div', { class: 'live-view', tabindex: '0' });
    if (expired) {
      wrap.appendChild(el('div', { class: 'live-expired' }, [
        el('span', {}, '当前是未登录状态，画面里会是登录页'),
        el('button', { class: 'btn btn-sm btn-primary', onclick: () => login(a) }, '去登录'),
      ]));
    }
    const img = el('img', { class: 'live-img', draggable: 'false', alt: a.name, style: 'display:none' });
    const skel = el('div', { class: 'live-skel' }, [el('div', { class: 'ls-dot' }), el('div', {}, '正在连上浏览器画面…')]);
    wrap.appendChild(skel);
    // 8 秒还没出画面就别再转圈了，直接告诉用户怎么办
    setTimeout(function () {
      if (!skel.parentNode) return;
      skel.innerHTML = '';
      skel.appendChild(el('div', { style: 'color:#b54708;font-weight:600' }, '画面没连上'));
      skel.appendChild(el('div', { style: 'margin-top:6px;color:#667085' }, '可以点右上角「窗口」在新窗口里操作，或直接点「登录（打开窗口）」。'));
      skel.appendChild(el('button', {
        class: 'btn btn-sm', style: 'margin-top:8px',
        onclick: () => { stopLive(a).then(() => setTimeout(() => startLive(a), 500)).catch(() => {}); },
      }, '重连画面'));
    }, 8000);
    img.addEventListener('load', function () { img.style.display = 'block'; img.classList.add('ready'); if (skel.parentNode) skel.parentNode.removeChild(skel); });
    startTicker(a.id, img);
    const overlay = el('div', { class: 'live-input', tabindex: '0' });
    let down = false;
    let lastMove = 0;
    const send = (ev) => fetch('/api/live/' + a.id + '/input', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ev),
    }).catch(() => {});
    const rel = (e) => {
      const r = overlay.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };
    overlay.addEventListener('mousemove', (e) => {
      const now = Date.now();
      if (now - lastMove < 60) return;
      lastMove = now;
      send(Object.assign({ type: 'mouseMove' }, rel(e)));
    });
    overlay.addEventListener('mousedown', (e) => {
      e.preventDefault();
      overlay.focus();
      down = true;
      send(Object.assign({ type: 'mouseDown', button: 'left' }, rel(e)));
    });
    overlay.addEventListener('mouseup', (e) => {
      if (!down) return;
      down = false;
      send(Object.assign({ type: 'mouseUp', button: 'left' }, rel(e)));
    });
    overlay.addEventListener('wheel', (e) => {
      e.preventDefault();
      send(Object.assign({ type: 'wheel', deltaY: e.deltaY }, rel(e)));
    }, { passive: false });
    // 让覆盖层可编辑：中文输入法（含粘贴、联想）都能把文字收进来
    overlay.setAttribute('contenteditable', 'true');
    overlay.addEventListener('input', () => {
      const text = overlay.textContent || '';
      if (text) send({ type: 'text', text });
      overlay.textContent = '';
    });
    overlay.addEventListener('compositionend', () => {
      const text = overlay.textContent || '';
      if (text) send({ type: 'text', text });
      overlay.textContent = '';
    });
    overlay.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey) return;
      if (['Enter', 'Backspace', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        send({ type: 'key', key: e.key });
      }
    });
    overlay.addEventListener('paste', (e) => {
      const text = (e.clipboardData || window.clipboardData).getData('text');
      if (text) { e.preventDefault(); send({ type: 'text', text }); }
    });
    wrap.appendChild(img);
    wrap.appendChild(overlay);
        // 登录页辅助：不用在画面里精确点小框，填好直接点「发送/登录」
    const _li = state.live[a.id] || '';
    const _needLogin = _li && _li.running ? !!_li.needLogin : (a.loginState !== 'ok');
    if (_needLogin) {
      let phoneVal = '';
      let codeVal = '';
      const assist = el('div', { class: 'login-assist' }, [
        el('span', { class: 'la-tit' }, '内置登录'),
        el('button', { class: 'btn btn-sm', title: '把内置浏览器切到该平台的登录页', onclick: () => {
          const LOGIN_URLS = { xhs: 'https://creator.xiaohongshu.com/login', douyin: 'https://creator.douyin.com/', demo: 'http://127.0.0.1:7788/fixture/publish' };
          rpc('live.goto', { id: a.id, url: LOGIN_URLS[a.platform] || 'about:blank' }).then(() => toast('已切到登录页')).catch((e) => toast(e.message));
        } }, '打开登录页'),
        el('input', { class: 'input la-in', placeholder: '手机号', oninput: (e) => { phoneVal = e.target.value.trim(); } }),
        el('button', { class: 'btn btn-sm', onclick: () => sendLoginHelper('send') }, '发送验证码'),
        el('input', { class: 'input la-in', placeholder: '验证码', style: 'width:96px', oninput: (e) => { codeVal = e.target.value.trim(); } }),
        el('button', { class: 'btn btn-sm btn-primary', onclick: () => sendLoginHelper('submit') }, '登录'),
        el('span', { class: 'la-tip' }, '也可以直接在画面上点、直接敲键盘'),
      ]);
      function sendLoginHelper(click) {
        rpc('live.fillLogin', { id: a.id, phone: phoneVal, code: codeVal, click: click })
          .then((r) => { const d = (r && r.data) || r || {}; toast(d.ok ? ('已执行：' + (d.steps || []).join(' → ')) : ('没成功：' + (d.error || '未知原因'))); })
          .catch((e) => toast('失败：' + (e.message || e)));
      }
      wrap.appendChild(assist);
    }
    return wrap;
  }

  async function probeAccount(a) {
    const body = el('div', {}, '检查中…');
    modal('选择器体检 · ' + a.name, body, [{ label: '关闭' }]);
    try {
      const r = await rpc('probe.selectors', { id: a.id });
      body.textContent = '';
      body.appendChild(el('div', { class: 'small', style: 'color:#5c6360;margin-bottom:8px;word-break:break-all' }, r.url || ''));
      body.appendChild(el('div', { class: 'small', style: 'margin-bottom:8px' },
        '共 ' + r.items.length + ' 组，未命中 ' + r.missing + ' 组' + (r.missing ? '（未命中的说明平台改版了，去 main/platforms/ 换选择器）' : '（全部命中）')));
      body.appendChild(el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
        el('thead', {}, el('tr', {}, ['分组', '字段', '命中选择器', '数量'].map((h) => el('th', {}, h)))),
        el('tbody', {}, r.items.map((it) => el('tr', {}, [
          el('td', {}, it.group),
          el('td', {}, it.field),
          el('td', { style: 'word-break:break-all' }, it.count ? it.selector : '未命中'),
          el('td', {}, String(it.count || 0)),
        ]))),
      ])));
    } catch (e) { body.textContent = e.message; }
  }

  async function startLive(a) {
    toast('正在启动会话…');
    try {
      const info = await rpc('live.start', { id: a.id });
      state.live[a.id] = info;
      renderPage();
      toast('已启动：' + a.name);
    } catch (e) { toast(e.message); }
  }
  async function stopLive(a) {
    try { await rpc('live.stop', { id: a.id }); } catch (e) { toast(e.message); }
    stopTicker(a.id);
    state.live[a.id] = { accountId: a.id, running: false };
    renderPage();
  }
  async function navLive(a, action) {
    if (useEmbed()) {
      try {
        const r = await window.dyWin.embed.nav({ id: a.id, action: action });
        if (r && r.url) {
          if (!state.embedUrls) state.embedUrls = {};
          state.embedUrls[a.id] = r.url;
          paintUrlBar(r.url);
        }
      } catch (e) { toast(e.message || String(e)); }
      return;
    }
    if (action === 'forward') { toast('这个画面不能前进'); return; }
    try {
      const info = await rpc(action === 'back' ? 'live.back' : 'live.reload', { id: a.id });
      if (info) state.live[a.id] = info;
      renderPage();
    } catch (e) { toast(e.message); }
  }
  // ---------------- 页面：发布（官方两步式） ----------------
  function pubOf(kind) {
    if (!state.pub[kind]) state.pub[kind] = { media: [], title: '', body: '', tags: '', accountIds: [], scheduledAt: '', step: 'hero', draftId: null };
    return state.pub[kind];
  }

  function mediaAdvice(pub) {
    const slot = el('div', {});
    function update() {
      const warnings = sizeAdvice(pub) || [];
      slot.className = warnings.length ? 'pw-warn' : 'hidden';
      slot.replaceChildren(...warnings.map(t => el('div', {}, '· ' + t)));
    }
    update();
    if (pub.media.length) loadImageSizes().then(() => { if (slot.isConnected) update(); });
    return slot;
  }
  function sizeAdvice(pub) {
    const ids = pub.accountIds || [];
    const plats = {};
    ids.forEach((id) => { const a = state.accounts.find((x) => x.id === id); if (a) plats[a.platform] = a.name; });
    const keys = Object.keys(plats);
    if (!keys.length || !pub.media.length) return null;
    const want = { xhs: [0.75, '小红书首图建议 3:4'], douyin: [0.5625, '抖音建议 9:16'], demo: [0, ''] };
    const out = [];
    keys.forEach((pl) => {
      const w = want[pl];
      if (!w || !w[0]) return;
      pub.media.forEach((m) => {
        if (/\.(mp4|mov|m4v|webm)$/i.test(m.name || '')) return;
        const sz = (state.imgSizes || {})[m.name];
        if (!sz || !sz.w || !sz.h) return;
        const r = sz.w / sz.h;
        if (Math.abs(r - w[0]) > 0.03) out.push(m.name + ' 是 ' + sz.w + '×' + sz.h + '，' + w[1]);
      });
    });
    pub.media.forEach((m) => {
      const sz = (state.imgSizes || {})[m.name];
      if (!sz || !sz.duration) return;
      if (sz.duration > 900) {
        const d = Math.round(sz.duration);
        out.push(m.name + ' 时长 ' + Math.floor(d / 60) + ' 分 ' + (d % 60) + ' 秒，常见上限 15 分钟，可能被拒');
      }
    });
    return out.length ? out.slice(0, 3) : null;
  }

  // 发布模式条：演练 / 自动点发布，发布页一进来就能看到并切换
  function modeBar() {
    return el('div', { class: 'modebar' }, [
      el('span', { class: 'modebar-k' }, '发布模式'),
      el('label', { class: 'modebar-row' }, [
        el('input', {
          type: 'checkbox',
          checked: state.settings.autoClick ? 'checked' : null,
          onchange: async (ev) => {
            const want = !!ev.target.checked;
            state.settings.autoClick = want;
            try {
              await rpc('settings.set', { autoClick: want });
              toast(want ? '已切成「自动点发布」：填完会自动点发布' : '已切成「演练」：填完停在发布按钮前，你自己点');
            } catch (e) { toast(e.message); }
            renderPage();
          },
        }),
        el('span', {}, '填完自动点发布'),
      ]),
      el('span', { class: 'modebar-hint' }, state.settings.autoClick
        ? '现在：自动点（建议先跑两三遍演练再开）'
        : '现在：演练（填完停住，发布那一下由你点）'),
    ]);
  }

  // 首屏「支持以下平台」：取完整平台清单（常用 + 热门 + 内容），按 key 去重
  // 纯视频平台：发图文时不列（图文能发的平台才显示在「支持以下平台」里）
// 第 117 轮：平台图标统一成「真图标」（simple-icons SVG + 品牌色底），没有 SVG 的回落成字母块
// 用法：在 app.js 的 IIFE 内定义一次，所有渲染处调用 brandPico(key, cls)
  const BRAND_ICONS = {
    douyin: 'douyin', xhs: 'xhs', wechat: 'gzh', bili: 'bilibili', kuaishou: 'kuaishou',
    weibo: 'weibo', zhihu: 'zhihu', baijiahao: 'baijia', om: 'chuangkit',
  };
  const BRAND_COLORS = {
    douyin: '#161823', xhs: '#ff2e4d', wechat: '#07c160', bili: '#fb7299', kuaishou: '#ff5000',
    weibo: '#e6162d', zhihu: '#0084ff', baijiahao: '#2932e1', om: '#2fa84f', toutiao: '#f04142',
    sohu: '#f7b500', jianshu: '#e74c3c', yiche: '#1a6cff', netease: '#d81e06', dayu: '#ff7300',
    yidian: '#e74c3c', xueqiu: '#0a5fd8', sph: '#f5a623', qy: '#2a9d54', demo: '#3fae4a',
  };
  function brandColorOf(key, fallback) { return BRAND_COLORS[key] || fallback || '#5a6b60'; }
  function brandPico(key, cls, size, fallbackText) {
    const src = PLATFORM_LOGOS[key];
    if (src) return el('img', { class: (cls || 'pico') + ' plat-real', src: src, alt: '', onload: markNativeLogo });
    const st = 'background:' + brandColorOf(key) + ';' + (size ? ('width:' + size + 'px;height:' + size + 'px;') : '');
    return el('span', { class: (cls || 'pico') + ' pico-text', style: st }, fallbackText || '');
  }
  function platformMark(p) {
    const src = PLATFORM_LOGOS[p && p.key];
    if (src) return el('img', {
      class: 'pt-ico pt-img', src: src, alt: '', title: (p && p.name) || '',
      onload: markNativeLogo,
      onerror: function () {
        const span = document.createElement('span');
        span.className = 'pt-ico';
        span.title = (p && p.name) || '';
        span.style.background = (p && p.color) || '#8aa';
        span.textContent = (p && p.short) || '';
        if (this.parentNode) this.parentNode.replaceChild(span, this);
      },
    });
    return el('span', { class: 'pt-ico', title: (p && p.name) || '', style: 'background:' + ((p && p.color) || '#8aa') }, (p && p.short) || '');
  }

  const VIDEO_ONLY = ['douyin', 'kuaishou', 'shipinhao', 'bilibili'];
  function platformTileList(mode) {
    const seen = new Set();
    const out = [];
    ['common', 'hot', 'content'].forEach((sec) => {
      (PLATFORM_CATALOG[sec] || []).forEach((p) => {
        if (seen.has(p.key)) return;
        if (mode === 'image' && VIDEO_ONLY.includes(p.key)) return;
        seen.add(p.key);
        out.push(p);
      });
    });
    return out;
  }
  // 发布页「添加账号」弹窗：勾选后回填到当前发布表单
  function accountDisplayLabel(a) {
    const peers=(state.accounts||[]).filter(x=>x.name===a.name&&x.platform===a.platform);
    if(peers.length<2)return a.name;
    const group=Array.isArray(a.groups)?a.groups.join(' / '):'';
    const local=String(a.id);
    let n=4;
    while(n<local.length&&peers.some(x=>x.id!==a.id&&String(x.id).slice(-n)===local.slice(-n)))n++;
    return a.name+' · '+(group?group+' · ':'')+'本机尾号 '+local.slice(-n);
  }
  function openAccountPicker(kind) {
    const pub = pubOf(kind);
    const available=(state.accounts||[]).filter(canDistribute);
    if(!available.length)return channels.open('pick');
    const tmp = new Set(pub.accountIds.filter(id=>available.some(a=>a.id===id)));
    const list = available.map((a) => {
      const plat = PLATFORMS[a.platform] || { name: a.platform, color: '#888', short: '?' };
      const row = el('div', { class: 'pick-row' + (tmp.has(a.id) ? ' on' : '') }, [
        el('input', { type: 'checkbox', checked: tmp.has(a.id) ? 'checked' : null }),
        brandPico(a.platform, 'pw-pic', 0, (a.name || '?').slice(0, 1)),
        el('span', { class: 'pick-nm' }, plat.name+' · '+accountDisplayLabel(a)),
        el('span', { class: 'tag ' + (a.loginState === 'ok' ? 'tag-green' : 'tag-red') }, a.loginState === 'ok' ? '已登录' : '未登录'),
      ]);
      row.onclick = () => {
        if (tmp.has(a.id)) tmp.delete(a.id); else tmp.add(a.id);
        const cb = row.querySelector('input');
        cb.checked = tmp.has(a.id);
        row.classList.toggle('on', tmp.has(a.id));
      };
      return row;
    });
    const body = el('div', { class: 'pick-box' }, [
      el('div', { class: 'hint', style: 'margin-bottom:10px' }, '仅显示可用于通用分发的账号，可多选。'),
      el('div', { class: 'pick-list' }, list),
    ]);
    modal('添加账号到本次发布', body, [
      { label: '取消' },
      { label: '连接新频道', onClick:()=>{window.DY.closeModal();channels.open('pick')} },
      { label: '确定', primary: true, onClick: () => { pub.accountIds = Array.from(tmp); renderPage(); } },
    ]);
  }
  // 页面用 pub-xxx 作 key，服务端只认 video/image/article，这里统一归一化
  function kindOfPub(k) {
    const map = { 'pub-video': 'video', 'pub-image': 'image', 'pub-article': 'article', video: 'video', image: 'image', article: 'article' };
    return map[k] || 'video';
  }

  function loggedAccounts() {
    return (state.accounts || []).filter((a) => a.loginState === 'ok');
  }
  function ensurePubDefaults(pub) {
    if (!pub.videoMode) pub.videoMode = 'one';
    if (!pub.gap) pub.gap = 'now';
    if (!pub.accountIds) pub.accountIds = [];
    if (!pub.media) pub.media = [];
  }
  function platformIconsRow(kind) {
    const list = kind === 'pub-article'
      ? ['toutiao', 'baijiahao', 'om', 'sohu', 'zhihu'].map((key) => ({ key: key, name: (PLATFORMS[key] && PLATFORMS[key].name) || key, on: true }))
      : platformTileList(null).filter(p=>['xhs','douyin'].includes(p.key));
    return el('div', { class: 'pub-plats' }, [
      el('div', { class: 'pub-plats-t' }, '支持以下平台'),
      el('div', { class: 'pub-plats-grid' }, list.map((p) => el('div', { class: 'plat-tile', title: p.name + (p.on ? '' : '（未接入）') }, [platformMark(p)]))),
    ]);
  }
  function publishAccountBox(pub) {
    const ready = loggedAccounts().filter(canDistribute);
    pub.accountIds=pub.accountIds.filter(id=>ready.some(a=>a.id===id));
    if (!ready.length) {
      return el('div', { class: 'pub-acc-empty' }, [
        el('div', { class: 'pub-acc-ico' }, '👤'),
        el('div', { class: 'pub-acc-tip' }, '请先添加账号后再进行发布'),
        el('button', { class: 'btn btn-primary', onclick: () => channels.open('pick') }, '添加账号'),
      ]);
    }
    return el('div', { class: 'pub-acc-list' }, ready.map((a) => {
      const on = (pub.accountIds || []).indexOf(a.id) >= 0;
      return el('button', {
        class: 'pub-acc-row' + (on ? ' on' : ''), 'aria-pressed':String(on),title:(PLATFORMS[a.platform]?.name||a.platform)+' · '+accountDisplayLabel(a),
        onclick: () => {
          const cur = pub.accountIds || [];
          pub.accountIds = on ? cur.filter((id) => id !== a.id) : cur.concat(a.id);
          pub.synced = false;
          renderPage();
        },
      }, [
        platformMark({ key: a.platform, name: a.name, short: String(a.name || '?').slice(0, 1), color: '#3fae4a' }),
        el('span', {}, accountDisplayLabel(a)),
      ]);
    }).concat([
      el('button', { class: 'btn btn-sm', onclick: () => channels.open('pick') }, '添加账号'),
    ]));
  }
  function publishSide(pub, kind='pub-video') {
    const article=kind==='pub-article';
    const accounts=article?articleAccountBox(pub):publishAccountBox(pub);
    const eligible=loggedAccounts().filter(a=>article?!!ARTICLE_OK[a.platform]:canDistribute(a));
    const choices=(state.settings.groups||[]).map(name=>{
      const members=eligible.filter(a=>Array.isArray(a.groups)?a.groups.includes(name):a.groups===name);
      if(!members.length)return null;
      const ids=members.map(a=>a.id);
      const all=ids.every(id=>pub.accountIds.includes(id));
      return el('button',{class:'ux-target',title:members.map(a=>PLATFORMS[a.platform]?.name+' · '+accountDisplayLabel(a)).join('、'),
        'aria-pressed':String(all),onclick:()=>{
          pub.accountIds=all?pub.accountIds.filter(id=>!ids.includes(id)):[...new Set([...pub.accountIds,...ids])];
          pub.synced=false;
          renderPage();
        }},[name,el('span',{},String(ids.length))]);
    }).filter(Boolean);
    return el('aside',{class:'pub-side'},[
      el('div',{class:'pub-side-h'},[article?'填稿账号':'通用排期账号',
        pub.accountIds.length?el('button',{class:'ux-link',onclick:()=>{pub.accountIds=[];pub.synced=false;renderPage()}},'清空选择'):null]),
      choices.length?el('div',{class:'ux-targets'},[
        el('div',{},'按列表选择 · 仅含支持的账号'),...choices
      ]):null,
      accounts,
      el('div',{class:'pub-side-grow'}),
      platformIconsRow(kind)
    ]);
  }
  async function stashLocalDraft(kind) {
    const pub = pubOf(kind);
    try {
      const draft = await rpc('drafts.save', {
        draft: {
          kind: kindOfPub(kind),
          id: pub.draftId || undefined,
          title: pub.title || ((pub.media && pub.media[0]) ? pub.media[0].name : '未命名'),
          body: pub.body || '',
          tags: pub.tags || '',
          media: (pub.media || []).map((m) => m.path), cover:pub.cover?.path||'',
        },
      });
      pub.draftId = draft.id;
      toast('已暂存到本机草稿');
    } catch (e) { toast((e && e.message) || '暂存失败'); }
  }
  
function canDistribute(a) {
  return a.loginState==='ok' && !a.identityMismatch && !a.identityUnverified && ['xhs','douyin','demo'].includes(a.platform) && !(Date.parse(a.pauseUntil)>Date.now()) && a.health?.ok!==false;
}
function publishFoot(kind) {
  const article=kind==='pub-article';
  const selected=pubOf(kind).accountIds||[];
  const summary=selected.map(id=>state.accounts.find(a=>a.id===id)).filter(Boolean).map(a=>(PLATFORMS[a.platform]?.name||a.platform)+' · '+accountDisplayLabel(a)).join('、');
  return el('div',{class:'pub-foot'},[
    el('div',{class:'ux-summary',title:summary,'aria-live':'polite'},[
      el('b',{},(article?'填稿':'通用排期')+'已选 '+selected.length+' 个账号'),
      el('span',{},summary||'从右侧选择账号')
    ]),
    el('button',{class:'btn',onclick:()=>stashLocalDraft(kind)},'暂存草稿'),
    el('button',{class:'btn btn-primary',onclick:()=> (article?runArticlePublish():previewVideo(pubOf(kind),true)).catch(e=>toast(e.message))},article?'开始填稿':'预览通用排期')
  ]);
}
async function previewVideo(pub,submit,originals=[]) {
  if (!pub.media.length) return toast('先放入视频');
  const p={originals,requestId:crypto.randomUUID(),files:pub.media.map(m=>m.path),mode:pub.videoMode,gap:pub.gap,accountIds:[...pub.accountIds],
    at:pub.scheduledAt||null,title:pub.title,body:pub.body,tags:pub.tags,cover:pub.cover?.path||'', auto:!!(pub.autoVideo&&state.settings?.autoClick&&!pub.cover)};
  if (submit && typeof preflightContent==='function' && !await preflightContent(p.title||pub.media[0].name,p.body+' '+p.tags))return;
  const plan=await rpc('publish.videoPlan',p);
  let saving=false;
  const body=el('div',{style:'display:grid;gap:10px;overflow-wrap:anywhere'},[
    el('b',{},p.title||'使用各视频文件名作为标题'),el('div',{style:'white-space:pre-wrap'},p.body+' '+p.tags),
    el('div',{},p.auto?'已选择自动点击发布，任务到期后将尝试提交。':'需在浏览器中核对账号并手动点发布。首次使用可能需要重新登录。'),
    p.cover?el('div',{},'封面需在平台手动选择 '+p.cover):null,
    ...plan.warnings.map(w=>el('div',{style:'color:#995700'},String(w))),
    ...plan.rows.map((row,i)=>{
      const text=(i+1)+'. '+row.file+' → '+row.platform+' · '+row.name+' · '+(row.scheduledAt?fmt(row.scheduledAt):'立即排队');
      const x=row.xhs;
      const fields=[el('div',{},text)];
      if(x){
       fields.push(el('small',{},[(x.collection?'合集「'+x.collection+'」':'不加入合集'),x.ai===null?'AI 声明需手动确认':x.ai?'笔记含AI合成内容':'未使用 AI 合成内容',x.original?'声明原创':'不声明原创'].join(' · ')));
       fields.push(el('label',{class:'xs-original'},[el('input',{type:'checkbox',checked:x.original,onchange:async ev=>{
        const cb=ev.currentTarget;
        if(saving){cb.checked=x.original;return}
        saving=true;
        try{await previewVideo(pub,submit,cb.checked?[...originals,x.itemKey]:originals.filter(v=>v!==x.itemKey))}
        catch(e){cb.checked=x.original;toast(e.message)}finally{saving=false}
       }}),'我确认该视频为本人原创，申请原创声明']));
      }
      return el('div',{style:'border-top:1px solid #ddd;padding:8px 0'},fields);
    })
  ]);
  const buttons=[{label:'关闭'}];
  if(submit)buttons.push({label:'确认加入 '+plan.rows.length+' 条任务',primary:true,onClick:async()=>{
    if(saving)return true;
    saving=true;
    let result;
    try{result=await rpc('publish.videoPlan',{...p,confirm:true,fingerprint:plan.fingerprint});}
    catch(e){saving=false;throw e;}
    pub.autoVideo=false;
    state.recordsTab='list';state.recPage=1;
    await refresh().catch(()=>toast('任务已保存，请刷新记录'));
    state.recordTarget={taskId:state.tasks.find(t=>t.videoBatch===p.requestId)?.id,latest:true};
    openTab('records');toast('已加入 '+result.count+' 条任务');
  }});
  modal('视频分配 · '+plan.rows.length+' 条',body,buttons);
}
function syncAccounts(pub) {
  if(!pub.accountIds.length)return toast('请先勾选账号');
  if(pub===pubOf('pub-video'))return previewVideo(pub,false).catch(e=>toast(e.message));
  modal('文章分配预览',el('div',{},[
    ...pub.accountIds.map(id=>{const a=state.accounts.find(x=>x.id===id);return el('p',{},a? a.name+' · '+(PLATFORMS[a.platform]?.name||a.platform):'账号不可用');}),
    el('b',{},pub.title||'尚未填写标题'),el('p',{style:'white-space:pre-wrap'},pub.body||'尚未填写正文')
  ]));
}
async function editAI(pub,title) {
  const text=(pub.body||pub.title||'').trim();
  if(!text)return toast('请先写一点内容');
  if(!await confirmBox('使用已配置的模型','将当前文案发送给设置中的模型，生成后由你决定是否采用。'))return;
  try{
    const result=await rpc('ai.edit',{text,title});
    const key=title?'title':'body',value=result.text.trim();
    if(!value)throw Error('模型未返回内容');
    modal(title?'标题建议':'改写预览',el('div',{style:'white-space:pre-wrap'},value),[{label:'取消'},{label:'采用',primary:true,onClick:()=>{
      if(title&&value.length>30)throw Error('标题超过 30 字，请复制后缩短');
      pub[key]=value;
      if(pub===pubOf('pub-article'))rememberArticleEditor(pub);
      renderPage();
    }}]);
  }catch(e){toast(e.message);}
}
  async function clearPub(pub) {
    if((pub.title||pub.body||pub.tags||pub.cover||pub.scheduledAt||pub.media?.length)&&
       !await confirmBox('清空当前内容？','将清空编辑区的标题、正文、标签、素材和排期。未保存的修改会丢失，已存草稿仍保留。','确认清空'))return;
    pub.media = [];
    pub.cover = null;
    pub.title = '';
    pub.body = '';
    pub.synced = false;
    pub.tags='';pub.scheduledAt='';pub.draftId=null;pub.autoVideo=false;
    if (pub === pubOf('pub-article')) rememberArticleEditor(pub);
    renderPage();
  }
  const VIDEO_EXT = ['mp4', 'mov', 'avi', 'mkv', 'flv', 'wmv', 'webm'];
  async function addLocalVideos(kind, fileList) {
    const pub = pubOf(kind);
    const ok = [];
    Array.from(fileList || []).forEach((f) => {
      const ext = String(f.name || '').split('.').pop().toLowerCase();
      if (VIDEO_EXT.indexOf(ext) < 0) { toast(f.name + ' 不是支持的视频格式'); return; }
      if (f.size > 10 * 1024 * 1024 * 1024) { toast(f.name + ' 超过 10GB'); return; }
      ok.push(f);
    });
    const room = 20 - (pub.media || []).length;
    if (room <= 0) return toast('最多 20 个视频');
    const slice = ok.slice(0, room);
    if (ok.length > room) toast('最多 20 个，多出来的没有加入');
    if (!slice.length) return;
    try {
      const files = await uploadFiles(slice);
      files.forEach((f) => { if (!pub.media.some((m) => m.path === f.path)) pub.media.push(f); });
      pub.synced = false;
      renderPage();
    } catch (e) { toast((e && e.message) || '上传失败'); }
  }
  function renderVideoPublish(box, kind) {
    const pub = pubOf(kind);
    ensurePubDefaults(pub);
    const fileIn = el('input', { type: 'file', accept: '.mp4,.mov,.avi,.mkv,.flv,.wmv,.webm,video/*', multiple: 'multiple', style: 'display:none' });
    fileIn.onchange = () => { addLocalVideos(kind, fileIn.files); fileIn.value = ''; };
    const coverIn = el('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    coverIn.onchange = async () => {
      try {
        const files = await uploadFiles(coverIn.files);
        if (files[0]) { pub.cover = files[0]; renderPage(); }
      } catch (e) { toast((e && e.message) || '封面上传失败'); }
      coverIn.value = '';
    };
    const gapRow = el('div', { class: 'vmode-gap' }, [
      el('div', { class: 'vmode-gap-t' }, '选择发布间隔，间隔发布可以避开同一分钟连发。'),
      el('div', { class: 'vmode-radios' }, [['now', '立即发布'], ['hour', '间隔1小时'], ['day', '间隔1天']].map(([k, lab]) => el('label', {
        onclick: (e) => { e.stopPropagation(); pub.gap = k; pub.videoMode = 'multi'; renderPage(); },
      }, [
        el('input', { type: 'radio', checked: pub.gap === k ? 'checked' : null }),
        el('span', {}, lab),
      ]))),
    ]);
    const modeCard = (id, title, desc, extra) => el('div', {
      class: 'vmode' + (pub.videoMode === id ? ' on' : ''),
      onclick: () => { pub.videoMode = id; renderPage(); },
    }, [el('div', { class: 'vmode-t' }, title), el('div', { class: 'vmode-d' }, desc), extra || null]);
    const drop = el('div', { class: 'vpool-drop', onclick: () => fileIn.click() }, [
      (pub.media || []).length
        ? el('div', { class: 'vpool-files' }, pub.media.map((m, i) => el('div', { class: 'vpool-file' }, [
          el('span', {}, m.name),
          el('button', { class: 'vpool-x', onclick: (e) => { e.stopPropagation(); pub.media.splice(i, 1); renderPage(); } }, '×'),
        ])))
        : el('div', { class: 'vpool-hint' }, [
          el('div', { class: 'vpool-arrow' }, '↑'),
          el('div', {}, '点击或拖拽上传视频（支持批量，最多 20 个）'),
          el('div', {}, '支持 MP4、MOV、AVI、MKV、FLV、WMV、WEBM 格式，单个文件不超过 10GB'),
        ]),
    ]);
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addLocalVideos(kind, e.dataTransfer && e.dataTransfer.files); });
    const main = el('div', { class: 'pub-main' }, [
      el('div', { class: 'pub-banner' }, '通用排期仅支持抖音、小红书。任务到期需保持本机运行。视频号请使用「核对发布」。'),
      el('div', { class: 'pub-head' }, [
        el('div', {}, [
          el('h2', {}, '视频排期'),
          el('p', {}, '先分配视频和账号，预览后确认排期。'),
        ]),
        el('div', { class: 'pub-head-acts' }, [
          el('button', { class: 'btn', onclick: () => clearPub(pub) }, '清空内容'),
          el('button', { class: 'btn btn-orange', onclick: () => syncAccounts(pub) }, '预览账号分配'),
        ]),
      ]),
      
      el('div',{style:'display:grid;gap:10px;margin:12px 0'},[
        el('input',{class:'input',placeholder:'视频标题，留空使用文件名',value:pub.title,oninput:e=>pub.title=e.target.value}),
        el('textarea',{class:'textarea',placeholder:'视频描述',oninput:e=>pub.body=e.target.value},pub.body),
        el('input',{class:'input',placeholder:'话题，用空格分隔',value:pub.tags,oninput:e=>pub.tags=e.target.value}),
        el('label',{},['首次排期（留空立即排队） ',el('input',{class:'input',type:'datetime-local',value:pub.scheduledAt,oninput:e=>pub.scheduledAt=e.target.value})]),
        state.settings?.autoClick&&!pub.cover?el('label',{},[el('input',{type:'checkbox',checked:pub.autoVideo?'checked':null,onchange:e=>pub.autoVideo=e.target.checked}),' 允许本批次自动点击发布']):null,
        pub.cover?el('button',{class:'btn',onclick:()=>{pub.cover=null;renderPage();}},'移除封面（自定义封面需在平台手动添加）'):null
      ]),
      el('div', { class: 'vmodes' }, [el('b',{class:'r3-mode'},'发布模式'),
        modeCard('one', '视频与账号逐个配对', '视频按顺序一对一分配账号，每个账号发布一个视频。（例如：3 个视频 + 3 个账号 = 3 条发布任务）'),
        modeCard('multi', '全部视频发给每个选中账号', '每个视频都会发到所有选中的账号。（例如：3 个视频 × 3 个账号 = 9 条发布任务）', gapRow),
      ]),
      el('div', { class: 'vpool' }, [
        el('div', { class: 'vpool-h' }, [
          el('b', {}, '视频池'),
          el('span', { class: 'pub-flex' }),
          el('button', { class: 'btn btn-sm', onclick: () => fileIn.click() }, '本地上传'),
        ]),
        drop,
      ]),
      el('div', { class: 'vcover' }, [
        el('div', { class: 'vpool-h' }, [el('b', {}, '封面图')]),
        el('button', { class: 'vcover-box', onclick: () => coverIn.click() }, pub.cover
          ? el('span', {}, pub.cover.name || '已选封面')
          : [el('div', { class: 'vcover-plus' }, '+'), el('div', {}, '选择封面')]),
      ]),
    ]);
    const extra=main.querySelector('.pub-head + div');
    if(extra)main.appendChild(extra);
    const banner=main.querySelector('.pub-banner');if(banner)box.appendChild(banner);
    box.appendChild(fileIn);
    box.appendChild(coverIn);
    box.appendChild(el('div', { class: 'pub-layout' }, [main, publishSide(pub)]));
    box.appendChild(publishFoot(kind));
  }
  const ARTICLE_OK = { toutiao: 1, baijiahao: 1, om: 1, sohu: 1, zhihu: 1 };
  const ARTICLE_NOTE = { weibo: '使用微博预检', xhs: '使用长文预检', wechat: '使用公众号预检' };
  function articleAccountBox(pub) {
    const ready = loggedAccounts().filter((a) => a.platform !== 'douyin');
    const rank = { toutiao: 0, baijiahao: 1, om: 2, sohu: 3, zhihu: 4 };
    ready.sort((a, b) => (rank[a.platform] != null ? rank[a.platform] : 9) - (rank[b.platform] != null ? rank[b.platform] : 9));
    pub.accountIds = (pub.accountIds || []).filter((id) => {
      const a = (state.accounts || []).find((x) => x.id === id);
      return !!(a && a.loginState === 'ok' && ARTICLE_OK[a.platform]);
    });
    if (!ready.length) {
      return el('div', { class: 'pub-acc-empty' }, [
        el('div', { class: 'pub-acc-tip' }, '当前没有可发文章的已登录账号'),
        el('button', { class: 'btn btn-primary', onclick: () => channels.open('pick') }, '添加账号'),
      ]);
    }
    return el('div', { class: 'pub-acc-list' }, ready.map((a) => {
      const supported = !!ARTICLE_OK[a.platform];
      if (!supported) {
        return el('div', { class: 'pub-acc-row off' }, [
          platformMark({ key: a.platform, name: a.name, short: String(a.name || '?').slice(0, 1), color: '#3fae4a' }),
          el('span', {}, a.name),
          el('span', { class: 'pub-acc-tag' }, ARTICLE_NOTE[a.platform] || '暂不支持'),
        ]);
      }
      const on = pub.accountIds.indexOf(a.id) >= 0;
      return el('button', {
        class: 'pub-acc-row' + (on ? ' on' : ''), 'aria-pressed':String(on),title:(PLATFORMS[a.platform]?.name||a.platform)+' · '+a.name,
        onclick: () => {
          pub.accountIds = on ? pub.accountIds.filter((id) => id !== a.id) : pub.accountIds.concat(a.id);
          renderPage();
        },
      }, [
        platformMark({ key: a.platform, name: a.name, short: String(a.name || '?').slice(0, 1), color: '#3fae4a' }),
        el('span', {}, a.name),
        el('span', { class: 'tag tag-green' }, '已登录'),
      ]);
    }).concat([
      el('div', { class: 'pub-acc-note' }, '小红书、公众号、微博请用上方「发布前预检」。抖音和视频号请到「视频发布」。'),
    ]));
  }
  function placeArticleView() {
    if (!state.artPublishing || !state.artPubKey || !window.dyWin || !window.dyWin.embed || !window.dyWin.embed.move) return Promise.resolve();
    const host = document.querySelector('.art-pub-host');
    if (!host) return Promise.resolve();
    const r = host.getBoundingClientRect();
    if (r.width < 80 || r.height < 80) return Promise.resolve();
    return window.dyWin.embed.move({
      id: state.artPubKey,
      bounds: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
    });
  }
  function setArticleStage(text) {
    const st = document.querySelector('#art-pub .art-pub-status');
    if (st) st.textContent = text || '';
  }
  async function saveArticleStep(job,step) {
    job.pending=step;
    job.saving=true;
    try{
      await rpc('publish.articleResult',step);
      job.pending=null;
      job.started=step.state==='running';
      return true;
    }catch(e){
      setArticleStage('进度未保存 · '+e.message);
      const btn=document.getElementById('art-pub-next');
      btn.textContent='重试保存';syncArticleNext(true);
      return false;
    }finally{job.saving=false;}
  }
  async function closeArticleStage() {
    const job=state.artJob;
    if(!job||job.saving||job.closing)return;
    job.closing=true;
    if(job.pending && job.pending.state!=='running' && !await saveArticleStep(job,job.pending)){job.closing=false;return;}
    if(job.started || job.pending?.state==='running'){
      const ok=await saveArticleStep(job,{...job.step,state:'interrupted'});
      if(!ok && job.started){job.closing=false;return;}
    }
    state.artPublishing=false;state.artJob=null;state.artPubKey='';
    document.getElementById('art-pub')?.classList.add('hidden');
    await window.dyWin?.embed?.hide({force:true}).catch(()=>{});
    await refresh().then(()=>renderPage()).catch(e=>toast(e.message));
  }
  function syncArticleNext(canNext) {
    const btn = document.getElementById('art-pub-next');
    if (!btn) return;
    if (canNext) btn.removeAttribute('disabled');
    else btn.setAttribute('disabled', 'disabled');
  }
  function articleStageLine(platName, filled, last, message) {
    if (filled) return platName+' · 请手动发布，随后在发布记录详情确认提交';
    return platName + '：' + (message || '发文页没有打开');
  }
  function openArticleStage(text) {
    let mask = document.getElementById('art-pub');
    if (!mask) {
      mask = el('div', { id: 'art-pub', class: 'art-pub-mask' }, [
        el('div', { class: 'art-pub-card' }, [
          el('div', { class: 'art-pub-bar' }, [
            el('b', {}, '正在发文章'),
            el('span', { class: 'art-pub-status' }, ''),
            el('span', { class: 'pub-flex' }),
            el('button', { class: 'btn btn-sm btn-primary', type: 'button', id: 'art-pub-next', disabled: 'disabled', onclick: () => { articleGoNext().catch(() => {}); } }, '下一个'),
            el('button', { class: 'btn btn-sm', type: 'button', id: 'art-pub-close', onclick: () => closeArticleStage() }, '关闭'),
          ]),
          el('div', { class: 'art-pub-host' }),
        ]),
      ]);
      document.body.appendChild(mask);
    } else if (!document.getElementById('art-pub-next')) {
      const bar = mask.querySelector('.art-pub-bar');
      const closeBtn = document.getElementById('art-pub-close');
      const nextBtn = el('button', { class: 'btn btn-sm btn-primary', type: 'button', id: 'art-pub-next', disabled: 'disabled', onclick: () => { articleGoNext().catch(() => {}); } }, '下一个');
      if (bar && closeBtn) bar.insertBefore(nextBtn, closeBtn);
      else if (bar) bar.appendChild(nextBtn);
    }
    mask.classList.remove('hidden');
    setArticleStage(text);
    setTimeout(() => placeArticleView().catch(() => {}), 80);
  }
  async function articleGoNext() {
    const job=state.artJob;
    if(!job||job.busy||job.saving||job.closing)return;
    if(job.pending){
      if(job.pending.state==='running')return openCurrentArticle();
      if(!await saveArticleStep(job,job.pending))return;
      return finishStep(job);
    }
    if(job.index===job.accounts.length-1)return closeArticleStage();
    job.index++;
    await openCurrentArticle();
  }
  function finishStep(job){
    setArticleStage(job.line||'已保存');
    document.getElementById('art-pub-next').textContent=job.index===job.accounts.length-1?'完成':'下一个';
    syncArticleNext(true);
  }
  async function openCurrentArticle() {
    const job=state.artJob;
    if(!job||job.busy||job.closing)return;
    const a=job.accounts[job.index];
    job.busy=true;syncArticleNext(false);
    try{
      job.step=job.pending||{taskId:job.taskId,accountId:a.id,attempt:crypto.randomUUID(),state:'running'};
      if(!await saveArticleStep(job,job.step))return;
      const name=PLATFORMS[a.platform]?.name||a.platform;
      state.artPubKey='artpub-'+String(a.id).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,60);
      setArticleStage('正在打开 '+name+'（'+(job.index+1)+'/'+job.accounts.length+'）');
      await placeArticleView().catch(()=>{});
      if(state.artJob!==job||job.closing)return;
      const r=document.querySelector('.art-pub-host').getBoundingClientRect();
      let res;
      try {
        res=await window.dyWin.embed.publishArticle({accountId:a.id,platform:a.platform,title:job.title,body:job.body,
          bounds:{x:Math.round(r.left),y:Math.round(r.top),width:Math.round(r.width),height:Math.round(r.height)}});
      }catch(e){res={message:e.message};}
      if(state.artJob!==job||job.closing)return;
      job.line=articleStageLine(name,!!res?.filled,job.index===job.accounts.length-1,res?.message);
      if(await saveArticleStep(job,{...job.step,state:res?.filled?'manual':'fail',message:res?.message}))finishStep(job);
    }finally{job.busy=false;}
  }
  async function runArticlePublish() {
    const pub = pubOf('pub-article');
    const title = String(pub.title || '').trim();
    const body = String(pub.body || '').trim();
    if (!title) return toast('请先写标题');
    if (!body) return toast('请先写正文');
    const ids = (pub.accountIds || []).filter((id) => {
      const a = (state.accounts || []).find((x) => x.id === id);
      return !!(a && a.loginState === 'ok' && ARTICLE_OK[a.platform]);
    });
    if (!ids.length) return toast('请先勾选要发布的账号');
    if (state.artPublishing) return;
    if (!useEmbed() || !window.dyWin.embed.publishArticle) return toast('请在发了么窗口里发布');
    if(state.artStarting)return;
    state.artStarting=true;
    let begun;
    try {
      begun = await rpc('publish.articleBegin', { title: title, body: body, accountIds: ids });
    } catch (e) { return toast((e && e.message) || '没有开始发布'); } finally {state.artStarting=false;}
    const accounts = (begun && begun.accounts) || [];
    if (!accounts.length) return toast('没有可发的账号');
    state.artPublishing = true;
    state.artJob = { taskId: begun.taskId, accounts: accounts, title: title, body: body, index: 0, busy: false, recorded: {} };
    openArticleStage('正在打开发文页');
    syncArticleNext(false);
    await openCurrentArticle();
  }
  function articleLooksHtml(s) {
    return /<[a-z][\s\S]*>/i.test(String(s || ''));
  }
  function cleanArticleNoise(s) {
    return String(s || '')
      .replace(/\u00a0/g, ' ')
      .replace(/此图片来自微信公众平台\s*未经允许不可引用/g, '')
      .replace(/未经允许不可引用/g, '');
  }
  function articleWordLabel(text) {
    return '字数统计 ' + String(text || '').replace(/\s+/g, '').length;
  }
  function rememberArticleEditor(pub) {
    clearTimeout(rememberArticleEditor._t);
    rememberArticleEditor._t = setTimeout(() => {
      rpc('article.editorPut', {
        title: String(pub.title || '').slice(0, 30),
        body: String(pub.body || ''),
      }).catch(() => {});
    }, 500);
  }
  function htmlToPlainArticle(src) {
    try {
      const doc = new DOMParser().parseFromString(String(src || ''), 'text/html');
      doc.querySelectorAll('script,style,link,meta,iframe,object,embed,svg,canvas,img,picture,video,audio,noscript,template').forEach((n) => n.remove());
      return cleanArticleNoise(doc.body ? doc.body.innerText : '').replace(/\n{3,}/g, '\n\n').trim();
    } catch (e) {
      return cleanArticleNoise(String(src || '').replace(/<[^>]+>/g, '')).trim();
    }
  }
  function sanitizeArticleHtml(raw) {
    const src = String(raw || '');
    if (!src.trim()) return '';
    if (!articleLooksHtml(src)) return src;
    let doc;
    try { doc = new DOMParser().parseFromString(src, 'text/html'); } catch (e) { return htmlToPlainArticle(src); }
    const drop = { script: 1, style: 1, link: 1, meta: 1, iframe: 1, object: 1, embed: 1, svg: 1, canvas: 1, form: 1, input: 1, button: 1, textarea: 1, select: 1, video: 1, audio: 1, noscript: 1, template: 1, img: 1, picture: 1, source: 1, map: 1, area: 1 };
    const blockTag = { p: 1, div: 1, section: 1, article: 1, blockquote: 1, li: 1, ul: 1, ol: 1, table: 1, tbody: 1, thead: 1, tr: 1, header: 1, footer: 1, figcaption: 1, hgroup: 1, pre: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1 };
    function isHeading(tag) { return /^h[1-6]$/.test(tag); }
    function isBold(node) {
      if (!node || node.nodeType !== 1) return false;
      const tag = node.nodeName.toLowerCase();
      if (tag === 'b' || tag === 'strong') return true;
      const st = node.getAttribute('style') || '';
      return /font-weight\s*:\s*(bold|[6-9]00)/i.test(st);
    }
    function hasBlock(node) {
      const kids = node.childNodes || [];
      for (let i = 0; i < kids.length; i++) {
        const k = kids[i];
        if (k.nodeType === 1 && blockTag[k.nodeName.toLowerCase()]) return true;
      }
      return false;
    }
    function pushText(buf, text, bold) {
      const parts = cleanArticleNoise(text).split('\n');
      parts.forEach((part, i) => {
        if (i) buf.push('<br>');
        if (!part) return;
        buf.push(bold ? ('<strong>' + esc(part) + '</strong>') : esc(part));
      });
    }
    function walkInline(node, bold, buf) {
      if (!node) return;
      if (node.nodeType === 3) { pushText(buf, node.nodeValue, bold); return; }
      if (node.nodeType !== 1) return;
      const tag = node.nodeName.toLowerCase();
      if (drop[tag]) return;
      if (tag === 'br') { buf.push('<br>'); return; }
      const nextBold = bold || isBold(node);
      if (blockTag[tag] && tag !== 'br') {
        const nested = [];
        walkBlockInto(node, nested);
        if (nested.length) buf.push(nested.join(''));
        return;
      }
      const kids = node.childNodes;
      for (let i = 0; i < kids.length; i++) walkInline(kids[i], nextBold, buf);
    }
    const out = [];
    function emitBlock(tag, buf) {
      let html = buf.join('').replace(/^(?:<br>)+|(?:<br>)+$/g, '').replace(/(?:<br>\s*){3,}/g, '<br><br>');
      const textOnly = html.replace(/<[^>]+>/g, '').replace(/&(?:#\d+|#x[\da-f]+|[a-z]+);/gi, ' ').trim();
      if (!textOnly) return;
      if (isHeading(tag)) out.push('<' + tag + '>' + html + '</' + tag + '>');
      else out.push('<p>' + html + '</p>');
    }
    function walkBlockInto(node, bucket) {
      const before = out.length;
      walkBlock(node);
      if (out.length > before) bucket.push(out.splice(before).join(''));
    }
    function walkBlock(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        const t = cleanArticleNoise(node.nodeValue).trim();
        if (t) out.push('<p>' + esc(t) + '</p>');
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.nodeName.toLowerCase();
      if (drop[tag]) return;
      if (tag === 'br') { out.push('<p><br></p>'); return; }
      const heading = isHeading(tag) ? tag : '';
      if (!heading && hasBlock(node)) {
        const kids = node.childNodes;
        for (let i = 0; i < kids.length; i++) walkBlock(kids[i]);
        return;
      }
      const buf = [];
      const kids = node.childNodes;
      for (let i = 0; i < kids.length; i++) walkInline(kids[i], isBold(node), buf);
      emitBlock(heading || 'p', buf);
    }
    walkBlock(doc.body);
    const html = out.join('');
    if (!html.replace(/<[^>]+>/g, '').trim()) return '';
    return html;
  }
  function scrubArticleEditor(editor) {
    editor.querySelectorAll('script,style,link,meta,iframe,object,embed,svg,canvas,img,picture,video,audio,noscript,template,form').forEach((n) => n.remove());
    editor.querySelectorAll('*').forEach((n) => {
      ['style', 'class', 'id', 'width', 'height', 'color', 'face', 'size', 'align', 'bgcolor', 'src', 'srcset'].forEach((name) => n.removeAttribute(name));
      Array.from(n.attributes).forEach((a) => { if (/^on/i.test(a.name)) n.removeAttribute(a.name); });
    });
  }
  function fillArticleEditor(editor, raw) {
    const src = String(raw || '');
    if (!src) { editor.textContent = ''; return ''; }
    if (!articleLooksHtml(src)) { editor.textContent = src; return editor.innerText; }
    const safe = sanitizeArticleHtml(src);
    const safeText = safe.replace(/<[^>]+>/g, '').replace(/&(?:#\d+|#x[\da-f]+|[a-z]+);/gi, ' ').trim();
    if (!safeText) {
      editor.textContent = htmlToPlainArticle(src);
      return editor.innerText;
    }
    editor.innerHTML = safe;
    scrubArticleEditor(editor);
    return editor.innerText;
  }
  function insertArticleHtml(editor, html) {
    editor.focus();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !editor.contains(sel.anchorNode)) {
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      if (sel) { sel.removeAllRanges(); sel.addRange(range); }
    }
    let ok = false;
    try { ok = document.execCommand('insertHTML', false, html); } catch (e) { ok = false; }
    if (!ok) editor.insertAdjacentHTML('beforeend', html);
    scrubArticleEditor(editor);
  }
  function takeArticleClipboard(cd) {
    const html = cd ? cd.getData('text/html') : '';
    const text = cd ? cd.getData('text/plain') : '';
    let insert = '';
    if (html && articleLooksHtml(html)) insert = sanitizeArticleHtml(html);
    const insertText = insert.replace(/<[^>]+>/g, '').replace(/&(?:#\d+|#x[\da-f]+|[a-z]+);/gi, ' ').trim();
    if (!insertText) {
      const plain = cleanArticleNoise(text).replace(/\n{3,}/g, '\n\n').trim();
      if (!plain) return '';
      insert = plain.split(/\n{2,}/).map((p) => '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>').join('');
    }
    return insert;
  }
  function renderArticlePublish(box, kind) {
    const pub = pubOf(kind);
    ensurePubDefaults(pub);
    if (!pub._artHydrated) {
      pub._artHydrated = true;
      if (!String(pub.title || '').trim() && !String(pub.body || '').trim()) {
        rpc('article.editorGet').then((r) => {
          if (!r || pub.title || pub.body) return;
          const title = String(r.title || '').slice(0, 30);
          const body = articleLooksHtml(r.body) ? htmlToPlainArticle(r.body) : String(r.body || '');
          if (!title && !body) return;
          pub.title = title;
          pub.body = body;
          if (state.active === 'pub-article') renderPage();
        }).catch(() => {});
      }
    }
    const count = el('span', { class: 'art-count' }, String(pub.title || '').length + ' / 30');
    const words = el('div', { class: 'art-words' }, articleWordLabel(pub.body));
    const editor = el('div', { class: 'art-editor', role:'textbox','aria-label':'文章正文','aria-multiline':'true',contenteditable: 'true', 'data-placeholder': '请输入正文内容' });
    if (pub.body) {
      const plain = fillArticleEditor(editor, pub.body);
      if (articleLooksHtml(pub.body)) pub.body = plain;
    }
    words.textContent = articleWordLabel(pub.body);
    const syncEditor = () => {
      pub.body = editor.innerText;
      words.textContent = articleWordLabel(pub.body);
      rememberArticleEditor(pub);
    };
    editor.addEventListener('paste', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const insert = takeArticleClipboard(e.clipboardData || window.clipboardData);
      if (!insert) return;
      insertArticleHtml(editor, insert);
      syncEditor();
    }, true);
    editor.addEventListener('dragover', (e) => { e.preventDefault(); });
    editor.addEventListener('drop', (e) => {
      const cd = e.dataTransfer;
      if (!cd) return;
      const insert = takeArticleClipboard(cd);
      if (!insert && !cd.getData('text/plain')) return;
      e.preventDefault();
      if (insert) insertArticleHtml(editor, insert);
      syncEditor();
    });
    editor.oninput = () => syncEditor();
    const cmd = (name, val) => {
      editor.focus();
      try { document.execCommand(name, false, val); } catch (e) {}
      pub.body = editor.innerText;
      words.textContent = '字数统计 ' + String(pub.body || '').replace(/\s+/g, '').length;
    };
    const tool = (label, title, fn) => el('button', { class: 'art-tool', type: 'button', title: title, onclick: (e) => { e.preventDefault(); fn(); } }, label);
    const main = el('div', { class: 'pub-main' }, [
      el('div', { class: 'pub-head' }, [
        el('div', {}, [
          el('h2', {}, '文章发布'),
          el('p', {}, '单篇用下方编辑器填稿。批量发布需另选稿件并确认提交。'),
        ]),
        el('div', { class: 'pub-head-acts' }, [
          el('button',{class:'btn btn-primary',onclick:()=>window.bjhBatch().catch(e=>toast(e.message))},'百家号批量发布'),
          el('button',{class:'btn btn-primary',onclick:()=>window.sohuBatch().catch(e=>toast(e.message))},'搜狐号批量发布'),
          el('button',{class:'btn btn-primary',onclick:()=>window.dualBatch('zhihu').catch(e=>toast(e.message))},'知乎批量发布'),
          el('button',{class:'btn btn-primary',onclick:()=>window.dualBatch('toutiao').catch(e=>toast(e.message))},'头条号批量发布'),
          el('button', { class: 'btn', onclick: () => clearPub(pub) }, '清空内容'),
          el('button', { class: 'btn btn-orange', onclick: () => syncAccounts(pub) }, '预览账号分配'),
        ]),
      ]),
      el('div', { class: 'art-title' }, [
        el('div', { class: 'art-title-h' }, [
          el('label', {}, [el('span', { class: 'req' }, '* '), '标题']),
          el('button', { class: 'art-ai', type: 'button', onclick: () => editAI(pub,true) }, 'AI 智能标题'),
        ]),
        el('input', { id: 'art-title','aria-label':'文章标题', class: 'input', maxlength: '30', placeholder: '请输入标题', value: pub.title || '', oninput: (e) => { pub.title = e.target.value.slice(0, 30); count.textContent = pub.title.length + ' / 30'; rememberArticleEditor(pub); } }),
        count,
      ]),
      el('div', { class: 'art-tools' }, [
        tool('撤销', '撤销', () => cmd('undo')),
        tool('重做', '重做', () => cmd('redo')),
        tool('B', '加粗', () => cmd('bold')),
        tool('I', '斜体', () => cmd('italic')),
        tool('U', '下划线', () => cmd('underline')),
        tool('S', '删除线', () => cmd('strikeThrough')),
        tool('列表', '无序列表', () => cmd('insertUnorderedList')),
        tool('引用', '引用', () => cmd('formatBlock', 'blockquote')),
        tool('链接', '插入链接', () => { const u = window.prompt('链接地址'); if (u) cmd('createLink', u); }),
        tool('图片', '选择图片', () => pickLocal(kind)),
        tool('预览', '预览正文', () => toast(pub.body ? String(pub.body).slice(0, 80) : '还没有正文')),
        tool('AI', 'AI 改写', () => editAI(pub,false)),
      ]),
      editor,
      words,
    ]);
    box.appendChild(el('div', { class: 'pub-layout' }, [main, publishSide(pub, kind)]));
    box.appendChild(publishFoot(kind));
  }
  function mediaEntry(m){
    const path=typeof m==='string'?m:m?.path;
    return path?{path,name:m?.name||path.split(/[\\/]/).pop(),size:m?.size||0}:null;
  }
  // Keep undo state local to the exact gallery. A newly opened draft always gets a new array.
  const removedImages = new WeakMap();
  function imageActions(pub,kind) {
    const gallery = pub.media;
    const current = () => pub===pubOf(kind) && pub.media===gallery;
    const apply = (next,allowUndo=false) => {
      if (!current()) return;
      if (allowUndo) removedImages.set(next,gallery.slice());
      pub.media=next;
      pub.step=next.length?'form':'hero';
      pub.synced=false;
      pub.imageRevision=(pub.imageRevision||0)+1;
      renderPage();
    };
    const move = (i,j) => {
      if (i===j || !gallery[i] || !gallery[j]) return;
      const next=gallery.slice();
      next.splice(j,0,next.splice(i,1)[0]);
      apply(next);
    };
    const remove = i => { if(gallery[i]) apply(gallery.filter((_,n)=>n!==i),true); };
    const previous=removedImages.get(gallery);
    const undo = () => previous ? el('button',{type:'button',class:'fm-image-undo',onclick:()=>apply(previous.slice())},'撤销移除') : null;
    const tools = i => {
      const button=(name,to)=>el('button',{type:'button',disabled:i===to||!gallery[to],
        'aria-label':'第 '+(i+1)+' 张图片'+name,onclick:()=>move(i,to)},name);
      return el('div',{class:'fm-image-order'},[
        i===0 ? el('span',{class:'fm-image-cover',title:'首张图片作为封面，最终展示以平台为准'},'首图封面') : button('设为封面',0),
        button('前移',i-1),button('后移',i+1),
        el('button',{type:'button',class:'danger','aria-label':'移除第 '+(i+1)+' 张图片',onclick:()=>remove(i)},'移除')
      ]);
    };
    return {current,tools,undo,clear:()=>{if(gallery.length)apply([],true)}};
  }
  const suspendedEditors = new WeakMap();
  function startReplacement(kind,item) {
    const previous = state.pub[kind];
    const pub = {
      replacement:item,draftId:item.draftId,media:[],cover:null,accountIds:[],scheduledAt:'',
      title:item.title,body:'',tags:'',step:'hero',autoVideo:false
    };
    const original = previous?.replacement ? suspendedEditors.get(previous) : previous;
    if (original) suspendedEditors.set(pub,original);
    state.pub[kind] = pub;
  }
  async function confirmEditorSwitch(kind) {
    const pub = state.pub[kind];
    if (!pub || kind==='pub-article') return true;
    if (pub.busy) { toast('请等待素材处理完成'); return false; }
    const saved = state.drafts.find(d=>d.id===pub.draftId);
    const paths = media=>(media||[]).map(m=>mediaEntry(m)?.path);
    const tags = t=>Array.isArray(t)?t.join(' '):String(t||'').split(/[,，\s]+/).filter(Boolean).join(' ');
    const changed = pub.replacement || pub.accountIds?.length || pub.scheduledAt || pub.autoVideo ||
      removedImages.has(pub.media) || (pub.title||'')!==(saved?.title||'') ||
      (pub.body||'')!==(saved?.body||'') || tags(pub.tags)!==tags(saved?.tags) ||
      mediaEntry(pub.cover)?.path!==mediaEntry(saved?.cover)?.path ||
      JSON.stringify(paths(pub.media))!==JSON.stringify(paths(saved?.media));
    if (!changed) return true;
    return await confirmBox('切换稿件？','编辑器里还有未保存的修改或选择。切换会清空当前和暂存于内存中的编辑内容，已存草稿会保留。','放弃修改并切换') &&
      state.pub[kind]===pub;
  }

  // This editor can only replace a skip's media. No ordinary publish controls,
  // account selections or undo stacks are shared with the previous draft.
  function renderReplacement(box,kind,pub) {
    const item = pub.replacement;
    const video = kind==='pub-video';
    const current = () => state.pub[kind]===pub;
    const restore = () => {
      const previous = suspendedEditors.get(pub);
      if (previous) state.pub[kind] = previous;
      else delete state.pub[kind];
      state.skipSel = {};
    };
    const picker = cover=>{
      const input = el('input',{type:'file',style:'display:none',
        accept:video&&!cover?'video/*':'image/*',multiple:!video&&!cover});
      input.onchange = async()=>{
        if (!input.files.length || pub.busy || !current()) return;
        pub.busy = true;
        try {
          const files = await uploadFiles(input.files);
          if (!current()) return;
          if (cover) pub.cover = files[0];
          else pub.media = files;
        } catch (e) { toast(e.message); }
        finally { pub.busy=false; if (current()) renderPage(); }
      };
      return el('div',{class:'upload-card'},[input,
        el('button',{class:'btn',onclick:()=>input.click()},cover?'选择封面':'本地上传')]);
    };
    box.append(el('div',{class:'card',style:'max-width:760px;margin:24px auto;overflow-wrap:anywhere'},[
      el('h2',{},'换素材'),
      el('input',{class:'input',readonly:true,'aria-label':video?'视频标题':'图文标题',value:pub.title}),
      suspendedEditors.has(pub) ? el('p',{},'之前的编辑内容已临时保留，完成或取消后恢复。') : null,
      el('p',{},'原稿会保留。保存后请核对账号和时间，再确认排期。'),
      el('p',{},video?'选择一个新视频，可另选封面。':'按发布顺序选择图片，第一张作为封面。'),
      picker(false),
      ...pub.media.map(m=>el('p',{class:'pw-name'},m.name)),
      video ? picker(true) : null,
      pub.cover ? el('p',{},'封面 · '+pub.cover.name) : null,
      el('div',{class:'row-acts',style:'margin-top:20px'},[
        el('button',{class:'btn',onclick:async()=>{
          if (pub.busy) return toast('请等待文件处理完成');
          if ((pub.media.length||pub.cover) && !await confirmBox('取消换素材？','已选的新素材不会写入稿件。','放弃修改')) return;
          if (current()) { restore(); openTab('review'); }
        }},'取消换素材'),
        el('button',{class:'btn btn-primary',onclick:async()=>{
          if (pub.busy || !current()) return;
          if (!pub.media.length) return toast('请先选择新素材');
          pub.busy=true;
          try {
            const [updated] = await rpc('schedule.replaceSkipMedia',{
              items:[{skipId:item.id,draftId:item.draftId}],media:pub.media.map(m=>m.path),cover:pub.cover?.path
            });
            if (!current()) return;
            restore();
            if (state.active!==kind) return toast('已保存新素材，请在复核队列重新排期');
            openTab('review');
            window.rescheduleFromSkip(updated);
          } catch (e) { toast(e.message); }
          finally { pub.busy=false; }
        }},'保存并重排')
      ])
    ]));
  }

  function pagePublish(box, kind) {
    const df=state.draftForm;
    if(df){
      state.draftForm=null;
      if(df.media || df.title!=null || df.body!=null){
        if(kind!=='pub-article') {
          delete state.pub[kind];
          state.mediaCheck=null;
          state.lastCheck=null;
        }
        const pub=pubOf(kind);
        Object.assign(pub,{draftId:df.id||null,media:(df.media||[]).map(mediaEntry).filter(Boolean),cover:mediaEntry(df.cover),title:df.title||'',body:df.body||'',
          tags:Array.isArray(df.tags)?df.tags.join(' '):df.tags||'',scheduledAt:'',autoVideo:false,accountIds:[]});
        pub.step=pub.media.length?'form':'hero';
        if(kind==='pub-article'){pub._artHydrated=true;rememberArticleEditor(pub);}
      }
      if(df.scheduledAt)pubOf(kind).scheduledAt=df.scheduledAt;

    }
    if (pubOf(kind).replacement) return renderReplacement(box,kind,pubOf(kind));
    if (kind === 'pub-video') { /* explicit approval */ renderVideoPublish(box, kind); window.ReleaseUI.mount(box,false,pubOf(kind)); return; }
    if (kind === 'pub-article') { renderArticlePublish(box, kind); window.studioBridge.mount(box, ['xhs','wechat','weibo'],()=>({title:pubOf(kind).title,body:box.querySelector('.art-editor')?.innerText||pubOf(kind).body})); return; }
    const meta = KINDS[kind];
    const pub = pubOf(kind);
    const images=imageActions(pub,kind);
    if(kind==='pub-image')window.ReleaseUI.mount(box,true,pub);
    if (!document.getElementById('pub-file-' + kind)) {
      const fileIn = el('input', { id: 'pub-file-' + kind, type: 'file', accept: meta.accept, multiple: 'multiple', style: 'display:none' });
      fileIn.onchange = async () => {
        try {
          const files = await uploadFiles(fileIn.files);
          if(!images.current() || !files.length)return;
          const p2 = pubOf(kind);
          p2.media = p2.media.concat(files);
          p2.step = 'form';
          renderPage();
        } catch (e) { toast(e.message); }
        fileIn.value = '';
      };
      box.appendChild(fileIn);
    }
    // 图文页没有推荐时段控件，不发起会重绘编辑器的后台请求。
    if (pub.step === 'hero' || !pub.media.length) {
      box.appendChild(el('div', { class: 'page-center' }, [
        el('h1', { class: 'hero-tit' }, '通用图文上传'),
        images.undo(),
        el('p', { class: 'hero-sub' }, '选择本机图片，核对内容后分配账号。'),
        pub.scheduledAt ? el('div', { class: 'hero-note' }, ['已带排期：' + pub.scheduledAt.replace('T', ' ') + '（选完文件后右侧可见、可改）', el('button', { class: 'btn btn-sm', style: 'margin-left:8px', onclick: () => { pub.scheduledAt = ''; renderPage(); } }, '清除排期')]) : null,
        el('div', { class: 'hero-upload' }, [
          el('div', { class: 'upload-card' }, [
            el('div',{class:'up-icon orange'},glyph('Image',26)),
            el('button', { class: 'btn btn-orange', onclick: () => pickLocal(kind) }, '本地上传'),
          ]),
        ]),
        el('div', { class: 'divider-text' }, '通用分发可选平台'),
        el('div',{class:'plat-tiles'},platformTileList(null).filter(p=>['xhs','douyin'].includes(p.key)).map(p=>el('div',{class:'ux-media-site'},[platformMark(p),p.name]))),
      ]));
      box.querySelectorAll('.upload-card').forEach(card=>card.addEventListener('click',e=>{
        if(!e.target.closest('button'))card.querySelector('button').click();
      }));
      bindDrop(box.querySelector('.page-center'), async (files) => {
        const done = await uploadAndRefresh(files);
        if(!images.current() || !done.length)return;
        const pv = pubOf(kind);
        pv.media=pv.media.slice();
        done.forEach((f) => { if (!pv.media.some((x) => x.path === f.path)) pv.media.push(f); });
        pv.step = 'form';
        renderPage();
      });
      return;
    }

    // —— 上传后的三栏工作台（对齐官方：左 视频+账号 / 右 通用发布设置 / 底 动作条）——
    const accts = (state.accounts || []).filter(canDistribute);
    pub.accountIds=pub.accountIds.filter(id=>accts.some(a=>a.id===id));
    const picked = accts.filter((a) => pub.accountIds.includes(a.id));
    const platIcon = (key) => {
      const p = PLATFORMS[key] || { short: '?', color: '#999', name: key };
      return brandPico(key, 'pw-pic', 0, p.short || (p.name || '').slice(0, 1));
    };
    const videoRow = (m, i) => el('div', { class: 'pw-row' }, [
      el('div',{class:'pw-thumb',title:m.name},el('img',{alt:'图片 '+(i+1),src:'/api/uploads/'+encodeURIComponent(String(m.path||m.name).split(/[\\/]/).pop()),loading:'lazy',onerror:e=>{e.target.parentElement?.replaceChildren(glyph('Image',22))}})),
      el('div', { class: 'pw-info' }, [
        el('div', { class: 'pw-name', title: m.path }, m.name),
        el('div',{class:'pw-meta'},['第 '+(i+1)+' 张',m.w&&m.h?m.w+' × '+m.h:'',m.size?sizeText(m.size):''].filter(Boolean).join(' · ')),
      ]),
      el('div', { class: 'pw-acts' }, [
        el('button', { class: 'pw-add', title: '给这条内容挑账号', onclick: () => openAccountPicker(kind) }, el('span', { class: 'pw-add-ico' }, '＋'), el('span', {}, '添加账号')),
        el('button', { class: 'pw-link', onclick: () => { state.pubMore = true; renderPage(); } }, '✎ 发布设置'),
      ]),
      images.tools(i),
    ]);

    const left = el('div', { class: 'pw-left' }, [
      el('div', { class: 'pw-sec' }, [
        el('div', { class: 'pw-sec-h' }, [
          el('span', { class: 'pw-sec-t' }, meta.media),
          el('button', { class: 'pw-link', onclick: () => pickLocal(kind) }, '+ 批量添加'),
          el('button', { class: 'pw-link', onclick:async()=>{if(!await confirmBox('移除所有图片？','保留标题、正文和本机原文件。','移除图片'))return;images.clear()} }, '清空' + meta.media),
          images.undo(),
          el('span', { class: 'pw-flex' }),
          el('span', { class: 'pw-sec-t' }, '账号'),
          el('button', { class: 'pw-link', onclick: () => openAccountPicker(kind) }, '+ 批量添加'),
          el('button', { class: 'pw-link', onclick: () => { pub.accountIds = []; renderPage(); } }, '清空账号'),
        ]),
        el('div', { class: 'pw-rows' }, pub.media.map(videoRow)),
        mediaAdvice(pub),
        el('div', { class: 'pw-accs' }, picked.length ? picked.map((a) => el('span', { class: 'pw-acc' }, [
          platIcon(a.platform),
          el('span', {title:accountDisplayLabel(a)}, accountDisplayLabel(a)),
          el('span', { class: 'pw-acc-x', title: '移除', onclick: () => { pub.accountIds = pub.accountIds.filter((x) => x !== a.id); renderPage(); } }, '×'),
        ])) : el('button', { class: 'pw-add-line', onclick: () => openAccountPicker(kind) }, '＋ 添加账号')),
      ]),
    ]);

    const side = el('div', { class: 'pw-side' }, [
      el('div', { class: 'pw-side-h' }, '通用发布设置'),
      el('div', { class: 'pw-side-sub' }, '通用设置中的参数将会应用于所有账号'),
      el('div',{class:'pw-hint'},'图片按左侧顺序排列，封面以平台预览为准。'),
      el('div', { class: 'pw-field' }, [
        el('div', { class: 'pw-label' }, [el('span', {}, '标题'), el('span', { class: 'pw-flex' }),
          el('button', { class: 'pw-ai', onclick: () => editAI(pub,true) }, 'AI 智能标题'),
          el('span', { class: 'pw-count' }, (pub.title || '').length + '/30')]),
        el('input', { class: 'input', value: pub.title, maxlength: '30', placeholder:'请输入图文标题','aria-label':'图文标题', oninput: (e) => {
          pub.title = e.target.value;
          const c = e.target.parentNode.querySelector('.pw-count');
          if (c) c.textContent = e.target.value.length + '/30';
        } }),
      ]),
      el('div', { class: 'pw-field' }, [
        el('div', { class: 'pw-label' }, [el('span', {}, '描述'), el('span', { class: 'pw-flex' }),
          el('button', { class: 'pw-ai', onclick: () => editAI(pub,false) }, 'AI 文案改写'),
          el('span', { class: 'pw-count' }, (pub.body || '').length + '/500')]),
        el('textarea', { class: 'textarea pw-desc', placeholder: '请输入描述', oninput: (e) => {
          pub.body = e.target.value;
          const c = e.target.parentNode.querySelector('.pw-count');
          if (c) c.textContent = e.target.value.length + '/500';
        } }, pub.body),
        el('div', { class: 'pw-hint' }, ['描述中可带话题，以 # 开头、空格结尾，发布时将根据平台自动处理', el('br'), '如：这是一段文字描述#最美中国 #夏日穿搭']),
      ]),
      el('div', { class: 'pw-field' }, [
        el('div', { class: 'pw-label' }, [el('span', {}, '定时发布'), null]),
        el('input', { class: 'input', type: 'datetime-local', value: pub.scheduledAt || '', onchange: (e) => { pub.scheduledAt = e.target.value; } }),
        el('div', { class: 'pw-hint' }, '留空表示不定时。请在确认前核对平台、账号和发布时间。'),
      ]),
      el('div', { class: 'pw-tip' }, [
        el('span', {}, 'ⓘ 更多发布参数请进入详情设置'),
        el('button', { class: 'pw-link', onclick: () => { state.pubMore = !state.pubMore; renderPage(); } }, '更多详情 >'),
      ]),
      state.pubMore ? el('div', { class: 'pw-more' }, [
        el('div', { class: 'pw-more-h' }, '账号与发布选项'),
        el('div', { class: 'acc-pick' }, accts.map((a) => {
          const blk = blockedAccountIds(pub);
          const blocked = blk.indexOf(a.id) >= 0;
          const on = pub.accountIds.includes(a.id) && !blocked;
          return el('div', {
            class: 'acc-pick-item' + (on ? ' on' : '') + (blocked ? ' blocked' : ''),
            onclick: () => {
              if (blocked) { toast('这个账号上次体检没过（' + a.name + '），先处理登录/恢复发布'); return; }
              pub.accountIds = on ? pub.accountIds.filter((x) => x !== a.id) : pub.accountIds.concat(a.id);
              renderPage();
            },
          }, [
            el('input', { type: 'checkbox', checked: on ? 'checked' : null, style: 'pointer-events:none' }),
            el('span', { class: 'nm',title:accountDisplayLabel(a) }, accountDisplayLabel(a)),
            el('span', { class: 'tag ' + (a.loginState === 'ok' ? 'tag-green' : 'tag-red') }, a.loginState === 'ok' ? '已登录' : '未登录'),
          ]);
        })),
        el('div', { class: 'field' }, [el('label', {}, '按分组勾选')]),
        groupChips(pub.accountIds, () => renderPage()),
        platformChips(pub),
        el('div', { class: 'pw-more-btns' }, [
          el('button', { class: 'btn btn-sm', onclick: () => precheckNow(kind) }, '预检（不真发）'),
          el('button', { class: 'btn btn-sm', onclick: () => accountCheck(kind) }, '账号体检'),
          el('button', { class: 'btn btn-sm', onclick: () => openMultipost(kind) }, '一键分发到多平台'),
          el('button', { class: 'btn btn-sm', onclick: () => submitPub(kind, false) }, '加入队列'),
          (typeof saveAsTemplate === 'function' ? el('button', { class: 'btn btn-sm', onclick: () => saveAsTemplate(kind) }, '存为模板') : null),
          (typeof templateSelect === 'function' ? templateSelect(kind) : null),
        ].filter(Boolean)),
      ]) : null,
    ]);

    const foot = el('div', { class: 'pw-foot' }, [
      el('button', { class: 'btn', onclick: () => mediaCheckNow(kind) }, '违规检查'),
      el('button', { class: 'btn', onclick:async()=>{
        if(!await confirmBox('清空图文？','将移除当前图片、标题、正文、话题和账号选择。素材文件和已存草稿会保留。','确认清空'))return;
        if(!images.current())return;
        Object.assign(pub,{media:[],accountIds:[],title:'',body:'',tags:'',step:'hero',cover:null,draftId:null,scheduledAt:'',synced:false});renderPage()
      } }, '一键清空'),
      el('button', { class: 'btn btn-primary', onclick: () => {
        if (!pub.accountIds.length) { toast('先点「添加账号」挑一个账号'); return; }
        submitPub(kind, true);
      } }, '预览及发布'),
    ]);

    box.appendChild(el('div', { class: 'pw' }, [left, side]));
    box.appendChild(foot);

  }

  async function pickLocal(kind) {
    const meta = KINDS[kind];
    const resident = document.getElementById('pub-file-' + kind);
    if (resident) { resident.click(); return; }
    const input = el('input', { type: 'file', accept: meta.accept, multiple: 'multiple', style: 'display:none' });
    document.body.appendChild(input);
    input.onchange = async () => {
      try {
        const files = await uploadFiles(input.files);
        const pub = pubOf(kind);
        pub.media = pub.media.concat(files);
        pub.step = 'form';
        renderPage();
      } catch (e) { toast(e.message); }
      input.remove();
    };
    input.click();
  }

  async function accountCheck(kind) {
    const pub = pubOf(kind);
    if (!pub.accountIds.length) return toast('先选账号');
    if (pub.accountIds.length > 10) return toast('一次最多体检 10 个账号（每个都要开浏览器）');
    modal('账号体检中…', el('div', { class: 'small' }, '逐个账号检查：登录状态 / 是否暂停 / 连败次数 / 素材是否存在。每个账号要开一次后台浏览器，可能要几十秒。'), [{ label: '知道了' }]);
    try {
      let draftId = pub.draftId;
      if (!draftId) {
        const draft = await rpc('drafts.save', {
          draft: {
            id: undefined,
            title: pub.title || (pub.media[0] ? pub.media[0].name : '未命名内容'),
            body: pub.body,
            tags: pub.tags,
            media: pub.media.map((m) => m.path),
          },
        });
        draftId = draft.id;
        pub.draftId = draftId;
      }
      const r = await rpc('publish.healthcheck', { draftId, accountIds: pub.accountIds.slice(), kind: 'pub-' + kind, checkProxy: true });
      const res = r.data || r;
      $('#modal').classList.add('hidden');
      showCheckResult(res);
    } catch (e) {
      $('#modal').classList.add('hidden');
      toast(e.message || String(e));
    }
  }
  function showCheckResult(res) {
    state.lastCheck = { at: new Date().toISOString(), draftId: res.draft && res.draft.id, accountIds: (res.rows || []).map((x) => x.accountId), result: res };
    const t = res.totals || {};
    const sec = (title, items, cls) => (items && items.length)
      ? el('div', { style: 'margin-top:8px' }, [el('div', { class: 'small', style: 'font-weight:600' }, title)].concat(items.map((x) => el('div', { class: 'small' + (cls ? ' ' + cls : '') }, '· ' + x))))
      : null;
    const head = el('div', {}, [
      el('div', {}, res.ok ? ('可以发：' + t.ready + ' 个账号准备好了') : ('先别急着发：' + (t.blocked || 0) + ' 个账号会被拦下')),
      el('div', { class: 'small', style: 'margin-top:4px' }, '内容：' + ((res.draft && res.draft.title) || '（无标题）') + ' · 素材 ' + (((res.draft && res.draft.files) || []).length) + ' 个 · 用时 ' + Math.round((res.ms || 0) / 100) / 10 + ' 秒'),
      sec('内容问题（必须改）', res.draftBlockers, 'delta down'),
      sec('内容提醒', res.draftWarnings),
    ]);
    const rows = (res.rows || []).map((x) => el('div', { class: 'tpl-row', style: 'align-items:flex-start' }, [
      el('div', { class: 'tpl-name' }, x.name),
      el('span', { class: 'tag ' + (x.ok ? 'tag-green' : 'tag-red') }, x.ok ? (x.warnings.length ? '可发·有提醒' : '可发') : '会被拦'),
      el('div', { style: 'flex:1;min-width:0' }, [
        x.blockers.length ? el('div', { class: 'small delta down' }, x.blockers.join('；')) : null,
        x.warnings.length ? el('div', { class: 'small' }, x.warnings.join('；')) : null,
        x.login ? el('div', { class: 'small', style: 'color:#8d938f' }, (x.login.ok ? '登录有效' : '未登录') + (x.login.url ? ' · ' + x.login.url : '')) : null,
        (!x.login || !x.login.ok) ? el('button', { class: 'btn btn-sm', style: 'margin-top:6px', onclick: function () {
          const acc = (state.accounts || []).filter((a) => a.id === x.accountId)[0] || { id: x.accountId, name: x.name, platform: x.platform || '' };
          loginWindowFor(acc);
        } }, '去登录') : null,
      ]),
    ]));
    modal('账号体检结果', el('div', {}, [head, el('div', { class: 'tpl-list', style: 'margin-top:10px' }, rows)]), [
      { label: '关闭' },
      { label: '去发布', primary: true, onClick: () => { $('#modal').classList.add('hidden'); renderPage(); } },
    ]);
  }
  // 某平台/类型的推荐发布时段（后端纯本地计算）
  async function loadScheduleAdvice(platform, kind) {
    if (!state.scheduleLearn) await loadScheduleLearn();
    const r = await rpc('schedule.suggest', { platform, kind }).catch(() => null);
    state.scheduleAdvice = r || null;
    return r;
  }

  // 发布页「定时」下面的建议时段按钮
  // 改某个平台的偏好时段（逗号分隔的小时，例如 8,12,18,21）
  async function loadScheduleLearn() {
    try { state.scheduleLearn = await rpc('schedule.learn.get'); } catch (e) { state.scheduleLearn = { minSamples: 6 }; }
  }
  function editScheduleSlots(platform) {
    const cur = state.scheduleAdvice || {};
    const now = (cur.custom ? (cur.slots || []).map((s) => Number(String(s.hhmm).slice(0, 2))) : null);
    const input = el('input', { class: 'input', placeholder: '例如 8,12,18,21（留空恢复默认）', value: now ? now.join(',') : '' });
    const learnInput = el('input', { class: 'input', type: 'number', min: '2', max: '100', style: 'margin-top:6px', value: String((state.scheduleLearn && state.scheduleLearn.minSamples) || 6) });
    modal('修改发布时段（' + platform + '）', el('div', {}, [
      el('div', { class: 'small', style: 'margin-bottom:8px;color:#8d938f' }, '只填小时（0-23），逗号分隔；改完立刻生效，建议按钮会按你的时段来。'),
      input,
      el('div', { class: 'small', style: 'margin:10px 0 0;color:#8d938f' }, '时段学习：每段至少几次成功/失败才算数（默认 6，按平台分别统计）'),
      learnInput,
    ]), [
      { label: '取消' },
      { label: '保存', primary: true, onClick: async () => {
        const slots = String(input.value || '').split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean);
        try {
          await rpc('schedule.slots.set', { platform, slots });
          await rpc('schedule.learn.set', { minSamples: Number(learnInput.value) || 6 });
          state.scheduleLearn = { minSamples: Number(learnInput.value) || 6 };
          state.scheduleAdvice = null;
          $('#modal').classList.add('hidden');
          toast(slots.length ? '已保存 ' + slots.length + ' 个时段' : '已恢复默认时段');
          await loadScheduleAdvice(platform, (state.active || '').replace('pub-', '') || 'video');
          renderPage();
        } catch (e) { toast('保存失败：' + e.message); }
      } },
    ]);
  }
  function platformChips(pub) {
    const PLAT = { demo: "本地演练", xhs: "小红书", douyin: "抖音", gzh: "公众号" };
    const pool = (state.accounts || []).filter((a) => !state.accHealth || readyAccount(a.id));
    if (!pool.length) return el("div", { class: "plat-chips" });
    const byPlat = {};
    pool.forEach((a) => { const k = a.platform || "unknown"; (byPlat[k] = byPlat[k] || []).push(a.id); });
    const cur = pub.accountIds || [];
    return el("div", { class: "plat-chips" }, [
      el("div", { class: "small", style: "margin-bottom:6px;color:#8d938f" }, "按平台勾选（只算可发账号）"),
      el("div", {}, Object.keys(byPlat).map((k) => {
        const ids = byPlat[k];
        const on = ids.every((id) => cur.indexOf(id) >= 0);
        return el("button", {
          class: "chip" + (on ? " on" : ""),
          title: on ? "再点取消该平台全部" : "勾选该平台全部可发账号",
          onclick: () => {
            if (on) pub.accountIds = cur.filter((id) => ids.indexOf(id) < 0);
            else pub.accountIds = Array.from(new Set(cur.concat(ids)));
            renderPage();
          },
        }, (PLAT[k] || k) + " · " + ids.length);
      })),
    ]);
  }
  function scheduleChips(pub) {
    const adv = state.scheduleAdvice;
    if (!adv || !adv.slots || !adv.slots.length) return el('div', { class: 'sch-chips' });
    const box = el('div', { class: 'sch-chips' }, adv.slots.map((s) => el('button', {
      class: 'chip',
      title: s.label + '（' + (adv.platform || '') + '）',
      onclick: () => { pub.scheduledAt = s.at; renderPage(); toast('定时设为 ' + s.hhmm); },
    }, s.hhmm + ' ' + s.label)));
    const edit = el('button', { class: 'btn btn-sm', style: 'margin-left:6px', onclick: () => editScheduleSlots(adv.platform || 'xhs') }, '改时段');
    const bestTxt = (adv.best && adv.best.length) ? ('建议：' + adv.best.map((b) => b.hhmm).join(' / ') + '（' + (adv.platform || '') + '）') : '建议时段按平台经验给，仅作参考';
    const note = el('div', { class: 'sch-note', style: 'margin-top:6px' + (adv.learnWeak ? ';color:#c0392b' : ''), title: adv.learnNote || '' }, adv.learned ? ('✓ ' + (adv.learnNote || '已按实测调整') + (!adv.learnWeak && adv.avoid && adv.avoid.length ? '；' + adv.avoid[0].label + ' ' + adv.avoid[0].rate + '% 建议避开' : '')) : bestTxt);
    return el('div', {}, [el('div', { style: 'display:flex;align-items:center;flex-wrap:wrap' }, [box, edit]), note]);
  }

  // 提交前查同一账号是否已有临近排期
  async function checkTimeConflicts(at, accountIds) {
    if (!at || !accountIds || !accountIds.length) return { conflicts: 0, items: [] };
    return rpc('schedule.conflicts', { accountIds, at, gapMinutes: 30 }).catch(() => ({ conflicts: 0, items: [] }));
  }
  async function precheckNow(kind) {
    const pub = pubOf(kind);
    if (!pub.media.length) return toast('先选择文件');
    if (!pub.accountIds.length) return toast('先选一个账号');
    const acc = state.accounts.find((a) => a.id === pub.accountIds[0]);
    toast('预检中：会开一个后台浏览器走一遍流程，但不会点发布…');
    try {
      const draft = await rpc('drafts.save', {
        draft: {
          id: pub.draftId || undefined,
          title: pub.title || (pub.media[0] ? pub.media[0].name : '未命名内容'),
          body: pub.body,
          tags: pub.tags,
          media: pub.media.map((m) => m.path),
        },
      });
      pub.draftId = draft.id;
      const r = await rpc('publish.precheck', { draftId: draft.id, accountId: pub.accountIds[0] });
      const res = r.data || r;
      const ck = res.checks || {};
      const rows = [
        el('div', {}, res.ok ? '流程走通了：登录有效 → 打开页面 → 传素材 → 填标题正文 → 停在发布按钮前。' : ('没走通：' + (res.message || ''))),
        el('div', { class: 'small', style: 'margin-top:8px' }, '账号：' + (acc ? acc.name : '') + ' · 素材 ' + (ck.files || 0) + ' 个 · 表单字段 ' + (ck.fieldCount || 0) + ' 个'),
        el('div', { class: 'small' }, '标题填进去了：' + (ck.titleTyped ? '是' : '否') + ' · 正文填进去了：' + (ck.bodyTyped ? '是' : '否')),
        el('div', { class: 'small', style: 'margin-top:6px;color:#8d938f' }, '这只是预检：平台那边什么都没发。确认没问题再点「立即发布」。'),
      ];
      const foot = [{ label: '关闭' }];
      if (res.diag) foot.unshift({ label: '打开预检截图', onClick: () => rpc('shell.openPath', { path: res.diag }).catch((e) => toast(e.message)) });
      modal('发布预检结果', el('div', {}, rows), foot);
    } catch (e) { toast(e.message); }
  }

function openMultipost(kind) {
  const key = String(kind || '').indexOf('pub-') === 0 ? kind : ('pub-' + (kind || 'video'));
  const pubKind = key.replace('pub-', '');
  const pub = state.pub[key];
  if (!pub) return;
  if (!(pub.media || []).length) return toast('先加素材再分发');
  const accounts = (state.accounts || []).filter(a=>canDistribute(a)&&pub.accountIds.includes(a.id));
    if(!accounts.length||accounts.length!==pub.accountIds.length)return toast('请选择已登录且可分发的账号');
  const platNames = { demo: '本地演练', xhs: '小红书', douyin: '抖音', gzh: '公众号' };
  const ready = (a) => (!a.pauseUntil || Date.parse(a.pauseUntil) <= Date.now()) && !(a.health && a.health.ok === false);
  const byPlat = {};
  accounts.forEach((a) => { const k = a.platform || 'unknown'; (byPlat[k] = byPlat[k] || []).push(a); });
  const picked = {};
  const overrides = {};
  Object.keys(byPlat).forEach((k) => { picked[k] = byPlat[k].some(ready); });
  const body = el('div', {}, [
    el('div', { class: 'small', style: 'margin-bottom:8px;color:#5c6360' }, '一套内容一次分发到多个平台；每个平台可单独改标题（留空=沿用原文）。'),
    el('div', {}, Object.keys(byPlat).map((k) => {
      const list = byPlat[k];
      const okCount = list.filter(ready).length;
      return el('div', { class: 'row', style: 'display:flex;align-items:center;gap:8px;padding:6px 0' }, [
        el('input', { type: 'checkbox', checked: okCount > 0, onchange: (e) => { picked[k] = e.target.checked; } }),
        el('span', { style: 'flex:1' }, (platNames[k] || k) + '（可发 ' + okCount + ' / ' + list.length + '）'),
        el('input', { class: 'input', style: 'width:190px', placeholder: '标题覆盖（可空）', oninput: (e) => { (overrides[k] = overrides[k] || {}).title = e.target.value; } }),
      ]);
    })),
  ]);
  body.append(el('p',{},'小红书通用图文始终由本人在平台页确认。其他平台按本机自动提交设置执行。')); modal('一键分发到多平台', body, [
    { label: '取消' },
    { label: pub.scheduledAt?'确认排期':'立即分发', primary: true, onClick: async () => {
      document.getElementById('modal').classList.add('hidden');
      try {
        const d = await rpc('drafts.save', { id: pub.draftId || null, kind: pubKind, title: pub.title, body: pub.body, tags: pub.tags, media: pub.media });
        const platforms = Object.keys(picked).filter((k) => picked[k]);
        if (!platforms.length) return toast('至少选一个平台');
        const res = await rpc('publish.multipost', { draftId: d.id, accountIds:accounts.filter(a=>platforms.includes(a.platform)).map(a=>a.id), platforms, perPlatform: overrides, scheduledAt: pub.scheduledAt || null, runNow: true });
        pub.draftId = d.id;
        const made = (res.created || []).map((x) => x.platform + '×' + x.accounts).join('、') || '无';
        const skip = (res.skipped || []).map((x) => x.platform).join('、');
        await refresh();
        state.recordsTab='list';state.recordTarget={taskId:res.created?.[0]?.taskId,latest:true};
        openTab('records');
        const skList = (res.skipped || []);
        if (skList.length) {
          const okTxt = (res.created || []).map((x) => x.platform + '×' + x.accounts).join('、') || '无';
          const body2 = el('div', {}, [
            el('div', { class: 'field' }, [el('label', {}, '已分发平台'), el('div', {}, okTxt)]),
            el('div', { class: 'field' }, [el('label', {}, '跳过（未命中可发账号 / 素材不达标）'), el('div', {}, skList.map((x) => el('div', { class: 'small', style: 'color:#c0392b' }, x.platform + '：' + (x.reason || '跳过'))))]),
          ]);
          modal('分发结果', body2, [{ label: '去记录', primary: true, onClick: () => { openTab('records'); return true; } }, { label: '关闭' }]);
        }
        const skM = (res.skipped || []).filter((x) => String(x.reason || '').indexOf('素材校验') >= 0).length;
        toast('已分发：' + made + (skip ? '；跳过 ' + skip + (skM ? '（素材不达标 ' + skM + ' 个）' : '') : ''));
      } catch (err) { toast((err && err.message) || '分发失败'); }
      return true;
    } },
  ]);
}

  async function mediaPreflight(kind, silent) {
    const pub = pubOf(kind);
    const checkedMedia = pub.media;
    const changed = () => kind==='pub-image' && (pubOf(kind)!==pub || checkedMedia!==pub.media);
    const outdated = () => { toast('稿件或图片顺序已变化，请重新核对。'); return false; };
    const acc = (pub.accountIds || [])[0] || ((state.accounts || [])[0] || {}).id;
    if (!acc || !pub.media.length) return true;
    let d;
    try {
      d = await rpc('drafts.save', { draft: { kind: kindOfPub(kind), id: pub.draftId || undefined, title: pub.title || (pub.media[0] ? pub.media[0].name : '未命名内容'), body: pub.body, tags: pub.tags, media: pub.media.map((m) => m.path) } });
    } catch (e) {
      if (!silent) toast('草稿保存失败：' + e.message);
      return false;
    }
    try {
      if (changed()) return outdated();
      pub.draftId = d.id;
      const ck = await rpc('media.check', { draftId: d.id, accountId: acc });
      if (changed()) return outdated();
      state.mediaCheck = ck;
      if (ck.ok) { if (!silent && ck.warns && ck.warns.length) toast('素材校验通过（' + ck.warns.length + ' 条提醒）'); return true; }
      const ok = await confirmBox('素材校验没过', (ck.blockers || []).join('\n') + ((ck.warns && ck.warns.length) ? ('\n\n提醒：\n' + ck.warns.join('\n')) : '') + '\n\n继续发很可能被平台直接拒，确定还要发吗？');
      if (!ok && !silent) toast('已停下：先换素材（校验没过）');
      return ok;
    } catch (e) { if (!silent) toast('素材校验失败：' + e.message); return false; }
  }

  async function mediaCheckNow(kind) {
    const pub = pubOf(kind);
    const checkedMedia = pub.media;
    const changed = () => kind==='pub-image' && (pubOf(kind)!==pub || checkedMedia!==pub.media);
    const outdated = () => { toast('稿件或图片顺序已变化，请重新核对。'); return false; };
    if (!pub.media.length) return toast('先选素材');
    const acc = (pub.accountIds || [])[0];
    try {
      const d = await rpc('drafts.save', { draft: { kind: kindOfPub(kind), id: pub.draftId || undefined, title: pub.title || (pub.media[0] ? pub.media[0].name : '未命名内容'), body: pub.body, tags: pub.tags, media: pub.media.map((m) => m.path) } });
      if (changed()) return outdated();
      pub.draftId = d.id;
      const ck = await rpc('media.check', { draftId: d.id, accountId: acc });
      if (changed()) return outdated();
      state.mediaCheck = ck;
      const rows = [];
      rows.push(el('div', { class: 'small', style: 'margin-bottom:6px' }, '平台：' + ck.platform + '；上限 ' + ck.limit.videoMaxSec + ' 秒 / 视频 ' + ck.limit.videoMaxCount + ' 个 / 图片 ' + ck.limit.imgMaxCount + ' 张'));
      (ck.items || []).forEach((it) => rows.push(el('div', { class: 'hs-row' }, [el('span', { class: 'hs-name' }, it.name), el('span', { class: 'tag ' + (it.duration && it.duration > ck.limit.videoMaxSec ? 'tag-red' : 'tag-gray') }, it.duration ? (Math.round(it.duration) + ' 秒') : '非视频')])));
      (ck.blockers || []).forEach((b) => rows.push(el('div', { class: 'small', style: 'color:#c0392b;margin-top:6px' }, '✗ ' + b)));
      (ck.warns || []).forEach((w) => rows.push(el('div', { class: 'small', style: 'color:#b45309;margin-top:6px' }, '! ' + w)));
      if (!(ck.blockers || []).length) rows.push(el('div', { class: 'small', style: 'color:#3fae4a;margin-top:6px' }, '✓ 素材符合这个平台的上限'));
      modal('素材校验：' + (ck.ok ? '可发' : '会被拦'), el('div', {}, rows), [{ label: '知道了' }]);
    } catch (e) { toast('素材校验失败：' + e.message); }
  }

  /* harbor-receipts-v1 */
  const activeDraftSubmissions=new Set();
  async function submitPub(kind,runNow){
    if(activeDraftSubmissions.has(kind))return toast('本次请求正在处理中');
    activeDraftSubmissions.add(kind);
    try{return await submitDraftOnce(kind,runNow,accountDisplayLabel)}finally{activeDraftSubmissions.delete(kind)}
  }
  async function submitDraftOnce(kind, runNow, labelFor = a => a.name) {
    const pub = pubOf(kind);
    if (!pub.media.length) return toast('先选择文件');
    if (!pub.accountIds.length) return toast('至少选一个账号');
    // Freeze the target list before any asynchronous confirmation or preflight step.
    const targets=pub.accountIds.slice();
    const binding=()=>{
      const rows=pub.accountIds.map(id=>{
        const matches=state.accounts.filter(a=>a.id===id),a=matches[0];
        if(matches.length!==1 || !canDistribute(a) || a.identityMismatch || a.identityUnverified)return null;
        return [id,a.platform,a.name,a.platformUid,a.uid,a.uidPlatform,a.loginNickname,a.loginState];
      });
      return rows.includes(null) || new Set(pub.accountIds).size!==rows.length ? null : JSON.stringify(rows);
    };
    const before=binding();
    const targetChanged=()=>pub!==pubOf(kind)||!before||before!==binding();
    const warn=()=>toast('发布账号或身份有变化，已停止，请重新核对。');
    if(!before)return warn();
    const _accs = (state.accounts || []).filter((x) => pub.accountIds.indexOf(x.id) >= 0);
    const _okAccs = _accs.filter(canDistribute);
    if (_okAccs.length!==pub.accountIds.length)return toast('请重新选择可发布的账号');
    if (_accs.length && !_okAccs.length) {
      toast('选中的 ' + _accs.length + ' 个账号都还没登录：先到「账号空间」点「登录（打开窗口）」扫码，登录后再发');
      return;
    }
    let confirmationId, checkCurrent, created = false;
    if (kindOfPub(kind) !== 'image') {
      if(!(await confirmBox('核对图文分发', [pub.title||pub.media[0].name, _okAccs.map(a=>(PLATFORMS[a.platform]?.name||a.platform)+' · '+labelFor(a)).join('、'), pub.scheduledAt?pub.scheduledAt.replace('T',' '):'立即加入队列', !state.settings.autoClick||_okAccs.some(a=>a.platform==='xhs')?'需在平台页面手动确认发布。':'当前已开启自动提交，请确认稿件和账号。'].join('\n'),'继续检查并加入队列')))return;
      if (targetChanged()) return warn();
      return enqueue();
    }

    // 草稿 ID 可由预检生成。只比较可编辑字段和本次选择的账号，文件字节由后台核验。
    const request = () => ({
      draft: { kind:'image', title:pub.title || pub.media[0]?.name, body:pub.body, tags:pub.tags,
        media:pub.media.map(m=>m.path) },
      accountIds:pub.accountIds.slice(),
      scheduledAt:pub.scheduledAt ? new Date(pub.scheduledAt).toISOString() : null,
    });
    const selected = () => pub.accountIds.map(id=>state.accounts.find(a=>a.id===id));
    const snapshot = () => JSON.stringify([request(), pub.imageRevision, state.settings.autoClick, selected().map(a=>
      a && [a.id,a.name,a.platform,a.platformUid,a.uid,a.uidPlatform,a.loginNickname,a.loginState,a.identityMismatch,canDistribute(a)])]);
    const retry = '稿件、账号或提交设置可能已变更，请重新核对。';
    try {
      const initial = snapshot(), gallery=pub.media;
      const input = request();
      const preview = await rpc('tasks.previewImage', input);
      confirmationId = preview?.confirmationId;
      checkCurrent = () => {
        if (targetChanged() || pub.media!==gallery || initial!==snapshot() || !(new Date(preview.expiresAt).getTime()>Date.now())) throw Error(retry);
      };
      if (typeof confirmationId!=='string' || !confirmationId.trim() ||
          typeof preview.manualOnly!=='boolean' || preview.scheduledAt!==input.scheduledAt ||
          !Array.isArray(preview.accounts) || preview.accounts.length!==input.accountIds.length ||
          !selected().every((a,i)=>{
            const b = preview.accounts[i];
            return a && b && a.id===b.id && a.name===b.name && a.platform===b.platform;
          })) throw Error(retry);
      checkCurrent();
      const text = [
        input.draft.title + ' · ' + input.draft.media.length + ' 张图片',
        selected().map(a=>(PLATFORMS[a.platform]?.name||a.platform)+' · '+labelFor(a)).join('、'),
        preview.scheduledAt ? pub.scheduledAt.replace('T',' ') : '立即加入队列',
        preview.manualOnly ? '需在平台页面手动确认发布。' : '当前已开启自动提交，请确认稿件和账号。',
      ].join('\n');
      if (!await confirmBox('核对图文分发',text,'继续检查并加入队列')) return;
      checkCurrent();
      await enqueue();
    } catch (e) {
      toast(e.message?.includes('重新核对') ? e.message : '图文确认失败，请重新核对。');
    } finally {
      if (confirmationId && !created) {
        try { await rpc('tasks.cancelImagePreview',{confirmationId}); }
        catch { toast('未能撤销本次确认，请重新核对。'); }
      }
    }

    async function enqueue() {
      const current = () => {
        checkCurrent?.();
        if (!targetChanged()) return true;
        warn();
        return false;
      };
      if (!(await mediaPreflight(kind))) return;
      if (!current()) return;
      if (pub.scheduledAt) {
        const cf = await checkTimeConflicts(pub.scheduledAt, pub.accountIds);
        if (cf.conflicts > 0) {
          const names = Array.from(new Set(cf.items.map((x) => x.account))).join('、');
          const ok = await confirmBox('同一时段已有排期', '这些账号在 ' + (pub.scheduledAt.replace('T', ' ').slice(0, 16)) + ' 前后 30 分钟内已有待发任务：' + names + '（共 ' + cf.conflicts + ' 条）。\n\n继续会叠在同一个时间点，确定还要排吗？');
          if (!ok) return toast('已停下：换个时间或减少账号');
        }
      }
      if (!current()) return;
      if (typeof preflightContent === 'function') {
        const pass = await preflightContent(pub.title || (pub.media[0] && pub.media[0].name) || '', (pub.body || '') + ' ' + (pub.tags || ''));
        if (!pass) return toast('已停下：改完内容再发');
      }
      if (!current()) return;
      try {
        const draft = await rpc('drafts.save', {
          draft: {
            kind: kindOfPub(kind),
            id: pub.draftId || undefined,
            title: pub.title || (pub.media[0] ? pub.media[0].name : '未命名内容'),
            body: pub.body,
            tags: pub.tags,
            media: pub.media.map((m) => m.path),
          },
        });
        if (!current()) return;
        pub.draftId = draft.id;

        const lr = globalThis.__lastRisk;
        const riskBrief = lr
          ? { score: lr.score, count: (lr.hits || []).length, words: (lr.hits || []).slice(0, 8).map((h) => h.word) }
          : null;
        globalThis.__lastRisk = null;

        let precheckBrief = null;
        const lc = state.lastCheck;
        if (lc && lc.result && Date.now() - new Date(lc.at).getTime() < 30 * 60000) {
          const sameDraft = !lc.draftId || lc.draftId === pub.draftId;
          const sameAccs = (lc.accountIds || []).slice().sort().join() === pub.accountIds.slice().sort().join();
          if (sameDraft && sameAccs) {
            const res = lc.result;
            precheckBrief = {
              at: lc.at,
              ok: !!res.ok,
              blocked: (res.rows || []).filter((x) => !x.ok).map((x) => ({ accountId: x.accountId, name: x.name, reasons: x.blockers || [] })),
              warned: (res.rows || []).filter((x) => x.ok && (x.warnings || []).length).map((x) => ({ accountId: x.accountId, name: x.name, reasons: x.warnings || [] })),
            };
          }
        }
        if (!current()) return;
        const task = await rpc('tasks.create', {
          ...(checkCurrent ? { confirmationId, fromImagePreview:true } : {}),
          draftId: draft.id,
          risk: riskBrief,
          precheck: precheckBrief,
          accountIds: targets,
          scheduledAt: pub.scheduledAt ? new Date(pub.scheduledAt).toISOString() : null,
        });
        created = true;
        if (runNow && !pub.scheduledAt) await rpc('tasks.run', { id: task.id });
        toast(runNow ? '已进入发布队列' : '已加入队列，到点自动跑');
        await refresh();
        state.recordsTab='list';state.recordTarget={taskId:task.id,latest:true};
        openTab('records');
      } catch (e) {
        if (checkCurrent && !created) throw e;
        toast(e.message);
      }
    }
  }

  // ---------------- 页面：发布记录 ----------------
  function mediaFirst(d) {
    const m = d && d.media && d.media[0];
    if (!m) return '';
    const file=typeof m === 'string' ? m : (m.name || m.path || '');
    return String(file).split(/[\\/]/).pop().replace(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}-/i,'');
  }
  // 最近一次体检里「会被拦」的账号 id（30 分钟内、同一套内容才算）
  function showAccHealth() {
    const h = state.accHealth;
    if (!h) return toast('还没加载健康状态，稍后再试');
    const rows = h.items.map((x) => el('div', { class: 'hs-row' }, [
      el('span', { class: 'hs-name', style: 'max-width:220px' }, x.name + ' · ' + x.platform),
      el('span', { class: 'tag ' + (x.ready ? 'tag-green' : 'tag-red') }, x.ready ? '可发' : x.text),
    ]));
    modal('账号能不能发（可发 ' + h.ready + '/' + h.total + '）', el('div', { class: 'hs-bad', style: 'max-height:none' }, rows), [
      { label: '关闭' },
      { label: '刷新', onClick: async () => { await loadAccHealth(); $('#modal').classList.add('hidden'); showAccHealth(); } },
    ]);
  }

  async function loadAccHealth() {
    try {
      state.accHealth = await rpc('accounts.health', {});
    } catch (e) {
      state.accHealth = null;
    }
  }

  function readyAccount(id) {
    const h = state.accHealth;
    if (!h) return true;
    const row = h.items.find((x) => x.id === id);
    return row ? row.ready : true;
  }

  function healthStrip() {
    const h = state.accHealth;
    const head = el('div', { class: 'hs-head' }, [
      el('span', { class: 'hs-title' }, '账号健康'),
      h ? el('span', { class: 'tag ' + (h.ready === h.total ? 'tag-green' : 'tag-red') }, '可发 ' + h.ready + '/' + h.total) : null,
      el('span', { class: 'spacer', style: 'flex:1' }),
      el('label', { class: 'inline-check' }, [
        el('input', { type: 'checkbox', checked: state.pubOnlyReady ? 'checked' : null, onchange: (e) => { state.pubOnlyReady = e.target.checked; rpc('settings.set', { pubOnlyReady: e.target.checked }).catch(() => {}); renderPage(); } }),
        el('span', {}, '只看可发'),
      ]),
      el('button', { class: 'btn btn-sm', onclick: async () => { await loadAccHealth(); renderPage(); toast('已刷新账号健康'); } }, '刷新'),
    ].filter(Boolean));
    const bad = h ? h.items.filter((x) => !x.ready) : [];
    return el('div', { class: 'hs' }, [
      head,
      bad.length ? el('div', { class: 'hs-bad' }, bad.map((x) => el('div', { class: 'hs-row' }, [
        el('span', { class: 'hs-name' }, x.name),
        el('span', { class: 'tag tag-red' }, x.text),
      ]))) : el('div', { class: 'hs-ok' }, h ? '所有账号都可发' : '还没加载健康状态'),
    ]);
  }

  function blockedAccountIds(pub) {
    const lc = state.lastCheck;
    if (!lc || !lc.result) return [];
    if (Date.now() - new Date(lc.at).getTime() > 30 * 60000) return [];
    if (lc.draftId && pub && pub.draftId && lc.draftId !== pub.draftId) return [];
    return (lc.result.rows || []).filter((x) => !x.ok).map((x) => x.accountId);
  }

  function precheckTag(t) {
    const pc = t && t.precheck;
    if (!pc) return null;
    const blocked = (pc.blocked || []).length;
    if (!blocked && pc.ok) return null;
    return el('span', { class: 'tag ' + (blocked ? 'tag-red' : 'tag-gray'), title: '发布前账号体检' }, blocked ? ('体检拦 ' + blocked) : '体检有提醒');
  }
  function riskTag(t) {
    const r = t && t.risk;
    if (!r || !r.count) return null;
    return el('span', { class: 'tag ' + (r.score >= 60 ? 'tag-red' : 'tag-gray'), title: (r.words || []).join('、') }, '风险 ' + r.count);
  }

async function skipLogCard() {
  // 和复核队列共用同一个跳过清单组件（定义在 studio.js）
  if (window.skipCard) {
    return window.skipCard({
      title: '最近被跳过的分发',
      subtitle: '被挡掉、还没重新排的分发；按原因分组',
      includeClosed: true,
      trackNav: true,
      marginTop: 0,
      limit: 60,
      rerender: function () { renderPage(); },
    });
  }
  return el('div', { class: 'card' }, el('div', { class: 'small', style: 'padding:16px' }, '跳过清单组件未加载'));
}
  function recordKindOf(draft) {
    const k = (draft && draft.kind) || '';
    if (k === 'video' || k === 'pub-video') return '视频';
    if (k === 'article' || k === 'pub-article') return '文章';
    if (k === 'image' || k === 'pub-image') return '图片';
    const name = mediaFirst(draft);
    if (/\.(mp4|mov|avi|mkv|webm|flv|wmv)$/i.test(name)) return '视频';
    if (/\.(png|jpe?g|gif|webp)$/i.test(name)) return '图片';
    if (draft && draft.body && !name) return '文章';
    return '内容';
  }
  function recordsContext() {
    return {state,el,fmt,recordKindOf,mediaFirst,PLATFORMS,platIco,accountDisplayLabel,
      showGroupRecord,recordLabel,renderPage,toast};
  }

  function pageRecords(box) {
    if (state.recordsTab==='sync') {
      const slot=el('div',{class:'rv-log'},[
        el('button',{class:'btn btn-sm',onclick:()=>{state.recordsTab='list';renderPage()}},'返回发布记录'),
        el('h2',{},'同步记录')
      ]);
      box.append(slot);
      skipLogCard().then(card=>slot.append(card)).catch(()=>slot.append('读取同步记录失败'));
      return;
    }
    window.RecordPage.render(box,recordsContext());
  }

  function needsRetry(r){
    const t=r?.task,id=r?.result?.accountId;
    return !!(id&&t&&!t.articleEmbed&&!t.release&&t.retryableIds?.includes(id));
  }
  async function retryTask(r){
    if(!needsRetry(r))return toast('没有明确失败且可重试的账号');
    const name=(PLATFORMS[r.account?.platform]?.name||r.result.platform||'')+' · '+(r.account?.name||r.result.name||'');
    const msg='仅处理 '+name+' 的失败记录。请确认该账号未提交过此稿。'+(r.task.hbLocalDemo?'仅执行本机演练。':'重新填稿后仍需人工确认。');
    if(!await confirmBox('仅重试此账号',msg,'确认重试'))return;
    try{
      const res=await rpc('tasks.retry',{id:r.task.id,accountId:r.result.accountId});
      await refresh();renderPage();
      const row=res.run?.results?.[0];
      toast(row?name+' · '+recordLabel({task:res.run,result:row,state:row.state,account:r.account}):'已加入重试队列，请查看发布记录');
    }catch(e){toast(e.message||String(e))}
  }
  async function retrySelectedRecords() {
    const ids = state.recordsSel || [];
    if (!ids.length) return toast('先勾选要重试的记录');
    toast('批量重试 ' + ids.length + ' 条…');
    try {
      const res = await rpc('tasks.retryBatch', { ids });
      state.recordsSel = [];
      await refresh();
      renderPage();
      toast('批量重试完成：成功 ' + (res.doneCount || 0) + '，失败 ' + (res.failedCount || 0));
    } catch (e) {
      toast(e.message || String(e));
    }
  }
  function precheckDigest(pc) {
    const kids = [el('div', { class: 'small' }, '体检时间：' + (pc.at ? fmtTime(pc.at) : '—') + ' · 结论：' + (pc.ok ? '可发' : ('拦截 ' + ((pc.blocked || []).length) + ' 个账号')))];
    (pc.blocked || []).forEach((b) => {
      kids.push(el('div', { class: 'small', style: 'color:#ff4d4f' }, '· ' + b.name + '：' + (b.reasons || []).join('；')));
    });
    (pc.warned || []).forEach((w) => {
      kids.push(el('div', { class: 'small', style: 'color:#8d938f' }, '· ' + w.name + '（提醒）：' + (w.reasons || []).join('；')));
    });
    const first = (pc.blocked || [])[0];
    if (first) {
      kids.push(el('div', { style: 'margin-top:6px' }, el('button', {
        class: 'btn btn-sm',
        onclick: function () {
          const acc = (state.accounts || []).filter((a) => a.id === first.accountId)[0] || { id: first.accountId, name: first.name, platform: first.platform || '' };
          loginWindowFor(acc);
        },
      }, '去登录 ' + first.name)));
    }
    return el('div', {}, kids);
  }

  function recordLabel(row){
    if(row.task.release)return ReleaseUI.phases[row.task.release.phase]||'核对中';
    if(row.state==='review')return '平台审核中';
    if(row.state==='unknown')return row.result?.verify?.state==='online'?'已核实上线':'结果未知，待核实';
    if(row.state==='ok'&&(row.task.hbLocalDemo||row.result?.platform==='demo'))return '演练完成';
    if(row.state==='ok'&&row.result?.verify?.state==='online')return '已核实上线';
    if(row.result?.retriedBy&&['fail','paused'].includes(row.state))return '已发起重试';
    if(row.state==='manual'&&!row.task.articleEmbed)return '待人工核实';
    if(row.state==='ok'&&!row.task.articleEmbed&&!row.result?.platformVerified)return '成功提示待核实';
    if(row.result?.platformVerified&&row.state==='ok')return (PLATFORMS[row.account?.platform||row.result.platform]?.name||'平台')+'已发布';
    if((row.task.bjh||row.task.sohu||row.task.dual)&&row.state==='running')return '后台处理中';
    return ({waiting:'未开始',running:row.task.articleEmbed?'填稿中':'进行中',pending:'待执行',manual:'待人工',submitted:'已提交待核实',
      ok:row.task.articleEmbed?(row.result?.userVerified?'已核实上线':'历史成功记录'):'成功',interrupted:'中断待核对',fail:'失败',failed:'失败',cancelled:'已取消',skipped:'已跳过',paused:'已暂停'})[row.state]||row.state||'已记录';
  }
  function showGroupRecord(g) {
    const rows=g.rows.map(r=>{
      const a=r.account,task=r.task,row=r.result;
      const name=(g.owner?.caption||a?.name||'原账号不可用')+' · '+(PLATFORMS[a?.platform]?.name||row?.platform||a?.platform||'');
      const actions=[];
      if (!a || r.missing) return el('div',{class:'rf-note'},[
        el('strong',{},name+' · '+r.display.label),el('p',{},r.msg||'原记录未提供该账号的完整结果。请先核实，暂勿重发。')
      ]);
      if(task.release)return ReleaseUI.detail(task.release,{single:true});
      const later=row&&!r.ok&&state.tasks.find(t=>t.id!==task.id&&t.createdAt>task.createdAt&&task.title&&t.title===task.title&&t.results?.some(y=>y.accountId===row.accountId&&y.platform===row.platform&&y.platformVerified&&y.ok));
      if(later)return el('div',{class:'rf-note'},[el('strong',{},name+' · '+r.display.label),el('p',{},'同账号同标题在 '+fmt(later.createdAt)+' 已有平台核验成功记录。请核对两个版本，避免重复发布。'),el('small',{},'原始提示：'+(r.msg||'无'))]);
      if(needsRetry(r))actions.push(el('button',{class:'btn btn-sm',onclick:()=>retryTask(r)},'仅重试此账号'));
      if(row && !task.articleEmbed && !task.release && ['douyin','xhs'].includes(row.platform) &&
          (row.state==='ok' || (row.state==='unknown' && task.kind==='image')) && row.verify?.state!=='online'){
        actions.push(el('button',{class:'btn btn-sm',onclick:async e=>{
          const btn=e.currentTarget;
          if(btn.disabled)return;
          btn.disabled=true;btn.textContent='正在核对…';
          try{
            const report=await rpc('verify.review.act',{taskId:task.id,accountId:row.accountId,action:'recheck'});
            await refresh();renderPage();
            if(btn.isConnected && !$('#modal').classList.contains('hidden')){
              const current=window.RecordPage.pickRow(recordsContext(),r);
              if(current)showGroupRecord({...g,rows:[current]});
              else $('#modal').classList.add('hidden');
            }
            toast(report.result?.state==='online'?'已核实上线':report.result?.message||'仍待核实，请勿重复发布');
          }catch(err){toast(err.message)}
          finally{btn.disabled=false;btn.textContent='仅核对此账号'}
        }},'仅核对此账号'));
      }
      if(task.articleEmbed && row){
        const button=(label,fn)=>actions.push(el('button',{class:'btn btn-sm',onclick:async e=>{
          e.currentTarget.disabled=true;
          try{ await fn(); }catch(err){toast(err.message);}finally{e.target.disabled=false;}
        }},label));
        const update=async(status,question)=>{
          if(!window.confirm(question))return;
          await rpc('publish.articleResult',{taskId:task.id,accountId:row.accountId,attempt:row.attempt,state:status});
          $('#modal').classList.add('hidden');await refresh();renderPage();
        };
        if(['manual','interrupted','fail'].includes(row.state))button('我已提交',()=>update('submitted','确认已在该账号点击发布？平台审核结果仍需核实。'));
        if(task.bjh?.clicked&&window.dyWin?.batch?.review)button('查询百家号状态',async()=>{
         toast('正在后台读取作品管理');
         const info=await window.dyWin.batch.review(task.id);
         await refresh();
         toast(info.name+' · '+(info.matched?(info.status+' '+info.time):'近期列表无唯一匹配，请在平台核对'));
        });
        if(task.sohu?.clicked&&window.dyWin?.sohuBatch?.review)button('查询搜狐号状态',async()=>{
         toast('正在后台读取作品管理');
         const info=await window.dyWin.sohuBatch.review(task.id);
         await refresh();
         toast(info.name+' · '+(info.matched?(info.status+' '+info.time):'近期列表无唯一匹配，请在平台核对'));
        });
        if(task.dual?.clicked&&window.dyWin?.dualBatch?.review)button('查询平台状态',async()=>{
         toast('正在后台读取作品管理');
         const info=await window.dyWin.dualBatch.review(task.id);
         await refresh();
         toast(info.name+' · '+(info.matched?(info.status+' '+info.time):'近期列表无唯一匹配，请在平台核对'));
        });
        if(row.state==='submitted')button('已核实上线',()=>update('ok','确认已在平台看到这篇文章成功上线？'));
        if(!task.bjh?.clicked&&!task.sohu?.clicked&&!task.dual?.clicked&&['waiting','manual','fail','interrupted','skipped'].includes(row.state)&&a&&r.draft)button('继续填稿',async()=>{
          if(!useEmbed()||!window.dyWin.embed.publishArticle)return toast('请在桌面程序继续填稿');
          if(state.artPublishing||state.artStarting)return;
          if(!window.confirm('请先核对 '+name+' 的草稿与发布记录，确认尚未提交，再打开填稿。'))return;
          $('#modal').classList.add('hidden');
          state.artPublishing=true;
          state.artJob={taskId:task.id,accounts:[a],title:r.draft.title,body:r.draft.body,index:0};
          openArticleStage('继续填稿');await openCurrentArticle();
        });
        if(['waiting','manual','fail','interrupted'].includes(row.state))button('跳过',()=>update('skipped','确认跳过此账号？'));
      }
      return el('div',{class:'field'},[el('div',{},name+' · '+r.display.label+(row?.verify?.state==='online'?'':row?.verify?.message?' · '+row.verify.message:r.msg?' · '+r.msg:'')),...actions]);
    });
    const item=g.rows[0];
    const guide=item.display.key==='check' ? (item.task.release?.phase==='ready' ? item.display.note :
      '先在该账号的作品管理里查找同标题、同时间的内容，并查看审核中列表。未确认前暂勿重发。') : '';
    const heading=el('div',{class:'rv-detail'},[
      el('strong',{},item.title),
      el('div',{},[g.owner.caption,g.owner.site,item.stamp].join(' · ')),
      guide ? el('p',{},guide) : null
    ]);
    modal('发布详情',el('div',{},[heading,...rows]),[{label:'关闭'}]);
  }
  function showRecord(r) {
    const body = el('div', {}, [
      el('div', { class: 'field' }, [el('label', {}, '任务'), el('div', {}, (r.task && r.task.id) + ' · ' + (r.task && r.task.status))]),
      el('div', { class: 'field' }, [el('label', {}, '账号'), el('div', {}, r.account ? `${r.account.name}（${r.account.platform}）` : '—')]),
      el('div', { class: 'field' }, [el('label', {}, '结果'), el('div', {}, r.msg || '—')]),

      el('div', { class: 'field' }, [el('label', {}, '发布前风险提示'), (typeof riskDigest === 'function' ? riskDigest(r.task && r.task.risk) : el('div', { class: 'small' }, '—'))]),
      (r.task && r.task.precheck) ? el('div', { class: 'field' }, [el('label', {}, '发布前体检'), precheckDigest(r.task.precheck)]) : null,
  (typeof verifyBlock === 'function' && verifyBlock(r) ? el('div', { class: 'field' }, [verifyBlock(r)]) : null),
      r.diag ? el('div', { class: 'field' }, [
          el('label', {}, r.state === 'ok' ? '现场截图（成功时也留一份）' : '失败现场'),
          el('div', { class: 'small', style: 'color:#5c6360;word-break:break-all' }, r.diag),
          el('div', { style: 'margin-top:6px' }, [
            el('button', { class: 'btn btn-sm', onclick: () => rpc('shell.openPath', { path: r.diag }).catch((e) => toast(e.message)) }, '打开截图'),
            el('button', { class: 'btn btn-sm', style: 'margin-left:6px', onclick: () => rpc('shell.openPath', { path: String(r.diag).replace(/\.png$/, '.html') }).catch((e) => toast(e.message)) }, '打开现场 HTML'),
          ]),
        ]) : null,
        (r.tries && r.tries.length) ? el('div', { class: 'field' }, [
          el('label', {}, (r.tries.length > 1 ? '尝试记录（共 ' + r.tries.length + ' 次，含自动重试）' : '尝试记录（1 次，未重试）')),
          el('div', {}, r.tries.map((t2) => el('div', { class: 'small', style: 'color:#5c6360' },
            '第 ' + t2.attempt + ' 次 · ' + (t2.ok ? '成功' : (t2.mode || 'fail')) + ' · ' + (t2.message || '')))),
        ]) : null,
    ]);
    const acts = [{ label: '关闭' }];
    if (needsRetry(r)) {
      acts.unshift({ label: '重试失败的账号', primary: true, onClick: () => retryTask(r, true) });
      // Each retry needs its own account and explicit confirmation.
    }
    modal('发布详情', body, acts);
  }

  // ---------------- 页面：草稿箱 ----------------
  function confirmBox(title,text,action='确定'){
    return new Promise(resolve=>{
      const message=el('div',{class:'ux-confirm'},text);
      let done=false;
      function finish(ok){
        if(done)return;
        done=true;
        watcher.disconnect();
        resolve(ok);
      }
      const watcher=new MutationObserver(()=>{
        if(dialogBox.classList.contains('hidden')||!message.isConnected)finish(false);
      });
      modal(title,message,[{label:'取消',onClick:()=>finish(false)},{label:action,primary:true,onClick:()=>finish(true)}]);
      watcher.observe(dialogBox,{attributes:true,attributeFilter:['class'],childList:true,subtree:true});
      $('#modalFoot button').focus();
    });
  }
  async function removeDraftsSelected() {
    const ids = (state.draftSel || []).slice();
    if (!ids.length) return toast('先勾选要删的内容');
    const ok = await confirmBox('删除内容', '要删除这 ' + ids.length + ' 条内容吗？素材文件不会跟着删。');
    if (!ok) return;
    let done = 0;
    for (const id of ids) {
      try { await rpc('drafts.remove', { id }); done++; } catch (e) { /* 跳过 */ }
    }
    state.draftSel = [];
    await refresh();
    toast('已删除 '+done+' 条内容'+(done<ids.length?'，另有 '+(ids.length-done)+' 条删除失败':''));
    renderPage();
  }
  function draftCard(d) {
    const media = d.media || [];
    const raw0 = media[0];
    // media 里可能是字符串路径，也可能是 {path,name,size} 对象
    const first = typeof raw0 === 'string' ? raw0 : ((raw0 && (raw0.path || raw0.file || raw0.name)) || '');
    const base = first ? String(first).split(/[\\/]/).pop() : '';
    const isVideo = d.kind==='video'||/\.(mp4|mov|avi|mkv|webm|flv|wmv|m4v)$/i.test(first);
    const ph = () => el('div', { class: 'dk-thumb dk-ph' }, isVideo?'视频':d.kind==='article'?'文章':'图文');
    let thumb;
    if (!base) thumb = ph();
    else if (isVideo) {
      thumb = el('video', {
        class: 'dk-thumb',
        src: '/api/uploads/' + encodeURIComponent(base) + '#t=0.3',
        muted: 'muted',
        preload: 'metadata',
        onerror: (e) => { const n = e.target; if (n.parentNode) n.parentNode.replaceChild(ph(), n); },
      });
    } else {
      thumb = el('img', {
        class: 'dk-thumb',
        src: '/api/uploads/' + encodeURIComponent(base),
        alt: '',
        onerror: (e) => { const n = e.target; if (n.parentNode) n.parentNode.replaceChild(ph(), n); },
      });
    }
    const picked = (state.draftSel || []).indexOf(d.id) >= 0;
    return el('div', { class: 'dk-card' + (picked ? ' on' : ''), 'data-id': d.id }, [
      el('div', { class: 'dk-cover' }, [
        thumb,
        el('label', { class: 'dk-pick' }, el('input', {
          type: 'checkbox',
          checked: picked,'aria-label':'选择草稿 '+(d.title||'未命名'),
          onchange: (e) => {
            const sel = (state.draftSel || []).filter((x) => x !== d.id);
            if (e.target.checked) sel.push(d.id);
            state.draftSel = sel;
            renderPage();
          },
        })),
        el('span', { class: 'dk-kind' }, isVideo?'视频':d.kind==='article'?'文章':'图文'),
      ]),
      el('div', { class: 'dk-body' }, [
        el('div', { class: 'dk-title', title: d.title || '未命名' }, d.title || '未命名草稿'),
        el('div', { class: 'dk-meta' }, [
          el('span', {}, media.length + ' 个素材'),
          el('span', { class: 'dot' }, '·'),
          el('span', {}, fmt(d.updatedAt) || '—'),
        ]),
        el('div', { class: 'dk-acts' }, [
          el('button', { class: 'btn btn-sm btn-primary', onclick: () => useDraft(d) }, '继续编辑'),
          el('button', { class: 'btn btn-sm', onclick: () => dupDraft(d) }, '复制'),
          el('button', { class: 'btn btn-sm', onclick: () => removeDraft(d) }, '删除'),
        ]),
      ]),
    ]);
  }

  async function dupDraft(d) {
    try {
      await rpc('drafts.save', { kind:d.kind,cover:d.cover,title: (d.title || '未命名') + ' 副本', body: d.body || '', tags: d.tags || [], media: d.media || [] });
      await refresh();
      toast('已复制一份草稿');
    } catch (e) { toast(e.message); }
  }

  function pageDrafts(box) {
    const search=el('input',{class:'input',type:'search',placeholder:'搜标题','aria-label':'搜索草稿标题',value:state.draftKw||'',oninput:()=>{state.draftKw=search.value;draw()}});
    const summary=el('div',{class:'sub'});
    const area=el('div',{});
    const count=el('span',{class:'small',id:'draftSelCount','aria-live':'polite'});
    const remove=el('button',{class:'btn btn-danger btn-sm',onclick:removeDraftsSelected},'删除选中');
    const all=el('input',{type:'checkbox',id:'draftSelAll',onchange:()=>{
      state.draftSel=all.checked?visible.map(d=>d.id):[];draw();
    }});
    let visible=[];
    function draw(){
      const kw=search.value.trim().toLowerCase();
      visible=state.drafts.filter(d=>!kw||(d.title||'').toLowerCase().includes(kw));
      const ids=new Set(visible.map(d=>d.id));
      state.draftSel=(state.draftSel||[]).filter(id=>ids.has(id));
      const n=state.draftSel.length;
      all.disabled=!visible.length;
      all.checked=!!n&&n===visible.length;
      all.indeterminate=!!n&&n<visible.length;
      count.textContent='已选 '+n+' 条';
      remove.disabled=!n;
      summary.textContent=kw?'匹配 '+visible.length+' / '+state.drafts.length+' 条':'共 '+visible.length+' 条草稿';
      if(visible.length)area.replaceChildren(el('div',{class:'dk-grid'},visible.map(draftCard)));
      else area.replaceChildren(el('div',{class:'ux-empty'},kw?[
        el('strong',{},'没有匹配的草稿'),el('button',{class:'ux-link',onclick:()=>{state.draftKw=search.value='';draw();search.focus()}},'清空搜索')
      ]:[
        glyph('FilePenLine',28),el('strong',{},'还没有草稿'),
        el('p',{},'在发布页暂存后，可以回到这里继续编辑。'),
        el('div',{class:'ux-empty-actions'},[['文章','pub-article'],['图文','pub-image'],['视频','pub-video']].map(([name,k])=>
          el('button',{class:'btn',onclick:()=>openTab(k)},name==='文章'?'写文章':'发'+name)))
      ]));
    }
    box.appendChild(el('div',{class:'page'},[
      el('div',{class:'page-head'},[
        el('div',{},[el('h2',{},'草稿箱'),summary]),el('div',{class:'spacer'}),
        el('div',{class:'page-acts'},[search,el('label',{class:'check'},[all,'全选当前结果']),count,remove])
      ]),area
    ]));
    draw();
    if(typeof templateCard==='function')box.appendChild(templateCard());
  }

  async function useDraft(d) {
    const kind=d.kind==='article'?'pub-article':d.kind==='video'||(d.media||[]).some(m=>/\.(mp4|mov|avi|mkv|webm|wmv|flv|m4v)$/i.test(mediaEntry(m)?.path||''))?'pub-video':'pub-image';
    const current=state.pub[kind];
    if (kind!=='pub-article' && d.id && current?.draftId===d.id && !current.replacement) {
      // Continue editing this draft without resetting local choices or undo.
      state.draftForm=null;
      return openTab(kind);
    }
    if (!await confirmEditorSwitch(kind)) return;
    state.draftForm={...d,media:d.media||[]};
    openTab(kind);
  }
  async function removeDraft(d) {
    if(!await confirmBox('删除这条草稿？','「'+(d.title||'未命名草稿')+'」将从草稿箱删除。素材文件会保留。','删除草稿'))return;
    try { await rpc('drafts.remove', { id: d.id }); await refresh(); toast('已删除'); } catch (e) { toast(e.message); }
  }

  // ---------------- 页面：发布日历（实现见 studio.js pageCalendarV2，此处不再重复） ----------------
  // 旧版 app.js 日历已移除：注册表 calendar 指向 pageCalendarV2（studio.js），避免两份实现打架。


  // ---------------- 页面：账号数据 ----------------
  function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  const p = (x) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function fmtNum(n) {
    if (n === null || n === undefined || n === '') return '—';
    if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return String(n);
  }

  async function refreshStats(accountId) {
    try {
      toast(accountId ? '正在抓取账号数据…' : '正在抓取全部账号…');
      const ids = accountId ? [accountId] : state.accounts.map((a) => a.id);
      let ok = 0;
      for (const id of ids) {
        try { await rpc('stats.fetch', { id }); ok++; } catch (e) { toast(e.message); }
      }
      await refresh();
      if (ok) toast('已更新 ' + ok + ' 个账号');
    } catch (e) { toast(e.message); }
  }

  function realLoggedIn(a) {
    return inPanelList(a);
  }
  async function purgeUnfinished() {
    const bad = (state.accounts || []).filter((a) => a.platform !== 'demo' && !realLoggedIn(a));
    if (!bad.length) { toast('没有未完成的登录'); return; }
    modal('清理未完成登录', el('div', {}, '将删除 ' + bad.length + ' 个还没登录成功的占位账号。已登录的真名不会动。'), [
      { label: '取消' },
      { label: '删除这些占位号', primary: true, onClick: async () => {
        try {
          for (const a of bad) {
            if (useEmbed()) await window.dyWin.embed.destroy(a.id);
            await rpc('accounts.remove', { id: a.id });
          }
          await refresh();
          toast('已清理 ' + bad.length + ' 个未完成登录');
        } catch (e) { toast((e && e.message) || String(e)); return true; }
        return false;
      } },
    ]);
  }
  function pageAccData(box) {
    const pending=state.pendingLogins||[];
    const rows = [...pending,...(state.accounts || []).filter(realLoggedIn)];
    const expired = rows.filter(a=>a.loginRequired).length;
    const table = rows.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
      el('thead', {}, el('tr', {}, ['头像', '昵称', '平台', '状态', '操作'].map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.map((a) => {
        const plat = PLATFORMS[a.platform] || { name: a.platform, color: '#688' };
        return el('tr', {}, [
          el('td', {}, el('div', { class: 'acc-avatar' + (PLATFORM_LOGOS[a.platform] ? ' has-logo' : ''), style: PLATFORM_LOGOS[a.platform] ? null : ('background:' + plat.color + '1a;color:' + plat.color) }, accountMark(a))),
          el('td', {}, a.name),
          el('td', {}, plat.name),
          el('td', {}, a.identityMismatch?'登录不一致':pending.includes(a)?'待核对':a.loginRequired?'需登录':'已登录'),
          el('td', {}, el('div', { style: 'display:flex;gap:6px' }, [
            pending.includes(a)||a.loginRequired?el('button',{class:'btn btn-sm',onclick:()=>login(a).catch(e=>toast(e.message))},'重新登录'):
            el('button', { class: 'btn btn-sm', onclick: () => { state.panelSel = a.id; state.openAccountTabs=[...new Set([...(state.openAccountTabs||[]),a.id])]; openTab('panel'); } }, '打开'),
            el('button', { class: 'btn btn-sm', onclick: () => removeAccount(a) }, '删除'),
          ])),
        ]);
      })),
    ])) : el('div', { class: 'empty-simple' }, [
      el('div', { class: 'es-icon' }, '◎'),
      el('div', {}, '还没有登录成功的账号'),
    ]);

    box.appendChild(el('div', { class: 'page' }, [
      el('div', { class: 'page-head' }, [
        el('div', {}, [el('h2', {}, '账号管理'), el('div', { class: 'sub' }, '已登录 '+(rows.length-pending.length-expired)+' 个'+(expired?' · 需登录 '+expired+' 个':'')+' · 待核对 '+pending.length+' 个')]),
        el('div', { class: 'spacer' }),
        el('button', { class: 'btn', onclick: openAddAccount }, '添加账号'),
      ]),
      el('div', { class: 'card' }, table),
    ]));
  }

  // ---------------- 页面：评论私信 ----------------
  function replyModal(account, row, kind) {
    const isDm = kind === 'dm';
    if(isDm&&(!row.messageKey||row.replyState!=='ready'))return toast(row.replyHint||'请先重新读取私信，并在原会话核实。');
    let sending=false;
    const ta = el('textarea', { class: 'textarea', rows: '3', placeholder: isDm ? '回复内容' : '回复内容' });
    const info = el('div', { style: 'color:#8d938f;font-size:12px;margin-bottom:8px' },
      account.name + ' · ' + (isDm ? '回复私信给 ' : '回复给 ') + (row.author || '对方') + '：' + (row.text || ''));
    modal(isDm ? '回复私信' : '回复评论', el('div', {}, [info, ta]), [
      { label: '取消' },
      {
        label: '发送回复', primary: true,
        onClick: async () => {
          const text = ta.value.trim();
          if (!text) { toast('回复内容不能为空'); return true; }
          if(sending)return true;
          if(isDm&&(!row.messageKey||row.replyState!=='ready'||!state.accounts.some(a=>a.id===account.id&&a.loginState==='ok'&&!a.identityMismatch))){
            toast('账号或私信已变化，请重新读取。');return;
          }
          sending=true;
          try {
            const r = await rpc(isDm ? 'dm.reply' : 'comments.reply', { id: account.id, match: row.text, text,
              author:row.author,confirm:true,...(isDm?{messageKey:row.messageKey}:{}) });
            if(isDm){
              row.replyState=r?.verified===true?'verified':'pending';
              row.replyHint=r?.verified===true?'已发送':(r?.message||'结果待核实，请在原会话查看。');
              toast(row.replyHint);
            }else toast(r?.verified===true?'已发送':r?.message||'请到原评论核对结果。');
            // 回完先把那条闪一下（refresh 走后台，不阻塞），确认回的是对的那条
            if (typeof window.focusComment === 'function') {
              window.focusComment(account.id, row.author, row.text, isDm ? 'dm' : 'comment');
            }
            refresh().catch(function () {});
          } catch (err) {
            toast(describeErr(err));
            if(isDm){row.replyState='unavailable';row.replyHint='请重新读取并核对';refresh().catch(()=>{});return;}
            sending=false;return true;
          }
        },
      },
    ]);
  }

  async function fetchList(accountId, kind) {
    try {
      toast(kind === 'dm' ? '正在抓取私信…' : '正在抓取评论…');
      const r = await rpc(kind === 'dm' ? 'dm.fetch' : 'comments.fetch', { id: accountId, limit: 50 });
      await refresh();
      toast(r && r.count ? '抓到 ' + r.count + ' 条' : '当前页面上没找到内容（可能没登录或页面改版）');
    } catch (e) { toast(describeErr(e)); }
  }

  function pageComments(box) {
    const kind = state.cmtTab || 'comment';
    const accs = state.accounts;
    const cur = accs.find((a) => a.id === state.commentAcc) || accs[0] || null;
    const kw = (state.commentFilter || '').trim();
    const shown = accs;
    const filterComments=()=>{
      const term=(state.commentFilter||'').trim().toLowerCase();
      let n=0;
      left.querySelectorAll('.cmt-acc').forEach((item,i)=>{
        const a=shown[i];
        item.hidden=![a.name,PLATFORMS[a.platform]?.name].join(' ').toLowerCase().includes(term);
        if(!item.hidden)n++;
      });
      left.querySelector('.ux-none').hidden=!!n||!shown.length;
    };
    const list = cur ? (kind === 'dm' ? cur.dms || [] : cur.comments || []) : [];

    const left = el('div', { class: 'cmt-left' }, [
      el('input', { class: 'input cmt-search', placeholder:'搜索账号或平台',type:'search','aria-label':'搜索账号或平台',value:state.commentFilter||'',oninput:e=>{state.commentFilter=e.target.value;filterComments()} }),
      shown.length ? el('div', { class: 'cmt-accs' }, shown.map((a) => el('div', {
        class: 'cmt-acc' + (cur && cur.id === a.id ? ' on' : ''),
        onclick: () => { state.commentAcc = a.id; renderPage(); },
      }, [
        el('div', { class: 'acc-avatar sm' }, (a.name || '?').slice(0, 1)),
        el('div', { class: 'cmt-acc-name' }, a.name),
        el('div', { class: 'tag tag-gray' }, (PLATFORMS[a.platform] || { name: a.platform }).name),
      ]))) : el('div', { class: 'empty-simple' }, [el('div', { class: 'es-icon' }, '✉'), el('div', {}, '暂无账号～')]),
    ]);

    left.append(el('div',{class:'ux-none'},'没有匹配的账号'));
    filterComments();
    const cols = kind === 'dm' ? ['对方', '私信内容', '时间', '操作'] : ['作者', '评论内容', '时间', '操作'];
    const right = el('div', { class: 'cmt-right' }, [
      el('div', { class: 'cmt-head' }, [
        el('div', { class: 'segmented' }, [
          el('button', { class: kind === 'comment' ? 'on' : '', onclick: () => { openTab('comments'); } }, '评论'),
          el('button', { class: kind === 'dm' ? 'on' : '', onclick: () => { openTab('dm'); } }, '私信'),
        ]),
        el('div', { class: 'spacer' }),
        cur ? (function () { var __ok = cur.loginState === 'ok'; var __lbl = kind === 'dm' ? '抓取私信' : '抓取评论'; return el('button', { class: 'btn btn-sm' + (__ok ? '' : ' is-off'), 'aria-disabled': __ok ? null : 'true', title: __ok ? '' : '这个账号还没登录，先在「账号空间」点「登录（打开窗口）」扫码', onclick: function () { if (__ok) return fetchList(cur.id, kind); toast('先登录：账号空间 › 登录（打开窗口）'); } }, __lbl + (__ok ? '' : '（先登录）')); })() : null,
        cur ? el('button', { class: 'btn btn-sm', onclick: () => startLive(cur.id) }, '启动会话') : null,
      ]),
      list.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
        el('thead', {}, el('tr', {}, cols.map((h) => el('th', {}, h)))),
        el('tbody', {}, list.map((r) => el('tr', { 'data-cmt': (r.author || '') + '|' + String(r.text || '').slice(0, 24) }, [
          el('td', {}, r.author || '—'),
          el('td', {}, r.text || '—'),
          el('td', { style: 'color:#8d938f' }, r.time || '—'),
          el('td', {}, kind==='dm'&&(!r.messageKey||r.replyState!=='ready')
            ?el('span',{class:'small',title:r.replyHint||''},r.replyState==='verified'?'已发送':r.replyState==='pending'?'待核实':r.replyHint||'请重新读取')
            :el('button', { class: 'btn btn-sm', onclick: () => replyModal(cur, r, kind) }, '回复')),
        ]))),
      ])) : el('div', { class: 'empty-simple mid' }, [
        el('div', { class: 'es-icon' }, '✉'),
        el('div', {}, cur ? ('点「' + (kind === 'dm' ? '抓取私信' : '抓取评论') + '」把当前页面读进来') : '先添加账号'),
      ]),
      typeof autoReplyCard === 'function' ? autoReplyCard(cur, kind === 'dm' ? 'dm' : 'comment') : null,
    ]);

    box.appendChild(el('div', { class: 'cmt-wrap' }, [left, right]));
  }

  function stat(label, n) {
    return el('div', {}, [
      el('div', { style: 'font-size:22px;font-weight:700;color:#3fae4a' }, String(n)),
      el('div', { style: 'color:#8d938f;font-size:12px;margin-top:2px' }, label),
    ]);
  }

  // ---------------- 页面：作品数据 ----------------
  async function fetchWorks(accountId) {
    try {
      const ids = accountId ? [accountId] : state.accounts.map((a) => a.id);
      if (!ids.length) { toast('先添加账号'); return; }
      toast('正在抓取作品数据…');
      let n = 0;
      for (const id of ids) {
        try { const r = await rpc('works.fetch', { id, limit: 30 }); n += (r && r.count) || 0; } catch (err) { toast(err.message); }
      }
      await refresh();
      toast(n ? '抓到 ' + n + ' 条作品' : '页面上没找到作品列表');
    } catch (err) { toast(err.message); }
  }

  function pageWorks(box) {
    const rows = [];
    state.accounts.forEach((a) => (a.works || []).forEach((w) => rows.push(Object.assign({ account: a.name, platform: a.platform }, w))));
    const table = rows.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, [
      el('thead', {}, el('tr', {}, ['作品', '账号', '播放', '点赞', '评论', '发布时间'].map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.map((w) => el('tr', {}, [
        el('td', {}, w.title || '—'),
        el('td', { style: 'color:#8d938f' }, w.account + ' · ' + (PLATFORMS[w.platform] || { name: w.platform }).name),
        el('td', {}, fmtNum(w.playN !== null && w.playN !== undefined ? w.playN : w.play)),
        el('td', {}, fmtNum(w.likeN !== null && w.likeN !== undefined ? w.likeN : w.like)),
        el('td', {}, fmtNum(w.commentN !== null && w.commentN !== undefined ? w.commentN : w.comment)),
        el('td', { style: 'color:#8d938f' }, w.time || '—'),
      ]))),
    ])) : el('div', { class: 'empty-simple mid' }, [
      el('div', { class: 'es-icon' }, '▤'),
      el('div', {}, '点「抓取作品」把账号创作者中心的作品列表读进来'),
    ]);

    box.appendChild(el('div', { class: 'page' }, [
      el('div', { class: 'page-head' }, [
        el('div', {}, [el('h2', {}, '作品数据'), el('div', { class: 'sub' }, '按账号读作品列表：播放 / 点赞 / 评论 / 发布时间')]),
        el('div', { class: 'spacer' }),
        el('button', { class: 'btn', onclick: () => fetchWorks(null) }, '抓取作品'),
      ]),
      el('div', { class: 'card' }, table),
      state.accounts.length > 1 ? el('div', { class: 'card', style: 'margin-top:12px' }, [
        el('div', { style: 'font-weight:600;margin-bottom:8px' }, '按账号抓取'),
        el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, state.accounts.map((a) => el('button', { class: 'btn btn-sm', onclick: () => fetchWorks(a.id) }, a.name))),
      ]) : null,
    ]));
  }

  // ---------------- 页面：创作灵感（选题 / 文案） ----------------
  function pageInspire(box) {
    state.inspire = state.inspire || { topic: '', platform: '小红书', count: 8, mode: 'idea', list: [], text: '', tone: '像朋友聊天，具体、有细节', length: '200 字左右' };
    const st = state.inspire;
    const out = el('div', { class: 'card', style: 'margin-top:12px' });

    const renderOut = () => {
      out.innerHTML = '';
      if (st.mode === 'idea') {
        if (!st.list.length) {
          out.appendChild(el('div', { class: 'empty-simple mid' }, [el('div', { class: 'es-icon' }, '✦'), el('div', {}, '填个主题，点「生成选题」')]));
          return;
        }
        out.appendChild(el('div', { style: 'display:flex;align-items:center;margin-bottom:8px' }, [
          el('div', { style: 'font-weight:600' }, '选题候选（' + st.list.length + '）'),
          el('div', { class: 'spacer' }),
          el('button', { class: 'btn btn-sm', onclick: () => { navigator.clipboard.writeText(st.list.join('\n')).then(() => toast('已复制全部')).catch(() => toast('复制失败')); } }, '复制全部'),
        ]));
        st.list.forEach((t, i) => {
          out.appendChild(el('div', { class: 'idea-row' }, [
            el('div', { class: 'idea-no' }, String(i + 1)),
            el('div', { class: 'idea-text' }, t),
            el('button', { class: 'btn btn-sm', onclick: () => { state.draftForm = { title: t, body: '', tags: '' }; openTab('pub-image'); } }, '用来发布'),
        el('button', { class: 'btn btn-sm btn-primary', onclick: () => ideaToDraft(t) }, '写文案'),
          ]));
        });
        return;
      }
      // 文案模式
      if (!st.text) {
        out.appendChild(el('div', { class: 'empty-simple mid' }, [el('div', { class: 'es-icon' }, '✎'), el('div', {}, '填个主题，点「生成文案」出一段正文')]));
        return;
      }
      const ta = el('textarea', { class: 'textarea', rows: '12', value: st.text, oninput: (ev) => { st.text = ev.target.value; } });
      out.appendChild(el('div', { style: 'display:flex;align-items:center;margin-bottom:8px' }, [
        el('div', { style: 'font-weight:600' }, '文案正文（可以直接改）'),
        el('div', { class: 'spacer' }),
        el('button', { class: 'btn btn-sm', onclick: () => { navigator.clipboard.writeText(st.text).then(() => toast('已复制')).catch(() => toast('复制失败')); } }, '复制'),
        el('button', { class: 'btn btn-sm btn-primary', onclick: () => {
          state.draftForm = { title: st.topic || '未命名', body: st.text, tags: '' };
          openTab('pub-image');
        } }, '用这段文案去发布'),
      ]));
      out.appendChild(ta);
    };

    const gen = async () => {
      if (!st.topic.trim()) { toast('先填个主题'); return; }
      try {
        toast(st.mode === 'idea' ? '正在生成选题…' : '正在生成文案…');
        if (st.mode === 'idea') {
          const r = await rpc('ai.ideas', { topic: st.topic.trim(), platform: st.platform, count: st.count });
          st.list = (r && r.list) || [];
          toast(st.list.length ? '生成 ' + st.list.length + ' 条' : '模型没给出内容');
        } else {
          const r = await rpc('ai.draft', { topic: st.topic.trim(), platform: st.platform, tone: st.tone, length: st.length });
          st.text = (r && r.text) || '';
          toast(st.text ? '已生成，可编辑后发布' : '模型没给出内容');
        }
        renderOut();
      } catch (e) { toast(e.message); }
    };

    box.appendChild(el('div', { class: 'page' }, [
      el('div', { class: 'page-head' }, [el('div', {}, [el('h2', {}, '创作灵感'), el('div', { class: 'sub' }, '选题 / 文案都能直接拿来发布；模型在「运行设置 → 创作助手模型」里配置')])]),
      el('div', { class: 'card' }, [
        el('div', { class: 'segmented', style: 'margin-bottom:12px' }, [
          el('button', { class: st.mode === 'idea' ? 'on' : '', onclick: () => { st.mode = 'idea'; renderPage(); } }, '选题'),
          el('button', { class: st.mode === 'copy' ? 'on' : '', onclick: () => { st.mode = 'copy'; renderPage(); } }, '文案'),
        ]),
        el('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, [
          el('input', { class: 'input', style: 'flex:1;min-width:260px', placeholder: '主题，例如：小红书起号第一课', value: st.topic, oninput: (ev) => { st.topic = ev.target.value; } }),
          el('select', { class: 'select', style: 'width:120px', onchange: (ev) => { st.platform = ev.target.value; } },
            ['小红书', '抖音', '视频号', '公众号'].map((x) => el('option', { value: x, selected: st.platform === x ? 'selected' : null }, x))),
          st.mode === 'idea' ? el('select', { class: 'select', style: 'width:104px', onchange: (ev) => { st.count = Number(ev.target.value) || 8; } },
            [5, 8, 12, 20].map((n) => el('option', { value: String(n), selected: st.count === n ? 'selected' : null }, n + ' 条'))) : null,
          st.mode === 'copy' ? el('input', { class: 'input', style: 'width:180px', placeholder: '语气', value: st.tone, oninput: (ev) => { st.tone = ev.target.value; } }) : null,
          st.mode === 'copy' ? el('input', { class: 'input', style: 'width:120px', placeholder: '长度', value: st.length, oninput: (ev) => { st.length = ev.target.value; } }) : null,
          el('button', { class: 'btn btn-primary', onclick: gen }, st.mode === 'idea' ? '生成选题' : '生成文案'),
          el('button', { class: 'btn', onclick: () => openTab('env') }, '模型设置'),
        ]),
      ]),
      out,
    ]));
    renderOut();
  }

  // ---------------- 页面：批量混剪 ----------------
  function mixParam() {
    state.mix = state.mix || { files: [], count: 3, clipsPerVideo: 2, perClip: 3, size: '1080x1920', bgm: '', job: null };
    return state.mix;
  }

  function pickMixFiles() {
    const input = el('input', { type: 'file', accept: 'video/*', multiple: 'multiple', style: 'display:none' });
    document.body.appendChild(input);
    input.onchange = async () => {
      try {
        const mx = mixParam();
        const files = await uploadFiles(input.files);
        files.forEach((f) => { if (!mx.files.some((x) => x.path === f.path)) mx.files.push(f); });
        renderPage();
      } catch (e) { toast(e.message); }
      input.remove();
    };
    input.click();
  }

  async function startMix() {
    const mx = mixParam();
    if (!mx.files.length) { toast('先选视频素材'); return; }
    try {
      const job = await rpc('mix.start', {
        clips: mx.files.map((f) => f.path),
        count: mx.count, clipsPerVideo: mx.clipsPerVideo, perClipSeconds: mx.perClip, size: mx.size, keepAudio:mx.keepAudio!==false,
      });
      mx.job = job;
      state.mixInfo = await rpc('mix.list').catch(() => state.mixInfo);
      renderPage();
      toast('开始混剪：' + job.count + ' 条');
    } catch (e) { toast(e.message); }
  }

  function pageMix(box) {
    const mx = mixParam();
    const info = state.mixInfo || {};
    const job = mx.job || (info.running && info.running[0]) || null;

    const filesBox = mx.files.length
      ? el('div', { class: 'mix-files' }, mx.files.map((f, i) => el('div', { class: 'mix-file' }, [
        el('span', { class: 'nm', title: f.path }, f.name),
        el('span', { class: 'small', style: 'color:#8d938f' }, sizeText(f.size)),
        el('button', { class: 'btn btn-sm', onclick: () => { mx.files.splice(i, 1); renderPage(); } }, '移除'),
      ]))) : el('div', { class: 'empty-simple' }, [el('div', { class: 'es-icon' }, '▤'), el('div', {}, '还没有素材，点「选择视频素材」')]);

    box.appendChild(el('div', { class: 'page' }, [
      el('div', { class: 'page-head' }, [
        el('div', {}, [el('h2', {}, '批量混剪'), el('div', { class: 'sub' }, '本地 ffmpeg 随机拼接：多个素材 → 多条统一规格的成片')]),
        el('div', { class: 'spacer' }),
        el('span', { class: 'tag ' + (info.ffmpeg ? 'tag-green' : 'tag-red') }, info.ffmpeg ? 'ffmpeg 就绪' : '未找到 ffmpeg'),
      ]),
      el('div', { class: 'card' }, [
        el('div', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:10px' }, [
          el('div', { style: 'font-weight:600' }, '视频素材（' + mx.files.length + '）'),
          el('div', { class: 'spacer' }),
          el('button', { class: 'btn btn-sm btn-primary', onclick: pickMixFiles }, '选择视频素材'),
          mx.files.length ? el('button', { class: 'btn btn-sm', onclick: () => { mx.files = []; renderPage(); } }, '清空') : null,
        ]),
        filesBox,
        el('div', { class: 'mix-params' }, [
          el('label',{},[el('input',{type:'checkbox',checked:mx.keepAudio!==false?'checked':null,onchange:e=>mx.keepAudio=e.target.checked}),' 保留原声']),
          el('label', {}, ['成片数量 ', el('input', { class: 'input', style: 'width:70px', value: mx.count, oninput: (e) => { mx.count = Number(e.target.value) || 1; } })]),
          el('label', {}, ['每条用几段 ', el('input', { class: 'input', style: 'width:70px', value: mx.clipsPerVideo, oninput: (e) => { mx.clipsPerVideo = Number(e.target.value) || 1; } })]),
          el('label', {}, ['每段秒数 ', el('input', { class: 'input', style: 'width:70px', value: mx.perClip, oninput: (e) => { mx.perClip = Number(e.target.value) || 1; } })]),
          el('label', {}, ['画面尺寸 ', el('select', { class: 'select', style: 'width:130px', onchange: (e) => { mx.size = e.target.value; } },
            ['1080x1920', '1920x1080', '1080x1080', '720x1280'].map((s) => el('option', { value: s, selected: mx.size === s ? 'selected' : null }, s)))]),
        ]),
        el('div', { style: 'margin-top:14px;display:flex;gap:8px' }, [
          el('button', { class: 'btn btn-primary btn-lg', onclick: startMix }, '开始混剪'),
          el('button', { class: 'btn', onclick: () => openTab('mixtask') }, '看混剪任务'),
        ]),
      ]),
      job ? el('div', { class: 'card', style: 'margin-top:12px' }, [
        el('div', { style: 'display:flex;align-items:center;gap:10px;margin-bottom:10px' }, [
          el('div', { style: 'font-weight:600' }, '当前任务 ' + job.id),
          el('span', { class: 'tag ' + (job.status === 'done' ? 'tag-green' : job.status === 'running' ? 'tag-blue' : 'tag-red') }, job.status),
          el('div', { class: 'spacer' }),
          el('span', { class: 'small', style: 'color:#8d938f' }, '完成 ' + job.done + ' / ' + job.count + (job.failed ? ('，失败 ' + job.failed) : '')),
        ]),
        job.outputs && job.outputs.length ? el('div', { class: 'mix-out' }, job.outputs.map((o) => el('div', { class: 'mix-out-item' }, [
          el('video', { src: o.url, controls: 'controls', style: 'width:100%;border-radius:8px;background:#000' }),
          el('div', { style: 'display:flex;gap:6px;margin-top:6px;align-items:center' }, [
            el('span', { class: 'small', style: 'color:#8d938f' }, o.name),
            el('div', { class: 'spacer' }),
            el('button', { class: 'btn btn-sm', onclick: () => { state.draftForm = { title: '混剪成片 ' + o.name, body: '', tags: '', media: [{ path: o.path || '', name: o.name, size: o.size || 0 }] }; openTab('pub-video'); } }, '用来发布'),
          ]),
        ]))) : el('div', { class: 'small', style: 'color:#8d938f' }, '还在跑，成片出来会自动出现'),
      ]) : null,
    ]));
  }

  // ---------------- 页面：混剪任务 ----------------
  function pageMixTasks(box) {
    const info = state.mixInfo || {};
    const hist = (info.history || []).filter((j) => (j.outputs || []).length);
    box.appendChild(el('div', { class: 'page' }, [
      el('div', { class: 'page-head' }, [
        el('div', {}, [el('h2', {}, '混剪任务'), el('div', { class: 'sub' }, '历史成片，可直接拿去发布')]),
        el('div', { class: 'spacer' }),
        el('button', { class: 'btn', onclick: async () => { state.mixInfo = await rpc('mix.list').catch(() => state.mixInfo); renderPage(); } }, '刷新'),
      ]),
      hist.length ? el('div', { class: 'card' }, hist.map((j) => el('div', { class: 'mix-task' }, [
        el('div', { style: 'display:flex;align-items:center;gap:10px;margin-bottom:8px' }, [
          el('div', { style: 'font-weight:600' }, j.id),
          el('span', { class: 'tag ' + (j.status === 'done' ? 'tag-green' : j.status === 'running' ? 'tag-blue' : 'tag-red') }, j.status),
          el('span', { class: 'small', style: 'color:#8d938f' }, (j.outputs || []).length + ' 条成片 · ' + fmt(j.createdAt)),
        ]),
        el('div', { class: 'mix-out' }, (j.outputs || []).map((o) => el('div', { class: 'mix-out-item' }, [
          el('video', { src: o.url, controls: 'controls', style: 'width:100%;border-radius:8px;background:#000' }),
          el('div', { style: 'display:flex;justify-content:space-between;margin-top:6px;align-items:center' }, [
            el('span', { class: 'small', style: 'color:#8d938f' }, o.name),
            el('button', { class: 'btn btn-sm', onclick: () => { state.draftForm = { title: '混剪成片 ' + o.name, body: '', tags: '', media: [{ path: o.path || '', name: o.name, size: o.size || 0 }] }; openTab('pub-video'); } }, '用来发布'),
          ]),
        ]))),
      ]))) : el('div', { class: 'card' }, el('div', { class: 'empty-simple mid' }, [el('div', { class: 'es-icon' }, '▤'), el('div', {}, '还没有混剪任务，去「批量混剪」跑一个')])),
    ]));
  }

  function aiCard() {
    const ai = state.ai || {};
    const base = el('input', { class: 'input', value: ai.baseUrl || 'https://api.deepseek.com/v1', placeholder: 'https://api.deepseek.com/v1' });
    const model = el('input', { class: 'input', value: ai.model || 'deepseek-chat', placeholder: 'deepseek-chat' });
    const key = el('input', { class: 'input', type: 'password', placeholder: ai.hasKey ? ('已配置（尾号 ' + ai.keyTail + '），要改就填新的') : '粘贴你的模型 key' });
    return el('div', { class: 'card', style: 'margin-top:12px' }, [
      el('div', { style: 'font-weight:600;margin-bottom:8px' }, '创作助手模型（OpenAI 兼容接口）'),
      el('div', { class: 'kv' }, [
        el('span', { class: 'k' }, '接口地址'), base,
        el('span', { class: 'k' }, '模型名'), model,
        el('span', { class: 'k' }, 'API Key'), key,
      ]),
      el('div', { style: 'margin-top:12px;display:flex;gap:8px' }, [
        el('button', { class: 'btn btn-primary', onclick: async () => {
          try {
            await rpc('ai.set', { baseUrl: base.value.trim(), model: model.value.trim(), apiKey: key.value.trim() });
            await refresh();
            key.value = '';
            toast('已保存');
          } catch (e) { toast(e.message); }
        } }, '保存模型设置'),
        el('button', { class: 'btn', onclick: async () => {
          toast('正在测试…');
          try { const r = await rpc('ai.test'); toast('可用：' + r.model + ' · ' + (r.reply || '').slice(0, 20)); } catch (e) { toast(e.message); }
        } }, '测试连接'),
      ]),
      el('div', { class: 'sub', style: 'color:#8d938f;font-size:12px;margin-top:8px' }, 'key 只存在本机数据文件里，不会上传到别处'),
    ]);
  }

  function renderDoctor(r, box) {
    box.textContent = '';
    (r.items || []).forEach((it) => {
      const right = el('div', {}, [
        el('div', {}, it.label + (it.detail ? '：' + it.detail : '')),
        it.ok ? null : el('div', { class: 'small', style: 'color:#8d938f' }, it.hint),
      ]);
      box.appendChild(el('div', { style: 'display:flex;gap:8px;align-items:flex-start;padding:4px 0' }, [
        el('span', { class: it.ok ? 'tag tag-green' : 'tag tag-red' }, it.ok ? '正常' : '异常'),
        right,
      ]));
    });
  }

  function doctorCard() {
    const list = el('div', { class: 'doctor-list' });
    const wrap = el('div', { class: 'card', style: 'margin-top:12px' }, [
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px' }, [
        el('div', { style: 'font-weight:600' }, '开机自检'),
        el('button', { class: 'btn btn-sm', onclick: async () => {
          list.textContent = '检查中…';
          try { const r = await rpc('doctor.check'); state.doctor = r; renderDoctor(r, list); }
          catch (e) { list.textContent = e.message; }
        } }, '重新检查'),
      ]),
      list,
    ]);
    if (state.doctor) renderDoctor(state.doctor, list);
    else list.textContent = '点「重新检查」跑一遍（浏览器、ffmpeg、数据目录权限、素材目录、端口）';
    return wrap;
  }

  // ---------------- 页面：环境 ----------------
  
// ---------------- 工具 ----------------
function pageTools(box) {
  const out = el('div', { class: 'small', style: 'color:#5c6360;margin-top:8px;white-space:pre-wrap;line-height:1.7' }, '');
  const diagInfo = el('div', { class: 'small', style: 'color:#8d938f' }, '正在统计失败归档…');
  const tools = [];

  const tool = (title, desc, btnText, fn, extra) => {
    const panel = el('div', { class: 'card', style: 'padding:14px 16px' }, [
      el('div', { style: 'font-weight:600' }, title),
      el('div', { class: 'small', style: 'color:#5c6360;margin-top:4px;line-height:1.6' }, desc),
      extra || null,
      el('div', { style: 'margin-top:10px' }, [
        el('button', { class: 'btn btn-sm', onclick: async (ev) => {
          const b = ev.target;
          const old = b.innerText;
          b.disabled = true;
          b.innerText = '处理中…';
          try { const r = await fn(); if (r) out.innerText = r; } catch (e) { out.innerText = '失败：' + e.message; }
          b.disabled = false;
          b.innerText = old;
        } }, btnText),
      ]),
    ]);
    tools.push(panel);
  };

  tool('发布自测（假页面全链路）', '起一个本地沙盒页面，真的走「选文件 → 上传 → 填表 → 点发布 → 等成功」，验证整条链路和浏览器内核是否正常。不碰任何真实账号。',
    '跑一次自测', async () => {
      const r = await rpc('selftest.run');
      const d = r.data || r;
      const checks = (d.checks || []).map((x) => (x.ok ? '✓' : '✗') + ' ' + x.name).join('  ');
      return (d.ok ? '自测通过' : '自测失败') + '：' + checks + (d.screenshot ? '（截图 ' + d.screenshot + '）' : '');
    });

  tool('全账号选择器体检', '依次打开每个账号的统计/作品/评论/私信页，逐个字段试选择器。平台改版后一眼看出哪一组失效。',
    '开始体检', async () => {
      const accs = state.accounts.filter((a) => a.platform !== 'demo');
      if (!accs.length) return '没有可用于体检的真实账号（演练账号的选择器是固定的）';
      const lines = [];
      for (const a of accs) {
        try {
          const r = await rpc('probe.selectors', { id: a.id });
          const d = r.data || r;
          const miss = (d.groups || []).filter((g) => g.hit < g.total).map((g) => g.group + ' ' + g.hit + '/' + g.total);
          lines.push(a.name + '：' + (miss.length ? '失效 ' + miss.join('、') : '全部命中（' + (d.items || []).length + ' 组）'));
        } catch (e) {
          lines.push(a.name + '：体检失败 ' + e.message);
        }
      }
      return lines.join('\n');
    });

  tool('待处理口径自检', '侧栏红点、通知中心未读、记录页「被挡」说的其实是同一批数据。这里把刚算出来的数，和界面上正在显示的数放在一起比。',
    '跑一次对账', async () => {
      const r = await rpc('stats.consistency');
      const d = r.data || r;
      const dotEl = document.querySelector('.nav-dot');
      const navShown = dotEl ? Number(String(dotEl.innerText).replace(/\D/g, '')) || 0 : 0;
      const skipShown = Number(window.__openSkips) || 0;
      const lines = [];
      lines.push('跳过（未处理）：' + d.openSkips + ' 条 / 共 ' + d.allSkips + ' 条跳过记录');
      lines.push('复核队列待判断：' + d.pendingVerify + ' 条');
      lines.push('通知中心未读：' + d.unread + ' 条');
      lines.push('侧栏红点：公式 ' + d.sidebarDot + '（复核 + 跳过），界面 ' + navShown + (navShown === d.sidebarDot ? ' ✓ 一致' : ' ✗ 不一致'));
      lines.push('记录页徽标：应为 ' + d.openSkips + '，页面缓存 ' + skipShown + (skipShown === d.openSkips ? ' ✓ 一致' : ' ✗ 页面缓存旧了，切到记录页会自更新'));
      return lines.join('\n');
    });
  tool('清理失败归档', '发布失败的现场截图/HTML/JSON 会一直堆在 uploads/diag 里，占空间。这里可以一次清掉（不影响发布记录本身）。',
    '清理归档', async () => {
      const r = await rpc('diag.clear');
      const d = r.data || r;
      refreshDiag();
      return '已删除 ' + d.removed + ' 个文件，释放 ' + sizeText(d.freed || 0);
    }, diagInfo);

  tool('导出脱敏诊断', '在本机保存版本、系统架构、检查结果和数量。报告不含账号名称、正文、文件路径或密钥。',
    '导出诊断', async () => { const r=await rpc('support.export'); return '已保存到 '+(r.data||r).path; });
  tool('导出数据', '导出账号资料、分类、稿件、发布记录和防重摘要。请妥善保管文件，浏览器会话和模型配置留在本机。',
    '导出 JSON', async () => {
      const r = await rpc('export.data');
      const d = r.data || r;
      return '已导出：' + d.path;
    });

  tool('打开数据目录 / 日志', '数据目录里是账号档案、素材、发布记录；日志能看每一步都在干什么。',
    '打开数据目录', async () => { await rpc('shell.openData'); return '已打开数据目录'; });

  box.appendChild(el('div', { class: 'page' }, [
    el('div', { class: 'page-head' }, [
      el('div', {}, [el('h2', {}, '工具'), el('div', { class: 'sub' }, '本机维护与自检，都在这台机器上跑')]),
      el('div', { class: 'page-acts' }, [
        el('button', { class: 'btn btn-sm', onclick: () => rpc('doctor.check').then(() => openTab('env')).catch((e) => toast(e.message)) }, '去环境自检'),
      ]),
    ]),
    el('div', { class: 'tool-grid' }, tools),
    el('div', { class: 'card', style: 'margin-top:12px' }, [
      el('div', { class: 'card-h' }, [el('h3', {}, '使用与隐私')]),
      el('div', { class: 'small' }, '账号与分组保存在本机。请妥善保管本机数据。'),
      el('div', { class: 'small', style: 'margin-top:6px' }, [
        el('a', { href: '/legal.html', target: '_blank', rel: 'noopener', style: 'color:#3fae4a' }, '使用说明'),
        ' · ',
        el('a', { href: '/legal.html?tab=privacy', target: '_blank', rel: 'noopener', style: 'color:#3fae4a' }, '数据与隐私说明'),
      ]),
    ]),
    el('div', { class: 'card', style: 'margin-top:12px' }, [
      el('div', { style: 'font-weight:600;margin-bottom:6px' }, '结果'),
      out,
    ]),
  ]));

  refreshDiag();

  // Backup discovery walks the filesystem. Keep it off the global refresh path.
  const toolsToken = renderToken;
  for (const [load, card] of [[window.loadImportFiles,window.importCard],[window.loadPack,window.packCard]]) {
    if (typeof card !== 'function') continue;
    const slot = el('div',{class:'small'},'正在读取备份信息…');
    box.appendChild(slot);
    Promise.resolve().then(() => load?.()).catch(() => {}).then(() => {
      if (toolsToken === renderToken && slot.isConnected) slot.replaceWith(card());
    });
  }
  if (typeof cleanDataCard === 'function') box.appendChild(cleanDataCard());
}

async function refreshDiag() {
  const box = document.querySelector('.tool-grid .card .small');
  try {
    const r = await rpc('diag.stats');
    const d = r.data || r;
    const txt = '当前失败归档：' + d.count + ' 个文件 · ' + sizeText(d.bytes || 0);
    document.querySelectorAll('.tool-grid .card .small').forEach((n) => {
      if (n.innerText.indexOf('正在统计') >= 0 || n.innerText.indexOf('当前失败归档') >= 0) n.innerText = txt;
    });
  } catch (e) { /* ignore */ }
}

// ---------------- 任务市场 ----------------
const PLAT_ALIAS = { xiaohongshu: 'xhs', xhs: 'xhs', douyin: 'douyin', gzh: 'gzh', demo: 'demo' };
function platKeyOf(k) { return PLAT_ALIAS[k] || k; }
function platLabelOf(k) { return ((PLATFORMS && PLATFORMS[platKeyOf(k)]) || {}).name || k; }

const MARKET_POOL = [
  { id: 'm1', title: '#新人报到# 使用体验图文', platform: 'xiaohongshu', kind: 'image', price: 120, slots: 12, need: '1 张原创图 + 180 字以上真实体验' },
  { id: 'm2', title: '口播短视频：3 个使用场景', platform: 'douyin', kind: 'video', price: 260, slots: 6, need: '30 秒以内口播，真人出镜' },
  { id: 'm3', title: '#通勤好物# 清单合集', platform: 'xiaohongshu', kind: 'image', price: 90, slots: 20, need: '4 张清单图 + 价格标注' },
  { id: 'm4', title: '开箱视频：包装到上手', platform: 'douyin', kind: 'video', price: 320, slots: 4, need: '45 秒以内，必须在开头露品牌' },
  { id: 'm5', title: '图文测评：与同价位对比', platform: 'xiaohongshu', kind: 'image', price: 150, slots: 8, need: '3 张对比图 + 500 字' },
  { id: 'm6', title: '剧情短视频：反转结尾', platform: 'douyin', kind: 'video', price: 400, slots: 3, need: '60 秒以内，剧情需出现产品 2 次' },
];

async function acceptMarket(m) {
  try {
    const list = Array.isArray(state.settings.marketAccepted) ? state.settings.marketAccepted.slice() : [];
    if (list.some((x) => x.id === m.id)) { toast('这条已经接过了，去「我的接单」里看'); return; }
    list.unshift({ id: m.id, title: m.title, platform: m.platform, kind: m.kind, price: m.price, need: m.need, at: new Date().toISOString(), status: 'accepted' });
    await rpc('settings.set', { marketAccepted: list });
    state.settings.marketAccepted = list;
    toast('已接单：「' + m.title + '」');
    renderPage();
  } catch (e) { toast('接单失败：' + e.message); }
}

async function dropMarket(id) {
  const list = (Array.isArray(state.settings.marketAccepted) ? state.settings.marketAccepted : []).filter((x) => x.id !== id);
  try { await rpc('settings.set', { marketAccepted: list }); state.settings.marketAccepted = list; renderPage(); } catch (e) { toast(e.message); }
}

function startMarketTask(m) {
  state.draftForm = { title: m.title, body: '（任务要求：' + m.need + '）\n\n', tags: '' };
  openTab(m.kind === 'video' ? 'pub-video' : 'pub-image');
}

function pageMarket(box) {
  const pending = state.tasks.filter((t) => t.status === 'pending' || t.status === 'running');
  const rows = [];
  pending.sort((a, b) => ((a.scheduledAt || a.createdAt) > (b.scheduledAt || b.createdAt) ? 1 : -1)).forEach((t) => {
    const d = state.drafts.find((x) => x.id === t.draftId);
    rows.push(el('div', { class: 'market-task' }, [
      el('div', { style: 'font-weight:600' }, (d && d.title) || '(内容已删除)'),
      el('div', { class: 'small', style: 'color:#5c6360' },
        (t.status === 'running' ? '正在发' : '排队中') + ' · ' + (t.accountIds || []).length + ' 个账号 · ' +
        (t.scheduledAt ? '定时 ' + fmtTime(t.scheduledAt) : '立即')),
      el('div', { style: 'margin-left:auto' }, [
        el('button', { class: 'btn btn-sm', onclick: () => openTab('records') }, '看进度'),
      ]),
    ]));
  });

  box.appendChild(el('div', { class: 'page' }, [
    el('div', { class: 'page-head' }, [
      el('div', {}, [el('h2', {}, '任务市场'), el('div', { class: 'sub' }, '接单任务来自新榜官方，需要登录新榜账号；本地这块给你排期与提醒')]),
      el('div', { class: 'page-acts' }, [
        el('button', { class: 'btn btn-sm', onclick: () => rpc('shell.openUrl', { url: 'https://www.newrank.cn/' }).catch(() => toast('打不开浏览器')) }, '打开新榜工作台'),
      ]),
    ]),
    el('div', { class: 'market-grid' }, [
      el('div', { class: 'market-card' }, [
        el('div', { class: 'mc-ico', style: 'background:#fff4e6;color:#e8890c' }, '🛒'),
        el('div', { style: 'font-weight:600;margin-top:8px' }, '挂车带货'),
        el('div', { class: 'small', style: 'color:#5c6360;margin-top:4px' }, '选品挂车、按成交结算。接单与素材在新榜任务市场里，发布用「一键发布」。'),
      ]),
      el('div', { class: 'market-card' }, [
        el('div', { class: 'mc-ico', style: 'background:#eef6ff;color:#1677ff' }, '📄'),
        el('div', { style: 'font-weight:600;margin-top:8px' }, '通稿分发'),
        el('div', { class: 'small', style: 'color:#5c6360;margin-top:4px' }, '品牌通稿多号分发。内容建好后加入发布队列，可以定时错峰发。'),
      ]),
      el('div', { class: 'market-card' }, [
        el('div', { class: 'mc-ico', style: 'background:#f0f8ef;color:#3fae4a' }, el('img',{src:'/ui/flight.svg',width:26,height:26,alt:''})),
        el('div', { style: 'font-weight:600;margin-top:8px' }, '任务奖励'),
        el('div', { class: 'small', style: 'color:#5c6360;margin-top:4px' }, '请在新榜工作台查看任务要求和奖励规则。'),
      ]),
    ]),
    el('div', { class: 'card', style: 'margin-top:12px' }, [
      el('div', { style: 'display:flex;align-items:center;margin-bottom:8px' }, [
        el('div', { style: 'font-weight:600' }, '可接任务'),
        el('div', { class: 'small', style: 'color:#8d938f;margin-left:8px' }, '（接单后自动生成草稿，补齐素材就能发）'),
      ]),
      el('div', { class: 'mk-list' }, MARKET_POOL.map((m) => {
        const mine = (Array.isArray(state.settings.marketAccepted) ? state.settings.marketAccepted : []).some((x) => x.id === m.id);
        return el('div', { class: 'mk-row' }, [
          el('span', { class: 'pbadge p-' + platKeyOf(m.platform), title: m.platform }, platLabelOf(m.platform)),
          el('div', { class: 'mk-main' }, [
            el('div', { class: 'mk-title' }, m.title),
            el('div', { class: 'mk-need' }, m.need + ' · ' + (m.kind === 'video' ? '视频' : '图文') + ' · 剩余 ' + m.slots + ' 个名额'),
          ]),
          el('div', { class: 'mk-price' }, '¥' + m.price),
          mine
            ? el('button', { class: 'btn btn-sm', disabled: 'disabled' }, '已接')
            : el('button', { class: 'btn btn-sm', onclick: () => acceptMarket(m) }, '接单'),
        ]);
      })),
    ]),
    el('div', { class: 'card', style: 'margin-top:12px' }, [
      el('div', { style: 'display:flex;align-items:center;margin-bottom:8px' }, [
        el('div', { style: 'font-weight:600' }, '我的接单'),
        el('div', { class: 'small', style: 'color:#8d938f;margin-left:8px' }, '（' + ((state.settings.marketAccepted || []).length) + '）'),
      ]),
      ((state.settings.marketAccepted || []).length
        ? el('div', { class: 'mk-list' }, (state.settings.marketAccepted || []).map((m) => el('div', { class: 'mk-row' }, [
          el('span', { class: 'pbadge p-' + platKeyOf(m.platform), title: m.platform }, platLabelOf(m.platform)),
          el('div', { class: 'mk-main' }, [
            el('div', { class: 'mk-title' }, m.title),
            el('div', { class: 'mk-need' }, '接单时间 ' + fmtTime(m.at) + ' · ¥' + m.price + ' · ' + m.need),
          ]),
          el('div', { class: 'mk-price' }, '¥' + m.price),
          el('div', { style: 'display:flex;gap:6px' }, [
            el('button', { class: 'btn btn-sm btn-primary', onclick: () => startMarketTask(m) }, '去建内容'),
            el('button', { class: 'btn btn-sm', onclick: () => dropMarket(m.id) }, '放弃'),
          ]),
        ])))
        : el('div', { class: 'empty-simple' }, [el('div', { class: 'es-icon' }, '🧾'), el('div', {}, '还没接单，上面挑一条点「接单」')])),
    ]),
    el('div', { class: 'card', style: 'margin-top:12px' }, [
      el('div', { style: 'display:flex;align-items:center;margin-bottom:8px' }, [
        el('div', { style: 'font-weight:600' }, '本地待发任务'),
        el('div', { class: 'small', style: 'color:#8d938f;margin-left:8px' }, '（' + pending.length + '）'),
      ]),
      rows.length ? el('div', {}, rows) : el('div', { class: 'empty-simple' }, [el('div', { class: 'es-icon' }, '🗂'), el('div', {}, '没有排期中的任务，去「一键发布」建一条')]),
    ]),
  ]));
}

function accountChoiceLabel(a) {
  const plat = (PLATFORMS[a.platform] && PLATFORMS[a.platform].name) || a.platform || '';
  return (a.name || '未命名') + (plat ? ' · ' + plat : '');
}
function openEnvForm(existing) {
  const cur = existing || {};

  const fp = cur.fingerprint || {};
  const name = el('input', { class: 'input', value: cur.name || '' });
  const note = el('input', { class: 'input', value: cur.note || '' });
  const ua = el('input', { class: 'input', value: fp.ua || '', placeholder: '留空用内置 Chrome' });
  const locale = el('input', { class: 'input', value: fp.locale || '', placeholder: '如 zh-CN' });
  const timezone = el('input', { class: 'input', value: fp.timezone || '', placeholder: '如 Asia/Shanghai' });
  const width = el('input', { class: 'input', value: fp.width || '', placeholder: '宽' });
  const height = el('input', { class: 'input', value: fp.height || '', placeholder: '高' });
  const body = el('div', { class: 'env-form' }, [
    el('div', { class: 'field' }, [el('label', {}, '名称'), name]),
    el('div', { class: 'field' }, [el('label', {}, '备注'), note]),
    el('div',{class:'hint'},'网络连接固定为直连，不使用系统或账号代理。'),
    el('div', { class: 'hint' }, '指纹会用在这个环境里的账号上：UA、语言、时区、分辨率。不会改 Canvas 或 WebGL。'),
    el('div', { class: 'field' }, [el('label', {}, 'UA'), ua]),
    el('div', { class: 'env-grid' }, [
      el('div', { class: 'field' }, [el('label', {}, '语言'), locale]),
      el('div', { class: 'field' }, [el('label', {}, '时区'), timezone]),
      el('div', { class: 'field' }, [el('label', {}, '分辨率宽'), width]),
      el('div', { class: 'field' }, [el('label', {}, '分辨率高'), height]),
    ]),
  ]);
  modal(cur.id ? '修改环境' : '新建环境', body, [
    { label: '取消' },
    { label: '保存', primary: true, onClick: async () => {
      if (!name.value.trim()) { toast('名称必填'); return true; }
      try {
        await rpc('envs.save', {
          id: cur.id || '',
          name: name.value.trim(),
          note: note.value.trim(),
          proxy: {mode:'direct'},
          fingerprint: {
            ua: ua.value.trim(),
            locale: locale.value.trim(),
            timezone: timezone.value.trim(),
            width: width.value.trim(),
            height: height.value.trim(),
          },
        });
        await refresh();
        toast('已保存');
      } catch (e) { toast((e && e.message) || String(e)); return true; }
      return false;
    } },
  ]);
}
function openEnvBind(env) {
  const taken = {};
  (env.accountIds || []).forEach((id) => { taken[id] = true; });
  const choices = (state.accounts || []).filter((a) => a && !taken[a.id]);
  if (!choices.length) { toast('没有可添加的账号'); return; }
  let picked = choices[0].id;
  const sel = el('select', { class: 'input', onchange: (e) => { picked = e.target.value; } },
    choices.map((a) => el('option', { value: a.id }, accountChoiceLabel(a))));
  modal('添加账号 · ' + (env.name || ''), el('div', {}, [
    el('div', { class: 'field' }, [el('label', {}, '从已有账号里选'), sel]),
    el('div', { class: 'hint' }, '未登录的占位号也能绑。侧栏仍只显示真正登录成功的号。'),
  ]), [
    { label: '取消' },
    { label: '添加', primary: true, onClick: async () => {
      try {
        await rpc('envs.bind', { id: env.id, accountId: picked });
        await refresh();
        toast('已绑定');
      } catch (e) { toast((e && e.message) || String(e)); return true; }
      return false;
    } },
  ]);
}
function openEnvUnbind(env) {
  const bound = (env.accountIds || []).map((id) => (state.accounts || []).filter((a) => a.id === id)[0] || { id, name: '已删除的账号', platform: '' });
  if (!bound.length) { toast('还没有绑定账号'); return; }
  const box = el('div', {}, bound.map((a) => el('div', { class: 'env-bind-row' }, [
    el('span', {}, accountChoiceLabel(a)),
    el('button', { class: 'btn btn-sm', onclick: async () => {
      try {
        await rpc('envs.unbind', { id: env.id, accountId: a.id });
        await refresh();
        toast('已移除');
        const modalBox = document.querySelector('#modal');
        if (modalBox) modalBox.classList.add('hidden');
      } catch (e) { toast((e && e.message) || String(e)); }
    } }, '移除'),
  ])));
  modal('移除账号 · ' + (env.name || ''), box, [{ label: '关闭' }]);
}
function confirmRemoveEnv(env) {
  modal('删除环境', el('div', {}, '确定删除「' + (env.name || '') + '」？绑定关系会去掉，账号本身还在。'), [
    { label: '取消' },
    { label: '删除', primary: true, onClick: async () => {
      try {
        await rpc('envs.remove', { id: env.id });
        await refresh();
        toast('已删除');
      } catch (e) { toast((e && e.message) || String(e)); return true; }
      return false;
    } },
  ]);
}
function pageEnvs(box) {
  const list = state.environments || [];
  const rows = list.map((env, i) => {
    const n = (env.accountIds || []).length;
    return el('tr', {}, [
      el('td', {}, String(i + 1)),
      el('td', {}, [
        el('div', { class: 'env-name' }, env.name || ''),
        el('div', { class: 'env-time' }, env.createdAt ? fmt(env.createdAt) : ''),
      ]),
      el('td', {}, [
        n ? el('span', { class: 'env-count' }, n + ' 个') : null,
        el('button', { class: 'btn btn-sm', onclick: () => openEnvBind(env) }, '添加'),
        n ? el('button', { class: 'btn btn-sm', onclick: () => openEnvUnbind(env) }, '移除') : null,
      ]),
      el('td', {}, '直连'),
      el('td', {}, env.note || ''),
      el('td', {}, [
        el('button', { class: 'btn btn-sm', onclick: () => openEnvForm(env) }, '修改'),
        el('button', { class: 'btn btn-sm', onclick: () => confirmRemoveEnv(env) }, '删除'),
      ]),
    ]);
  });
  box.appendChild(el('div', { class: 'page' }, [
    el('div', { class: 'page-head' }, [
      el('div', {}, [
        el('h2', {}, '环境管理'),
        el('div', { class: 'sub' }, '环境是独立档案。同一环境下的账号共用指纹设置，登录分区仍按账号分开。'),
      ]),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn btn-primary', onclick: () => openEnvForm(null) }, '新建环境'),
    ]),
    el('div', { class: 'card tbl-wrap' }, el('table', { class: 'tbl env-tbl' }, [
      el('thead', {}, el('tr', {}, ['序号', '名称', '账号', '网络连接', '备注', '操作'].map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.length ? rows : [el('tr', {}, [el('td', { colspan: '6' }, '还没有环境')])]),
    ])),
  ]));
}

function pageEnv(box) {

    const s = state.settings;
    const fields = {};
    const form = el('div', { class: 'card' }, [
      el('div', { class: 'kv' }, [
        el('span', { class: 'k' }, '自动点发布'),
        el('label', {}, [(fields.autoClick = el('input', { type: 'checkbox', checked: s.autoClick ? 'checked' : null })), ' 勾选后填完表自动点击发布（不勾选=演练模式，你自己点）']),
        el('span', { class: 'k' }, '显示发布窗口'),
        el('label', {}, [(fields.showBrowser = el('input', { type: 'checkbox', checked: s.showBrowser === false ? null : 'checked' })), ' 关闭则无头运行']),
        el('span', { class: 'k' }, '步骤间隔(ms)'),
        (fields.stepDelayMs = el('input', { class: 'input', value: s.stepDelayMs || 800 })),
        el('span', { class: 'k' }, '等视频上传(秒)'),
        (fields.videoWaitSeconds = el('input', { class: 'input', value: s.videoWaitSeconds || 900 })),
        el('span', { class: 'k' }, '失败重试次数'),
        (fields.maxRetries = el('input', { class: 'input', value: s.maxRetries || 2 })),
        el('span',{class:'k'},'网络连接'),el('span',{},'仅直连'),
        el('span', { class: 'k' }, '浏览器路径'),
        (fields.chromePath = el('input', { class: 'input', value: s.chromePath || '', placeholder: '留空自动探测 Chrome / Edge' })),
      ]),
      el('div', { style: 'margin-top:14px;display:flex;gap:8px' }, [
        el('button', { class: 'btn btn-primary', onclick: async () => {
          try {
            await rpc('settings.set', {
                autoClick: !!fields.autoClick.checked,
                showBrowser: !!fields.showBrowser.checked,
                stepDelayMs: Number(fields.stepDelayMs.value) || 800,
                maxRetries: Math.max(1, Math.min(5, Number(fields.maxRetries.value) || 2)),
                videoWaitSeconds: Number(fields.videoWaitSeconds.value) || 900,
                defaultProxy: '',
                chromePath: fields.chromePath.value.trim(),
            });
            await refresh();
            toast('已保存');
          } catch (e) { toast(e.message); }
        } }, '保存设置'),
        el('button', { class: 'btn', onclick: () => rpc('shell.openData').catch((e) => toast(e.message)) }, '打开数据目录'),
        el('button', { class: 'btn', onclick: async () => {
          toast('正在自检…');
          try { const r = await rpc('selftest.run'); toast(r.ok ? '自检通过：' + (r.dir || '') : '自检失败：' + (r.reason || '')); } catch (e) { toast(e.message); }
        } }, '跑一次发布自测'),
      ]),
    ]);

    box.appendChild(el('div', { class: 'page' }, [
      el('div', { class: 'page-head' }, [el('div', {}, [el('h2', {}, '运行设置'), el('div', { class: 'sub' }, '账号、稿件和备份保存在本机，可通过「打开数据目录」查看。')])]),
      XhsSettings.card(),
      form,
      doctorCard(),
      aiCard(),

      (typeof healthRulesCard === 'function' ? healthRulesCard() : null),
      (typeof publishPaceCard === 'function' ? publishPaceCard() : null),
    (typeof autoFetchCard === 'function' ? autoFetchCard() : null),
    (typeof limitsCard === 'function' ? limitsCard() : null),
    (typeof policyCard === 'function' ? policyCard() : null),
    (typeof verifyCard === 'function' ? verifyCard() : null),
      (typeof checkerCard === 'function' ? checkerCard() : null),
      el('div', { class: 'card', style: 'margin-top:12px' }, [
        el('div', { style: 'font-weight:600;margin-bottom:8px' }, '运行环境'),
        el('div', { class: 'kv' }, [
          el('span', { class: 'k' }, '版本'), el('div', {}, state.info.version || '—'),
          el('span', { class: 'k' }, 'Node'), el('div', {}, state.info.node || '—'),
          el('span', { class: 'k' }, '浏览器'), el('div', {}, state.info.chromePath || '未探测到'),
          el('span', { class: 'k' }, '端口'), el('div', {}, String(state.info.port || '—')),
        ]),
      ]),
    ]));
  }

  function bindDrop(node, onFiles) {
    if (!node) return;
    const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
    node.addEventListener('dragover', (e) => { stop(e); node.classList.add('drop-on'); });
    node.addEventListener('dragleave', (e) => { stop(e); node.classList.remove('drop-on'); });
    node.addEventListener('drop', async (e) => {
      stop(e);
      node.classList.remove('drop-on');
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      if (!files.length) return;
      await onFiles(files);
    });
  }

  async function uploadAndRefresh(files) {
    const done = await uploadFiles(files);
    toast('已上传 ' + done.length + ' 个素材');
    await refresh();
    return done;
  }

  async function loadImageSizes() {
    const r = await rpc('uploads.sizes').catch(() => null);
    if (r) state.imgSizes = r.map || {};
  }

  function videoTip(f) {
  const m = (state.imgSizes && state.imgSizes[f.name]) || null;
  if (!m || !m.duration) return '';
  const d = Math.round(m.duration);
  const mm = Math.floor(d / 60) + ':' + String(d % 60).padStart(2, '0');
  return mm;
}

function longVideoWarn(f) {
  const m = (state.imgSizes && state.imgSizes[f.name]) || null;
  if (!m || !m.duration) return null;
  if (m.duration <= 900) return null;
  const d = Math.round(m.duration);
  return '· ' + f.name + ' 时长 ' + Math.floor(d / 60) + ' 分 ' + (d % 60) + ' 秒，小红书/抖音常见上限 15 分钟，可能被拒';
}

function sizeTip(f) {
    const s = state.imgSizes && state.imgSizes[f.name];
    if (!s) return null;
    const isImg = /\.(png|jpg|jpeg|webp|gif)$/i.test(f.name);
    if (!isImg) return null;
    const ratio = s.h ? (s.w / s.h) : 0;
    let hint = s.w + '×' + s.h;
    if (Math.abs(ratio - 0.75) < 0.02) hint += ' · 3:4';
    else if (Math.abs(ratio - 1) < 0.02) hint += ' · 1:1';
    else if (Math.abs(ratio - 0.5625) < 0.02) hint += ' · 9:16';
    else if (Math.abs(ratio - 1.7778) < 0.03) hint += ' · 16:9';
    return hint;
  }

  function pagePlaceholder(box, name) {
    box.appendChild(el('div', { class: 'placeholder' }, [
      el('h3', {}, name),
      el('p', {}, '当前未启用这项服务。'),
    ]));
  }

  // ---------------- 账号操作 ----------------
  const PLATFORM_CATALOG = {
    common: [
      { key: 'douyin', name: '抖音', short: '抖', color: '#161823', on: true, caps: '视频' },
      { key: 'xhs', name: '小红书', short: '红', color: '#ff2e4d', on: true, caps: '图文' },
      { key: 'wechat', name: '微信公众号', short: '公', color: '#07c160', on: true, caps: '文章预检' },
      { key: 'bili', name: '哔哩哔哩', short: 'B', color: '#fb7299', on: true, caps: '支持登录' },
      { key: 'sph', name: '微信视频号', short: '视', color: '#f5a623', on: true, caps: '视频' },
      { key: 'qy', name: '企微', short: '企', color: '#2a9d54', on: true, caps: '支持登录' },
      { key: 'demo', name: '本地演练', short: '演', color: '#3fae4a', on: true, caps: '假站点 · 练手用' },
    ],
    hot: [
      { key: 'kuaishou', name: '快手', short: '快', color: '#ff5000', on: true, caps: '支持登录' },
      { key: 'baijiahao', name: '百家号', short: '百', color: '#2932e1', on: true, caps: '文章' },
      { key: 'om', name: '企鹅号', short: '鹅', color: '#2fa84f', on: true, caps: '支持登录' },
      { key: 'toutiao', name: '头条号', short: '头', color: '#f04142', on: true, caps: '文章' },
      { key: 'weibo', name: '微博', short: '微', color: '#e6162d', on: true, caps: '微博预检' },
      { key: 'zhihu', name: '知乎', short: '知', color: '#0084ff', on: true, caps: '文章' },
      { key: 'sohu', name: '搜狐号', short: '搜', color: '#f7b500', on: true, caps: '文章' },
    ],
    content: [
      { key: 'jianshu', name: '简书号', short: '简', color: '#e74c3c', on: true, caps: '支持登录' },
      { key: 'yiche', name: '易车号', short: '易', color: '#1a6cff', on: true, caps: '支持登录' },
      { key: 'netease', name: '网易号', short: '网', color: '#d81e06', on: true, caps: '支持登录' },
      { key: 'dayu', name: '大鱼号', short: '鱼', color: '#ff7300', on: true, caps: '支持登录' },
      { key: 'yidian', name: '一点号', short: '点', color: '#e74c3c', on: true, caps: '支持登录' },
      { key: 'xueqiu', name: '雪球号', short: '雪', color: '#0a5fd8', on: true, caps: '支持登录' },
    ],
  };

  function platformPick(key) {
    const all = [].concat(PLATFORM_CATALOG.common, PLATFORM_CATALOG.hot, PLATFORM_CATALOG.content);
    const p = all.filter(function (x) { return x.key === key; })[0];
    if (!p) return;
    if (!p.on) {
      toast('「' + p.name + '」还没接入，现在能真跑的是小红书 / 抖音 / 本地演练');
      return;
    }
    document.querySelector('#modal').classList.add('hidden');
    setTimeout(function () { quickAddAndScan(p.key, p.name); }, 60);
  }

  async function quickAddAndScan(key, pname) {
    try {
      const a = await rpc('accounts.add', { name: tempAccountName(key), platform: key, proxy: '' });
      await openLoginPopup(a);
      if(key==='demo')await refresh();
    } catch (e) { toast(e.message || String(e)); }
  }

  function tile(p) {
    return el('button', {
      class: 'pf-tile' + (p.on ? '' : ' off'),
      onclick: function () { platformPick(p.key); },
      title: p.on ? (p.name + '：' + p.caps) : (p.name + '（未接入）'),
    }, [
      brandPico(p.key, 'pf-ico', 0, p.short || (p.name || '').slice(0, 1)),
      el('span', { class: 'pf-nm' }, p.name),
      el('span', { class: 'pf-cap' }, p.caps),
    ]);
  }

  function openAddAccount() {
    if (!PLATFORM_CATALOG) return;
    const cnt = (state.accounts || []).filter(a=>a.loginState==='ok' && inPanelList(a)).length;
    const q = el('input', { class: 'input', placeholder:'平台名或缩写，如 XHS','aria-label':'搜索平台',type:'search' });
    const searchBox = el('div', { class: 'pf-search' }, [el('span', { class: 'pf-slabel' }, '搜索平台'), q]);
    const sections = el('div', {});
    function renderSections(kw) {
      const f = function (arr) { return arr.filter(function (p) { return !kw || [p.name,p.key,({wechat:'gzh wx',sph:'wx channels',douyin:'dy',bili:'b站 bilibili',xhs:'redbook',toutiao:'tt',baijiahao:'bjh'})[p.key]||''].some(v=>v.toLowerCase().includes(kw.toLowerCase())); }); };
      sections.innerHTML = '';
      [['我的常用平台', PLATFORM_CATALOG.common], ['热门平台', PLATFORM_CATALOG.hot], ['内容平台', PLATFORM_CATALOG.content]]
        .forEach(function (pair) {
          const list = f(pair[1]);
          if (!list.length) return;
          sections.appendChild(el('div', { class: 'pf-sec' }, [
            el('div', { class: 'pf-sec-t' }, [el('b', {}, pair[0]), el('span', { class: 'pf-cnt' }, list.length + ' 个')]),
            el('div', { class: 'pf-grid' }, list.map(tile)),
          ]));
        });
      if (!sections.children.length) sections.appendChild(el('div', { class: 'empty' }, '没有匹配的平台'));
    }
    renderSections('');
    q.addEventListener('input', function () { renderSections(q.value.trim()); });
    const body = el('div', { class: 'pf-modal' }, [
      el('div', { class: 'pf-top-l', text:'已登录 '+cnt+' 个账号' }),
      el('div', { class: 'pf-searchrow' }, [searchBox]),
      el('div',{class:'ux-login-note'},'选择平台后在官方页面登录。可用的发布方式以各发布页为准。'),
      sections,
    ]);
    modal('添加账号', body, [{ label: '关闭' }]);
    q.focus();
  }

  function addAccountForm(platformKey) {
    const fields = {
      name: el('input', { class: 'input', placeholder: '可留空，登录成功后自动用创作者昵称' }),
    };
    const pname = (PLATFORMS[platformKey] && PLATFORMS[platformKey].name) || platformKey;
    const body = el('div', {}, [
      el('div', { class: 'field' }, [el('label', {}, '平台'), el('div', { class: 'hint', style: 'margin:0' }, pname)]),
      el('div', { class: 'field' }, [el('label', {}, '备注名'), fields.name]),
      el('div', { class: 'hint' }, platformKey === 'demo'
        ? '本地演练是假站点，用来先跑通流程，不会碰真号。'
        : '每个账号在本地有独立浏览器 profile，登录一次长期有效。'),
    ]);
    modal('添加' + pname + '账号', body, [
      { label: '返回', onClick: function () { document.querySelector('#modal').classList.add('hidden'); setTimeout(openAddAccount, 60); return false; } },
      {
        label: '确定', primary: true,
        onClick: async () => {
          try {
            const a = await rpc('accounts.add', { name: fields.name.value.trim() || tempAccountName(platformKey), platform: platformKey, proxy: '' });
            document.querySelector('#modal').classList.add('hidden');
            if (a && a.provisional) await openLoginPopup(a);
            else { await refresh(); toast('已添加：' + (a.name || '新账号')); }
          } catch (e) { toast(e.message); return true; }
          return false;
        },
      },
    ]);
  }
  // 放大二维码：把卡片里的实时画面放到大弹窗里，1 秒刷一次
  function openLiveZoom(a) {
    if (useEmbed()) { loginWindowFor(a); return; }
    const img = el('img', { class: 'zoom-img', src: '/api/live/' + a.id + '/frame.jpg?t=' + Date.now() });
    const box = el('div', { class: 'zoom-box' }, [
      el('div', { class: 'zoom-tit' }, a.name + ' · 用手机扫这里'),
      img,
      el('div', { class: 'hint' }, '这个窗口会一直刷新；扫完等 2-3 秒，卡片会提示「登录成功」。'),
    ]);
    modal('扫码登录', box, [{ label: '关闭' }]);
    let zoomSeq = -1;
    const t = setInterval(async () => {
      try {
        const r = await fetch('/api/live/' + a.id + '/seq', { cache: 'no-store' });
        if (!r.ok) return;
        const j = await r.json();
        const seq = (j && j.data && j.data.seq) || 0;
        if (seq && seq !== zoomSeq) {
          zoomSeq = seq;
          img.src = '/api/live/' + a.id + '/frame.jpg?seq=' + seq;
        }
      } catch (e) { /* ignore */ }
    }, 800);
    const stop = () => clearInterval(t);
    $('#modalClose').addEventListener('click', stop, { once: true });
    document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { stop(); document.removeEventListener('keydown', esc); } });
  }
  function loginQrInApp(a) {
    const url = LOGIN_QR[a.platform];
    if (!url) { toast('这个平台没有单独的二维码页'); return; }
    selectPane(a.id);
    (async () => {
      try {
        if (!(state.live[a.id] && state.live[a.id].running)) { const info = await rpc('live.start', { id: a.id }); state.live[a.id] = info; }
        await rpc('live.goto', { id: a.id, url });
        rpc('live.clickQr', { id: a.id }).catch(() => {});
        renderPage();
        toast('二维码登录页已打开，扫完自动识别');
        pollLogin(a);
      } catch (e) { toast('打开二维码页失败：' + (e.message || e)); }
    })();
  }
  // 登录监听：扫完自动落库、自动收尾，UI 只读 state.loginWatchers 显示进度
  state.loginWatchers = state.loginWatchers || {};
  // 登录自检：读真实 cookie 并给出人话判定，用户点一次就知道到底通没通
  async function loginSelfCheck(a) {
    const body = el('div', { style: 'font-size:13px;line-height:2' }, '正在读取…');
    modal('登录自检 · ' + a.name, body, [
      { label: '关闭' },
      { label: '登录（打开窗口）', primary: true, onClick: () => { loginWindowFor(a); return false; } },
      { label: '开始监听', onClick: () => { watchLogin(a, { maxN: 100 }); toast('已开始监听，扫完会自动变成已登录'); return false; } },
    ]);
    try {
      const d = await rpc('diag.cookies', { accountId: a.id });
      const hit = (d && d.hit) || [];
      body.innerHTML = '';
      const line = (k, v) => el('div', {}, el('b', {}, k + '：'), v);
      body.appendChild(line('登录页地址', (d && d.url) || '（没打开）'));
      body.appendChild(line('命中的 cookie', hit.length ? hit.join(' / ') : '一个都没有'));
      body.appendChild(line('账号状态', a.loginState || 'unknown'));
      body.appendChild(el('div', { style: hit.length ? 'color:#1a7f37;font-weight:600' : 'color:#b54708;font-weight:600' },
        hit.length ? '判定：已登录，可以发布' : '判定：还没登录 —— 点「去扫码登录」，扫完会自动变「已登录」'));
    } catch (e) {
      body.textContent = '自检失败：' + ((e && e.message) || e);
    }
  }

  function embedReallyOpen(url) {
    const u = String(url || '');
    return !!u && u !== 'about:blank' && !isBlankSel(state.panelSel);
  }
  async function pinLoginEntry(a) {
    let entry = '';
    try {
      const r = await rpc('accounts.loginEntry', { id: a.id });
      entry = (r && r.url) || '';
    } catch (e) { entry = ''; }
    if (!entry) entry = embedUrlFor(a, true);
    if (!state.loginEntry) state.loginEntry = {};
    if (entry) state.loginEntry[a.id] = entry;
    return entry;
  }
  function ensureLoginPop() {
    let pop = document.getElementById('login-pop');
    if (pop) return pop;
    pop = el('div', { id: 'login-pop', class: 'login-pop hidden' }, [
      el('div', { class: 'login-card' }, [
        el('div', { class: 'login-head' }, [
          el('div', { class: 'login-title', id: 'login-pop-title' }, '登录'),
          el('button', { class: 'login-x', type: 'button', title: '关闭', onclick: () => closeLoginPopup() }, '×'),
        ]),
        el('div', { class: 'login-host' }, '正在打开官方登录页…'),
      ]),
    ]);
    pop.addEventListener('mousedown', (ev) => { if (ev.target === pop) closeLoginPopup(); });
    document.body.appendChild(pop);
    if (!window.__loginEsc) {
      window.__loginEsc = true;
      document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && state.loginPopup) closeLoginPopup();
      });
    }
    return pop;
  }
  function closeLoginPopup() {
    const pop = state.loginPopup;
    clearTimeout(pop?.deadline);
    state.loginPopup = null;
    const node = document.getElementById('login-pop');
    if (node) node.classList.add('hidden');
    const finish = () => {
      if (pop && pop.provisional && !pop.committed) {
        rpc('accounts.abandon', { id: pop.id }).catch(() => {});
      }
      scheduleEmbed();
    };
    if (window.dyWin && window.dyWin.embed && window.dyWin.embed.hideLogin) {
      return Promise.resolve(window.dyWin.embed.hideLogin()).then(finish, finish);
    } else finish();
  }
  function isAbortText(text) {
    return /ERR_ABORTED|\(-3\)/.test(String(text || ''));
  }
  let loginAttempt=0;
  function paintLoginFail(text, pop=state.loginPopup) {
    if (!pop || pop!==state.loginPopup || pop.failed || isAbortText(text)) return;
    const host = document.querySelector('#login-pop .login-host');
    if (!host) return;
    clearTimeout(pop.deadline);
    pop.failed=true;
    host.classList.add('bad');
    host.replaceChildren(el('span',{role:'alert'},text || '登录页没有打开'),
      el('button',{type:'button',class:'btn btn-primary',onclick:()=>retryLogin(pop)},'重新加载'));
    document.querySelector('#login-pop .login-reload')?.remove();
  }
  function watchLoginPage(pop) {
    pop.attemptId=++loginAttempt;
    if (pop.platform==='om') {
      pop.deadline=setTimeout(()=>{
        if (state.loginPopup!==pop || pop.ready || pop.failed) return;
        paintLoginFail('企鹅号页面加载超时，请检查网络后重新加载。',pop);
        // Unmount the stalled view only. The account and its partition stay intact.
        window.dyWin.embed.hideLogin?.().catch(()=>{});
      },15000);
    }
  }
  async function retryLogin(old) {
    if (old!==state.loginPopup || old.finishing || old.committed) return;
    clearTimeout(old.deadline);
    const pop=state.loginPopup={id:old.id,platform:old.platform,url:old.url,provisional:old.provisional,resetting:true};
    const host=document.querySelector('#login-pop .login-host');
    host.classList.remove('bad');
    host.textContent='正在打开官方登录页…';
    document.querySelector('#login-pop .login-reload')?.remove();
    watchLoginPage(pop);
    try {
      await window.dyWin.embed.hideLogin?.();
      if (state.loginPopup!==pop || pop.failed) return;
      pop.resetting=false;
      await placeLoginView();
    } catch { paintLoginFail('登录页没有打开，请重新加载。',pop); }
  }
  async function placeLoginView() {
    const pop = state.loginPopup;
    if (!pop || pop.failed || pop.resetting || !useEmbed()) return;
    const host = document.querySelector('#login-pop .login-host');
    if (!host) return;
    const r = host.getBoundingClientRect();
    if (r.width < 80 || r.height < 80) {
      setTimeout(() => { if (state.loginPopup===pop) placeLoginView().catch(() => {}); }, 50);
      return;
    }
    const first = !pop.placed && !pop.loading;
    if (pop.loading) { pop.needsResize=true; return; }
    pop.loading=true;
    let res;
    try {res = await window.dyWin.embed.show({
      id: pop.id,
      accountId: pop.id,
      viewKey: 'pop-' + pop.id,
      attemptId: pop.attemptId,
      partitionId: pop.id,
      url: pop.url || '',
      force: first,
      loginLayer: pop.platform !== 'toutiao' && pop.platform !== 'sohu',
      bounds: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
    });} catch (e) {
      if (!pop.ready) paintLoginFail('登录页没有打开，请重新加载。',pop);
      return;
    } finally {pop.loading=false;}
    if (state.loginPopup!==pop || pop.failed || (first && pop.ready)) return;
    if (res && (res.retry || res.stale)) return;
    if(pop.needsResize){pop.needsResize=false;requestAnimationFrame(()=>{if(state.loginPopup===pop)placeLoginView().catch(()=>{});});}
    pop.placed = true;
    if (res && res.ok === false && !isAbortText(res.error)) paintLoginFail(res.error || '登录页没有打开');
  }
  function armLoginBounds(id) {
    [60, 280].forEach((ms) => {
      setTimeout(() => { if (state.loginPopup && state.loginPopup.id === id) placeLoginView().catch(() => {}); }, ms);
    });
  }
  async function openLoginPopup(a) {
    if (!a) return { ok: false, embed: true };
    if (a.platform === 'demo') {
      toast('本地演练不用扫码');
      return { ok: true, embed: true };
    }
    const entry = await pinLoginEntry(a);
    state.loginPopup = { id: a.id, platform: a.platform, url: entry, placed: false, provisional: !!a.provisional, committed: false };
    const pop = ensureLoginPop();
    const title = document.getElementById('login-pop-title');
    const plat = (PLATFORMS[a.platform] && PLATFORMS[a.platform].name) || '账号';
    // These desktop login pages have their own landing screens. Display them directly
    // in the same partition, so the old intro-page timer cannot hide a working login.
    const fullPage = ['sohu','toutiao','baijiahao','netease','om'].includes(a.platform);
    pop.querySelector('.login-reload')?.remove();
    const card=pop.querySelector('.login-card');
    card.style.width=fullPage?'1360px':'';
    card.style.height=fullPage?'840px':'';
    if (title) title.textContent = '登录 · ' + plat + (a.platform==='om'?'　请在官方页面选择登录方式':a.platform==='netease'?'　登录后自动打开后台，如停在编辑器，请返回网易号首页':'sohu'===a.platform?'　请点击右侧「登录/注册」':a.platform==='toutiao'?'　请点击官方页面的「登录」':a.platform==='baijiahao'?'　登录后如未跳转，请将鼠标移到右上角头像':'');
    const host = pop.querySelector('.login-host');
    if (host) {
      host.classList.remove('bad');
      host.textContent = entry ? '正在打开官方登录页…' : '这个平台没有登录地址';
      if (!entry) host.classList.add('bad');
    }
    const modal = document.querySelector('#modal');
    if (modal) modal.classList.add('hidden');
    pop.classList.remove('hidden');
    if (!entry) return { ok: false, embed: true };
    const active=state.loginPopup;
    watchLoginPage(active);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if(state.loginPopup!==active) return {ok:false,embed:true};
    try {
      await placeLoginView();
      if (state.loginPopup===active && !active.failed) armLoginBounds(a.id);
    } catch (e) {
      paintLoginFail('登录页没有打开：' + ((e && e.message) || e),active);
      return { ok: false, embed: true };
    }
    return { ok: true, embed: true };
  }
  async function openEmbedLogin(a) {
    markOpening(a.id);
    const entry = await pinLoginEntry(a);
    window.__embedForce = a.id;
    state.panelSel = a.id;
    if (state.active !== 'panel') { state.active = 'panel'; renderAll(); }
    else { renderPage(); }
    const within = (promise, ms) => new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => { if (done) return; done = true; reject(new Error('timeout')); }, ms);
      Promise.resolve(promise).then((v) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(v);
      }, (e) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(e);
      });
    });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    let opened = '';
    try {
      let res = await within(syncEmbed(), 8000);
      opened = (res && res.url) || '';
      if (!embedReallyOpen(opened)) {
        await new Promise((resolve) => setTimeout(resolve, 80));
        window.__embedForce = a.id;
        res = await within(syncEmbed(), 8000);
        opened = (res && res.url) || '';
      }
      if (!embedReallyOpen(opened) && entry) {
        const nav = await within(window.dyWin.embed.nav({ id: a.id, url: entry }), 8000);
        opened = (nav && nav.url) || '';
      }
    } catch (e) { opened = ''; }
    if (embedReallyOpen(opened)) {
      paintUrlBar(opened);
      toast('在右侧页面里扫码或输入。这个账号的登录会单独保存，关掉再打开还在。');
      return { ok: true, embed: true, url: opened };
    }
    return { ok: false, embed: false, url: opened || '' };
  }
  // 登录 = 右侧嵌入页打开平台配置里的登录地址。有嵌入时不再另开系统浏览器。
  async function loginWindowFor(a) {
    if (useEmbed()) return openLoginPopup(a);
    try {
      toast('正在打开登录窗口…');
      const r = await rpc('live.loginWindow', { id: a.id });
      toast('窗口马上出来，进去登录就行；登完这里会自动变成「已登录」');
      watchLogin(a, { maxN: 200 });
      renderPage();
      // 后台开窗要 8–15 秒，轮询到位后补一句
      let n = 0;
      const timer = setInterval(async () => {
        n += 1;
        try {
          const s = await rpc('live.loginWindowState', { id: a.id });
          if (s && s.ready) {
            clearInterval(timer);
            toast('登录窗口已就绪，可以扫码/输手机号了');
            renderPage();
          } else if (s && !s.pending && n > 3) {
            clearInterval(timer);
            toast('窗口没起来：点上面「在客户端里登录」会直接在客户端里打开登录页');
          }
        } catch (e) { /* 忽略轮询错误 */ }
        if (n > 20) clearInterval(timer);
      }, 1500);
      return Object.assign({ fallback: true }, r || { ok: true });
    } catch (e) {
      toast('打开登录窗口失败：' + ((e && e.message) || e) + '（可在「运行设置」里指定浏览器路径）');
      return null;
    }
  }
  function watchLogin(a, opts) {
    const o = opts || {};
    const maxN = o.maxN || 100;
    if (state.loginWatchers[a.id]) clearInterval(state.loginWatchers[a.id].timer);
    const w = { n: 0, since: Date.now(), timer: null, maxN };
    state.loginWatchers[a.id] = w;
    renderPage();  // 让提示条立刻出现「正在等扫码…」
    w.timer = setInterval(async () => {
      w.n += 1;
      try {
        const d = await rpc('diag.cookies', { accountId: a.id });
        const hit = (d && d.hit) || [];
        if (hit.length || (d && d.saved)) {
          clearInterval(w.timer);
          delete state.loginWatchers[a.id];
          if (state.openingAccounts) delete state.openingAccounts[a.id];
          if (state.loginEntry) delete state.loginEntry[a.id];
          await rpc('accounts.update', { id: a.id, loginState: 'ok' }).catch(() => null);
          await refresh();
          renderPage();
          toast(a.name + ' 登录成功，可以开始发布了');
          return;
        }
        if (w.n >= w.maxN) {
          clearInterval(w.timer);
          delete state.loginWatchers[a.id];
          renderPage();
          toast('等了 ' + Math.round((Date.now() - w.since) / 1000) + ' 秒没检测到登录，换个方式：点「在客户端里登录」扫完就行');
          return;
        }
        // 只更新等待秒数，不整页重绘
        const nodes = document.querySelectorAll('.js-login-wait');
        if (!nodes.length) { renderPage(); }
        document.querySelectorAll('.js-login-wait').forEach((el) => {
          el.textContent = '正在等扫码…已等待 ' + Math.round((Date.now() - w.since) / 1000) + 's';
        });
      } catch (e) { /* 保持轮询 */ }
    }, 3000);
    return w;
  }
  function pollLogin(a) { return watchLogin(a); }
  // 站内登录：不再弹外部 Chrome，直接在账号卡片里打开平台登录页，扫码后自动检测
  const LOGIN_QR = {
    xhs: 'https://www.xiaohongshu.com/login',
  };
  const LOGIN_URL = {
    xhs: 'https://creator.xiaohongshu.com/login',
    douyin: 'https://creator.douyin.com/',
  };
  function loginInApp(a) {
    const url = LOGIN_URL[a.platform];
    if (!url) { toast('这个平台还没接站内登录，先用本地演练'); return; }
    state.panelSel = a.id;
    selectPane(a.id);
    (async () => {
      try {
        if (!(state.live[a.id] && state.live[a.id].running)) {
          toast('正在站内打开登录页…');
          const info = await rpc('live.start', { id: a.id });
          state.live[a.id] = info;
        }
        await rpc('live.goto', { id: a.id, url });
        renderPage();
        toast('二维码就在上面这张卡片里，用手机扫；扫完我自动检测');
        watchLogin(a, { maxN: 100 });
      } catch (e) { toast('打开登录页失败：' + (e.message || e)); }
    })();
  }
  async function login(a) {
    if (useEmbed()) return loginWindowFor(a);
    toast('正在打开登录窗，扫码后窗口会自动关闭…');
    try {
      const r = await rpc('accounts.login', { id: a.id });
      await refresh();
      toast(r.ok ? '登录成功' : '登录未完成：' + (r.reason || '超时'));
    } catch (e) { toast(e.message); }
  }
  async function check(a) {
    toast('检测中…');
    try { const r = await rpc('accounts.check', { id: a.id }); await refresh(); toast(r.ok ? '登录状态正常' : '未登录：' + (r.reason || '')); } catch (e) { toast(e.message); }
  }
  async function clearSession(a) {
    try {
      if (useEmbed()) await window.dyWin.embed.clear(a.id);
      await rpc('accounts.clear', { id: a.id });
      await refresh();
      toast('已清空会话');
    } catch (e) { toast(e.message); }
  }
  async function removeAccount(a) {
    modal('删除账号', el('div', {}, `确定删除「${a.name}」？会一起删掉它的登录会话。`), [
      { label: '取消' },
      { label: '删除', primary: true, onClick: async () => { try { if (useEmbed()) await window.dyWin.embed.destroy(a.id); await rpc('accounts.remove', { id: a.id }); await refresh(); toast('已删除'); } catch (e) { toast(e.message); return true; } return false; } },
    ]);
  }
  function rename(a) {
    const input = el('input', { class: 'input', value: a.name });
    modal('改备注名', input, [
      { label: '取消' },
      { label: '保存', primary: true, onClick: async () => { try { await rpc('accounts.update', { id: a.id, patch: { name: input.value.trim() } }); await refresh(); toast('已保存'); } catch (e) { toast(e.message); return true; } return false; } },
    ]);
  }

  // ---------------- 渲染 ----------------
  function renderTabsTitle() {
    const page = PAGES[state.active] || PAGES.panel;
    document.title = '发了么 - ' + page.title;
  }

  // 页面级错误卡：只坏这一页，给三个出口，不再整页白屏
  function showPageError(content, route, e) {
    const msg = String((e && (e.stack || e.message)) || e);
    const card = el('div', { class: 'err-card' }, [
      el('div', { class: 'err-ico' }, '!'),
      el('div', { class: 'err-body' }, [
        el('h3', {}, '这个页面出错了'),
        el('p', {}, '其它页面还能用。错误信息：'),
        el('pre', { class: 'err-msg' }, msg.slice(0, 600)),
      ]),
      el('div', { class: 'err-acts' }, [
        el('button', { class: 'btn primary', onclick: () => renderPage() }, '重试'),
        el('button', { class: 'btn', onclick: () => { state.active = 'panel'; renderAll(); } }, '回到账号空间'),
        el('button', { class: 'btn', onclick: () => copyText(msg) }, '复制错误'),
      ]),
    ]);
    content.appendChild(card);
  }

  function copyText(t) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(String(t)); toast('已复制'); return; }
    } catch (e) {}
    const ta = el('textarea', { style: 'position:fixed;left:-9999px' });
    ta.value = String(t); document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('已复制'); } catch (e) { toast('复制失败，手动选中吧'); }
    ta.remove();
  }

  function showErrBar(text) {
    let bar = document.querySelector('.err-bar');
    if (!bar) {
      bar = el('div', { class: 'err-bar' }, [
        el('span', { class: 'err-bar-t' }, '出现一个错误，其它功能不受影响'),
        el('code', { class: 'err-bar-m' }, ''),
        el('button', { class: 'btn sm', onclick: () => copyText(bar.querySelector('.err-bar-m') && bar.querySelector('.err-bar-m').textContent) }, '复制'),
        el('button', { class: 'btn sm', onclick: () => bar.remove() }, '×'),
      ]);
      document.body.appendChild(bar);
    }
    const m = bar.querySelector('.err-bar-m');
    if (m) m.textContent = String(text || '').slice(0, 240);
  }

  try {
    window.addEventListener('error', (ev) => { try { showErrBar(ev.message || (ev.error && ev.error.message) || '未知错误'); } catch (e) {} });
    window.addEventListener('unhandledrejection', (ev) => { try { const r = ev.reason; showErrBar((r && (r.message || r)) || '未处理的 Promise 错误'); } catch (e) {} });
  } catch (e) {}

  let accountListScroll=0;
  function renderPage() {
    renderToken++;
    stopAllTickers();
    if (state.active !== 'panel') {
      const host = document.getElementById('winTabs');
      if (host) host.replaceChildren();
    }
    const content = $('#content');
    if(content.dataset.route==='records')window.RecordPage.remember(content);
    const oldList=content.querySelector('.acc-rail .rail-list');
    if(oldList)accountListScroll=oldList.scrollTop;
    const route = state.active;
    const page = PAGES[route] || PAGES.panel;
    content.dataset.route=route;
    document.body.dataset.hbRoute=route;
    hb.beforeRender(route);
    const scroll = content.scrollTop;
    if(route==="panel")document.body.dataset.space=route;else delete document.body.dataset.space;
    content.innerHTML = '';
    try {
      if (/[?&]boom=1/.test(String(location.search))) throw new Error('测试：页面渲染失败（?boom=1）');
      page.render(content);
      const newList=route==='panel'&&content.querySelector('.acc-rail .rail-list');
      if(newList)newList.scrollTop=accountListScroll;
      window.hbPublish?.(route);
      window.hbOps?.(route);
    } catch (e) {
      showPageError(content, route, e);
    }
    content.scrollTop = hb.finishRender(route)?0:scroll;
    scheduleEmbed();
  }

  function renderAll() {
    renderTabs();
    renderNav();
    renderTabsTitle();
    renderPage();
  }

  let refreshing, nextRefresh = 0, versions = {}, snapshotData = {};
  // Serialize refreshes. A write during an in-flight read always gets a trailing read.
  function refresh(background = false) {
    clearTimeout(refreshCoalesce);
    refreshCoalesce = null;
    nextRefresh = Math.max(nextRefresh, background === true ? 1 : 2);
    if (!refreshing) refreshing = (async () => {
      try {
        while (nextRefresh) {
          const silent = nextRefresh === 1;
          nextRefresh = 0;
          try { await refreshOnce(silent); }
          catch (err) { if (!nextRefresh) throw err; }
        }
      } finally { refreshing = null; }
    })();
    return refreshing;
  }
  async function refreshOnce(silent) {
    const packet = await rpc('shell.snapshot', { versions });
    if (!packet?.changes || !packet.versions) throw Error('无法读取发了么本机数据，请重新加载界面');
    const changes = Object.keys(packet.changes);
    Object.assign(snapshotData, packet.changes);
    versions = packet.versions;
    if (typeof loadNotify === 'function') loadNotify();
    if (silent && !changes.length) return;
    // Keep the original snapshot separate from mutable editor state.
    const data = structuredClone(snapshotData);
    state.live = Object.fromEntries((data['live.list'] || []).map(x => [x.accountId,x]));
    state.info = data.info;
    state.accounts = data['accounts.list'];
    // A snapshot already in flight when a redirect arrived may still have the old state.
    for (const id of state.loginRedirects || []) {
      const a = state.accounts.find(x=>x.id===id && x.platform==='netease');
      if (!a) state.loginRedirects.delete(id);
      else if (!a.identityMismatch) Object.assign(a,{loginRequired:true,loginState:'expired'});
    }
    state.drafts = data['drafts.list'];
    state.tasks = data['tasks.list'];
    state.settings = data['settings.get'];
    state.environments = data['envs.list'] || [];
    state.pubOnlyReady = !!state.settings.pubOnlyReady;
    state.ai = data['ai.get'] || null;
    if (data['mix.list']) state.mixInfo = data['mix.list'];
    const ready = new Set(state.accounts.map(a => a.id));
    state.pendingLogins = (data['health.list']?.items || []).filter(a =>
      !ready.has(a.id) && a.platform !== 'demo' && stablePersonalName(a.name,a.platform));
    state.accHealth = data['accounts.health'] || null;
    state.uploadTags = data['uploads.tags']?.map || {};
    state.uploadTagAll = data['uploads.tags']?.all || [];
    channels.sync();
    await Promise.allSettled([
      typeof loadGroups === 'function' && loadGroups(),
      typeof loadTemplates === 'function' && loadTemplates(),
      typeof loadVerify === 'function' && loadVerify(),
    ]);
    if (silent && state.active === 'panel' && !changes.some(k =>
      ['accounts.list','health.list','live.list','envs.list','settings.get','accounts.health'].includes(k))) {
      renderNav();
      return;
    }
    renderAll();
  }


  // ---------------- 事件 ----------------
  const channels=window.hbChannels({accountDisplayLabel,state,rpc,refresh,scheduleEmbed,toast,PLATFORMS,PLATFORM_CATALOG,PLATFORM_LOGOS,railAvatar,platformPick,login,openTab,inPanelList,useEmbed});
  const hb=window.hbShell({accountDisplayLabel,recordsContext,state,rpc,refresh,toast,openTab,channels,PLATFORMS,PLATFORM_LOGOS,PAGES,
   selectPane,renderPage,renderAll,uploadFiles,modal,copyText,confirmBox,login,accountMark,pubOf,canDistribute,useDraft,mediaEntry,fmt,fmtTime,scheduleEmbed});
  $('#btnNotify').onclick = () => {openTab('notify');if(typeof loadNotify==='function')loadNotify()};
  document.addEventListener('close',()=>scheduleEmbed(),true);
  new ResizeObserver(()=>scheduleEmbed()).observe($('#content'));
  const paneStrip=$('#winTabs');
  if(paneStrip)new ResizeObserver(()=>{
    if(state.active==='panel'&&paneStrip.clientWidth)revealSelectedTab();
  }).observe(paneStrip);

  window.addEventListener('hashchange', () => {
    const r = location.hash.replace(/^#\/?/, '');
    if (r && Object.hasOwn(PAGES,r)) openTab(r); else openTab('harbor');
  });
  if (typeof EventSource === 'function') {
    const es = new EventSource('/api/events?compact=1');
    es.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'log' && msg.log && msg.log.level === 'error') toast(msg.log.msg);
        if (msg.type === 'state') scheduleRefresh();
      if (msg.type === 'mix' && msg.job) {
        if (state.mix && state.mix.job && state.mix.job.id === msg.job.id) state.mix.job = msg.job;
        if (state.active === 'mix' || state.active === 'mixtask') renderPage();
        if (msg.job.status !== 'running') rpc('mix.list').then((mi) => { state.mixInfo = mi; }).catch(() => {});
      }
        if (msg.type === 'live' && msg.info) {
          const prev = state.live[msg.info.accountId];
          state.live[msg.info.accountId] = msg.info;
          const toggled = !prev || !!prev.running !== !!msg.info.running;
          if (state.active === 'panel') {
            if (toggled) renderPage();
            else {
              const url = document.querySelector('.live-pane[data-id="' + msg.info.accountId + '"] .live-url');
              if (url) url.textContent = msg.info.title || msg.info.url || '加载中…';
            }
          }
        }
      } catch (e) { /* ignore */ }
    });
  }

  function bootRefresh() { return refresh().then(async () => {
    try {
      const r = await rpc('doctor.check');
      state.doctor = r;
      const bad = (r.items || []).filter((i) => !i.ok);
      if (bad.length) toast('环境自检有 ' + bad.length + ' 项异常，去「运行设置」看看：' + bad.map((i) => i.label).join('、'));
    } catch (e) { /* ignore */ }
  }).catch(err => { renderAll(); toast(err.message); }); }

  // 给 studio.js（发布日历 / 编辑器 / 视频生成）用的门面，必须在 renderAll 之前挂上
  hb.mount();
  function applyEmbedPayload(p) {
    if(!p)return;
    const pop = state.loginPopup && state.loginPopup.id === p.id ? state.loginPopup : null;
    function identityWarning(){
      if(pop){
        pop.finishing=false; pop.committed=false;
        if(pop.identityWarned)return;
        pop.identityWarned=true;
      }else{
        if(state.lastIdentityWarning===p.id)return;
        state.lastIdentityWarning=p.id;
      }
      const text=p.identityUnverified?'未读到账号标识，请在原账号后台重新核对。':'登录账号不一致，请切回原账号。其他账号请单独添加。';
      const title=pop&&typeof document!=='undefined'&&document.getElementById('login-pop-title');
      if(title)title.textContent=text;
      toast(text);
      if(typeof refresh==='function')Promise.resolve(refresh()).catch(()=>{});
    }
    if (p.loginLayer && (!pop || pop.failed || (p.attemptId && p.attemptId!==pop.attemptId))) return;
    if (pop && p.loginLayer===false && p.loggedIn) return;
    if(p.identityMismatch)return identityWarning();
    const acc = (state.accounts || []).find(x=>x.id===p.id);
    if(!p.loggedIn) {
      // Ordinary navigation also reports loggedIn:false. Only the account tab's
      // official sign-in route is evidence. Opening a login dialog is not.
      if (!acc || !['netease','xhs'].includes(acc.platform) || acc.identityMismatch || p.loginLayer || pop || p.loginRequired===false) return;
      let url;
      try { url=new URL(p.url); } catch { return; }
      if(url.username || url.password) return;
      if(acc.platform==='xhs' ? !(p.loginRequired && url.origin==='https://creator.xiaohongshu.com' && /^\/login\/?$/.test(url.pathname)) : url.origin!=='https://mp.163.com' || url.pathname!=='/login.html')return;
      (state.loginRedirects ||= new Set()).add(p.id);
      if (!acc.loginRequired) {
        Object.assign(acc,{loginRequired:true,loginState:'expired'});
        if (state.active==='panel' || state.active==='acc-data') renderPage();
      }
      return;
    }
    const platform = (acc && acc.platform) || (pop && pop.platform) || '';
    // A delayed login event must not manufacture a mismatch or refresh this tab.
    if (acc?.platform==='bili' && !acc.provisional && String(acc.name||'').trim()==='主站' &&
        !String(acc.loginNickname||'').trim() && !acc.uid && !acc.platformUid && !acc.biliReadIdentity) return;
    const nick = personalFrom(p.nickname);
    if (!nick || isUiNick(nick) || isGreetingName(nick) || isPlaceholderName(nick, platform)) return;
    if(platform==='baijiahao'&&/^(?:累计|昨日|今日|近期|本月|总)?(?:百度搜索量|投稿量|阅读量|播放量|总览|粉丝数|收益|年度累计总收益|数据总览|数据概览|最新作品|近期数据)$/.test(nick))return;
    const expected=acc?.loginNickname||(acc&&stablePersonalName(acc.name,acc.platform)?acc.name:'');
    const confirmedIdentity=p.identityVerified===true&&p.loginNickname===nick;
    if(expected&&expected!==nick&&!confirmedIdentity)return identityWarning();
    const recoveringXhs = platform==='xhs' && (acc?.loginRequired || state.loginRedirects?.has(p.id));
    if (recoveringXhs) {
      if (nick !== expected || p.loginNickname !== nick) return;
      state.loginRedirects?.delete(p.id);
      if (!pop) { Promise.resolve(refresh()).catch(()=>{}); return; }
    }
    if (platform==='netease' && (acc?.loginRequired || state.loginRedirects?.has(p.id))) {
      // Do not promote an account on a URL, stale cookies, or a cached nickname.
      // loggedIn comes from the main process after the server accepts the identity.
      let u;
      try { u=new URL(p.url); } catch { return; }
      if (u.origin!=='https://mp.163.com' || u.pathname==='/login.html' || (!confirmedIdentity && nick!==expected)) return;
      state.loginRedirects?.delete(p.id);
      if (!pop) Promise.resolve(refresh()).catch(()=>{});
    }
    if(state.lastIdentityWarning===p.id)state.lastIdentityWarning=null;
    if(pop&&(recoveringXhs||platform==='baijiahao'||platform==='netease')){
      if(pop.finishing||pop.committed)return;
      pop.finishing=true;
      (async()=>{
        if(!acc&&!confirmedIdentity){
          const result=await rpc('accounts.finishLogin',{id:p.id,name:nick});
          if(result?.identityMismatch)return identityWarning();
        }
        const list=await rpc('accounts.list');
        const saved=list.find(a=>a.id===p.id&&a.platform===platform&&a.loginState==='ok'&&(a.loginNickname||a.name)===nick);
        if(state.loginPopup!==pop)return;
        if(!saved){pop.finishing=false;if(platform==='netease'&&acc&&nick!==acc.name&&!pop.warned){pop.warned=true;toast('当前网易号与原账号不一致，未切换账号')}return}
        pop.committed=true;
        await closeLoginPopup();
        await refresh();
        if(!state.loginPopup&&state.active==='panel'&&state.accounts.some(a=>a.id===p.id&&(a.loginNickname||a.name)===nick)){
          if(state.loginEntry)delete state.loginEntry[p.id];
          // Replace only the obsolete sign-in screen, never a creator's editor.
          if (recoveringXhs || (platform==='netease' && acc?.loginRequired)) {
            let u;
            try { u=new URL(state.embedUrls?.[p.id]); } catch {}
            const home=platformUrls(platform).home;
            if(home && (recoveringXhs ? u?.origin==='https://creator.xiaohongshu.com' && /^\/login\/?$/.test(u.pathname) : u?.origin==='https://mp.163.com' && u.pathname==='/login.html'))
              (state.navWant ||= {})[p.id]=home;
          }
          selectPane(p.id);
        }
      })().catch(()=>{pop.finishing=false;if(state.loginPopup===pop)toast('账号还未登记，请核对头像菜单昵称')});
      return;
    }
    if(platform==='netease')return;
    if (!acc) {
      if (!pop || pop.finishing || pop.committed) return;
      pop.finishing = true;
      (confirmedIdentity?rpc('accounts.list').then(list=>({ok:list.some(a=>a.id===p.id&&a.loginState==='ok'&&(a.loginNickname||a.name)===nick)})):rpc('accounts.finishLogin', { id: p.id, name: nick })).then(result => {
        if(state.loginPopup!==pop)return;
        if(result?.identityMismatch)return identityWarning();
        if(result?.ok===false){pop.finishing=false;return toast(result.reason||'账号尚未核实')}
        pop.committed=true;
        closeLoginPopup();
        if (typeof refresh === 'function') refresh();
      }).catch(() => { if (pop) pop.finishing = false; });
      return;
    }
    if (confirmedIdentity || nick === (acc.loginNickname || acc.name)) {
      if(confirmedIdentity&&nick!==acc.loginNickname)Promise.resolve(refresh()).catch(()=>{});
      if (pop) {
        pop.committed = true;
        closeLoginPopup();
      }
      return;
    }
    const patch = { id: acc.id, name: nick };
    acc.name = nick;
    if (acc.loginState !== 'ok') {
      patch.loginState = 'ok';
      acc.loginState = 'ok';
      if (state.openingAccounts) delete state.openingAccounts[acc.id];
      if (state.loginEntry) delete state.loginEntry[acc.id];
    }
    if (pop) pop.committed = true;
    if (pop) closeLoginPopup();
    rpc('accounts.update', patch).then(() => { if (typeof refresh === 'function') refresh(); }).catch(() => {});
    if (state.active === 'panel' && typeof renderPage === 'function') renderPage();
  }
  if (useEmbed()) {
    window.dyWin.embed.onUrl((p) => {
      if (!p) return;
      if (!p.loginLayer && p.url && p.url !== 'about:blank') {
        const blankId = isBlankSel(state.panelSel) ? state.panelSel : '';
        const tabId = blankId ? blankEmbedId(blankId) : '';
        if (p.id === state.panelSel || (tabId && p.id === tabId)) {
          if (p.id === state.panelSel) {
            if (!state.embedUrls) state.embedUrls = {};
            state.embedUrls[p.id] = p.url;
          } else if (blankId) {
            if (!state.blankUrls) state.blankUrls = {};
            state.blankUrls[blankId] = p.url;
          }
          paintUrlBar(p.url);
        }
      }
      applyEmbedPayload(p);
    });
    if (window.dyWin.embed.onFail) {
      window.dyWin.embed.onFail((p) => {
        const pop=state.loginPopup;
        if (!pop || pop.failed || !p || (p.id && p.id!==pop.id) || (p.attemptId && p.attemptId!==pop.attemptId)) return;
        if (isAbortText(p.message)) return;
        paintLoginFail(p.message || '登录页没有打开');
      });
    }
    if (window.dyWin.embed.onReady) {
      window.dyWin.embed.onReady((p) => {
        const pop=state.loginPopup;
        if (!pop || pop.failed || !p || (p.id && p.id!==pop.id) || (p.attemptId && p.attemptId!==pop.attemptId)) return;
        const host = document.querySelector('#login-pop .login-host');
        if (host) { host.classList.remove('bad'); host.textContent = ''; }
        clearTimeout(pop.deadline);
        if (pop.platform==='om' && !pop.ready) {
          pop.placed=true;
          pop.loading=false;
          pop.needsResize=false;
          document.querySelector('#login-pop .login-x')?.before(
            el('button',{class:'btn btn-sm login-reload',type:'button',onclick:()=>retryLogin(pop)},'刷新页面'));
        }
        pop.ready=true;
        placeLoginView().catch(() => {});
      });
    }
    window.dyWin.embed.onResize(() => scheduleEmbed());
    window.addEventListener('resize', () => scheduleEmbed());
    const modalEl = document.getElementById('modal');
    if (modalEl && window.MutationObserver) {
      new MutationObserver(() => scheduleEmbed()).observe(modalEl, { attributes: true, attributeFilter: ['class'] });
    }
  }

  window.DY = {
    state, el, rpc, toast, glyph, openTab, goTo, renderPage, refresh, modal, confirmBox, confirmEditorSwitch, startReplacement, fmtTime, fmt, esc,
    showCheckResult, accountCheck, precheckNow,
    closeModal: () => { const m = $('#modal'); if (m) m.classList.add('hidden'); },
  };

  let bootRoute = location.hash.replace(/^#\/?/, '');
  if(!Object.hasOwn(PAGES,bootRoute)){bootRoute='harbor';if(location.hash&&location.hash!=='#/login-netease')history.replaceState(null,'','#/harbor')}
  const loginNetease = useEmbed() && location.hash==='#/login-netease';
  if(loginNetease){bootRoute='panel';history.replaceState(null,'','#/panel')}
  state.active = bootRoute;
  state.tabs=[{route:state.active}];
  renderTabs(); renderNav(); renderTabsTitle();
  $('#content').textContent = '正在加载本机数据…';
  bootRefresh();
  if(loginNetease)setTimeout(()=>{if(!state.loginPopup&&state.active==='panel')quickAddAndScan('netease','网易号')},650);
  setTimeout(() => {
    if (typeof loadReview === 'function') loadReview().catch(() => {});
    (async () => {
      try {
        const from = new Date(Date.now() - 30 * 864e5).toISOString();
        const to = new Date(Date.now() + 90 * 864e5).toISOString();
        const r = await rpc('schedule.skips', { from, to });
        const d = (r && r.data) ? r.data : (r || {});
        const days = d.days || {};
        let open = 0;
        Object.keys(days).forEach((k) => (days[k] || []).forEach((x) => { if (String(x.status || 'open') === 'open') open += 1; }));
        window.__openSkips = open;
        if (typeof window.__refreshNav === 'function') window.__refreshNav();
      } catch (e) { }
    })();
  }, 800);
})();
/* harbor-isolation-v1 */
