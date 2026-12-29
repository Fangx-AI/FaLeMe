'use strict'
const fs=require('fs'),vm=require('vm'),{chromium}=require('playwright')
const {readProfile}=require('../app/main/bili-profile')
const code=fs.readFileSync(require.resolve('../app/main/electron-main'),'utf8')
const reader=vm.runInNewContext(code.slice(code.indexOf('function readWeiboUid('),code.indexOf('function frameWalk('))+'\nPROFILE_SCRIPT')
;(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.BROWSER_BIN,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
 try{
 const p=await b.newPage({offline:true,serviceWorkers:'block'})
 await p.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({body:'<!doctype html><meta charset=utf-8><body></body>',contentType:'text/html'}):r.abort())
 await p.goto('https://member.bilibili.com/platform/home')
 let fail=[],count=0
 const name='模拟书店',card=(n,attrs='')=>'<section class="user-card" '+attrs+'><div class="user-name">'+n+'</div><div>粉丝数 42</div></section>'
 for(const [k,body,ok=false] of [
  ['valid',card(name),true],['note',card(name)+'<article>请完成验证</article>',true],
  ['other',card(name,'data-owner="other"')],['suffix',card(name+'<span style="opacity:0">98</span>')],
  ['hidden',card('<span style="opacity:0">'+name+'</span>')],['color',card('<span style="color:transparent">'+name+'</span>')],
  ['captcha',card(name)+'<div class=captcha>请完成验证</div>'],['switch',card(name)+'<div>正在切换账号</div>'],
  ['digits',card(name+'<span aria-hidden="true">9</span>')],['visible digits',card(name+'98'),true]
 ]){
  await p.evaluate(html=>document.body.innerHTML=html,body)
  const login=await p.evaluate(reader)
  const a=await p.evaluate(readProfile,{names:[name,name+'98']})
  if(!!login.confident!==ok)fail.push('login '+k)
  if((a.identity==='ok')!==ok)fail.push('profile '+k)
  count+=2
 }
 for(const [label,mark] of [['opacity','style="opacity:0"'],['aria','aria-hidden="true"'],['color','style="color:transparent"']]){
  const hidden='<span '+mark+'>7</span>'
  await p.evaluate(s=>document.body.innerHTML=s,card(name).replace('42','42'+hidden))
  const profile=await p.evaluate(readProfile,{names:[name]})
  count++
  if(profile.stats?.fans===427)fail.push('fans '+label)
  const item='<div class="article-card"><div class="meta-title"><a href="https://www.bilibili.com/video/BV1TEST00011">虚构测试</a></div><div class="meta-middle">2025年1月1日 9:30</div><div class="meta-footer"><div class="view-stat"><span class="icon-text">播放量：8'+hidden+'</span></div></div></div>'
  await p.goto('https://member.bilibili.com/platform/upload-manager/article')
  await p.evaluate(s=>document.body.innerHTML='<main class="upload-manage"><h1>稿件管理</h1><div class="article-list_wrap">'+s+'</div></main>',item)
  const works=await p.evaluate(require('../app/main/bili-works').readWorks,'read')
  count++
  if(!works.rows?.length||works.rows[0].playN===87)fail.push('work '+label+' '+JSON.stringify(works))
 }
 console.log({count,fail});if(fail.length)process.exitCode=1
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=2})
