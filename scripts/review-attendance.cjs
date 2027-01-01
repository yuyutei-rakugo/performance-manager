// v20261227-rsvp4
// Run against a local static server. All sessions, Drive data and notification results are fixtures.
const assert = require('node:assert/strict');
const {createHmac, randomUUID} = require('node:crypto');
const {mkdirSync, readFileSync, writeFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {chromium, webkit} = require('playwright');

const root = path.resolve(__dirname, '..');
const base = new URL(process.env.AUDIT_URL || 'http://127.0.0.1:8151/');
assert.equal(base.hostname, '127.0.0.1');
const out = path.resolve(process.env.ATTENDANCE_REVIEW_OUT || 'test-artifacts/attendance-review');
mkdirSync(out, {recursive: true});
const endpoint = 'https://script.google.com/macros/s/attendance-review-fixture/exec';
const version = file => ['rehearsals.html','rehearsals.js'].map(name=>readFileSync(path.join(root,name),'utf8')).join(' ').match(new RegExp(file.replace('.', '\\.') + '\\?v=[\\w-]+'))[0];
const members = Array.from({length: 9}, (_, i) => ({
 id: 'fixture-' + i, name: '模擬会員' + (i + 1), active: true, epoch: 1, role: ['admin', 'editor'][i] || 'viewer',
}));
const plan = {
 id:'fixture-plan', date:'2099-01-20', title:'稽古（確認用）', time:'14:00', venue:'模擬会館', notes:'',
 meal:{state:'planned',name:'食事会',details:'17:30頃から・会費2,000円程度'},
};
const answers = ['出席', '欠席', '未定', '未回答'];
function fixture(years) {
 const plans = [plan, ...Array.from({length: 12 * years - 1}, (_, i) => ({
  ...plan, id:'past-' + i, date:new Date(Date.UTC(2026 - years, i, 20)).toISOString().slice(0, 10),
  archivedAt:'2026-11-01T00:00:00.000Z', attendanceRoster:members.map(({id,name})=>({id,name})),
 }))];
 const attendance = Object.fromEntries(plans.map(item=>[item.id,Object.fromEntries(members.map((member,i)=>[
  member.id, {stageName:member.name,status:answers[i%4],mealStatus:answers[(i+2)%4],comment:i===0?'到着が遅れます。':'',
   changes:Array.from({length:2},(_, j)=>({id:item.id+'-'+i+'-'+j, field:'status', before:j?'未定':'出席',
    after:j?'欠席':'未定',at:'2026-10-01T00:00:00.000Z',proxy:false,confirmed:j===0}))},
 ]))]));
 return {version:1,members,shared:{rehearsals:{revision:1,items:plans}},attendance};
}
function mockBackend(data) {
 let stored = JSON.stringify(data);
 const counters = {reads:0,writes:0};
 const props = new Map([['DB_FILE_ID','local'],['AUTH_SECRET','only-in-memory'],['DATA_BACKUP_DAY','2026-12-07']]);
 const sandbox = {
  PropertiesService:{getScriptProperties:()=>({getProperty:key=>props.get(key)??null})},
  LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
  Utilities:{getUuid:randomUUID,formatDate:()=> '2026-12-07',newBlob:text=>text,
   base64EncodeWebSafe:bytes=>Buffer.from(bytes).toString('base64url'),
   computeHmacSha256Signature:(value,key)=>createHmac('sha256',key).update(value).digest()},
  UrlFetchApp:{fetch(){counters.reads++;return {getResponseCode:()=>200,getContentText:()=>stored}}},
  ScriptApp:{getOAuthToken:()=> 'fixture'},
  Drive:{Files:{update(_meta,_id,blob){counters.writes++;stored=blob}}},
  ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>text})},
 };
 const context = vm.createContext(sandbox);
 for(const file of ['Code.gs','Attendance.gs'])vm.runInContext(readFileSync(path.join(root,'google-backend',file),'utf8'),context);
 for(const member of members){
  props.set('SESSION_'+sandbox.digest_(member.id),JSON.stringify({id:member.id,epoch:1,expires:Date.now()+3600000}));
 }
 function request(action, fields={}, role='admin'){
  const token = members.find(member=>member.role===role).id;
  const result = JSON.parse(sandbox.doPost({postData:{contents:JSON.stringify({id:plan.id,type:'rehearsal',...fields,action,token})}}));
  assert(result.ok,result.error);
  return result;
 }
 return {request,counters};
}
async function mockPage(browser,width){
 const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block',locale:'ja-JP'});
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 await page.addInitScript(()=>localStorage.setItem('yuitei.session','fixture'));
 await page.route('**/cloud-config.json',r=>r.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
 return {context,page,errors};
}
const harnessPath='__attendance-review';
async function harness(page, current){
 const {state='planned',name='食事会',details=plan.meal.details}=current;
 const attrs=JSON.stringify({state,name,details}).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
 await page.route(new URL(harnessPath,base).href,r=>r.fulfill({contentType:'text/html',body:
  `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <link rel="stylesheet" href="style.css"><link rel="stylesheet" href="${version('rakugo-theme.css')}">
  <main class="wrap"><h2>稽古（確認用）</h2><notebook-attendance data-type="rehearsal" data-id="fixture-plan" data-date="2099-01-20" data-meal="${attrs}"></notebook-attendance></main>
  <script type="module">
   import {startCloud} from './${version('cloud.js')}';
   await startCloud();
   await import('./${version('meal-attendance.js')}');
  </script></html>`}));
 await page.goto(new URL(harnessPath,base).href);
 const card=page.locator('notebook-attendance');
 await card.locator('[data-field]').first().waitFor();
 return card;
}
function reply(route,result){
 return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...result}});
}
function session(role){
 const {id,name}=members.find(member=>member.role===role);
 return {member:{id,name,role,active:true,mealAttendance:true,mealAttendanceRevision:2}};
}
async function capture(browser,width,role,engine){
 const {context,page,errors}=await mockPage(browser,width);
 const available=mockBackend(fixture(1));
 let roleReport=available.request('planAttendanceRead',{},role);
 delete roleReport.meal; // The visual fixture selects the initial meal state for each screenshot.
 let own={status:'未回答',mealStatus:'未回答',comment:''};
 let fail=false,proxyGate,releaseProxy;
 let card;
 const result={target:3,accepted:1,acceptedDevices:1,unregistered:['模擬会員4'],failed:['模擬会員5'],unknown:[],partial:[],skipped:0,at:'2026-12-07T00:00:00Z'};
 const button=(field,value)=>card.locator(`[data-field="${field}"][value="${value}"]`);

 const checkComments=async()=>{
  const first=card.locator('[data-breakdown=status]');
  const second=card.locator('[data-breakdown=mealStatus]');
  for(const section of [first,second])await section.locator(':scope > summary').click();
  assert.equal(await first.locator('p.memo').filter({hasText:'模擬会員1：到着が遅れます。'}).count(),1);
  assert.equal(await second.locator('p.memo').count(),0);
  assert.equal(await card.locator('p.memo').filter({hasText:'到着が遅れます。'}).count(),1);
 };
 const shot=async(name)=>{
  await page.evaluate(()=>document.fonts.ready);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflows');
  if(engine==='chromium')await card.screenshot({path:path.join(out,`${width}-${name}.png`),animations:'disabled'});
 };
 await page.route(endpoint,async route=>{
  const req=route.request().postDataJSON();
  switch(req.action){
   case 'session':return reply(route,session(role));
   case 'usageRecord':return reply(route,{});
   case 'planAttendanceRead':return reply(route,{...roleReport,own});
   case 'planAttendanceSaveChecked':
    if(req.memberId&&proxyGate)await proxyGate;
    if(fail){fail=false;return reply(route,{ok:false,error:'模擬通信エラー'})}
    if(req.memberId)roleReport=available.request(req.action,req,role);
    else for(const key of ['status','mealStatus','comment'])if(req[key]!==undefined)own[key]=req[key];
    return reply(route,{...roleReport,own});
   case 'planAttendanceConfirm':
    roleReport=available.request(req.action,req,role);
    return reply(route,{...roleReport,own});
   case 'planAttendancePreview':return reply(route,{target:3,ticket:'fixture-ticket',counts:{unanswered:3,undecided:2,mealUnanswered:4,mealUndecided:2}});
   case 'planAttendanceRemind':return reply(route,result);
   default:throw Error('Unexpected endpoint action: '+req.action);
  }
 });
 try{
  if(role==='viewer'){
   assert(roleReport.people.length);
   assert.doesNotMatch(JSON.stringify(roleReport),/"changes":/);
   assert.equal(roleReport.people[0].comment,'到着が遅れます。');
   for(const [state,name] of [['none','01-no-meal'],['considering','02-considering'],['cancelled','09-cancelled']]){
    card=await harness(page,{state});
    assert.equal(await card.locator('[data-field="mealStatus"]').count(),0);
    await shot(name);
    await page.unroute(new URL(harnessPath,base).href);
   }
   card=await harness(page,{});
   assert.equal(await card.locator('[data-manage]').count(),0);
   assert.equal(await card.locator('[aria-pressed=true]').count(),0);
   assert.equal(await card.locator('[data-submit]').count(),0);
   assert.equal(await card.locator('details.attendance-count').count(),2);
   assert.deepEqual(await card.locator('[data-totals]').allTextContents(),[
    '出席3人・欠席2人・未定2人・未回答2人','出席2人・欠席2人・未定3人・未回答2人'
   ]);
   const lowerGroup=card.locator('[data-field=mealStatus]');
   assert(await lowerGroup.evaluateAll(buttons=>buttons.every(b=>b.getBoundingClientRect().top===buttons[0].getBoundingClientRect().top&&b.getBoundingClientRect().height>=44)));
   await shot('03-planned-unanswered');
   await button('status','出席').click();
   await button('mealStatus','未定').click();
   await card.getByText('自分の回答：未定',{exact:true}).waitFor();
   const checkColor=async(field,value,color)=>page.waitForFunction(([selector,expected])=>{
    const button=document.querySelector(selector);
    const style=getComputedStyle(button);
    return style.backgroundColor===expected&&style.borderColor===style.color&&
     getComputedStyle(button,'::before').content.includes('✓');
   },
    [`[data-field="${field}"][value="${value}"]`,color],{timeout:2000});
   await checkColor('status','出席','rgb(237, 247, 241)');
   await checkColor('mealStatus','未定','rgb(255, 246, 223)');
   await shot('06-automatic');

   await card.getByText('自分の回答：未定',{exact:true}).waitFor();
   await shot('04-present-meal-undecided');
   await button('status','欠席').click();
   await checkColor('status','欠席','rgb(255, 241, 240)');
   await card.getByText('自分の回答：欠席',{exact:true}).waitFor();
   fail=true;
   await button('mealStatus','出席').click();


   await card.getByText(/模擬通信エラー/).waitFor();
   await shot('08-save-failure');
   await button('mealStatus','出席').click();
   await card.getByText('自分の回答：欠席',{exact:true}).waitFor();
   await shot('05-absent-meal-present');
   await card.locator('textarea').fill('少し遅れて到着予定です。');
   await card.locator('textarea').blur();
   await card.getByText(/保存しました /).waitFor();

   await shot('07-saved');
   const breakdown=card.locator('[data-breakdown=status]');
   assert(!await breakdown.evaluate(el=>el.open));
   await checkComments();
   await shot('10-counts');
  }else{
   card=await harness(page,{});
   const manage=card.locator('[data-manage]');
   assert.doesNotMatch(await manage.locator(':scope > summary').textContent(),/回答変更/);
   await manage.locator(':scope > summary').click();
   assert.equal(await manage.locator('[data-totals]').count(),0);
   assert.equal(await card.locator('[data-breakdown] p:not(.memo)').count(),8);
   await checkComments();
   await shot('11-management');
   const history=manage.locator('summary').getByText('回答変更あり：9人',{exact:true});
   await history.click();
   await manage.locator('li').first().waitFor();
   await shot('12-history');
   await manage.locator('[data-confirm]').click();
   await manage.locator('[data-history]').waitFor({state:'detached'});
   assert(roleReport.people.every(member=>member.changes.every(change=>change.confirmed)));

   await manage.locator('select[name=memberId]').selectOption('fixture-2');
   await manage.locator('select[name=status]').selectOption('出席');
   assert(await page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))));
   page.once('dialog',dialog=>dialog.dismiss());
   assert(await page.evaluate(()=>!window.dispatchEvent(new CustomEvent('attendance-before-logout',{cancelable:true,detail:{}}))));
   assert.equal(await manage.locator('select[name=status]').inputValue(),'出席');

   if(engine==='chromium')await manage.locator('form').screenshot({path:path.join(out,`${width}-13-proxy.png`)});
   const proxy=manage.getByRole('button',{name:'代理回答を保存する'});
   proxyGate=new Promise(resolve=>{releaseProxy=resolve});fail=true;
   await proxy.click();
   assert(await manage.locator('select[name=status]').isDisabled());
   assert(await page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))));
   assert(await page.evaluate(()=>!window.dispatchEvent(new CustomEvent('attendance-before-logout',{cancelable:true,detail:{}}))));
   releaseProxy();proxyGate=null;
   await card.getByText('模擬通信エラー',{exact:true}).waitFor();
   assert.equal(await manage.locator('select[name=status]').inputValue(),'出席');
   await proxy.click();
   await manage.getByText('回答変更あり：1人',{exact:true}).waitFor();
   assert(roleReport.people.find(member=>member.id==='fixture-2').changes.at(-1).proxy);
   await manage.getByText('出欠の回答をお願いする',{exact:true}).click();
   await manage.getByText('通知対象：3人',{exact:true}).waitFor();
   await shot('14-notification-target');
   await manage.getByRole('button',{name:'通知を送る'}).click();
   await manage.getByText(/受付成功 1人/).waitFor();
   await shot('15-notification-result');
   if(engine==='chromium-editor'){
    delete roleReport.meal;
    for(const state of ['none','considering','cancelled']){
     await page.unroute(new URL(harnessPath,base).href);
     card=await harness(page,{state});
     await card.locator('[data-manage]>summary').click();
     await card.locator('[data-manage] [data-refresh-attendance]').waitFor();
     assert.equal(await card.locator('[data-totals=mealStatus],th,td').count(),0);
     assert(await card.getByText(/過去：出席/).count()>0);
    }
   }
  }
  assert.deepEqual(errors,[]);
 }finally{await context.close()}
}
function median(values){
 return +[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)].toFixed(3);
}
async function measure(browser,years,concentrated=false){
 const data=fixture(years);
 if(concentrated){
  const row=data.attendance[plan.id][members[0].id];
  const change=row.changes[0];
  row.changes=Array.from({length:1000},(_,i)=>({...change,id:'concentrated-'+i}));
  row.comment='長'.repeat(500);
 }
 const backend=mockBackend(data);
 const read=[],save=[];
 const request=(action,fields)=>backend.request(action,fields);
 for(let i=0;i<12;i++){
  let start=performance.now();
  request('planAttendanceRead');
  if(i>=3)read.push(performance.now()-start);
  start=performance.now();
  request('planAttendanceSave',{comment:'模擬測定 '+i});
  if(i>=3)save.push(performance.now()-start);
 }
 assert.deepEqual(backend.counters,{reads:24,writes:12});
 const {context,page,errors}=await mockPage(browser,390);
 const calls={};
 await page.route(endpoint,route=>{
  const {action}=route.request().postDataJSON();
  calls[action]=(calls[action]||0)+1;
  if(action==='session')return reply(route,session('admin'));
  if(action==='usageRecord')return reply(route,{});
  return reply(route,request(action));
 });
 try{
  const initial=[],management=[],history=[];
  let firstRenderNodes;
  for(let i=0;i<12;i++){
   const start=performance.now();
   const card=await harness(page,{});
   if(i>=3)initial.push(performance.now()-start);
   const metrics=await card.evaluate(async card=>{
    const manage=card.querySelector('[data-manage]');
    const hiddenHistoryRows=manage.querySelectorAll('li').length;
    async function open(details){
     const start=performance.now();
     await new Promise(resolve=>{
      details.addEventListener('toggle',resolve,{once:true});
      details.querySelector(':scope > summary').click();
     });
     if(!details.open)throw Error('Details did not open');
     void details.offsetHeight;
     return performance.now()-start;
    }
    const management=await open(manage);
    const history=await open(manage.querySelector('div > details'));
    return {management,history,hiddenHistoryRows};
   });
   firstRenderNodes=metrics.hiddenHistoryRows;
   if(i>=3){management.push(metrics.management);history.push(metrics.history)}
   await page.unroute(new URL(harnessPath,base).href);
  }
  assert.equal(calls.planAttendanceRead,12);
  assert.equal(Object.keys(calls).filter(action=>action.startsWith('planAttendance')).length,1);
  assert.deepEqual(errors,[]);
  const json=JSON.stringify(data);
  return {years,concentrated,plans:12*years,changes:216*years+(concentrated?998:0),initialCardMs:median(initial),firstRenderNodes,characters:json.length,bytes:Buffer.byteLength(json),
   adminReadMs:median(read),adminSaveMs:median(save),managementOpenMs:median(management),historyOpenMs:median(history),
   browserRequests:calls,driveReadPerRead:1,driveReadPerSave:1,driveWritePerSave:1};
 }finally{await context.close()}
}
async function capacity(browser){
 const data=fixture(1),key='capacity-fixture';
 data.shared.history={revision:1,items:[{id:key,date:'2026-10-01',note:''}]};
 const original=JSON.stringify(data).length;
 const {page,context}=await mockPage(browser,390);
 let chars=1199999;
 await page.route(endpoint,route=>{
  const {action}=route.request().postDataJSON();
  if(action==='session')return reply(route,session('admin'));
  if(action==='usageRecord')return reply(route,{});
  if(action==='usageReport')return reply(route,{total:9,used7:4,used30:7,rows:members.map(row=>({name:row.name,count7:2,count30:4,days30:2,last:null}))});
  if(action==='backupList'){
   data.shared.history.items[0].note='a'.repeat(chars-original);
   const response=mockBackend(data).request(action);
   assert.equal(response.capacity.used,chars);
   return reply(route,response);
  }
  if(action==='members')return reply(route,{members});
  return reply(route,{doc:{items:[],revision:1}});
 });
 try{
  await page.goto(new URL('admin.html',base).href);

  const backup=page.locator('#backup-panel');
  await backup.waitFor();
  assert.equal(await backup.locator('#backup-list').isVisible(),false);
  await page.screenshot({path:path.join(out,'admin-data-390.png')});
  await backup.getByText(/バックアップ・復元.*使用率.*最終/).click();
  await page.locator('#backup-list').click();
  const status=page.locator('#backup-status');
  await status.getByText(/1,199,999/).waitFor();
  assert(!/上限に近づいて/.test(await status.textContent()));
  chars=1200000;
  await page.locator('#backup-list').click();
  await status.getByText(/上限に近づいて/).waitFor();
  await page.getByRole('button',{name:'設定',exact:true}).click();
  const report=page.locator('#usage-report');
  await report.getByText('利用状況',{exact:true}).click();
  await report.getByText('44％',{exact:false}).waitFor();
  assert.equal(await report.getByText(members[0].name,{exact:true}).isVisible(),false);
  await page.locator('dialog[open]').screenshot({path:path.join(out,'admin-usage-390.png')});
  await report.getByText('会員別の利用回数・最終利用',{exact:true}).click();
  await report.getByText(members[0].name,{exact:true}).waitFor();
 }finally{await context.close()}
}
async function navigation(browser){
 const data=fixture(1);
 const event={...plan,id:'event-nav',title:'模擬公演',performers:[],checklist:[{label:'準備',done:false}],memo:''};
 data.shared.events={revision:1,items:[event]};
 data.shared.rehearsals.items.push({...plan,id:'rehearsal-nav',title:'模擬稽古',date:'2099-02-20'});
 const backend=mockBackend(data);
 const samples={startup:[],events:[],rehearsals:[],tab:[]},counts={};
 for(let i=0;i<7;i++){
  const {context,page,errors}=await mockPage(browser,390);
  const calls=[];
  try{
   await page.route(endpoint,route=>{
    const {action,...fields}=route.request().postDataJSON();
    calls.push(action+(fields.name?':'+fields.name:''));
    if(action==='session')return reply(route,session('viewer'));
    if(action==='usageRecord')return reply(route,{});
    if(action==='read'||action==='planAttendanceRead'||action==='roster')return reply(route,backend.request(action,fields,'viewer'));
    return reply(route,{ok:false,error:'模擬環境では未対応'});
   });
   let start=performance.now();
   await page.goto(base.href,{waitUntil:'domcontentloaded'});
   if(i>=2)samples.startup.push(performance.now()-start);
   await page.locator('main .event-card').getByText(event.title,{exact:true}).first().waitFor();
   if(i>=2)samples.events.push(performance.now()-start);
   await page.waitForLoadState('networkidle');
   counts.events=[...calls];calls.length=0;
   start=performance.now();
   await page.locator('#calendar-tab').click({noWaitAfter:true});
   await page.locator('#rehearsals').getByText('模擬稽古',{exact:true}).waitFor();
   if(i>=2)samples.tab.push(performance.now()-start);
   await page.waitForLoadState('networkidle');
   counts.tab=[...calls];calls.length=0;
   await page.evaluate(()=>sessionStorage.clear());
   start=performance.now();
   await page.goto(new URL('rehearsals.html',base).href,{waitUntil:'domcontentloaded'});
   await page.locator('#rehearsals').getByText('模擬稽古',{exact:true}).waitFor();
   if(i>=2)samples.rehearsals.push(performance.now()-start);
   await page.waitForLoadState('networkidle');
   counts.rehearsals=[...calls];
   assert.deepEqual(errors,[]);
  }finally{await context.close()}
 }
 const result={ms:Object.fromEntries(Object.entries(samples).map(([key,values])=>[key,median(values)])),calls:counts};
 writeFileSync(path.join(out,'navigation.json'),JSON.stringify(result,null,2)+'\n');
 console.log(result);
}
async function main(){
 const engine=process.env.REVIEW_ENGINE||'chromium';
 const browser=await (engine==='webkit'?webkit:chromium).launch(engine==='webkit'?{}:{executablePath:process.env.CHROMIUM_PATH});
 try{
  if(process.env.AUDIT_NAVIGATION_ONLY){await navigation(browser);return}
  if(!process.env.AUDIT_MEASURE_ONLY){
   for(const width of [320,390])for(const role of ['viewer','admin'])await capture(browser,width,role,engine);
   console.log(`PASS ${engine}: 15 attendance states at both 320px and 390px`);
  }
  if(engine==='chromium'){
   if(!process.env.AUDIT_MEASURE_ONLY)await capture(browser,320,'editor','chromium-editor');
   await capacity(browser);
   console.log('PASS administrator summary, member details and 80% backup capacity threshold');
   if(process.env.AUDIT_UI_ONLY)return;
   const results=[];
   for(const years of [1,3,5])results.push(await measure(browser,years));
   results.push(await measure(browser,1,true));
   console.log('PASS editor proxy, exact confirmation and viewer API isolation');
   writeFileSync(path.join(out,'benchmark.json'),JSON.stringify(results,null,2)+'\n');
   console.table(results.map(({browserRequests,...row})=>row));
  }
 }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
