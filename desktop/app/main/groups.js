'use strict';
// 账号分组：分组只是账号上的一个字符串数组，外加 settings.groups 记录「空分组/顺序」。
const store = require('./store');

function normName(s) {
  return String(s || '').trim().slice(0, 20);
}

function accountGroups(a) {
  const g = Array.isArray(a && a.groups) ? a.groups : [];
  return g.map(normName).filter(Boolean);
}

function allNames() {
  const set = new Set();
  const saved = Array.isArray(store.db.settings.groups) ? store.db.settings.groups : [];
  saved.forEach((n) => { const v = normName(n); if (v) set.add(v); });
  (store.db.accounts || []).forEach((a) => accountGroups(a).forEach((n) => set.add(n)));
  return Array.from(set);
}

function list() {
  const names = allNames();
  const accounts = store.db.accounts || [];
  const groups = names.map((name) => ({
    name,
    count: accounts.filter((a) => accountGroups(a).indexOf(name) >= 0).length,
    accounts: accounts.filter((a) => accountGroups(a).indexOf(name) >= 0).map((a) => a.id),
  }));
  return { groups, names };
}

function add(names) {
  const list0 = Array.isArray(names) ? names : [names];
  const current = allNames();
  list0.map(normName).filter(Boolean).forEach((n) => { if (current.indexOf(n) < 0) current.push(n); });
  store.db.settings.groups = current;
  store.save();
  return list();
}

function remove(name) {
  const n = normName(name);
  if (!n) throw new Error('分组名不能为空');
  const saved = (store.db.settings.groups || []).filter((x) => x !== n);
  store.db.settings.groups = saved;
  (store.db.accounts || []).forEach((a) => {
    if (Array.isArray(a.groups) && a.groups.indexOf(n) >= 0) a.groups = a.groups.filter((x) => x !== n);
  });
  store.save();
  return list();
}

function rename(from, to) {
  const a = normName(from);
  const b = normName(to);
  if (!a || !b) throw new Error('分组名不能为空');
  if (a === b) return list();
  const names = allNames().map((n) => (n === a ? b : n));
  store.db.settings.groups = Array.from(new Set(names));
  (store.db.accounts || []).forEach((acc) => {
    if (Array.isArray(acc.groups) && acc.groups.indexOf(a) >= 0) {
      acc.groups = Array.from(new Set(acc.groups.map((x) => (x === a ? b : x))));
    }
  });
  store.save();
  return list();
}

function setAccountGroups(accountId, groups) {
  const acc = (store.db.accounts || []).find((x) => x.id === accountId);
  if (!acc) throw new Error('账号不存在');
  acc.groups = Array.from(new Set((Array.isArray(groups) ? groups : []).map(normName).filter(Boolean)));
  allNames(); // 保证 settings.groups 里也有
  const names = allNames();
  const merged = Array.from(new Set(names.concat(acc.groups)));
  store.db.settings.groups = merged;
  store.save();
  return { id: acc.id, groups: acc.groups };
}

function accountIdsOf(names) {
  const want = (Array.isArray(names) ? names : [names]).map(normName).filter(Boolean);
  if (!want.length) return [];
  const ids = [];
  (store.db.accounts || []).forEach((a) => {
    const g = accountGroups(a);
    if (g.some((x) => want.indexOf(x) >= 0)) ids.push(a.id);
  });
  return Array.from(new Set(ids));
}

module.exports = { list, add, remove, rename, setAccountGroups, accountIdsOf, accountGroups, allNames };
