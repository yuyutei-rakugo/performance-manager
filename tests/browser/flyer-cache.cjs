// v20261227-rsvp2
// Run with git history available. Keep the pre-#103 worker in control across reloads.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http');
const {execFileSync}=require('node:child_process');
const before='22980d9cc0a403c97dcf9c3975d2173119b90048';
const after='f6c47855b0ed990d6eba8540a4be35f47e3d69a3';
let revision=before;
function source(file){
 return revision?execFileSync('git',['show',revision+':'+file],{encoding:'utf8'}):fs.readFileSync(file,'utf8');
}
function ref(body,file){
 const url=body.match(new RegExp('(?:^|["\x27])(?:\\./)?('+file.replace('.','\\.')+'\\?v=[\\w-]+)'));
 assert(url,file);
 return url[1];
}
const server=http.createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname.slice(1);
 if(path===''){
  const html=source('index.html');
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"img-src 'self' data:; connect-src 'self'" });
  return res.end(`<!DOCTYPE html><html lang="ja"><meta name="viewport" content="width=device-width,initial-scale=1">
   ${['style.css','schedule-ui.css','rakugo-theme.css'].map(file=>'<link rel="stylesheet" href="'+ref(html,file)+'">').join('')}
   <body class="standard-view"><script type="module" src="${ref(html,'app.js')}"></script>`);
 }
 if(!/^(vendor\/leaflet\/)?[\w.-]+\.(js|css)$/.test(path)||!fs.existsSync(path)){
  res.writeHead(404);return res.end();
 }
 let body=source(path);
 // Exercise the actual versioned import chain without logging in or contacting GAS.
 if(path==='cloud.js')body+="\nObject.assign(state,{provider:'apps-script',ready:true,configured:true,user:{uid:'test'},role:'admin'});";
 if(path==='app.js')body=`
  import {cloud} from './${ref(body,'cloud.js')}';
  cloud.flyer=async action=>action==='flyerResolveGoogleLink'
    ?{address:'千葉県銚子市川口町一丁目2050番地の3',name:'セブンイレブン銚子中央町店'}
    :({googleShare:true,locationFields:true,rows:[{id:'one',name:'セブンイレブン銚子中央町店',region:'銚子市',category:'店舗',memo:'',location:{lat:35.734,lng:140.827},status:'依頼済み',revision:1}],categories:['店舗'],sources:[],refused:[],archived:false});
  const flyers=await import('./${ref(body,'flyer-venues.js')}');
  flyers.openFlyerVenues({id:'event',title:'落語会'});`;
 res.writeHead(200,{'Content-Type':path.endsWith('.js')?'text/javascript':'text/css','Cache-Control':path==='sw.js'?'no-cache':'public,max-age=86400'});
 res.end(body);
});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/';
  async function start(){
   const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true});
   page.on('pageerror',e=>console.error(e.message));
   page.setDefaultTimeout(6000);

   await page.goto(url);
   await page.evaluate(async worker=>{
    await navigator.serviceWorker.register(worker);
    await navigator.serviceWorker.ready;
   },ref(source('install.js'),'sw.js'));
   await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
   await page.reload();
   await page.locator('[data-focus-pin]').waitFor({state:'attached'});
   return page;
  }
  let page=await start();
  let card=page.locator('[data-pin-details]');
  async function open(){
   await page.reload();
   await page.locator('[data-focus-pin]').waitFor({state:'attached'});
   await page.locator('[data-open-map]').click();
   await page.locator('.flyer-map-canvas.leaflet-container canvas').waitFor();
   await page.locator('.flyer-pin-keys button').evaluate(el=>el.click());
   await card.waitFor();
  }
  await open();
  const cached=()=>page.evaluate(async()=> (await Promise.all((await caches.keys()).map(async k=>(await (await caches.open(k)).keys()).map(r=>r.url)))).flat());
  let old=await cached();
  const files=['app.js','cloud.js','flyer-venues.js','flyer-map.js','rakugo-theme.css'];
  for(const file of files)assert(old.some(u=>u.includes('/'+file+'?v=')),file);
  revision=after;
  await open();
  assert.equal(await card.locator('[data-quick-status]').count(),0);
  console.log('PASS reproduced missing buttons with cached pre-103 modules');
  // A different device cached the list but has not requested the lazy map yet.
  await page.close();
  revision=before;
  page=await start();
  card=page.locator('[data-pin-details]');
  assert(!(await cached()).some(u=>u.includes('/flyer-map.js?')));
  revision=after;
  const session=await page.context().newCDPSession(page);
  await session.send('Debugger.enable');
  const caught=[];
  session.on('Debugger.paused',async event=>{
   caught.push(event.data?.description);
   await session.send('Debugger.resume');
  });
  await session.send('Debugger.setPauseOnExceptions',{state:'all'});
  await page.reload();
  await page.locator('[data-focus-pin]').waitFor({state:'attached'});
  await page.locator('[data-open-map]').click();
  await page.getByText(/地図を読み込めませんでした/).waitFor();
  old=await cached();
  for(const file of files)assert(old.some(u=>u.includes('/'+file+'?v=')),file);
  assert.equal(await page.locator('[data-open-map]').innerText(),'一覧に戻る');
  assert.match(caught.join(' '),/actions\.canMapStatus is not a function/);
  console.log('PASS mixed modules:',caught.find(e=>e?.includes('canMapStatus')).split('\n')[0]);
  await session.detach();
  if(process.env.FLYER_CACHE_FIX) {
   revision=process.env.FLYER_CACHE_FIX;
   await open();
   assert.equal(await card.locator('[data-quick-status]:visible').count(),4);
   assert.equal(await card.locator('textarea').count(),0);
   const fixed=await cached();
   for(const file of files){
    assert(old.some(u=>u.includes('/'+file+'?v=')&&fixed.includes(u)));
    assert(fixed.some(u=>u.includes('/'+file+'?v=')&&!old.includes(u)));
   }
   assert.equal(await card.locator('[aria-pressed=true]').textContent(),'依頼済み');
   fs.mkdirSync('test-artifacts',{recursive:true});
   await card.evaluate(el=>el.scrollIntoView({block:'center'}));
   await page.screenshot({path:'test-artifacts/cache-fix-390.png'});
   console.log('PASS version-only update: map canvas, pin and 4 status buttons');
  }
  revision=null;
  await open();
  const current=await cached();
  for(const file of files){
   assert(old.some(u=>u.includes('/'+file+'?v=')&&current.includes(u)));
   assert(current.some(u=>u.includes('/'+file+'?v=')&&!old.includes(u)));
  }
  assert.equal(await card.locator('[data-quick-status]:visible').count(),4);
  await card.locator('textarea').waitFor();
  console.log('PASS new UI with old worker and old cache entries still present');
  await page.close();
  revision='1ba6857996ed894b601bcdbbac5218a1dc313449'; // #106
  page=await start();
  async function preview(){
   await page.evaluate(()=>{
    document.body.classList.remove('standard-view');
    window.dispatchEvent(new Event('notebook-mode'));
    const remote=window.fetch;
    window.fetch=(url,...args)=>{
     if(String(url).startsWith('https://msearch.gsi.go.jp/'))return Promise.resolve(Response.json([
      {properties:{title:'千葉県銚子市川口町一丁目2050番地'},geometry:{coordinates:[140.85,35.73]}}
     ]));
     if(String(url).startsWith('https://photon.komoot.io/'))return Promise.resolve(Response.json({features:[]}));
     return remote(url,...args);
    };
   });
   await page.locator('[data-find-flyer]').evaluate(el=>el.click());
   await page.locator('.link-assist').click();
   await page.locator('[name=mapUrl]').fill('https://maps.app.goo.gl/rough');
   await page.locator('.flyer-confirmation .flyer-adjust-pin').waitFor();
  }
  await preview();
  const previous=await cached();
  revision=null;
  await page.reload();
  await preview();
  await page.getByRole('button',{name:'保存する'}).waitFor();
  await page.locator('.pin-caution').waitFor();
  const refreshed=await cached();
  for(const file of [...files,'flyer-place-picker.js']){
   assert(previous.some(u=>u.includes('/'+file+'?v=')&&refreshed.includes(u)),file);
   assert(refreshed.some(u=>u.includes('/'+file+'?v=')&&!previous.includes(u)),file);
  }
  console.log('PASS approximate save action with #106 worker and cache still present');
 }finally{await browser.close();server.close()}
})();
