'use strict';
// 批量混剪：用本机 ffmpeg 把若干素材随机拼接成 N 条成片（纯本地，不需要任何 key）
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const store = require('./store');

const MIX_DIR = path.join(store.DATA_DIR, 'mix');
try { fs.mkdirSync(MIX_DIR, { recursive: true }); } catch (_) {}

const jobs = new Map(); // id -> job
let seq = 0;

function emit(payload) {
  if (typeof global.__douyaEmit === 'function') global.__douyaEmit(payload);
}

function candidates() {
  const list = [];
  const s = (store.db.settings && store.db.settings.ffmpegPath) || '';
  if (s) list.push(s);
  const winget = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  try {
    if (fs.existsSync(winget)) {
      for (const d of fs.readdirSync(winget)) {
        if (!/ffmpeg/i.test(d)) continue;
        const base = path.join(winget, d);
        for (const sub of fs.readdirSync(base)) {
          const exe = path.join(base, sub, 'bin', 'ffmpeg.exe');
          if (fs.existsSync(exe)) list.push(exe);
        }
      }
    }
  } catch (_) {}
  list.push(
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
    'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
    'D:\\software\\ffmpeg\\bin\\ffmpeg.exe',
    'D:\\ffmpeg\\bin\\ffmpeg.exe'
  );
  const fromPath = (process.env.PATH || '').split(';').map((p) => path.join(p.trim(), 'ffmpeg.exe')).filter(Boolean);
  list.push(...fromPath);
  return list.filter((p) => p && fs.existsSync(p));
}

function ffmpegPath() {
  const found = candidates();
  return found[0] || null;
}

function run(exe, args, onLine) {
  return new Promise((resolve, reject) => {
    const p = execFile(exe, args, { windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const tail = (stderr || '').split(/\r?\n/).filter(Boolean).slice(-4).join(' | ');
        reject(new Error(err.message + (tail ? ('（' + tail + '）') : '')));
      } else resolve({ stdout, stderr });
    });
    if (onLine) {
      p.stderr.on('data', (d) => String(d).split(/\r?\n/).filter(Boolean).forEach(onLine));
    }
  });
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 逐段取时长。缺音轨时补等长静音，避免后面片段的口播提前。
async function buildArgs(exe,clips,out,opts) {
  const [w,h]=String(opts.size||'1080x1920').split('x').map(Number);
  if(![w,h].every(v=>Number.isInteger(v)&&v>0&&v%2===0&&v<=8192))throw Error('画面尺寸无效');
  const parts=[],inputs=[],args=['-hide_banner','-loglevel','error'];
  const probe=path.join(path.dirname(exe),'ffprobe.exe');
  if(!fs.existsSync(probe))throw Error('请在 FFmpeg 同一目录安装 ffprobe.exe');
  for(const [i,file] of clips.entries()){
    const {stdout}=await run(probe,['-v','error','-show_entries','stream=codec_type,duration:format=duration','-of','json',file]);
    const info=JSON.parse(stdout),v=info.streams.find(s=>s.codec_type==='video');
    const len=Math.min(Number(v?.duration)||Number(info.format?.duration),Number(opts.perClip)>0?Number(opts.perClip):Infinity);
    if(!v||!Number.isFinite(len)||len<=0)throw Error('无法读取视频时长 '+path.basename(file));
    args.push('-i',file);
    parts.push('['+i+':v:0]setpts=PTS-STARTPTS,trim=duration='+len+',scale='+w+':'+h+':force_original_aspect_ratio=decrease,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v'+i+']');
    inputs.push('[v'+i+']');
    if(opts.keepAudio){
      const audio=info.streams.some(s=>s.codec_type==='audio')?'['+i+':a:0]aresample=48000,aformat=channel_layouts=stereo,apad':'anullsrc=r=48000:cl=stereo';
      parts.push(audio+',atrim=duration='+len+',asetpts=PTS-STARTPTS[a'+i+']');
      inputs.push('[a'+i+']');
    }
  }
  parts.push(inputs.join('')+'concat=n='+clips.length+':v=1:a='+(opts.keepAudio?'1[vout][voice]':'0[vout]'));
  let audio=opts.keepAudio?'[voice]':'';
  if(opts.bgm){
    if(!fs.existsSync(opts.bgm))throw Error('背景音乐文件不存在');
    args.push('-stream_loop','-1','-i',opts.bgm);
    if(opts.keepAudio){
      parts.push('['+clips.length+':a:0]volume=0.2[music]','[voice][music]amix=inputs=2:duration=first:normalize=0[mixed]');
      audio='[mixed]';
    }else audio=clips.length+':a:0';
  }
  args.push('-filter_complex',parts.join(';'),'-map','[vout]');
  if(audio)args.push('-map',audio,'-c:a','aac','-b:a','128k');
  if(opts.bgm&&!opts.keepAudio)args.push('-shortest');
  return args.concat(['-c:v','libx264','-preset','veryfast','-crf',String(opts.crf||23),'-pix_fmt','yuv420p','-movflags','+faststart','-n',out]);
}
async function start(params) {
  const p = params || {};
  const clips = (p.clips || []).map((s) => String(s)).filter((s) => fs.existsSync(s));
  if (clips.length < 1) throw new Error('至少要选 1 个视频素材');
  const exe = ffmpegPath();
  if (!exe) throw new Error('没找到 ffmpeg：装一个并在「环境 → 混剪」里填路径，或把 ffmpeg 加到 PATH');
  const count = Math.max(1, Math.min(50, Number(p.count) || 3));
  const usePer = Math.max(1, Math.min(clips.length, Number(p.clipsPerVideo) || Math.min(3, clips.length)));
  const id = 'mix' + Date.now().toString(36) + (++seq);
  const job = {
    id,
    status: 'running',
    exe,
    clips: clips.length,
    count,
    clipsPerVideo: usePer,
    done: 0,
    failed: 0,
    outputs: [],
    logs: [],
    createdAt: new Date().toISOString(),
    finishedAt: null,
  };
  jobs.set(id, job);
  store.db.mixJobs = store.db.mixJobs || [];
  store.db.mixJobs.unshift({ id, status: 'running', count, clips: clips.length, outputs: [], createdAt: job.createdAt });
  store.db.mixJobs = store.db.mixJobs.slice(0, 50);
  store.save();
  emit({ type: 'mix', job: publicJob(job) });

  // 后台跑，不阻塞 RPC
  (async () => {
    for (let i = 0; i < count; i++) {
      const picked = shuffle(clips).slice(0, Math.max(1, Math.min(usePer, clips.length)));
      const out = path.join(MIX_DIR, `${id}-${i + 1}.mp4`);
      
      job.logs.push(`[${i + 1}/${count}] ` + picked.map((x) => path.basename(x)).join(' + '));
      try {
        const args=await buildArgs(exe,picked,out,{size:p.size,perClip:p.perClipSeconds,bgm:p.bgm,crf:p.crf,keepAudio:p.keepAudio!==false});
        await run(exe, args);
        job.done++;
        job.outputs.push({ file: out, size: fs.existsSync(out) ? fs.statSync(out).size : 0, from: picked.map((x) => path.basename(x)) });
      } catch (e) {
        job.failed++;
        job.logs.push('  失败：' + e.message);
        store.appendLog({ level: 'error', msg: '混剪失败：' + e.message });
      }
      emit({ type: 'mix', job: publicJob(job) });
    }
    job.status = job.done ? (job.failed ? 'partial' : 'done') : 'failed';
    job.finishedAt = new Date().toISOString();
    const rec = (store.db.mixJobs || []).find((j) => j.id === id);
    if (rec) {
      rec.status = job.status;
      rec.outputs = job.outputs;
      rec.finishedAt = job.finishedAt;
      rec.logs = job.logs;
    }
    store.save();
    emit({ type: 'mix', job: publicJob(job) });
  })();

  return publicJob(job);
}

function publicJob(j) {
  return {
    id: j.id,
    status: j.status,
    count: j.count,
    clips: j.clips,
    clipsPerVideo: j.clipsPerVideo,
    done: j.done,
    failed: j.failed,
    outputs: j.outputs.map((o) => ({ url: '/api/mix/file/' + path.basename(o.file), name: path.basename(o.file), size: o.size, path: o.file })),
    logs: j.logs,
    createdAt: j.createdAt,
    finishedAt: j.finishedAt,
  };
}

function list() {
  return {
    ffmpeg: ffmpegPath(),
    running: Array.from(jobs.values()).filter((j) => j.status === 'running').map(publicJob),
    history: (store.db.mixJobs || []).slice(0, 20).map((j) => Object.assign({}, j, {
      outputs: (j.outputs || []).map((o) => ({
        url: '/api/mix/file/' + path.basename(o.file || o.name || ''),
        name: path.basename(o.file || o.name || ''),
        size: o.size || 0, path:o.file||file(o.name)||'',
      })),
    })),
  };
}

function file(name) {
  const safe = path.basename(String(name || ''));
  const full = path.join(MIX_DIR, safe);
  if (!full.startsWith(MIX_DIR) || !fs.existsSync(full)) return null;
  return full;
}

module.exports = { start, list, file, ffmpegPath, MIX_DIR };
