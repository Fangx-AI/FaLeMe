// 健康度导出：给一份能被 Excel 直接打开的 CSV（带 BOM）
const fs = require('fs');
const path = require('path');
const store = require('./store');
const health = require('./health');

const EXPORT_DIR = path.join(store.DATA_DIR, 'exports');

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCsv(lines) {
  return '\ufeff' + lines.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function exportCsv(opts) {
  const days = Math.max(1, Math.min(90, Number((opts && opts.days) || 7)));
  const rep = health.report({ days });
  if (!fs.existsSync(EXPORT_DIR)) fs.mkdirSync(EXPORT_DIR, { recursive: true });
  const day = health.dayKey(new Date());
  const file = path.join(EXPORT_DIR, 'faleme-health-' + day + '.csv');
  const lines = [];
  lines.push(['发了么 账号健康度', '最近 ' + days + ' 天', '导出时间 ' + new Date().toISOString()]);
  lines.push([]);
  lines.push(['概览']);
  lines.push(['账号数', rep.totals.accounts]);
  lines.push(['近' + days + '天发布', rep.totals.attempts]);
  lines.push(['成功', rep.totals.ok]);
  lines.push(['失败', rep.totals.fail]);
  lines.push(['成功率(%)', rep.totals.rate == null ? '' : rep.totals.rate]);
  lines.push(['暂停中', rep.totals.pausedNow]);
  lines.push([]);
  lines.push(['按账号']);
  lines.push(['账号', '平台', '分组', '登录状态', '体检次数', '体检不过', '最近被拦', '近' + days + '天发布', '成功', '失败', '待人工', '暂停', '成功率(%)', '连败', '暂停次数', '最近暂停', '最近成功', '最近发布']);
  rep.rows.forEach((r) => {
    lines.push([
      r.name, r.platform, (r.groups || []).join(' / '),
      !r.health ? '未巡检' : r.health.ok ? '登录正常' : '掉线',
      r.checkCount || 0, r.checkFail || 0, r.lastBlockedAt || '',
      r.recentAttempts, r.recentOk, r.recentFail, r.manual, r.paused,
      r.recentRate == null ? '' : r.recentRate,
      r.failStreak, r.pauseCount, r.lastPausedAt || '', r.lastSuccessAt || '', r.lastPublishAt || '',
    ]);
  });
  lines.push([]);
  // 最佳发布时段（用与前端同一套实测逻辑）
  {
    const adv = require('./advice');
    const rep = require('./health').report({ days });
    const lr = adv.learn(rep.byHour, 6);
    if (lr.learned) lines.push(['最佳发布时段', lr.best[0].label + ' ' + lr.best[0].hhmm, lr.best[0].rate + '%', lr.best[0].samples + ' 次']);
    else lines.push(['最佳发布时段', '样本不足（每段至少 6 次）', '', (lr.samples || 0) + ' 次']);
  }
  lines.push(['按天']);
  lines.push(['日期', '成功', '失败', '待人工', '暂停']);
  (rep.trend || []).forEach((d) => lines.push([d.day, d.ok, d.fail, d.manual, d.paused]));
  fs.writeFileSync(file, toCsv(lines), 'utf8');
  const size = fs.statSync(file).size;
  if (typeof store.appendLog === 'function') {
    store.appendLog({ level: 'info', msg: '导出健康度 CSV：' + path.basename(file) + '（' + rep.rows.length + ' 个账号）' });
  }
  return { path: file, name: path.basename(file), size, rows: rep.rows.length, days };
}

module.exports = { exportCsv };
