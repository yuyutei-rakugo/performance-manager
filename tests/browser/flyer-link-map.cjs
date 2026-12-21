const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 require('node:fs').mkdirSync('test-artifacts',{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  const row={id:'one',name:'にしひろ整骨院',region:'銚子市',category:'その他',memo:'',status:'未依頼',revision:1};
  const writes=[];
  const address='千葉県銚子市川口町一丁目2050番地';
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='msearch.gsi.go.jp')return route.fulfill({json:[{properties:{title:address},geometry:{coordinates:[140.85,35.73]}}]});
   if(url.hostname==='photon.komoot.io')return route.fulfill({json:{features:[]}});
   if(url.hostname==='cyberjapandata.gsi.go.jp')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e6eee9"/><path d="M0 80H256M65 0V256M0 208H256M193 0V256" stroke="white" stroke-width="9"/><text x="76" y="110" fill="#456">テスト用背景</text></svg>'});
    if(url.hostname!=='127.0.0.1')return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ja"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="schedule-ui.css"><link rel="stylesheet" href="rakugo-theme.css"><body class="">'});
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
  for(const kind of ['exact','rough']){
   if(!await page.locator('[data-find-flyer]').isVisible())await page.locator('.flyer-card-name').click();
   await page.locator('[data-find-flyer]').click();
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
   await page.screenshot({path:'test-artifacts/link-'+kind+'-390.png'});
   if(kind==='rough'){
    await save.click();
    assert.equal(writes.length,1);
    await form.locator('.flyer-map-canvas').tap({position:{x:100,y:130}});
    await form.locator('.flyer-inline-map p').filter({hasText:'移動しました'}).waitFor();
   }
   await save.click();
   await form.waitFor({state:'detached'});
   const location=writes.at(-1).location;
   assert.equal(location.mapUrl,'https://maps.app.goo.gl/'+kind);
   if(kind==='exact')assert.deepEqual([location.lat,location.lng],[35.731,140.851]);
   else assert(Math.abs(location.lng-140.85)<0.01&&location.lng!==140.85);
  }
  console.log('PASS link preview, failure, direct save and approximate pin adjustment');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
