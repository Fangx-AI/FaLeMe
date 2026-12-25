'use strict';
// 发布失败归类：把最近失败的原因聚成几类，给出数量、典型案例和下一步动作
const store = require('./store');

// 顺序有意义：先匹配到的分类赢（例如「素材校验没过」里也含「上传」字样，要先归素材）
const CATS = [
  {
    key: 'login',
    label: '账号未登录 / 掉线',
    hint: '点「去登录」扫码，登录后再发',
    re: /(未登录|需要重新登录|登录已过期|掉线|需要扫码|请先登录)/i,
    action: { label: '去登录', route: 'panel' },
  },
  {
    key: 'media',
    label: '素材问题',
    hint: '换一个符合平台限制的素材再发',
    re: /(素材文件不在|素材校验没过|超过这个平台上限|素材不达标|格式不对|视频时长|尺寸)/i,
    action: { label: '换素材', route: 'records' },
  },
  {
    key: 'paused',
    label: '账号连续失败被暂停',
    hint: '在面板上点「恢复发布」，或到环境页调低暂停触发次数',
    re: /(已暂停|连续失败|冷却)/i,
    action: { label: '恢复发布', route: 'panel' },
  },
  {
    key: 'platform',
    label: '平台拒绝 / 审核不通过',
    hint: '看记录里的失败现场截图，改标题或素材再发',
    re: /(被拒|拒绝|审核|违规|限流|不通过|不允许)/i,
    action: { label: '看记录', route: 'records' },
  },
  {
    key: 'submit',
    label: '提交后没有结果',
    hint: '可能已经发出去了，去记录里核对一下再决定要不要重发',
    re: /(没有出现成功提示|提交后|点了发布没反应|状态未知)/i,
    action: { label: '看记录', route: 'records' },
  },
  {
    key: 'structure',
    label: '页面结构变了',
    hint: '平台改版了，跑一次选择器体检看哪一组失效',
    re: /(找不到|没找到|选择器|selector|上传控件|填表)/i,
    action: { label: '选择器体检', route: 'tools' },
  },
  {
    key: 'network',
    label: '网络 / 超时',
    hint: '请检查网络直连和平台登录状态。提交结果不明时请先核对原单。',
    re: /(超时|timeout|ECONN|ERR_|socket hang up|Target closed|Navigation|页面加载|代理)/i,
    action: { label: '再试一次', route: 'records' },
  },
  {
    key: 'other',
    label: '其它',
    hint: '点「看记录」看详情',
    re: /./,
    action: { label: '看记录', route: 'records' },
  },
];

function classify(message) {
  const t = String(message || '');
  for (const c of CATS) {
    if (c.re.test(t)) return c;
  }
  return CATS[CATS.length - 1];
}

function emptyBuckets() {
  const m = {};
  CATS.forEach((c) => {
    m[c.key] = { key: c.key, label: c.label, hint: c.hint, action: c.action, count: 0, examples: [], accounts: {} };
  });
  return m;
}

// 遍历任务结果，把「失败/暂停」的尝试归类
function report(opts) {
  const days = Math.max(1, Math.min(90, Number((opts && opts.days) || 7)));
  const since = Date.now() - days * 86400000;
  const db = store.db || {};
  const tasks = db.tasks || [];
  const accounts = db.accounts || [];
  const nameOf = (id) => {
    const a = accounts.find((x) => x.id === id);
    return (a && a.name) || '已删除账号';
  };
  const draftOf = (id) => (db.drafts || []).find((d) => d.id === id) || null;

  const buckets = emptyBuckets();
  let total = 0;
  const seen = new Set();

  tasks.forEach((t) => {
    const when = Date.parse(t.finishedAt || t.createdAt || '') || 0;
    if (when && when < since) return;
    const draft = draftOf(t.draftId);
    const title = (draft && draft.title) || t.id;
    (t.results || []).forEach((r) => {
      if (!r || r.ok) return;
      const state = String(r.state || '');
      if (state === 'ok') return;
      // 用最后一次尝试的消息；没有 tries 就用结果自身
      const tries = r.tries || [];
      const last = tries.length ? tries[tries.length - 1] : { message: r.message || '' };
      let msg = String((last && last.message) || r.message || '');
      // 暂停类结果没有 message 细节时补一个可分类的文案
      if (!msg && state === 'paused') msg = '账号已暂停';
      const cat = classify(msg);
      const b = buckets[cat.key];
      const key = t.id + ':' + (r.accountId || '');
      if (seen.has(key)) return;
      seen.add(key);
      b.count++;
      total++;
      const accName = r.name || nameOf(r.accountId);
      b.accounts[accName] = (b.accounts[accName] || 0) + 1;
      if (b.examples.length < 3) {
        b.examples.push({
          taskId: t.id,
          accountId: r.accountId || '',
          accountName: accName,
          title: String(title).slice(0, 40),
          message: msg.slice(0, 120),
          at: t.finishedAt || t.createdAt || '',
        });
      }
    });
  });

  const items = CATS.map((c) => {
    const b = buckets[c.key];
    return {
      key: b.key,
      label: b.label,
      hint: b.hint,
      action: b.action,
      count: b.count,
      examples: b.examples,
      accounts: Object.keys(b.accounts).map((n) => ({ name: n, count: b.accounts[n] })).sort((x, y) => y.count - x.count).slice(0, 4),
    };
  }).filter((x) => x.count > 0 || x.key === 'other');

  return {
    days,
    since: new Date(since).toISOString(),
    total,
    items,
    topKey: items.slice().sort((a, b) => b.count - a.count)[0] ? items.slice().sort((a, b) => b.count - a.count)[0].key : '',
  };
}

module.exports = { CATS, classify, report };
