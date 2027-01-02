// v20261231-card2
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(base.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/attendance-fixture/exec';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  for(const type of ['event','rehearsal']){
   const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
   await require('./open-notebook.js')(page);
   page.on('pageerror',console.error);page.setDefaultTimeout(30000);
   const event=type==='event';
   if(event)await page.clock.setFixedTime(new Date('2027-04-04T10:00:00+09:00'));
   const item={id:'demo-plan',date:event?'2027-04-16':'2099-04-15',time:'14:00',gatherTime:event?'':'12:00',venue:'市民会館',title:event?'春の寄席':'通常稽古',
    performers:[],checklist:[{label:'受付',done:false}],practices:[],notes:'',memo:'',...(event?{kind:'定期落語会',eventAttendance:false,meal:{name:'打ち上げ',state:'planned',details:''}}:{})};
   let flyerEvent;
   let legacy=false,role='admin',revision=1;
   const own={comment:'',mealStatus:'未回答'};
   let helpers={count:0,note:'',revision:0};
   await page.addInitScript(()=>localStorage.setItem('yuitei.session','demo'));
   await page.route('**/cloud-config.json',r=>r.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
   await page.route(endpoint,route=>{
    const req=route.request().postDataJSON();
    const send=data=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
    const member={id:'demo',name:'小春',role,mealAttendance:true,mealAttendanceRevision:2};
    if(req.action==='flyerRead'){
     flyerEvent=req.eventId;
     const rows=[{id:'hall',revision:1,name:'市民会館',region:'神栖市',category:'公共施設',status:'未依頼',memo:''}];
     return send({rows,refused:[],categories:['公共施設'],sources:[],archived:false});
    }
    if(req.action==='session')return send({member});
    if(req.action==='roster')return send({members:[member]});
    if(req.action==='read'&&event&&req.name==='events'&&revision>2)
     return send({doc:{items:[item,{...item,id:'later',title:'夏の寄席',date:'2027-07-10',eventAttendance:false,meal:null}],revision}});
    if(req.action==='read')return send({doc:{items:req.name===type+'s'?[item]:[],revision}});
    if(req.action==='save'&&req.name===type+'s'){
     Object.assign(item,req.items[0]);
     return send({revision:++revision});
    }
    if(req.action==='planAttendanceRead'||req.action.startsWith('planAttendanceSave')){
     for(const field of ['status','mealStatus'])if(req[field])own[field]=req[field];
     if(req.helpers)helpers={...req.helpers,revision:helpers.revision+1};
     const people=[{...member,...own,changes:[]},{id:'peer',name:'若葉',status:'出席',mealStatus:'未定',changes:[]}];
     if(legacy)return send({own:{mealStatus:own.mealStatus},meal:item.meal,mealPresent:[],people,access:{state:'open'}});
     if(role==='viewer')for(const row of people)delete row.changes;
     return send({mainAttendance:!event||item.eventAttendance,own,access:{state:'open'},people,helpers:role==='viewer'?{count:helpers.count}:helpers,checkedAttendanceSave:1,meal:item.meal,
      present:people.filter(row=>row.status==='出席').map(row=>row.name),mealPresent:[]});
    }
    return send({});
   });
   if(event){
    await page.goto(base.href);
    await page.locator('body > nav [data-management-mode]').click();
    await page.locator('#next-performance [data-card-edit]').click();
    await page.locator('[name=eventAttendance]').check();
    await page.locator('#event-form button[type=submit]').click();
    await page.locator('#event-dialog').waitFor({state:'hidden'});
    assert.equal(item.eventAttendance,true);
    const dialog=page.locator('#next-performance');
    await dialog.locator('[data-totals=status]').waitFor();
    assert.doesNotMatch(await dialog.innerText(),/集合/);
    await dialog.locator('[data-party="false"]').click();
    assert.doesNotMatch(await page.locator('.line-message textarea').inputValue(),/集合/);
    await page.locator('.line-message .dialog-body .secondary').click();
    await page.locator('#notice').waitFor({state:'hidden'});
    await page.locator('body > nav [data-management-mode]').click();
    await dialog.evaluate(el=>scrollBy(0,el.getBoundingClientRect().top-72));
    await page.screenshot({path:'test-artifacts/cards/event-empty.png'});
    await page.locator('body > nav [data-management-mode]').click();
    await dialog.locator('[data-card-party]').click();
    await page.locator('[name=gatherTime]').fill('12:00');
    const details='4月16日 17時から　桜亭\n予約済み（結友亭）\n会館前に集合';
    await page.locator('[name=mealDetails]').fill(details);
    await page.locator('#event-form button[type=submit]').click();
    await dialog.getByText('桜亭',{exact:false}).waitFor();
    await dialog.locator('[data-totals=mealStatus]').waitFor();
    assert.equal(item.meal.details,details);
    assert.equal((await dialog.innerText()).split('桜亭').length,2);
    assert.equal(await dialog.locator('[data-field]:visible').count(),6);
    assert.equal(await dialog.locator('[data-breakdown][open]').count(),0);
    await dialog.evaluate(el=>el.scrollIntoView({block:'start'}));
    const present=dialog.locator('[data-totals] > span:first-child');
    assert.deepEqual(await present.allTextContents(),['出席1人','出席0人']);
    assert(await present.evaluateAll(nodes=>nodes.every(node=>{
     const box=node.getBoundingClientRect();
     return box.top>=0&&box.bottom<=innerHeight;
    })));
    await page.reload();
   }else await page.goto(new URL('rehearsals.html',base).href);
   const plan=page.locator(event?'#next-performance':'.member-home').first();
   await plan.locator('[data-totals=status]').waitFor();
   assert.match(await plan.innerText(),event?/集合 12:00\s+開演 14:00/:/集合 12:00\s+開始 14:00/);
   if(event)assert.equal((await plan.innerText()).split('桜亭').length,2);
   assert.doesNotMatch(await plan.innerText(),/詳細を見る/);
   if(event){
    const label=plan.getByRole('heading',{name:'次回の公演',exact:true});
    const days=plan.getByText('あと12日',{exact:true});
    const [heading,countdown]=await Promise.all([label.boundingBox(),days.boundingBox()]);
    assert.ok(countdown.x>=heading.x+heading.width);
    assert.ok(Math.abs(heading.y+heading.height/2-countdown.y-countdown.height/2)<2);
   }
   const mode=page.locator('body > nav [data-management-mode]');
   const actions=plan.locator('[data-party],[data-card-party],[data-manage] > summary,.event-actions > *');
   assert.equal(await actions.count(),event?7:4);
   for(const managing of [false,true]){
    if(managing)await mode.click();
    assert.deepEqual(await actions.evaluateAll(nodes=>nodes.filter(el=>el.checkVisibility()).map(el=>el.textContent)),managing?await actions.allTextContents():event?['番組表・準備を見る','チラシ配布・掲示']:['稽古ネタ・メモ （なし）']);
    assert.equal(await mode.getAttribute('aria-pressed'),String(managing));
    assert.equal(await plan.locator('[data-field]:visible').count(),event?6:3);
    await page.setViewportSize({width:390,height:Math.ceil((await plan.boundingBox()).height)+100});
    if(event&&!managing){
     const summaries=plan.locator('[data-breakdown] > summary');
     assert.deepEqual(await summaries.locator('.attendance-count-label').allTextContents(),['公演','打ち上げ']);
     const shapes=await summaries.evaluateAll(nodes=>nodes.map(el=>[el.offsetWidth,el.offsetHeight,el.querySelector('strong').getBoundingClientRect().y-el.getBoundingClientRect().y]));
     assert.deepEqual(shapes[0],shapes[1]);
     const styles=await plan.locator('[data-event],[data-card-flyers]').evaluateAll(nodes=>nodes.map(el=>{
      const style=getComputedStyle(el);
      return [el.offsetWidth,el.offsetHeight,style.fontSize,style.backgroundColor,style.color,style.border];
     }));
     assert.deepEqual(styles[0],styles[1]);
    }
    await plan.evaluate(el=>scrollBy(0,el.getBoundingClientRect().top-72));
    await page.screenshot({path:'test-artifacts/cards/'+type+(managing?'-management':'')+'.png'});
   }
   await mode.click();
   assert.equal(await actions.filter({visible:true}).count(),event?2:1);
   for(const card of event?[plan,page.locator('#schedule .event-card')]:[plan]){
    const open=card.locator(event?'[data-event]':'[data-open-rehearsal]');
    await open.waitFor();
    assert.equal(await card.locator(event?'[data-card-edit]':'[data-card-practice]').isVisible(),false);
    if(event){
     assert.equal(await open.innerText(),'番組表・準備を見る');
     const flyers=card.getByRole('button',{name:'チラシ配布・掲示',exact:true});
     const [left,right]=await Promise.all([open.boundingBox(),flyers.boundingBox()]);
     assert.equal(left.y,right.y);
     assert.equal(left.width,right.width);
     assert.equal(left.height,right.height);
     assert(left.x+left.width<=right.x);
     for(const button of [open,flyers])assert(await button.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight));
     if(card!==plan){
      await card.evaluate(el=>scrollBy(0,el.getBoundingClientRect().top-72));
      await page.screenshot({path:'test-artifacts/cards/schedule-event.png'});
     }
     await flyers.click();
     const list=page.locator('.flyer-dialog[open]');
     await list.locator(".flyer-card-name").first().waitFor({state:"attached"});
     assert(!await list.locator("[data-list]").isVisible());
     if(card===plan)await page.screenshot({path:"test-artifacts/cards/flyers-closed.png"});
     await list.getByText("明細",{exact:true}).click();
     await list.locator('.flyer-card-name').first().waitFor();
     assert.equal(flyerEvent,card===plan?item.id:'later');
     assert.equal(await list.locator('.dialog-head + p').textContent(),card===plan?item.title:'夏の寄席');
     assert(!await page.locator('#event-dialog').isVisible());
     assert(!await list.locator('[data-add]').isVisible());
     if(card===plan)await page.screenshot({path:'test-artifacts/cards/flyers.png'});
     await list.locator('[data-dismiss]').click();
     await list.waitFor({state:'hidden'});
     const button=await open.boundingBox();
     const progress=await card.locator('.progress').boundingBox();
     assert.ok(button.y+button.height<=progress.y);
    }
    await open.click();
    const detail=page.locator(event?'#event-dialog':'#rehearsal-dialog');
    await detail.waitFor();
    assert.ok((await detail.innerText()).includes(card===plan?item.title:'夏の寄席'));
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'hidden'});
   }
   await mode.click();
   await page.setViewportSize({width:390,height:844});
   await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>window.copied=value}}));
   for(const party of event?[false,true]:[false]){
    await plan.locator('[data-party="'+party+'"]').click();
    const preview=page.locator('.line-message');
    const message=await preview.locator('textarea').inputValue();
    assert(message.includes(party?'桜亭':'市民会館'));
    assert(message.includes(item.title));
    assert.equal(message.includes('集合 12:00'),!party);
    assert.doesNotMatch(message,/予約済み|会館前に集合/);
    assert.equal(message.split('\n').at(-1),new URL((event?'':'rehearsals.html')+'?attendance=demo-plan'+(party?'#meal':''),base).href);
    await page.screenshot({path:'test-artifacts/cards/line-'+(party?'party':type)+'.png'});
    await preview.locator('.primary').click();
    assert.equal(await page.evaluate(()=>window.copied),message);
    await preview.locator('.dialog-body .secondary').click();
   }
   if(!event){
    await plan.locator('[data-card-practice]').click();
    assert.equal(await page.locator('[name=gatherTime]').inputValue(),'12:00');
    await page.locator('[name=gatherTime]').fill('');
    await page.locator('#rehearsal-form button[type=submit]').click();
    await page.locator('#rehearsal-dialog').waitFor({state:'hidden'});
    assert.equal(item.gatherTime,'');
    assert.doesNotMatch(await plan.innerText(),/集合/);
   }
   role='viewer';
   await page.goto(new URL((event?'':'rehearsals.html')+'?attendance=demo-plan',base).href);
   const card=page.locator('.attendance-destination notebook-attendance');
   await page.reload();
   await card.getByText('出欠を選んでください',{exact:true}).first().waitFor();
   assert.equal(await card.locator('[data-helpers]').count(),0);
   assert.doesNotMatch(await card.innerText(),/お弁当|メンバー出席/);
   await card.locator('[data-field=status][value=出席]').click();
   await card.locator('[data-current=status]',{hasText:/出席$/}).waitFor();
   if(event){
    await card.locator('[data-field=mealStatus][value=欠席]').click();
    await card.locator('[data-current=mealStatus]',{hasText:/欠席$/}).waitFor();
    assert.equal(own.status,'出席');
   }
   if(event){
    await card.locator('[data-field=status]').first().evaluate(el=>el.closest('fieldset').scrollIntoView({block:'center'}));
    await page.screenshot({path:'test-artifacts/answers-390.png'});
   }
   role='admin';
   if(event)delete item.meal;
   await page.reload();
   await card.locator('[data-current=status]',{hasText:/出席$/}).waitFor();
   assert.equal(await card.locator('[data-field=mealStatus]').count(),0);
   const breakdown=card.locator('[data-breakdown=status]');
   const toggle=breakdown.locator(':scope > summary');
   const form=breakdown.locator('[data-helpers]');
   const names=form.locator('[name=helperName]');
   const total=form.locator('output');
   const save=async()=>{
    await form.getByText('その他を保存').click();
    await form.locator('[data-hint]').waitFor({state:'hidden'});
   };
   assert.equal(await form.count(),1);
   assert.equal(await form.isVisible(),false);
   assert.equal(await form.locator('input[type=number], [name=count]').count(),0);
   await toggle.click();
   await names.first().fill('  佐藤 花  ');
   await form.getByText('＋ 名前を追加').click();
   await names.last().fill('   ');
   assert.equal(await total.innerText(),'1人');
   await names.last().fill('田中 春');
   assert.equal(await total.innerText(),'2人');
   await save();
   assert.equal(helpers.count,2);
   assert.equal(helpers.note,'佐藤 花\n田中 春');
   await toggle.click();
   assert.equal(await form.isVisible(),false);
   await page.reload();
   await toggle.click();
   assert.deepEqual(await names.evaluateAll(inputs=>inputs.map(input=>input.value)),['佐藤 花','田中 春']);
   assert.equal(await total.innerText(),'2人');
   await form.evaluate(el=>el.scrollIntoView({block:'end'}));
   assert(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await page.screenshot({path:'test-artifacts/'+type+'-names-390.png'});
   await form.getByText('削除').first().click();
   assert.equal(await total.innerText(),'1人');
   await save();
   assert.equal(helpers.note,'田中 春');
   assert.equal(helpers.count,1);
   await form.getByText('削除').click();
   await save();
   assert.equal(helpers.note,'');
   assert.equal(helpers.count,0);
   helpers={count:3,note:'受付の方',revision:4};
   await page.reload();
   await toggle.click();
   await form.getByText(/以前の登録は3人/).waitFor();
   assert.equal(await names.first().inputValue(),'受付の方');
   assert.equal(helpers.count,3);
   await names.first().fill('あ'.repeat(500));
   await form.getByText('＋ 名前を追加').click();
   await names.last().fill('い');
   await form.getByText('その他を保存').click();
   await form.getByText(/500文字以内/).waitFor();
   assert.equal(helpers.revision,4);
   await names.first().fill('佐藤 花');
   await names.last().fill('　');
   await save();
   assert.equal(helpers.count,1);
   assert.equal(helpers.note,'佐藤 花');
   assert.doesNotMatch(await card.innerText(),/お弁当|メンバー出席/);
   // The featured cards inherit layout rules that the dedicated answer page does not.
   const answerUrl=page.url();
   await page.goto(new URL(event?'':'rehearsals.html',base).href);
   const featured=page.locator(event?'#next-performance notebook-attendance':'.member-home notebook-attendance');
   await featured.locator('[data-breakdown=status] > summary').click();
   const editor=featured.locator('[data-helpers]');
   const inputs=editor.locator('[name=helperName]');
   assert.equal(await inputs.first().inputValue(),'佐藤 花');
   await editor.getByText('＋ 名前を追加').click();
   const input=inputs.last();
   await input.click();
   await page.keyboard.insertText('田中 春');
   assert.equal(await input.inputValue(),'田中 春');
   await editor.evaluate(el=>el.scrollIntoView({block:'center'}));
   await page.screenshot({path:'test-artifacts/'+type+'-featured-390.png'});
   for(const field of await inputs.all())assert((await field.boundingBox()).width>=220);
   for(const button of await editor.locator('button').all()){
    const box=await button.boundingBox();
    assert(box.width<=120&&box.height<=44);
   }
   assert(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await editor.getByText('その他を保存').click();
   await editor.locator('[data-hint]').waitFor({state:'hidden'});
   assert.equal(helpers.note,'佐藤 花\n田中 春');
   await editor.evaluate(el=>el.scrollIntoView({block:'end'}));
   await page.screenshot({path:'test-artifacts/'+type+'-saved-390.png'});
   if(event){
    item.meal={state:'planned',name:'打ち上げ',details:''};
    legacy=true;
    await page.goto(answerUrl);
    await card.getByText(/公演当日の出欠を取得できません/).waitFor();
    assert.equal(await card.locator('[data-field=mealStatus]').count(),3);
   }
   await page.close();
  }
 }finally{await browser.close()}
})();
