'use strict';
// 发布引擎：真实创作者中心网页 + DOM 驱动（不用私有接口）
const fs = require('fs');
const path = require('path');
const { appendLog, UPLOAD_DIR } = require('./store');
const { launchForAccount, hasCookie } = require('./chrome');
const platforms = require('./platforms');

const DIAG_DIR = path.join(UPLOAD_DIR, 'diag');
fs.mkdirSync(DIAG_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

class PageWrap {
  constructor(page, adapter, settings) {
    this.page = page;
    this.adapter = adapter;
    this.settings = settings;
    this.step = (settings && settings.stepDelayMs) || 300;
    this.logs = [];
  }

  log(msg, extra) {
    this.logs.push(msg);
    appendLog(Object.assign({ level: 'info', msg }, extra || {}));
  }

  async goto(url, waitUntil) {
    this.log('打开 ' + url);
    await this.page.goto(url, { waitUntil: waitUntil || 'domcontentloaded', timeout: 90000 });
    await sleep(this.step);
  }

  async currentUrl() {
    return this.page.url();
  }

  /** 在页面里找元素（支持 CSS 或 [data-dy-text=xxx] 兜底） */
  async find(selectors, timeoutMs = 15000) {
    const list = Array.isArray(selectors) ? selectors : [selectors];
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (const sel of list) {
        const h = await this.page.$(sel);
        if (h) {
          const vis = await h.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const st = getComputedStyle(el);
            return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
          }).catch(() => false);
          if (vis) return h;
        }
      }
      await sleep(250);
    }
    return null;
  }

  async exists(selectors) {
    return !!(await this.find(selectors, 1200));
  }

  async click(selectors, timeoutMs = 15000) {
    const h = await this.find(selectors, timeoutMs);
    if (!h) throw new Error('找不到可点击元素：' + JSON.stringify(selectors));
    await h.evaluate((el) => {
      el.scrollIntoView({ block: 'center' });
      el.click();
    });
    await sleep(this.step);
    return true;
  }

  /** 按可见文字点按钮/标签 */
  async clickByText(texts, timeoutMs = 15000) {
    const list = Array.isArray(texts) ? texts : [texts];
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (const t of list) {
        const clicked = await this.page.evaluate((needle) => {
          const nodes = Array.from(document.querySelectorAll('button,[role="button"],a,div,span,label,li,strong'));
          const norm = (s) => (s || '').replace(/\s+/g, '');
          const want = norm(needle);
          const cands = nodes.filter((el) => {
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return false;
            const st = getComputedStyle(el);
            if (st.visibility === 'hidden' || st.display === 'none') return false;
            return norm(el.innerText) === want || norm(el.textContent) === want;
          });
          if (!cands.length) return false;
          const el = cands[0];
          el.scrollIntoView({ block: 'center' });
          el.click();
          return true;
        }, t);
        if (clicked) {
          this.log('点击「' + t + '」');
          await sleep(this.step);
          return true;
        }
      }
      await sleep(300);
    }
    throw new Error('找不到文字为 ' + JSON.stringify(list) + ' 的可点击元素');
  }

  /** 填输入框 / 文本域 / contenteditable，触发 React/Vue 能识别的原生事件 */
  async fill(selectors, value, timeoutMs = 15000) {
    const list = Array.isArray(selectors) ? selectors : [selectors];
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (const sel of list) {
        const done = await this.page.evaluate(({ sel, value }) => {
          const el = document.querySelector(sel);
          if (!el) return false;
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return false;
          el.focus();
          if (el.isContentEditable) {
            el.textContent = '';
            document.execCommand('insertText', false, value);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            return true;
          }
          const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
            : el instanceof HTMLInputElement ? HTMLInputElement.prototype : null;
          if (!proto) return false;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
          setter.call(el, value);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Unidentified' }));
          el.blur();
          return true;
        }, { sel, value });
        if (done) {
          this.log('已填写 ' + sel + ' ← ' + String(value).slice(0, 40));
          await sleep(this.step);
          return true;
        }
      }
      await sleep(250);
    }
    throw new Error('找不到可填写元素：' + JSON.stringify(list));
  }

  /** 等文本出现（上传成功、封面编辑等标志） */
  async waitForTexts(texts, timeoutMs = 120000) {
    const list = Array.isArray(texts) ? texts : [texts];
    try {
      await this.page.waitForFunction((wanted) => {
        const body = document.body ? (document.body.innerText || '') : '';
        return wanted.some((w) => body.includes(w));
      }, { timeout: timeoutMs, polling: 500 }, list);
      return true;
    } catch (e) {
      return false;
    }
  }

  async bodyText() {
    return this.page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
  }

  /** 等文件输入框出现后直接塞文件（不需要弹出系统对话框） */
  async uploadFile(selectors, files, timeoutMs = 60000) {
    const list = Array.isArray(selectors) ? selectors : [selectors];
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (const sel of list) {
        const handles = await this.page.$$(sel);
        if (handles.length) {
          await handles[0].uploadFile(...files);
          this.log('已选择文件 ' + files.join(' , '));
          await sleep(this.step);
          return true;
        }
      }
      await sleep(300);
    }
    throw new Error('页面上没有出现文件选择框（' + list.join(' / ') + '）');
  }

  async waitForSelectorAny(selectors, timeoutMs = 30000) {
    const h = await this.find(selectors, timeoutMs);
    return !!h;
  }

  async shot(name, extra) {
    const base = path.join(DIAG_DIR, stamp() + '-' + String(name).replace(/[^\w.-]+/g, '_'));
    const file = base + '.png';
    try {
      await this.page.screenshot({ path: file });
    } catch (e) { /* 截图失败不影响主流程 */ }
    if (!extra) return file;
    // 失败归档：把现场 HTML、步骤、页面信息一起存下来，事后能复现问题
    try {
      const html = await this.page.content();
      fs.writeFileSync(base + '.html', html, 'utf8');
    } catch (e) { /* ignore */ }
    try {
      fs.writeFileSync(base + '.json', JSON.stringify(Object.assign({
        url: this.page.url(),
        title: await this.page.title().catch(() => ''),
        at: new Date().toISOString(),
        label: name,
        steps: this.logs || [],
      }, extra || {}), null, 1), 'utf8');
    } catch (e) { /* ignore */ }
    return file;
  }
}

/** 检查某个账号是不是还登录着（打开创作者首页看有没有被踢回登录页） */
async function checkLogin(account, settings, opts = {}) {
  const adapter = platforms.get(account.platform);
  const browser = await launchForAccount(account, settings, Object.assign({ headless: true }, opts));
  try {
    const page = await browser.newPage();
    await page.goto(adapter.homeUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(2500);
    const cookieInfo = await hasCookie(page, adapter.cookieKeys, [new URL(adapter.homeUrl).origin]);
    const url = page.url();
    const text = await page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
    const kicked = /login|passport|sso/i.test(url) || (adapter.loginTexts || []).some((t) => text.includes(t));
    const ok = !kicked && (cookieInfo.ok || adapter.cookieOptional === true);
    appendLog({
      level: 'info',
      msg: (ok ? '登录有效' : '需要登录') + ' · ' + account.name,
      accountId: account.id, url, cookies: cookieInfo.hit
    });
    return { ok, url, cookieHit: cookieInfo.hit, cookieNames: cookieInfo.all.slice(0, 12), hasCookieKeys: adapter.cookieKeys };
  } finally {
    await browser.close().catch(() => {});
  }
}

/** 打开有头浏览器让用户自己扫码登录，登录成功后关闭 */
async function openLogin(account, settings) {
  const adapter = platforms.get(account.platform);
  const browser = await launchForAccount(account, settings, { headless: false });
  const page = (await browser.pages())[0] || (await browser.newPage());
  await page.goto(adapter.loginUrl || adapter.homeUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
  appendLog({ level: 'info', msg: '已打开登录窗口，请在该窗口扫码/登录 · ' + account.name, accountId: account.id });

  // 最多等 15 分钟，或者浏览器被关掉
  const deadline = Date.now() + 15 * 60 * 1000;
  let closed = false;
  browser.on('disconnected', () => { closed = true; });
  while (Date.now() < deadline && !closed) {
    await sleep(3000);
    try {
      const cookieInfo = await hasCookie(page, adapter.cookieKeys, [new URL(adapter.homeUrl).origin]);
      const url = page.url();
      if (cookieInfo.ok && !/login|passport|sso/i.test(url)) {
        // 刚扫码时 cookie 可能还没落盘，等一下再复查一次，避免「刚登录就被判过期」
        await sleep(1200);
        let again = { ok: false, hit: [] };
        try { again = await hasCookie(page, adapter.cookieKeys, [new URL(adapter.homeUrl).origin]); } catch (e) { /* ignore */ }
        const finalHit = (again && again.ok) ? again.hit : cookieInfo.hit;
        appendLog({ level: 'info', msg: '登录成功 · ' + account.name + '（cookie：' + (finalHit || []).join('/') + '）', accountId: account.id, cookies: finalHit });
        await browser.close().catch(() => {});
        return { ok: true, cookieHit: finalHit };
      }
    } catch (e) {
      // 页面跳转时 evaluate 可能失败，继续轮询
    }
  }
  let lastUrl = '';
  try { lastUrl = page.url(); } catch (e) { /* ignore */ }
  appendLog({ level: 'warn', msg: (closed ? '登录窗口被关闭（未检测到登录）' : '等待登录超时') + ' · ' + account.name + ' · 最后停在 ' + lastUrl, accountId: account.id });
  await browser.close().catch(() => {});
  return { ok: false, reason: (closed ? '窗口被关闭' : '等待登录超时') + (lastUrl ? '（最后停在 ' + lastUrl + '）' : '') };
}

/**
 * 发布一条内容到一个账号。
 * 返回 { ok, mode: 'published'|'manual'|'need-login', diag, logs }
 */
// 话题统一成数组：老数据里 tags 可能是 '口播,小红书' 这样的字符串，平台适配器会 .map 崩掉
function tagList(v) {
  if (Array.isArray(v)) return v.map((x) => String(x || '').trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(/[,，\s#]+/).map((x) => x.trim()).filter(Boolean);
  return [];
}

async function publishOne(task, draft, account, settings, canProceed, attemptId) {
  // Capture the invocation before the browser yields. This correlates the local
  // operation only, and does not prove the platform has published anything.
  const scope=attemptId && {attemptId,taskId:task.id,draftId:draft.id,accountId:account.id,platform:account.platform};
  const result=await publishInEditor(task,draft,account,settings,canProceed);
  return scope ? {...scope,...result} : result;
}
async function publishInEditor(task, draft, account, settings, canProceed) {
  if(require('./receipt-policy').legacyRequest(task))throw Error('旧版外部请求已停用，未执行');
  const adapter = platforms.get(account.platform);
  const red=account.platform==='xhs',xs=red?require('./xhs-options'):null;
  if(red&&task?.xhs&&(task.xhs.accountId!==account.id||task.xhs.name!==account.name))throw Error('小红书账号与确认时不一致');
  const options=red?(task?.xhs||xs.defaults({settings},account)):null;
  if(red&&settings.autoClick&&!settings.precheckOnly&&(!task?.xhs||typeof options.ai!=='boolean')){
    const err=new Error('小红书自动任务缺少已确认的合集或 AI 声明，请使用核对发布或重新预览排期');
    err.beforeSubmit=true;err.fatal=true;throw err;
  }
  if (adapter.loginOnly) {
    return { ok: false, mode: 'fail', beforeSubmit:true, logs: [], message: '这个平台目前只支持登录，还不能自动发布' };
  }
  const mediaPaths = (draft.media || []).map((m) => (typeof m === 'string' ? m : (m && m.path))).filter(Boolean);
  const files = mediaPaths.filter((p) => fs.existsSync(p));
  if (!files.length || files.length!==mediaPaths.length) {
    const err = new Error('素材文件不在了：' + mediaPaths.join(','));
    err.beforeSubmit = true;
    err.fatal = true;
    throw err;
  }

  const missingReceipt = draft.kind==='image' ? 'unknown' : 'manual';
  let handedOff = false;
  const browser = await launchForAccount(account, settings, { publishDirect: true, headless: !!settings.autoClick && settings.showBrowser === false });
  const logs = [];
  let page = null;
  try {
    page = await browser.newPage();
    page.setDefaultTimeout(60000);
    const P = new PageWrap(page, adapter, settings);
    P.log('开始发布「' + draft.title + '」到 ' + adapter.label + ' · ' + account.name, { taskId: task.id, accountId: account.id });

    // 1) 先确认登录
    await P.goto(adapter.homeUrl);
    await sleep(1500);
    const cookieInfo = await hasCookie(page, adapter.cookieKeys, [new URL(adapter.homeUrl).origin]);
    const text = await P.bodyText();
    const kicked = /login|passport|sso/i.test(page.url()) || (adapter.loginTexts || []).some((t) => text.includes(t));
    if (kicked && !cookieInfo.ok) {
      const diag = await P.shot('need-login', { reason: 'not-logged-in' });
      return { ok: false, mode: 'need-login', diag, logs: P.logs, message: '账号未登录，请先点「登录」扫码' };
    }

    // 2) 打开发布页
    const pubUrl = adapter.publishUrlFor ? adapter.publishUrlFor(draft) : adapter.publishUrl;
    await P.goto(pubUrl);
    await sleep(1200);

    // 3) 选类型（图文 / 视频）
    const isVideo = /\.(mp4|mov|m4v|avi|webm|flv|mkv|wmv)$/i.test(files[0]);
    if(red){
      const state=await page.evaluate(xs.control,{action:'read',account:account.name,...options});
      if(!state||state.error)throw Error('上传前未核实小红书账号，已停止');
    }
    if (adapter.pickKind) await adapter.pickKind(P, isVideo);

    // 4) 塞文件
    await adapter.upload(P, files, isVideo);

    // 5) 等上传完成的标志
    const uploaded = await P.waitForTexts(adapter.successTexts && adapter.successTexts.uploaded || ['上传成功', '上传完成', '重新上传'], 180000);
    if (!uploaded) {
      const diag = await P.shot('upload-timeout', { reason: 'upload-timeout' });
      return { ok: false, mode: 'fail', beforeSubmit:true, diag, logs: P.logs, message: '文件上传没有出现成功标志（可能需要更久，或平台改版）' };
    }

    // 6) 填标题 / 正文
    await adapter.fillForm(P, { title: draft.title, body: draft.body || '', tags: tagList(draft.tags), isVideo, files, accountName:account.name });

    if(red&&(options.collection||options.original||typeof options.ai==='boolean')){
      await xs.apply((fn,v)=>page.evaluate(fn,v),sleep,account.name,options,!settings.autoClick||!!settings.precheckOnly);
      P.log('小红书合集和声明已按本次设置核对');
    }
    // 7) 发布：演练模式停在发布前，等人点
    // 6.5) 预检模式：填完表、截图、马上收工，不点发布也不等成功标志
  if (settings && settings.precheckOnly) {
    const diag = await P.shot('precheck', { reason: 'precheck' });
    const bodyText = await P.bodyText();
    const titleSnippet = String(draft.title || '').slice(0, 10);
    const bodySnippet = String(draft.body || '').slice(0, 10);
    const fieldState = await page.evaluate((ts, bs) => {
      const els = Array.from(document.querySelectorAll('input, textarea, [contenteditable="true"]'));
      const vals = els.map((e) => (e.value != null ? String(e.value) : (e.innerText || '')));
      const anyFieldHas = (s) => (s ? vals.some((v) => v.indexOf(s) >= 0) : false);
      return { titleTyped: anyFieldHas(ts), bodyTyped: anyFieldHas(bs), fieldCount: els.length };
    }, titleSnippet, bodySnippet);
    const checks = {
      mediaPicked: files.length > 0,
      titleTyped: fieldState.titleTyped,
      bodyTyped: fieldState.bodyTyped,
      fieldCount: fieldState.fieldCount,
      files: files.length,
    };
    P.log('预检完成：表单已填好，停在发布按钮前（没有点发布）', { accountId: account.id });
    return { ok: true, mode: 'precheck', diag, logs: P.logs, checks, message: '预检完成：停在发布按钮前' };
  }

    const stopped = () => ({ok:false,mode:'fail',fatal:true,beforeSubmit:true,message:'已取消或发布信息有变化，未提交，请重新核对'});
    if (!settings.autoClick) {
      if(canProceed && !canProceed())return stopped();
      handedOff = true;
      const diag = await P.shot('ready-to-publish');
      P.log('演练模式：表单已填好，请在浏览器窗口里确认后自己点发布；我会继续等成功标志', { taskId: task.id });
      const ok = (await adapter.waitPublished(P, (settings.videoWaitSeconds || 900) * 1000)) === true;
      return { ok: !!ok, mode: ok ? 'published' : missingReceipt, diag, logs: P.logs, message: ok ? (account.platform==='demo'?'本地演练完成，未向任何平台发布':'已收到平台成功提示，请在作品管理中核验') : '未收到成功提示，请先查看作品管理，勿重复发布' };
    }

    if(red){
      const checked=await page.evaluate(xs.control,{action:'read',account:account.name,...options});
      if(!checked?.collectionOK||!checked.originalOK||!checked.aiOK||checked.opened||typeof options.ai!=='boolean')throw Error('合集或 AI 声明发生变化，未提交');
    }
    if(canProceed && !canProceed())return stopped();
    handedOff = true;
    await adapter.submit(P);
    const ok = (await adapter.waitPublished(P, (settings.videoWaitSeconds || 900) * 1000)) === true;
    const diag = await P.shot(ok ? 'published' : 'submit-maybe-failed', ok ? null : {
      reason: '点了发布但没等到成功提示（可能是审核中、被风控拦下、或成功文案跟预期不一样）',
      expectTexts: adapter.successTexts && adapter.successTexts.published,
    });
    return { ok: !!ok, mode: ok ? 'published' : missingReceipt, diag, logs: P.logs, message: ok ? (account.platform==='demo'?'本地演练完成，未向任何平台发布':'已收到平台成功提示，请在作品管理中核验') : '已尝试提交，未收到回执，请到平台核实，勿重复发布' };
  } catch (err) {
    const diag = page ? await new PageWrap(page, adapter, settings).shot('error', { reason: String(err && err.message || err) }).catch(()=> '') : '';
    appendLog({ level: 'error', msg: '发布异常：' + err.message, taskId: task.id, accountId: account.id });
    return { ok: false, mode: handedOff?missingReceipt:'fail', beforeSubmit:!handedOff, diag, logs, message: handedOff?'结果未知，请先核对平台：'+err.message:err.message };
  } finally {
    await browser.close().catch(() => {});
  }
}

module.exports = { publishOne, checkLogin, openLogin, PageWrap, sleep };
