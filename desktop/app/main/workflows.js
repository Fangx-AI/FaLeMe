'use strict';
const fs = require('fs');
const path = require('path');

function summarize(task) {
  const states = task.results.map(r => r.state);
  if (states.includes('running')) return 'running';
  if (states.includes('interrupted')) return 'interrupted';
  if (states.includes('waiting')) return 'waiting';
  if (states.includes('manual')) return 'manual';
  if (states.includes('submitted')) return 'submitted';
  if (states.every(s => s === 'ok')) return 'done';
  if (states.every(s => s === 'skipped')) return 'cancelled';
  if (states.every(s => s === 'fail')) return 'failed';
  return 'partial';
}
function recover(tasks) {
  let changed = false;
  for (const t of tasks) {
    if(!t.articleEmbed && t.status==='running'){
      const active=t.inFlight;
      if (active && t.deliveryCheck && t.kind==='image' && t.accountIds?.includes(active.accountId)) {
        if (!Array.isArray(t.results)) t.results=[];
        if (!t.results.some(r=>r?.accountId===active.accountId)) {
          t.results.push({accountId:active.accountId,name:active.name,platform:active.platform,
            startedAt:active.startedAt,at:active.startedAt,ok:false,state:'unknown',mode:'unknown',
            message:'任务中断，无法确定是否已提交。请先核对这个账号，勿重复发布。'});
        }
        delete t.inFlight;
      }
      t.status='interrupted';t.error='上次任务中断，请先核对平台，未自动重发';changed=true;continue;
    }
    if (!t.articleEmbed || !t.results?.length) continue;
    for (const row of t.results) {
      if (row.state !== 'running') continue;
      const legacy = !t.articleVersion;
      row.state = 'interrupted';
      row.message = legacy ? '旧任务无回执，是否已打开未知，请先核对平台' : '上次填稿中断，请先核对平台';
      changed = true;
    }
    if(t.results.some(r=>r.state==='interrupted'||r.state==='manual'||r.state==='waiting'||r.state==='submitted')&&t.finishedAt){delete t.finishedAt;changed=true;}
    const next = summarize(t);
    if (next !== t.status) { t.status = next; changed = true; }
  }
  return changed;
}
function articleUpdate(task, p, now) {
  const row = task.results.find(r => r.accountId === p.accountId);
  if (!row) throw Error('账号不在这次发布里');
  const state = p.state;
  if(row.state===state && row.attempt===p.attempt)return;
  const transitions = {
    waiting: ['running','skipped'], running: ['manual','fail','interrupted'],
    interrupted: ['running','submitted','skipped'], fail: ['running','submitted','skipped'],
    manual: ['submitted','running','skipped'], submitted: ['ok'], skipped: ['running']
  };
  const received=state==='submitted'&&row.state==='running'&&(task.bjh?.clicked===true||task.sohu?.clicked===true||task.dual?.clicked===true);
  if (!received&&!transitions[row.state]?.includes(state)) throw Error('状态已变化，请刷新发布记录');
  if (state === 'running') {
    if (!p.attempt || task.results.some(r=>r.state==='running')) throw Error('当前有账号正在填稿');
    row.attempt = p.attempt;
  } else if ((row.attempt || '') !== (p.attempt || '')) throw Error('已忽略上一次填稿的回执');
  row.state = state;
  row.at = now;
  row.ok = state === 'ok';
  if(row.ok)row.userVerified=true;
  row.message = {running:'正在打开编辑页', manual:'已填好，待人工发布', fail:p.message || '填稿未完成',
    interrupted:'已中断，继续前请先核对平台', submitted:received?'已取得'+(task.dual?(task.dual.platform==='zhihu'?'知乎':'头条号'):task.sohu?'搜狐号':'百家号')+'提交回执，待核实上线':'用户已确认提交，待核实上线',
    ok:'用户已在平台核实上线',skipped:'已跳过'}[state];
  task.status = summarize(task);
  if (['done','partial','cancelled','failed'].includes(task.status)) task.finishedAt=now;
  else delete task.finishedAt;
}

function createWorkflows({db,save,nextId,mediaGateForDraft,platforms,accountIsKept,assertPublishPace,articlePublish}) {
  const commit = patch => {
    const old = {};
    for (const key of Object.keys(patch)) {old[key]=db[key];db[key]=patch[key];}
    try {save(true);} catch(e) {Object.assign(db,old);throw e;}
    global.__douyaEmit?.({type:'state',tasks:db.tasks,drafts:db.drafts,accounts:db.accounts});
  };
  const account = id => {
    const a = db.accounts.find(a => a.id===id);
    if(!a || !accountIsKept(a)) throw Error('账号未登录或已移除，请重新选择');
    if(Date.parse(a.pauseUntil)>Date.now() || a.health?.ok===false) throw Error(a.name+' 当前已暂停或需要重新检查');
    return a;
  };
  const idsFor = p => {
    const ids = p?.accountIds;
    if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length) throw Error('请勾选账号并去掉重复项');
    return ids;
  };
  return {
    'publish.articleBegin'(p) {
      const ids=idsFor(p), picked=ids.map(account);
      const title=String(p.title||'').trim(),body=String(p.body||'').trim();
      const err=articlePublish.canStart(title,body,ids);
      if(err) throw Error(err);
      if(title.length>120 || body.length>20000) throw Error('标题最多 120 字，正文最多 20000 字，未截断保存');
      for(const a of picked){const msg=articlePublish.blockReason(a.platform);if(msg) throw Error(msg);}
      assertPublishPace(ids);
      const now=new Date().toISOString();
      const draft={id:nextId('d'),kind:'article',title,body,tags:[],media:[],createdAt:now,updatedAt:now};
      const task={id:nextId('t'),draftId:draft.id,title,kind:'article',articleEmbed:true,articleVersion:2,
        status:'waiting',accountIds:ids,scheduledAt:null,createdAt:now,
        results:picked.map(a=>({accountId:a.id,platform:a.platform,state:'waiting',ok:false,message:'未开始',at:null}))};
      commit({tasks:[task,...db.tasks],drafts:[draft,...db.drafts]});
      return {taskId:task.id,draftId:draft.id,accounts:picked.map(({id,platform})=>({id,platform}))};
    },
    'publish.articleResult'(p) {
      const old=db.tasks.find(t=>t.id===p.taskId && t.articleEmbed);
      if(!old) throw Error('找不到文章任务');
      if(p.state==='running'){
        const a=account(p.accountId),row=old.results.find(r=>r.accountId===a.id);
        if(!row || a.platform!==row.platform || articlePublish.blockReason(a.platform)) throw Error('平台不匹配，请核对账号');
      }
      const task={...old,results:old.results.map(r=>({...r}))};
      articleUpdate(task,{...p,message:articlePublish.shortMessage(p.message)},new Date().toISOString());
      commit({tasks:db.tasks.map(t=>t===old?task:t)});
      return {ok:true,status:task.status};
    },
    'publish.videoPlan'(p) {
      const ids=idsFor(p), selected=ids.map(account);
      const files=p.files;
      if (!Array.isArray(files)||!files.length||files.length>20||new Set(files).size!==files.length) throw Error('请选择 1 至 20 个不同的视频');
      if(!['one','multi'].includes(p.mode)||!['now','hour','day'].includes(p.gap)) throw Error('发布方式或间隔无效');
      if(p.mode==='one'&&files.length!==ids.length) throw Error('一对一模式要求视频数与账号数一致');
      if(!p.requestId || typeof p.requestId!=='string') throw Error('缺少批次标识');
      const existing=db.tasks.filter(t=>t.videoBatch===p.requestId);
      if(existing.length && p.confirm) return {count:existing.length,reused:true};
      const now=Date.now(),start=p.at?Date.parse(p.at):now;
      if(!Number.isFinite(start)||start<now) throw Error('请选择未来时间');
      const gap=p.mode==='one'?0:{now:0,hour:3600000,day:86400000}[p.gap];
      const tasks=[],drafts=[],rows=[],warnings=new Set(),valid=new Map();
      const minGap=Math.max(0,Number(db.settings.pubMinGapSec??60))*1000;
      const perMinute=Math.max(0,Math.floor(Number(db.settings.pubPlatformPerMin??3)));
      const scheduled=db.tasks.filter(t=>!t.articleEmbed&&['pending','running'].includes(t.status));
      for(const a of selected) {
        const adapter=platforms.get(a.platform);
        if(!['demo','douyin','xhs'].includes(a.platform)||adapter.loginOnly) throw Error(adapter.label+' 尚未接入视频发布');
      }
      if(p.cover&&!fs.existsSync(p.cover))throw Error('封面文件已丢失，请重新选择');
      const names=files.map(f=>path.basename(f).replace(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}-/i,''));
      const xhs=new Map(selected.filter(a=>a.platform==='xhs').map(a=>[a.id,{accountId:a.id,name:a.name,...require('./xhs-options').defaults(db,a)}]));
      if(p.auto&&[...xhs.values()].some(v=>v.ai===null))throw Error('小红书自动排期前，请先在「小红书后台设置」确认 AI 声明');
      const originals=p.originals??[];
      if(!Array.isArray(originals)||originals.some(x=>typeof x!=='string'))throw Error('请逐条确认原创声明');
      const keys = [originals,selected.map(a=>[a.id,a.platform,a.name,xhs.get(a.id)]),minGap,perMinute,scheduled.map(t=>[t.id,t.accountIds,t.scheduledAt,t.createdAt])];
      const fingerprint = require('crypto').createHash('sha256').update(JSON.stringify([keys,files,p.mode,p.gap,p.at,p.title,p.body,p.tags,p.cover,p.auto,files.map(f=>{const st=fs.statSync(f);return [st.size,st.mtimeMs]})])).digest('hex');
      if(p.confirm && (p.fingerprint!==fingerprint || (p.auto && !db.settings.autoClick))) throw Error('账号、设置或素材发生变化，请重新预览');
      if(p.auto && p.cover) throw Error('自定义封面须在平台页面人工选择，请使用人工确认');
      assertPublishPace(ids);
      for(const [i,file] of files.entries()){
        if(!/\.(mp4|mov|avi|mkv|flv|wmv|webm|m4v)$/i.test(file)||!fs.statSync(file).isFile()||fs.statSync(file).size>10*1024**3||!fs.statSync(file).size)throw Error('视频文件不可用');
        const draft={id:nextId('d'),kind:'video',title:String(p.title||'').trim()||path.parse(names[i]).name,body:String(p.body||''),
          tags:String(p.tags||'').split(/[\s,，#]+/).filter(Boolean),media:[{path:file,name:names[i],size:fs.statSync(file).size}],cover:p.cover||'',createdAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString()};
        drafts.push(draft);
        for(const a of (p.mode==='one'?[selected[i]]:selected)){
          const k=JSON.stringify([a.platform,file]);
          if(!valid.has(k))valid.set(k,mediaGateForDraft(draft,a.platform));
          const check=valid.get(k);
          if(check.error||!check.ok) throw Error(path.basename(file)+' '+(check.error||check.blockers.join('、')));
          (check.warns||[]).forEach(w=>warnings.add(w));
          let time=start+i*gap;
          const earlier=scheduled.concat(tasks).map(t=>({at:Date.parse(t.scheduledAt||t.createdAt),ids:t.accountIds||[],platform:t.platform}));
          const same=earlier.filter(r=>r.ids.includes(a.id)).sort((a,b)=>a.at-b.at);
          const times=earlier.filter(r=>r.platform===a.platform||r.ids.some(id=>db.accounts.find(v=>v.id===id)?.platform===a.platform)).map(r=>r.at).sort((a,b)=>a-b);
          for(let pass=0;pass<=earlier.length*2+2;pass++){
            if(minGap)for(const r of same)if(Math.abs(time-r.at)<minGap)time=r.at+minGap;
            if(!perMinute)break;
            const hits=times.filter(t=>Math.abs(t-time)<60000);
            if(hits.length<perMinute)break;
            time=hits[0]+60000;
            if(pass===earlier.length*2+2)throw Error('排期冲突，请更换发布时间');
          }
          const when=time>now?new Date(time).toISOString():null;
          const itemKey=xhs.has(a.id)?require('crypto').createHash('sha256').update(JSON.stringify([a.id,a.name,file,i,draft.title,draft.body,draft.tags,fs.statSync(file).mtimeMs])).digest('hex'):'';
          const options=itemKey?{xhs:{...xhs.get(a.id),original:originals.includes(itemKey),itemKey}}:{};
          rows.push({...options,name:a.name,platform:platforms.get(a.platform).label,file:names[i],scheduledAt:when});
          tasks.push({...options,id:nextId('tv'),draftId:draft.id,kind:'video',title:draft.title,platform:a.platform,accountIds:[a.id],
            createdAt:draft.createdAt,scheduledAt:when,videoBatch:p.requestId,manualOnly:!p.auto,results:[],status:'pending'});
        }
      }
      if(!p.confirm)return {rows,warnings:[...warnings],fingerprint};
      commit({drafts:[...drafts,...db.drafts],tasks:[...tasks,...db.tasks]});
      return {count:tasks.length};
    }
  };
}
module.exports={createWorkflows,recover,summarize};
