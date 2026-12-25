'use strict';
// 本地数据仓库：账号 / 内容 / 任务 / 设置 / 日志
// 存储原则：**任何情况下都不能把用户数据变成空**。
// 读失败 → 依次尝试 .bak / .tmp / backups/*.json / before-restore-*.json；
// 写盘 → 先写 .tmp 再 rename，并把上一版留成 .bak。
const fs = require('fs');
const os = require('os');
const path = require('path');

const {dir: DATA_DIR, why: DATA_WHY, canonical: CANONICAL_DIR, override: ALLOW_OVERRIDE} = require('./data-location');

// 数据目录决策落盘，出问题时有据可查（写在最终目录里，避免日志都找不到）
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, 'data-dir.txt'),
    [
      'time=' + new Date().toISOString(),
      'chosen=' + DATA_DIR,
      'why=' + DATA_WHY,
      'canonical=' + CANONICAL_DIR,
      'localappdata=' + String(process.env.LOCALAPPDATA),
      'homedir=' + os.homedir(),
      'override=' + (ALLOW_OVERRIDE ? String(process.env.DOUYA_DATA_DIR || '') : 'off'),
      'execPath=' + process.execPath,
    ].join('\r\n'), 'utf8');
} catch (e) { /* 记录失败不影响启动 */ }

// 绝不把旧库自动覆盖到另一位置，尤其是隔离测试目录。
const DB_FILE = path.join(DATA_DIR, 'douya-data.json');
const BAK_FILE = DB_FILE + '.bak';
const LOG_FILE = path.join(DATA_DIR, 'douya-log.jsonl');
const PROFILE_DIR = path.join(DATA_DIR, 'profiles');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

try {
  for (const d of [DATA_DIR, PROFILE_DIR, UPLOAD_DIR]) fs.mkdirSync(d, { recursive: true });
} catch (e) {
  console.error('[store] 创建数据目录失败:', e.message);
}

const DEFAULT_DB = {
  accounts: [],
  drafts: [],
  tasks: [],
  environments: [],
  settings: {
    autoClick: false,          // 演练模式：默认填好表单后停下来等人点发布
    showBrowser: false,        // 发布时是否显示 Chrome 窗口（默认不弹窗，全在本客户端画面里看）
    stepDelayMs: 350,
    videoWaitSeconds: 900,
    defaultProxy: '',
    maxRetries: 2,          // 发布失败自动重试次数（不重试需要人工/未登录的情况）
    chromePath: ''
  }
};

// 上一次加载发生过什么：'ok' | 'recovered' | 'reset'
const recovery = { state: 'ok', from: '', reason: '', at: null, droppedAccounts: 0, corruptCopy: '' };

function normalize(db) {
  db.accounts = db.accounts || [];
  db.drafts = db.drafts || [];
  db.tasks = db.tasks || [];
  db.environments = Array.isArray(db.environments) ? db.environments : [];
  db.settings = Object.assign({}, DEFAULT_DB.settings, db.settings || {});
  return db;
}

function parseFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const j = JSON.parse(raw.replace(/^\uFEFF/, ''));
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('不是对象');
  return normalize(j);
}

function newestIn(dir, filter) {
  try {
    return fs.readdirSync(dir)
      .filter(filter)
      .map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs }))
      .sort((a, b) => b.t - a.t)
      .map((x) => path.join(dir, x.n));
  } catch (e) {
    return [];
  }
}

// 损坏文件的现场保留下来，方便事后看是哪一步写坏的
function quarantine(file, reason) {
  try {
    const dst = file.replace(/\.json$/, '') + '.corrupt-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    fs.copyFileSync(file, dst);
    recovery.corruptCopy = dst;
    console.error('[store] 数据文件不可用（' + reason + '），已留存现场：' + dst);
    return dst;
  } catch (e) {
    console.error('[store] 留存损坏文件失败:', e.message);
    return '';
  }
}

function load() {
  try {
    return parseFile(DB_FILE);
  } catch (e) {
    const reason = e.code === 'ENOENT' ? 'missing' : e.message;
    
    // 逐个候选恢复，任何能读出账号的都比"空"好
    const candidates = [BAK_FILE, DB_FILE + '.tmp']
      .concat(newestIn(BACKUP_DIR, (n) => /\.json$/i.test(n)))
      .concat(newestIn(DATA_DIR, (n) => /^douya-data\.before-restore-.*\.json$/i.test(n)));
    if(reason==='missing'&&!candidates.some(f=>fs.existsSync(f)))return JSON.parse(JSON.stringify(DEFAULT_DB));
    const copy = reason === 'missing' ? '' : quarantine(DB_FILE, reason);
    for (const f of candidates) {
      try {
        const db2 = require('./portable').pause(parseFile(f));
        recovery.state = 'recovered';
        recovery.from = f;
        recovery.reason = reason;
        recovery.at = new Date().toISOString();
        recovery.droppedAccounts = 0;
        console.error('[store] 已从 ' + f + ' 恢复数据（账号 ' + db2.accounts.length + ' 个）');
        try {
          const restored=DB_FILE+'.recover-'+process.pid+'-'+Date.now();
          fs.writeFileSync(restored,JSON.stringify(db2),{encoding:'utf8',flag:'wx',mode:0o600,flush:true});
          fs.renameSync(restored,DB_FILE);
        } catch (e2) { /* 恢复文件写不回去也不影响内存 */ }
        return db2;
      } catch (e2) { /* 这个候选也不行，继续下一个 */ }
    }
    recovery.state = 'reset';
    recovery.reason = reason;
    recovery.at = new Date().toISOString();
    recovery.corruptCopy = copy;
    throw Error('账号库和可用备份均无法读取，已停止启动，请检查数据目录');
  }
}

let db = load();

// 嵌入页登录写在 Electron 分区 persist:acct-<id> 里，不靠 puppeteer 档案目录。
// 档案目录还没建好时，不能把已经记下的登录态改回过期。

function save(strict = false) {
  const tmp = DB_FILE + '.tmp';
  try {
    // 上一版留成 .bak，写坏了还有退路
    if (fs.existsSync(DB_FILE)) fs.copyFileSync(DB_FILE, BAK_FILE);
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmp, DB_FILE);
    return true;
  } catch (e) {
    // 写盘失败不能让整个程序崩掉：数据仍在内存里，界面还能用
    console.error('[store] 保存 douya-data.json 失败:', e.message);
    if (strict === true) throw new Error('本地数据未保存，请检查可用空间及目录权限后重试');
    return false;
  }
}

function migrateSettings() {
  const st = db.settings || (db.settings = {});
  if (!st.showBrowserMigrated) {
    st.showBrowser = false;
    st.showBrowserMigrated = true;
    save();
  }
}

function ensureEnvironments() {
  if (!Array.isArray(db.environments)) db.environments = [];
  db.environments = db.environments.filter((x) => x && x.id && x.name);
  if (db.environments.length) return false;
  db.environments.push({
    id: nextId('env'),
    name: '本地网络',
    note: '',
    createdAt: new Date().toISOString(),
    proxy: { mode: 'direct' },
    fingerprint: { ua: '', locale: '', timezone: '', width: '', height: '' },
    accountIds: [],
  });
  save();
  return true;
}

function nextId(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function appendLog(entry) {
  const line = JSON.stringify(Object.assign({ at: new Date().toISOString() }, entry));
  try {
    fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
  } catch (e) {
    // 只读目录/权限受限时降级到控制台，绝不让日志写失败把进程带走
    console.error('[store] 写日志失败:', e.message, line);
  }
  if (typeof global.__douyaEmit === 'function') {
    global.__douyaEmit({ type: 'log', log: JSON.parse(line) });
  }
  return line;
}

function readLogs(limit = 300) {
  try {
    const lines = fs.readFileSync(LOG_FILE, 'utf8').trim().split('\n').filter(Boolean);
    return lines.slice(-limit).map((l) => { try { return JSON.parse(l); } catch (e) { return { msg: l }; } });
  } catch (e) {
    return [];
  }
}

function reload() {
  const fresh = load();
  Object.keys(db).forEach((k) => { delete db[k]; });
  Object.keys(fresh || {}).forEach((k) => { db[k] = fresh[k]; });
  return db;
}

module.exports = {
  DATA_DIR, DB_FILE, BAK_FILE, LOG_FILE, PROFILE_DIR, UPLOAD_DIR, BACKUP_DIR,
  get db() { return db; },
  get recovery() { return recovery; },
  save, nextId, appendLog, readLogs, load, reload, ensureEnvironments
};

try { migrateSettings(); } catch (e) { /* 迁移失败不影响启动 */ }
try { ensureEnvironments(); } catch (e) { /* 默认环境建不成也不挡启动 */ }
