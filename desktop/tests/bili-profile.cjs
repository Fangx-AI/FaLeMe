'use strict';

// Run with Playwright on NODE_PATH and Chromium installed:
// node --test tests/bili-profile.cjs
// Synthetic layouts only. No platform navigation, saved sessions or network.
const assert = require('node:assert/strict');
const {test, before, after} = require('node:test');
const {chromium} = require('playwright');
const {readProfile} = require('../app/main/bili-profile');

let browser, page, context, requests = 0;
before(async () => {
  const executablePath = process.env.BROWSER_BIN || chromium.executablePath();
  browser = await chromium.launch({headless:true, executablePath,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  context = await browser.newContext({offline:true, serviceWorkers:'block'});
  await context.route('**/*', route => { requests++; return route.abort(); });
  page = await context.newPage();
});
after(async () => {
  try { await context?.close(); } finally { await browser?.close(); }
  assert.equal(requests, 0);
});

const name = '虚构样例甲';
const uid = '999999999990001';
const card = (content = '', nick = name) =>
  '<div class="user-info"><b class="user-name">' + nick + '</b>' + content + '</div>';
const panel = content => '<section class="data-overview">' + content + '</section>';
const link = id => '<a href="//space.bilibili.com/' + id + '/?mock=1">我的空间</a>';
const ok = stats => ({identity:'ok', stats});
const unknown = {identity:'unknown', stats:{}};
const mismatch = {identity:'mismatch', stats:{}};
async function read(html, expected = {names:[name]}) {
  await page.setContent('<meta charset="utf-8"><body>' + html + '</body>');
  assert.equal(page.url(), 'about:blank');
  // Serialize just like the isolated Electron page, with no Node globals.
  return page.evaluate('(' + readProfile.toString() + ')(' + JSON.stringify(expected) + ')');
}

test('本人卡片 + 概览，支持正反顺序、嵌套、精确零、千位和小数缩写', async () => {
  const html = card('<div><span>粉丝数</span><b>1.23<i>万</i></b><small>昨日 +32</small></div>') +
    panel('<div>总播放量：1.02亿次</div><div><b>3，451</b> 总获赞</div><div>稿件数 0</div>');
  assert.deepEqual(await read(html, {names:['虚构别名', name]}),
    ok({fans:12300, plays:102000000, works:0, likes:3451, approx:{fans:'1.23万', plays:'1.02亿'}}));
  assert.deepEqual(await read(card('<div>0 粉丝</div><div>累计投稿量 12</div>')), ok({fans:0, works:12}));
  assert.deepEqual(await read(card('<div>总粉丝数 1,003人 昨日新增 4</div>')), ok({fans:1003}));
});

test('只有明确的本人身份可解锁指标，精确匹配短名字，不跨卡片借用身份', async () => {
  const stats = panel('<div>总粉丝 33</div>');
  const other = '<div class="recommend">' + card('<div>粉丝 91</div>') + link(uid) + '</div>';
  assert.deepEqual(await read(other + stats + '<h2>' + name + '</h2>'), unknown);
  assert.deepEqual(await read(card('', name + '乙') + other + stats), mismatch);
  assert.deepEqual(await read(card('', '甲乙') + stats, {names:['甲']}), mismatch);
  assert.deepEqual(await read(card('', '甲') + stats, {names:['甲']}), ok({fans:33}));
  assert.deepEqual(await read(card() + card('', '虚构样例乙') + stats), mismatch);
  assert.deepEqual(await read(card() + stats, {names:[]}), unknown);
  assert.deepEqual(await read(card() + other + stats), ok({fans:33}));
  assert.deepEqual(await read('<header><span class="account-name">' + name + '</span></header>' + stats), ok({fans:33}));
});

test('只读通过身份核验的账号卡片，忽略缺少身份的另一张卡和占位昵称', async () => {
  const other = '<div class="user-card"><b class="user-name">--</b><div>粉丝 88</div></div>';
  assert.deepEqual(await read(card('<div>总获赞 15</div>') + other), ok({likes:15}));
  assert.deepEqual(await read(card('<div>总获赞 15</div>') + panel(other)), ok({likes:15}));
  const title = '<div class="user-info"><span class="username" title="' + name + '">虚构…</span>' +
    '<div><span class="name">粉丝数</span><b>24</b></div></div>';
  assert.deepEqual(await read(title), ok({fans:24}));
  assert.deepEqual(await read(title.replace('虚构…', '…')), unknown);
});

test('指定 MID 时核对可见空间链接或 UID，不用昵称或其他链接代替', async () => {
  const expected = {names:[name], mid:uid};
  const content = '<div>粉丝数 48</div>';
  assert.deepEqual(await read(card(content + link(uid)), expected), ok({fans:48}));
  assert.deepEqual(await read(card(content + '<div>UID：' + uid + '</div>'), expected), ok({fans:48}));
  assert.deepEqual(await read(card(content + link(uid + '1')), expected), mismatch);
  assert.deepEqual(await read(card(content + link(uid), '虚构样例乙'), expected), mismatch);
  assert.deepEqual(await read(card(content) + link(uid), expected), unknown);
  assert.deepEqual(await read(card(content + link(uid).replace('.com/', '.com.invalid/')), expected), unknown);
  assert.deepEqual(await read(card(content + '<div hidden>' + link(uid) + '</div>'), expected), unknown);
  assert.deepEqual(await read(card(content + link(uid).replace('我的空间', '')), expected), unknown);
  assert.deepEqual(await read('<div class="user-card">' + link(uid) + content + '</div>',
    {names:[], mid:uid}), ok({fans:48}));
});

test('隐藏字段、透明内容、文章和推荐的数字不参与判断', async () => {
  const notMine = card('<div>总粉丝 888</div>', '虚构样例乙');
  const html = '<div hidden>' + notMine + '</div><div style="opacity:0">' + notMine + '</div>' +
    '<article>' + notMine + '</article>' + card('<div>粉丝<span style="visibility:hidden">91</span>0</div>') +
    '<div class="rank-list">' + panel('<div>总播放 88</div>') + '</div>' +
    '<div class="video-card">' + panel('<div>总获赞 31</div>') + '</div><div>总播放量 277</div>';
  assert.deepEqual(await read(html), ok({fans:0}));
  assert.deepEqual(await read('<div style="display:none">' + card() + '</div>' + panel('粉丝数 10')), unknown);
});

test('占位符、非整数、符号、百分比、日期、日增和区间数据一律不作累计值', async () => {
  for (const value of ['--','—','…','暂无','加载中','+35','-22','4%','约 20','1.2','2,55','12/24',
    '9999999999999999999','-- 昨日 +7','昨日 8','今日新增 9','较昨日 12','净增 5']) {
    assert.deepEqual(await read(card('<div>粉丝数 ' + value + '</div>')), ok({}), value);
  }
  for (const heading of ['昨日','今日数据','近 7 天','过去30日','12.01 - 12.28','2026-01-01 至 2026-02-01','昨日新增']) {
    assert.deepEqual(await read(card() + panel('<h3>' + heading + '</h3><div>粉丝数 17</div><div>稿件数 3</div>')), ok({}), heading);
  }
  assert.deepEqual(await read(card('<div>粉丝数</div><div>昨日新增</div><div>53</div>')), ok({}));
  assert.deepEqual(await read(card('<div>粉丝数 --</div><div>昨日新增 10</div><div>播放量 33</div>')), ok({}));
  for (const placeholder of ['--','加载中…','未登录','昵称']) {
    const result = await read(card('<div>粉丝数 77</div>', placeholder), {names:[placeholder]});
    assert.equal(result.identity, 'unknown');
    assert.deepEqual(result.stats, {});
  }
});

test('逐项读取多张卡片，不把增量、辅助文本或昵称作为总数', async () => {
  const rows = '<div>总粉丝 107 昨日 +5</div><div>总播放量 1011 较昨日 +23</div>' +
    '<div>稿件数 14</div><div>总获赞 120 <small class="delta">2</small></div>';
  assert.deepEqual(await read(card() + panel(rows)), ok({fans:107, plays:1011, works:14, likes:120}));
  assert.deepEqual(await read(card('<div><span>粉丝数</span><span class="delta">72</span></div>')), ok({}));
  assert.deepEqual(await read(card('', '粉丝999'), {names:['粉丝999']}), ok({}));
  assert.deepEqual(await read(card('<section><strong>昨日新增</strong><div>粉丝数 33</div></section>')), ok({}));
  assert.deepEqual(await read(card() + '<section><h3>近7天</h3>' + panel('粉丝数 25') + '</section>'), ok({}));
});

test('相邻标签与数值需要同一账号卡片，不能跨越其他标签或日期', async () => {
  assert.deepEqual(await read(card('<span>粉丝数</span><b>200</b><span>稿件总数</span><b>2</b>')), ok({fans:200, works:2}));
  assert.deepEqual(await read(card('<span>粉丝数</span><b>昨日</b><span>200</span>')), ok({}));
  assert.deepEqual(await read(card('<span>粉丝数</span><span>昨日新增</span><b>14</b>')), ok({}));
  assert.deepEqual(await read(card('<span>粉丝数</span><span class="yesterday">昨日新增</span><b>14</b>')), ok({}));
  assert.deepEqual(await read(card('<div><span class="today">今日</span><div>粉丝数 14</div></div>')), ok({}));
  assert.deepEqual(await read(card('<span>粉丝数</span><span>--</span><b>14</b>')), ok({}));
});

test('冲突数字留空，一致时保留精确值', async () => {
  assert.deepEqual(await read(card('<div>粉丝数 1.2万</div>') + panel('<div>总粉丝 13000</div><div>获赞 3</div>')), ok({likes:3}));
  assert.deepEqual(await read(card('<div>粉丝数 1.2万</div>') + panel('<div>总粉丝 12000</div>')), ok({fans:12000}));
});

test('可见登录与验证提示优先，错误消息不带页面数据', async () => {
  for (const prompt of ['请先登录','请重新登录','扫码登录','登录','安全验证','请完成校验','拖动滑块','访问过于频繁']) {
    const result = await read(card('<div>粉丝数 77</div>') + '<button>' + prompt + '</button>');
    assert.equal(result.identity, 'unknown');
    assert.deepEqual(result.stats, {});
    assert.match(result.error, /登录|验证/);
    assert.ok(!result.error.includes(name) && !result.error.includes('77'));
  }
  assert.deepEqual(await read(card('<div>粉丝数 77</div>') + '<div style="opacity:0">扫码登录</div>'), ok({fans:77}));
});

// Evaluate only the actual serialized login script. Never load Electron or open a site.
const electronSource = require('node:fs').readFileSync(require.resolve('../app/main/electron-main.js'), 'utf8');
const start = electronSource.indexOf('function readWeiboUid(');
const end = electronSource.indexOf('function personalName(', start);
assert.ok(start >= 0 && end > start);
const profileScript = new Function(electronSource.slice(start, end) + '\nreturn PROFILE_SCRIPT;')();
async function login(html, path = '/platform/home') {
  await page.setContent('<meta charset="utf-8"><body>' + html + '</body>');
  assert.equal(page.url(), 'about:blank');
  return page.evaluate(({script,path}) => new Function('location', 'return ' + script)(
    new URL('https://member.bilibili.com' + path)), {script:profileScript,path});
}

const observed = {names:[name], observeUid:true};
const pinned = {...observed, mid:uid};
const uidText = id => '<div>UID：' + id + '</div>';
const anonymous = content => '<div class="user-card">' + content + '</div>';

test('稿件、消息、推荐均不能充当登录身份、绑定来源或累计指标', async () => {
  for (const cls of ['article-card','video-card','archive-card','archive-item','video-item','article-item',
    'article-list_wrap','article-list','archive-list','video-list','manuscript-list','work-list','meta-title',
    'video-card-author','archive-item-author','article-card__author',
    'message-item','msg-list','private-message','notice','comment-item','recommend-list','RecommendCard',
    'suggestion','rank-list','promo','hot-list','carousel']) {
    const other = '<div class="' + cls + '">' + card(link(uid) + '<div>粉丝数 11</div>') +
      panel('总播放量 123') + '</div>';
    assert.deepEqual(await read(other + panel('粉丝数 77'), observed), unknown, cls);
    assert.equal((await login(other)).confident, false, cls);
    assert.deepEqual(await read(card('<div>粉丝数 9</div>') + other, observed), ok({fans:9}), cls);
    const actual = name + '72';
    const verified = await login(other + card('', actual));
    assert.equal(verified.confident, true, cls);
    assert.equal(verified.name, actual, cls);
  }
});

test('昵称卡片不能借用其他卡片的 UID 或空间链接，跨层级、跨顺序也不行', async () => {
  for (const proof of [link(uid),uidText(uid)]) {
    const other = anonymous(proof + '<div>粉丝数 91</div>');
    const header = '<header><span class="account-name">' + name + '</span></header>';
    for (const html of [card()+other, other+card(), card(other), anonymous(proof+card()), header+other]) {
      assert.deepEqual(await read(html + panel('粉丝数 77'), pinned), unknown, html);
      assert.deepEqual(await read(html + panel('粉丝数 77'), observed), unknown, html);
      assert.equal((await login(html)).confident, false, html);
    }
    assert.deepEqual(await read(other, {names:[], mid:uid, observeUid:true}), {...ok({fans:91}),observedMid:uid});
    assert.deepEqual(await read(other, observed), unknown);
    assert.deepEqual(await read(other, {names:[], mid:uid+'7'}), mismatch);
    assert.equal((await login(other)).confident, false);
  }
});

test('昵称与编号必须在同一张本人卡片内一致，拒绝同名换号及相互矛盾的编号', async () => {
  const one = card(uidText(uid) + link(uid) + '<div>粉丝数 0</div>');
  const two = card(uidText(uid+'1'));
  assert.deepEqual(await read(one, observed), {...ok({fans:0}),observedMid:uid});
  assert.deepEqual(await read(one, pinned), {...ok({fans:0}),observedMid:uid});
  assert.equal((await login(one)).name, name);
  assert.deepEqual(await read(two, pinned), mismatch);
  assert.deepEqual(await read(one+two, observed), mismatch);
  assert.deepEqual(await read(card(link(uid)+uidText(uid+'2')), observed), mismatch);
  assert.equal((await login(one+two)).confident, false);
  assert.equal((await login(card(link(uid)+uidText(uid+'2')))).confident, false);
});

test('真实登录脚本保留昵称末尾数字，排除隐藏姓名、登录页和跨卡片干扰', async () => {
  const nick = name + '007';
  const html = card('', nick) + '<div hidden>' + card() + '</div>';
  const result = await login(html);
  assert.equal(result.confident, true);
  assert.equal(result.name, nick);
  assert.equal(result.visibleName, true);
  assert.equal((await login(card() + card('',nick))).confident, false);
  assert.equal((await login(html, '/login')).confident, false);
  assert.equal((await login(html + '<button>扫码登录</button>')).confident, false);
  assert.equal((await login('<div class="message-item">扫码登录</div>' + html)).name, nick);
  assert.equal((await login('<header><span class="account-name">'+nick+'</span></header>')).name, nick);
});

// Structurally simulated home page. All dates, names and counts are invented.
const nav = '<header><nav><span class="user-name">主站</span><button>登录</button>' +
  '<span class="account-name">消息 39</span></nav><span>成为UP主的第 853 天</span></header>';
const latest = '<section><h3>最新稿件</h3>' + card(link(uid+'8'), '虚构稿件作者') +
  '<p>请先登录</p><div class="data-card">粉丝数 701</div></section>';
const tiles = '<div><div>播放量 <span>▲3,189</span></div><b>685,412</b></div>' +
  '<div><div>粉丝数 <span>今日▲16</span><i>?</i></div><b>4,926</b></div>' +
  '<div><div>点赞 <span class="delta">▼36</span></div><b>2.84万</b></div>' +
  '<div><div>投币 <span>▲8</span></div><b>0</b></div>';
const totals = {plays:685412, fans:4926, likes:28400, coin:0, approx:{likes:'2.84万'}};
const articlePane = '<section><h3>专栏数据</h3><div class="data-card">粉丝数 887</div>' +
  '<div><div>播放量 ▲7</div><b>19,051</b></div></section>';
const overview = (body=tiles, extra=articlePane) =>
  '<section class="data-overview"><h2>创作经营概览</h2><small>统计截至 2025-04-13（每日12点更新）</small>' +
  '<section><h3>视频数据</h3>' + body + '</section>' + extra + '</section>';
const frame = (body=tiles) => nav + card(link(uid)) + latest + overview(body) +
  '<aside class="activity"><button>扫码登录</button><div class="user-info"><b class="name">活动入口</b></div></aside>';

test('经营概览只取视频卡片下行总数，不取旁边增量、年份、专栏或最新稿件', async () => {
  assert.deepEqual(await read(frame(),pinned), {...ok(totals),observedMid:uid});
  assert.deepEqual(await read(card()+overview()),ok(totals));
  assert.equal((await login(frame())).name,name);
});

test('站内导航、活跃天数、消息、稿件和头像都不能代替本人昵称', async () => {
  for (const label of ['主站','消息','消息 39','最新稿件','成为UP主的第 853 天','创作经营概览']) {
    const html = '<header><span class="user-name">'+label+'</span></header>' + overview();
    assert.deepEqual(await read(html,{names:[label]}),unknown,label);
    assert.equal((await login(html)).confident,false,label);
  }
  const onlyNav = nav + latest + '<div class="header-avatar"><span>头像</span></div>' + overview();
  assert.deepEqual(await read(onlyNav,{names:['虚构稿件作者']}),unknown);
  assert.equal((await login(onlyNav)).confident,false);
  assert.deepEqual(await read(frame(),{names:['另一个虚构昵称'],mid:uid}),mismatch);
});

test('概览的正常导航登录按钮不表示登录失效，明确登录和验证提示仍阻止读取', async () => {
  assert.deepEqual(await read(nav + card() + overview()),ok(totals));
  for (const prompt of ['请先登录','扫码登录','登录已失效','安全验证','请完成校验','登录']) {
    const html = frame() + '<div role="dialog"><button>' + prompt + '</button></div>';
    const result = await read(html,pinned);
    assert.equal(result.identity,'unknown');
    assert.match(result.error,/登录|验证/);
    assert.deepEqual(result.stats,{});
    assert.equal((await login(html)).confident,false,prompt);
  }
});

test('概览仅有增量、占位、日期、刻度或其他时间范围时留空', async () => {
  for (const body of ['<div>粉丝数 今日▲97</div>','<div>粉丝数 ▲3</div>',
    '<div><span>粉丝数 今日▲4</span><b>--</b></div>',
    '<div><span>粉丝数 今日▲4</span><time>2025</time></div>',
    '<div class="chart"><div>粉丝数</div><b>976</b></div>',
    '<div>近30天</div>'+tiles, '<div>粉丝数 ▲8</div><div>播放量 ▲1</div><div>2025</div>']) {
    assert.deepEqual(await read(card()+overview(body)),ok({}),body);
  }
  const article = '<section class="data-overview"><h2>创作经营概览</h2>'+articlePane+'</section>';
  assert.deepEqual(await read(card()+article),ok({}));
});

test('独立概览函数可单独序列化，不返回身份信息，也不能替代本人核验',async()=>{
  const {readOverview} = require('../app/main/bili-profile');
  assert.equal(typeof readOverview,'function');
  assert.deepEqual(await read(nav+overview(),pinned),unknown);
  assert.deepEqual(await page.evaluate(readOverview),{stats:totals,overviewAsOf:'2025-04-13'});
  await read(frame(),pinned);
  assert.deepEqual(await page.evaluate(readOverview),{stats:totals,overviewAsOf:'2025-04-13'});
});

test('图标增量和同排裸数不能顶替下行总数，普通页头按钮不干扰', async()=>{
  const row = '<div><div><span>播放量</span><span class="rise"><svg></svg>1,844</span></div>' +
    '<div class="value">706,918</div></div>';
  assert.deepEqual(await read(card()+overview(row)),ok({plays:706918}));
  assert.deepEqual(await read(card()+overview('<div><span>播放量</span><span>638</span></div>')),ok({}));
  assert.deepEqual(await read(card()+overview('<div><span>粉丝数</span><b class="delta">52</b></div>')),ok({}));
  assert.deepEqual(await read('<header><button>登录</button></header>'+card()+overview()),ok(totals));
});

test('共享页签要能确认选中了视频，独立概览遇登录提示也须停下', async()=>{
  const tabs = which => '<section><h2>创作经营概览</h2><div><div role="tab" aria-selected="'+(which==='v')+'">视频数据</div>'+
    '<div role="tab" aria-selected="'+(which==='a')+'">专栏数据</div></div>'+tiles+'</section>';
  assert.deepEqual(await read(card()+tabs('v')),ok(totals));
  for (const which of ['a','']) assert.deepEqual(await read(card()+tabs(which)),ok({}));
  const {readOverview} = require('../app/main/bili-profile');
  for (const alert of ['请先登录','登录已失效','安全验证']) {
    await read(card()+tabs('v')+'<div role="alert">'+alert+'</div>');
    assert.deepEqual(await page.evaluate(readOverview),{stats:{}});
  }
});

test('最新稿件与视频面板共用外层概览时，只排除左侧稿件区域',async()=>{
  const left = '<div><div><span>最新稿件</span></div>' + card(link(uid+'4'),'左栏示例作者') +
    '<div>登录已失效</div><div>粉丝数 700</div></div>';
  const body = card(link(uid)) + overview().replace('<section><h3>视频数据',left+'<section><h3>视频数据');
  assert.deepEqual(await read(body,pinned),{...ok(totals),observedMid:uid});
  assert.equal((await login(body)).name,name);
});

test('同一行直接给数与不带逗号的四位计数有效，日期刻度仍排除', async()=>{
  const direct = '<div>粉丝数 2034</div><div>总播放量：58,216</div>';
  assert.deepEqual(await read(card()+overview(direct)),ok({fans:2034,plays:58216}));
  const label = '<div>粉丝数 今日▲12</div>';
  for(const value of ['2008','2,008']) {
    const body = '<div>'+label+'<strong>'+value+'</strong></div>';
    assert.deepEqual(await read(card()+overview(body)),ok({fans:2008}));
  }
  for(const value of ['<time>2035</time>','<div class="year">2035</div>',
    '<b class="axis-label">2035</b>','<strong>2035-01-01</strong>']) {
    assert.deepEqual(await read(card()+overview('<div>'+label+value+'</div>')),ok({}));
  }
});

async function readVideo(html) {
  await page.setContent('<meta charset="utf-8"><body>' + html + '</body>');
  assert.equal(page.url(),'about:blank');
  return page.evaluate(require('../app/main/bili-profile').readOverview);
}
const more = '<div><div>评论 <small>今日▲17</small></div><strong>1,355</strong></div>' +
  '<div><div>弹幕 <small class="delta">▼8</small></div><strong>0</strong></div>' +
  '<div><div>分享 <small>▲562</small></div><strong>562</strong></div>' +
  '<div><div>收藏 <small>▲2</small></div><strong>3.15万</strong></div>';
const noDate = html => html.replace('<small>统计截至 2025-04-13（每日12点更新）</small>','');

test('视频概览八项同批返回，增量恰好等于总量也取下行，日期独立且不泄露身份',async()=>{
  const stats = {...totals,comments:1355,bullet:0,share:562,save:31500,
    approx:{...totals.approx,save:'3.15万'}};
  assert.deepEqual(await readVideo(frame(tiles+more)),{stats,overviewAsOf:'2025-04-13'});
  assert.deepEqual(await read(frame(tiles+more),pinned),{...ok(stats),observedMid:uid});
  assert.deepEqual(await readVideo(noDate(overview(more))),{stats:{comments:1355,bullet:0,share:562,
    save:31500,approx:{save:'3.15万'}}});
});

test('改版后只显示新指标时可读取，重排、同值与冲突按字段判断',async()=>{
  const html = noDate(overview('<div>收藏数 940</div><div>弹幕量 17条</div><div>分享次数 82次</div>'+
    '<div>评论数 940条</div><div>评论 940</div><div>收藏 941</div>'));
  assert.deepEqual(await readVideo(html),{stats:{comments:940,bullet:17,share:82}});
  for (const t of ['评论 今日▲99','弹幕率 83%','分享 --','收藏 昨日 36','评论区 78','评论 6枚','粉丝数 6条']) {
    assert.deepEqual(await readVideo(overview('<div>'+t+'</div>')),{stats:{}},t);
  }
});

test('可见广告、图表、收益、隐藏数据与其他栏目不能提供评论或截止日',async()=>{
  const decoy = '<div>评论 988</div><div>弹幕 3</div><small>统计截至 2024-09-13</small>';
  for (const attr of ['hidden','aria-hidden="true"','style="opacity:0"','style="visibility:hidden"',
    'class="ad"','class="ad-slot"','class="advertisement"','class="promo-panel"','aria-label="广告"',
    'class="income"','class="chart"','class="recommend-list"']) {
    const trap = '<div '+attr+'>'+decoy+'</div>';
    const html = noDate(overview(trap+'<div>评论 44</div>')).replace('</h2>','</h2>'+trap);
    assert.deepEqual(await readVideo(html),{stats:{comments:44}},attr);
  }
  const other = '<section><h3>收益</h3>'+decoy+'</section>';
  assert.deepEqual(await readVideo(noDate(overview(other+'<div>播放量 883</div>'))),{stats:{plays:883}});
});

test('截止日必须紧邻经营概览标题且是存在的公历日期，可跨可见标签',async()=>{
  const stub = noDate(overview('<div>粉丝数 234</div>'));
  const add = html => stub.replace('</h2>','</h2>'+html);
  const expected = {stats:{fans:234}};
  const mark = '<small>统计截至 2024-02-29</small>';
  for(const html of [add(mark),add('<span>统计截至 </span><time>2024-02-29</time>'),
    add('<small>统计截至 <time class="date">2024-02-29</time>（每日12点更新）</small>'),
    stub.replace('</h2>',' 统计截至 2024-02-29</h2>')]) {
    assert.deepEqual(await readVideo(html),{...expected,overviewAsOf:'2024-02-29'});
  }
  for(const value of ['2023-02-29','2025-13-01','2025-04-31','2025-00-01','2024-2-09','2024-02-299','2024/02/29']) {
    assert.deepEqual(await readVideo(add('<small>统计截至 '+value+'</small>')),expected,value);
  }
  for(const html of [mark+stub,stub+mark,add('<h3>收益</h3>'+mark),add('<h3>其他标题 '+mark+'</h3>'),
    add('<div><h3>'+mark+'</h3></div>'),add('<div class="ad-banner">'+mark+'</div>'),
    add('<span>统计截至</span><div class="income">2024-02-29</div>'),
    add('<div><b>收益</b>'+mark+'</div>'),add('<div class="chart">'+mark+'</div>'),
    add('<span>发布时间 2024-02-29</span>'),add('<span>统计截至</span><time hidden>2024-02-29</time>'),
    add(mark+'<small>统计截至 2024-02-28</small>'),stub.replace('专栏数据','专栏数据'+mark)]) {
    assert.deepEqual(await readVideo(html),expected,html);
  }
});

test('标题和页签在同个页头时保留本区截止日，旁边的独立概览不能给无标题视频区补日期',async()=>{
  const head = '<h2>创作经营概览</h2><span>统计截至：2024-11-09</span>';
  const video = '<h3>视频数据</h3>', fans = '<div>粉丝数 1978</div>';
  assert.deepEqual(await readVideo('<section><header>'+head+video+'</header>'+fans+'</section>'),
    {stats:{fans:1978},overviewAsOf:'2024-11-09'});
  const beside = '<main><div class="other-panel">'+head+'</div><section>'+video+fans+'</section></main>';
  assert.equal((await readVideo(beside)).overviewAsOf,undefined);
});

const sharedTabs = (video,article,body) =>
  '<section><h2>创作经营概览</h2><div role="tablist"><div role="tab" '+video+'><span>视频数据</span></div>'+
  '<div role="tab" '+article+'>专栏数据</div></div>'+body+'</section>';
const arrows = '<style>.arrow::before{content:"";display:inline-block;border:4px solid transparent;border-bottom-color:red}</style>';
const iconHead = '<div><span>播放量</span><span><svg width="8" height="8"><path d="M0 8L4 0L8 8Z"/></svg>1,038</span></div>';
const cssHead = '<div>粉丝数 <span class="arrow">今日 39</span><i>?</i></div>';
const unsignedCards = arrows+'<div>'+iconHead+'<b>860,443</b></div><div>'+cssHead+'<b>2,810</b></div>'+
  '<div><div>评论 <i style="display:inline-block;border:4px solid transparent;border-top-color:red"></i>72</div><b>0</b></div>';
test('共享页签只认独立选中标记，未选、冲突和外层高亮不算',async()=>{
  for(const cls of ['tab-active','is-selected','item--active']){
    assert.deepEqual(await readVideo(sharedTabs('class="tab '+cls+'"','',tiles)),{stats:totals},cls);
  }
  for(const [v,a] of [['',''],['class="tab-inactive"',''],['class="not-active"',''],
    ['class="item--active-extra"',''],['','class="is-selected"'],['class="active"','class="item--active"'],
    ['class="tab-active"','class="is-selected"'],['class="tab-active" aria-selected="false"',''],
    ['class="active is-inactive"','']]){
    assert.deepEqual(await readVideo(sharedTabs(v,a,tiles)),{stats:{}},v+' / '+a);
  }
  assert.deepEqual(await readVideo('<main class="tab-active">'+sharedTabs('','',tiles)+'</main>'),{stats:{}});
});
test('共享页签中 SVG、CSS 三角旁的无符号数字只能作增量，下行总量独立且保留零',async()=>{
  const stats={plays:860443,fans:2810,comments:0};
  for(const cls of ['active','tab-active','is-selected','item--active']){
    const html=sharedTabs('class="'+cls+'"','',unsignedCards);
    assert.deepEqual(await readVideo(html),{stats},cls);
    assert.deepEqual(await read(card()+html),ok(stats));
    assert.deepEqual(await read(html),unknown);
    assert.deepEqual(await read(card('','另一个虚构昵称')+html),mismatch);
  }
});
test('共享页签只有无符号增量、占位符、同排数字或邻卡总量时不补值',async()=>{
  for(const body of [iconHead,cssHead,'<div>'+iconHead+'<b>--</b></div>',
    '<div class="arrow">播放量 83</div>','<div><div>播放量</div><div class="arrow">83</div></div>',
    '<div>'+cssHead+'<b hidden>557</b></div>', '<div>'+iconHead+'</div><div><b>584</b></div>',
    '<div style="display:flex">'+iconHead+'<b>833</b></div>',
    '<div><div>播放量 <span>83</span></div><b>600</b></div>',
    '<div>'+cssHead+'<span class="delta">58</span></div>']){
    assert.deepEqual(await readVideo(sharedTabs('class="active"','',arrows+body)),{stats:{}},body);
  }
});
