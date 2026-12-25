'use strict';
// 抖音创作者中心
const formCheck = require('./form-check');
const douyin = {
  key: 'douyin',
  label: '抖音',
  cookieKeys: ['sessionid', 'sessionid_ss', 'sid_tt', 'uid_tt', 'sid_guard'],
  homeUrl: 'https://creator.douyin.com/creator-micro/home',
  loginUrl: 'https://creator.douyin.com/',
  publishUrl: 'https://creator.douyin.com/creator-micro/content/upload',
  publishUrlFor(draft) {
    const first = (draft.media || [])[0] || '';
    const file = typeof first === 'string' ? first : first.path || first.name || '';
    const isVideo = /\.(mp4|mov|m4v|avi|webm|flv|mkv|wmv)$/i.test(file);
    return isVideo
      ? 'https://creator.douyin.com/creator-micro/content/upload'
      : 'https://creator.douyin.com/creator-micro/content/post/image?enter_from=publish_page';
  },
  statsUrl: 'https://creator.douyin.com/creator-micro/home',
  commentsUrl: 'https://creator.douyin.com/creator-micro/data/following/comment',
  worksUrl: 'https://creator.douyin.com/creator-micro/content/manage',
  dmUrl: 'https://creator.douyin.com/creator-micro/data/following/chat',
  statsSelectors: {
    nickname: ['.user-name', '.creator-name', '[class*=nickname]'],
    fans: ['[class*=fans] .num', '[class*=fans] [class*=count]', '.fans-count'],
    likes: ['[class*=like] .num', '[class*=praise] .num', '.like-count'],
    works: ['[class*=works] .num', '[class*=video] .num', '.works-count'],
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
    item: ['.video-card', '.content-card', 'tr'],
    title: ['.title', '.video-title'],
    play: ['.play-count', '.play'],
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

  async pickKind() { /* 抖音视频/图文是两个独立页面，由 publishUrlFor 决定 */ },

  async upload(P, files, isVideo) {
    const selectors = isVideo
      ? ['input[type="file"][accept*="video"]', 'input[type="file"]']
      : ['input[type="file"][accept*="image"]', 'input[type="file"]'];
    await P.uploadFile(selectors, files, 90000);
  },

  async fillForm(P, fields) {
    return formCheck.fill(P, this.key, fields, {
      head: 'input[placeholder*="标题"]',
      body: '.zone-container[contenteditable=true],textarea[placeholder*="简介"]',
    });
  },

  submit: formCheck.submit,
  waitPublished: formCheck.waitPublished,
};

module.exports = douyin;
