'use strict';

// Injected by value into the creator home page. The caller owns origin/route checks.
function readProfile(expected) {
  // The coordinator may already have verified the owner in a separate frame.
  // Export the same self-contained parser without relying on a browser closure.
  if (expected === readProfile) return readOverview;
  function readOverview() {
    const stats = {}, conflicts = new Set();
    if (!document.body) return {stats};
    const dateOnly = 'time,[class*="year" i],.date,.date-label,.date-range,[datetime]';
    const ignore = '[data-owner="other"],nav,[role="navigation"],aside,article,svg,canvas,[hidden],[aria-hidden="true"],' +
      '[aria-busy="true"],[role="tooltip"],[class*="chart" i],[class*="axis" i],[class*="tick" i],' +
      '[class*="graph" i],[class*="legend" i],[class*="tooltip" i],[class*="skeleton" i],' +
      '[class*="calendar" i],.ad,.ads,[class^="ad-" i],[class*=" ad-" i],[class*="advert" i],' +
      '[class*="promo" i],[class*="banner" i],[aria-label*="广告"],[aria-label*="收益"],' +
      '[class*="income" i],[class*="revenue" i],[class*="earning" i],[class*="profit" i],' +
      '[class*="message" i],[class*="notice" i],[class*="recommend" i],[class*="activity" i],' +
      '[class*="latest" i],[class*="recent" i],[class*="article-card" i],[class*="archive-card" i],' +
      '.video-card,.article-item,.archive-item,.video-item,.article-list_wrap,.video-list,.work-list,' +
      '.user-info,.user-card,.account-info,.account-card,.profile-card';
    const foreign = new Set();
    const ink = el => ![getComputedStyle(el).color,getComputedStyle(el).webkitTextFillColor].some(c=>c==='rgba(0, 0, 0, 0)'||c.startsWith('rgba(')&&c.endsWith(', 0)'));
    const shown = el => ink(el) && !foreign.has(el) && !el.matches(ignore) &&
      Array.from(el.getClientRects()).some(r=>r.width>0 && r.height>0) &&
      (!el.checkVisibility || el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
    for (const el of document.body.querySelectorAll('h1,h2,h3,h4,[role="heading"],.title,span,div')) {
      if (el.childElementCount || !/^(?:最新稿件|最新作品|近期稿件|热门活动|活动推荐|消息中心|推荐稿件|广告|推广|收益|收益概览|收益数据|创作收益)$/.test(el.textContent.trim()) || !shown(el)) continue;
      let box = el.parentElement;
      while (box && box!==document.body && box.innerText.trim()===el.textContent.trim()) box=box.parentElement;
      if (box && box!==document.body && !box.matches('main,header') &&
          !/创作经营概览|视频数据|专栏数据/.test(box.innerText)) foreign.add(box);
    }
    const labels = new Map([['播放量','plays'],['总播放量','plays'],['粉丝数','fans'],['总粉丝数','fans'],
      ['点赞','likes'],['点赞数','likes'],['获赞','likes'],['投币','coin'],['投币数','coin'],['稿件数','works'],
      ['评论','comments'],['评论数','comments'],['评论量','comments'],['弹幕','bullet'],['弹幕数','bullet'],['弹幕量','bullet'],
      ['分享','share'],['分享数','share'],['分享量','share'],['分享次数','share'],
      ['收藏','save'],['收藏数','save'],['收藏量','save'],['收藏次数','save']]);
    const metricNames = [...labels.keys()].join('|');
    const pieces = new Map();
    const change = '[class*="delta" i],[class*="trend" i],[class*="increment" i],[class*="change" i],' +
      '[class*="rise" i],[class*="fall" i],[class*="compare" i],[class*="today" i]';
    function collect(el) {
      const parts = [];
      for (const child of el.childNodes) {
        if (child.nodeType === 3) {
          const value = child.nodeValue.replace(/[\u200b-\u200d\ufeff]/g,'').trim();
          if (value) parts.push(value);
        } else if (child.nodeType === 1 && !child.matches(dateOnly) && shown(child)) {
          const text = collect(child);
          // SVG/CSS arrows do not appear in text. Keep the delta as a boundary,
          // even when the numeric balance is missing.
          if (text) parts.push(child.matches(change) && /^(?:今日|昨日)?[▲△↑▼▽↓+＋−-]?[\d,，.万亿%]+$/.test(text.replace(/\s/g,''))
            ? '\u0001' : text);
        }
      }
      const text = parts.join('\n');
      pieces.set(el,text);
      return text;
    }
    const screen = collect(document.body);
    const compact = s => s.replace(/\s+/g,'');
    if (!compact(screen).includes('创作经营概览')) return {stats};
    if (/请(?:先|重新)?登录|扫码登录|登录(?:已)?(?:失效|过期)|安全验证|人机验证|请完成校验|请完成验证|正在切换账号|切换中/.test(compact(screen))) return {stats};
    const overlay = 'dialog,[role="dialog"],[aria-modal="true"],.login-panel,.login-box';
    for (const el of document.querySelectorAll(overlay)) {
      if (/登录|验证|校验/.test(pieces.get(el)||'')) return {stats};
    }
    // An active tab may describe a shared panel. Two unmarked tabs do not
    // establish which data set is currently displayed.
    const inactive = '[aria-selected="false"],[aria-current="false"],[aria-disabled="true"],[disabled],'+
      '.inactive,.disabled,.is-inactive,.is-disabled,.tab-inactive,.item--inactive';
    const active = '[aria-selected="true"],[aria-current="true"],.active,.selected,.is-active,'+
      '.tab-active,.is-selected,.item--active,.tab--active,.tab-selected,.item-active,.item--selected';
    const nodes = [...pieces.keys()];
    const headings = nodes.filter(el=>compact(pieces.get(el))==='视频数据' &&
      !Array.from(el.children).some(c=>compact(pieces.get(c)||'')==='视频数据'));
    if (headings.length!==1) return {stats};
    const heading = headings[0];
    if (heading.closest(inactive)) return {stats};
    let scope = heading.parentElement;
    const hasMetric = new RegExp(metricNames);
    while (scope && pieces.has(scope) && !hasMetric.test(pieces.get(scope))) scope=scope.parentElement;
    if (!scope || scope===document.body || !pieces.has(scope)) return {stats};
    const region = compact(pieces.get(scope));
    if (/最新稿件|最新作品|近\d+[日天]|过去\d+[日天]|本[周月年]|数据趋势|日期范围/.test(region)) return {stats};
    if (region.includes('专栏数据')) {
      const selected = heading.closest(active);
      if (!selected || compact(pieces.get(selected)||'')!=='视频数据') return {stats};
      if (nodes.some(el=>scope.contains(el) && compact(pieces.get(el))==='专栏数据' && el.closest(active))) return {stats};
    }
    const number = '(?:\\d{1,3}(?:[,，]\\d{3})+|\\d+)(?:\\.\\d+)?[万亿]?';
    const title = new RegExp('^('+metricNames+')(?:今日|昨日)?(?:\u0001|[▲△↑▼▽↓+＋−-]'+number+'%?)?$');
    const unsigned = new RegExp('^('+metricNames+')(?:今日|昨日)?'+number+'%?$');
    // An SVG or a CSS triangle contributes no text. Accept an unsigned change
    // only in the card's header, with a separate total below that header.
    function hasArrow(row) {
      for (const node of [row,...row.querySelectorAll('*')]) {
        if (node.closest('[hidden]') || (node.checkVisibility &&
            !node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))) continue;
        if (node.matches('svg,i:empty,.arrow,.triangle,.icon-up,.icon-down,.arrow-up,.arrow-down')) return true;
        for (const pseudo of [null,'::before','::after']) {
          const style=getComputedStyle(node,pseudo);
          if (pseudo && (style.content==='none'||style.content==='normal')) continue;
          if (style.display==='none'||style.visibility==='hidden'||style.opacity==='0') continue;
          if (/^[\x22']?[▲△↑▼▽↓][\x22']?$/.test(style.content) ||
              (parseFloat(style.borderLeftWidth)>0 && parseFloat(style.borderRightWidth)>0 &&
               (parseFloat(style.borderTopWidth)>0 || parseFloat(style.borderBottomWidth)>0) &&
               style.borderLeftColor==='rgba(0, 0, 0, 0)' && style.borderRightColor==='rgba(0, 0, 0, 0)')) return true;
        }
      }
      return false;
    }
    const count = new RegExp('^('+number+')([次人枚个条]?)$');
    const inline = new RegExp('^('+metricNames+')\\s*[:：]?\\s*('+number+'[次人枚个条]?)$');
    const units = {comments:'条次个',bullet:'条次个',share:'次个',save:'次个'};
    for (const el of nodes) {
      if (el===scope || !scope.contains(el) || el.closest('[class*="column-" i],.article-data,'+change)) continue;
      const parts = pieces.get(el).split('\n').map(s=>s.trim()).filter(Boolean);
      if (!parts.length || parts.length>12) continue;
      // Text-only totals are an exact label/value pair. For split cards,
      // require a distinct lower value, never the heading's adjacent change.
      const direct = parts.length===1 && !el.querySelector('svg,i,'+change) && inline.exec(parts[0]);
      if (!direct && parts.length===1) continue;
      const raw = direct ? direct[2] : parts.pop();
      const m = count.exec(raw);
      const caption = direct ? direct[1] : parts.join('').replace(/[\s?？\[\]【】()（）]/g,'');
      if (!m || /(?:今日|昨日)$/.test(caption) || (direct && hasArrow(el))) continue;
      const cells = Array.from(el.children).filter(child=>pieces.get(child));
      const last = cells.at(-1);
      let field = title.exec(caption);
      if (!field && !direct && cells.length===2 && pieces.get(last)===raw &&
          pieces.get(cells[0])===parts.join('\n')) {
        const changeLabel=unsigned.exec(caption);
        if (changeLabel && hasArrow(cells[0]) &&
            last.getBoundingClientRect().top>=cells[0].getBoundingClientRect().bottom-1) field=changeLabel;
      }
      if (!field) continue;
      if (!direct && last && pieces.get(last)===raw) {
        const first = cells.length>1 ? cells[0] : el;
        if (last.matches(change) || last.getBoundingClientRect().top <= first.getBoundingClientRect().top+2 ||
            hasArrow(last)) continue;
      } else if (!direct && !el.querySelector('br') && !el.innerText.includes('\n')) continue;
      const key = labels.get(field[1]);
      if (units[key] ? !units[key].includes(m[2]) : m[2]==='条') continue;
      const value = m[1].replace(/[,，]/g,'');
      const scale = value.endsWith('万') ? 4 : value.endsWith('亿') ? 8 : 0;
      const [whole,frac=''] = value.replace(/[万亿]/,'').split('.');
      if (frac.length>scale) continue;
      const n = Number(whole + frac.padEnd(scale,'0'));
      if (!Number.isSafeInteger(n) || n>1e14) continue;
      if (stats[key]!==undefined && stats[key]!==n) conflicts.add(key);
      if (scale && stats[key]===undefined) (stats.approx??={})[key]=value;
      if (!scale && stats.approx) delete stats.approx[key];
      stats[key]=n;
    }
    for (const key of conflicts) {
      delete stats[key];
      if (stats.approx) delete stats.approx[key];
    }
    if (stats.approx && !Object.keys(stats.approx).length) delete stats.approx;
    // Only the visible heading of the enclosing overview can date these metrics.
    // Read time elements as text here, never as counters or hidden datetime attributes.
    function asOf() {
      let group=heading.parentElement;
      while (group && group!==document.body && !compact(pieces.get(group)||'').includes('创作经营概览'))
        group=group.parentElement;
      if (!group || group===document.body) return;
      const text = node => {
        if (node.nodeType===3) return compact(node.nodeValue);
        if (node.nodeType!==1 || !shown(node)) return '';
        return Array.from(node.childNodes,text).join('');
      };
      const separate = 'section,main,[role="region"],.panel,[class$="-panel"],[class*="-panel "]';
      const headingTag = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
      let line='';
      for (const child of group.childNodes) {
        if (child.contains(heading)) break;
        const part=text(child);
        if (!part) continue;
        if (child.nodeType===1 && child.matches(separate)) {
          if (line) break;
          continue;
        }
        if (!line) {
          if (part.startsWith('创作经营概览')) line=part;
          continue;
        }
        if (child.nodeType===1 && (child.matches(headingTag) || child.querySelector(headingTag+','+separate))) break;
        if (!/^(?:统计截至|[:：]?\d{4}-|[（(]每日)/.test(part)) break;
        line+=part;
      }
      const m=/^创作经营概览统计截至[:：]?(\d{4}-\d\d-\d\d)(?:[（(]每日\d{1,2}(?:点|:\d\d)更新[）)])?$/.exec(line);
      if (!m || m[1].startsWith('0000-')) return;
      const d=new Date(m[1]+'T00:00:00Z');
      if (Number.isFinite(+d) && d.toISOString().slice(0,10)===m[1]) return m[1];
    }
    const overviewAsOf=Object.keys(stats).length ? asOf() : undefined;
    return overviewAsOf ? {stats,overviewAsOf} : {stats};
  }
  const empty = (identity = 'unknown') => ({identity, stats: {}});
  const clean = s => String(s ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').trim();
  const all = (el, selector) => Array.from(el.querySelectorAll(selector));
  if (!document.body) return empty();

  const visibility = new WeakMap();
  const visible = el => {
    if (!visibility.has(el)) visibility.set(el, isVisible(el));
    return visibility.get(el);
  };
  const ink = el => ![getComputedStyle(el).color,getComputedStyle(el).webkitTextFillColor].some(c=>c==='rgba(0, 0, 0, 0)'||c.startsWith('rgba(')&&c.endsWith(', 0)'));
  const whole = el => [el,...el.querySelectorAll('*')].every(part=>!part.textContent.trim()||visible(part)&&ink(part));
  function isVisible(el) {
    if (!ink(el)) return false;
    if (!Array.from(el.getClientRects()).some(r => r.width > 0 && r.height > 0)) return false;
    if (el.checkVisibility) return el.checkVisibility({opacityProperty:true, visibilityProperty:true,
      checkOpacity:true, checkVisibilityCSS:true});
    for (let n = el; n; n = n.parentElement) {
      const style = getComputedStyle(n);
      if (style.visibility !== 'visible' || style.opacity === '0') return false;
    }
    return true;
  }
  // Keep both Bilibili entry points aligned with the work and list selectors in bili-works.
  const content = '[data-owner="other"],nav,[role="navigation"],aside,[class*="activity" i],[class*="latest" i],[class*="recent" i],' +
    'article,.article-card,.video-card,.archive-card,.archive-item,.video-item,.article-item,' +
    '.article-list_wrap,.article-list,.archive-list,.video-list,.manuscript-list,.work-list,' +
    '[class*="article-card" i],[class*="video-card" i],[class*="archive-card" i],' +
    '[class*="article-item" i],[class*="video-item" i],[class*="archive-item" i],' +
    '.meta-title,.video-title,.article-title,.archive-title,.ad,.ads,.hot-list,.carousel,' +
    '[class*="work-item" i],[class*="manuscript-item" i],[class*="message" i],[class*="msg" i],' +
    '[class*="notice" i],[class*="inbox" i],[class*="comment" i],[class*="recommend" i],' +
    '[class*="suggest" i],[class*="rank" i],[class*="promo" i],[class*="advert" i],[class*="banner" i],' +
    '[class*="peer-" i],[class*="other-user" i],[class*="fans-list" i],[class*="follow-list" i],' +
    '[aria-label*="推荐"],[aria-label*="消息"],[aria-label*="私信"]';
  const excluded = content + ',[hidden],[aria-hidden="true"],[aria-busy="true"],[role="tooltip"],[role="listitem"],' +
    '[class*="tooltip"],[class*="skeleton"],[class*="loading"]';
  const foreign = new Set();
  for (const el of all(document.body, 'h1,h2,h3,h4,[role="heading"],.title,span,div')) {
    if (el.childElementCount || !/^(?:最新稿件|最新作品|近期稿件|热门活动|活动推荐|消息中心|推荐稿件)$/.test(clean(el.textContent)) || !visible(el)) continue;
    let box = el.parentElement;
    while (box && box!==document.body && box.innerText.trim()===el.textContent.trim()) box=box.parentElement;
    if (box && box!==document.body && !box.matches('main,header') &&
        !/创作经营概览|视频数据|专栏数据/.test(box.innerText)) foreign.add(box);
  }
  const unrelated = el => [...foreign].some(box=>box.contains(el));
  // innerText alone also includes transparent descendants. Keep cell boundaries for counts.
  function rendered(el, separator, omit, ignore, boundary) {
    const parts = [];
    for (const child of el.childNodes) {
      if (child.nodeType === 3) parts.push(child.nodeValue);
      else if (child.nodeType === 1 && !foreign.has(child) && !ignore?.has(child) && (!omit || !child.matches(omit)) && visible(child)) {
        // Keep a boundary even when the comparison label and its number are separate siblings.
        parts.push(boundary && child.matches(boundary) ? '\u0001' : rendered(child, separator, omit, ignore, boundary));
      }
    }
    return clean(parts.filter(Boolean).join(separator));
  }
  // Titles and descriptions are user content, not authentication prompts.
  const lines = rendered(document.body, '\n', content);
  const page = lines.replace(/\s+/g, '');
  const gated = all(document.body,'dialog,[role="dialog"],[aria-modal="true"],.login-panel,.login-box')
    .some(el=>visible(el) && !unrelated(el) && /登录/.test(rendered(el,'',content)));
  if (gated || /请(?:先|重新)?登录|扫码登录|登录后(?:查看|继续)|登录(?:已)?(?:失效|过期)|密码登录|短信登录|未登录|登录注册/.test(page) ||
      (!page.includes('创作经营概览') && /^\s*登\s*录\s*$/m.test(lines)))
    return {...empty(), error:'页面提示登录，请核对创作中心'};
  if (/切换中|正在切换账号|安全验证|安全校验|请(?:先)?(?:完成|进行)(?:安全|身份|人机)?(?:验证|校验)|人机验证|身份验证|滑动验证|拖动滑块|访问过于频繁|访问受限|验证后继续|验证码/.test(page))
    return {...empty(), error:'平台要求验证，请在官方后台确认'};

  // Require a dedicated signed-in user area. A matching string somewhere on the
  // page, including a link in a recommendation, never establishes ownership.
  const card = '.user-info,.user-card,.account-info,.account-card,.up-info,.up-card,.creator-info,' +
    '.creator-card,.profile-card,.user-panel,.header-user,.header-avatar,.userInfo,.userCard,' +
    '.home-user-info,.home-user,.userinfo,[aria-label="当前账号"],[aria-label="我的账号"]';
  const nameField = '.user-name,.user_name,.username,.userName,.nick-name,.nickname,.nickName,' +
    '.account-name,.up-name,.creator-name,.user-info-name,.user-info__name';
  const own = (root, selector) => all(root, selector).filter(el => visible(el) && !el.closest(excluded) && !unrelated(el));
  const cards = own(document.body, card);
  const names = new Set(), mids = new Set(), identityFields = new Set(), named = new Set(), identified = new Set();
  const navigation = s => /^(?:主站|哔哩哔哩|登录|退出登录|消息(?:中心)?|通知|私信|动态|投稿|首页|最新稿件|创作经营概览|视频数据|专栏数据|成为UP主的第\d+天)(?:[（(]?\d+\+?[）)]?)?$/i.test(s.replace(/\s/g,''));
  const validName = s => s && !navigation(s) && !/^(?:[-—_….\s]+|加载中[.…]*|未登录|未知(?:用户|账号)?|昵称|用户名|账号|我的主页|个人空间|我的空间|创作中心|null|undefined|N\/A)$/i.test(s);
  let ambiguousName=false;
  function addName(el, root) {
    if(!whole(el)){ambiguousName=true;return}
    identityFields.add(el);
    if (el.querySelector(card + ',' + excluded)) return;
    const text = rendered(el, '', excluded);
    const title = clean(el.getAttribute('title'));
    const prefix = text.replace(/(?:…|\.{3})+$/, '');
    const value = prefix && prefix !== text && title.startsWith(prefix) ? title : text;
    if (validName(value) && !/(?:…|\.{3})$/.test(value)) {
      names.add(value);
      if (root) named.add(root);
    }
  }
  for (const root of cards) {
    const local = selector => own(root, selector).filter(el => el.closest(card) === root);
    const fields = local(nameField);
    if (!fields.length) fields.push(...local('.name'));
    for (const el of fields) {
      if (!fields.some(parent => el !== parent && parent.contains(el))) addName(el, root);
    }
    for (const el of local('a[href]')) {
      if (el.querySelector(card)) continue;
      const m = clean(el.getAttribute('href')).match(/^(?:https:)?\/\/space\.bilibili\.com\/([1-9]\d*)\/?(?:[?#].*)?$/i);
      if (!m) continue;
      mids.add(m[1]);
      identified.add(root);
      if (!fields.length && !el.querySelector('img,svg')) addName(el, root);
    }
    const uid = rendered(root, '\n', excluded + ',' + card, identityFields);
    for (const match of uid.matchAll(/(?:^|\s)UID\s*[:：]?\s*([1-9]\d*)(?=\s|$)/gi)) {
      mids.add(match[1]);
      identified.add(root);
    }
  }
  for (const el of own(document.body, 'header .user-name,header .account-name,.header .user-name,.header .account-name')) {
    if (!el.closest(card)) addName(el);
  }
  if(ambiguousName)return empty();
  const aliases = new Set((Array.isArray(expected?.names) ? expected.names : [])
    .filter(x => typeof x === 'string').map(clean).filter(validName));
  const mid = clean(expected?.mid);
  if (names.size > 1 || mids.size > 1 || (mid && mids.size && !mids.has(mid)) ||
      (aliases.size && [...names].some(name => !aliases.has(name)))) return empty('mismatch');
  if (mid ? !/^[1-9]\d*$/.test(mid) || !mids.has(mid) : !aliases.size || !names.size) return empty();
  // Global evidence can veto a conflict, never supply the missing half of a card.
  // Even on first observation, an anonymous UID must not become a nickname's pin.
  const owners = new Set();
  for (const root of cards) {
    if (aliases.size && !named.has(root)) continue;
    if (mids.size && !identified.has(root)) continue;
    owners.add(root);
  }
  if (mids.size && !owners.size) return empty();
  if (page.includes('创作经营概览')) {
    const pageMetrics=readOverview();
    const result = {identity:'ok', stats:pageMetrics.stats};
    if(expected?.observeDate && pageMetrics.overviewAsOf)result.overviewAsOf=pageMetrics.overviewAsOf;
    if (expected?.observeUid && mids.size===1) result.observedMid=[...mids][0];
    return result;
  }

  const labels = {
    fans: '总粉丝数?|总粉丝量|粉丝总数|粉丝总量|累计粉丝数?|粉丝数?|粉丝量',
    likes: '(?:总|累计)(?:获赞|点赞)[数量]?|获赞总数|点赞总数|获赞[数量]?',
    plays: '(?:总|累计)播放(?:量|数|次数)?|播放总量|播放总数',
    works: '(?:总|累计)?(?:稿件|投稿|作品)[数量]|(?:稿件|投稿|作品)总[数量]|已发布稿件数'
  };
  const count = '((?:[0-9]{1,3}(?:[,，][0-9]{3})+|[0-9]+)(?:\\.[0-9]+)?\\s*[万亿]?)';
  const patterns = Object.entries(labels).map(([key, label]) => {
    const unit = {fans:'人', likes:'次', plays:'次', works:'[个篇件条]'}[key];
    const value = count + '\\s*' + unit + '?';
    return [key, new RegExp('^(?:' + label + ')\\s*[:：]?\\s*' + value + '$'),
      new RegExp('^' + value + '\\s*(?:' + label + ')$')];
  });
  const stats = {}, conflicts = new Set();
  function record(key, raw) {
    raw = raw.replace(/\s/g, '');
    const scale = raw.endsWith('亿') ? 8 : raw.endsWith('万') ? 4 : 0;
    const [integer, decimal = ''] = raw.replace(/[,，万亿]/g, '').split('.');
    if (decimal.length > scale) return;
    const value = Number(integer + decimal.padEnd(scale, '0'));
    if (!Number.isSafeInteger(value) || value > 1e14) return;
    if (stats[key] !== undefined && stats[key] !== value) conflicts.add(key);
    if (scale && stats[key] === undefined) (stats.approx ??= {})[key] = raw;
    if (!scale && stats.approx) delete stats.approx[key];
    stats[key] = value;
  }

  // Match a whole metric cell in either order. Never zip unrelated page lines.
  const auxiliary = /\u0001|[（(]?\s*(?:(?:相比|对比|较|比)?[今昨](?:日|天)|较[上前]|环比|同比|净增|新增|增量|涨粉|掉粉)/;
  const period = /(?:近|最近|过去)\s*\d+\s*[天日周月]|[本上当这][周月年]|(?:\d{1,4}[./月年-])?\d{1,2}[./月-]\d{1,2}日?\s*[-~～至到—]|日期范围|数据趋势/;
  const summary = '.data-overview,.data-summary,.data-panel,.data-center,.home-data,.account-stats,' +
    '.user-stats,.user-data,.profile-stats,.data-card,.stats-card,.overview,.total-data,.data-statistics,' +
    '[aria-label="数据总览"],[aria-label="账号数据"]';
  const change = '[class*="trend"],[class*="delta"],[class*="change"],' +
    '[class*="increment"],[class*="compare"],[class*="yesterday"],[class*="today"]';
  const skip = excluded + ',' + change;
  function pair(head) {
    for (const [key, before, after] of patterns) {
      const match = head.match(before) || head.match(after);
      if (match) return [key, match[1]];
    }
  }
  function scan(el) {
    const text = rendered(el, '\n', excluded + ',' + card, identityFields, change);
    if (!text || period.test(text)) return;
    const index = text.search(auxiliary);
    if (index === 0) return;
    const head = (index < 0 ? text : text.slice(0, index)).trim();
    const metric = pair(head);
    if (metric) {
      record(...metric);
      if (index < 0) return;
    }
    // A flat strip is safe only when every cell forms a complete pair.
    // Never slide a window past a placeholder to find a number farther away.
    const cells = head.split(/\n+/).map(clean).filter(Boolean);
    if (!metric && cells.length >= 4 && cells.length % 2 === 0) {
      const pairs = [];
      for (let i = 0; i < cells.length; i += 2) pairs.push(pair(cells[i] + ' ' + cells[i+1]));
      if (pairs.every(Boolean)) {
        for (const p of pairs) record(...p);
        if (index < 0) return;
      }
    }
    for (const child of el.children) {
      if (identityFields.has(child) || child.matches(skip + ',' + card) || !visible(child)) continue;
      if (child.matches('h1,h2,h3,h4,[role="heading"],.title') &&
          auxiliary.test(rendered(child, '', skip))) break;
      scan(child);
    }
  }
  for (const root of own(document.body, card + ',' + summary)) {
    if (root.closest(skip)) continue;
    if (root.matches(card)) {
      if (!owners.has(root)) continue;
    } else if (root.parentElement.closest(card + ',' + summary)) continue;
    const heading = root.previousElementSibling;
    if (heading && visible(heading) && heading.matches('h1,h2,h3,h4,[role="heading"],.title')) {
      const title = rendered(heading, '', excluded);
      if (period.test(title) || auxiliary.test(title)) continue;
    }
    scan(root);
  }
  for (const key of conflicts) {
    delete stats[key];
    if (stats.approx) delete stats.approx[key];
  }
  if (stats.approx && !Object.keys(stats.approx).length) delete stats.approx;
  // This value is kept within one read to detect a same-name account change.
  if(expected?.observeUid&&mids.size===1)return {identity:'ok',stats,observedMid:[...mids][0]};
  return {identity:'ok', stats};
}

module.exports = {readProfile, readOverview:readProfile(readProfile)};
