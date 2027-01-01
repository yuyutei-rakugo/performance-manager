// v20261229-cards5
const assert=require('node:assert/strict');
const {mkdir}=require('node:fs/promises');
const {chromium}=require('playwright');
const base=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(base.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/layout-fixture/exec';
const plan={id:'winter',title:'冬の落語会',date:'2026-12-20',time:'14:00',venue:'市民会館 小ホール',memo:'',kind:'定期落語会',
 performers:[],checklist:[{label:'会場の予約',done:true},{label:'受付の準備',done:false}]};
const practice={id:'practice',title:'通常稽古',date:'2026-12-16',time:'18:00',venue:'公民館 和室',notes:''};
async function main(){
 const dir='test-artifacts/layout';
 await mkdir(dir,{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  for(const role of ['admin','viewer']){
   const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,serviceWorkers:'block'});
   page.setDefaultTimeout(10000);
   await page.clock.setFixedTime(new Date('2026-12-12T03:00:00Z'));
   await page.addInitScript(()=>{
    localStorage.setItem('yuitei.session','layout');
    navigator.serviceWorker.getRegistration=async()=>({active:true,pushManager:{getSubscription:async()=>null}});
   });
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/cloud-config.json',route=>route.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
   await page.route(endpoint,route=>{
    const req=route.request().postDataJSON();
    const reply=data=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
    const member={id:'fixture',name:'春風',role,mealAttendance:true,mealAttendanceRevision:2,attendanceReminderRevision:1};
    switch(req.action){
     case 'session':return reply({member});
     case 'read':return reply({doc:{revision:1,items:req.name==='events'?[plan]:req.name==='rehearsals'?[practice]:req.name==='history'?[{id:'past',date:'2026-10-11',kind:'定期落語会',occasion:'秋の落語会',pieces:{'勇水':'寿限無'},note:'',audienceCount:62}]:[]}});
     case 'seedHistory':return reply({seed:{names:[],records:[]}});
     case 'roster':return reply({members:[member]});
     case 'pushConfig':return reply({allowed:true});
     case 'planAttendanceRead':return reply({checkedAttendanceSave:1,own:{status:'出席',mealStatus:'未回答',comment:''},present:['春風'],mealPresent:[],meal:{state:'none',name:'食事会',details:''}});
     case 'attendanceRead':return reply({rows:[]});
     default:return reply({});
    }
   });
   const bar=page.locator('body > .return-bar');
   const menu=page.locator('.settings-dialog');
   const shot=async name=>{
    await page.evaluate(()=>document.fonts.ready);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
     [...document.querySelectorAll('dialog[open]')].every(d=>d.scrollWidth<=d.clientWidth+1)));
    await page.screenshot({path:dir+'/'+name+'.png'});
   };
   const check=async root=>{
    const buttons=root.locator('button:visible');
    const home=await bar.locator('.quote-link').count();
    assert.deepEqual(await buttons.allTextContents(),root!==bar?['閉じる']:[
     ...(home?[]:['← 戻る']),...(role==='admin'?['管理']:[]),...(home?['名言']:[]),'最新に更新','設定']);
    assert(await buttons.evaluateAll(list=>list.every(b=>b.getBoundingClientRect().height>=36)));
   };
   await page.goto(base.href);
   await page.locator('#opening-quote button').click();
   await page.locator('.event-card').first().waitFor();
   await check(bar);
   assert(!await page.locator('.top').isVisible());
   if(role==='admin'){
    for(const enabled of [false,true]){
     if(enabled)await bar.locator('[data-management-mode]').click();
     assert.equal(await page.locator('#new-event').isVisible(),enabled);
     await shot(enabled?'02-event-admin':'01-event-normal');
     await bar.locator('#settings-open').click();
     await menu.locator('[data-push-toggle]').waitFor();
     await menu.getByText('出欠リマインド',{exact:true}).waitFor({state:'attached'});
     await check(menu.locator('.return-bar'));
     assert(await menu.locator('#settings-admin').isVisible());
     assert.equal(await menu.locator('#cloud-status').textContent(),'春風さん（管理者）でログイン中');
     assert(await menu.locator('#cloud-logout').evaluate(el=>!el.nextElementSibling));
     await menu.evaluate(d=>d.scrollTop=0);
     await shot(enabled?'06-settings-admin':'05-settings-normal');
     await menu.locator('[data-dismiss]').click();
     await page.waitForFunction(()=>!history.state?.notebookLayer);
    }
    await page.goto(new URL('rehearsals.html',base).href);
    const detail=page.locator('a[data-open-rehearsal]').first();
    await detail.waitFor();
    assert.equal((await detail.innerText()).replace(/\s+/g,' '),'稽古ネタ・メモ （なし）');
    const edit=page.locator('.member-home [data-card-practice]');
    assert(!await edit.isVisible());
    assert.equal(await bar.locator('[data-management-mode]').getAttribute('aria-pressed'),'false');

    await page.locator('.member-home [data-current=status]').waitFor();
    await shot('07-rehearsal');
    await bar.locator('[data-management-mode]').click();
    assert((await detail.boundingBox()).height>=48);
    assert(await edit.isVisible());
   }else{
    await shot('08-event-member');
    await page.goto(new URL('history.html',base).href);
    await page.locator('#body [data-record-id=past]').waitFor();
    await check(bar);
    const filter=page.locator('details.record-filters');
    const button=filter.locator('summary').first();
    assert(!await filter.evaluate(el=>el.open));
    assert((await button.boundingBox()).height>=48);
    await shot('03-filter-closed');
    await button.click();
    await filter.locator('#download').waitFor();
    await button.evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-72));
    await shot('04-filter-open');
    await page.setViewportSize({width:320,height:740});
    await check(bar);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log('PASS unified navigation, account mode, logout order, member filters and rehearsal detail at mobile widths');
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
