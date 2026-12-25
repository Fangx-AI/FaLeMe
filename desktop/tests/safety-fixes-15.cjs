'use strict';
// Offline focused regression tests for Line 2 safety fixes (codex/safety-fixes-15).
// No real accounts, no Electron, no listening socket, no external network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');

const app = path.resolve(process.env.REVIEWAPP || path.join(__dirname, '../app'));
const root = fs.mkdtempSync(path.join(__dirname, 'safety15-'));
process.once('exit', () => fs.rmSync(root, { recursive: true, force: true }));

const PORT = 19788;
Object.assign(process.env, {
  LOCALAPPDATA: root,
  APPDATA: root,
  DOUYA_DATA_DIR: root,
  DOUYA_ALLOW_DIR_OVERRIDE: '1',
  DOUYA_TEST_NO_LISTEN: '1',
  DOUYA_NO_OPEN: '1',
  DOUYA_PORT: String(PORT),
  NO_PROXY: '*',
});

const deny = () => { throw Error('offline'); };
for (const name of ['exec', 'spawn', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) {
  require('node:child_process')[name] = deny;
}
require('node:net').Socket.prototype.connect = require('node:net').Server.prototype.listen = global.fetch = deny;

const main = name => path.join(app, 'main', name);
function stub(name, exports) {
  const filename = require.resolve(main(name));
  require.cache[filename] = { filename, id: filename, loaded: true, exports };
}
stub('publisher', { publishOne: deny, checkLogin: async () => ({ ok: true }), openLogin: async () => ({ ok: true }) });
stub('chrome', { profileDirFor: () => root, findChrome: () => '' });

const store = require(main('store'));
const db = store.db;
assert.equal(store.DATA_DIR, root);
const srv = require(main('server'));
const { api, server, rpcToken } = srv;
assert.equal(server.listening, false);

let passed = 0;
let failed = 0;
async function test(label, fn) {
  try {
    await fn();
    passed++;
    console.log('PASS', label);
  } catch (e) {
    failed++;
    process.exitCode = 1;
    console.error('FAIL', label, e.message);
  }
}

function callRpcHttp({ method, params = {}, headers = {} }) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify({ method, params }), 'utf8');
    const req = new Readable({
      read() {
        this.push(body);
        this.push(null);
      }
    });
    req.method = 'POST';
    req.url = '/api/rpc';
    req.headers = Object.assign({
      host: '127.0.0.1:' + PORT,
      'content-type': 'application/json',
      'content-length': String(body.length),
    }, headers);
    req.setTimeout = () => {};

    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};
    const chunks = [];
    res.writeHead = (code, h) => {
      res.statusCode = code;
      if (h) Object.assign(res.headers, h);
    };
    res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
    res.end = (data) => {
      if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
      const text = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try { json = JSON.parse(text); } catch (_) {}
      resolve({ status: res.statusCode, headers: res.headers, text, json });
    };
    try {
      server.emit('request', req, res);
    } catch (e) {
      reject(e);
    }
  });
}

let seq = 0;
function resetImageFixture() {
  const n = ++seq;
  db.tasks = [];
  db.drafts = [];
  db.accounts = [{
    id: 'img-acc-' + n,
    platform: 'douyin',
    name: '安全测试号' + n,
    loginNickname: '测试频道' + n,
    platformUid: 'uid-safe-' + n,
    loginState: 'ok',
  }];
  Object.assign(db.settings, { autoClick: true, pubMinGapSec: 0, pubPlatformPerMin: 0 });
  const mediaFile = path.join(root, 'safe-' + n + '.png');
  fs.writeFileSync(mediaFile, 'png-bytes-' + n);
  const draft = { kind: 'image', title: '图文' + n, body: '正文' + n, tags: '标签', media: [mediaFile] };
  store.save(true);
  return { draft, accountIds: [db.accounts[0].id], scheduledAt: null };
}

(async () => {
  // === Fix 1: image-confirmation HTTP bypass ===
  await test('Fix1: HTTP /api/rpc rejects image draft without confirmationId/fromImagePreview', async () => {
    const input = resetImageFixture();
    const saved = api['drafts.save']({ draft: input.draft });
    const res = await callRpcHttp({
      method: 'tasks.create',
      params: { draftId: saved.id, accountIds: input.accountIds, scheduledAt: null },
      headers: { origin: 'http://127.0.0.1:' + PORT },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, false);
    assert.match(res.json.error, /重新核对/);
    assert.equal(db.tasks.length, 0);
  });

  await test('Fix1: HTTP /api/rpc rejects image draft with fromImagePreview=true but missing confirmationId', async () => {
    const input = resetImageFixture();
    const saved = api['drafts.save']({ draft: input.draft });
    const res = await callRpcHttp({
      method: 'tasks.create',
      params: { draftId: saved.id, accountIds: input.accountIds, scheduledAt: null, fromImagePreview: true },
      headers: { 'x-faleme-token': rpcToken },
    });
    assert.equal(res.json.ok, false);
    assert.match(res.json.error, /重新核对/);
    assert.equal(db.tasks.length, 0);
  });

  await test('Fix1: HTTP /api/rpc rejects image draft with bogus confirmationId', async () => {
    const input = resetImageFixture();
    const saved = api['drafts.save']({ draft: input.draft });
    const res = await callRpcHttp({
      method: 'tasks.create',
      params: { draftId: saved.id, accountIds: input.accountIds, scheduledAt: null, fromImagePreview: true, confirmationId: 'bogus' },
      headers: { origin: 'http://127.0.0.1:' + PORT },
    });
    assert.equal(res.json.ok, false);
    assert.match(res.json.error, /重新核对/);
    assert.equal(db.tasks.length, 0);
  });

  await test('Fix1: HTTP /api/rpc accepts image draft with valid preview confirmationId and blocks replay', async () => {
    const input = resetImageFixture();
    const preview = api['tasks.previewImage'](input);
    const saved = api['drafts.save']({ draft: input.draft });
    const params = {
      draftId: saved.id,
      accountIds: input.accountIds,
      scheduledAt: null,
      fromImagePreview: true,
      confirmationId: preview.confirmationId,
    };
    const res1 = await callRpcHttp({
      method: 'tasks.create',
      params,
      headers: { origin: 'http://127.0.0.1:' + PORT },
    });
    assert.equal(res1.status, 200);
    assert.equal(res1.json.ok, true);
    assert.equal(res1.json.data.status, 'pending');
    assert.equal(db.tasks.length, 1);

    const res2 = await callRpcHttp({
      method: 'tasks.create',
      params,
      headers: { origin: 'http://127.0.0.1:' + PORT },
    });
    assert.equal(res2.json.ok, false);
    assert.match(res2.json.error, /重新核对/);
    assert.equal(db.tasks.length, 1);
  });

  await test('Fix1: HTTP /api/rpc still allows non-image (video) draft without confirmation fields', async () => {
    const input = resetImageFixture();
    const vidFile = path.join(root, 'vid-' + seq + '.mp4');
    fs.writeFileSync(vidFile, 'mp4-bytes');
    const saved = api['drafts.save']({ draft: { kind: 'video', title: '视频', body: '正文', tags: '', media: [vidFile] } });
    const res = await callRpcHttp({
      method: 'tasks.create',
      params: { draftId: saved.id, accountIds: input.accountIds, scheduledAt: null },
      headers: { origin: 'http://127.0.0.1:' + PORT },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.data.status, 'pending');
  });

  await test('Fix1: direct internal api[tasks.create] without fromHttp still works', async () => {
    const input = resetImageFixture();
    const saved = api['drafts.save']({ draft: input.draft });
    const task = api['tasks.create']({ draftId: saved.id, accountIds: input.accountIds, scheduledAt: null });
    assert.equal(task.status, 'pending');
  });

  // === Fix 2: /api/rpc auth/origin enforcement ===
  await test('Fix2: rpcToken is 64 hex chars and not written to store files', async () => {
    assert.match(rpcToken, /^[0-9a-f]{64}$/);
    store.save(true);
    for (const f of fs.readdirSync(root, { withFileTypes: true }).filter(x => x.isFile())) {
      const content = fs.readFileSync(path.join(root, f.name), 'utf8');
      assert.equal(content.includes(rpcToken), false, 'token leaked in ' + f.name);
    }
  });

  for (const [label, headers] of [
    ['missing Origin, Referer, Sec-Fetch-Site, and token', {}],
    ['wrong X-Faleme-Token without Origin', { 'x-faleme-token': '0'.repeat(64) }],
    ['short X-Faleme-Token without Origin', { 'x-faleme-token': 'abc' }],
    ['foreign Origin even with valid token', { origin: 'http://evil.example', 'x-faleme-token': rpcToken }],
    ['foreign Host even with valid token and Origin', { host: 'evil.example:' + PORT, origin: 'http://127.0.0.1:' + PORT, 'x-faleme-token': rpcToken }],
    ['prefix-spoofed Referer', { referer: 'http://127.0.0.1:' + PORT + '.evil.example/' }],
    ['Sec-Fetch-Site cross-site', { 'sec-fetch-site': 'cross-site' }],
  ]) {
    await test('Fix2 reject: ' + label, async () => {
      const res = await callRpcHttp({ method: 'accounts.list', headers });
      assert.equal(res.status, 403);
      assert.equal(res.json.ok, false);
    });
  }

  for (const [label, headers] of [
    ['valid X-Faleme-Token without Origin', { 'x-faleme-token': rpcToken }],
    ['same-origin Origin 127.0.0.1', { origin: 'http://127.0.0.1:' + PORT }],
    ['same-origin Origin localhost', { host: 'localhost:' + PORT, origin: 'http://localhost:' + PORT }],
    ['same-origin Referer without Origin', { referer: 'http://127.0.0.1:' + PORT + '/index.html' }],
    ['same-origin Referer exact origin', { referer: 'http://127.0.0.1:' + PORT }],
    ['Sec-Fetch-Site same-origin without Origin/Referer', { 'sec-fetch-site': 'same-origin' }],
  ]) {
    await test('Fix2 allow: ' + label, async () => {
      const res = await callRpcHttp({ method: 'accounts.list', headers });
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
    });
  }

  // === Fix 3: generalized rememberEmbedProfile recovery gate ===
  function seedExpired(account) {
    db.accounts = [account];
    store.save(true);
    return db.accounts[0];
  }

  await test('Fix3: netease loginRequired rejects missing uidPlatform', () => {
    const a = seedExpired({ id: 'ne1', platform: 'netease', name: '沿岸书坊', loginNickname: '沿岸书坊', loginState: 'expired', loginRequired: true });
    assert.equal(srv.rememberEmbedProfile(a.id, { name: '沿岸书坊' }, true), false);
    assert.equal(a.loginRequired, true);
  });

  await test('Fix3: netease loginRequired rejects mismatched uidPlatform', () => {
    const a = seedExpired({ id: 'ne2', platform: 'netease', name: '沿岸书坊', loginNickname: '沿岸书坊', loginState: 'expired', loginRequired: true });
    assert.equal(srv.rememberEmbedProfile(a.id, { name: '沿岸书坊', uidPlatform: 'om' }, true), false);
    assert.equal(a.loginRequired, true);
  });

  await test('Fix3: netease loginRequired recovers with uidPlatform=netease', () => {
    const a = seedExpired({ id: 'ne3', platform: 'netease', name: '沿岸书坊', loginNickname: '沿岸书坊', loginState: 'expired', loginRequired: true });
    assert.equal(srv.rememberEmbedProfile(a.id, { name: '沿岸书坊', uidPlatform: 'netease', confident: true }, false), true);
    assert.equal(a.loginRequired, undefined);
    assert.equal(a.loginState, 'ok');
    assert.equal(a.health.ok, true);
  });

  await test('Fix3: weibo loginRequired recovers with verified matching platformUid', () => {
    const a = seedExpired({ id: 'wb1', platform: 'weibo', name: '山野笔记', loginNickname: '山野笔记', platformUid: '123456', loginState: 'expired', loginRequired: true });
    assert.equal(srv.rememberEmbedProfile(a.id, { name: '山野笔记', uidPlatform: 'weibo', platformUid: '123456', confident: true }, true), true);
    assert.equal(a.loginRequired, undefined);
    assert.equal(a.loginState, 'ok');
    assert.equal(a.health.ok, true);
  });

  await test('Fix3: weibo loginRequired rejects missing platformUid', () => {
    const a = seedExpired({ id: 'wb2', platform: 'weibo', name: '山野笔记', loginNickname: '山野笔记', platformUid: '123456', loginState: 'expired', loginRequired: true });
    assert.equal(srv.rememberEmbedProfile(a.id, { name: '山野笔记', uidPlatform: 'weibo', confident: true }, true), false);
    assert.equal(a.loginRequired, true);
  });

  await test('Fix3: weibo loginRequired rejects wrong platformUid and marks identityMismatch', () => {
    const a = seedExpired({ id: 'wb3', platform: 'weibo', name: '山野笔记', loginNickname: '山野笔记', platformUid: '123456', loginState: 'expired', loginRequired: true });
    assert.equal(srv.rememberEmbedProfile(a.id, { name: '山野笔记', uidPlatform: 'weibo', platformUid: '999999', confident: true }, true), false);
    assert.equal(a.loginRequired, true);
    assert.equal(a.identityMismatch, true);
  });

  await test('Fix3: weibo loginRequired rejects confident=false even with matching UID', () => {
    const a = seedExpired({ id: 'wb4', platform: 'weibo', name: '山野笔记', loginNickname: '山野笔记', platformUid: '123456', loginState: 'expired', loginRequired: true });
    assert.equal(srv.rememberEmbedProfile(a.id, { name: '山野笔记', uidPlatform: 'weibo', platformUid: '123456', confident: false }, true), false);
    assert.equal(a.loginRequired, true);
  });

  await test('Fix3: provisional account cannot recover from loginRequired', () => {
    const a = seedExpired({ id: 'om1', platform: 'om', name: '企鹅作者', loginNickname: '企鹅作者', platformUid: 'om-99', provisional: true, loginState: 'expired', loginRequired: true });
    assert.equal(srv.rememberEmbedProfile(a.id, { name: '企鹅作者', uidPlatform: 'om', platformUid: 'om-99', confident: true }, true), false);
    assert.equal(a.loginRequired, true);
  });

  await test('Fix3: unverified om account cannot flip back without uidPlatform and platformUid', () => {
    const a = seedExpired({ id: 'om2', platform: 'om', name: '企鹅作者', loginNickname: '企鹅作者', loginState: 'expired', loginRequired: true });
    assert.equal(srv.rememberEmbedProfile(a.id, { name: '企鹅作者' }, true), false);
    assert.equal(a.loginRequired, true);
  });

  console.log(`SUMMARY: ${passed} passed, ${failed} failed`);
})();
