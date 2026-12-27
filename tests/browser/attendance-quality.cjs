// v20261229-detail1
const assert=require('node:assert/strict');
const {chromium}=require('playwright');

const base=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(base.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/quality-fixture/exec';
const meal={state:'planned',name:'模擬食事会',details:'試験用'};
const practice={id:'quality-practice',date:'2099-12-13',title:'通常稽古',time:'14:00',venue:'模擬会館',notes:'',meal};
const event={...practice,id:'quality-event',title:'模擬公演',meal:{...meal,state:'none'},performers:[],checklist:[{label:'準備',done:false}],memo:''};
const member={id:'viewer',name:'模擬会員',status:'未回答',mealStatus:'出席',comment:'',changes:[]};
const other={id:'editor',name:'模擬編集者',status:'未回答',mealStatus:'未回答',comment:'',changes:[]};

async function captureSummary(browser){
 for(const version of ['before','review-before','after']){
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.clock.setFixedTime(new Date('2026-12-19T03:00:00Z'));
  if(version!=='after'){
   // Keep the original main comparison and the pre-review version of PR #99.
   const revision=version==='before'?'469e4ed36a3be088c172fe93ac5736db196f6a44':'451dd8b9922f4394108ea636bdb9875308489c5c';
   const {execFileSync}=require('node:child_process');
   await page.route(/\/(app|rehearsals|member-home|meal-attendance|rakugo-theme)\.(js|css)\?/,route=>{
     const file=new URL(route.request().url()).pathname.split('/').pop();
     return route.fulfill({contentType:file.endsWith('.css')?'text/css':'text/javascript',body:execFileSync('git',['show',revision+':'+file])});
    });
  }
  const endpoint='https://script.google.com/macros/s/demo/exec';
  const today='2026-12-19';
  const party={state:'planned',name:'打ち上げ',details:'終演後、会館前に集合'};
  const practice={id:'practice',title:'自主稽古',date:today,time:'14:00',venue:'中央会館',notes:'',meal:{state:'none',name:'食事会',details:''}};
  const event={...practice,id:'mock-event',title:'結友亭 落語会',date:'2027-01-10',performers:[],memo:'',meal:party,checklist:[{label:'会場予約',done:true},{label:'チラシ',excluded:true,done:false}]};
  const people=['春風','若葉','小鈴','青空','朝顔','千鳥','紅葉','白雪','小春'].map((name,i)=>({id:'m'+i,name,status:i===8?'欠席':'出席',mealStatus:i===8?'未回答':i===7?'欠席':'出席',changes:i?[]:[{field:'mealStatus',before:'未定',after:'出席',at:Date.now()}],comment:''}));
  const reads=[];
  await page.addInitScript(()=>localStorage.setItem('yuitei.session','fixture'));
  await page.route('**/cloud-config.json',r=>r.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
  await page.route(endpoint,r=>{
   const q=r.request().postDataJSON();
   const send=data=>r.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
   if(q.action==='session')return send({member:{id:'m0',name:'春風',role:'admin',mealAttendance:true,mealAttendanceRevision:2}});
   if(q.action==='read')return send({doc:{revision:1,items:q.name==='events'?[event]:q.name==='rehearsals'?[practice,...[1,2,3].map(i=>({...practice,id:'more'+i,date:'2027-01-0'+i}))]:[]}});
   if(q.action==='planAttendanceRead'){
    reads.push(q.id);
    const rows=q.type==='event'?people:people.map(p=>({...p,mealStatus:'未回答',changes:[]}));
    return send({people:rows,own:rows[0],checkedAttendanceSave:1,meal:q.type==='event'?party:practice.meal,present:rows.slice(0,8).map(p=>p.name),mealPresent:rows.slice(0,7).map(p=>p.name)})}
   return send({members:[],previous:null});
  });
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  async function shot(name,loc){
   if(loc)await loc.evaluate(e=>e.scrollIntoView({block:'center'}));
   await page.waitForTimeout(350);
   await page.screenshot({path:'test-artifacts/summary-first/'+version+name+'.png'});
  }
  async function checkSummary(row,name){
   if(version==='before')return;
   for(const [width,zoom] of [[390,100],[320,100],[390,200],[320,200]]){
    await page.setViewportSize({width,height:844});
    await page.evaluate(zoom=>document.documentElement.style.fontSize=zoom===100?'':'200%',zoom);
    await row.evaluate(el=>el.scrollIntoView({block:'center'}));
    const metrics=await row.evaluate(el=>{
     const size=node=>parseFloat(getComputedStyle(node).fontSize);
     const rect=el.getBoundingClientRect();
     return {height:rect.height,root:size(document.documentElement),counts:size(el.querySelector('[data-totals]')),
      action:size(el.querySelector('strong')),fits:rect.left>=0&&rect.right<=innerWidth&&el.scrollWidth<=el.clientWidth+1};
    });
    console.log(version,name,width,zoom,metrics);
    if(version==='after'){
     assert(metrics.height>=44);
     assert(metrics.counts>=metrics.root*.95&&metrics.action>=metrics.root*.95);
     assert(metrics.fits);
    }
    if(width===320||zoom===200)await shot('-'+name+'-'+width+'-'+zoom,row);
   }
   await page.evaluate(()=>document.documentElement.style.fontSize='');
   await page.setViewportSize({width:390,height:844});
  }
  for(const rehearsal of [false,true]){
   const n=rehearsal?4:1;
   await page.goto(new URL(rehearsal?'rehearsals.html':'',base).href);

   const card=page.locator(rehearsal?'.member-home':'.featured-performance').first();
   await card.locator('[data-totals]').first().waitFor();
   await shot(n,card);
   if(!rehearsal)await checkSummary(card.locator('details.attendance-count > summary').first(),'event-card');
   if(rehearsal){
    await shot(5,page.locator('.rehearsal-card').first());
    await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForTimeout(600);console.log(version,reads);
    if(version==='after')assert.deepEqual(reads.filter(id=>id.startsWith('more')),[]);
   }
   await card.locator(rehearsal?'[data-open-rehearsal]':'[data-event]').click();
   const dialog=page.locator('dialog[open]').first();
   await dialog.locator('[data-totals]').first().waitFor();
   await shot(rehearsal?6:2);
   const detail=dialog.locator('details.attendance-count > summary').first();
   if(version==='after'||await detail.count()){
    if(rehearsal)await checkSummary(detail,'rehearsal-detail');
    await detail.click();await shot(rehearsal?9:8,detail);await detail.click();
   }
   const mode=dialog.locator('[data-management-mode]');
   if(await mode.getAttribute('aria-pressed')!=='true')await mode.click();
   if(version==='after')assert.equal(await dialog.locator('[data-field]:visible').count(),rehearsal?0:3);
   const manage=dialog.locator('[data-manage]>summary');
   if(version==='after')assert.equal(await manage.innerText(),'管理操作');
   await manage.click();await dialog.locator('[data-refresh-attendance]').waitFor();
   await shot(rehearsal?7:3,manage);
  }
  assert.deepEqual(errors,[]);
  await page.close();
 }
}

async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  let schedule=structuredClone(practice),revision=1,eventRevision=1,eventPlan=event;
  let attendanceReads=0,oldBackend=false,legacyWrites=0;
  const errors=[];
  async function session(role,width=360){
   const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
   const page=await context.newPage();
   page.setDefaultTimeout(7000);
   page.on('pageerror',error=>errors.push(error.message));
   await page.addInitScript(()=>localStorage.setItem('yuitei.session','fixture'));
   await page.route('**/cloud-config.json',route=>route.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
   await page.route(endpoint,route=>{
    const req=route.request().postDataJSON();
    const reply=data=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
    const own=role==='editor'?other:member;
    const report=()=>{
     const visible={...own};
     if(role!=='editor'&&selection.meal.state!=='planned')delete visible.mealStatus;
     const totals=field=>Object.fromEntries(['出席','欠席','未定','未回答'].map(answer=>[answer,[member,other].filter(row=>row[field]===answer).length]));
     return {...(oldBackend?{}:{checkedAttendanceSave:1}),own:visible,meal:selection.meal,present:[],mealPresent:[],
      ...(role==='editor'?{people:[member,other]}:oldBackend?{}:{counts:{
       ...(req.type==='event'?{}:{status:totals('status')}),
       ...(selection.meal.state==='planned'?{mealStatus:totals('mealStatus')}:{})
      }})};
    };
    const selection=req.type==='event'?eventPlan:schedule;
    switch(req.action){
     case 'session':return reply({member:{id:own.id,name:own.name,role,mealAttendance:true,mealAttendanceRevision:2}});
     case 'read':return reply({doc:req.name==='events'?{revision:eventRevision,items:[eventPlan]}:{revision,items:[schedule,{...schedule,id:'later',date:'2099-12-20'}]}});
     case 'roster':return reply({members:[member,other].map(({name})=>({name}))});
     case 'usageRecord':return reply({});
     case 'save':
      assert.equal(role,'editor');
      schedule=req.items[0];
      return reply({revision:++revision});
     case 'planAttendanceRead':
      assert.notEqual(req.id,'later','一覧カードの個別取得は禁止');
      attendanceReads++;
      return reply(report());
     case 'planAttendanceSave':
      legacyWrites++;
      return reply({ok:false,error:'旧保存が呼び出されました。'});
     case 'planAttendanceSaveChecked':{
      if(oldBackend)return reply({ok:false,error:'この操作は利用できません。'});
      const target=req.memberId?member:own;
      for(const field of ['status','mealStatus','comment']){
       if(req[field]!==undefined&&!(field==='mealStatus'&&selection.meal.state!=='planned')&&req.expected?.[field]!==target[field])
        return reply({ok:false,error:'ほかの画面で回答が変更されました。最新の回答を確認してください。'});
      }
      if(req.status)target.status=req.status;
      if(req.mealStatus&&selection.meal.state==='planned')target.mealStatus=req.mealStatus;
      return reply({...report(),mealSkipped:!!req.mealStatus&&selection.meal.state!=='planned'});
     }
     default:return reply({ok:false,error:'試験対象外'});
    }
   });
   return {context,page};
  }
  const admin=await session('editor'),user=await session('viewer',320);
  await user.page.goto(base.href);
  await user.page.locator('.event-card').getByText(event.title,{exact:true}).first().waitFor();
  assert.equal(await user.page.locator('notebook-attendance').count(),0);
  assert.equal(attendanceReads,0);
  eventPlan={...event,meal};eventRevision++;
  await user.page.reload();
  await user.page.locator('[data-event=quality-event]').click();
  await user.page.locator('[data-field=mealStatus]').first().waitFor();
  assert.equal(await user.page.locator('[data-field=status]').count(),0);
  assert.equal(await user.page.locator('[data-totals=mealStatus]').first().textContent(),'出席1人・欠席0人・未定0人・未回答1人');
  console.log('PASS no event attendance request without a meal, explicit reload fetches new event meal setting');

  await admin.page.goto(new URL('rehearsals.html',base).href);
  const first=admin.page.locator('.member-home notebook-attendance');
  const totals=first.locator('[data-totals=status]');
  await totals.waitFor();
  const later=admin.page.locator('.rehearsal-card').filter({has:admin.page.locator('[data-detail=later]')});
  await later.scrollIntoViewIfNeeded();
  assert.equal(await later.locator('notebook-attendance,textarea').count(),0);
  const summary=first.locator('[data-breakdown=status] > summary');
  await summary.click();
  assert.match(await summary.innerText(),/閉じる/);
  assert.match(await first.locator('[data-breakdown=status]').innerText(),/未回答.*模擬会員、模擬編集者/);
  await summary.click();
  assert.match(await summary.innerText(),/内訳を見る/);
  assert.equal(await totals.textContent(),'出席0人・欠席0人・未定0人・未回答2人');
  await admin.page.locator('body > nav [data-management-mode]').click();
  assert.equal(await totals.textContent(),'出席0人・欠席0人・未定0人・未回答2人');
  assert.equal(await first.locator('[data-totals=mealStatus]').textContent(),'出席1人・欠席0人・未定0人・未回答1人');
  await first.locator('[data-manage]>summary').click();
  await first.locator('[name=memberId]').selectOption('viewer');
  await first.locator('[name=status]').selectOption('未定');
  await admin.page.locator('[data-open-rehearsal]').first().click();
  const detail=admin.page.locator('dialog[open] notebook-attendance');
  await detail.locator('[data-manage]>summary').click();
  assert.equal(await detail.locator('[name=status]').inputValue(),'未定');
  await detail.locator('[name=mealStatus]').selectOption('欠席');
  assert.equal(await first.locator('[name=mealStatus]').inputValue(),'欠席');
  const prompt=admin.page.waitForEvent('dialog').then(async dialog=>{
   assert.equal(dialog.message(),'保存されていません。戻りますか');await dialog.accept();
  });
  await admin.page.locator('dialog[open] [data-dismiss]').click();
  await prompt;
  await first.getByRole('button',{name:'代理回答を保存する'}).click();
  await first.locator('[data-breakdown=status] > summary').click();
  await first.locator('[data-breakdown=status] p').filter({hasText:/未定.*模擬会員/}).waitFor();
  assert.equal(member.status,'未定');
  assert.equal(member.mealStatus,'欠席');
  assert.equal(await totals.textContent(),'出席0人・欠席0人・未定1人・未回答1人');
  assert.equal(await first.locator('[data-totals=mealStatus]').textContent(),'出席0人・欠席1人・未定0人・未回答1人');

  await user.page.goto(new URL('rehearsals.html',base).href);
  const card=user.page.locator('.member-home notebook-attendance');
  await card.locator('[data-totals=status]').waitFor();
  assert.equal(await card.locator('[data-totals=status]').textContent(),'出席0人・欠席0人・未定1人・未回答1人');
  assert.equal(await card.locator('[data-totals=mealStatus]').textContent(),'出席0人・欠席1人・未定0人・未回答1人');
  assert.equal(await card.locator('.attendance-private,details.attendance-count,[data-manage]').count(),0);
  await card.locator('[data-field=status][value=欠席]').click();
  await card.getByText(/保存済み /).waitFor();
  await admin.page.locator('[data-open-rehearsal]').first().click();
  await admin.page.locator('#edit-rehearsal-inside').click();
  await admin.page.locator('[name=mealState]').selectOption('cancelled');
  await admin.page.locator('dialog[open]').getByRole('button',{name:'変更を保存する'}).click();
  await admin.page.locator('dialog[open]').getByRole('heading',{level:2}).filter({hasText:'通常稽古'}).waitFor();
  assert.equal(schedule.meal.state,'cancelled');
  await card.locator('[data-field=mealStatus][value=未定]').click();
  await card.getByText(/食事会の未保存の選択を取り消しました/).waitFor();
  assert.equal(member.status,'欠席');
  assert.equal(member.mealStatus,'欠席');
  assert.equal(await card.locator('[data-field=mealStatus]').count(),0);
  assert.equal(await card.locator('[data-current=mealStatus]').count(),0);
  assert.equal(await card.locator('[data-submit]').count(),0);
  console.log('PASS featured edit saves meal cancellation; shared proxy form; stale hidden draft preserves saved meal and main write');
  member.status='未定';
  await card.locator('[data-field=status][value=出席]').click();

  await card.getByText(/ほかの画面で回答が変更されました/).waitFor();
  assert.match(await card.locator('[data-current=status]').textContent(),/自分の回答：未定/);
  assert.equal(member.status,'未定');
  await card.locator('[data-field=status][value=出席]').click();
  await card.getByText(/保存済み /).waitFor();

  assert.equal(member.status,'出席');
  console.log('PASS stale same-field conflict displays refreshed value, restores selection and allows a new tap');
  oldBackend=true;
  await card.locator('[data-field=status][value=欠席]').click();

  await card.getByText(/共通保存がこの版の出欠保存に対応していません/).waitFor();
  assert.equal(member.status,'出席');
  assert.equal(await card.locator('[value=欠席]').first().getAttribute('aria-pressed'),'false');
  await user.page.reload();
  await card.locator('[data-field=status][value=未定]').click();

  await card.getByText(/共通保存がこの版の出欠保存に対応していません/).waitFor();
  assert.equal(member.status,'出席');
  assert.equal(await card.locator('[value=未定]').first().getAttribute('aria-pressed'),'false');
  oldBackend=false;
  await card.locator('[data-field=status][value=未定]').click();
  await card.getByText(/保存済み /).waitFor();

  assert.equal(member.status,'未定');
  assert.equal(legacyWrites,0);
  console.log('PASS old backend and post-read rollback reject checked writes, new tap after backend upgrade');
  assert.deepEqual(errors,[]);
  await captureSummary(browser);
 }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
