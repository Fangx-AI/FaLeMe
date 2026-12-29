'use strict';
// No application bootstrap, native FS in the guest, desktop session, or network.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const source = name => fs.readFileSync(path.join(__dirname, '../app', name + '.js'), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));
const TODAY = new Date(Date.now()+28800000).toISOString().slice(0,10);
const URL1 = 'https://www.bilibili.com/video/BV1TEST00001';
const work = (fields={}) => ({title:'样例稿一', time:TODAY+' 10:00', url:URL1, playN:'0', likeN:'4', commentN:0, ...fields});
const person = (id='fake-a') => ({id, name:'虚拟-'+id, platform:'bili', loginState:'ok'});

function memoryDisk() {
  const files = new Map();
  const read = key => { if(!files.has(key)) throw Error('missing in memory'); return files.get(key); };
  return {
    existsSync:key=>files.has(key), readFileSync:read,
    writeFileSync:(key,text)=>files.set(key,text),
    copyFileSync:(a,b)=>files.set(b,read(a)),
    renameSync:(a,b)=>{files.set(b,read(a)); files.delete(a);},
    unlinkSync:key=>files.delete(key)
  };
}

function setup({saved,accounts=saved?.accounts||[person()],disk=memoryDisk()}={}) {
  const calls=[], blocked=[], modules=new Map();
  const deny = label => {blocked.push(label); throw Error('offline boundary: '+label);};
  const ctx = vm.createContext({URL, AbortController, setImmediate, structuredClone,
    process:{versions:{}}, fetch:()=>deny('fetch')},{codeGeneration:{strings:false,wasm:false}});
  const store={db:saved||{accounts,statsHistory:[]}, DATA_DIR:'virtual', save:()=>mock.onSave?.(), appendLog:()=>{}};
  const mock={read:({mode})=>mode==='stats'?{fans:0,works:'1'}:[work()]};
  function collect(args) { calls.push(args); return mock.read(args); }
  const stubs = {
    fs:disk, path, crypto:{createHash:require('node:crypto').createHash, randomUUID:require('node:crypto').randomUUID},
    '../netease-identity':{}, './store':store, './bili-reader':{collect},
    './account-reader':{collect:args=>({generic:args.account.platform})},
    './peer-watch':{create:()=>({status:()=>({})})}, './xdy':{}, './peer-reader':{},
    './analysis-pool':{createPool:()=>({submit:async()=>({})})},
    './insights':{saveDigest:()=>({notices:[]})}, './live':{}, './platforms':{}
  };
  function load(id) {
    if(Object.hasOwn(stubs,id))return stubs[id];
    if(modules.has(id))return modules.get(id);
    const allowed=['observe','center','history','scrape','peer-time','peer-pages','peer-radar','platforms/sites'];
    if(!allowed.some(x=>id==='./'+x))return deny(id);
    const mod={exports:{}};
    const name='main/'+id.slice(2);
    vm.runInContext('(function(require,module,exports){'+source(name)+'\n})',ctx,{filename:name+'.js'})(load,mod,mod.exports);
    modules.set(id,mod.exports);
    return mod.exports;
  }
  const observe=load('./observe');
  observe.defaults=[]; // do not use the shipped public roster
  const site=load('./platforms/sites').ALL.bili;

  const center=load('./center'), scrape=load('./scrape');
  const api=center.api;
  function rpc(key,p) {
    if(Object.hasOwn(api,key))return api[key](p);
    if(!['stats.fetch','works.fetch'].includes(key))return deny(key);
    // Only evaluate the two one-line RPC methods. Never instantiate server.js.
    const method=source('main/server').split(/\r?\n/).find(x=>x.trimStart().startsWith("'"+key+"'("));
    assert.ok(method && method.includes('scrape.'),'recheck server RPC binding '+key);
    return vm.runInContext('(scrape=>({'+method+'}))',ctx)(scrape)[key](p);
  }
  const mine=()=>clone(rpc('center.mine'));
  const run=(mode,id=accounts[0].id)=>rpc('center.run',{kind:'mine',id,mode});
  return {observe,site,center,store,mock,accounts,calls,blocked,mine,run,rpc,ctx};
}

// Minimal virtual UI. Run the actual renderer callbacks without a browser.
async function render(h,route) {
  const events=[],toasts=[];
  const el=(tag,props={},children=[])=>({
    tag,props,isConnected:true,children:[children].flat(Infinity).filter(x=>x!=null),
    replaceChildren(...xs){this.children=xs;}, append(...xs){this.children.push(...xs);},
    querySelectorAll(){return [];}
  });
  const box=el('box');
  let opened;const DY={el,modal:(s,node)=>{opened=node},glyph:()=>'',toast:msg=>toasts.push(msg),
    rpc:async(key,p)=>{events.push([key,p]);return clone(await h.rpc(key,p));}};
  const ui=vm.createContext({window:{DY},DY},{codeGeneration:{strings:false,wasm:false}});
  vm.runInContext(source('ui/match'),ui,{filename:'ui/match.js'});
  await ui.window.replicaData(box,route);
  const all=n=>typeof n==='object'&&n?[n,...n.children.flatMap(all)]:[];
  const text=n=>typeof n==='object'&&n?n.children.map(text).join(''):String(n??'');
  const nodes=tag=>all(box).filter(x=>x.tag===tag);
  const refresh=async()=>{
    const btn=nodes('button').find(x=>text(x)==='更新数据');
    assert.ok(btn,text(box)); await btn.props.onclick({});
  };
  const cells=()=>all(nodes('tbody')[0]).filter(n=>n.tag==='td').map(text);
  return {opened:()=>opened,events,toasts,refresh,cells,text:()=>text(box),nodes};
}
module.exports={memoryDisk,setup,render,clone,person,work,URL1,source};
