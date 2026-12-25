'use strict';
// Compatibility boundary for the historical XDY adapter (@xiaodouyabuilder/xdy-cli).
// Do not search for a CLI, read older caches/credentials, or launch a process.
// Backups that include legacy interface data must not silently import it.
function disabled(){
  throw Error('当前未启用旧版开放接口。请使用本机账号或导入报表。');
}
module.exports={
  load:disabled,
  sync:disabled,
  progress:()=>null,
  stop:disabled
};
