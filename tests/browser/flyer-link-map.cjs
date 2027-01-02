// v20261227-rsvp2
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 require('node:fs').mkdirSync('test-artifacts',{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({latitude:35.81,longitude:140.72});
  page.setDefaultTimeout(5000);
  const row={id:'one',name:'にしひろ整骨院',region:'銚子市',category:'その他',memo:'',status:'未依頼',revision:1};
  const writes=[];
  const address='千葉県銚子市川口町一丁目2050番地';
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='msearch.gsi.go.jp')return route.fulfill({json:[{properties:{title:address},geometry:{coordinates:[140.85,35.73]}}]});
   if(url.hostname==='photon.komoot.io')return route.fulfill({json:{features:[]}});
   if(url.hostname==='cyberjapandata.gsi.go.jp')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e6eee9"/><path d="M0 80H256M65 0V256M0 208H256M193 0V256" stroke="white" stroke-width="9"/><path d="M0 10L256 220M0 180L256 10" stroke="white" stroke-width="4"/></svg>'});
    if(url.hostname!=='127.0.0.1')return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="schedule-ui.css"><link rel="stylesheet" href="rakugo-theme.css"><script defer src="navigation.js"></script><body class="">'});
    if(url.pathname==='/cloud.js'){
     const source=await (await route.fetch()).text();
     return route.fulfill({contentType:'text/javascript',body:source+`
      Object.assign(state,{provider:'apps-script',ready:true,configured:true,user:{uid:'test'},role:'admin'});
      pinClient={flyer:window.mockFlyer};`});
    }
    if(url.pathname==='/flyer-candidates.json')return route.fulfill({json:[]});
    return route.continue();
   });
  await page.exposeFunction('mockFlyer',(action,data)=>{
   if(action==='flyerResolveGoogleLink'){
    if(data.url.endsWith('broken'))throw Error('失敗');
    if(data.url.endsWith('rough'))return {address:address+'の3',name:row.name};
    return {expandedUrl:'https://www.google.com/maps/place/にしひろ整骨院/data=!8m2!3d35.731!4d140.851'};
   }
   if(action==='flyerSave'){writes.push(data.entry);Object.assign(row,data.entry);row.revision++}
   return {rows:[row],categories:['その他'],sources:[],refused:[],archived:false,googleShare:true,locationFields:true};
  });
  await page.goto('http://127.0.0.1:8151/');
  await page.evaluate(async()=> (await import('/flyer-venues.js')).openFlyerVenues({id:'event',title:'落語会'}));
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('cloud-state',{detail:{canEdit:true,user:{uid:'test'},role:'admin',administrator:true}})));
  await page.locator('.flyer-dialog [data-management-mode]').click();
  await page.getByText("明細",{exact:true}).click();
  const form=page.locator('.flyer-editor');
  const save=form.locator('[type=submit]');
  const pin=form.locator('.flyer-adjust-pin');
  const paste=async suffix=>{
   await form.locator('[name=mapUrl]').evaluate((input,suffix)=>{
    const clipboardData=new DataTransfer();
    clipboardData.setData('text/plain','施設 https://maps.app.goo.gl/'+suffix);
    input.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
   },suffix);
  };
  for(const kind of ['exact','rough','small-rough','adjust-rough']){
   const width=kind==='small-rough'?320:390;
   await page.setViewportSize({width,height:width===390?844:640});
   if(!await page.locator('[data-find-flyer]').isVisible())await page.locator('.flyer-card-name').click();
   await page.locator('[data-find-flyer]').waitFor();
   await page.locator('[data-find-flyer]').click();
   if(kind==='exact')await page.screenshot({path:'test-artifacts/place-390.png'});
   await form.getByText('Googleマップのリンクを貼る').click();
   if(kind==='exact'){
    await paste('broken');
    await form.locator('.flyer-share-link p').filter({hasText:/短縮リンクを開けません.*地図で指定/}).waitFor();
    await save.click();
    assert.equal(writes.length,0);
    await page.screenshot({path:'test-artifacts/link-error-390.png'});
   }
   await paste(kind);
   await pin.waitFor();
   await form.locator('.leaflet-tile-loaded').first().waitFor();
   await page.waitForFunction(()=>[...document.querySelectorAll('.flyer-inline-map .leaflet-tile-container')].some(el=>el.firstElementChild&&el.firstElementChild.style.opacity==='1'));
   await form.locator('[data-located=true]').waitFor({state:'attached'});
   const canvas=form.locator('.flyer-map-canvas');
   await pin.waitFor({state:'visible'});
   const mapBox=await canvas.boundingBox(),marker=await pin.boundingBox();
   assert(Math.abs(marker.x+22-mapBox.x-mapBox.width/2)<2);
   assert(Math.abs(marker.y+36-mapBox.y-mapBox.height/2)<2);
   assert.equal(Math.round((await canvas.locator('.leaflet-tile').first().boundingBox()).width),512,'native zoom 17 tile displayed at zoom 18');
   assert.match(await canvas.locator('.leaflet-tile').first().getAttribute('src'),/pale\/17\//);
   if(kind!=='exact'){
    assert.equal(await save.textContent(),'保存する');
    assert(await save.isEnabled());
    assert.equal(await form.locator('.pin-caution').innerText(),'位置が少しずれることがあります。あとから直せます');
    for(const el of [form.locator('.pin-guide'),form.locator('.pin-caution'),save]){
     assert(await el.evaluate(node=>{
      const rect=node.getBoundingClientRect(),parent=node.parentElement.closest('.flyer-editor-content,.flyer-editor').getBoundingClientRect();
      return rect.top>=parent.top-1&&rect.bottom<=parent.bottom+1&&node.scrollWidth<=node.clientWidth&&rect.right<=innerWidth;
     }),String(el));
    }
   }
   await page.screenshot({path:'test-artifacts/link-'+kind+'-'+width+'.png'});
   if(kind==='adjust-rough'){
    await canvas.tap({position:{x:85,y:85}});
    await form.getByText('最初の位置に戻す').click();
    await form.locator('.pin-caution').waitFor();
    assert.equal(await form.locator('[name=lng]').inputValue(),'140.85');
    await canvas.tap({position:{x:100,y:130}});
    await form.locator('.pin-guide').filter({hasText:'移動しました'}).waitFor();
    await page.screenshot({path:'test-artifacts/adjusted-390.png'});
   }
   await save.click();
   await form.waitFor({state:'detached'});
   const location=writes.at(-1).location;
   assert.equal(location.mapUrl,'https://maps.app.goo.gl/'+kind);
   if(kind==='exact')assert.deepEqual([location.lat,location.lng],[35.731,140.851]);
   else if(kind!=='adjust-rough')assert.deepEqual([location.lat,location.lng],[35.73,140.85]);
   else assert(Math.abs(location.lng-140.85)<0.01&&location.lng!==140.85);
  }
  await page.locator('[data-open-map]').tap();
  await page.locator('[data-nearby]').tap();
  const nearby=page.locator('[data-nearby-list] button').first();
  assert.match(await nearby.innerText(),/にしひろ整骨院.*未依頼.*現在地から直線で約 .*km/);
  await nearby.tap();
  const details=page.locator('[data-pin-details]');
  assert.equal(await details.locator('strong').innerText(),row.name);
  assert.equal(await details.locator('.flyer-badge').innerText(),row.status);
  await page.screenshot({path:'test-artifacts/pin-details-390.png'});
  await details.getByText('場所を変更',{exact:true}).tap();
  await pin.waitFor();
  assert.equal(Number(await form.locator('[name=lng]').inputValue()),writes.at(-1).location.lng);
  assert.equal(writes.length,4);
  console.log('PASS link failure, direct and approximate saves, pin centering, undo, tap, distance and reopening from map');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
