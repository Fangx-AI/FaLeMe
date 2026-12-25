'use strict';
// node tests/resize.cjs [base|candidate] — only the IPC handler and layout helpers run.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict'), test = require('node:test');
const version = process.argv[2] || 'app';
assert.ok(['../accounts06/base', 'app'].includes(version));
const main = fs.readFileSync(path.join(__dirname, '..', version, 'main/electron-main.js'), 'utf8');
function section(start, end) {
  const i = main.indexOf(start), j = main.indexOf(end, i + start.length);
  assert(i >= 0 && j > i, start);
  return main.slice(i, j);
}
const source = [section('function pageUrl(url)', 'function isAuthUrl('),
  section('function clipBounds(b)', 'function isAbortedLoad('),
  section('const mountedPages=new Map()', 'function ensureEmbedView('),
  section("ipcMain.handle('embed:show'", "ipcMain.handle('embed:hide'")
].join('\n');
const small = {x:300,y:240,width:670,height:430}, large = {x:180,y:180,width:1080,height:620};
const home = id => 'https://example.invalid/' + id;
function setup() {
  const views = new Map(), legacy = new Set(), loads = [], waits = [], noop = () => {};
  function ensureEmbedView(id) {
    if (!views.has(id)) {
      const view = {
        __fmNative: !id.startsWith('pop-'), __fmTabKey:id, rect:{}, writes:[],
        setVisible(on) { this.visible = on; },
        setBounds(b) { this.rect = {...b}; this.writes.push(this.rect); },
        getBounds() { return this.rect; },
        webContents:{
          isDestroyed:()=>false, isLoading:()=>false, getURL:()=>view.url || '',
          async loadURL(url) { loads.push(url); view.url = url; }
        }
      };
      views.set(id, view);
    }
    return views.get(id);
  }
  let handler;
  vm.runInNewContext(source, {
    ipcMain:{handle:(_, fn)=>{handler = fn;}}, ensureEmbedView, embedActive:null, articleBusy:false,
    embedWin:{
      isDestroyed:()=>false, getContentSize:()=>[1280,800], getBrowserViews:()=>[...legacy],
      addBrowserView:v=>legacy.add(v), removeBrowserView:v=>legacy.delete(v),
      contentView:{addChildView:noop, removeChildView:noop}
    },
    tabsLifetime:{touch:noop,hidden:noop}, restorableHome:()=>'', applyAccountSession:()=>waits.shift(),
    loggedInUrl:()=>false, isToutiaoIntroUrl:()=>false, pokeOpenProfile:noop,
    URL,hostOf:()=>'', armLoginWatch:noop, setTimeout:noop
  });
  return {
    views, loads,
    delayNext() {
      let release;
      waits.push(new Promise(resolve=>{release = resolve;}));
      return release;
    },
    show:(id, bounds, options)=>handler(null, {id, bounds, url:home(id), ...options})
  };
}

for (const [first, last] of [[small,large],[large,small]]) {
  test('late resize keeps the latest width ' + last.width + ' and position', async () => {
    const h = setup(), release = h.delayNext();
    const older = h.show('A', first);
    await h.show('A', last);
    const view = h.views.get('A');
    assert.deepEqual(view.rect, last);
    release();
    await older;
    assert.deepEqual(view.rect, last);
    assert.deepEqual(view.writes, [last]);
    assert.deepEqual(h.loads, [home('A')]);
  });
}

test('resize preserves pending explicit navigation and uses the latest clipped bounds', async () => {
  const h = setup(), url = home('A') + '/detail';
  await h.show('A', small);
  const release = h.delayNext();
  const navigation = h.show('A', small, {force:true, url});
  await h.show('A', {...large, width:1600, height:900});
  release();
  assert.equal((await navigation).ok, true);
  assert.deepEqual(h.loads, [home('A'), url]);
  assert.deepEqual(h.views.get('A').rect, {...large, width:1100, height:620});
});

test('switch A to B to A invalidates the old visit, including its explicit navigation', async () => {
  const h = setup(), release = h.delayNext();
  const older = h.show('A', small, {force:true, url:home('obsolete')});
  await h.show('B', small);
  await h.show('A', large);
  release();
  assert.equal((await older).stale, true);
  assert.deepEqual(h.loads, [home('B'), home('A')]);
  assert.deepEqual(h.views.get('A').writes, [large]);
  assert.equal(h.views.get('A').visible, true);
  assert.equal(h.views.get('B').visible, false);
});

test('login popup keeps its bounds and refuses an undersized request', async () => {
  const h = setup(), login = {loginLayer:true};
  assert.equal((await h.show('pop-A', small, login)).ok, true);
  assert.equal((await h.show('pop-A', {...large,width:79}, login)).retry, true);
  assert.equal((await h.show('A', large)).login, true);
  assert.deepEqual(h.views.get('pop-A').rect, small);
  assert.deepEqual(h.loads, [home('pop-A')]);
});
