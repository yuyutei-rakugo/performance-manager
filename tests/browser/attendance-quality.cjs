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
     case 'read':return reply({doc:req.name==='events'?{revision:eventRevision,items:[eventPlan]}:{revision,items:[schedule]}});
     case 'roster':return reply({members:[member,other].map(({name})=>({name}))});
     case 'usageRecord':return reply({});
     case 'save':
      assert.equal(role,'editor');
      schedule=req.items[0];
      return reply({revision:++revision});
     case 'planAttendanceRead':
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
  assert.equal(await user.page.locator('[data-totals=mealStatus]').first().textContent(),'出席1人／欠席0人／未定0人／未回答1人');
  console.log('PASS no event attendance request without a meal, explicit reload fetches new event meal setting');

  await admin.page.goto(new URL('rehearsals.html',base).href);
  const first=admin.page.locator('.member-home notebook-attendance');
  const totals=first.locator('[data-totals=status]');
  await totals.waitFor();
  assert.equal(await totals.textContent(),'出席0人／欠席0人／未定0人／未回答2人');
  await admin.page.locator('body > nav [data-management-mode]').click();
  assert.equal(await totals.textContent(),'出席0人／欠席0人／未定0人／未回答2人');
  assert.equal(await first.locator('[data-totals=mealStatus]').textContent(),'出席1人／欠席0人／未定0人／未回答1人');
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
  await first.locator('td[data-answer=未定]').waitFor();
  assert.equal(member.status,'未定');
  assert.equal(member.mealStatus,'欠席');
  assert.equal(await totals.textContent(),'出席0人／欠席0人／未定1人／未回答1人');
  assert.equal(await first.locator('[data-totals=mealStatus]').textContent(),'出席0人／欠席1人／未定0人／未回答1人');

  await user.page.goto(new URL('rehearsals.html',base).href);
  const card=user.page.locator('.member-home notebook-attendance');
  await card.locator('[data-totals=status]').waitFor();
  assert.equal(await card.locator('[data-totals=status]').textContent(),'出席0人／欠席0人／未定1人／未回答1人');
  assert.equal(await card.locator('[data-totals=mealStatus]').textContent(),'出席0人／欠席1人／未定0人／未回答1人');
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
 }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
