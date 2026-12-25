'use strict';
// node tests/h5-login.cjs [--baseline]. REVIEWAPP can point at a packaged resources/app.
// Only the account rows and media are fixtures. Use the real handlers, storage and queue.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const main = path.resolve(process.env.REVIEWAPP || path.join(__dirname, '../app'), 'main');
const dir = fs.mkdtempSync(path.join(__dirname, 'h5-login-'));
process.on('exit', () => fs.rmSync(dir, {recursive:true, force:true}));
Object.assign(process.env, {
  LOCALAPPDATA:dir, APPDATA:dir, DOUYA_DATA_DIR:dir, DOUYA_ALLOW_DIR_OVERRIDE:'1',
  DOUYA_TEST_NO_LISTEN:'1', DOUYA_NO_OPEN:'1', NO_PROXY:'*'
});
let attempts = 0;
function offline() { attempts++; throw Error('Unexpected network or process'); }
for (const fn of ['exec','execFile','fork','spawn','execSync','execFileSync','spawnSync'])
  require('node:child_process')[fn] = offline;
require('node:net').Server.prototype.listen = require('node:net').Socket.prototype.connect = global.fetch = offline;
const store = require(path.join(main, 'store'));
assert.equal(store.DATA_DIR, dir);
const {db} = store;
const {api, server} = require(path.join(main, 'server'));
assert.equal(server.listening, false);
const baseline = process.argv.includes('--baseline');
const file = path.join(dir,'fixture.png');
fs.writeFileSync(file,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));

function fixture() {
  // Both names are intentionally identical. The second target changes independently.
  db.accounts = ['douyin','xhs'].map((platform,i)=>({
    id:'local-'+i, platform, name:'山间书坊', loginNickname:'山间书坊', loginState:'ok',
    platformUid:String(71001+i)
  }));
  db.tasks = [];
  db.drafts = [];
  db.settings.autoClick = false;
  store.save(true);
  return {
    draft:{kind:'image',title:'周末读书会',body:'一起读一篇散文。',tags:['读书'],media:[file]},
    accountIds:db.accounts.map(a=>a.id), scheduledAt:new Date(Date.now()+3600000).toISOString()
  };
}
function checkCount(n) {
  assert.equal(db.tasks.length,n,'unexpected in-memory queue length');
  assert.equal(JSON.parse(fs.readFileSync(store.DB_FILE,'utf8')).tasks.length,n,'unexpected persisted queue length');
}
function checkPrivate(id) {
  for(const f of [store.DB_FILE,store.BAK_FILE,store.LOG_FILE]) {
    if(fs.existsSync(f)) assert(!fs.readFileSync(f,'utf8').includes(id),'confirmation persisted');
  }
}
const cases = [
  ['same name, different UID', (a)=>{a.platformUid='82002'}, true],
  ['UID lost', (a)=>{delete a.platformUid}],
  ['expired login', (a)=>{a.loginState='expired'}],
  ['changed login nickname behind alias', (a)=>{a.loginNickname='沿河书坊'}],
  ['removed account', (a)=>api['accounts.remove']({id:a.id})],
  ['deselected second account', (_,ids)=>ids.pop()],
  ['reordered accounts', (_,ids)=>ids.reverse()],
  ['unchanged trusted accounts', null, true]
];

async function scenario([label,change,expectOldQueue]) {
  const request=fixture();
  const original=structuredClone(db.accounts);
  const selected=[...request.accountIds];
  // Baseline only: the old build has no preview. A non-credential marker probes
  // whether create ignores the new fields. Never fall back here on an integrated build.
  let confirmationId='missing-preview-in-old-build';
  if(!baseline) {
    const preview=await api['tasks.previewImage'](structuredClone(request));
    assert(typeof preview?.confirmationId==='string' && preview.confirmationId.length>0,'missing confirmation');
    confirmationId=preview.confirmationId;
    assert.deepEqual(preview.accounts.map(({id,name,platform})=>({id,name,platform})),
                     original.map(({id,name,platform})=>({id,name,platform})));
    assert.equal(preview.manualOnly,true);
    assert.deepEqual(db.accounts,original);
    assert.equal(db.drafts.length,0);
    checkCount(0);
    checkPrivate(confirmationId);
  }
  if(change) await change(db.accounts[1],selected,confirmationId);
  const draft=await api['drafts.save'](request.draft);
  store.save(true);
  const submit=()=>api['tasks.create']({draftId:draft.id,accountIds:[...selected],scheduledAt:request.scheduledAt,
    fromImagePreview:true,confirmationId});
  checkCount(0);
  let error,task;
  try { task=await submit(); } catch(e) { error=e; }
  if(baseline) {
    const accepted=!!task?.id;
    checkCount(accepted?1:0);
    console.log('BASELINE',label,accepted?'queued':'rejected',error && /重新核对/.test(error.message)?'recheck':'');
    if(expectOldQueue) assert(accepted,'baseline changed');
    return;
  }
  if(change) {
    checkCount(0);
    assert(error && /重新核对/.test(error.message),'expected refusal with 重新核对');
  } else {
    assert(!error && task?.id,'unchanged accounts should be queued');
    checkCount(1);
    assert.equal(db.tasks[0].id,task.id);
    assert.equal(db.tasks[0].draftId,draft.id);
    assert.deepEqual(db.tasks[0].accountIds,request.accountIds);
    assert.equal(db.tasks[0].manualOnly,true);
    await assert.rejects(async()=>submit(),/重新核对/);
    checkCount(1);
  }
  checkPrivate(confirmationId);
  console.log('PASS',label);
}
async function run() {
  const hasPreview=typeof api['tasks.previewImage']==='function';
  if(baseline) assert(!hasPreview,'--baseline requires the original build without preview');
  else assert(hasPreview,'BLOCKED: tasks.previewImage is missing. No confirmation was issued.');
  if(!baseline) cases.push(['cancelled confirmation', async (_,ids,confirmationId)=>{
    for(let n=0;n<2;n++) {
      const cancelled=await api['tasks.cancelImagePreview']({confirmationId});
      assert(cancelled?.ok===true,'cancel must be idempotent');
      checkCount(0);
    }
  }]);
  let failures=0;
  for(const row of cases) {
    try { await scenario(row); }
    catch(e) {
      failures++;
      // Never include RPC payloads, response objects or credentials in output.
      console.error('FAIL',row[0],e.code==='ERR_ASSERTION'?'assertion failed':'handler failed', /h5-login\.cjs:(\d+)/.exec(e.stack)?.[1] || '');
    }
  }
  assert.equal(attempts,0);
  assert.equal(failures,0,'login scenarios failed');
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
