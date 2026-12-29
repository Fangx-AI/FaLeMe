'use strict';
// Virtual profile and isolated database. Disable networking before loading the server.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(__dirname,'nav-case-'));
process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));
Object.assign(process.env,{LOCALAPPDATA:dir,APPDATA:dir,DOUYA_DATA_DIR:dir,DOUYA_ALLOW_DIR_OVERRIDE:'1',DOUYA_TEST_NO_LISTEN:'1',DOUYA_NO_OPEN:'1',NO_PROXY:'*'});
let attempts=0;
function deny(){attempts++;throw Error('offline only')}
for(const key of ['exec','execFile','fork','spawn','execSync','execFileSync','spawnSync'])require('node:child_process')[key]=deny;
require('node:net').Server.prototype.listen=require('node:net').Socket.prototype.connect=global.fetch=deny;
const load=name=>require('../app/main/'+name);
const store=load('store');assert.equal(store.DATA_DIR,dir);
load('publisher').openLogin=load('publisher').checkLogin=deny;
const srv=load('server'),api=srv.api,db=store.db;
assert.equal(srv.server.listening,false);
const file=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const reader=load('account-reader'),center=load('center');
const failures=[];let count=0;
async function run(platform,issue,expected){
 const account={id:'fake-id',loginState:'ok',name:'虚构书屋',loginNickname:'虚构书屋',platform,lastLoginAt:new Date().toISOString()};
 db.accounts=[account];store.save(true);
 let now=0,n=0,closed=0,calls=0
 const snapshot=()=>JSON.stringify(db.accounts)+fs.readFileSync(store.DB_FILE,'utf8');
 const before=snapshot();
 function reply(){
  calls++;
  if(issue==='error'||(issue==='later-error'&&n===2)||(issue==='stale'&&n===2&&calls>1))throw Error('PRIVATE_CANARY')
  if(issue==='overlay'||(issue==='later-overlay'&&n===2))return {error:'当前有登录或验证遮罩，未读取'}
  const result={length:13,identity:'ok',stats:{},rows:[]}
  if(issue==='late-fans'&&now<=31500)return {...result,identity:'unknown'}
  if(issue==='late-income'&&now<=31500)return {...result,identity:'unknown'}
  if(issue==='blank')return {}
  if(issue==='panel'&&n===3)return {...result,identity:'unknown'}
  if(issue==='stale'&&n===2)return result
  if(issue==='unknown')return {...result,identity:'unknown'}
  if(issue==='mismatch')return {...result,identity:'mismatch'}
  if(issue==='gate')return {error:'平台要求验证，请在官方后台确认'}
  if(issue==='later-gate'&&n===2)return {error:'平台要求验证，请在官方后台确认'}
  if(issue==='later-unknown'&&n===2)return {...result,identity:'unknown'}
  if(issue==='later-mismatch'&&n===2)return {...result,identity:'mismatch'}
  if(n===1&&['income','late-income'].includes(issue))result.stats={income:'5'}
  else if(n===1&&issue==='net')result.stats={reportedNet30:7}
  else if(n===1&&['missing-fans','late-fans'].includes(issue))result.stats={likes:'1'}
  else if(n===1&&issue!=='empty')result.stats={fans:'0'}
  if(n===2&&!['no-total','income','late-income','net'].includes(issue)){result.stats.works='0';result.empty=true}
  if(n===2&&['no-total','income','late-income','net'].includes(issue))result.rows=[{title:'虚构一'}]
  if(n===3&&issue==='complete')result.stats.fans='0'
  return result
 }
 class Window{
  constructor(o){assert.equal(o.webPreferences.partition,'persist:acct-fake-id')
    let url;this.webContents={mainFrame:{executeJavaScript:async()=>reply()},getURL:()=>url,session:{},setWindowOpenHandler(){},on(){},once(){},loadURL:async u=>{url=u;n++;calls=0}}}
  isDestroyed(){return closed>0} destroy(){closed++}
 }
 const guest={module:{exports:{}},URL,Date:class extends Date{static now(){return now}},
   setTimeout:(cb,ms)=>{if(ms===700){now+=ms;queueMicrotask(cb)}return 0},clearTimeout(){},
   require:k=>{if(k==='electron')return {BrowserWindow:Window}
     if(k==='./publish-direct')return {confirm:async()=>{}}
     throw Error(k)}}
 vm.runInNewContext(file('app/main/account-reader.js'),guest)
 reader.collect=guest.module.exports.collect
 const r=await center.api['center.ownerPreview']({id:account.id,platform})
 const verdict=r.ok?'preview':r.reason
 assert.equal(snapshot(),before)
 assert.equal(attempts,0)
 assert.equal(closed,1)
 assert.equal(verdict,expected)
 if(!r.ok){
  assert.deepEqual(Object.keys(r).sort(),['ok','reason'])
  if(issue.startsWith('later-')||issue==='stale')assert.equal(n,2)
 }else assert.equal(r.stats.fans,0)
}
;(async()=>{
 const check=async(p,c,e)=>{count++;try{await run(p,c,e)}catch(err){failures.push([p,c,err.message.slice(0,125)])}}
 for(const k of ['xhs','douyin']){
  for(const [issue,want] of Object.entries({
   unknown:'identity-unknown',mismatch:'identity',gate:'gate',overlay:'overlay',
   blank:'page-unavailable',error:'page-unavailable','later-error':'page-unavailable',stale:'page-unavailable',
   'later-gate':'gate','later-overlay':'overlay','later-mismatch':'identity','later-unknown':'identity-unknown',complete:'preview'
  }))await check(k,issue,want)
 }
 for(const c of ['late-fans','missing-fans'])await check('xhs',c,'fans-missing')
 await check('xhs','no-total','works-missing')
 for(const c of ['late-income','income','net'])await check('douyin',c,'missing')
 await check('douyin','panel','identity-unknown')
 console.log(JSON.stringify({count,failures,attempts}))
 if(failures.length)process.exitCode=1
})().catch(e=>{console.error(e);process.exitCode=1})
