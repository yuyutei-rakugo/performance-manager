const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 require('node:fs').mkdirSync('test-artifacts',{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  for(const [role,archived] of [['admin',false],['editor',false],['viewer',false],['admin',true]]){
   const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
   page.setDefaultTimeout(5000);
   const row={id:'one',name:'中央公民館',region:'銚子市',category:'公共施設',memo:'受付でお渡し',location:{lat:35.734,lng:140.827},status:'未依頼',revision:1};
   const writes=[];
   await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.hostname!=='127.0.0.1')return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ja"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="schedule-ui.css"><link rel="stylesheet" href="rakugo-theme.css"><body class="standard-view">'});
    if(url.pathname==='/cloud.js'){
     const source=await (await route.fetch()).text();
     return route.fulfill({contentType:'text/javascript',body:source+`
      Object.assign(state,{provider:'apps-script',ready:true,configured:true,user:{uid:'test'},role:'${role}'});
      pinClient={flyer:window.mockFlyer};`});
    }
    if(url.pathname==='/flyer-candidates.json')return route.fulfill({json:[]});
    return route.continue();
   });
   await page.exposeFunction('mockFlyer',(action,data)=>{
    if(action!=='flyerRead'){
     writes.push({action,data});
     if(writes.length===5)throw Error('競合');
     Object.assign(row,data.entry);row.revision++;
    }
    return {rows:[row],categories:['公共施設'],sources:[],refused:[],archived};
   });
   await page.goto('http://127.0.0.1:8151/');
   await page.evaluate(async()=> (await import('/flyer-venues.js')).openFlyerVenues({id:'event',title:'落語会'}));
   await page.locator('[data-focus-pin]').waitFor({state:'attached'});
   assert(await page.locator('[data-region]').isVisible());
   assert(await page.locator(".flyer-chips button").evaluateAll(items=>items.every(el=>el.scrollWidth<=el.clientWidth)));
   for(const label of ['要約','明細']){
    const summary=page.locator('[data-results] summary',{hasText:label});
    await summary.tap();
    assert(await summary.evaluate(el=>!el.parentElement.open));
    await summary.tap();
   }
   await page.locator('.flyer-chips button',{hasText:'掲示済み'}).tap();
   assert.equal(await page.locator('.flyer-item').count(),0);
   await page.locator('.flyer-chips button',{hasText:'すべて'}).tap();
   await page.locator('.flyer-dialog').evaluate(el=>el.scrollTop=0);
   await page.screenshot({path:'test-artifacts/list-390.png'});
   await page.locator('.flyer-item').evaluate(el=>el.scrollIntoView({block:'center'}));
   await page.screenshot({path:'test-artifacts/details-390.png'});
   await page.locator('[data-focus-pin]').evaluate(el=>el.click());
   const card=page.locator('[data-pin-details]');
   await card.waitFor();
   assert.equal(await card.locator('button:text("詳細を編集")').count(),0);
   assert(!await page.locator('[data-add]').isVisible());
   if(role==='viewer'||archived){
    assert.equal(await card.locator('button,textarea').count(),0);
    await card.getByText(row.memo).waitFor();
    await page.screenshot({path:'test-artifacts/'+(archived?'archived':'viewer')+'-390.png'});
   }else{
    const buttons=card.locator('[data-quick-status]');
    assert.deepEqual(await buttons.allTextContents(),['未依頼','依頼済み','掲示済み','見送り']);
    assert(await buttons.evaluateAll(items=>items.every(el=>el.scrollWidth<=el.clientWidth)));
    for(const status of ['依頼済み','掲示済み','今回は見送り','未依頼']){
     const label=status.replace('今回は','');
     if(status==='未依頼')await card.locator('textarea').fill('下書き');
     await card.getByRole('button',{name:label,exact:true}).tap();
     await card.getByRole('button',{name:label,pressed:true}).waitFor();
     assert.equal(writes.at(-1).action,'flyerSave');
     assert.deepEqual(writes.at(-1).data,{eventId:'event',id:'one',revision:writes.length,sharedFacility:false,entry:{name:row.name,region:row.region,category:row.category,memo:'受付でお渡し',status}});
     if(status==='掲示済み'){
      await card.evaluate(el=>el.scrollIntoView({block:'center'}));
      await page.screenshot({path:'test-artifacts/flyer-'+role+'-390.png'});
      assert(await card.evaluate(el=>el.scrollWidth<=el.clientWidth));
     }
    }
    const memo=card.locator('textarea');
    assert.equal(await memo.inputValue(),'下書き');
    await memo.fill('次回は午後に訪問');
    await card.locator('[data-save-memo]').tap();
    await card.getByText(/競合/).waitFor();
    assert.equal(await buttons.first().getAttribute('aria-pressed'),'true');
    assert.equal(await memo.inputValue(),'次回は午後に訪問');
    await card.locator('[data-save-memo]').tap();
    await card.getByText('保存しました。',{exact:true}).waitFor();
    assert.equal(row.memo,'次回は午後に訪問');
    assert.equal(row.status,'未依頼');
    await page.locator('[data-open-map]').tap();
    await page.locator('.flyer-visible-memo',{hasText:row.memo}).waitFor();
    await page.locator('[data-focus-pin]').evaluate(el=>el.click());
    await page.evaluate(()=>{document.body.classList.remove('standard-view');window.dispatchEvent(new Event('notebook-mode'))});
    await card.getByText('詳細を編集').waitFor();
    await card.locator('textarea').waitFor();
   }
   assert.equal(writes.length,role==='viewer'||archived?0:6);
   console.log('PASS',role,{archived});
   await page.close();
  }
 }finally{await browser.close()}
})();
