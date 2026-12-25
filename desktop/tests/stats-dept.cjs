'use strict';
// Offline reproduction. The only disk reads are the source files under test.
// The default run fails if incomplete results appear to be confirmed counts.
const fs = require('node:fs'), path = require('node:path');
const vm = require('node:vm'), assert = require('node:assert/strict');
const read = file => fs.readFileSync(path.join(process.env.REVIEWAPP||path.resolve(__dirname,'../app'), file), 'utf8');
const centerSource = read('main/center.js'), viewSource = read('ui/match.js');
const at = new Date(Date.now() - 3600_000).toISOString();
const day = new Date(Date.now() + 28800000).toISOString().slice(0, 10);
const account = (id, extra) => ({id, name:'样例'+id, platform:'xhs', loginState:'expired', ...extra});
const work = owner => ({id:'w'+owner, owner, platform:'xhs', kind:'mine', at, time:day, title:'离线样例', playN:0, likeN:4});

function isolated(accounts, rows, publicCalls=[]) {
  // Run the real center.run failure branch. There is no network adapter or real store.
  const memory = new Map();
  const modules = {
    fs: {
      existsSync:f=>memory.has(f),
      writeFileSync:(f,text)=>memory.set(f,text),
      copyFileSync:(f,g)=>memory.set(g,memory.get(f)),
      renameSync:(f,g)=>{memory.set(g,memory.get(f)); memory.delete(f)},
    },
    path:path.posix, crypto:{},
    './store':{DATA_DIR:'/in-memory', db:{accounts, statsHistory:[]}},
    './observe':{sites:{xhs:['测试平台',true]}, defaults:[],
      browse:async opts=>{publicCalls.push(opts);throw Error('离线停止')}},
    './analysis-pool':{createPool:()=>({})}, './peer-watch':{create:()=>({}),gated:/登录/},
    './history':{}, './insights':{}, './peer-reader':{login:(...args)=>publicCalls.push(args)}, './peer-time':{}, './xdy':{},
  };
  const module = {exports:{}};
  const localRequire = k => { assert(Object.hasOwn(modules,k),k); return modules[k]; };
  vm.runInNewContext(centerSource, {module,require:localRequire,AbortController,setImmediate},
    {filename:'main/center.js',timeout:1000});
  const center=module.exports;
  center.data().rows=rows;
  return center;
}

async function page(snapshot, route, openWarning=false) {
  const el = (tag, props={}, children=[]) => ({
    tag,props,isConnected:true,children:[].concat(children),
    replaceChildren(...nodes){this.children=nodes}, append(...nodes){this.children.push(...nodes)},
    querySelectorAll(){return []},
  });
  let dialog;
  const DY = {el,glyph:()=>'',modal:(_,body)=>{dialog=body},toast:m=>assert.fail(m),rpc:async k=>{assert.equal(k,'center.mine');return snapshot}};
  const window={DY}, box=el('div');
  vm.runInNewContext(viewSource,{window,DY},{filename:'ui/match.js',timeout:1000});
  await window.replicaData(box,route);
  const words=node=>node?.children ? node.children.map(words).filter(Boolean).join(' ') : String(node??'');
  const text=words(box).replace(/\s+/g,' ');
  assert.match(text,/仪表盘|作品数据|账号数据/);
  if(openWarning){
    const find=node=>node?.props?.class?.includes('mx-warn')?node:node?.children?.map(find).find(Boolean);
    const warning=find(box);
    assert(warning,'必须显示采集提示');
    await warning.props.onclick();
    return words(dialog).replace(/\s+/g,' ');
  }
  return text;
}

async function inspect(label, accounts, rows, failing) {
  const center=isolated(accounts,rows);
  if (failing) {
    const r=await center.api['center.run']({kind:'mine',mode:'works',id:'甲'});
    assert.equal(r.fail,1);
    assert.match(r.items[0].error,/重新登录/);
    assert.equal(center.data().logs[0].ok,false);
  }
  if (failing==='recovered') {
    // A synthetic latest success takes precedence over the older failure.
    const renewedAt=new Date().toISOString();
    accounts[0].loginState='ok';
    accounts[0].worksAt=renewedAt;
    center.data().logs.unshift({kind:'mine',mode:'works',id:'甲',at:renewedAt,ok:true,
      count:1,coreCount:1,withMetrics:1,quality:'核心项齐全'});
  }
  const snap=center.api['center.mine']();
  const works=await page(snap,'works'), dash=await page(snap,'dash');
  const labels=txt=>txt.match(/(?:发布作品|已采集作品|已收录作品|累计播放|需重新登录|采集失败|未完成|部分数据|历史数据)(?:\s*(?:\d+|—|条))*/g);
  console.log(label,JSON.stringify({events:center.data().logs.length, snapshotLogs:snap.logs?.length,
    rows:snap.rows.length,works:labels(works),dash:labels(dash)}));
  return {works,dash,snap};
}

async function verifyMixedReads(history) {
  const old = {...work('甲'),playN:3,title:'甲的旧作品'};
  const center=isolated([
    account('甲',history?{worksAt:at}:{}),
    account('乙',{loginState:'ok',worksAt:at,stats:{at,fans:0,works:2}})
  ],[work('乙'),{...work('乙'),id:'w2',title:'缺播放',playN:null},...(history?[old]:[])]);
  for (const mode of ['stats','works']) {
    const result=await center.api['center.run']({kind:'mine',mode,id:'甲'});
    assert.equal(result.fail,1);
    assert.match(result.items[0].error,/重新登录/);
  }
  // An accepted read can still be missing a metric. Use the normal quality calculation.
  center.data().logs.unshift(
    {kind:'mine',id:'乙',at,ok:true,mode:'stats',fields:['fans','works']},
    {kind:'mine',id:'乙',at,ok:true,mode:'works',count:2,withMetrics:2,coreCount:0}
  );
  const snap=center.api['center.mine']();
  const works=await page(snap,'works'),dash=await page(snap,'dash'),accounts=await page(snap,'accounts');
  console.log(history?'甲有历史':'甲无历史',works.match(/采集失败.*?作品明细/)?.[0]||works.slice(0,220));
  assert.match(works,/离线样例 样例乙 .*? 0 4 详情/);
  assert.match(works,/缺播放 样例乙 .*? — 4 详情/);
  if (history) {
    assert.match(works,/已保留历史数据.*已收录作品 3 累计播放 3 覆盖 2 \/ 3 条作品/);
    assert.match(dash,/已保留历史数据.*播放 3 覆盖 2 \/ 3 条作品/);
  } else {
    assert.doesNotMatch(works,/已保留历史数据/);
    assert.match(works,/累计播放 0 覆盖 1 \/ 2 条作品 累计阅读 — 覆盖 0 \/ 2 条作品 点赞 \/ 赞同 8 覆盖 2 \/ 2 条作品/);
    assert.match(dash,/播放 0 覆盖 1 \/ 2 条作品/);
  }
  for (const view of [works,dash,accounts]) assert.match(view,/采集失败.*?涉及 1 \/ 2 个账号/);
  for (const view of [works,dash]) assert.match(view,/另有 1 个账号数据不完整/);
  assert.match(accounts,/粉丝合计 0 覆盖 1 \/ 2 个账号/);
  assert.match(await page(snap,'works',true),/样例甲.*需重新登录.*样例乙.*部分读取/);
}

async function publicIsolation() {
  const calls=[],center=isolated([account('甲',{loginState:'ok'})],[],calls);
  center.data().queries.push({id:'q1',platform:'xhs',keyword:'测试'});
  await center.api['center.run']({kind:'query',id:'q1'});
  assert.equal(calls[0].mode,'public');
  assert(!('account' in calls[0])&&!('sessionId' in calls[0]));
  center.api['center.publicLogin']({platform:'xhs',id:'甲'});
  assert.deepEqual(calls[1],['xhs']);
  const windows=[];
  class FakeWindow {
    constructor(opts){windows.push(opts);this.webContents={session:{},setWindowOpenHandler(){},setAudioMuted(){},async loadURL(){}}}
    on(){} show(){}
  }
  const deps={
    './publish-direct':{confirm:async()=>{}},
    electron:{BrowserWindow:FakeWindow,screen:{getPrimaryDisplay:()=>({workArea:{x:0,y:0,width:1280,height:720}})}},
  };
  const module={exports:{}};
  vm.runInNewContext(read('main/peer-gate.js'),{module,require:k=>{assert(Object.hasOwn(deps,k));return deps[k]}},{timeout:1000});
  for(const site of ['douyin','sph']) {
    await module.exports.open(site);
    assert.equal(windows.at(-1).webPreferences.partition,'persist:peer-public-'+site);
  }
  const watchModule={exports:{}};
  vm.runInNewContext(read('main/peer-watch.js'),{module:watchModule,require:k=>{assert.equal(k,'./peer-time');return {}}},{timeout:1000});
  let d={queries:[{platform:'xhs',id:'q',sort:'hot'}],peers:[],logs:[]};
  const watcher=watchModule.exports.create({read:()=>d,save:next=>{d=next},occupied:()=>false,top:()=>[],
    run:async()=>({items:[{ok:false,error:'请先登录'}]})});
  watcher.configure(true);
  await watcher.tick();
  assert.equal(watcher.status().enabled,false);
  assert.match(watcher.status().reason,/登录/);
  console.log('PASS 独立公开会话、模拟验证窗及后台遇登录要求暂停');
}

(async()=>{
  await verifyMixedReads(false);
  await verifyMixedReads(true);
  const first=await inspect('首次读取失败',[account('甲')],[],true);
  const previous=await inspect('有旧记录，重试失败',[account('甲',{worksAt:at})],[work('甲')],true);
  const partial=await inspect('甲失败，乙有一条记录',[account('甲'),account('乙',{loginState:'ok',worksAt:at})],[work('乙')],true);
  const stats={at,fans:0,works:1};
  // One failing account. The second has a true zero and one unknown.
  const mixed=await inspect('甲失败，乙有零播放和缺失播放各一条',
    [account('甲'),account('乙',{loginState:'ok',worksAt:at,stats:{...stats,works:2}})],
    [work('乙'),{...work('乙'),id:'w2',title:'缺播放',playN:null}],true);
  assert.match(mixed.works,/累计播放 0 覆盖 1 \/ 2 条作品/);
  assert.match(mixed.works,/累计阅读 — 覆盖 0 \/ 2 条作品/);
  assert.match(mixed.works,/点赞 \/ 赞同 8 覆盖 2 \/ 2 条作品/);
  assert.match(mixed.works,/涉及 1 \/ 2 个账号/);
  assert.match(mixed.dash,/播放 0 覆盖 1 \/ 2 条作品/);
  assert.match(mixed.dash,/阅读 — 覆盖 0 \/ 2 条作品/);
  assert.match(mixed.dash,/点赞 \/ 赞同 8 覆盖 2 \/ 2 条作品/);
  assert.match(mixed.dash,/粉丝合计 0 覆盖 1 \/ 2 个账号/);
  assert.match(await page(mixed.snap,'accounts'),/粉丝合计 0 覆盖 1 \/ 2 个账号/);
  console.log('PASS 作品、账号和仪表盘展示各指标实际覆盖数，未知值不计入分子');
  const real=await inspect('已采集，真实播放为零',[account('乙',{loginState:'ok',worksAt:at,stats})],[work('乙')],false);
  const recovered=await inspect('失败后已成功',[account('甲',{worksAt:at,stats})],[work('甲')],'recovered');
  assert.match(real.works,/累计播放\s*0\b/);
  assert.match(previous.works,/离线样例/);
  assert.match(partial.works,/离线样例/);
  const problems=[];
  for (const key of ['works','dash']) {
    if (/需重新登录|登录过期|失败|未完成|部分数据|读取异常|采集异常|更新异常/.test(recovered[key])) problems.push(key+' 成功后仍提示上次失败');
    if (!/已收录作品\s*—/.test(first[key])||/发布作品\s*0\b/.test(first[key])) problems.push(key+' 首次失败未标明作品数未知');
    for(const [name,view] of [['首次',first],['有历史',previous],['部分',partial]]) {
      if (!/需重新登录|登录过期|失败|未完成|部分数据|未能更新|读取异常|采集异常|更新异常/.test(view[key]))
        problems.push(key+' '+name+'失败后未留下可见提示');
    }
  }
  assert.deepEqual(problems,[]);
  assert.match(partial.works,/涉及 1 \/ 2 个账号/);
  assert.doesNotMatch(first.works,/已保留历史数据/);
  assert.match(await page(previous.snap,'works',true),/样例甲.*需重新登录.*最近有效记录/);
  assert.match(await page(first.snap,'dash',true),/需重新登录.*暂无有效记录/);
  const a=isolated([account('甲',{stats,worksAt:at})],[work('甲')]);
  await a.api['center.run']({kind:'mine',id:'甲',mode:'stats'});
  const s=a.api['center.mine']();
  assert.match(await page(s,'accounts'),/采集失败.*粉丝合计 0/);
  assert.doesNotMatch(await page(s,'works'),/采集失败/);
  a.data().logs.unshift({kind:'mine',id:'甲',mode:'works',ok:true,count:1,coreCount:1,quality:'核心项齐全',coverage:{expected:8,limit:1}});
  assert.match(await page(a.api['center.mine'](),'works'),/部分数据未取得.*已收录作品 1/);
  console.log('PASS 采集失败、部分数据、历史值及真实零值已区分');
  await publicIsolation();
})().catch(err=>{console.error(err);process.exitCode=1});
