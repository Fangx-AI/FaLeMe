'use strict';
// node tests/accept-delivery.cjs  (REVIEWAPP points at the candidate app directory)
// --bypass: alternate task entry points. --editor: normalized inputs and full upgrade
// --restore: primary database rollback, plus upgrade followed by deletion.
// (LEGACYAPP points to preview 3, REVIEWAPP to the new app).
// Only browser/platform I/O is simulated. The server never listens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const app = path.resolve(process.env.REVIEWAPP || path.join(__dirname, '../app'));
let main = path.join(app, 'main');
const load = name => require(path.join(main, name));
const blocked = [];
const deny = kind => () => { blocked.push(kind); throw Error('offline: ' + kind); };
for (const method of ['exec','spawn','execFile','fork','spawnSync','execSync','execFileSync'])
  require('node:child_process')[method] = deny(method);
require('node:net').Socket.prototype.connect = deny('connect');
require('node:net').Server.prototype.listen = deny('listen');
require('node:dgram').createSocket = deny('udp');
global.fetch = deny('fetch');

const samples = [
  {key:'tea', title:'春茶冲泡记录', body:'# 春茶\n\n先温杯，再注水。', names:['山间茶室','溪畔茶记'], platforms:['douyin','xhs']},
  {key:'bike', title:'雨后单车保养', body:'# 链条维护\n\n擦干链条后逐节上油。', names:['车轮旅行社','街角修车铺'], platforms:['xhs','douyin']}
];
const images = [
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='
];
const later = minutes => new Date(Date.now() + minutes*60000).toISOString();
const failures = [];
function check(label, actual, expected) {
  try { assert.deepEqual(actual, expected); }
  catch (err) { failures.push(label); console.error('FAIL', label, err.message); }
}

function fixture(root, sample, fault) {
  const {key, title, body, platforms, names} = sample;
  const ids = platforms.map(p => key + '-' + p);
  const [first, second] = ids;
  const attempts = [], clicks = [], reads = [], forms = [];
  let store, api, snapshot;
  function click(page) {
    clicks.push(page.id);
    if (page.id === second && fault === 'disconnect' && !snapshot)
      snapshot = fs.readFileSync(store.DB_FILE); // last durable state while receipt is in flight
  }
  function boot() {
    Object.assign(process.env, {LOCALAPPDATA:root, APPDATA:root, DOUYA_DATA_DIR:root,
      DOUYA_ALLOW_DIR_OVERRIDE:'1', DOUYA_TEST_NO_LISTEN:'1', DOUYA_NO_OPEN:'1'});
    for (const filename of Object.keys(require.cache))
      if (filename.startsWith(main + path.sep)) delete require.cache[filename];
    store = load('store');
    assert.equal(store.DATA_DIR, root);
    Object.assign(load('chrome'), {
      findChrome: () => '', hasCookie: async () => ({ok:true}),
      launchForAccount: async account => {
        attempts.push(account.id);
        const page = {
          id:account.id, setDefaultTimeout(){}, async goto(){}, url:()=>'about:blank',
          async screenshot(){}, async waitForFunction(){}, async title(){return title;},
          async content(){return '';}, async evaluate(fn, arg){return arg ? {collectionOK:true, aiOK:true, originalOK:true} : '';}
        };
        return {newPage:async()=>page, close:async()=>{}};
      }
    });
    for (const p of platforms) {
      const adapter = load('platforms').get(p);
      if (sample.editor) {
        // Run the real platform fillForm + waitPublished. Only emulate page I/O.
        adapter.pickKind = async()=>{};
        adapter.upload = async (P,files) => {
          const {page} = P;
          const inputs = [];
          P.fill = async (_selector,value) => { inputs.push(value); };
          page.evaluate = async (_fn,arg) => arg?.phase ? true : {collectionOK:true,aiOK:true,originalOK:true};
          page.waitForFunction = async (_fn,_opts,arg) => {
            if (typeof arg?.at==='number' && !arg.phase) {
              forms.push([page.id,...inputs,...files.map(f=>fs.readFileSync(f,'base64'))]);
              click(page); // simulate the user's click after manual handoff
              if (page.id === second) throw Error('ECONNRESET');
            }
            return {async dispose(){},async jsonValue(){return true;}};
          };
        };
        continue;
      }
      Object.assign(adapter, {
        async pickKind(){},
        async upload({page}, files) {
          page.files = files.map(f => fs.readFileSync(f, 'base64'));
          if (fault === 'before' && page.id === second &&
              attempts.filter(id => id === second).length === 1) throw Error('图片上传被拒');
        },
        async fillForm({page}, form) {
          forms.push([page.id, p, form.accountName, form.title, form.body, form.isVideo, page.files]);
        },
        async submit({page}) { click(page); },
        async waitPublished({page, settings}) {
          // A manual confirmation is a simulated user gesture, separate from automatic submit().
          if (!settings.autoClick) click(page);
          if (fault === 'disconnect' && page.id === second) throw Error('ECONNRESET');
          return true;
        }
      });
    }
    load('scrape').fetchWorks = async id => {
      reads.push(id);
      if (id !== first) throw Error('ECONNRESET');
      const url = platforms[0] === 'douyin' ? 'https://www.douyin.com/note/1234567890123456789'
        : 'https://www.xiaohongshu.com/explore/abcdef0123456789abcd0001';
      return {fresh:[{url, title, visibility:'public', time:new Date().toISOString()}]};
    };
    // Each fresh server module installs shutdown hooks. Retire only this boot's hooks.
    const events = ['SIGINT','exit'];
    const prior = events.map(name => process.listeners(name));
    const server = load('server');
    events.forEach((name,i) => {
      for (const handler of process.listeners(name))
        if (!prior[i].includes(handler)) process.off(name,handler);
    });
    assert.equal(server.server.listening, false);
    api = server.api;
  }
  boot();
  const db = store.db;
  db.accounts = ids.map((id,i) => ({id, name:names[i], platform:platforms[i], loginState:'ok'}));
  Object.assign(db.settings, {autoClick:true, stepDelayMs:1, pubMinGapSec:0, pubPlatformPerMin:0,
    retry:{maxAttempts:2, backoffSec:0}});
  const bytes = key === 'tea' ? images : [...images].reverse();
  const media = bytes.map((data,i) => {
    const file = path.join(store.UPLOAD_DIR, key + (2-i) + '.png');
    fs.writeFileSync(file, data, 'base64');
    return file;
  });
  const draftId = api['drafts.save']({kind:'image', title, body, media, tags:sample.tags}).id;
  const call = (action, p) => api[action](p);
  const create = (scheduledAt=null) => call('tasks.create', {draftId, accountIds:[...ids], scheduledAt});
  const row = id => call('tasks.list').find(t => t.id === id);
  function restart() {
    const before = store.db;
    boot(); // no test-initiated save: missing durable writes must be visible
    assert.notEqual(store.db, before);
    const draft = store.db.drafts.find(d => d.id === draftId);
    assert.deepEqual([draft.title,draft.body,draft.media.map(m => fs.readFileSync(m.path,'base64'))], [title,body,bytes]);
  }
  async function locked(id) {
    const original = store.db.tasks.map(t => t.id);
    for (const action of ['tasks.run','tasks.retry','tasks.reschedule']) {
      await assert.rejects(async()=>call(action, {id, scheduledAt:later(10)}), {name:'Error'});
    }
    for (const accountId of ids) await assert.rejects(async()=>call('tasks.retry',{id,accountId}), {name:'Error'});
    const batch = await call('tasks.retryBatch',{ids:[id,id]});
    assert.equal(batch.doneCount, 0);
    assert.equal(call('tasks.requeueFailed',{taskId:id}).moved, 0);
    assert.deepEqual(store.db.tasks.map(t=>t.id), original);
  }
  function submitted(label) {
    check(label+' clicks', clicks, ids);
    check(label+' forms', forms, ids.map((id,i)=>[id,platforms[i],names[i],title,body,false,bytes]));
  }
  return {call,create,row,restart,locked,submitted,ids,attempts,clicks,reads,forms,
    crash(){assert.ok(snapshot); fs.writeFileSync(store.DB_FILE, snapshot); restart();}};
}

async function uncertain(f, key) {
  const {call,create,row,restart,ids,attempts,clicks,reads} = f;
  const {id} = create();
  await call('tasks.run',{id});
  restart();
  const query = () => call('verify.task',{id});
  const initial = query().results.map(r=>r.state);
  await call('verify.runNow',{force:true});
  await f.locked(id);
  assert.throws(()=>create(), {name:'Error'});
  assert.throws(()=>create(later(30)), {name:'Error'});
  restart();
  const task = row(id), after = query();
  console.log(key, {initial, after:after.results.map(r=>r.state), reads, attempts, clicks,
    message:task.results[1]?.message, summary:after.summary});
  f.submitted(key);
  assert.deepEqual(attempts, ids);
  assert.deepEqual(task.results.map(r=>[r.accountId,r.ok]), [[ids[0],true],[ids[1],false]]);
  assert.notEqual(task.status,'done');
  assert.deepEqual(task.retryableIds || [], []);
  assert.equal(after.summary.online,1);
  assert.equal(after.results[0].verify.state,'online');
  assert.notEqual(after.results[1].verify?.state,'online');
  check(key+' after restart', initial, ['ok','unknown']);
  check(key+' after query and retries', after.results.map(r=>r.state), ['ok','unknown']);
  check(key+' query includes unresolved target', reads.includes(ids[1]), true);

  f.crash();
  assert.equal(row(id).status, 'interrupted');
  assert.equal(row(id).results[0].state,'ok');
  await f.locked(id);
  assert.throws(()=>create(later(20)), {name:'Error'});
  restart();
  assert.equal(row(id).status, 'interrupted');
  assert.deepEqual(attempts,ids);
  f.submitted(key+' crash');
  console.log(key,'crash recovery',row(id).status,clicks);
}

async function cancel(f) {
  const {id} = f.create(later(15));
  const scheduledAt = later(60);
  f.call('tasks.reschedule',{id,scheduledAt});
  f.restart();
  assert.equal(f.row(id).scheduledAt, scheduledAt);
  f.call('tasks.cancel',{id});
  f.restart();
  assert.equal(f.row(id).status,'cancelled');
  await f.locked(id);
  assert.deepEqual(f.attempts,[]);
  assert.deepEqual(f.clicks,[]);
}

async function retry(f) {
  const {call,ids,clicks,attempts} = f;
  const {id} = f.create();
  await call('tasks.run',{id});
  f.restart();
  assert.deepEqual(clicks,[ids[0]]);
  assert.deepEqual(f.row(id).retryableIds,[ids[1]]);
  await assert.rejects(call('tasks.retry',{id,accountId:ids[0]}));
  const again = () => call('tasks.retry',{id,accountId:ids[1]});
  const both = await Promise.allSettled([again(),again()]);
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1);
  f.restart();
  const children = call('tasks.list').filter(t=>t.retryOf===id);
  assert.deepEqual(children.map(t=>[t.accountIds,t.status]),[[[ids[1]],'done']]);
  await f.locked(id);
  assert.deepEqual(attempts,[...ids,ids[1]]);
  f.submitted('pre-click retry');
  console.log('retry', {attempts,clicks});
}

// A later slot was booked before the first run lost its receipt. Moving it to
// "now" must not bypass the same guard that rejects a new immediate task.
async function movePending(f) {
  const {call,create,restart,ids,attempts,clicks} = f;
  const {id} = create();
  let queued;
  try { queued = create(later(90)); }
  catch (err) {
    assert.match(err.message,/重复|同一|已有|排期/);
    console.log('second slot blocked at creation',err.message);
    return;
  }
  await call('tasks.run',{id});
  restart();
  assert.deepEqual(clicks,ids);
  assert.deepEqual(f.row(id).results.map(r=>r.ok),[true,false]);
  let refused;
  try {
    call('tasks.reschedule',{id:queued.id,scheduledAt:null});
    restart();
    await call('tasks.run',{id:queued.id});
  } catch (err) {
    assert.match(err.message,/重复|已有|待核|回执|执行|排期|提交/);
    refused = err.message;
  }
  console.log('reschedule to now', {refused,attempts,clicks});
  check('rescheduled pending task must not submit again',clicks,ids);
}

// --bypass exercises other entry points without changing the original five scenarios.
// Only the explicitly labelled migration cases seed persisted records directly.
async function replay(f, route) {
  const {call,create,restart,ids,attempts,clicks} = f;
  const {id,draftId} = create();
  await call('tasks.run',{id});
  restart();
  const original = f.row(id);
  assert.deepEqual(clicks,ids);
  assert.deepEqual(original.results.map(r=>r.ok),[true,false]);
  const draft = load('store').db.drafts.find(d=>d.id===draftId);
  const copy = {title:draft.title, body:draft.body, media:draft.media, kind:draft.kind};
  const runTask = async task => {
    restart();
    await call('tasks.run',{id:task.id});
  };
  const options = {draftId,accountIds:[...ids],scheduledAt:later(12)};
  let refusal;
  try {
    switch (route) {
      case 'remove':
        call('tasks.remove',{id});
        restart();
        await runTask(create());
        break;
      case 'cleanup':
        assert.ok(call('cleanup.preview').tasks.some(t=>t.id===id));
        call('cleanup.apply',{taskIds:[id]});
        restart();
        await runTask(call('tasks.batch',{draftIds:[draftId],accountIds:ids,startAt:later(5)}).created[0]);
        break;
      case 'videoLabel':
        // The publisher detects actual image uploads from file extensions.
        options.draftId = call('drafts.save',{...copy,kind:'video'}).id;
        await runTask(call('tasks.create',options));
        break;
      case 'clone':
        options.draftId = call('drafts.save',copy).id;
        await runTask(call('tasks.create',options));
        break;
      case 'legacyPending': {
        const store = load('store');
        store.db.tasks.push({...options,id:'old-slot',status:'pending',createdAt:later(-60),results:[],manualOnly:true});
        store.save(true);
        restart();
        const task = call('tasks.reschedule',{id:'old-slot',scheduledAt:null});
        await runTask(task);
        break;
      }
      case 'legacyClone': {
        // A pre-upgrade task lacks the newer binding. Keep its actual results and original draft.
        const store = load('store');
        const previous = store.db.tasks.find(t=>t.id===id);
        delete previous.deliveryCheck;
        delete previous.kind;
        store.save(true);
        restart();
        options.draftId = call('drafts.save',copy).id;
        await runTask(call('tasks.create',options));
        break;
      }
      default: throw Error('unsupported scenario');
    }
  } catch (err) {
    assert.equal(err.name,'Error');
    assert.match(err.message,/重复|同一|已有|回执|图文|待核|发布记录|提交|排期|执行|素材|视频|删除|清理/);
    refusal = err.message;
  }
  console.log(route,{refusal,attempts,clicks});
  check(route+' submitted again',clicks,ids);
  check(route+' opened a second editor',attempts,ids);
}

// Verify that the editor receives exactly the same strings and ordered files
// even if the persisted representation of the draft differs.
async function editorReplay(f,route) {
  const {call,create,restart,ids,attempts,clicks,forms} = f;
  const {id,draftId} = create();
  const pending = route==='rollback' && fs.readFileSync(load('store').DB_FILE);
  await call('tasks.run',{id});
  restart();
  assert.deepEqual(clicks,ids);
  assert.deepEqual(f.row(id).results.map(r=>r.ok),[true,false]);
  assert.equal(forms.length,2);
  assert.ok(forms.every(fields=>fields.length===5));
  if (route==='rollback') {
    // Only the primary JSON rolls back. Retain all other history in the temporary library.
    fs.writeFileSync(load('store').DB_FILE,pending);
    restart();
    const state = f.row(id).status;
    if (state==='pending') await call('tasks.run',{id});
    console.log(route,{state,attempts,clicks});
    assert.deepEqual(clicks,ids);
    assert.deepEqual(attempts,ids);
    return;
  }
  if (route.startsWith('upgrade')) {
    assert.deepEqual(f.row(id).results.map(r=>r.state),['ok','manual']);
    console.log('before upgrade',f.row(id).results.map(r=>r.state));
    main = path.join(app,'main');
    restart();
  }
  const old = load('store').db.drafts.find(d=>d.id===draftId);
  const copy = {kind:'image',title:old.title,body:old.body,media:old.media,tags:old.tags};
  if (route==='newlines' || route==='upgradeRemoved') copy.body = old.body.replace(/\n/g,'\r\n');
  if (route==='hashtag') copy.tags = ['#骑行'];
  let refusal;
  try {
    if (route==='upgradeRemoved') {
      call('tasks.remove',{id});
      restart();
    }
    const saved = call('drafts.save',copy);
    const queued = call('tasks.create',{draftId:saved.id,accountIds:ids});
    restart();
    await call('tasks.run',{id:queued.id});
  } catch (err) {
    assert.equal(err.name,'Error');
    assert.match(err.message,/重复|同一|已有|回执|图文|待核|发布记录|提交|排期|执行|清理|删除|防重/);
    refusal = err.message;
  }
  for (const fields of forms.slice(2)) assert.deepEqual(fields,forms.find(x=>x[0]===fields[0]));
  console.log(route,{refusal,attempts,clicks,identicalReplays:forms.length-2});
  check(route+' same editor payload submitted again',clicks,ids);
}

async function run() {
  console.log(app,require(path.join(app,'package.json')).version);
  const routes = ['remove','cleanup','videoLabel','clone','legacyPending','legacyClone'];
  const cases = process.argv.includes('--restore') ? [
    [{...samples[0],editor:true},'disconnect',editorReplay,'rollback'],
    [{...samples[1],editor:true},'disconnect',editorReplay,'upgradeRemoved']
  ] : process.argv.includes('--editor') ? [
    [{...samples[0],editor:true},'disconnect',editorReplay,'newlines'],
    [{...samples[1],editor:true,tags:['骑行']},'disconnect',editorReplay,'hashtag'],
    [{...samples[1],editor:true},'disconnect',editorReplay,'upgrade']
  ] : process.argv.includes('--bypass') ? routes.map((route,i) => [
    {...samples[i%2],title:'测试 '+samples[i%2].title},'disconnect',replay,route
  ]) : [
    [samples[0],'disconnect',uncertain], [samples[1],'disconnect',uncertain],
    [samples[0],'cancel',cancel], [samples[1],'before',retry],
    [samples[0],'disconnect',movePending]
  ];
  for (const [sample,fault,test,route] of cases) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'faleme-delivery-'));
    const label = sample.key+' '+(route || test.name), previous = failures.length;
    try {
      if (route?.startsWith('upgrade')) {
        main = path.resolve(process.env.LEGACYAPP || path.join(__dirname,'../app'),'main');
        const version = require(path.join(main,'..','package.json')).version;
        console.log('legacy source',main,version);
        assert.equal(version,'1.1.0-preview.3','LEGACYAPP must point to preview 3');
        assert.notEqual(main,path.join(app,'main'),'Set LEGACYAPP to the previous version');
      }
      await test(fixture(root,sample,fault),route || sample.key);
      if (previous === failures.length) console.log('PASS',label);
    } catch (err) {
      failures.push(label);
      console.error('FAIL',label,err.stack);
    } finally {
      fs.rmSync(root,{recursive:true,force:true});
    }
  }
  console.log('blocked external requests', blocked.length);
  check('external calls',blocked,[]);
  if (failures.length) {console.error('FAILED',failures);process.exitCode=1;}
}
run().catch(err=>{console.error(err);process.exitCode=1;});
