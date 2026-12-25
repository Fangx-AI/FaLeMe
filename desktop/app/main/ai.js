'use strict';
// 创作助手的模型调用：OpenAI 兼容的 /chat/completions，baseUrl 可指向任何兼容服务
// （DeepSeek、月之暗面、通义、本地 ollama、公司内网网关都行）
const store = require('./store');

const DEFAULT_SYSTEM = '你是自媒体内容策划，输出中文，直接给结果，不要解释，不要客套。';

function conf() {
  const ai = (store.db.settings && store.db.settings.ai) || {};
  return {
    baseUrl: (ai.baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
    apiKey: ai.apiKey || '',
    model: ai.model || 'deepseek-chat',
    temperature: typeof ai.temperature === 'number' ? ai.temperature : 0.8,
  };
}

async function chat({ system, prompt, maxTokens, temperature }) {
  const c = conf();
  if (!c.apiKey) throw new Error('还没有配置模型 key：到「环境 → 创作助手模型」里填一个');
  const url = c.baseUrl + '/chat/completions';
  const body = {
    model: c.model,
    messages: [
      { role: 'system', content: system || DEFAULT_SYSTEM },
      { role: 'user', content: prompt },
    ],
    temperature: typeof temperature === 'number' ? temperature : c.temperature,
    max_tokens: maxTokens || 1200,
    stream: false,
  };
  let r;
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.apiKey },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new Error('连不上模型服务（' + url + '）：' + e.message);
  }
  const text = await r.text();
  if (!r.ok) {
    let detail = text.slice(0, 300);
    try { const j = JSON.parse(text); detail = (j.error && (j.error.message || j.error)) || detail; } catch (_) {}
    throw new Error('模型返回 ' + r.status + '：' + detail);
  }
  let j;
  try { j = JSON.parse(text); } catch (e) { throw new Error('模型返回的不是 JSON：' + text.slice(0, 160)); }
  const msg = (j.choices && j.choices[0] && j.choices[0].message) || {};
  const content = typeof msg.content === 'string' ? msg.content : Array.isArray(msg.content) ? msg.content.map((x) => x.text || '').join('') : '';
  if (!content) throw new Error('模型没有返回内容');
  return { text: content.trim(), model: j.model || c.model, usage: j.usage || null };
}

// 测试连通性：故意要一个极短回复
async function test() {
  const c = conf();
  const r = await chat({ system: '只回复两个字：可用', prompt: '连通性测试', maxTokens: 16, temperature: 0 });
  return { ok: true, model: r.model, reply: r.text.slice(0, 40), baseUrl: c.baseUrl };
}

// 创作灵感：给主题，出选题 / 标题 / 开头
async function ideas({ topic, platform, style, count }) {
  const n = Math.max(3, Math.min(20, Number(count) || 8));
  const pf = platform || '小红书';
  const st = style ? ('风格要求：' + style) : '风格要求：具体、口语、不夸张、有信息量';
  const prompt = [
    '平台：' + pf,
    '主题：' + (topic || ''),
    st,
    '输出 ' + n + ' 条选题/标题候选，每条一行，编号 1. ' + n + '.，不要解释，不要加别的段落。',
  ].join('\n');
  const r = await chat({ prompt, maxTokens: 900 });
  const lines = r.text.split(/\r?\n/).map((s) => s.trim())
    .map((s) => s.replace(/^(\d+[.、)]|[-*])\s*/, '').trim())
    .filter(Boolean);
  return { list: lines.slice(0, n), raw: r.text, model: r.model };
}

// 文案生成：给主题出一段正文
async function draft({ topic, platform, tone, length }) {
  const prompt = [
    '平台：' + (platform || '小红书'),
    '主题：' + (topic || ''),
    '语气：' + (tone || '像朋友聊天，具体、有细节'),
    '长度：' + (length || '200 字左右'),
    '直接给正文，不要标题，不要解释，不要 markdown 标记。',
  ].join('\n');
  const r = await chat({ prompt, maxTokens: 1200 });
  return { text: r.text, model: r.model };
}

// 分镜脚本：给主题，出一份能照着拍的分镜（纯文本模型就能做）
async function storyboard(p) {
  const topic = String((p && p.topic) || '').trim();
  if (!topic) throw new Error('先填主题');
  const seconds = Number((p && p.seconds) || 30);
  const platform = (p && p.platform) || '抖音';
  const style = (p && p.style) || '口播讲解';
  const c = conf();
  if (!c.apiKey) throw new Error('还没有配置模型 key（环境 → 创作助手模型）');
  const res = await chat({
    system: '你是短视频编导，输出简洁可执行的分镜脚本。',
    prompt: '主题：' + topic + '\n平台：' + platform + '\n风格：' + style + '\n总时长：' + seconds + ' 秒\n' +
      '请输出 4~8 个镜头，每行一个，格式严格为：镜号|画面（要拍什么）|台词或字幕|秒数。不要序号说明，不要额外解释。',
    maxTokens: 900,
  });
  const text = (res && res.text) || '';
  const shots = String(text || '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line.indexOf('|') > 0).map((line, i) => {
    const parts = line.split('|').map((x) => x.trim());
    return { no: Number(parts[0]) || i + 1, scene: parts[1] || '', line: parts[2] || '', seconds: Number(parts[3]) || Math.round(seconds / 5) };
  });
  return { shots, raw: text };
}

module.exports = { chat, test, ideas, draft, conf, storyboard };
