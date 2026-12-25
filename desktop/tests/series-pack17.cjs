'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {assemble}=require('../build-series.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'series-pack17-'));
async function run(){
 const items=['木工入门','金工手记'].map((title,i)=>{
  const dir=path.join(root,'sample'+i);fs.mkdirSync(dir);
  const file=path.join(dir,'稿件.json');
  fs.writeFileSync(path.join(dir,'样图.jpg'),Buffer.from([255,216,255,i]));
  fs.writeFileSync(file,JSON.stringify({account:'手工工作室',description:'图文笔记 '+i,title,ai:false,original:true,topics:['手工创作'],collection:'',images:['样图.jpg']}));
  return file;
 });
 const spec={files:items,out:path.join(root,'批次.json'),intervalMinutes:20,group:'样例',allowSkip:false,startAt:'2098-09-08T12:00:00+08:00',endAt:'2098-09-08T15:00:00+08:00'};
 await assert.rejects(assemble({...spec,files:[items[0],items[0]]}),/重复/);
 await assert.rejects(assemble({...spec,endAt:'2000-01-01T15:00:00+08:00'}),/过期/);
 await assert.rejects(assemble({...spec,out:path.join(root,'sample0','n.json')}),/上级目录/);
 assert.equal(await assemble(spec),2);
 const json=JSON.parse(fs.readFileSync(spec.out));
 assert.equal(json.allowSkip,false);
 assert.deepEqual(json.items.map(x=>x.images[0]),['sample0/样图.jpg','sample1/样图.jpg']);
 assert.deepEqual(json.items.map(x=>x.title),['木工入门','金工手记']);
 await assert.rejects(assemble(spec),{code:'EEXIST'});
 fs.writeFileSync(path.join(root,'sample0','提交锁'),'old');
 await assert.rejects(assemble({...spec,out:path.join(root,'retry.json')}),/历史锁/);
 assert.deepEqual(fs.readdirSync(root).sort(),['sample0','sample1','批次.json']);
 console.log('PASS series-pack17 · new docs only / relative paths / order / same images / expired / old locks / no overwrite');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 if(path.dirname(root)===os.tmpdir()&&path.basename(root).startsWith('series-pack17-'))fs.rmSync(root,{recursive:true,force:true});
});
