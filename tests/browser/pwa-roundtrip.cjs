const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createServer}=require('node:http');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright');

const baseline='bac2848714b8d46e635f5628b87d04344389421f';
const prefix='/performance-manager/';
const mime={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',json:'application/json',webmanifest:'application/manifest+json',png:'image/png'};
const meal={state:'planned',name:'模擬食事会',details:''};
const practice={id:'fixture',date:'2099-12-13',title:'師匠稽古',time:'14:00',venue:'模擬会館',notes:'',meal};
const person={id:'fixture',name:'模擬会員',role:'viewer',mealAttendance:true,mealAttendanceRevision:2};
const answer={status:'出席',mealStatus:'未定',comment:''};
const token='local-test-session';
const endpoint='https://script.google.com/macros/s/roundtrip-fixture/exec';

async function main(){
 let candidate=false,loginCount=0,answerReads=0;
 const oldFiles=new Map();
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const file=url.pathname.slice(prefix.length)||'index.html';
  const json=data=>res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data));
  if(!url.pathname.startsWith(prefix)||!/^\w[\w.-]*$/.test(file))return res.writeHead(404).end();
  if(file==='cloud-config.json')return json({enabled:true,provider:'apps-script',endpoint});
  try{
   // A late registration.update() from the preceding page can arrive after
   // candidate changes. Serve worker bytes matching the requested version.
   const current=file==='sw.js'?url.search===new URL(readFileSync('install.js','utf8').match(/\.\/sw\.js\?v=[\w-]+/)[0],url).search:candidate;
   if(!current&&!oldFiles.has(file))oldFiles.set(file,execFileSync('git',['show',baseline+':'+file],{stdio:['ignore','pipe','ignore']}));
   const content=current?readFileSync(file):oldFiles.get(file);
   res.writeHead(200,{'Content-Type':mime[file.split('.').pop()]||'application/octet-stream','Cache-Control':'no-store'}).end(content);
  }catch{res.writeHead(404).end()}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${server.address().port}${prefix}`;
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  // Mock only the GAS call. Playwright network routing also intercepts
  // navigations controlled by the service worker during the version switch.
  await page.exposeFunction('fixtureGas',input=>{
   const reply=value=>({ok:true,...value});
   if(input.action==='login'){loginCount++;return reply({token,member:person})}
   if(input.token!==token)return reply({ok:false,error:'会員ログインが必要です。'});
   switch(input.action){
    case 'session':return reply({member:person});
    case 'roster':return reply({members:[person]});
    case 'usageRecord':return reply({});
    case 'read':return reply({doc:{revision:1,items:input.name==='rehearsals'?[practice]:[]}});
    case 'planAttendanceRead':
     if(input.deepLink)answerReads++;
     return reply({checkedAttendanceSave:1,access:{state:'open'},writable:true,own:answer,meal,present:[],mealPresent:[]});
    default:return reply({ok:false,error:'模擬APIの対象外'});
   }
  });
  await page.addInitScript(endpoint=>{
   const nativeFetch=window.fetch.bind(window);
   window.fetch=async(url,options)=>{
    if(String(url)===endpoint)return Response.json(await window.fixtureGas(JSON.parse(options.body)));
    if(new URL(url,location.href).origin!==location.origin)throw Error('Unexpected external request');
    return nativeFetch(url,options);
   };
  },endpoint);
  const entry=new URL('rehearsals.html?attendance=fixture',origin).href;
  await page.goto(entry);
  const destination=page.locator('.attendance-destination');
  const dialog=page.locator('dialog[open]');
  await dialog.locator('[name=memberName]').fill(person.name);
  await dialog.locator('[name=pin]').fill('1234');
  await dialog.getByRole('button',{name:'ログイン',exact:true}).click();

  const baselineManifest=JSON.parse(execFileSync('git',['show',baseline+':manifest.webmanifest'],{encoding:'utf8'}));
  for(const [step,next] of [false,true,false].entries()){
   candidate=next;
   if(step>0)await page.reload();
   await destination.locator('[data-current=mealStatus]').getByText('自分の回答：未定').waitFor();
   assert(answerReads>=step+1);
   const script=next?readFileSync('install.js','utf8'):oldFiles.get('install.js').toString();
   const worker=new URL(script.match(/\.\/sw\.js\?v=[\w-]+/)[0],origin).href;
   console.log('Checking worker',step,worker);
   await page.waitForFunction(async expected=>{
    const registration=await navigator.serviceWorker.getRegistration();
    return navigator.serviceWorker.controller?.scriptURL===expected&&
     registration?.active?.scriptURL===expected&&registration.active.state==='activated'&&
     !registration.installing&&!registration.waiting;
   },worker);
   const manifestLink=await page.locator('link[rel=manifest]').getAttribute('href');
   const manifest=await (await context.request.get(new URL(manifestLink,origin).href)).json();
   assert.deepEqual(manifest,baselineManifest);
   const urls=await page.evaluate(async()=>Promise.all((await caches.keys()).map(async key=>(await (await caches.open(key)).keys()).map(r=>r.url))));
   for(const url of urls.flat())assert.match(url,/\.(js|css)\?v=[\w.-]+$/);
   assert.equal(await page.evaluate(()=>localStorage.getItem('yuitei.session')),token);
  }
  assert.equal(loginCount,1);
  assert(answerReads>=3);
  console.log('PASS same-origin old → candidate → old app and worker, one login, stored answer, stable manifest and versioned static assets only (simulated GAS)');
 }finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
 }
}
main().catch(error=>{console.error(error);process.exitCode=1});
