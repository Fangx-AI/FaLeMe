'use strict';
// 内容模板：把「标题 / 正文 / 话题 / 素材」存成可复用的骨架，发布时一键套用。
// 和草稿的区别：草稿是一次性的内容；模板是反复用的骨架，用完不改模板本身。
const fs = require('fs');
const path = require('path');
const store = require('./store');

function normMedia(list) {
  return (Array.isArray(list) ? list : [])
    .map((m) => (typeof m === 'string' ? { path: m, name: path.basename(m), size: 0 } : m))
    .filter((m) => m && m.path)
    .map((m) => ({ path: m.path, name: m.name || path.basename(m.path), size: Number(m.size) || 0 }));
}

function list() {
  const arr = store.db.templates || [];
  return arr.slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

function save(p) {
  const o = p || {};
  const name = String(o.name || '').trim().slice(0, 40);
  if (!name) throw new Error('模板要有名字，例如「小红书日常口播」');
  const media = normMedia(o.media).filter((m) => fs.existsSync(m.path));
  const now = new Date().toISOString();
  const arr = store.db.templates || (store.db.templates = []);
  let item = o.id ? arr.find((x) => x.id === o.id) : null;
  if (!item) {
    item = { id: store.nextId('tpl'), createdAt: now };
    arr.push(item);
  }
  item.name = name;
  item.kind = o.kind === 'article' || o.kind === 'image' ? o.kind : 'video';
  item.title = String(o.title || '').slice(0, 200);
  item.body = String(o.body || '');
  item.tags = String(o.tags || '').slice(0, 200);
  item.media = media;
  item.groups = (Array.isArray(o.groups) ? o.groups : []).map((g) => String(g || '').trim()).filter(Boolean).slice(0, 10);
  const PLAT_OK = ['demo', 'xhs', 'douyin', 'gzh'];
  item.platforms = (Array.isArray(o.platforms) ? o.platforms : []).map((x) => String(x || '').trim()).filter((x) => PLAT_OK.indexOf(x) >= 0).slice(0, 4);
  item.updatedAt = now;
  store.save();
  return item;
}

function remove(id) {
  const arr = store.db.templates || [];
  const i = arr.findIndex((x) => x.id === id);
  if (i < 0) throw new Error('模板不存在');
  const [gone] = arr.splice(i, 1);
  store.save();
  return gone;
}

// 套用模板：返回给发布页用的载荷，顺手把不存在的素材剔掉
function use(id) {
  const t = (store.db.templates || []).find((x) => x.id === id);
  if (!t) throw new Error('模板不存在');
  const media = (t.media || []).filter((m) => fs.existsSync(m.path));
  return {
    id: t.id,
    name: t.name,
    kind: t.kind,
    title: t.title,
    body: t.body,
    tags: t.tags,
    media,
    missing: (t.media || []).length - media.length,
    groups: t.groups || [],
    platforms: t.platforms || [],
  };
}

module.exports = { list, save, remove, use };
