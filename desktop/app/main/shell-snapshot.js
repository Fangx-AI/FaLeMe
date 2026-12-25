'use strict';
const { createHash } = require('node:crypto');
// Fixed read-only list. Do not allow callers to choose arbitrary RPC methods.
const keys = ['info','accounts.list','drafts.list','tasks.list','settings.get',
  'envs.list','live.list','ai.get','mix.list','health.list','accounts.health','uploads.tags'];
async function snapshot(api, params = {}) {
  const versions = {}, changes = {}, unavailable = [];
  await Promise.all(keys.map(async key => {
    try {
      const result = await api[key]({});
      // Request time alone is not a global state change.
      const value = ['health.list','accounts.health'].includes(key) ? {...result,at:undefined} : result;
      const encoded = JSON.stringify(value ?? null);
      const tag = createHash('sha256').update(encoded).digest('hex');
      versions[key] = tag;
      if (params?.versions?.[key] !== tag) changes[key] = JSON.parse(encoded);
    } catch (err) {
      if (['info','accounts.list','drafts.list','tasks.list','settings.get'].includes(key)) throw err;
      unavailable.push(key);
    }
  }));
  return { versions, changes, unavailable };
}
module.exports = { snapshot, keys };

