'use strict';
// 任务队列：串行执行（同一个 Chrome profile 不能同时开两个实例）
const { db, save, appendLog } = require('./store');
const { publishOne } = require('./publisher');
const receipts = require('./receipt-policy');
const checks = require('./delivery-check');
const histories = require('./delivery-history');

// 可重试判定：网络/超时/页面异常可以重试，未登录/被拒/素材不在重试也没用
const RETRYABLE_RE = /(超时|timeout|ECONNRESET|ECONNREFUSED|net::ERR_|socket hang up|Target closed|Navigation|page.goto|net::ERR_TIMED_OUT|页面加载|ETIMEDOUT)/i;
const NON_RETRYABLE_RE = /(未登录|需要重新登录|素材文件不在|被拒|拒绝|内容草稿已不存在|账号已删除)/;
function isRetryableMessage(msg) {
  const t = String(msg || '');
  if (NON_RETRYABLE_RE.test(t)) return false;
  if (RETRYABLE_RE.test(t)) return true;
  // 不认识的错误默认可重试（可能是临时性的），但上面列的不可恢复类型一律不重试
  return true;
}
const auto = require('./auto');
const autofetch = require('./autofetch');
const verify = require('./verify');

let busy = false;
let timer = null;
const active = new Map(); // taskId -> {cancelled:boolean}

function emitState() {
  if (typeof global.__douyaEmit === 'function') {
    global.__douyaEmit({ type: 'state', accounts: db.accounts, tasks: db.tasks });
  }
}

function findAccount(id) { return db.accounts.find((a) => a.id === id); }
function findDraft(id) { return db.drafts.find((d) => d.id === id); }

async function runTask(taskId) {
  const task = db.tasks.find((t) => t.id === taskId);
  if (!task) throw new Error('任务不存在');
  if(task.articleEmbed || task.release || task.status!=='pending' || active.size) return task;
  if(receipts.legacyRequest(task)){
    task.status='interrupted';
    task.error='旧版外部请求已停用，原记录保留。请核实后在发布页重新选择。';
    save(true);emitState();return task;
  }
  if(task.startedAt || task.finishedAt || task.results && (!Array.isArray(task.results)||task.results.length)){
    task.status='interrupted';
    task.error='已有执行痕迹，已保留原回执。请先核对平台，不会再次提交。';
    save(true);emitState();return task;
  }
  // The desktop release path also uses these account sessions.
  if(require.cache[require.resolve('./release-desktop')]?.exports?.busy?.())return task;

  const history=histories.forDb(db);
  if(history?.restorePending(task)){save(true);emitState();return task;}
  task.status = 'running';
  task.startedAt = new Date().toISOString();
  task.results = [];
  try { save(true); } catch (e) { task.status='pending';delete task.startedAt;throw e; }
  active.set(task.id, { cancelled: false });
  emitState();

  const draft = findDraft(task.draftId);
  if (!draft) {
    task.status = 'failed';
    task.error = '内容草稿已不存在';
    active.delete(task.id); save(); emitState();
    throw new Error(task.error);
  }

  const settings = {...db.settings};
  if(task.manualOnly || task.retryOf) settings.autoClick=false;
  let failed = 0;
  let okCount = 0;

  const image = checks.isImage(draft) || task.kind==='image' || !!task.deliveryCheck;
  for (const accountId of new Set(task.accountIds)) {
    if (active.get(task.id) && active.get(task.id).cancelled) {
      task.status = 'cancelled';
      break;
    }
    const account = findAccount(accountId);
    if(task.retryOf){
      const parent=db.tasks.find(t=>t.id===task.retryOf);
      if(!parent || parent.draftId!==task.draftId || !receipts.retryable(db,parent,null,task).includes(accountId)){
        task.results.push({accountId,state:'skipped',ok:false,message:'原回执、账号或后续任务有变化，未执行重试'});failed++;continue;
      }
    }
    if(account && (account.provisional || account.identityMismatch || account.identityUnverified || (task.platform && account.platform!==task.platform) || account.loginState!=='ok'||account.health?.ok===false)) {
      task.results.push({accountId,state:'fail',beforeSubmit:true,ok:false,message:'账号已变更或离线，任务已停止'}); failed++; continue;
    }
    if (!account) {
      task.results.push({ accountId, ok: false, state: 'fail', beforeSubmit:true, message: '账号已删除' });
      failed++;
      continue;
    }
    // 连续失败暂停：暂停期内直接跳过该账号
    const policy = (settings && settings.retryPolicy) || {};
    if (account.pauseUntil && new Date(account.pauseUntil).getTime() > Date.now()) {
      task.results.push({ accountId, name: account.name, platform: account.platform, ok: false, state: 'paused', message: '账号连续发布失败，已暂停到 ' + account.pauseUntil + '（可在面板上手动恢复）', at: new Date().toISOString() });
      failed++;
      appendLog({ level: 'warn', msg: '账号 ' + account.name + ' 处于暂停期，跳过本次发布', taskId: task.id, accountId });
      save();
      emitState();
      continue;
    }
    const entry = { accountId, name: account.name, platform: account.platform, startedAt: new Date().toISOString() };
    // Record the active target before handing it to the browser. After a crash we cannot
    // infer whether a click happened, and must not replay this target or mark it successful.
    if (image && task.deliveryCheck) {
      task.inFlight = {...entry};
      try { save(true); } catch(e) {
        delete task.inFlight;
        task.status='interrupted';task.error=e.message;active.delete(task.id);emitState();throw e;
      }
    }
    try {
      // 失败自动重试：需要人工（演练/未登录）不重试，其它失败最多再试 2 次
      const retryConf = (settings && settings.retry) || {};
      const retries = Math.max(0, Math.min(5, Number(task.retries != null ? task.retries : (retryConf.maxAttempts != null ? retryConf.maxAttempts : (settings && settings.maxRetries) || 2))));
      const backoffMs = Math.max(0, Math.min(60, Number(retryConf.backoffSec != null ? retryConf.backoffSec : 3))) * 1000;
      const retryableOnly = retryConf.retryableOnly !== false;
      const maxAttempts = 1 + retries;
      let r = null;
      const tries = [];
      const canProceed = () => !active.get(task.id)?.cancelled && task.status==='running' &&
        db.tasks.includes(task) && findAccount(accountId)===account && findDraft(task.draftId)===draft &&
        account.loginState==='ok' && !account.provisional && !account.identityMismatch && !account.identityUnverified &&
        account.health?.ok!==false && !(Date.parse(account.pauseUntil)>Date.now()) &&
        (!settings.autoClick || db.settings.autoClick===true) &&
        checks.matches(db,task,draft,account) && !receipts.conflict(db,task,accountId);
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (active.get(task.id) && active.get(task.id).cancelled) break;
        if(image && !canProceed()) {
          r={ok:false,state:'skipped',beforeSubmit:true,message:'图文、账号已变更或已有排期回执，未提交，请重新核对'};
          break;
        }
        const release=image && history?.reserve(task,accountId);
        if(image && !release){
          r={ok:false,state:'unknown',message:'历史提交记录待核实，未重复提交'};
          break;
        }
        const attemptId=image ? require('crypto').randomUUID() : undefined;
        let evidence;
        try {
          r = await publishOne(task, draft, account, settings, image ? canProceed : undefined, attemptId);
          evidence=r;
        } catch (err) {
          evidence=err;
          const beforeSubmit=(err?.beforeSubmit===true || (!image && err?.fatal===true)) && !receipts.dispatched(err);
          r = {ok:false,beforeSubmit,mode:beforeSubmit?'error':'unknown',
            message:err?.message || String(err),fatal:!!err?.fatal};
        }
        if(image) {
          // The reply belongs to this invocation only. A stale failure cannot
          // release its reservation and a stale success cannot complete it.
          if(!db.tasks.includes(task) || task.status!=='running') {
            active.delete(task.id);
            return {...task,status:'interrupted',error:'任务已变更，迟到的回执未采用，请核实平台'};
          }
          const expected={taskId:task.id,draftId:task.draftId,accountId,platform:entry.platform,attemptId};
          const mismatched=Object.entries(expected).some(([key,value])=>evidence?.[key]!=null&&evidence[key]!==value);
          // A later edit can stop the next target. The submitted snapshot is
          // already fixed, so never reinterpret it using newly edited files.
          if(mismatched || findAccount(accountId)!==account || findDraft(task.draftId)!==draft ||
            account.identityMismatch || account.identityUnverified || !checks.matches(db,task,draft,account,false)) {
            r={ok:false,mode:'unknown',message:'任务、账号或图文与本次提交不一致，结果待核实'};
          }
        }
        const disposition=receipts.outcome(r,image);
        if(release && disposition==='fail')release();
        r={...r,ok:disposition==='ok',state:disposition};
        tries.push({
          attempt, attemptId, ok: !!r.ok, mode: r.mode, message: r.message || '', diag: r.diag || '',
          at: new Date().toISOString(),
        verifyBaseAt: new Date().toISOString(),
        });
        if (r.mode==='need-login') {account.loginState='expired';break;}
        if (r.state!=='fail') break;
        if (r.fatal) { tries[tries.length - 1].stoppedBy = '致命错误'; break; }
        if (retryableOnly && attempt < maxAttempts && !isRetryableMessage(r.message)) {
          appendLog({ level: 'info', msg: '错误不属于可恢复类型，不再重试：' + (r.message || ''), taskId: task.id, accountId });
          tries[tries.length - 1].stoppedBy = '不可恢复';
          break;
        }
        if (attempt < maxAttempts) {
          const wait = Math.max(backoffMs * attempt, 500);
          appendLog({ level: 'warn', msg: `第 ${attempt} 次失败，${Math.round(wait / 1000)} 秒后重试：` + (r.message || ''), taskId: task.id, accountId });
          await new Promise((res) => setTimeout(res, wait));
        }
      }
      if (!r) { delete task.inFlight; failed++; continue; }
      const state = r.state;
      Object.assign(entry, {
        at:new Date().toISOString(),
        ok: !!r.ok, state, beforeSubmit:state==='fail'||(state==='skipped'&&r.beforeSubmit===true), mode: r.mode, message: r.message || '', diag: r.diag || '',
        steps: r.logs || [], tries, attempts: tries.length, finishedAt: new Date().toISOString()
      });
      if (r.ok) {
        okCount++;
        account.lastPublishAt = new Date().toISOString();
        if (account.failStreak) account.failStreak = 0;
        if (account.pauseUntil) delete account.pauseUntil;
      } else {
        failed++;
        if (state === 'fail' && !(r.mode === 'manual')) {
          account.failStreak = (Number(account.failStreak) || 0) + 1;
          const maxFail = Number(policy.pauseAfterFailures) || 0;
          if (maxFail > 0 && account.failStreak >= maxFail) {
            const mins = Math.max(1, Math.min(1440, Number(policy.pauseMinutes) || 30));
            account.pauseUntil = new Date(Date.now() + mins * 60000).toISOString();
            account.pauseCount = (Number(account.pauseCount) || 0) + 1;
            account.lastPausedAt = new Date().toISOString();
            appendLog({ level: 'warn', msg: '账号 ' + account.name + ' 连续失败 ' + account.failStreak + ' 次，暂停发布到 ' + account.pauseUntil, taskId: task.id, accountId });
          }
        }
      }
    } catch (err) {
      failed++;
      Object.assign(entry, { ok: false, state: 'unknown', message: err.message, finishedAt: new Date().toISOString() });
      appendLog({ level: 'error', msg: '任务异常：' + err.message, taskId: task.id, accountId });
    }
    delete task.inFlight;
    task.results.push(entry);
    try { save(true); } catch(e) {
      task.status='interrupted';task.error=e.message;active.delete(task.id);emitState();throw e;
    }
    emitState();
  }

  if(active.get(task.id)?.cancelled && task.results.every(r=>r.beforeSubmit)) task.status='cancelled';
  if (task.status !== 'cancelled') {
    task.status = task.results.some(r=>['manual','unknown','review','submitted'].includes(r.state)) ? 'manual' : failed === 0 ? 'done' : (okCount > 0 ? 'partial' : 'failed');
  }
  task.finishedAt = new Date().toISOString();
  active.delete(task.id);
  save(true);
  emitState();
  appendLog({ level: 'info', msg: '任务结束：' + task.status, taskId: task.id });
  return task;
}

function cancel(taskId) {
  const a = active.get(taskId);
  if (a) a.cancelled = true;
  const task = db.tasks.find((t) => t.id === taskId);
  if (task && (a || task.status==='pending'))histories.forDb(db)?.close(task);
  if (task && task.status === 'pending') {
    task.status = 'cancelled';
    try { save(true); } catch(e) { task.status='pending';throw e; }
    emitState();
  }
  return true;
}

let verifyBusy = false;

async function verifyTick() {
  if (verifyBusy) return;
  if (!verify.isRunning()) {
    const conf = verify.conf();
    if (!conf.enabled) return;
    if (!verify.due(Date.now()).length) return;
    verifyBusy = true;
    try {
      await verify.runNow({ limit: 3 });
    } catch (e) {
      appendLog({ level: 'warn', msg: '回访核对出错：' + ((e && e.message) || e) });
    } finally {
      verifyBusy = false;
    }
  }
}

async function tick() {
  if (busy) return;
  verifyTick().catch(() => {});
  // 定时巡检：只在没有发布任务在跑的时候做，避免两个浏览器抢资源
  if (!auto.isPatrolling()) {
    auto.maybePatrol().catch(() => {});
  }
  const now = Date.now();
  const due = db.tasks.filter(t=>!t.articleEmbed).sort((a,b)=>Date.parse(a.scheduledAt||a.createdAt)-Date.parse(b.scheduledAt||b.createdAt)).find((t) => t.status === 'pending' && (!t.scheduledAt || new Date(t.scheduledAt).getTime() <= now));
  if (!due) {
    if (!auto.isPatrolling()) {
      autofetch.maybeRun().catch(e=>appendLog({level:'warn',msg:'自动采集失败 '+e.message}));
      if(process.versions.electron&&!active.size&&!verifyBusy&&!verify.isRunning()&&!autofetch.isRunning())
        require('./center').watch.tick().catch(e=>appendLog({level:'warn',msg:'小红书后台更新失败 '+e.message}));
    }
    return;
  }
  busy = true;
  try {
    await runTask(due.id);
  } catch (e) {
    appendLog({ level: 'error', msg: '调度失败：' + e.message, taskId: due.id });
  } finally {
    busy = false;
  }
}

function start() {
  if (timer) return;
  timer = setInterval(tick, 15000);
  appendLog({ level: 'info', msg: '任务调度已启动（15 秒一轮）' });
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = {
  isRetryableMessage, start, stop, runTask, cancel, tick };
