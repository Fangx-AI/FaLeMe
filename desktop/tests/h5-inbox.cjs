'use strict'
// REVIEWAPP=.../resources/app node tests/h5-inbox.cjs
// Exercise the actual run loop, DM guard and ledger. Page actions and persistence are memory-only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const app=path.resolve(process.env.REVIEWAPP||path.join(__dirname,'../app'))
function load(name,deps){
  const source=fs.readFileSync(path.join(app,'main',name+'.js'),'utf8')
  const module={exports:{}}
  vm.runInNewContext(source,{module,global:{},console:{log(){}},setTimeout:fn=>fn(),
    require(key){assert(Object.hasOwn(deps,key),'unexpected import '+key);return deps[key]}
  },{filename:name+'.js',timeout:1500})
  return module.exports
}
async function scenario({stage,at=1,receipt=true,total=2,multi=false,reenable=false}){
  const accounts=['a','b'].map(id=>({id,name:'虚拟频道'+id,loginState:'ok',platform:'memory'}))
  const calls=[],reads=[],logs=[]
  const store={db:{accounts,settings:{}},save(){this.saved=JSON.parse(JSON.stringify(this.db))},appendLog(e){logs.push(e)}}
  const rows=Array.from({length:total},(_,i)=>({author:'客人'+i,text:'收到',threadId:'t'+i,messageId:'m'+i}))
  let auto,stopped=false
  function hook(action,n){
    if(action===stage&&n===at&&!stopped){
      stopped=true
      auto.setConf({enabled:false},'dm')
      if(reenable)auto.setConf({enabled:true},'dm')
    }
  }
  const page=id=>({
    goto:async url=>assert.equal(url,'memory:inbox'),
    async evaluate(_,args){
      if(Array.isArray(args))return {url:'memory:inbox',rows:total,head:''}
      if(args.action==='read'){reads.push(id);return {identityOK:true,rows}}
      const n=Number(args.target.threadId.slice(1))+1
      hook(args.action,n)
      if(args.action==='send'){
        calls.push(id+n)
        if(n===at&&receipt==='disconnect')throw Error('模拟断连')
        return []
      }
      if(args.action==='verify')return n!==at||receipt===true
      assert(['open','type','check'].includes(args.action))
    }
  })
  const scrape=load('scrape',{'./store':store,'./platforms':{get:()=>({dmUrl:'memory:inbox'})},'./history':{},
    './live':{sessions:new Map(accounts.map(a=>[a.id,{page:page(a.id)}]))},'node:crypto':require('node:crypto')})
  auto=load('auto',{'./store':store,'./scrape':scrape,'./publisher':{sleep:async()=>hook('delay',calls.length)}})
  auto.setConf({enabled:true,rules:[{on:true,keyword:'收到',reply:'谢谢'}]},'dm')
  const {sum,results}=await auto.runMany('dm',multi?['a','b']:['a'],{confirm:true,dryRun:false})
  const ledger=Object.values(store.saved.dmReplyLedger||{})
  const verified=ledger.filter(r=>r.state==='verified').length,pending=ledger.filter(r=>r.state==='pending').length
  console.log('点击/已核台账/汇总已回/待核台账/汇总待核', [calls.length,verified,sum.replied,pending,sum.pending].join('/'))
  assert.equal(stopped,!!stage)
  const count=!stage&&receipt===true?total:at-Number(['check','type'].includes(stage))
  assert.deepEqual(calls,Array.from({length:count},(_,i)=>'a'+(i+1)))
  assert.deepEqual(reads,['a'])
  assert.equal(ledger.length,count)
  assert.equal(pending,Number(receipt!==true))
  assert.equal(verified,count-pending)
  assert.equal(sum.replied,verified,'汇总已回与已核实台账不符')
  assert.equal(sum.pending,pending,'汇总待核与待核台账不符')
  assert.equal(results.length,1)
  const r=results[0]
  assert.equal(r.replied,verified)
  assert.equal(r.pending,pending)
  assert.equal(r.items.filter(i=>i.state==='replied').length,verified)
  assert.equal(r.items.filter(i=>i.state==='unverified').length,pending)
  assert.equal(Object.keys(store.saved.autoReplyDone||{}).length,verified)
  assert.equal(sum.failed,0,'主动关闭不能虚增发送失败次数')
  assert.equal(sum.matched,r.items.length)
  if(stage){
    assert.match(r.stopReason||'',/关闭|停用/)
    assert(logs.some(l=>l.level==='warn'&&l.msg.includes(r.stopReason)))
  }else assert(!r.stopReason)
}
const cases=[
  ['正常回两条',{}],
  ['输入时关停',{stage:'type'}],
  ['下发前关停',{stage:'check'}],
  ['发出后关停，回执成功',{stage:'send'}],
  ['核验时关停，回执成功',{stage:'verify'}],
  ['发出后关停，断连待核',{stage:'send',receipt:'disconnect'}],
  ['核验时关停，未见回执',{stage:'verify',receipt:false}],
  ['第二条关停，第一条已核、第二条待核',{stage:'send',at:2,receipt:false,total:3,multi:true}],
  ['最后一条核验时关停，不读下个账号',{stage:'verify',total:1,multi:true}],
  ['两条之间关停',{stage:'delay',multi:true}],
  ['关闭后马上重启，不复活旧轮次',{stage:'verify',reenable:true,multi:true}],
  ['第二条下发前关停，保留第一条成功',{stage:'check',at:2,total:3}],
  ['未关停但待核，仍应结束本轮',{receipt:false,multi:true}]
]
;(async()=>{
  let passed=0
  for(const [title,options] of cases){
    try{await scenario(options);passed++;console.log('PASS',title)}
    catch(err){console.error('FAIL',title,err.message);process.exitCode=1}
  }
  console.log('内存离线复核 '+passed+'/'+cases.length)
})()
