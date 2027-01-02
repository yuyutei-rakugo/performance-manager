const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(12000);page.on('pageerror',console.error);
  await page.route('**/cloud.js*',route=>route.fulfill({contentType:'text/javascript',body:'export const cloud=window.fixture??={state:{}}'}));
  await page.route('http://127.0.0.1:8151/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8><link rel=stylesheet href=style.css><link rel=stylesheet href=rakugo-theme.css><body><script type=module src=app.js?v=test></script>'}));
  await page.route('**/flyer-candidates.json*',route=>route.fulfill({json:[]}));
  await page.route('**/app.js*',route=>route.fulfill({contentType:'text/javascript',body:`
   import {cloud} from './cloud.js'+VERSION;
   import {openFlyerVenues} from './flyer-venues.js'+VERSION;
   Object.assign(cloud.state,{provider:'apps-script',user:{uid:'test'},role:'editor'});
   cloud.can=()=>true;
   cloud.onState=()=>()=>{};
   const rows=Array.from({length:95},(_,i)=>({id:String(i),revision:1,name:'中央公民館 '+(i+1),region:'銚子市',category:'公共施設',status:'未依頼',memo:''}));
   rows[1].location={lat:35.8,lng:140.7};
   rows[2].location={lat:35.7,lng:140.7};
   window.writes=0;
   cloud.flyer=async(action,body)=>{
    if(action==='flyerMapStatus'){writes++;Object.assign(rows[body.row.id],{status:body.status,revision:body.row.revision+1})}
    if(action==='flyerSave'){writes++;Object.assign(rows[body.id],body.entry,{revision:body.revision+1})}
    if(action==='flyerHide')rows.splice(Number(body.id),1);
    return structuredClone({rows,previousPostedKeys:[JSON.stringify(['銚子市','中央公民館2'])],googleShare:true,locationFields:true,categories:['公共施設'],sources:[],refused:[]});
   };
   openFlyerVenues({id:'demo',title:'模擬公演'});
  `.replaceAll(".js'+VERSION",".js"+new URL(route.request().url()).search+"'")}));
  await page.goto('http://127.0.0.1:8151/');
  const name=page.locator('.flyer-card-name').first();
  await page.getByText("明細",{exact:true}).click();
  await name.waitFor();
  assert.equal(await page.locator('.flyer-item').count(),95);
  assert.equal(await page.locator('.flyer-quick:visible').count(),0);
  await name.evaluate(el=>el.scrollIntoView());
  const shot=name=>page.screenshot({path:'test-artifacts/'+name+'.png'});
  await shot('flyers');
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({latitude:35.71,longitude:140.7});
  await page.getByText('現在地から近い順').click();
  await page.getByText('近い順を解除').waitFor();
  assert.equal(await name.textContent(),'中央公民館 3');
  await page.getByText('近い順を解除').evaluate(el=>el.scrollIntoView({block:'start'}));
  await shot('near');
  await page.getByText('近い順を解除').click();
  await page.getByText('前回掲示してくれた所').click();
  assert.deepEqual(await page.locator('.flyer-card-name').allTextContents(),['中央公民館 2']);
  await page.getByText('前回掲示してくれた所').click();
  await name.click();
  await page.locator('[data-quick-status]:visible').nth(2).click();
  assert.equal(await page.evaluate(()=>writes),0);
  await page.getByText('「掲示済み」で保存').click();
  await page.locator('.flyer-undo').waitFor();
  await shot('undo');
  await page.locator('.flyer-undo').click();
  await page.waitForFunction(()=>writes===2);
  assert.equal(await page.locator('.flyer-badge').first().innerText(),'未依頼');
  page.once('dialog',d=>d.dismiss());
  await page.getByText('この公演で非表示にする').first().click();
  assert.equal(await page.locator('.flyer-item').count(),95);
  page.once('dialog',d=>d.accept());
  await page.getByText('この公演で非表示にする').first().click();
  await page.waitForFunction(()=>document.querySelectorAll('.flyer-item').length===94);
  await page.locator('[data-add]').first().click();
  assert.deepEqual(await page.locator('.flyer-editor .primary:visible').allTextContents(),['登録する']);
  await shot('register');
 }finally{await browser.close()}
})();
