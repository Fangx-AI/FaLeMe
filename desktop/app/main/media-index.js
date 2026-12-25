'use strict';
const fs = require('node:fs');
const path = require('node:path');
const execFile = require('node:util').promisify(require('node:child_process').execFile);

async function video(file) {
  const ff = require('./mix').ffmpegPath();
  if (!ff || !/ffmpeg(\.exe)?$/i.test(ff)) return null;
  const probe = ff.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
  const { stdout } = await execFile(probe, ['-v','error','-select_streams','v:0',
    '-show_entries','stream=width,height,duration:format=duration','-of','json',file],
    { windowsHide:true, timeout:15000 });
  const json = JSON.parse(stdout), stream = json.streams?.[0] || {};
  const duration = Number(json.format?.duration || stream.duration || 0);
  if (!duration && !stream.width) return null;
  return { w:Number(stream.width)||0, h:Number(stream.height)||0, duration:Math.round(duration*10)/10 };
}
function mediaIndex(dir, image, probe = video) {
  let cache = new Map(), running;
  async function scan() {
    const files = (await fs.promises.readdir(dir,{withFileTypes:true})).filter(e =>
      e.isFile() && !e.name.startsWith('.') && /\.(png|jpe?g|mp4|mov|m4v|webm)$/i.test(e.name));
    const next = new Map(), map = Object.create(null);
    let index = 0;
    async function worker() {
      while (index < files.length) {
        const { name } = files[index++], file = path.join(dir,name);
        try {
          const st = await fs.promises.stat(file);
          const key = [st.ctimeMs, st.mtimeMs, st.size].join('/');
          const prev = cache.get(name);
          const size = prev?.key === key ? prev.size :
            /\.(png|jpe?g)$/i.test(name) ? image(file) : await probe(file);
          if (size) { map[name] = size; next.set(name, {key,size}); }
        } catch { /* Removed or unreadable, retry on next request. */ }
      }
    }
    await Promise.all([worker(),worker()]);
    cache = next;
    return { map };
  }
  return () => running ||= scan().catch(() => ({map:{}})).finally(() => { running = null; });
}
module.exports = { mediaIndex };

