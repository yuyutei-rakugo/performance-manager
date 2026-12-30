const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(base.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/quotes/exec';
const member={id:'demo',name:'小春',role:'admin',mealAttendance:true,mealAttendanceRevision:2};
const plan={id:'spring',date:'2027-04-16',time:'14:00',gatherTime:'12:00',venue:'市民会館',title:'春の寄席',
 performers:[{stageName:'小春',name:'',piece:'芝浜',minutes:20}],checklist:[{label:'受付',done:false}],memo:'',kind:'定期落語会',
 eventAttendance:true,meal:{name:'打ち上げ',state:'planned',details:'終演後、会館前に集合'}};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(6000);
  await page.clock.install({time:new Date('2027-04-04T00:00:00Z')});
  await page.clock.pauseAt(new Date('2027-04-04T01:00:00Z'));
  await page.addInitScript(()=>{
   localStorage.setItem('yuitei.session','demo');
   localStorage.removeItem('yuitei.session.views.v1');
   Math.random=()=>0;
  });
  let pending;
  await page.route('**/cloud-config.json',r=>r.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
  await page.route(endpoint,route=>{
   const req=route.request().postDataJSON();
   const send=data=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
   if(req.action==='session')return send({member});
   if(req.action==='roster')return send({members:[member]});
   if(req.action==='read'&&req.name==='events')return pending(send);
   if(req.action==='read')return send({doc:{items:[],revision:1}});
   if(req.action==='planAttendanceRead'){
    const own={status:'出席',mealStatus:'未回答',comment:''};
    return send({mainAttendance:true,own,access:{state:'open'},people:[{...member,...own,changes:[]}],
     helpers:{count:0,note:'',revision:0},checkedAttendanceSave:1,meal:plan.meal,present:['小春'],mealPresent:[]});
   }
   return send({});
  });
  const opening=page.locator('#opening-quote');
  const button=opening.locator('button');
  const start=async()=>{
   const request=new Promise(resolve=>pending=resolve);
   await page.goto(base.href);
   await opening.waitFor();
   assert(await button.isDisabled());
   assert.match(await button.textContent(),/読み込み中/);
   return request;
  };
  const shot=name=>page.screenshot({path:'test-artifacts/quotes/'+name+'.png'});
  const success={doc:{items:[plan],revision:1}};
  const send=await start();
  const first=await opening.locator('blockquote').textContent();
  await shot('loading');
  await send(success);
  await opening.locator('button:enabled').waitFor();
  await shot('ready');
  await page.clock.runFor(10000);
  await page.keyboard.press('Escape');
  assert(await opening.isVisible());
  await button.click();
  assert(!await opening.isVisible());

  const next=await start();
  assert.notEqual(await opening.locator('blockquote').textContent(),first);
  await next(success);
  await opening.locator('button:enabled').waitFor();
  assert.equal(await button.textContent(),'帳面を開く');
  await button.click();
  assert(!await opening.isVisible());
  await page.locator('#next-performance').waitFor();
  await page.getByText('終演後、会館前に集合',{exact:true}).first().waitFor();
  await page.setViewportSize({width:390,height:940});
  await page.locator('#next-performance').evaluate(card=>window.scrollTo(0,card.getBoundingClientRect().top+scrollY-64));
  await shot('card');
  await page.setViewportSize({width:390,height:844});
  await page.locator('#settings-open').click();
  const opener=page.getByRole('button',{name:'落語家の名言'});
  assert(await opener.isVisible());
  const box=await opener.boundingBox();
  assert(box.y>=0&&box.y+box.height<=844);
  await shot('settings');
  await opener.click();
  const reader=page.locator('.quote-reader');
  const line=reader.locator('blockquote');
  const before=await line.textContent();
  await shot('reader');
  await reader.getByText('次の名言').click();
  assert.notEqual(await line.textContent(),before);
  await reader.getByLabel('閉じる').click();
  assert(await page.locator('.settings-dialog').isVisible());

  const slow=await start();
  await page.clock.runFor(3000);
  await button.evaluate(b=>b.click());
  assert(await opening.isVisible()&&await button.isDisabled());
  await slow(success);
  await opening.locator('button:enabled').waitFor();
  await page.clock.runFor(5000);
  assert(await opening.isVisible());
  await button.click();
  await opening.waitFor({state:'hidden'});
  const failure=await start();
  await failure({ok:false,error:'公演予定の取得失敗'});
  await opening.waitFor({state:'hidden'});
  assert.match(await page.locator('#schedule').textContent(),/公演予定の取得失敗/);
  // Mount settings after DOMContentLoaded, when the previous one-time lookup missed it.
  await page.route('**/late-settings',route=>route.fulfill({contentType:'text/html',
   body:'<meta charset="utf-8"><div class="header-actions"></div><script defer src="quotes.js"></script>'}));
  await page.goto(new URL('late-settings',base).href);
  await page.evaluate(async()=>{const {mountAccount}=await import('./cloud.js');mountAccount()});
  await page.locator('#settings-open').click();
  assert(await opener.isVisible());
  await opener.click();
  assert(await line.textContent());
  console.log('PASS opening quotes, manual open, slow and failed loads, settings');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
