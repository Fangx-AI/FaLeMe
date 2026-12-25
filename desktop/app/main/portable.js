'use strict';
// Portable data never grants access to a platform or permission to submit.
const forbidden = /^(?:proto|constructor|prototype|apikey|keytail|accesskey|secretkey|credentials?|password|passwd|pwd|secret|clientsecret|authorization|auth|oauth|cookies?|session(?:id|data|key)?|headers?|proxy(?:password|user)?|defaultproxy|webhook|seal|approval(?:id|key|s)?|permissions?|authorizationid|agent.*|.*token(?:s|tail)?|.*signature)$/i;
function clean(value) {
  return JSON.parse(JSON.stringify(value,(k,v)=>{
    if(forbidden.test(k.replace(/[^a-z0-9]/gi,'')))return undefined;
    if(typeof v==='string' && /^https?:\/\//i.test(v)){
      try {
        const u=new URL(v);
        if(u.username || u.password || [...u.searchParams.keys()].some(x=>forbidden.test(x.replace(/[^a-z0-9]/gi,''))))return undefined;
      }catch{}
    }
    return v;
  }));
}
function portable(db){
  const data=clean(db);
  data.settings={groups:groups(data.settings?.groups)};
  delete data.environments;
  return data;
}
const groups=items=>Array.isArray(items)?items.filter(s=>typeof s==='string' && s.trim()):[];
function names(local,incoming){
  return [...new Set([...groups(local.settings?.groups),...groups(incoming.settings?.groups),
    ...(incoming.accounts||[]).flatMap(a=>groups(a?.groups))])];
}
function newAccount(a){
  const result={id:a.id,platform:a.platform,name:a.name,platformUid:a.platformUid,
    groups:groups(a.groups),loginState:'expired'};
  return result;
}
function pause(db,history){
  for(const row of db.studioReleases||[]){
    if(row.phase==='sending'){row.phase='unknown';row.message='旧回执待核对，禁止重发';row.clickedAt ||= row.at || row.createdAt;}
    if(['ready','preparing'].includes(row.phase)){row.phase='stopped';row.message='旧预检已停用';}
  }
  for(const task of db.tasks||[]){
    if(!task || !['pending','waiting','scheduled','running','queued','paused'].includes(task.status))continue;
    task.manualOnly=true;
    task.restored=true;
    if(history?.restorePending(task))continue;
    const unknown=task.status==='running'||task.startedAt||task.finishedAt||task.results?.length;
    task.status=unknown?'interrupted':'cancelled';
    task.error=unknown?'旧任务曾执行，请先核对平台回执。':'恢复的排期已停用，请核对后重新安排。';
  }
  return db;
}
function restore(db,local,history){
  if(local.tasks.some(t=>['pending','running'].includes(t.status)))throw Error('请先处理当前待发任务，再恢复备份。');
  const incoming=portable(db);
  history?.remember(incoming);
  pause(incoming,history);
  const ids=new Set(local.accounts.map(a=>a.id));
  const releases=new Map((local.studioReleases||[]).map(row=>[row.id,row]));
  for(const row of incoming.studioReleases||[]){
    const old=releases.get(row.id);
    if(old && (old.key!==row.key || old.accountId!==row.accountId))throw Error('备份回执与本机记录冲突，请先核对。');
    if(!old || (!old.clickedAt && row.clickedAt))releases.set(row.id,row);
  }
  return {...incoming,settings:{...local.settings,groups:names(local,incoming)},
    studioReleases:[...releases.values()],
    accounts:[...local.accounts,...incoming.accounts.filter(a=>!ids.has(a.id)).map(newAccount)],
    environments:local.environments};
}
module.exports={portable,clean,newAccount,names,pause,restore};
