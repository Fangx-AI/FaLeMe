'use strict';
// 发布前内容检查：完全本地跑，不联网、不调模型。
// 目的是在发出去之前，把「可能被平台限流/下架/判违规」的表述先挑出来让人自己决定。

const RULES = [
  // 广告法极限词
  { level: 'mid', category: '极限词', words: ['最好', '最佳', '最优', '最强', '最低价', '第一品牌', '全国第一', '世界第一', '顶级', '极致', '唯一', '独家', '首家', '国家级', '世界级', '100%', '百分百', '绝对', '永久', '史上最'] },
  // 导流
  { level: 'high', category: '导流', words: ['微信号', '加微信', '加vx', '加V', 'vx号', '私信我', '私我', '扫码加', '点击链接', 'qq群', '联系方式', '免费领', '领红包', '加群'] },
  // 医疗功效
  { level: 'high', category: '医疗功效', words: ['治疗', '根治', '包治', '药到病除', '无副作用', '断根', '痊愈', '特效药', '丰胸', '壮阳', '减肥神器'] },
  // 收益承诺
  { level: 'high', category: '收益承诺', words: ['稳赚', '保本', '零风险', '日入过万', '月入十万', '躺赚', '暴利', '包赚', '翻倍收益'] },
  // 平台规则
  { level: 'high', category: '平台规则', words: ['刷单', '刷量', '代运营', '代发', '外挂', '破解', '盗版', '水军', '养号', '买粉'] },
  // 违法违规
  { level: 'high', category: '违法违规', words: ['赌博', '博彩', '私彩', '毒品', '枪支', '发票代开'] },
];

function norm(s) {
  return String(s || '').toLowerCase();
}

function context(text, index, word) {
  const pad = 12;
  const from = Math.max(0, index - pad);
  const to = Math.min(text.length, index + String(word).length + pad);
  return (from > 0 ? '…' : '') + text.slice(from, to) + (to < text.length ? '…' : '');
}

function scan(input, extra) {
  const extraRules = (Array.isArray(extra) ? extra : [])
    .filter((r) => r && r.word)
    .map((r) => ({
      level: r.level === 'mid' ? 'mid' : 'high',
      category: r.category || '自定义',
      words: [String(r.word)],
    }));
  const rules = extraRules.concat(RULES);
  const text = String(input || '');
  if (!text.trim()) return { ok: true, hits: [], score: 0, length: 0 };
  const low = norm(text);
  const hits = [];
  const seen = {};
  rules.forEach((rule) => {
    rule.words.forEach((w) => {
      const needle = norm(w);
      let from = 0;
      while (true) {
        const i = low.indexOf(needle, from);
        if (i < 0) break;
        const key = rule.level + '|' + w + '|' + i;
        if (!seen[key]) {
          seen[key] = 1;
          hits.push({
            word: text.slice(i, i + String(w).length),
            rule: w,
            category: rule.category,
            level: rule.level,
            index: i,
            context: context(text, i, w),
          });
        }
        from = i + needle.length;
        if (hits.length > 200) break;
      }
    });
  });
  hits.sort((a, b) => a.index - b.index);
  const high = hits.filter((h) => h.level === 'high').length;
  const mid = hits.length - high;
  const score = Math.min(100, high * 20 + mid * 6);
  return { ok: hits.length === 0, hits, high, mid, score, length: text.length };
}

function highlight(text, hits) {
  // 返回带 <mark> 的 HTML 片段（调用方负责 HTML 转义之外的场景）
  let out = '';
  let last = 0;
  hits.slice().sort((a, b) => a.index - b.index).forEach((h) => {
    if (h.index < last) return;
    out += text.slice(last, h.index);
    out += '\u0001' + text.slice(h.index, h.index + h.word.length) + '\u0002';
    last = h.index + h.word.length;
  });
  out += text.slice(last);
  return out
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\u0001/g, '<mark>')
    .replace(/\u0002/g, '</mark>');
}

module.exports = { scan, highlight, RULES };
