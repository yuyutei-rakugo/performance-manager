// v20270103-notebook
const assert=require('node:assert/strict');
const {mkdir}=require('node:fs/promises');
const {chromium,devices}=require('playwright');
const base=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(base.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/mock-event/exec';
const plan={id:'event-test',title:'第六回 結友亭落語会',date:'2026-12-20',time:'14:00',venue:'市民会館　小ホール',memo:'',kind:'定期落語会',
 performers:[{name:'',stageName:'春風',piece:'時そば',minutes:15},{name:'',stageName:'小梅',piece:'芝浜',minutes:25}],
 checklist:[{label:'受付の準備',assignees:['春風'],done:false},{label:'音響を確認',assignees:['小梅'],done:true},
 {label:'客席の準備',assignees:[],done:false},{label:'対象外の作業',excluded:true,done:false}],
 meal:{state:'planned',name:'打ち上げ',details:'17:00〜 プライムリブ\nhttps://muse.ai/s/puraimuribu-ye-nomeniyu-tj7ezgxjfn9p/I59jBPBC8fKzEqpTRJ_iO0V7U9apqHwb8xdT0QG-OHQ'}};
(async()=>{
 await mkdir('test-artifacts/event89',{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  for(const role of ['viewer','admin','editor']){
   const page=await browser.newPage({...devices['Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
   await require('./open-notebook.js')(page);
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(8000);
   await page.clock.setFixedTime(new Date('2026-12-12T04:05:00Z'));
   await page.addInitScript(()=>localStorage.setItem('yuitei.session','test'));
   let transferred,event=structuredClone(plan),answer='未回答',fail=false,revision=1,delivery=0;
   await page.route('**/cloud-config.json',route=>route.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
   await page.route(endpoint,route=>{
    const req=route.request().postDataJSON();
    const send=data=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
    const member={id:'test',role,name:'春風',mealAttendance:true,mealAttendanceRevision:2,eventTools:true};
    switch(req.action){
     case 'session':return send({member});
     case 'usageRecord':return send({});
     case 'seedHistory':return send({seed:{names:[],records:[]}});
     case 'roster':return send({members:[member]});
     case 'read':return send({doc:{items:req.name==='events'?[event]:req.name==='history'&&transferred?[transferred.record]:[],revision}});
     case 'eventDelivery':delivery++;return send({run:{at:'2026-12-10T12:00:00Z',accepted:3,failed:1}});
     case 'archivePast':
      assert.equal(req.revisions.events,revision);
      transferred=req.transfers[0];
      assert.deepEqual(transferred.audience,{count:58,note:'満席'});
      event={...transferred.record.sourceData,archivedAt:'2026-12-12'};
      revision++;
      return send({count:1});
     case 'save':
      assert.notEqual(role,'viewer');
      if(req.revision!==revision)return send({ok:false,error:'ほかの端末で更新されています。再読み込みしてください。'});
      event=req.items[0];return send({revision:++revision});
     case 'eventTask':{
      assert.equal(req.revision,revision);
      assert(!event.checklist[req.index].excluded);
      if(req.index!==0)assert.notEqual(role,'viewer');
      if(req.index===2&&role==='admin'&&fail)return send({ok:false,error:'最新の予定を確認してください。'});
      event.checklist[req.index].done=req.done;
      revision++;
      return send({revision,doc:{revision,items:[event]}});
     }
     case 'planAttendanceRead':
     case 'planAttendanceSaveChecked':{
      if(req.action==='planAttendanceSaveChecked'){
       assert.equal(req.status,undefined);assert.equal(req.expected.mealStatus,answer);
       if(fail)return send({ok:false,error:'通信失敗'});
       answer=req.mealStatus;
      }
      const own={mealStatus:answer,comment:''};
      const counts={mealStatus:Object.fromEntries(['出席','欠席','未定','未回答'].map(status=>[status,Number(answer===status)+(status==='出席'?2:status==='欠席'?1:0)]))};
      return send({own,counts,meal:event.meal,mealPresent:[],mealGeneration:0,checkedAttendanceSave:1,
       ...(role==='viewer'?{}:{people:[{...member,...own,changes:[]}]})});
     }
     default:throw Error(req.action);
    }
   });
   const dialog=page.locator('#event-dialog');
   const go=async()=>{if(page.url()!=='about:blank')await page.evaluate(()=>localStorage.removeItem('yuitei.session.views.v1'));await page.goto(new URL('?detail=event-test',base).href);await dialog.locator('#event-heading').waitFor()};
   const shot=async name=>{
    await page.evaluate(()=>document.fonts.ready);
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.screenshot({scale:'css',path:'test-artifacts/event89/'+name+'.png'});
   };
   await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__inviteText=text;throw Error('fixture: show copy fallback')}}});
   });
   await page.goto(base.href);
   const featured=page.locator('#next-performance');
   const quick=featured.locator('notebook-attendance');
   const party=quick.locator('.attendance-group + .memo');
   await party.waitFor();
   assert.equal(await party.textContent(),plan.meal.details);
   assert.equal(await featured.locator('.meta span').count(),2);
   assert.equal((await featured.textContent()).split('プライムリブ').length,2);
   assert.equal(await quick.locator('.memo + [data-card-party]').count(),role==='viewer'?0:1);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(role==='admin'){
    const box=await featured.locator('.event-card').boundingBox();
    await page.screenshot({scale:'css',fullPage:true,clip:{x:0,y:Math.floor(box.y)-24,width:390,height:Math.ceil(box.height)+49},path:'test-artifacts/event89/afterparty-card-390.png'});
   }
   await quick.getByText('打ち上げの出欠',{exact:true}).waitFor();
   assert.equal(await quick.locator('[data-field=mealStatus]').count(),3);
   assert(await quick.locator('[data-field=mealStatus]').evaluateAll(buttons=>buttons.every(button=>button.getBoundingClientRect().height>=48&&button.getBoundingClientRect().width>=44)));
   assert.equal(await quick.locator('[data-manage]:visible').count(),0);
   if(role==='viewer'){
    assert.equal(await quick.locator('[data-manage],details,textarea,[data-field=status]').count(),0);
    assert.equal(await quick.locator('[data-totals=mealStatus]').textContent(),'出席2人・欠席1人・未定0人・未回答1人');
    const yes=quick.locator('[data-field=mealStatus][value=出席]');
    fail=true;await yes.click();
    await quick.getByText(/保存できませんでした/).waitFor();
    assert.equal(await yes.getAttribute('aria-pressed'),'false');
    assert.equal(answer,'未回答');
    fail=false;await yes.click();
    await quick.getByText('保存済み 13:05',{exact:true}).waitFor();
    assert.equal(await yes.getAttribute('aria-pressed'),'true');
    assert.equal(await quick.locator('[data-current=mealStatus]').textContent(),'自分の回答：出席');
    assert(await quick.locator('[data-current=mealStatus]').isVisible());
    assert.equal(await quick.locator('[data-totals=mealStatus]').textContent(),'出席3人・欠席1人・未定0人・未回答0人');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await featured.screenshot({path:'test-artifacts/event89/afterparty-rsvp-member-390.png'});
    await go();
    const detail=dialog.locator('notebook-attendance');
    await detail.locator('[data-field=mealStatus][value=出席][aria-pressed=true]').waitFor();
    await detail.locator('[data-field=mealStatus][value=欠席]').click();
    await detail.getByText('保存済み 13:05',{exact:true}).waitFor();
    assert.equal(await quick.locator('[data-field=mealStatus][value=欠席]').getAttribute('aria-pressed'),'true');
    assert.equal(await quick.locator('[data-totals=mealStatus]').textContent(),'出席2人・欠席2人・未定0人・未回答0人');
    assert.equal(answer,'欠席');
    await dialog.evaluate(el=>el.close());
   }
   await go();
   await dialog.locator('.event-meal').waitFor();
   const mode=dialog.locator('[data-management-mode]');
   assert.equal(await mode.isVisible(),role!=='viewer');
   assert.equal(await dialog.locator('[data-edit]:visible').count(),0);
   const tasks=dialog.locator('[data-own-task]:visible');
   const unassigned=dialog.locator('[data-own-task="2"]');
   const checklist=dialog.locator('section').filter({hasText:'準備チェックリスト'});
   const showTasks=async name=>{
    await checklist.evaluate(el=>el.parentElement.closest('dialog').scrollTop+=el.getBoundingClientRect().top-92);
    await shot(name);
   };
   assert.equal(await tasks.count(),1);
   assert(!await unassigned.isVisible());
   if(role!=='viewer'){
    if(role==='admin')await shot('normal');
    await mode.click();
    if(role==='editor')await shot('editor');
    assert(await dialog.locator('[data-edit]').isVisible());
    await mode.click();assert(!await dialog.locator('[data-edit]').isVisible());assert.equal(await tasks.count(),1);await mode.click();
   }
   assert.equal(await dialog.locator('[data-submit],[data-field=status],#audience-form').count(),0);
   assert.equal(await dialog.locator('[data-edit],[data-duplicate],[data-copy-invite]').count(),role==='viewer'?0:3);
   assert.equal(await dialog.locator('[data-manage]').count(),role==='viewer'?0:1);
   assert.equal(await tasks.count(),role==='viewer'?1:3);
   assert.equal(await dialog.locator('[data-own-task="3"]').count(),0);
   if(role==='viewer')await showTasks('93-member');
   else{
    await showTasks('93-'+role);
    if(role==='admin'){
     fail=true;await unassigned.click();
     await checklist.getByText(/最新の予定を確認してください/).waitFor();
     assert.equal(await unassigned.textContent(),'完了にする');
     fail=false;
    }
    await unassigned.click();
    await checklist.getByText('2／3件 完了').waitFor();
    assert.equal(await unassigned.textContent(),'未完了に戻す');
    assert(await dialog.evaluate(el=>el.scrollTop>0));
    await showTasks('93b-accepted-'+role);
    await unassigned.click();
    await checklist.getByText('1／3件 完了').waitFor();
    await dialog.evaluate(el=>el.scrollTop=0);
   }
   if(role==='viewer'){
    await shot('member');
    await dialog.getByRole('button',{name:'出席',exact:true}).click();
    await dialog.getByText('保存済み 13:05',{exact:true}).waitFor();
    await shot('saved');
    fail=true;
    await dialog.getByRole('button',{name:'欠席',exact:true}).click();
    await dialog.getByText('保存できませんでした。もう一度押してください').waitFor();
    assert.equal(await dialog.locator('[aria-pressed=true][data-field]').getAttribute('value'),'出席');
    fail=false;await dialog.getByRole('button',{name:'未定',exact:true}).click();
    await dialog.getByText('保存済み 13:05',{exact:true}).waitFor();
    await dialog.locator('[data-own-task]').click();
    await dialog.getByText('未完了に戻す').waitFor();
    assert.equal(delivery,0);
    event.date='2026-12-12';await go();await dialog.getByText('本日開催').waitFor();
    await dialog.locator('.event-meal').waitFor();await shot('today');
    event.date='2026-12-11';event.meal.state='none';event.performers=[];await go();
    if(role!=='viewer')await mode.click();
    assert.equal(await dialog.locator('#event-program,notebook-attendance,#audience-form').count(),0);
   }else{
    if(role==='admin'){
     await shot('admin');
     await dialog.locator('[data-copy-invite]').click();
     const fallback=page.locator('dialog.compact-confirm').filter({has:page.getByRole('textbox',{name:'LINE案内文'})});
     const field=fallback.getByRole('textbox',{name:'LINE案内文'});
     await field.waitFor();
     const invite=await field.inputValue();
     assert.equal(invite,await page.evaluate(()=>window.__inviteText));
     assert(invite.includes('打ち上げは17:00〜 プライムリブです。'));
     assert(invite.includes('混むので、先に注文します。下のメニューから選んで、注文リストをコピーしてここへ送ってください。'));
     assert.equal(invite.split('https://muse.ai/s/puraimuribu-ye-nomeniyu-tj7ezgxjfn9p/I59jBPBC8fKzEqpTRJ_iO0V7U9apqHwb8xdT0QG-OHQ').length,2);
     await field.evaluate(el=>{el.setSelectionRange(0,0);el.scrollTop=el.scrollHeight});
     await page.screenshot({path:'test-artifacts/event89/afterparty-line-390.png'});
     await fallback.locator('button').filter({hasText:/^閉じる$/}).click();
    }
    await dialog.locator('[data-edit]').click();
    await dialog.getByText(/受付3件・失敗1件/).waitFor();
    const toggle=dialog.getByLabel('打ち上げの出欠を取る');
    const main=dialog.getByLabel('公演当日の出欠を取る');
    assert(!await main.isChecked());
    await main.check();
    assert(await toggle.isChecked());
    await main.uncheck();
    await toggle.uncheck();
    await dialog.locator('#event-form button[type=submit]').click();
    await dialog.locator('[data-edit]').waitFor();
    assert.equal(event.meal.state,'none');
    assert.equal(await dialog.locator('notebook-attendance').count(),0);
    await page.goto(base.href);
    await featured.getByText(event.title,{exact:true}).waitFor();
    assert.equal(await featured.locator('.next-afterparty,notebook-attendance').count(),0);
    event.date='2026-12-12';await go();
    assert(!await dialog.locator('[data-edit]').isVisible());
    assert(await dialog.locator('#audience-form').isVisible());
    await dialog.getByLabel('来場者数（人）').fill('0');
    await dialog.getByLabel('一言メモ').fill('雨天');
    await dialog.getByText('記録を保存',{exact:true}).click();
    await dialog.getByText('公演後の記録を保存しました。').waitFor();
    assert.equal(event.audienceCount,0);assert.equal(event.audienceNote,'雨天');
    await dialog.locator('#audience-form').scrollIntoViewIfNeeded();
    await shot('today-390');
    await mode.click();
    const editVenue=async(venue,other)=>{
     await dialog.locator('[data-edit]').click();
     await dialog.locator('[name=venue]').fill(venue);
     other();revision++;
     await dialog.locator('#event-form button[type=submit]').click();
    };
    const done=!event.checklist[0].done;
    await editVenue('東会館',()=>event.checklist[0].done=done);
    await dialog.locator('[data-edit]').waitFor();
    assert.equal(event.venue,'東会館');assert.equal(event.checklist[0].done,done);
    for(const local of [false,true]){
     const venue=local?'南会館':'北会館',remote=local?'中央会館':'西会館';
     await editVenue(venue,()=>event.venue=remote);
     const choice=page.locator('dialog[open].compact-confirm');
     await choice.getByText('会場が変更されました').waitFor();
     assert.equal(await dialog.locator('[name=venue]').inputValue(),venue);
     if(!local){
      await choice.getByText('編集に戻る').click();
      assert.equal(await dialog.locator('[name=venue]').inputValue(),venue);
      await dialog.locator('#event-form button[type=submit]').click();
      await choice.getByText('会場が変更されました').waitFor();
     }
     await shot('conflict-390');
     await choice.getByText(local?/自分の内容/:/相手の内容/).click();
     await dialog.locator('[data-edit]').waitFor();
     assert.equal(event.venue,local?venue:remote);
    }
    event.date='2026-12-11';await go();
    if(role==='admin')await mode.click();
    await dialog.getByLabel('来場者数（人）').fill('58');
    await dialog.getByLabel('一言メモ').fill('満席');
    assert.equal(await dialog.locator('#audience-form button').count(),1);
    await dialog.locator('#transfer-event').scrollIntoViewIfNeeded();
    await shot('transfer-390');
    page.once('dialog',d=>d.dismiss());
    await dialog.locator('#transfer-event').click();
    assert.equal(transferred,undefined);
    assert.equal(await dialog.getByLabel('一言メモ').inputValue(),'満席');
    page.once('dialog',d=>d.accept());
    await dialog.locator('#transfer-event').click();
    await dialog.getByText('移した記録を見る').waitFor();
    assert.equal(await dialog.locator('a[href*="record="]').getAttribute('href'),(await page.locator('.tabs a[href^="history.html"]').getAttribute('href'))+'&record=transferred%3Aevent%3Aevent-test');
    assert.equal(transferred.record.sourceData.audienceCount,58);
    assert.equal(transferred.record.sourceData.audienceNote,'満席');
    await shot('completed-390');
    await dialog.getByText('移した記録を見る').click();
    const target=page.locator('tr.linked-record');
    await target.getByText('来場者 58人').waitFor();
    await target.getByText('満席').waitFor();
    await page.screenshot({scale:'css',path:'test-artifacts/event89/history-390.png'});
   }
   assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS event permissions, meal one-tap success, rollback and change, empty panels, JST, assigned task and audience');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
