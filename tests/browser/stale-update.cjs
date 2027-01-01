const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const base='http://127.0.0.1:8151/';
const endpoint='https://script.google.com/macros/s/mock-update/exec';
const plan={id:'test',title:'第六回　飯沼観音寄席',date:'2026-12-20',time:'14:00',venue:'市民会館',memo:'',kind:'落語会',performers:[],checklist:[{label:'受付',done:false}]};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  fs.mkdirSync('test-artifacts',{recursive:true});
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,serviceWorkers:'block'});
  await require('./open-notebook.js')(page);
  page.setDefaultTimeout(5000);
  let next='',loads=0,fail=true;
  await page.addInitScript(()=>localStorage.setItem('yuitei.session','test'));
  await page.route('**/*',route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.href===endpoint){
    const req=request.postDataJSON();
    const member={id:'test',name:'春風',role:'admin',eventTools:true};
    const reply={session:{member},read:{doc:{items:req.name==='events'?[plan]:[],revision:1}},roster:{members:[member]},
     flyerRead:{rows:[],categories:['その他'],sources:[],refused:[],archived:false,locationFields:true}};
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...reply[req.action]}});
   }
   if(url.origin!==new URL(base).origin)return route.abort();
   if(request.isNavigationRequest())loads++;
   if(url.searchParams.has('_check')&&next)return route.fulfill({body:'<script src="install.js?v='+next+'"></script>'});
   if(url.pathname==='/cloud-config.json')return route.fulfill({json:{enabled:true,provider:'apps-script',endpoint}});
   if(url.pathname==='/flyer-candidates.json')return route.fulfill({json:[]});
   if(url.pathname==='/flyer-map.js'&&fail)return route.abort();
   return route.continue();
  });
  const shot=name=>page.screenshot({path:'test-artifacts/'+name+'.png'});
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'?detail=test');
  await page.locator('#event-dialog').getByRole('button',{name:'チラシ配布・掲示',exact:true}).click();
  const chips=page.locator('.flyer-chips button');
  await chips.first().waitFor();
  for(const width of [320,390]){
   await page.setViewportSize({width,height:844});
   await chips.first().evaluate(el=>el.scrollIntoView({block:'nearest'}));
   const boxes=await chips.evaluateAll(list=>list.map(el=>{
    const {x,y,width,height}=el.getBoundingClientRect();
    return {x,y,width,height,fits:el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight};
   }));
   assert.equal(boxes.length,5);
   boxes.forEach((b,i)=>{
    assert(b.fits&&Math.abs(b.width-boxes[0].width)<1&&b.height===boxes[0].height&&b.x>=0&&b.x+b.width<=width);
    assert.equal(b.y,boxes[i<3?0:3].y);
    if(i===3)assert(b.y>=boxes[0].y+b.height);
    else if(i)assert(b.x>=boxes[i-1].x+boxes[i-1].width);
   });
   await shot('filters-'+width);
  }
  await click('地図で見る');
  await page.getByText('新しい版に開き直す').waitFor();
  await shot('map-390');
  await page.context().setOffline(true);
  await click('地図を再試行');
  await page.getByText(/通信が切れています/).first().waitFor();
  assert.equal(await page.getByText('新しい版に開き直す').isVisible(),false);
  await page.context().setOffline(false);
  await click('地図を再試行');
  await page.getByText('新しい版に開き直す').waitFor();
  await click('新しい版に開き直す');
  await page.getByText('新しい版に開き直す').waitFor();
  assert.equal(loads,2);
  fail=false;
  await click('地図を再試行');
  await page.locator('.flyer-map-canvas').waitFor();
  await click('一覧に戻る');
  await page.locator('[data-search]').fill('公民館');
  next='new-build';
  const change=()=>page.evaluate(()=>navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
  await change();
  await page.locator('.version-notice').waitFor();
  assert.equal(loads,2);
  assert.equal(await page.locator('[data-search]').inputValue(),'公民館');
  await shot('notice-390');
  await click('今すぐ開き直す');
  await chips.first().waitFor();
  assert.equal(loads,3);
  next='';
  await page.goto(base);
  await shot('manual-390');
  await click('最新に更新');
  await page.waitForLoadState('load');
  assert.equal(loads,5);
  await page.evaluate(()=>window.notebookUpdate.check());
  next='another-build';
  await Promise.all([page.waitForEvent('load'),change()]);
  await page.locator('.version-notice').waitFor();
  await change();
  assert.equal(loads,6);
  assert.deepEqual(errors,[]);
  console.log('PASS filter geometry, failed import, map return and retry, draft notice, manual refresh and stale response loop guard');
 }finally{await browser.close()}
})();
