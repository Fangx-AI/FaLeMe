'use strict';
// 文章发布：打开各平台官方编辑页，把标题和正文填进去，读回确认后立刻把控制权交回界面。
// 程序不点「发布 / 发表 / 预览并发布 / 确认发布 / 确定发布」。封面由用户自己选。
// 不判断发布成功，也不自动打开下一个平台。换平台只由界面上的「下一个」触发。
// 填不进去就停在当前编辑页，并说明标题或正文没有写进编辑器。

const EDITORS = {
  toutiao: {
    url: 'https://mp.toutiao.com/profile_v4/graphic/publish?from=toutiao_pc',
    hosts: ['mp.toutiao.com'],
  },
  baijiahao: {
    url: 'https://baijiahao.baidu.com/builder/rc/edit?type=news&is_from_cms=1',
    hosts: ['baijiahao.baidu.com'],
  },
  om: {
    url: 'https://om.qq.com/main/creation/article',
    hosts: ['om.qq.com'],
  },
  sohu: {
    url: 'https://mp.sohu.com/mpfe/v4/contentManagement/news/addarticle',
    hosts: ['mp.sohu.com'],
  },
  zhihu: {
    url: 'https://zhuanlan.zhihu.com/write',
    hosts: ['zhuanlan.zhihu.com'],
  },
};

function blockReason(platform) {
  const key = String(platform || '');
  if (key === 'douyin') return '抖音是视频，不能在文章里发';
  if (key === 'weibo') return '微博是短帖，文章发布暂不支持';
  if (key === 'xhs') return '小红书是图文，文章发布暂不支持';
  if (!EDITORS[key]) return '该平台文章发布暂不支持';
  return '';
}

function canStart(title, body, accountIds) {
  if (!String(title || '').trim()) return '请先写标题';
  if (!String(body || '').trim()) return '请先写正文';
  if (!accountIds || !accountIds.length) return '请先勾选要发布的账号';
  return '';
}

function shortMessage(raw) {
  let t = String(raw || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/https?:\/\/\S+/gi, '');
  if (/cookie|token|authorization|set-cookie|password|passwd/i.test(t)) t = '发布没有完成';
  if (!t) t = '发布没有完成';
  return t.slice(0, 40);
}

function viewKey(id) {
  return 'artpub-' + String(id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
}

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; }
}

function hostOk(platform, url) {
  const spec = EDITORS[platform];
  const host = hostOf(url);
  if (!spec || !host) return false;
  return spec.hosts.some((item) => host === item || host.endsWith('.' + item));
}

function pageRun(job) {
  const phase = job && job.phase;
  const title = String((job && job.title) || '');
  const body = String((job && job.body) || '');
  function cssOf(el) {
    try {
      const view = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      return view.getComputedStyle(el);
    } catch (e) { return null; }
  }
  function visible(el) {
    if (!el || el.nodeType !== 1) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    const st = cssOf(el);
    if (!st || st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) return false;
    return true;
  }
  function onScreen(el) {
    if (!visible(el)) return false;
    const doc = el.ownerDocument || document;
    let frame = null;
    try { frame = doc.defaultView && doc.defaultView.frameElement; } catch (e) { frame = null; }
    if (frame && !visible(frame)) return false;
    const view = doc.defaultView || window;
    const r = el.getBoundingClientRect();
    const vw = view.innerWidth || 0;
    const vh = view.innerHeight || 0;
    if (vw < 80 || vh < 80) return false;
    if (r.bottom < 12 || r.right < 12 || r.top > vh - 12 || r.left > vw - 12) return false;
    const pts = [
      [r.left + Math.min(18, Math.max(4, r.width / 2)), r.top + r.height / 2],
      [r.left + r.width / 2, r.top + r.height / 2],
    ];
    for (let i = 0; i < pts.length; i++) {
      const x = Math.max(1, Math.min(vw - 2, pts[i][0]));
      const y = Math.max(1, Math.min(vh - 2, pts[i][1]));
      let hit = null;
      try { hit = doc.elementFromPoint(x, y); } catch (e) { hit = null; }
      if (!hit) continue;
      if (hit === el || (el.contains && el.contains(hit)) || (hit.contains && hit.contains(el))) return true;
    }
    return false;
  }
  function norm(s) { return String(s || '').replace(/\s+/g, ''); }
  function hintOf(el) {
    const bits = [];
    ['placeholder', 'data-placeholder', 'aria-label', 'aria-placeholder', 'name', 'id'].forEach((k) => {
      const v = el.getAttribute && el.getAttribute(k);
      if (v) bits.push(v);
    });
    try {
      if (el.id) {
        const id = window.CSS && CSS.escape ? CSS.escape(el.id) : el.id;
        const lab = el.ownerDocument.querySelector('label[for="' + id + '"]');
        if (lab) bits.push(lab.innerText || '');
      }
    } catch (e) {}
    const prev = el.previousElementSibling;
    if (prev && visible(prev)) bits.push(String(prev.innerText || '').slice(0, 40));
    return bits.join(' ');
  }
  function docs() {
    const out = [document];
    const frames = document.querySelectorAll('iframe');
    for (let i = 0; i < frames.length && i < 8; i++) {
      try {
        const d = frames[i].contentDocument;
        if (d && d.body) out.push(d);
      } catch (e) {}
    }
    return out;
  }
  function isField(el) {
    if (el.tagName === 'INPUT') {
      const t = String(el.getAttribute('type') || 'text').toLowerCase();
      return t === 'text' || t === 'search' || t === '';
    }
    return el.tagName === 'TEXTAREA' || !!el.isContentEditable;
  }
  function isZhihu() {
    if (String((job && job.platform) || '') === 'zhihu') return true;
    try { return /(^|\.)zhihu\.com$/i.test(location.hostname || ''); } catch (e) { return false; }
  }
  function isBaijiahao() {
    if (String((job && job.platform) || '') === 'baijiahao') return true;
    try { return /(^|\.)baijiahao\.baidu\.com$/i.test(location.hostname || ''); } catch (e) { return false; }
  }
  function classText(el) {
    if (!el) return '';
    if (typeof el.className === 'string') return el.className;
    try { return String((el.getAttribute && el.getAttribute('class')) || ''); } catch (e) { return ''; }
  }
  let assistantCache = null;
  function assistantRoots() {
    if (assistantCache) return assistantCache;
    const roots = [];
    docs().forEach((doc) => {
      Array.from(doc.querySelectorAll('div, aside, section')).forEach((el) => {
        let own = '';
        const kids = el.childNodes || [];
        for (let c = 0; c < kids.length; c++) {
          if (kids[c].nodeType === 3) own += kids[c].nodeValue || '';
        }
        const head = own.replace(/\s+/g, '') === '创作助手' || String(el.innerText || '').replace(/\s+/g, '') === '创作助手';
        if (!head) return;
        let p = el.parentElement;
        for (let up = 0; up < 8 && p; up++) {
          const r = p.getBoundingClientRect();
          const hasTitle = !!(p.querySelector && p.querySelector('textarea'));
          const onRight = r.left > (window.innerWidth || 1200) * 0.35;
          if (!hasTitle && r.width >= 120 && r.width <= 760 && r.height >= 80 && onRight) {
            roots.push(p);
            break;
          }
          p = p.parentElement;
        }
      });
    });
    assistantCache = roots;
    return roots;
  }
  function inAssistant(el) {
    if (!el || !el.ownerDocument) return false;
    const roots = assistantRoots();
    for (let i = 0; i < roots.length; i++) {
      if (roots[i] !== el.ownerDocument.body && roots[i].contains(el)) return true;
    }
    const hint = hintOf(el);
    return /创作助手|欢迎使用知乎/.test(hint);
  }
  function onAssistantSide(el) {
    try {
      const r = el.getBoundingClientRect();
      const vw = window.innerWidth || 1200;
      return r.left > vw * 0.62 && r.width > 0 && r.width < vw * 0.48;
    } catch (e) { return false; }
  }
  function shownLoose(el) {
    if (!el || el.nodeType !== 1) return false;
    const st = cssOf(el);
    if (!st || st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width >= 8 && r.height >= 8) return true;
    const cls = String(el.className || '');
    if (/public-DraftEditor-content|ProseMirror/.test(cls)) {
      const root = (el.closest && el.closest('.DraftEditor-root, .DraftEditor-editorContainer')) || el.parentElement;
      const rr = root && root.getBoundingClientRect ? root.getBoundingClientRect() : r;
      return rr.width >= 40 && rr.height >= 8;
    }
    return false;
  }
  function baiSide(el) {
    if (!el || !el.getBoundingClientRect) return false;
    try {
      const doc = el.ownerDocument || document;
      let frame = null;
      try { frame = doc.defaultView && doc.defaultView.frameElement; } catch (e) { frame = null; }
      const host = frame || el;
      const r = host.getBoundingClientRect();
      const vw = window.innerWidth || 1200;
      if (r.left > vw * 0.68 && r.width > 0 && r.width < vw * 0.45) return true;
    } catch (e) {}
    return false;
  }
  function pageBox(el) {
    try {
      const doc = el.ownerDocument || document;
      let frame = null;
      try { frame = doc.defaultView && doc.defaultView.frameElement; } catch (e) { frame = null; }
      return (frame || el).getBoundingClientRect();
    } catch (e) {
      return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
  }
  function wordCount() {
    let found = null;
    let bestLen = 9999;
    docs().forEach((doc) => {
      Array.from(doc.querySelectorAll('span, div, p, label, em, i, b, strong, a')).forEach((el) => {
        if (!visible(el)) return;
        if (isBaijiahao()) {
          if (baiSide(el)) return;
          const raw = String(el.innerText || '').replace(/\s+/g, ' ').trim();
          if (!raw || raw.indexOf('字数') < 0) return;
          const head = raw.slice(0, 24);
          const m = head.match(/字数\s*[:：]?\s*(\d+)/);
          if (!m) {
            const bare = raw.replace(/\s+/g, '');
            if (bare === '字数' || bare === '字数:' || bare === '字数：') {
              const nxt = el.nextElementSibling;
              const nt = nxt ? String(nxt.innerText || '').replace(/\s+/g, '') : '';
              const dm = nt.match(/^(\d{1,7})$/);
              if (dm && raw.length < bestLen) { found = Number(dm[1]); bestLen = raw.length; }
            }
            return;
          }
          if (raw.length < bestLen) { found = Number(m[1]); bestLen = raw.length; }
          return;
        }
        if (inAssistant(el)) return;
        const t = String(el.innerText || '').replace(/\s+/g, '');
        if (!t || t.length > 16 || t.indexOf('字数') < 0) return;
        const m = t.match(/字数[:：](\d+)/);
        if (m) found = Number(m[1]);
      });
    });
    return found;
  }
  function findZhihuTitle() {
    let best = null;
    let bestSc = 0;
    docs().forEach((doc) => {
      Array.from(doc.querySelectorAll('textarea, input')).forEach((el) => {
        if (!isField(el) || inAssistant(el) || onAssistantSide(el)) return;
        const ph = String(el.getAttribute('placeholder') || '');
        const hint = ph + ' ' + hintOf(el);
        if (!/请输入标题/.test(hint) && !(/标题/.test(hint) && !/搜索|评论|用户|密码/.test(hint))) return;
        if (/搜索|评论|密码/.test(hint)) return;
        if (!shownLoose(el)) return;
        const r = el.getBoundingClientRect();
        let sc = 20 + Math.min(10, r.width / 100);
        if (/请输入标题/.test(ph)) sc += 15;
        if (el.tagName === 'TEXTAREA') sc += 4;
        if (sc > bestSc) { bestSc = sc; best = el; }
      });
    });
    return best;
  }
  function bodyFromPlaceholder() {
    let found = null;
    docs().forEach((doc) => {
      if (found || !doc.body || !doc.createTreeWalker) return;
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node && !found) {
        const t = String(node.nodeValue || '').replace(/\s+/g, '');
        if (t === '请输入正文') {
          let p = node.parentElement;
          for (let i = 0; i < 6 && p && !found; i++) {
            const ed = p.querySelector('.public-DraftEditor-content, .ProseMirror, [contenteditable="true"], [contenteditable="plaintext-only"]');
            if (ed && !ed.contains(node) && !inAssistant(ed)) found = ed;
            p = p.parentElement;
          }
        }
        node = walker.nextNode();
      }
    });
    return found;
  }
  function findZhihuBody() {
    const ranked = [];
    docs().forEach((doc) => {
      Array.from(doc.querySelectorAll('.public-DraftEditor-content, .ProseMirror, [contenteditable="true"], [contenteditable="plaintext-only"]')).forEach((el) => {
        if (!el.isContentEditable) return;
        const cls = String(el.className || '');
        const strong = /public-DraftEditor-content|ProseMirror/.test(cls);
        if (inAssistant(el)) return;
        if (!strong && onAssistantSide(el)) return;
        if (!shownLoose(el)) return;
        const hint = hintOf(el);
        let sc = 0;
        if (/public-DraftEditor-content/.test(cls)) sc += 50;
        if (/ProseMirror/.test(cls)) sc += 40;
        if (/请输入正文/.test(hint)) sc += 30;
        if (el.getAttribute('role') === 'textbox') sc += 4;
        const r = el.getBoundingClientRect();
        sc += Math.min(8, (r.width * Math.max(r.height, 20)) / 60000);
        ranked.push({ el: el, sc: sc });
      });
    });
    ranked.sort((a, b) => b.sc - a.sc);
    if (ranked.length && ranked[0].sc >= 30) return ranked[0].el;
    const via = bodyFromPlaceholder();
    if (via && shownLoose(via) && !inAssistant(via)) return via;
    return null;
  }
  function findGenericFields() {
    let titleEl = null;
    let titleScore = 0;
    let bodyEl = null;
    let bodyScore = 0;
    docs().forEach((doc) => {
      Array.from(doc.querySelectorAll('input, textarea, [contenteditable="true"], [contenteditable=""]')).forEach((el) => {
        if (!visible(el) || !isField(el)) return;
        const hint = hintOf(el);
        const r = el.getBoundingClientRect();
        if (/标题/.test(hint) && !/搜索|评论|用户|密码/.test(hint)) {
          const sc = 10 + Math.min(8, r.width / 80);
          if (sc > titleScore) { titleScore = sc; titleEl = el; }
        }
      });
    });
    docs().forEach((doc) => {
      Array.from(doc.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""]')).forEach((el) => {
        if (el === titleEl || !visible(el)) return;
        if (!(el.isContentEditable || el.tagName === 'TEXTAREA')) return;
        const hint = hintOf(el);
        const r = el.getBoundingClientRect();
        let sc = Math.min(6, (r.width * r.height) / 80000);
        if (/正文|文章内容|请输入正文|写点什么|开始写作/.test(hint)) sc += 10;
        if (el.isContentEditable && r.height >= 120 && r.width >= 160) sc += 4;
        if (el.getAttribute('role') === 'textbox') sc += 2;
        if (sc > bodyScore) { bodyScore = sc; bodyEl = el; }
      });
    });
    return {
      titleEl: titleEl && titleScore >= 10 ? titleEl : null,
      bodyEl: bodyEl && bodyScore >= 4 ? bodyEl : null,
    };
  }
  function nodesOf(doc, selector) {
    const out = [];
    const seen = new Set();
    function pull(root, depth) {
      if (!root || !root.querySelectorAll || seen.has(root) || depth > 3) return;
      seen.add(root);
      let list = [];
      try { list = Array.from(root.querySelectorAll(selector)); } catch (e) { list = []; }
      for (let i = 0; i < list.length && i < 300; i++) out.push(list[i]);
      let all = [];
      try { all = Array.from(root.querySelectorAll('*')); } catch (e) { all = []; }
      for (let i = 0; i < all.length && i < 250; i++) {
        if (all[i].shadowRoot) pull(all[i].shadowRoot, depth + 1);
      }
    }
    pull(doc, 0);
    return out;
  }
  function editableKind(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName === 'INPUT') {
      const t = String(el.getAttribute('type') || 'text').toLowerCase();
      return t === 'text' || t === 'search' || t === '';
    }
    if (el.isContentEditable) return true;
    const ce = el.getAttribute && String(el.getAttribute('contenteditable') || '');
    return ce === 'true' || ce === 'plaintext-only' || ce === '';
  }
  function pseudoHolder(el) {
    try {
      const view = el.ownerDocument && el.ownerDocument.defaultView;
      if (!view || !view.getComputedStyle) return '';
      const before = String(view.getComputedStyle(el, '::before').content || '');
      const after = String(view.getComputedStyle(el, '::after').content || '');
      return (before + ' ' + after).replace(/["']/g, '');
    } catch (e) { return ''; }
  }
  function holderText(el) {
    const bits = [];
    const keys = ['placeholder', 'data-placeholder', 'aria-placeholder', 'aria-label'];
    function pull(node) {
      if (!node || !node.getAttribute) return;
      keys.forEach((k) => {
        const v = node.getAttribute(k);
        if (v) bits.push(v);
      });
    }
    pull(el);
    pull(el.parentElement);
    bits.push(pseudoHolder(el));
    if (el.parentElement) bits.push(pseudoHolder(el.parentElement));
    return bits.join(' ');
  }
  function findExact(exact) {
    const hits = [];
    function walk(root) {
      if (!root || !root.createTreeWalker) return;
      const base = root.nodeType === 9 ? root.body : root;
      if (!base) return;
      const walker = root.createTreeWalker(base, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      let guard = 0;
      while (node && guard < 8000) {
        guard += 1;
        const t = String(node.nodeValue || '').replace(/\s+/g, '');
        if (t === exact && node.parentElement) hits.push(node.parentElement);
        node = walker.nextNode();
      }
    }
    docs().forEach((doc) => {
      walk(doc);
      let all = [];
      try { all = Array.from(doc.querySelectorAll('*')); } catch (e) { all = []; }
      for (let i = 0; i < all.length && i < 600; i++) {
        if (all[i].shadowRoot) walk(all[i].shadowRoot);
      }
    });
    const out = [];
    hits.forEach((el) => {
      if (!el || !visible(el)) return;
      if (out.indexOf(el) < 0) out.push(el);
    });
    docs().forEach((doc) => {
      let nodes = [];
      try { nodes = Array.from(doc.querySelectorAll('button, a, span, div, p, label, em, strong')); } catch (e) { nodes = []; }
      for (let i = 0; i < nodes.length && i < 900; i++) {
        const el = nodes[i];
        if (!el || !visible(el) || out.indexOf(el) >= 0) continue;
        const t = String(el.innerText || '').replace(/\s+/g, '');
        if (t === exact) out.push(el);
      }
    });
    return out;
  }
  function frameEditable(fr) {
    if (!fr || fr.tagName !== 'IFRAME') return null;
    let doc = null;
    try { doc = fr.contentDocument; } catch (e) { doc = null; }
    if (!doc || !doc.body) return null;
    try {
      if (String(doc.designMode || '').toLowerCase() === 'on') return doc.body;
    } catch (e) {}
    if (editableKind(doc.body)) return doc.body;
    let inner = null;
    try {
      inner = doc.querySelector('[contenteditable="true"], [contenteditable="plaintext-only"], .ProseMirror, .public-DraftEditor-content, .ql-editor, [data-slate-editor="true"]');
    } catch (e) { inner = null; }
    if (inner && editableKind(inner)) return inner;
    return null;
  }
  function looksLikeArticleBody(el) {
    if (!el) return false;
    const hold = holderText(el);
    if (/请输入正文/.test(hold) && !/请输入标题/.test(hold)) return true;
    const r = el.getBoundingClientRect();
    if (r.height >= 160 && r.width >= 200) return true;
    const flat = norm(readVal(el));
    if (flat.length >= 180 && flat !== norm(title)) return true;
    return false;
  }
  function baiTitleCandidate(el) {
    if (!editableKind(el) || baiSide(el) || looksLikeArticleBody(el)) return false;
    const st = cssOf(el);
    if (st && (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0)) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 120) return false;
    if (r.height >= 8) return true;
    const hold = holderText(el);
    return /请输入标题|标题/.test(hold);
  }
  function docTop(el) {
    try {
      const view = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      return el.getBoundingClientRect().top + (view.scrollY || view.pageYOffset || 0);
    } catch (e) { return 0; }
  }
  function titleHeld(el, value) {
    return !!el && el.isConnected!==false && wrote(el,value);
  }
  function bodyKept(el, value) {
    return !!el && el.isConnected!==false && wrote(el,value);
  }
  function revealTitle(el) {
    if (!el || !el.getBoundingClientRect) return;
    try {
      const doc = el.ownerDocument || document;
      const view = doc.defaultView || window;
      const r = el.getBoundingClientRect();
      const vh = view.innerHeight || 800;
      if (r.height >= 8 && r.top >= 4 && r.top < 140 && r.bottom <= vh - 8) return;
      let parent = el.parentElement;
      while (parent && parent !== doc.body && parent !== doc.documentElement) {
        const st = cssOf(parent);
        const oy = st && (st.overflowY === 'auto' || st.overflowY === 'scroll');
        if (oy && parent.scrollHeight > parent.clientHeight + 24) {
          const pr = parent.getBoundingClientRect();
          parent.scrollTop += r.top - pr.top - 12;
          return;
        }
        parent = parent.parentElement;
      }
      const y = (view.scrollY || view.pageYOffset || 0) + r.top - 12;
      view.scrollTo(view.scrollX || view.pageXOffset || 0, Math.max(0, y));
    } catch (e) {}
  }
  function findBaijiahaoTitle() {
    const fieldSel = 'textarea, input, [contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""], [role="textbox"]';
    let marked = null;
    let markedTop = 1e9;
    findExact('请输入标题').forEach((marker) => {
      if (!marker || baiSide(marker)) return;
      const inside = marker.closest ? marker.closest(fieldSel) : null;
      const hit = (inside && baiTitleCandidate(inside)) ? inside : null;
      let chosen = hit;
      if (!chosen) {
        let p = marker.parentElement;
        for (let up = 0; up < 6 && p && !chosen; up++) {
          let list = [];
          try { list = Array.from(p.querySelectorAll(fieldSel)); } catch (e) { list = []; }
          for (let i = 0; i < list.length; i++) {
            if (baiTitleCandidate(list[i])) { chosen = list[i]; break; }
          }
          p = p.parentElement;
        }
      }
      if (!chosen) return;
      const top = docTop(chosen);
      if (top < markedTop) { markedTop = top; marked = chosen; }
    });
    if (marked) return marked;
    const smarts = findExact('智能标题');
    for (let s = 0; s < smarts.length; s++) {
      const btn = smarts[s];
      const br = btn.getBoundingClientRect();
      let p = btn.parentElement;
      for (let up = 0; up < 6 && p; up++) {
        let list = [];
        try { list = Array.from(p.querySelectorAll(fieldSel)); } catch (e) { list = []; }
        let best = null;
        let bestW = 0;
        for (let i = 0; i < list.length; i++) {
          const el = list[i];
          if (!baiTitleCandidate(el) || el === btn || (btn.contains && btn.contains(el))) continue;
          const r = el.getBoundingClientRect();
          if (r.left > br.left - 4) continue;
          const mid = r.top + Math.max(r.height, 8) / 2;
          const bmid = br.top + br.height / 2;
          if (Math.abs(mid - bmid) > 80) continue;
          if (r.width > bestW) { bestW = r.width; best = el; }
        }
        if (best) return best;
        p = p.parentElement;
      }
    }
    let hinted = null;
    let hintTop = 1e9;
    docs().forEach((doc) => {
      nodesOf(doc, fieldSel).forEach((el) => {
        if (!baiTitleCandidate(el)) return;
        const hold = holderText(el) + ' ' + hintOf(el);
        if (!/请输入标题/.test(hold) && !(/标题/.test(hold) && !/智能标题/.test(hold))) return;
        if (/搜索|评论|用户|密码|副标题|封面/.test(hold) && !/请输入标题/.test(hold)) return;
        const top = docTop(el);
        if (top < hintTop) { hintTop = top; hinted = el; }
      });
    });
    if (hinted) return hinted;
    const needle = norm(title).slice(0, 8);
    if (needle.length >= 4) {
      let valued = null;
      let bestTop = 1e9;
      docs().forEach((doc) => {
        nodesOf(doc, fieldSel).forEach((el) => {
          if (!baiTitleCandidate(el)) return;
          if (norm(readVal(el)).replace(/[\u200b\ufeff]/g, '').indexOf(needle) < 0) return;
          const top = docTop(el);
          if (top < bestTop) { bestTop = top; valued = el; }
        });
      });
      if (valued) return valued;
    }
    return null;
  }
  function findBaijiahaoBody(titleEl) {
    function reject(el) {
      if (!el || el === titleEl) return true;
      if (titleEl && el.contains && el.contains(titleEl)) return true;
      if (baiSide(el)) return true;
      const hold = holderText(el);
      if (/请输入标题/.test(hold) && !/请输入正文/.test(hold)) return true;
      return false;
    }
    const marks = findExact('请输入正文').filter((el) => !baiSide(el));
    for (let m = 0; m < marks.length; m++) {
      const ph = marks[m];
      const inside = ph.closest ? ph.closest('[contenteditable="true"], [contenteditable="plaintext-only"], textarea, .ProseMirror, .public-DraftEditor-content, .ql-editor, [data-slate-editor="true"]') : null;
      if (inside && editableKind(inside) && !reject(inside)) return inside;
      let p = ph.parentElement;
      for (let up = 0; up < 8 && p; up++) {
        let frames = [];
        try { frames = Array.from(p.querySelectorAll('iframe')); } catch (e) { frames = []; }
        let frameHit = null;
        let frameArea = 0;
        for (let i = 0; i < frames.length; i++) {
          const fr = frames[i];
          if (!visible(fr) || baiSide(fr)) continue;
          const ed = frameEditable(fr);
          if (!ed || reject(ed)) continue;
          const frb = fr.getBoundingClientRect();
          const pr = ph.getBoundingClientRect();
          const near = !(frb.bottom < pr.top - 50 || frb.top > pr.bottom + 180);
          if (!near || frb.width < 160) continue;
          const area = frb.width * Math.max(frb.height, 40);
          if (area > frameArea) { frameArea = area; frameHit = ed; }
        }
        if (frameHit) return frameHit;
        let list = [];
        try {
          list = Array.from(p.querySelectorAll('textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""], .ProseMirror, .public-DraftEditor-content, .ql-editor, [data-slate-editor="true"]'));
        } catch (e) { list = []; }
        let best = null;
        let bestArea = 0;
        const pr = ph.getBoundingClientRect();
        for (let i = 0; i < list.length; i++) {
          const el = list[i];
          if (!editableKind(el) || reject(el) || el === ph) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 140) continue;
          const near = !(r.bottom < pr.top - 40 || r.top > pr.bottom + 180);
          if (!near && r.height < 16) continue;
          const area = r.width * Math.max(r.height, 28);
          if (area > bestArea) { bestArea = area; best = el; }
        }
        if (best) return best;
        p = p.parentElement;
      }
    }
    const bodySel = 'textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""], .ProseMirror, .public-DraftEditor-content, .ql-editor, [data-slate-editor="true"]';
    let counter = null;
    let counterLen = 9999;
    docs().forEach((doc) => {
      Array.from(doc.querySelectorAll('span, div, p, label, em, strong, a')).forEach((el) => {
        if (!visible(el) || baiSide(el)) return;
        const raw = String(el.innerText || '').replace(/\s+/g, ' ').trim();
        if (!raw || raw.length > 24 || raw.indexOf('字数') !== 0) return;
        if (!/字数\s*[:：]?\s*\d+/.test(raw.slice(0, 16))) return;
        if (raw.length < counterLen) { counterLen = raw.length; counter = el; }
      });
    });
    let best = null;
    let bestSc = 0;
    function consider(el, box) {
      if (!el || reject(el)) return;
      const r = box || pageBox(el);
      if (r.width < 160) return;
      if (!(visible(el) || shownLoose(el) || (r.height >= 40 && r.width >= 200))) return;
      if (titleEl) {
        const tr = pageBox(titleEl);
        if (r.top + Math.min(r.height, 80) / 2 < tr.top + 8) return;
      }
      let sc = Math.min(16, (r.width * Math.max(r.height, 36)) / 28000);
      const hold = holderText(el) + ' ' + classText(el);
      if (/请输入正文/.test(hold)) sc += 36;
      if (/ql-editor|ProseMirror|DraftEditor|edui|news-editor|content-editor|editor-content/i.test(hold)) sc += 12;
      if (el.isContentEditable && r.width >= 200) sc += 6;
      if (counter) {
        const cr = counter.getBoundingClientRect();
        const gap = cr.top - r.bottom;
        if (gap >= -12 && gap < 240 && r.left < cr.right + 40 && r.right > cr.left - 40) sc += 18;
      }
      const flat = norm(readVal(el));
      const needle = norm(body).slice(0, 6);
      if (needle && flat && flat !== '请输入正文' && flat.indexOf(needle) >= 0) sc += 28;
      if (sc > bestSc) { bestSc = sc; best = el; }
    }
    docs().forEach((doc) => {
      if (doc !== document) {
        let frame = null;
        try { frame = doc.defaultView && doc.defaultView.frameElement; } catch (e) { frame = null; }
        if (frame && visible(frame) && !baiSide(frame)) {
          const ed = frameEditable(frame);
          if (ed) consider(ed, frame.getBoundingClientRect());
        }
      }
      nodesOf(doc, bodySel).forEach((el) => consider(el, null));
    });
    return bestSc >= 10 ? best : null;
  }
  function findBaijiahaoFields() {
    const titleEl = findBaijiahaoTitle();
    const bodyEl = findBaijiahaoBody(titleEl);
    return {
      titleEl: titleEl || null,
      bodyEl: bodyEl && bodyEl !== titleEl ? bodyEl : null,
    };
  }
  function findFields() {
    if (isBaijiahao()) return findBaijiahaoFields();
    const generic = findGenericFields();
    if (!isZhihu()) return generic;
    const zTitle = findZhihuTitle();
    let titleEl = zTitle;
    if (!titleEl && generic.titleEl && !inAssistant(generic.titleEl) && !onAssistantSide(generic.titleEl)) titleEl = generic.titleEl;
    return { titleEl: titleEl, bodyEl: findZhihuBody() };
  }
  function readVal(el) {
    if (!el) return '';
    if (el.isContentEditable) return String(el.innerText || el.textContent || '');
    return String(el.value || '');
  }
  function wrote(el, value) {
    const clean=s=>norm(s).replace(/[\u200b\ufeff]/g,'');
    const want=clean(value);
    return !!want && clean(readVal(el))===want;
  }
  function writeZhihuTitle(el, value) {
    const text = String(value || '').slice(0, 100);
    el.focus();
    try {
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(el, text);
      else el.value = text;
      try { el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })); } catch (e) {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) {}
    if (wrote(el, text)) return true;
    try {
      el.focus();
      el.select();
      (el.ownerDocument || document).execCommand('insertText', false, text);
    } catch (e) {}
    return wrote(el, text);
  }
  function writeZhihuBody(el, value) {
    const text = String(value || '');
    if (!text) return false;
    if (wrote(el, text)) return true;
    const doc = el.ownerDocument || document;
    function place(replace) {
      el.focus();
      try { el.click(); } catch (e) {}
      const sel = doc.getSelection ? doc.getSelection() : window.getSelection();
      if (!sel) return;
      const range = doc.createRange();
      const anchor = (!replace && el.querySelector && el.querySelector('[data-text="true"]')) || el;
      range.selectNodeContents(anchor);
      if (!replace) range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    try {
      place(false);
      doc.execCommand('insertText', false, text);
    } catch (e) {}
    if (wrote(el, text)) return true;
    try {
      place(true);
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'clipboardData', { value: dt });
      el.dispatchEvent(ev);
    } catch (e) {}
    return wrote(el, text);
  }
  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function bodyHtml(text) {
    return String(text || '').split(/\n/).map((line) => '<p>' + (escHtml(line) || '<br>') + '</p>').join('');
  }
  function copiesOf(el, value) {
    const needle = norm(value);
    const got = norm(readVal(el));
    if (!needle || !got) return 0;
    let n = 0;
    let from = 0;
    while (from < got.length && n < 4) {
      const at = got.indexOf(needle, from);
      if (at < 0) break;
      n += 1;
      from = at + needle.length;
    }
    return n;
  }
  function bodyWrote(el,value){return bodyKept(el,value);}
  function placeholderStillUp(el) {
    const marks = findExact('请输入正文').filter((node) => !baiSide(node));
    for (let i = 0; i < marks.length; i++) {
      const ph = marks[i];
      if (el && (ph === el || (el.contains && el.contains(ph)))) {
        const flat = norm(readVal(el));
        if (!flat || flat === '请输入正文') return true;
        continue;
      }
      return true;
    }
    return false;
  }
  function setNativeValue(el, text) {
    const doc = el.ownerDocument || document;
    const view = doc.defaultView || window;
    const proto = el.tagName === 'TEXTAREA' ? view.HTMLTextAreaElement.prototype : view.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, text);
    else el.value = text;
  }
  function publishLabel(el) {
    const t = norm(el && (el.innerText || el.textContent) || '');
    if (!t || t.length > 8) return false;
    return /^(发布|发表|预览|存草稿|定时发布|确认发布|确定发布|预览并发布)$/.test(t);
  }
  function focusEditor(el) {
    if (!el || publishLabel(el)) return;
    const doc = el.ownerDocument || document;
    const view = doc.defaultView || window;
    try {
      const frame = view.frameElement;
      if (frame && !publishLabel(frame)) frame.focus();
    } catch (e) {}
    try { if (view.focus) view.focus(); } catch (e) {}
    try { el.focus(); } catch (e) {}
    try { el.click(); } catch (e) {}
  }
  function writePlainField(el, value) {
    const text = String(value || '');
    const doc = el.ownerDocument || document;
    function apply(v, notify) {
      focusEditor(el);
      setNativeValue(el, v);
      if (!notify) return;
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
      try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    }
    apply('', false);
    apply(text, true);
    if (copiesOf(el, text) === 1) return true;
    if (copiesOf(el, text) > 1) {
      apply('', false);
      apply(text, false);
    }
    if (copiesOf(el, text) === 1) return true;
    try {
      focusEditor(el);
      if (el.select) el.select();
      doc.execCommand('insertText', false, text);
    } catch (e) {}
    if (copiesOf(el, text) > 1) {
      apply('', false);
      apply(text, false);
    }
    return copiesOf(el, text) === 1;
  }
  function writeBaijiahaoTitle(el, value) {
    const text = String(value || '');
    if (!text || !el || looksLikeArticleBody(el)) return false;
    if (titleHeld(el, text)) return true;
    revealTitle(el);
    const doc = el.ownerDocument || document;
    function notify() {
      try {
        el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      } catch (e) {
        try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e2) {}
      }
      try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    }
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      setNativeValue(el, text);
      notify();
      return titleHeld(el, text);
    }
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
    let replaced = false;
    try {
      const sel = doc.getSelection && doc.getSelection();
      if (sel) {
        const range = doc.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
        replaced = !!doc.execCommand('insertText', false, text);
      }
    } catch (e) {}
    if (!replaced || !titleHeld(el, text)) {
      try { el.textContent = text; } catch (e) {}
      notify();
    }
    if (!titleHeld(el, text) && norm(readVal(el)).split(norm(text)).length - 1 > 1) {
      try { el.textContent = text; } catch (e) {}
    }
    return titleHeld(el, text);
  }
  function writeBaijiahaoBody(el, value) {
    const text = String(value || '');
    if (!text || !el) return false;
    if (bodyKept(el, text)) return true;
    if (bodyWrote(el, text) && !placeholderStillUp(el)) {
      if (!(wordCount() > 0)) {
        try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
      }
      return true;
    }
    const doc = el.ownerDocument || document;
    function clearIt() {
      if (bodyKept(el,text)) return;
      focusEditor(el);
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
        setNativeValue(el, '');
        try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
        return;
      }
      try {
        const sel = doc.getSelection && doc.getSelection();
        if (sel) {
          const range = doc.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }
        doc.execCommand('delete', false, null);
      } catch (e) {}
    }
    clearIt();
    focusEditor(el);
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      setNativeValue(el, text);
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
      try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    } else {
      try { doc.execCommand('insertText', false, text); } catch (e) {}
    }
    if (bodyWrote(el, text) && copiesOf(el, text) > 1) {
      clearIt();
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') setNativeValue(el, text);
      else {
        try { el.textContent = text; } catch (e) {}
      }
    }
    if (bodyWrote(el, text)) return true;
    try {
      focusEditor(el);
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'clipboardData', { value: dt });
      el.dispatchEvent(ev);
    } catch (e) {}
    if (bodyWrote(el, text)) return true;
    try {
      const tops = [window];
      try {
        const view = doc.defaultView;
        if (view && view !== window) tops.push(view);
      } catch (e) {}
      try { if (window.top && window.top !== window) tops.push(window.top); } catch (e) {}
      for (let t = 0; t < tops.length; t++) {
        const UE = tops[t].UE;
        if (!UE || !UE.instants) continue;
        const ids = Object.keys(UE.instants);
        for (let i = 0; i < ids.length; i++) {
          const inst = UE.instants[ids[i]];
          if (!inst || typeof inst.setContent !== 'function') continue;
          inst.setContent(bodyHtml(text));
          if (bodyWrote(el, text)) return true;
        }
      }
    } catch (e) {}
    return bodyWrote(el, text);
  }
  function writeVal(el, value) {
    if (isBaijiahao() && el) {
      const fields = findFields();
      if (el === fields.titleEl) return writeBaijiahaoTitle(el, value);
      return writeBaijiahaoBody(el, value);
    }
    if (isZhihu() && el && el.isContentEditable) return writeZhihuBody(el, value);
    if (isZhihu() && el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')) return writeZhihuTitle(el, value);
    el.focus();
    if (el.isContentEditable) {
      try {
        const sel = el.ownerDocument.getSelection ? el.ownerDocument.getSelection() : window.getSelection();
        const range = el.ownerDocument.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
        el.ownerDocument.execCommand('insertText', false, value);
      } catch (e) {}
      if (!wrote(el, value)) {
        el.textContent = value;
        try { el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value })); } catch (e) {
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      return wrote(el, value);
    }
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return wrote(el, value);
  }
  function disabled(el) {
    if (el.disabled) return true;
    if (el.getAttribute('aria-disabled') === 'true') return true;
    return /(^|\s)(disabled|is-disabled)(\s|$)/.test(String(el.className || ''));
  }
  function editorNode(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    if (!el.closest) return false;
    return !!el.closest('[contenteditable="true"], [contenteditable="plaintext-only"], .ProseMirror, .public-DraftEditor-content, textarea');
  }
  function findCoverLabel() {
    let best = null;
    docs().forEach((doc) => {
      Array.from(doc.querySelectorAll('label, span, div, p, strong, em, h2, h3, h4')).forEach((el) => {
        if (best || !onScreen(el) || editorNode(el) || inAssistant(el)) return;
        const flat = norm(el.innerText || el.textContent || '');
        if (flat === '展示封面' || flat === '*展示封面' || flat === '＊展示封面') best = el;
      });
    });
    return best;
  }
  function starText(s) {
    const t = norm(s);
    return t === '*' || t === '＊' || t === '✱' || t === '✳' || t === '※';
  }
  function pseudoStar(el) {
    try {
      const view = el.ownerDocument && el.ownerDocument.defaultView;
      if (!view || !view.getComputedStyle) return false;
      const before = String(view.getComputedStyle(el, '::before').content || '');
      const after = String(view.getComputedStyle(el, '::after').content || '');
      return /[*＊✱✳※]/.test(before) || /[*＊✱✳※]/.test(after);
    } catch (e) { return false; }
  }
  function isStarNode(el) {
    if (!el || el.nodeType !== 1) return false;
    const tx = norm(el.innerText || el.textContent || '');
    if (starText(tx)) return true;
    if (pseudoStar(el) && tx.length <= 2) return true;
    const cls = String(el.className || '');
    if (/required|must|asterisk|(^|[\s_-])star([\s_-]|$)/i.test(cls)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.width <= 28 && r.height > 0 && r.height <= 28 && tx.length <= 2) return true;
    }
    return false;
  }
  function rowHasStarText(el) {
    if (!el || !el.childNodes) return false;
    const nodes = el.childNodes;
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].nodeType === 3 && /[*＊✱✳※]/.test(String(nodes[i].nodeValue || ''))) return true;
    }
    return false;
  }
  function coverMarked(label) {
    const flat = norm(label.innerText || label.textContent || '');
    if (flat.charAt(0) === '*' || flat.charAt(0) === '＊') return true;
    if (pseudoStar(label) || rowHasStarText(label) || isStarNode(label.previousElementSibling)) return true;
    const row = label.parentElement;
    if (!row) return false;
    if (pseudoStar(row) || rowHasStarText(row) || isStarNode(row.previousElementSibling)) return true;
    const rowFlat = norm(row.innerText || '').slice(0, 16);
    if (/^[*＊✱✳※]展示封面/.test(rowFlat)) return true;
    const kids = row.children || [];
    for (let k = 0; k < kids.length; k++) {
      if (isStarNode(kids[k])) return true;
      const sub = kids[k].children || [];
      for (let s = 0; s < sub.length && s < 4; s++) {
        if (isStarNode(sub[s])) return true;
      }
    }
    return false;
  }
  function coverPicked(label) {
    const doc = label.ownerDocument;
    const lr = label.getBoundingClientRect();
    const imgs = doc.querySelectorAll('img');
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i];
      if (!visible(img) || inAssistant(img) || editorNode(img)) continue;
      const src = String(img.currentSrc || img.getAttribute('src') || '');
      const hint = src + ' ' + String(img.className || '') + ' ' + String(img.getAttribute('alt') || '');
      if (!src || /^data:image\/svg/i.test(src)) continue;
      if (/placeholder|upload|add-icon|plus|icon-add|default-cover|empty/i.test(hint)) continue;
      const ir = img.getBoundingClientRect();
      if (ir.width < 40 || ir.height < 40 || ir.width > 520 || ir.height > 420) continue;
      const near = ir.top >= lr.top - 12 && ir.top <= lr.bottom + 340 && ir.left >= lr.left - 80 && ir.left <= lr.left + 680;
      if (near) return true;
    }
    const nodes = doc.querySelectorAll('div');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (!visible(el) || inAssistant(el) || editorNode(el)) continue;
      const ir = el.getBoundingClientRect();
      if (ir.width < 48 || ir.height < 48 || ir.width > 360 || ir.height > 280) continue;
      const near = ir.top >= lr.bottom - 8 && ir.top <= lr.bottom + 340 && ir.left >= lr.left - 40 && ir.left <= lr.left + 480;
      if (!near) continue;
      let bg = '';
      try { bg = String((doc.defaultView.getComputedStyle(el).backgroundImage) || ''); } catch (e) {}
      if (bg.indexOf('url(') < 0 || bg === 'none') continue;
      if (/data:image\/svg/i.test(bg)) continue;
      return true;
    }
    return false;
  }
  function isPublishText(t) {
    return t === '发布' || t === '发表' || t === '发布文章' || t === '发表文章' || t === '预览并发布';
  }
  function publishHits() {
    const hits = [];
    docs().forEach((doc) => {
      Array.from(doc.querySelectorAll('button, [role="button"], a, div, span')).forEach((el) => {
        if (!visible(el)) return;
        const t = norm(el.innerText || el.textContent || '');
        if (!isPublishText(t)) return;
        if (el.tagName === 'DIV' || el.tagName === 'SPAN') {
          const r = el.getBoundingClientRect();
          if (r.width < 36 || r.height < 16 || r.width > 280 || r.height > 80) return;
        }
        hits.push({ el: el, disabled: disabled(el) });
      });
    });
    return hits.filter((h) => !hits.some((other) => other.el !== h.el && other.el.contains(h.el)));
  }
  function pageText() {
    let text = '';
    docs().forEach((doc) => {
      text += '\n' + String(doc.body ? (doc.body.innerText || '') : '').slice(0, 8000);
    });
    return text;
  }
  function isWorkList(text, hasTitle) {
    if (hasTitle) return false;
    const flat = String(text || '').replace(/\s+/g, '');
    const hasManage = flat.indexOf('作品管理') >= 0 || flat.indexOf('内容管理') >= 0;
    const hasDraft = flat.indexOf('草稿箱') >= 0;
    const hasCount = /共\d+条内容/.test(flat);
    const hasStatusRows = flat.indexOf('查看数据') >= 0 && (flat.indexOf('已发布') >= 0 || flat.indexOf('审核中') >= 0);
    if (hasCount && (hasManage || hasDraft)) return true;
    if (hasManage && hasStatusRows) return true;
    return false;
  }
  function listStatus(text, want) {
    const flat = String(text || '').replace(/\s+/g, '');
    const needle = String(want || '').replace(/\s+/g, '');
    if (needle.length < 4) return 'none';
    const at = flat.indexOf(needle);
    if (at < 0) return 'none';
    const near = flat.slice(at + needle.length, at + needle.length + 80);
    if (/审核中/.test(near)) return 'review';
    if (/已发布/.test(near)) return 'published';
    if (/审核未通过|未通过|已驳回/.test(near)) return 'none';
    if (/审核/.test(near)) return 'review';
    return 'none';
  }
  if (phase === 'look') {
    const f = findFields();
    const text = pageText();
    const hasTitle = !!f.titleEl;
    const hits = publishHits();
    let path = '';
    try { path = String(location.pathname || '') + String(location.search || ''); } catch (e) {}
    const editorPath = /\/graphic\/publish|\/write|addarticle|creation\/article|\/edit/i.test(path);
    const managePath = !editorPath && /graphic\/articles|content-manage|manage\/content|content\/all/i.test(path);
    return {
      title: hasTitle,
      body: !!f.bodyEl,
      publish: hits.length,
      list: isWorkList(text, hasTitle) || (managePath && !hasTitle),
      listed: listStatus(text, title),
    };
  }
  if (phase === 'fields') {
    const f = findFields();
    return { title: !!f.titleEl, body: !!f.bodyEl };
  }
  if (phase === 'fill') {
    const f = findFields();
    if (isBaijiahao()) {
      if (!f.titleEl) return { ok: false, message: '找不到标题框' };
      if (!f.bodyEl) return { ok: false, message: '找不到正文编辑器' };
      if(!bodyKept(f.bodyEl,body)){
          if(norm(readVal(f.bodyEl)) && norm(readVal(f.bodyEl))!=='请输入正文')return {ok:false,message:'编辑器已有其他正文，请核对原稿'};
          writeBaijiahaoBody(f.bodyEl,body);
        }
        const current=findBaijiahaoFields();
        if(!bodyKept(current.bodyEl,body))return {ok:false,message:'正文回读与原稿不一致'};
        if(!current.titleEl)return {ok:false,message:'找不到标题框'};
        revealTitle(current.titleEl);
        if(!titleHeld(current.titleEl,title))writeBaijiahaoTitle(current.titleEl,title);
        if(!titleHeld(findBaijiahaoFields().titleEl,title))return {ok:false,message:'标题回读与原稿不一致'};
        return { ok: true };
    }
    if (!f.titleEl) return { ok: false, message: '找不到标题框' };
    if (!f.bodyEl) return { ok: false, message: '找不到正文编辑器' };
    if (!writeVal(f.titleEl, title)) return { ok: false, message: '标题没有写进编辑器' };
    if (!writeVal(f.bodyEl, body)) return { ok: false, message: '正文没有写进编辑器' };
    return { ok: true };
  }
  if (phase === 'findPublish') {
    const hits = publishHits();
    return { count: hits.length, enabled: hits.filter((h) => !h.disabled).length };
  }
  if (phase === 'clickPublish' || phase === 'confirm') {
    return { ok: false, clicked: false, ambiguous: false, message: '发布按钮只能由你自己点' };
  }
  if (phase === 'check') {
    let text = '';
    const notes = [];
    docs().forEach((doc) => {
      text += '\n' + String(doc.body ? (doc.body.innerText || '') : '').slice(0, 4000);
      Array.from(doc.querySelectorAll('[role="alert"], [class*="toast"], [class*="Toast"]')).forEach((el) => {
        if (!onScreen(el)) return;
        notes.push(norm(el.innerText || ''));
      });
    });
    const flat = text.replace(/\s+/g, '');
    const note = notes.join('');
    const seen = flat + note;
    const successHit = seen.match(/发布成功|发表成功|提交成功|已提交审核|发布完成/);
    if (successHit) {
      const around = seen.slice(Math.max(0, successHit.index - 8), successHit.index + successHit[0].length + 8);
      if (!/草稿/.test(around)) return { done: true, ok: true, message: '已发布' };
    }
    return { done: false };
  }
  if (phase === 'showTitle') {
    if (!isBaijiahao()) return { ok: true };
    const f = findBaijiahaoFields();
    if (f.titleEl) revealTitle(f.titleEl);
    return { ok: true, title: !!f.titleEl };
  }
  if (phase === 'readback') {
    const f = findFields();
    const words = wordCount();
    const wordN = words == null ? -1 : words;
    if (isBaijiahao()) {
      const titleOk = !!(f.titleEl && titleHeld(f.titleEl, title));
      const titleSeen = titleOk;
      const bodyOk = bodyKept(f.bodyEl,body);
      if (!titleSeen && !f.titleEl) {
        return { titleOk: false, bodyOk: false, titleSeen: false, missing: 'title', words: wordN };
      }
      if (!f.bodyEl) {
        return { titleOk: !!titleOk, bodyOk: false, titleSeen: !!titleSeen, missing: 'body', words: wordN };
      }
      return { titleOk: !!titleOk, bodyOk: !!bodyOk, titleSeen: !!titleSeen, missing: '', words: wordN };
    }
    if (!f.titleEl) return { titleOk: false, bodyOk: false, missing: 'title', words: wordN };
    if (!f.bodyEl) return { titleOk: false, bodyOk: false, missing: 'body', words: wordN };
    const titleOk = !!wrote(f.titleEl, title);
    const flat = norm(readVal(f.bodyEl));
    let bodyOk = !!wrote(f.bodyEl, body);
    if (!flat || flat === '请输入正文') bodyOk = false;
    
    return { titleOk: !!titleOk, bodyOk: !!bodyOk, words: wordN };
  }
  return { ok: false, message: '编辑页没有响应' };
}

async function pagePaintBlank(wc) {
  if (!wc || wc.isDestroyed()) return true;
  let img = null;
  try { img = await wc.capturePage(); } catch (e) { return false; }
  if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) return true;
  const size = typeof img.getSize === 'function' ? img.getSize() : null;
  if (!size || size.width < 20 || size.height < 20) return true;
  let small = img;
  try { small = img.resize({ width: 48, height: 32 }); } catch (e) {}
  let buf = null;
  try { buf = small.toBitmap(); } catch (e) { return false; }
  if (!buf || buf.length < 64) return false;
  const n = Math.floor(buf.length / 4);
  if (!n) return false;
  let sb = 0;
  let sg = 0;
  let sr = 0;
  for (let i = 0; i < buf.length; i += 4) {
    sb += buf[i];
    sg += buf[i + 1];
    sr += buf[i + 2];
  }
  const mb = sb / n;
  const mg = sg / n;
  const mr = sr / n;
  let diff = 0;
  for (let i = 0; i < buf.length; i += 4) {
    if (Math.abs(buf[i] - mb) > 24 || Math.abs(buf[i + 1] - mg) > 24 || Math.abs(buf[i + 2] - mr) > 24) diff += 1;
  }
  return (diff / n) < 0.012;
}

function waitLoad(wc, ms) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { wc.removeListener('did-finish-load', onFinish); } catch (e) {}
      try { wc.removeListener('did-fail-load', onFail); } catch (e) {}
      resolve(v);
    };
    const onFinish = () => finish('load');
    const onFail = (_e, code, _desc, _url, isMain) => {
      if (!isMain || Number(code) === -3) return;
      finish('fail');
    };
    const timer = setTimeout(() => finish('timeout'), ms);
    wc.on('did-finish-load', onFinish);
    wc.on('did-fail-load', onFail);
  });
}

async function runPublish(ctx) {
  const blocked = blockReason(ctx.platform);
  if (blocked) return { ok: false, stop: false, message: blocked };
  const gate = canStart(ctx.title, ctx.body, ['1']);
  if (gate) return { ok: false, stop: false, message: gate };
  const spec = EDITORS[ctx.platform];
  const wc = ctx.wc;
  const halted = () => !!(ctx.stopped && ctx.stopped());
  const closed = () => ({ ok: false, stop: true, message: '已关闭，没有点发布' });
  if (!wc || wc.isDestroyed()) return { ok: false, stop: false, message: '发文页没有打开' };
  ctx.place();

  const title = String(ctx.title || '');
  const body = String(ctx.body || '');
  const rawExec = ctx.exec;
  ctx.exec = (job) => rawExec(Object.assign({ platform: ctx.platform }, job || {}));
  const readPage = async () => {
    if (!wc || wc.isDestroyed()) return null;
    return ctx.exec({ phase: 'look', title: title });
  };
  const editorReady = (look) => !!(look && look.title && look.body && !look.list);

  async function loadEditor() {
    if (halted()) return 'stop';
    if (!wc || wc.isDestroyed()) return 'fail';
    const loaded = waitLoad(wc, 25000);
    try { await wc.loadURL(spec.url); } catch (e) {}
    const how = await loaded;
    if (halted()) return 'stop';
    if (how === 'fail' || wc.isDestroyed()) return 'fail';
    await ctx.sleep(800);
    if (halted()) return 'stop';
    if (wc.isDestroyed()) return 'fail';
    const url = wc.getURL() || '';
    if (ctx.isAuthUrl(url)) return 'auth';
    if (!hostOk(ctx.platform, url)) return 'host';
    return 'ok';
  }

  let opened = false;
  let sawHost = false;
  let lastLook = null;
  for (let attempt = 0; attempt < 3 && !opened; attempt++) {
    const how = await loadEditor();
    if (how === 'stop' || halted()) return closed();
    if (how === 'auth') return { ok: false, filled: false, stop: false, message: '账号未登录，已停在登录页' };
    if (how !== 'ok') continue;
    sawHost = true;
    const deadline = Date.now() + (ctx.platform === 'zhihu' ? 20000 : 12000);
    let listStreak = 0;
    while (Date.now() < deadline) {
      if (halted()) return closed();
      if (wc.isDestroyed()) return { ok: false, filled: false, stop: false, message: '发文页没有打开' };
      const url = wc.getURL() || '';
      if (ctx.isAuthUrl(url)) return { ok: false, filled: false, stop: false, message: '账号未登录，已停在登录页' };
      if (!hostOk(ctx.platform, url)) break;
      ctx.place();
      const look = await readPage();
      if (look && (look.title === true || look.title === false || look.body === true || look.body === false)) lastLook = look;
      if (editorReady(look)) {
        opened = true;
        break;
      }
      if (ctx.platform === 'toutiao' && look && look.list && !look.title) {
        listStreak += 1;
        if (listStreak >= 2) break;
      } else {
        listStreak = 0;
      }
      await ctx.sleep(700);
    }
  }
  if (halted()) return closed();
  if (!opened) {
    if (ctx.platform === 'toutiao' || !sawHost || (lastLook && lastLook.list && !lastLook.title)) {
      return { ok: false, filled: false, stop: false, message: '发文页没有打开' };
    }
    if (lastLook && lastLook.title && !lastLook.body) {
      return { ok: false, filled: false, stop: false, message: '找不到正文编辑器' };
    }
    if (lastLook && !lastLook.title) {
      return { ok: false, filled: false, stop: false, message: '找不到标题框' };
    }
    return { ok: false, filled: false, stop: false, message: '发文页没有打开' };
  }

  ctx.place();
  let back = null;
  let failReason = '';
  const rounds = ctx.platform === 'zhihu' ? 6 : (ctx.platform === 'baijiahao' ? 5 : 3);
  const fillEnd = Date.now() + (ctx.platform === 'zhihu' ? 15000 : (ctx.platform === 'baijiahao' ? 12000 : 9000));
  let tries = 0;
  while (tries < rounds && Date.now() < fillEnd) {
    tries += 1;
    if (halted()) return closed();
    const filled = await ctx.exec({ phase: 'fill', title: title, body: body });
    if (filled && filled.ok === false && filled.message) failReason = String(filled.message);
    await ctx.sleep(ctx.platform === 'zhihu' ? 800 : 500);
    if (halted()) return closed();
    back = await ctx.exec({ phase: 'readback', title: title, body: body });
    if (back && back.titleOk && back.bodyOk) break;
    await ctx.sleep(600);
  }
  if (halted()) return closed();
  if (ctx.platform === 'baijiahao' && wc && !wc.isDestroyed()) {
    try { await ctx.exec({ phase: 'showTitle', title: title }); } catch (e) {}
  }
  if (!back) {
    return { ok: false, filled: false, stop: false, message: failReason || '标题没有写进编辑器' };
  }
  if (ctx.platform === 'baijiahao') {
    if (!(back.titleOk && back.bodyOk)) {
      if (!back.bodyOk && (back.titleOk || back.titleSeen)) {
        const msg = back.missing === 'body' ? '找不到正文编辑器' : '正文没有写进编辑器';
        return { ok: false, filled: false, stop: false, message: msg };
      }
      if (!back.titleSeen && !back.titleOk && back.missing === 'title') {
        return { ok: false, filled: false, stop: false, message: '找不到标题框' };
      }
      if (!back.titleOk) {
        return { ok: false, filled: false, stop: false, message: '标题没有写进编辑器' };
      }
      const msg = back.missing === 'body' ? '找不到正文编辑器' : '正文没有写进编辑器';
      return { ok: false, filled: false, stop: false, message: msg };
    }
  } else if (!back.titleOk) {
    let msg = '标题没有写进编辑器';
    if (back.missing === 'title') msg = '找不到标题框';
    return { ok: false, filled: false, stop: false, message: msg };
  } else if (!back.bodyOk) {
    let msg = '正文没有写进编辑器';
    if (back.missing === 'body') msg = '找不到正文编辑器';
    return { ok: false, filled: false, stop: false, message: msg };
  }

  let still = null;
  for (let n = 0; n < 3; n++) {
    still = await readPage();
    if (still && still.list && !still.title) break;
    if (editorReady(still) || (still && still.title && still.body && !still.list)) break;
    await ctx.sleep(400);
  }
  if (!still || (still.list && !still.title) || !still.title || !still.body) {
    return { ok: false, filled: false, stop: false, message: '发文页没有打开' };
  }

  if (typeof ctx.onReady === 'function') {
    try { ctx.onReady(); } catch (e) {}
  }
  return { ok: true, filled: true, stop: false, message: '已填好，请你点发布' };
}

module.exports = {
  EDITORS,
  blockReason,
  canStart,
  shortMessage,
  viewKey,
  hostOk,
  pageRun,
  runPublish,
};
