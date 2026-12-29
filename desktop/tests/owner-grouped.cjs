'use strict'
// Layouts only; no saved page content. Positive and negative cases with explicit counts.
// Creator identity and number parsing exercised through the installed module's actual serialized function.
const assert=require('node:assert/strict'),{resolve}=require('node:path')
const {read}=require(resolve(__dirname,'../app/main/account-reader.js'))
const {chromium}=require('playwright')
async function check(){
 const b=await chromium.launch({headless:true,executablePath:process.env.BROWSER_BIN})
 try{
  let calls=0
  const pg=await b.newPage({serviceWorkers:'block'})
  await pg.route('**/*',r=>{calls++;return r.abort()})
  const name='合成资料甲',rows=[]
  const frame={xhs:'<header><span class="name-box">'+name+'</span></header>',douyin:'<header><div class="account-trigger"><span class="name-234">'+name+'</span></div></header>',wechat:'<header><div class="acount_box-nickname">'+name+'</div></header>'}
  const run=async(platform,title,content,expected)=>{
    await pg.setContent('<!DOCTYPE html><meta charset="utf-8"><main>'+frame[platform]+'<section class="account-info">'+content+'</section></main>')
    const r=await pg.evaluate(read,{platform,name})
    const actual=Number(r.stats?.fans??NaN)
    const pass=r.identity==='ok'&&(expected==null?!Number.isFinite(actual):expected===actual)
    rows.push({platform,title,actual:r.stats?.fans??null,expected,identity:r.identity,pass})
  }
  let x=async(...v)=>run('xhs',...v)
  const same='<span>11</span><span>关注数</span><span>4521</span><span>粉丝数</span><span>60</span><span>获赞与收藏</span>'
  const split='<div><b>11</b><span>关注数</span></div><div><b>4521</b><span>粉丝数</span></div><div><b>60</b><span>获赞与收藏</span></div>'
  await x('plain',same,4521)
  await x('grouped',split,4521)
  await x('grouped-zero',split.replace('4521','0'),0)
  await x('grouped-hidden',split.replace('<b>4521','<b hidden>4521'),null)
  await x('grouped-alt',split.replace('4521','3,131')+'<aside>粉丝 7000/10000</aside>',3131)
  await x('foreign', '<aside>'+split+'</aside>',null)
  await x('day-card','<section><h3>近七日</h3><div><span>粉丝数</span><b>79</b></div></section>',null)
  for (const code of ['douyin','wechat']) {
    const h=async(...args)=>run(code,...args)
    const label=code==='wechat'?'总用户数':'粉丝数'
    await h('card','<div class="metric-card"><span>'+label+'</span><b>655</b></div>',655)
    await h('nested','<div class="metric-card"><div><span>'+label+'</span></div><div><b>655</b></div></div>',655)
    await h('wrong-unit','<div class="metric-card"><span>'+label+'</span><b>655次</b></div>',null)
    await h('missing-neighbor','<div class="metric-card"><span>'+label+'</span></div><div class="metric-card"><b>655</b><span>点赞</span></div>',null)
    await h('yesterday', '<section class="metric-card"><h3>昨日</h3><span>'+label+'</span><b>77</b></section>',null)
    await h('other','<article><span>'+label+'</span><b>197</b></article>',null)
  }
  for(const label of ['近七日','过去三十天','最近两周','过去 7 日','本季度','上月','2026年12月2日至2026年12月8日','12月2日 到 12月8日','12.02-12.08','2026-12-02 至 2026-12-08','12/02 ~ 12/08']){
    await x('period '+label,'<section><h3>'+label+'</h3>'+split+'</section>',null)
    await run('douyin','outer period '+label,'<section><h4>'+label+'</h4><div class="metric-card"><span>粉丝数</span><b>79</b></div></section>',null)
  }
  const pair=(a,b)=>'<div class="metric-card"><div>'+a+'</div><div>'+b+'</div></div>'
  for(const [tag,v,want] of [
    ['zero','0',0],['grouped','1,002',1002],['bad group','1,2',null],['fraction','1.3',null],
    ['old','<del>81</del>',null],['hidden','<b style="opacity:0">11</b>',null],
    ['mixed','<b>3<i hidden>2</i></b>',null],['extra','<b>42</b><b>66</b>',null],
    ['foreign','<aside>12</aside>',null],['unit','5次',null],['dated','昨日 8',null]
  ])await run('wechat',tag,pair('<span>总用户数</span>',v),want)
  await x('old grouping',split.replace('4521','<del>4521</del>'),null)
  await x('mixed grouping',split.replace('4521','45<span hidden>21</span>'),null)
  await x('ambiguous',split+split.replace('4521','11'),null)
  await run('douyin','no borrowing',pair('粉丝数','')+pair('','412'),null)
  await run('douyin','stale in card','<div class="metric-card"><span>粉丝数</span><del>16</del><span>21</span></div>',null)
  await run('douyin','two numbers','<div class="metric-card"><span>粉丝数</span><b>8</b><b>11</b></div>',null)
  await run('douyin','separate period','<section><h3>近七日</h3>'+pair('粉丝数','77')+'</section>'+pair('粉丝数','23'),23)
  await x('previous-value',split.replace('<b>4521','<b class="previous-value">4521'),null)
  await x('struck-value',split.replace('<b>4521','<b style="text-decoration:line-through">4521'),null)
  await x('unknown-child',split.replace('4521','4521元'),null)
  await x('period-neighbor','<section><div class="title">过去七天</div>'+split+'</section>',null)
  await x('period-numeric','<section><h3>近 14 天</h3>'+split+'</section>',null)
  await run('douyin','visible stale','<div class="metric-card"><span>粉丝数</span><b style="text-decoration:line-through">16</b></div>',null)
  await run('douyin','split-incomplete','<div class="metric-card"><span>粉丝数</span><b>17<span aria-hidden="true">0</span></b></div>',null)
  await run('wechat','split-cards',pair('总用户数','')+pair('','320'),null)
  await run('wechat','period-in-wrapper','<section><div class="title">12月1日至12月2日</div>'+pair('总用户数','321')+'</section>',null)
  console.log(JSON.stringify({total:rows.length,network:calls,failures:rows.filter(r=>!r.pass)}))
  assert.equal(calls,0); if(rows.some(r=>!r.pass))process.exitCode=1
 }finally{await b.close()}
}
check().catch(e=>{console.error(e);process.exitCode=2})
