// 平台素材限制：发布前硬校验（时长/数量/类型），按平台可配
'use strict';

const DEFAULT = {
  // 单位：秒 / 张
  xhs: { videoMaxSec: 900, videoMaxCount: 1, imgMaxCount: 18, kinds: ['image', 'video'] },
  douyin: { videoMaxSec: 900, videoMaxCount: 1, imgMaxCount: 35, kinds: ['image', 'video'] },
  gzh: { videoMaxSec: 3600, videoMaxCount: 1, imgMaxCount: 20, kinds: ['image', 'video'] },
  demo: { videoMaxSec: 3600, videoMaxCount: 1, imgMaxCount: 50, kinds: ['image', 'video'] },
};

const IMG_EXT = /\.(png|jpe?g|webp|gif)$/i;
const VID_EXT = /\.(mp4|mov|m4v|webm|avi|mkv|flv|wmv)$/i;

function platformOf(store, accountId) {
  const a = ((store.db && store.db.accounts) || []).find((x) => x.id === accountId);
  return a ? a.platform : 'demo';
}

function limitsFor(store, platform) {
  const custom = ((store.db && store.db.settings && store.db.settings.limits) || {})[platform] || {};
  const base = DEFAULT[platform] || DEFAULT.demo;
  return Object.assign({}, base, custom);
}

// items: [{name, duration, size}]
function check(kind, limit, items) {
  const blockers = [];
  const warns = [];
  const list = items || [];
  const imgs = list.filter((m) => IMG_EXT.test(m.name || ''));
  const vids = list.filter((m) => VID_EXT.test(m.name || ''));

  if (!list.length) blockers.push('还没有素材');
  if (kind === 'video') {
    if (!vids.length) blockers.push('视频发布要至少一个视频文件');
    if (imgs.length) warns.push('视频发布里混了 ' + imgs.length + ' 张图片，平台可能只取视频');
    if (vids.length > (limit.videoMaxCount || 1)) blockers.push('视频最多 ' + (limit.videoMaxCount || 1) + ' 个，现在有 ' + vids.length + ' 个');
    vids.forEach((v) => {
      const d = Number(v.duration) || 0;
      if (d && d > (limit.videoMaxSec || 900)) {
        blockers.push('「' + v.name + '」时长 ' + Math.round(d) + ' 秒，超过这个平台上限 ' + (limit.videoMaxSec || 900) + ' 秒');
      }
      if (!d) warns.push('「' + v.name + '」读不到时长（ffprobe 未就绪或文件异常），发布时可能被平台拒');
    });
  } else {
    if (!imgs.length) blockers.push('图文发布要至少一张图片');
    if (imgs.length > (limit.imgMaxCount || 18)) blockers.push('图片最多 ' + (limit.imgMaxCount || 18) + ' 张，现在有 ' + imgs.length + ' 张');
    if (vids.length) warns.push('图文发布里带了 ' + vids.length + ' 个视频，平台可能忽略');
  }
  return { ok: blockers.length === 0, blockers, warns };
}

module.exports = { DEFAULT, limitsFor, platformOf, check };
