'use strict';
// 本机假页面：给 demo 平台做端到端演练（发布 / 账号数据 / 评论 / 作品），不联网、不动真实账号

function fixtureHtml(port) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>本地演练发布页</title>
<style>
  body{font-family:system-ui,"Microsoft YaHei",sans-serif;background:#f6f7fb;margin:0;padding:32px;color:#222}
  .card{max-width:760px;margin:0 auto;background:#fff;border-radius:14px;padding:28px;box-shadow:0 8px 30px rgba(0,0,0,.08)}
  h1{font-size:20px;margin:0 0 18px}
  label{display:block;font-size:13px;color:#666;margin:16px 0 6px}
  input[type=text],.editable{width:100%;box-sizing:border-box;border:1px solid #dcdfe6;border-radius:8px;padding:10px 12px;font-size:14px;outline:none}
  .editable{min-height:90px}
  button{margin-top:20px;background:#ff2442;color:#fff;border:0;border-radius:999px;padding:12px 28px;font-size:15px;cursor:pointer}
  .hidden{display:none}
  #status{margin-top:16px;font-size:14px;color:#0a7d33}
  #preview{margin-top:10px;font-size:13px;color:#888}
</style></head>
<body>
<div class="card">
  <h1>本地演练发布页（不联网、不发真实内容）</h1>
  <label>选择文件</label>
  <input id="file" type="file" multiple onchange="onPick(this)">
  <div id="preview">未选择文件</div>
  <label>标题</label>
  <input id="title" type="text" placeholder="给作品起个标题">
  <label>正文</label>
  <div id="body" class="editable" contenteditable="true" data-placeholder="正文内容"></div>
  <button id="submit" type="button">发布</button>
  <div id="status"></div>
</div>
<script>
  function onPick(input){
    var names = Array.prototype.map.call(input.files, function(f){return f.name + ' (' + f.size + 'B)'});
    document.getElementById('preview').textContent = '已选择：' + names.join(' , ');
    document.getElementById('status').textContent = '上传完成（本地假上传）';
  }
  document.getElementById('submit').addEventListener('click', function(){
    var t = document.getElementById('title').value;
    var b = document.getElementById('body').innerText;
    if(!t){ document.getElementById('status').textContent = '标题不能为空'; return; }
    if(location.search.indexOf('fail=1') >= 0){
      document.getElementById('status').textContent = '发布失败：模拟平台拒绝（fail=1）';
      return;
    }
    document.getElementById('status').textContent = '发布成功：' + t + ' / ' + b.slice(0,30);
  });
</script>
</body></html>`;
}

// 账号数据
function fixtureStatsHtml() {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>本地演练-账号数据</title>
<style>
  body{font-family:system-ui,"Microsoft YaHei",sans-serif;background:#fff;margin:0;padding:28px;color:#222}
  h1{font-size:18px;margin:0 0 18px}
  .row{display:flex;gap:14px;flex-wrap:wrap}
  .box{min-width:150px;border:1px solid #ececec;border-radius:12px;padding:14px 18px}
  .k{font-size:12px;color:#888}
  .v{font-size:26px;font-weight:700;margin-top:6px}
  .name{font-size:15px;font-weight:600;margin-bottom:10px}
</style></head>
<body>
<h1>本地演练 · 账号数据</h1>
<div class="name" data-role="nickname">发了么演练账号</div>
<div class="row">
  <div class="box"><div class="k">粉丝</div><div class="v" data-role="fans">1.2万</div></div>
  <div class="box"><div class="k">获赞</div><div class="v" data-role="likes">8.6万</div></div>
  <div class="box"><div class="k">作品</div><div class="v" data-role="works">37</div></div>
</div>
</body></html>`;
}

// 评论（每条带「回复」按钮，提交后在同一行留下已回复标记，方便验证回复链路）
function fixtureCommentsHtml() {
  const rows = [
    ['小圆', '这个必须收藏，讲得太清楚了', '2026-12-01 10:12'],
    ['阿北', '求后续！什么时候更新第二期', '2026-12-01 11:40'],
    ['豆豆', '已经按你说的试了，真的有用', '2026-12-02 09:05'],
    ['路人甲', '请问用的什么设备拍的？', '2026-12-02 09:31'],
  ];
  const items = rows.map(function (r, i) {
    return '<li class="cmt-item" data-i="' + i + '">'
      + '<div class="cmt-author">' + r[0] + '</div>'
      + '<div class="cmt-text">' + r[1] + '</div>'
      + '<div class="cmt-time">' + r[2] + '</div>'
      + '<button class="cmt-reply-btn" type="button">回复</button>'
      + '<div class="cmt-reply-box" style="display:none">'
      + '<input class="cmt-reply-input" type="text" placeholder="回复内容">'
      + '<button class="cmt-reply-send" type="button">发送</button>'
      + '</div>'
      + '<div class="cmt-replied"></div>'
      + '</li>';
  }).join('');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>本地演练-评论</title>
<style>
  body{font-family:system-ui,"Microsoft YaHei",sans-serif;background:#fff;margin:0;padding:24px;color:#222}
  h1{font-size:18px;margin:0 0 16px}
  ul{list-style:none;padding:0;margin:0}
  .cmt-item{border:1px solid #ececec;border-radius:10px;padding:12px 14px;margin-bottom:10px}
  .cmt-author{font-weight:600;font-size:14px}
  .cmt-text{font-size:14px;margin:6px 0}
  .cmt-time{font-size:12px;color:#999}
  .cmt-reply-btn{margin-top:6px;border:1px solid #dcdfe6;background:#fff;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer}
  .cmt-reply-box{margin-top:8px;display:flex;gap:8px}
  .cmt-reply-input{flex:1;border:1px solid #dcdfe6;border-radius:6px;padding:6px 10px;font-size:13px}
  .cmt-reply-send{border:0;background:#3fae4a;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;cursor:pointer}
  .cmt-replied{color:#3fae4a;font-size:12px;margin-top:6px}
</style></head>
<body>
<h1>本地演练 · 评论列表</h1>
<ul>${items}</ul>
<script>
  document.querySelectorAll('.cmt-item').forEach(function (li) {
    var btn = li.querySelector('.cmt-reply-btn');
    var box = li.querySelector('.cmt-reply-box');
    var input = li.querySelector('.cmt-reply-input');
    var send = li.querySelector('.cmt-reply-send');
    btn.addEventListener('click', function () {
      box.style.display = box.style.display === 'none' ? 'flex' : 'none';
      if (box.style.display === 'flex') input.focus();
    });
    send.addEventListener('click', function () {
      var text = input.value.trim();
      if (!text) return;
      li.querySelector('.cmt-replied').textContent = '已回复：' + text;
      input.value = '';
      box.style.display = 'none';
    });
  });
</script>
</body></html>`;
}

// 作品列表
function fixtureWorksHtml() {
  const rows = [
    ['小红书起号第一课：账号定位怎么定', '3.2万', '1863', '212', '2026-11-28', '1'],
    ['一条视频讲清楚混剪流程', '8.7万', '5210', '438', '2026-11-30', '2'],
    ['封面点击率从 3% 到 9% 的改法', '1.4万', '902', '77', '2026-12-01', '3'],
    ['矩阵号怎么分工才不内耗', '2.1万', '1104', '156', '2026-12-02', '4'],
  ];
  const items = rows.map(function (r) {
    return '<tr class="work-item">'
      + '<td class="work-title"><a class="work-link" href="/fixture/work/' + (r[5] || 'x') + '">' + r[0] + '</a></td>'
      + '<td class="work-play">' + r[1] + '</td>'
      + '<td class="work-like">' + r[2] + '</td>'
      + '<td class="work-comment">' + r[3] + '</td>'
      + '<td class="work-time">' + r[4] + '</td>'
      + '</tr>';
  }).join('');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>本地演练-作品数据</title>
<style>
  body{font-family:system-ui,"Microsoft YaHei",sans-serif;background:#fff;margin:0;padding:24px;color:#222}
  h1{font-size:18px;margin:0 0 16px}
  table{border-collapse:collapse;width:100%;font-size:13px}
  th{background:#f5f7f4;text-align:left;padding:9px 10px;font-weight:500;color:#5c6360}
  td{border-bottom:1px solid #f0f2ef;padding:10px}
</style></head>
<body>
<h1>本地演练 · 作品数据</h1>
<table><thead><tr><th>作品</th><th>播放</th><th>点赞</th><th>评论</th><th>发布时间</th></tr></thead>
<tbody>${items}</tbody></table>
</body></html>`;
}

// 私信（每条会话带「回复」，提交后在页面上留下「已发送」标记）
function fixtureDmHtml() {
  const rows = [
    ['品牌方-小鹿', '想和你合作一条种草视频，预算 3k', '2026-12-01 15:20'],
    ['粉丝-阿吉', '你的模板能分享一份吗', '2026-12-02 08:40'],
    ['同行-阿May', '你们团队还招人吗', '2026-12-02 10:05'],
  ];
  const items = rows.map(function (r, i) {
    return '<li class="dm-item" data-i="' + i + '">'
      + '<div class="dm-author">' + r[0] + '</div>'
      + '<div class="dm-text">' + r[1] + '</div>'
      + '<div class="dm-time">' + r[2] + '</div>'
      + '<button class="dm-reply-btn" type="button">回复</button>'
      + '<div class="dm-reply-box" style="display:none">'
      + '<input class="dm-reply-input" type="text" placeholder="回复内容">'
      + '<button class="dm-reply-send" type="button">发送</button>'
      + '</div>'
      + '<div class="dm-replied"></div>'
      + '</li>';
  }).join('');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>本地演练-私信</title>
<style>
  body{font-family:system-ui,"Microsoft YaHei",sans-serif;background:#fff;margin:0;padding:24px;color:#222}
  h1{font-size:18px;margin:0 0 16px}
  ul{list-style:none;padding:0;margin:0}
  .dm-item{border:1px solid #ececec;border-radius:10px;padding:12px 14px;margin-bottom:10px}
  .dm-author{font-weight:600;font-size:14px}
  .dm-text{font-size:14px;margin:6px 0}
  .dm-time{font-size:12px;color:#999}
  .dm-reply-btn{margin-top:6px;border:1px solid #dcdfe6;background:#fff;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer}
  .dm-reply-box{margin-top:8px;display:flex;gap:8px}
  .dm-reply-input{flex:1;border:1px solid #dcdfe6;border-radius:6px;padding:6px 10px;font-size:13px}
  .dm-reply-send{border:0;background:#3fae4a;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;cursor:pointer}
  .dm-replied{color:#3fae4a;font-size:12px;margin-top:6px}
</style></head>
<body>
<h1>本地演练 · 私信列表</h1>
<ul>${items}</ul>
<script>
  document.querySelectorAll('.dm-item').forEach(function (li) {
    var btn = li.querySelector('.dm-reply-btn');
    var box = li.querySelector('.dm-reply-box');
    var input = li.querySelector('.dm-reply-input');
    var send = li.querySelector('.dm-reply-send');
    btn.addEventListener('click', function () {
      box.style.display = box.style.display === 'none' ? 'flex' : 'none';
      if (box.style.display === 'flex') input.focus();
    });
    send.addEventListener('click', function () {
      var text = input.value.trim();
      if (!text) return;
      li.querySelector('.dm-replied').textContent = '已发送：' + text;
      input.value = '';
      box.style.display = 'none';
    });
  });
</script>
</body></html>`;
}

// 假的 OpenAI 兼容端点：用来验证「创作助手」的调用链（不联网、也不花 key）
function fixtureOpenAi(reqBody) {
  const body = reqBody || {};
  const msgs = body.messages || [];
  const user = msgs.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
  const wantStory = /分镜|镜号/.test(user);
  if (wantStory) {
    const topic0 = (user.match(/主题[:：]\s*(.+)/) || [])[1] || '未指定主题';
    const total = Number((user.match(/总时长[:：]\s*(\d+)/) || [])[1] || 30);
    const per = Math.max(3, Math.round(total / 5));
    const shots = [1, 2, 3, 4, 5].map((n) => [
      String(n),
      '第 ' + n + ' 镜：' + topic0 + ' 的画面' + n,
      '台词 ' + n + '：' + topic0 + ' 第' + n + '句',
      String(per),
    ].join('|'));
    return {
      id: 'chatcmpl-fixture-sb',
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: body.model || 'fixture-model',
      choices: [{ index: 0, message: { role: 'assistant', content: shots.join('\n') }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 20, completion_tokens: 120, total_tokens: 140 },
    };
  }
  const topic = (user.match(/主题[:：]\s*(.+)/) || [])[1] || '未指定主题';
  const titles = [
    topic + '｜3 个动作，今天就能改',
    '别再瞎发了：' + topic + ' 的正确做法',
    topic + '，我踩过的 5 个坑',
    '一条视频讲清楚' + topic,
    topic + '到底难在哪？拆开看就简单了',
  ];
  return {
    id: 'chatcmpl-fixture',
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: body.model || 'fixture-model',
    choices: [{ index: 0, message: { role: 'assistant', content: titles.map((t, i) => (i + 1) + '. ' + t).join('\n') }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 12, completion_tokens: 88, total_tokens: 100 },
  };
}
module.exports = { fixtureHtml, fixtureStatsHtml, fixtureCommentsHtml, fixtureWorksHtml, fixtureDmHtml, fixtureOpenAi };
