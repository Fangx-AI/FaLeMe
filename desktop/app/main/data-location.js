'use strict';
// Both the desktop session and the local server must resolve the same library.
const path = require('path');
const fs = require('fs');
const os = require('os');
const canonical = path.join(process.env.LOCALAPPDATA || os.homedir(), 'DouyaStudio');
const home = path.join(os.homedir(), 'DouyaStudio');
const bundled = path.resolve(__dirname, '..', 'data');
const override = process.env.DOUYA_ALLOW_DIR_OVERRIDE === '1' && process.env.DOUYA_DATA_DIR;
const db = dir => path.join(dir,'douya-data.json');
function writable(dir) {
  const p = path.join(dir,'.write-probe-' + process.pid + '-' + Date.now());
  try {
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(p,'1',{flag:'wx'});
    fs.unlinkSync(p);
    return true;
  } catch (_) { return false; }
}
function hasLibrary(dir){
  if([db(dir),db(dir)+'.tmp',db(dir)+'.bak',path.join(dir,'electron','Partitions')].some(f=>fs.existsSync(f)))return true;
  const backups=path.join(dir,'backups');
  return fs.existsSync(backups)&&fs.readdirSync(backups).some(f=>f.endsWith('.json'));
}
function choose() {
  if (override) return [path.resolve(override),'override'];
  // Keep the existing portable library and its Electron partitions together.
  const packed = path.basename(__dirname)==='main' && path.basename(path.dirname(__dirname))==='app';
  if(packed && hasLibrary(bundled)) return [bundled,'install-dir-fallback'];
  const dirs=[[canonical,'canonical'],[home,'home-fallback']];
  for(const pair of dirs) if(hasLibrary(pair[0])) return pair;
  for(const pair of dirs) if(writable(pair[0])) return pair;
  return [bundled,'install-dir-fallback'];
}
const [dir,why]=choose();
if(!writable(dir)) throw new Error('当前数据目录不可写，已停止启动以免误用其他账号库。请检查目录权限或磁盘空间。');
module.exports={dir,why,canonical,override:!!override};