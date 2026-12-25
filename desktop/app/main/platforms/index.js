'use strict';
const xhs = require('./xhs');
const douyin = require('./douyin');
const demo = require('./demo');
const sites = require('./sites');

const ALL = Object.assign({ xhs, douyin, demo }, sites.ALL);

function get(key) {
  const a = ALL[key];
  if (!a) throw new Error('不支持的平台：' + key + '（可选：' + Object.keys(ALL).join(' / ') + '）');
  return a;
}

function list() {
  return Object.values(ALL).map((a) => ({
    key: a.key,
    label: a.label,
    homeUrl: a.homeUrl || '',
    loginUrl: a.loginUrl || '',
    qrLoginUrl: a.qrLoginUrl || '',
    publishUrl: a.publishUrl,
  }));
}

// 添加账号后要打开的登录页。优先用各平台文件里已经写好的 loginUrl，
// 没有再退到 qrLoginUrl、homeUrl。抖音见 douyin.js 的 loginUrl。
function loginEntry(key) {
  const a = get(key);
  return a.loginUrl || a.qrLoginUrl || a.homeUrl || '';
}

module.exports = { get, list, loginEntry, ALL };
