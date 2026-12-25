'use strict';
// 本机资料备份 / 恢复：用系统自带 bsdtar（C:\WINDOWS\system32\tar.exe）打 zip，不引第三方依赖。
// 备份资料、素材、混剪及观测数据。会话和本机设置不迁移。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const store = require('./store');
const portable=require('./portable');

const DATA_DIR = store.DATA_DIR;
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const LIBRARIES=['douya-data.json','studio-observations.json','studio-official.json'];
const CONTENT=[...LIBRARIES.slice(0,2),'uploads','mix'];
function checkIdle(){
  const center=require('./center');
  if((process.versions.electron&&require("./bridge-desktop").busy())||require("./dual-queue").status()||require("./sohu-queue").status()||require("./bjh-queue").status()||require("./xdy").progress()||center.progress()||store.db.tasks.some(t=>t.status==='running'))throw Error('请等待采集或发布结束后再备份或恢复');
  center.data();
}

function tarPath() {
  const p = 'C:\\Windows\\System32\\tar.exe';
  return fs.existsSync(p) ? p : 'tar';
}

function ensureDir(p) {
  try { fs.mkdirSync(p, { recursive: true }); } catch (e) { /* ignore */ }
}

function listDir(dir) {
  try { return fs.readdirSync(dir); } catch (e) { return []; }
}

function walkSize(dir) {
  let files = 0;
  let bytes = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch (e) { continue; }
    entries.forEach((d) => {
      const full = path.join(cur, d.name);
      if (d.isDirectory()) stack.push(full);
      else if (d.isFile()) {
        files += 1;
        try { bytes += fs.statSync(full).size; } catch (e) { /* ignore */ }
      }
    });
  }
  return { files, bytes };
}

// 备份前的体积估计（干跑）
function estimate(opts) {
  const includeProfiles = false;
  const allowed=CONTENT;
  const items=listDir(DATA_DIR).filter(n=>allowed.includes(n)&&!fs.lstatSync(path.join(DATA_DIR,n)).isSymbolicLink());
  const parts = items.map((n) => {
    const full = path.join(DATA_DIR, n);
    const stat = (() => { try { return fs.statSync(full); } catch (e) { return null; } })();
    if (!stat) return { name: n, files: 0, bytes: 0 };
    if (stat.isDirectory()) {
      const s = walkSize(full);
      return { name: n, files: s.files, bytes: s.bytes };
    }
    return { name: n, files: 1, bytes: stat.size };
  });
  const total = parts.reduce((a, b) => ({ files: a.files + b.files, bytes: a.bytes + b.bytes }), { files: 0, bytes: 0 });
  return { includeProfiles, items: parts, total, tar: tarPath() };
}

function list() {
  ensureDir(BACKUP_DIR);
  return listDir(BACKUP_DIR)
    .filter((n) => /\.zip$/i.test(n))
    .map((n) => {
      const full = path.join(BACKUP_DIR, n);
      let size = 0;
      let at = '';
      try {
        const st = fs.statSync(full);
        size = st.size;
        at = st.mtime.toISOString();
      } catch (e) { /* ignore */ }
      return { name: n, path: full, size, at };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

// 建备份：tar -a -c -f zip -C DATA_DIR <items>
function create(opts) {
  checkIdle();
  ensureDir(BACKUP_DIR);
  const history=require('./delivery-history').forDb(store.db);
  if(history){history.sync();store.save(true);}
  const est = estimate(opts);
  const names = est.items.filter((x) => x.files > 0).map((x) => x.name);
  if (!names.length) throw new Error('没有可备份的数据（数据目录是空的）');
  const ts = new Date();
  const stamp = ts.getFullYear() + String(ts.getMonth() + 1).padStart(2, '0') + String(ts.getDate()).padStart(2, '0') + '-' + String(ts.getHours()).padStart(2, '0') + String(ts.getMinutes()).padStart(2, '0') + String(ts.getSeconds()).padStart(2, '0');
  const out = path.join(BACKUP_DIR, 'faleme-backup-' + stamp + (est.includeProfiles ? '-full' : '') + '.zip');
  const scratch=fs.mkdtempSync(path.join(DATA_DIR,'tmp-export-'));
  const t0=Date.now();
  let r;
  try{
    const json=names.filter(n=>LIBRARIES.includes(n)),media=names.filter(n=>!LIBRARIES.includes(n));
    for(const name of json){
      const safe=name===LIBRARIES[0]?portable.portable(store.db)
        :portable.clean(JSON.parse(fs.readFileSync(path.join(DATA_DIR,name),'utf8')));
      fs.writeFileSync(path.join(scratch,name),JSON.stringify(safe),{flag:'wx',mode:0o600});
    }
    const args=['-a','-c','-f',out,'-C',scratch,...json];
    if(media.length)args.push('-C',DATA_DIR,...media);
    r=spawnSync(tarPath(),args,{windowsHide:true,encoding:'utf8',maxBuffer:8*1024*1024});
  }finally{
    for(const n of fs.readdirSync(scratch))fs.unlinkSync(path.join(scratch,n));
    fs.rmdirSync(scratch);
  }
  const ms = Date.now() - t0;
  if (r.status !== 0) {
    const msg = (r.stderr || r.stdout || '').toString().trim() || ('tar 退出码 ' + r.status);
    throw new Error('打包失败：' + msg.slice(0, 300));
  }
  let size = 0;
  try { size = fs.statSync(out).size; } catch (e) { size = 0; }
  return { path: out, name: path.basename(out), size, ms, includeProfiles: est.includeProfiles, items: names, sourceBytes: est.total.bytes };
}

// 列出压缩包内容（用于恢复前干跑）
function inspect(zip) {
  const p = String(zip || '').trim();
  if (!p || !fs.existsSync(p)) throw new Error('备份文件不存在：' + p);
  const r = spawnSync(tarPath(), ['-t', '-f', p], { windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('不是有效的 zip：' + ((r.stderr || '').toString().trim().slice(0, 200) || ('退出码 ' + r.status)));
  const entries = String(r.stdout || '').split(/\r?\n/).filter(Boolean);
  const top = new Set();
  let hasProfiles = false;
  let hasData = false;
  entries.forEach((e) => {
    if(/^[\\/]|:|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(e))throw Error('备份内路径无效');
    const parts=e.split(/[\\/]/);
    if (parts[0]) top.add(parts[0]);
    if (parts[0] === 'profiles') hasProfiles = true;
    if (parts[0] === 'douya-data.json') hasData = true;
  });
  return { path: p, name: path.basename(p), entries: entries.length, top: Array.from(top), hasProfiles, hasData, size: (() => { try { return fs.statSync(p).size; } catch (e) { return 0; } })() };
}

// 恢复：先把当前 douya-data.json 存一份 .bak，再解压覆盖
function restore(opts) {
  const o = opts || {};
  const info = inspect(o.path);
  if(!info.hasData)throw Error('备份中没有主库');
  if(o.dryRun)return {dryRun:true,info};
  checkIdle();
  // 有正在跑的浏览器会话时不允许恢复（正在写 profiles）
  let liveRunning = 0;
  try {
    const live = require('./live');
    liveRunning = (store.db.accounts || []).filter((a) => {
      const s = live.sessions && live.sessions.get && live.sessions.get(a.id);
      return !!(s && s.browser && s.browser.isConnected && s.browser.isConnected());
    }).length;
  } catch (e) { liveRunning = 0; }
  if (liveRunning > 0) throw new Error('还有 ' + liveRunning + ' 个账号的浏览器会话开着，先关掉再恢复（在「账号空间」点关闭）');
  ensureDir(DATA_DIR);
  const stage=fs.mkdtempSync(path.join(DATA_DIR,'tmp-restore-'));
  const rollback=path.join(BACKUP_DIR,'restore-'+Date.now());
  const t0=Date.now();
  const files=LIBRARIES.slice(0,2).filter(name=>info.top.includes(name));
  const dirs=['uploads','mix'].filter(name=>info.top.includes(name));
  try{
    const r=spawnSync(tarPath(),['-x','-f',info.path,'-C',stage,...files,...dirs],{windowsHide:true,encoding:'utf8'});
    if(r.status!==0)throw Error('备份解压失败，未更改资料');
    const read=name=>JSON.parse(fs.readFileSync(path.join(stage,name),'utf8').replace(/^\uFEFF/,''));
    const scan=p=>{
      const stat=fs.lstatSync(p);
      if(stat.isSymbolicLink()||stat.isFile()&&stat.nlink>1)throw Error('不支持带链接的备份');
      if(stat.isDirectory())for(const name of fs.readdirSync(p))scan(path.join(p,name));
    };
    scan(stage);
    const db=read(files[0]);
    if(!['accounts','tasks','drafts'].every(k=>Array.isArray(db[k])))throw Error('主库格式不完整');

    if(files.includes(LIBRARIES[1])){
      const obs=portable.clean(read(files[1]));
      fs.writeFileSync(path.join(stage,files[1]),JSON.stringify(obs));
      if(obs.schema!==1||!['rows','peers','queries','logs'].every(k=>Array.isArray(obs[k]))||!obs.settings)throw Error('数据中心备份无效');
    }else if(fs.existsSync(path.join(DATA_DIR,LIBRARIES[1]))){
      throw Error('旧备份缺少数据中心，请使用 JSON 合并以保留现有资料');
    }
    const history=require('./delivery-history').forDb(store.db);
    if(history)history.remember(store.db);
    const restored=portable.restore(db,store.db,history);
    fs.writeFileSync(path.join(stage,files[0]),JSON.stringify(restored),{encoding:'utf8',mode:0o600});
    ensureDir(rollback);
    for(const f of files){
      const src=path.join(DATA_DIR,f);
      if(fs.existsSync(src))fs.copyFileSync(src,path.join(rollback,f));
    }
    for(const f of dirs)fs.cpSync(path.join(stage,f),path.join(DATA_DIR,f),{recursive:true});
    const refresh=()=>{store.reload();require('./center').reload()};
    const replaced=[];
    try{
      for(const f of files){
        fs.renameSync(path.join(stage,f),path.join(DATA_DIR,f));replaced.push(f);
      }
      refresh();
      // Merge with the local history outside the archive. Never replace newer keys.
      if(history){history.sync();store.save(true);}
    }catch(e){
      for(const f of replaced){
        const prior=path.join(rollback,f),dest=path.join(DATA_DIR,f);
        if(fs.existsSync(prior))fs.copyFileSync(prior,dest);
        else fs.unlinkSync(dest);
      }
      refresh();throw e;
    }
    return {dryRun:false,info,ms:Date.now()-t0,backupOfPrevious:path.join(rollback,files[0])};
  }finally{
    if(path.dirname(stage)===DATA_DIR&&path.basename(stage).startsWith('tmp-restore-'))fs.rmSync(stage,{recursive:true,force:true});
  }
}

module.exports = { estimate, create, list, inspect, restore, BACKUP_DIR, DATA_DIR };
