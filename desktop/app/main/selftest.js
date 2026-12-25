'use strict';
// 端到端自测：在本地假发布页上跑完整链路（不打真实账号）
// 用法：node main/selftest.js     （不需要先启动服务）
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fixtureHtml } = require('./fixture');
const platforms = require('./platforms');
const { publishOne } = require('./publisher');
const { findChrome } = require('./chrome');

// 1x1 红色 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
);

async function runSelftest(port) {
  const chrome = findChrome();
  if (!chrome) return { ok: false, message: '本机没有找到 Chrome / Edge，无法自测' };

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'douya-selftest-'));
  const htmlFile = path.join(dir, 'fixture.html');
  fs.writeFileSync(htmlFile, fixtureHtml(port || 0), 'utf8');
  const media = path.join(dir, 'selftest.png');
  fs.writeFileSync(media, PNG);

  const target = port
    ? 'http://127.0.0.1:' + port + '/fixture/publish'
    : 'file:///' + htmlFile.replace(/\\/g, '/');

  const demo = platforms.get('demo');
  demo.homeUrl = target;
  demo.publishUrl = target;
  demo.loginUrl = target;

  const account = { id: 'selftest', name: '自测账号', platform: 'demo' };
  const draft = {
    title: '发了么 自测标题',
    body: '这是一条端到端自测内容',
    tags: ['自测', '发了么'],
    media: [media]
  };
  const settings = { autoClick: true, showBrowser: false, stepDelayMs: 60, videoWaitSeconds: 60 };

  const started = Date.now();
  const r = await publishOne({ id: 'selftest' }, draft, account, settings);

  const checks = {
    chromeFound: true,
    chrome: chrome,
    target,
    mediaUploaded: (r.logs || []).some((l) => l.includes('已选择文件')),
    titleFilled: (r.logs || []).some((l) => l.includes('#title')),
    bodyFilled: (r.logs || []).some((l) => l.includes('#body')),
    clickedSubmit: (r.logs || []).some((l) => l.includes('发布') || l.includes('#submit')),
    published: !!r.ok,
    screenshot: r.diag && fs.existsSync(r.diag) ? r.diag : ''
  };

  const ok = checks.mediaUploaded && checks.published;
  return {
    ok,
    elapsedMs: Date.now() - started,
    message: ok ? '自测通过：选文件 → 上传 → 填标题正文 → 发布成功' : (r.message || '自测未通过'),
    checks,
    steps: r.logs || []
  };
}

if (require.main === module) {
  runSelftest(null).then((r) => {
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ok ? 0 : 1);
  }).catch((e) => {
    console.error('自测异常：', e.message);
    process.exit(1);
  });
}

module.exports = { runSelftest };
