'use strict';
// demo：指向本机 /fixture/publish 的假发布页，用来端到端验证整条链路
// （选文件 → 上传 → 填标题正文 → 点发布 → 等成功），不碰任何真实账号
const demo = {
  key: 'demo',
  label: '本地演练',
  homeUrl: 'http://127.0.0.1:' + (process.env.DOUYA_PORT || 7788) + '/fixture/publish',
  loginUrl: null,
  publishUrl: null,
  publishUrlFor(draft) {
    const fail = /\[fail\]/i.test(String((draft && draft.title) || ''));
    return demo.publishUrl + (fail ? '?fail=1' : '');
  },
  statsUrl: null,     // 由 server 启动时指向 /fixture/stats
  commentsUrl: null,  // 由 server 启动时指向 /fixture/comments
  dmUrl: null,
  worksUrl: null,      // 由 server 启动时指向 /fixture/works
  // 抓取用选择器（真实平台改这里就行）
  statsSelectors: {
    nickname: ['[data-role=nickname]'],
    fans: ['[data-role=fans]'],
    likes: ['[data-role=likes]'],
    works: ['[data-role=works]'],
  },
  commentSelectors: {
    item: ['.cmt-item'],
    author: ['.cmt-author'],
    text: ['.cmt-text'],
    time: ['.cmt-time'],
    replyButton: ['.cmt-reply-btn', 'button'],
    replyInput: ['.cmt-reply-input', 'input[type=text]', 'textarea'],
    replySend: ['.cmt-reply-send', 'button'],
  },
  dmSelectors: {
    item: ['.dm-item'],
    author: ['.dm-author'],
    text: ['.dm-text'],
    time: ['.dm-time'],
    replyButton: ['.dm-reply-btn', 'button'],
    replyInput: ['.dm-reply-input', 'input[type=text]', 'textarea'],
    replySend: ['.dm-reply-send', 'button'],
  },
  workSelectors: {
    item: ['.work-item', 'tr'],
    title: ['.work-title'],
    play: ['.work-play'],
    like: ['.work-like'],
    comment: ['.work-comment'],
    time: ['.work-time'],
    url: ['.work-link'],
  },
  cookieKeys: ['douya_demo_session'],
  cookieOptional: true,
  loginTexts: [],

  successTexts: {
    uploaded: ['上传完成', '已选择文件'],
    published: ['发布成功', '已发布']
  },

  async pickKind() {},
  async upload(P, files) {
    await P.uploadFile(['#file'], files, 30000);
  },
  async fillForm(P, { title, body, tags }) {
    await P.fill(['#title'], title || '', 10000);
    const content = [body, (tags || []).map((t) => (t.startsWith('#') ? t : '#' + t)).join(' ')].filter(Boolean).join(' ');
    if (content) await P.fill(['#body'], content, 10000);
  },
  async submit(P) {
    await P.click(['#submit'], 10000);
  },
  async waitPublished(P, timeoutMs) {
    return P.waitForTexts(this.successTexts.published, Math.min(timeoutMs, 20000));
  }
};

module.exports = demo;
