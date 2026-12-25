'use strict';
const path=require('node:path'),fs=require('node:fs');
const numeric=n=>Number.isFinite(n)?n:null;
// Derived, rebuildable index. Text, links, browser state and credentials are not persisted here.
function openIndex(directory) {
 const {DatabaseSync}=require('node:sqlite');
 const dir=path.join(directory,'analytics-cache');
 fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'works-v1.sqlite');
 let db;
 function open(){
  db=new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=1500; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;');
  if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('index check failed');
  db.exec('CREATE TABLE IF NOT EXISTS works (slot INTEGER PRIMARY KEY, kind TEXT NOT NULL, platform TEXT NOT NULL, owner TEXT NOT NULL, plays REAL, reads REAL, likes REAL, observed TEXT) STRICT;'+
   'CREATE INDEX IF NOT EXISTS scope_site ON works(kind,platform);'+
   'CREATE INDEX IF NOT EXISTS site ON works(platform);'+
   'CREATE INDEX IF NOT EXISTS owner_stats ON works(kind,owner);');
 }
 try{open()}catch(err){
  try{db?.close()}catch{}
  // Only recover a corrupt derived DB. Do not move an in-use or read-only database.
  if(![11,26].includes(err.errcode)&&err.message!=='index check failed')throw err;
  const suffix='.invalid-'+Date.now();
  for(const ext of ['','-wal','-shm'])if(fs.existsSync(file+ext))fs.renameSync(file+ext,file+suffix+ext);
  open();
 }
 const upsert=db.prepare('INSERT INTO works VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(slot) DO UPDATE SET '+
 'kind=excluded.kind,platform=excluded.platform,owner=excluded.owner,plays=excluded.plays,reads=excluded.reads,likes=excluded.likes,observed=excluded.observed '+
 'WHERE (kind,platform,owner,plays,reads,likes,observed) IS NOT (excluded.kind,excluded.platform,excluded.owner,excluded.plays,excluded.reads,excluded.likes,excluded.observed)');
 const trim=db.prepare('DELETE FROM works WHERE slot>=?');
 const stats=db.prepare("SELECT owner,COUNT(*) AS works,COUNT(COALESCE(plays,reads)) AS measured FROM works WHERE kind='mine' GROUP BY owner");
 const count=db.prepare('SELECT COUNT(*) AS n FROM works');
 function replace(rows){
  db.exec('BEGIN IMMEDIATE');
  try{
   let changes=0;
   rows.forEach((r,i)=>{
    changes+=upsert.run(i,String(r.kind||''),String(r.platform||''),String(r.owner||''),numeric(r.playN),numeric(r.reads),numeric(r.likeN),r.at||null).changes;
   });
   changes+=trim.run(rows.length).changes;
   if(count.get().n!==rows.length)throw Error('index length mismatch');
   db.exec('COMMIT');
   return changes;
  }catch(e){try{db.exec('ROLLBACK')}catch{}throw e}
 }
 function select(rows,p){
  if(!p.scope&&!p.platform)return rows;
  const fields=[],values=[];
  for(const [key,v] of [['kind',p.scope],['platform',p.platform]])if(v){fields.push(key+'=?');values.push(String(v))}
  return db.prepare('SELECT slot FROM works WHERE '+fields.join(' AND ')+' ORDER BY slot').all(...values).map(x=>rows[x.slot]);
 }
 return {replace,select,counts:()=>new Map(stats.all().map(x=>[x.owner,{works:x.works,measured:x.measured}])),close:()=>db.close()};
}
module.exports={openIndex};

