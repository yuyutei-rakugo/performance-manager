const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const source=require('node:fs').readFileSync(require.resolve('../../quotes.js'),'utf8');
const quoteCount=source.match(/^\s*\['/gm).length;
assert.equal(quoteCount,47);
const base=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(base.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/quotes/exec';
const member={id:'demo',name:'小春',role:'admin',mealAttendance:true,mealAttendanceRevision:2};
const plan={id:'spring',date:'2027-04-16',time:'14:00',gatherTime:'12:00',venue:'市民会館',title:'春の寄席',
 performers:[{stageName:'小春',name:'',piece:'芝浜',minutes:20}],checklist:[{label:'受付',done:false,assignees:['小春']}],memo:'',kind:'定期落語会',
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
   assert.equal(await opening.locator('.opening-gauge').count(),0);
   assert.match(await button.textContent(),/読み込み中/);
   return request;
  };
  const shot=name=>page.screenshot({path:'test-artifacts/quotes/'+name+'.png'});
  const success={attendanceOverview:{asOf:1,items:[{...plan,type:'event',fields:[{label:'打ち上げ',state:'unanswered'}]}]},doc:{items:[plan],revision:1}};
  const send=await start();
  const first=await opening.locator('blockquote').textContent();
  await shot('loading');
  const positions=()=>opening.locator('blockquote,figcaption,button').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().y));
  const loadingPositions=await positions();
  await send(success);
  await opening.locator('button:enabled').waitFor();
  assert.deepEqual(await positions(),loadingPositions);
  const progress=opening.locator('.opening-progress');
  await progress.waitFor({state:'attached'});
  assert.equal(await progress.evaluate(el=>el.getAnimations()[0].effect.getTiming().duration),5000);
  const performer=opening.locator('.opening-performer');
  const picture=await performer.getAttribute('src');
  assert(await performer.evaluate(async img=>{await img.decode();return img.naturalWidth>0}));
  const originals=['rakugo_02.png', 'rakugo_03.png', 'rakugo_05.png', 'rakugo_18.png', 'stamp1.png', 'stamp2.png', 'stamp3.png'];
  const url=new URL(picture,base);
  assert(originals.includes(url.pathname.split('/').pop()));
  assert(url.searchParams.get('v'));
  const track=await opening.locator('.opening-track').boundingBox();
  const caption=await opening.locator('figcaption').boundingBox();
  for(const file of originals){
   const transparent=await performer.evaluate(async (img,src)=>{
    img.src=src;
    await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=img.naturalWidth;
    canvas.height=img.naturalHeight;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0);
    // The supplied PNGs have faint antialiased edges (corner alpha up to 14/255).
    const corners=[0,canvas.width-1].every(x=>[0,canvas.height-1].every(y=>ctx.getImageData(x,y,1,1).data[3]<=16));
    return corners&&getComputedStyle(img).objectFit==='scale-down';
   },file+url.search);
   assert(transparent,file);
   const stamp=file.startsWith('stamp');
   for(const time of [0,4999,2500]){
    await progress.evaluate((el,ms)=>{const animation=el.getAnimations()[0];animation.pause();animation.currentTime=ms},time);
    const actor=await performer.boundingBox();
    assert(actor.y+actor.height<=track.y);
    if(stamp){
     assert(await performer.evaluate(img=>img.clientWidth===150&&img.clientHeight===125&&img.naturalWidth>=2*img.clientWidth&&img.naturalHeight>=2*img.clientHeight));
    }else{
     assert(actor.width>=48&&actor.width<=54);
     assert(await performer.evaluate(img=>{
      const padding=parseFloat(getComputedStyle(img).paddingTop);
      return padding>=12&&img.clientWidth<=img.naturalWidth&&img.clientHeight-padding<=img.naturalHeight;
     }));
    }
    assert(actor.x>=0&&actor.x+actor.width<=390&&actor.y>=caption.y+caption.height);
    const fraction=stamp ? 0.1+0.8*time/5000 : time/5000;
    assert(Math.abs(actor.x+actor.width/2-(track.x+track.width*fraction))<1);
   }
   await shot(file.slice(0,-4));
  }
  await performer.evaluate(async (img,src)=>{img.src=src;await img.decode()},picture);
  const ratio=await progress.evaluate(el=>el.offsetWidth/el.parentElement.offsetWidth);
  assert(Math.abs(ratio-.5)<.01);
  await shot('ready');
  const quote=await opening.locator('blockquote').boundingBox();
  assert(quote.y<844/3);
  assert.equal(await button.evaluate(el=>getComputedStyle(el).top),'24px');
  assert((await button.boundingBox()).y>500);
  await page.clock.runFor(4999);
  await page.keyboard.press('Escape');
  assert(await opening.isVisible());
  await page.clock.runFor(1);
  assert(!await opening.isVisible());

  const next=await start();
  assert.notEqual(await opening.locator('blockquote').textContent(),first);
  await next(success);
  await opening.locator('button:enabled').waitFor();
  assert.notEqual(await performer.getAttribute('src'),picture);
  assert.equal(await button.textContent(),'帳面を開く');
  await button.click();
  assert(!await opening.isVisible());
  await page.locator('#next-performance').waitFor();
  await page.getByText('終演後、会館前に集合',{exact:true}).first().waitFor();
  await page.setViewportSize({width:390,height:940});
  await page.locator('#next-performance').evaluate(card=>window.scrollTo(0,card.getBoundingClientRect().top+scrollY-64));
  await shot('card');
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>scrollTo(0,0));
  await page.locator('#my-tasks button').waitFor();
  await page.locator('#attendance-overview a').waitFor();
  await shot('summary');
  const opener=page.locator('.quote-link');
  assert(await opener.isVisible());
  const box=await opener.boundingBox();
  assert(box.y>=0&&box.y+box.height<=844);
  assert.equal(await page.locator('.settings-dialog .quote-link').count(),0);
  assert.equal(await page.locator('body > .return-bar [data-return]').count(),0);
  await page.locator('#my-tasks button').click();
  assert(await page.locator('#next-performance').evaluate(el=>el.getBoundingClientRect().top<200));
  await page.evaluate(()=>scrollTo(0,0));
  await opener.click();
  const reader=page.locator('.quote-reader');
  const line=reader.locator('blockquote');
  const before=await line.textContent();
  await shot('reader');
  await reader.getByText('次の名言').click();
  assert.notEqual(await line.textContent(),before);
  // 直前の1件を除いた46件のうち、2番目の長い名言を選ぶ。
  await page.evaluate(count=>Math.random=()=>1.5/(count-1),quoteCount);
  await reader.getByText('次の名言').click();
  assert(await reader.evaluate(d=>d.classList.contains('long-quote')&&d.scrollWidth<=d.clientWidth));
  await reader.getByLabel('閉じる').click();
  assert(!await page.locator('.settings-dialog').isVisible());
  await page.locator('#settings-open').click();
  await page.locator('[data-large]').check();
  assert(await page.evaluate(()=>document.documentElement.classList.contains('large-text')));

  const slow=await start();
  await page.clock.runFor(6000);
  await button.evaluate(b=>b.click());
  assert(await opening.isVisible()&&await button.isDisabled());
  await slow(success);
  await opening.locator('button:enabled').waitFor();
  await page.clock.runFor(4999);
  assert(await opening.isVisible());
  await page.clock.runFor(1);
  await opening.waitFor({state:'hidden'});
  assert(await page.evaluate(()=>document.documentElement.classList.contains('large-text')));
  await page.evaluate(()=>localStorage.removeItem('yuitei.large'));
  const complete=await start();
  plan.checklist[0].done=true;
  await complete({doc:success.doc,attendanceOverview:{asOf:2,items:[]}});
  await button.click();
  assert(!await page.locator('#my-tasks').isVisible());
  await page.locator('[data-current=status]').first().waitFor({state:'attached'});
  await shot('home');
  plan.date='2027-04-04';
  const today=await start();
  await today(success);
  await button.click();
  await page.locator('#next-performance [data-event]').click();
  await page.locator('[data-plus]').click();
  assert.equal(await page.locator('#audience-form [name=count]').inputValue(),'1');
  await shot('today');
  const failure=await start();
  await failure({ok:false,error:'公演予定の取得失敗'});
  await opening.waitFor({state:'hidden'});
  assert.match(await page.locator('#schedule').textContent(),/公演予定の取得失敗/);
  const offlineError=await start();
  await offlineError({ok:false,error:'Failed to fetch'});
  await opening.waitFor({state:'hidden'});
  assert.match(await page.locator('#schedule').textContent(),/電波が弱いようです/);
  await page.addInitScript(()=>localStorage.removeItem('yuitei.session'));
  await page.unroute(endpoint);
  await page.route(endpoint,r=>r.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:false,error:'会員ログインが必要です。'}}));
  await page.goto(base.href);
  await page.locator('#cloud-login').waitFor();
  assert.equal(await page.locator('.tabs:visible,.workspace:visible,[data-refresh]:visible').count(),0);
  await shot('login');
  console.log('PASS opening, timeout, home, reader, summary, text size, day, login');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
