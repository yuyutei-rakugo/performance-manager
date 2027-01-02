// v20261227-rsvp2
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 require('node:fs').mkdirSync('test-artifacts',{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const login=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  login.setDefaultTimeout(6000);
  const endpoint='https://script.google.com/macros/s/test-login/exec';
  await login.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.href===endpoint)return route.fulfill({json:{ok:false,error:'ログインに繰り返し失敗したため、あと180秒後にお試しください。'}});
   if(url.hostname!=='127.0.0.1')return route.abort();
   if(url.pathname==='/cloud-config.json')return route.fulfill({json:{enabled:true,provider:'apps-script',endpoint}});
   return route.continue();
  });
  await login.goto('http://127.0.0.1:8151/');
  await login.locator('#cloud-login.primary').waitFor();
  assert(!await login.locator('body > .return-bar [data-return]').isVisible());
  await login.click('#cloud-login');
  assert(!await login.locator('.pin-login-dialog [data-return]').isVisible());
  await login.fill('[name=memberName]','試験亭');
  await login.fill('.pin-login-dialog [name=pin]','0000');
  await login.click('.pin-login-dialog .primary');
  await login.getByText(/失敗.*180秒/).waitFor();
  await login.screenshot({path:'test-artifacts/login-390.png'});
  await login.close();
  for(const [role,archived] of [['admin',false],['editor',false],['viewer',false],['admin',true]]){
   const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
   page.setDefaultTimeout(5000);
   const row={id:'one',name:'セブンイレブン銚子中央町店',region:'銚子市',category:'公共施設',memo:'受付でお渡し',location:{lat:35.734,lng:140.827},status:'未依頼',revision:1};
   const writes=[];
   async function checkRow(selector,kind){
    const items=page.locator(selector);
    await items.first().waitFor();
    for(const width of [320,390]){
     await page.setViewportSize({width,height:844});
     await items.first().evaluate(el=>el.scrollIntoView({block:'center'}));
     const boxes=await items.evaluateAll(nodes=>nodes.map(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      const range=document.createRange();
      range.selectNodeContents(el.querySelector('span')||el);
      const text=range.getBoundingClientRect();
      return {x,y,width,height,overflow:el.scrollWidth-el.clientWidth,
       fits:text.left>=x&&text.right<=x+width&&text.top>=y&&text.bottom<=y+height&&x>=0&&x+width<=innerWidth};
     }));
     assert.equal(boxes.length,4);
     assert(boxes.every((b,i)=>b.fits&&b.height===48&&b.y===boxes[0].y&&Math.abs(b.width-boxes[0].width)<1&&b.overflow<=0&&
      (!i||Math.abs(b.x-boxes[i-1].x-boxes[i-1].width-4)<1)),kind+JSON.stringify(boxes));
     if(kind.endsWith('map')){
      const legend=await page.locator('.flyer-map-legend .flyer-status').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
      assert.equal(legend.length,4);
      assert(legend.every((b,i)=>b.y===legend[0].y&&b.height===24&&(!i||Math.abs(b.x-legend[i-1].right-6)<1)));
     }
     await page.screenshot({path:'test-artifacts/'+kind+'-'+width+'.png'});
    }
   }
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
     Object.assign(row,data.entry??{status:data.status,memo:data.memo});row.revision++;
    }
    return {rows:[row],categories:['公共施設'],sources:[],refused:[],archived};
   });
   await page.goto('http://127.0.0.1:8151/');
   await page.evaluate(async()=> (await import('/flyer-venues.js')).openFlyerVenues({id:'event',title:'落語会'}));
   await page.locator('[data-focus-pin]').waitFor({state:'attached'});
   assert(!await page.locator("[data-region]").isVisible());
   assert(!await page.locator("[data-list]").isVisible());
   await page.locator("[data-filters] summary").tap();
   assert(await page.locator("[data-region]").isVisible());
   await page.locator("[data-search]").fill("テスト");
   assert(await page.locator("[data-list]").isVisible());
   await page.locator("[data-search]").fill("");
   await page.locator("[data-filters] summary").tap();
   if(role==='admin'&&!archived){
    const filters=page.locator('.flyer-chips button');
    assert.deepEqual(await filters.allTextContents(),['すべて','未依頼','依頼済み','掲示済み','見送り']);
    for(const width of [320,390]){
     await page.setViewportSize({width,height:844});
     for(const button of await filters.all()){
      await button.tap();
      const boxes=await filters.evaluateAll(nodes=>nodes.map(el=>{
       const range=document.createRange();
       range.selectNodeContents(el);
       const text=range.getBoundingClientRect(),box=el.getBoundingClientRect();
       return {x:box.x,y:box.y,right:box.right,width:box.width,height:box.height,
        fits:text.top>=box.top&&text.bottom<=box.bottom&&text.left>=box.left&&text.right<=box.right&&el.scrollWidth<=el.clientWidth};
      }));
      assert(boxes.every((box,i)=>box.fits&&box.height===48&&box.y===boxes[i<3?0:3].y&&(i<3||box.y>boxes[0].y+48)&&
       Math.abs(box.width-boxes[0].width)<1&&box.x>=0&&box.right<=width&&
       (!i||i===3||box.x>boxes[i-1].right)),JSON.stringify(boxes));
     }
     await filters.first().tap();
     await page.locator('.flyer-dialog').evaluate(el=>el.scrollTop=0);
     await page.screenshot({path:'test-artifacts/filters-'+width+'.png'});
    }
   }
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
   const listButtons='.flyer-item [data-quick-status]';
   await page.locator('.flyer-card-name').tap();
   if(archived)assert.equal(await page.locator(listButtons).count(),0);
   else if(role==='admin')await checkRow(listButtons,'normal-list');
   await page.locator('[data-focus-pin]').evaluate(el=>el.click());
   const card=page.locator('[data-pin-details]');
   await card.waitFor();
   assert.equal(await card.locator('button:text("詳細を編集")').count(),0);
   assert(!await page.locator('[data-add]').isVisible());
   if(archived){
    assert.equal(await card.locator('button,textarea').count(),0);
    await card.getByText(row.memo).waitFor();
    await page.screenshot({path:'test-artifacts/archived-390.png'});
   }else{
    const buttons=card.locator('[data-quick-status]');
    assert.deepEqual(await buttons.allTextContents(),['未依頼','依頼済み','掲示済み','見送り']);
    assert(await buttons.evaluateAll(items=>items.every(el=>el.scrollWidth<=el.clientWidth)));
    for(const status of ['依頼済み','掲示済み','今回は見送り','未依頼']){
     const label=status.replace('今回は','');
     if(status==='未依頼')await card.locator('textarea').fill('下書き');
     await card.getByRole('button',{name:label,exact:true}).tap();
     await card.getByText('「'+status+'」で保存').tap();
     await card.getByRole('button',{name:label,pressed:true}).waitFor();
     if(role==='viewer'){
      assert.deepEqual(writes.at(-1),{action:'flyerRecord',data:{eventId:'event',id:'one',revision:writes.length,memo:'受付でお渡し',status}});
     }else{
      assert.equal(writes.at(-1).action,'flyerSave');
      assert.deepEqual(writes.at(-1).data,{eventId:'event',id:'one',revision:writes.length,sharedFacility:false,entry:{name:row.name,region:row.region,category:row.category,memo:'受付でお渡し',status}});
     }
     if(status==='依頼済み'&&role==='admin')await checkRow('[data-pin-details] [data-quick-status]','normal-map');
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
    if(!await page.locator(listButtons).first().isVisible())await page.locator('.flyer-card-name').tap();
    await page.locator(listButtons).nth(1).tap();
    await page.getByText('「依頼済み」で保存').tap();
    await page.locator('.flyer-item [data-quick-status][aria-pressed=true]',{hasText:'依頼済み'}).waitFor();
    assert.equal(row.memo,'次回は午後に訪問');
    assert.equal(row.status,'依頼済み');
    if(role==='viewer'){
     assert.equal(await page.locator('[data-find-flyer],[data-edit-flyer]').count(),0);
     await page.locator('.flyer-item textarea').fill('一覧から保存');
     await page.locator('.flyer-item [data-save-memo]').tap();
     await page.locator('.flyer-visible-memo',{hasText:'一覧から保存'}).waitFor();
     assert.equal(row.memo,'一覧から保存');
     delete row.location;
     await page.locator('.flyer-tools summary').tap();
     await page.locator('.flyer-tools [data-refresh]').tap();
     await page.locator('[data-review-places]',{hasText:'ピンのない施設（1件）'}).tap();
     await page.getByText(/施設名と住所を管理者・編集者/).waitFor();
     await page.locator('.flyer-card-name',{hasText:row.name}).waitFor();
     await page.screenshot({path:'test-artifacts/no-pin-390.png'});
     await page.close();console.log('PASS viewer');continue;
    }
    await page.locator('[data-focus-pin]').evaluate(el=>el.click());
    await page.evaluate(()=>{document.body.classList.remove('standard-view');window.dispatchEvent(new Event('notebook-mode'))});
    await card.getByText('詳細を編集').waitFor();
    await card.locator('textarea').waitFor();
    if(role==='admin'){
     await checkRow('[data-pin-details] [data-quick-status]','manage-map');
     await page.locator('[data-open-map]').tap();
     await checkRow(listButtons,'manage-list');
     await page.locator('[data-edit-flyer]').evaluate(el=>el.click());
     await checkRow('.flyer-editor .flyer-choice','manage-form');
    }
   }
   assert.equal(writes.length,archived?0:7);
   console.log('PASS',role,{archived});
   await page.close();
  }
 }finally{await browser.close()}
})();
