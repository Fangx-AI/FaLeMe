'use strict';
// Legacy manifest interface. This preview has no update directory or installer.
function parseVer(v) {
  return String(v || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
}
function newer(a, b) {
  const x = parseVer(a), y = parseVer(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] || 0, q = y[i] || 0;
    if (p > q) return 1;
    if (p < q) return -1;
  }
  return 0;
}

function currentVersion(){return require('../package.json').version;}
function disabled(){
  throw Error('当前未启用旧版更新服务。');
}
module.exports={check:disabled,fetch:disabled,currentVersion,newer};
