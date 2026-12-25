'use strict';
// 小红书创作者中心
// 改版时只需要改这里的 url / 选择器 / 文案，其它代码不用动。
const formCheck = require('./form-check');

const xhs = {
  key: 'xhs',
  label: '小红书',
  cookieKeys: ['web_session', 'customerClientId', 'galaxy_creator_session_id'],
  homeUrl: 'https://creator.xiaohongshu.com/creator/home',
  loginUrl: 'https://creator.xiaohongshu.com/login',
  // 站内扫码登录走这个页面（创作者平台只有短信登录）
  qrLoginUrl: 'https://www.xiaohongshu.com/login',
  publishUrl: 'https://creator.xiaohongshu.com/publish/publish?source=official',
  publishUrlFor(draft) {
    return this.publishUrl;
  },
  statsUrl: 'https://creator.xiaohongshu.com/creator/home',
  commentsUrl: 'https://creator.xiaohongshu.com/creator/notemanage?tab=comment',
  worksUrl: 'https://creator.xiaohongshu.com/creator/notemanage',
  dmUrl: 'https://creator.xiaohongshu.com/creator/message',
  // 选择器是「候选清单」，真实页面上匹配到第一个就用；平台改版只改这里
  statsSelectors: {
    nickname: ['.creator-info .name', '.user-name', '.nickname'],
    fans: ['.data-box .fans .num', '.fans .count', '[class*=fans] .num'],
    likes: ['.data-box .like .num', '.likes .count', '[class*=like] .num'],
    works: ['.data-box .note .num', '.works .count', '[class*=note] .count'],
  },
  dmSelectors: {
    item: ['.msg-item', '.chat-item', '.conversation-item', '[class*=messageItem]'],
    author: ['.name', '.nickname', '[class*=name]'],
    text: ['.content', '.msg-text', '[class*=content]'],
    time: ['.time', '[class*=time]'],
    replyButton: ['[class*=reply]', 'button'],
    replyInput: ['textarea', 'input[type=text]', '[contenteditable=true]'],
    replySend: ['[class*=send]', 'button'],
  },
  workSelectors: {
    item: ['.note-item', '.content-card', '.note-list > div'],
    title: ['.note-title', '.title'],
    play: ['.note-play', '.play-count'],
    like: ['.like-count'],
    comment: ['.comment-count'],
    time: ['.publish-time', '.time'],
    url: ['a[href*="/explore/"], a[href*="/note/"], a[href*="/video/"], a'],
  },
  commentSelectors: {
    item: ['.comment-item', '.comment-list li', '[class*=commentItem]'],
    author: ['.nickname', '.user-name', '[class*=nickname]'],
    text: ['.content', '.comment-content', '[class*=content]'],
    time: ['.time', '[class*=time]'],
    replyButton: ['[class*=reply]', 'button'],
    replyInput: ['textarea', 'input[type=text]', '[contenteditable=true]'],
    replySend: ['[class*=send]', 'button'],
  },

  async pickKind(P, isVideo) {
    // 发布页顶部有「上传视频 / 上传图文」两个 tab
    const wanted = isVideo ? ['上传视频'] : ['上传图文'];
    try {
      await P.clickByText(wanted, 6000);
    } catch (e) {
      P.log('没找到类型切换 tab（可能是图文/视频分开的页面），继续');
    }
  },

  async upload(P, files, isVideo) {
    const selectors = isVideo
      ? ['input[type="file"][accept*="video"]', 'input[type="file"]']
      : ['input[type="file"][accept*="image"]', 'input[type="file"]'];
    await P.uploadFile(selectors, files, 90000);
  },

  async fillForm(P, fields) {
    return formCheck.fill(P, this.key, fields, {
      head: 'input[placeholder*="标题"]',
      body: '.tiptap.ProseMirror[contenteditable=true],div.ql-editor[contenteditable=true],textarea[placeholder*="正文"]',
    });
  },

  submit: formCheck.submit,
  waitPublished: formCheck.waitPublished,
};

module.exports = xhs;
