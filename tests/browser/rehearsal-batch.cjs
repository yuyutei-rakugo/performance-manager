const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(base.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/rehearsal-batch/exec';
const items=Array.from({length:12},(_,i)=>({
 id:'practice-'+i,date:'2099-'+String(i+1).padStart(2,'0')+'-16',time:'14:00',title:'通常稽古',venue:'市民会館',notes:''
}));
function report(id){
 const own={status:id===items[0].id?'出席':'未回答',comment:''};
 return {own,checkedAttendanceSave:1,mainAttendance:true,helpers:{count:0},
  people:[{name:'小春',...own},{name:'若葉',status:'出席',comment:'参加します'}],present:['若葉'],mealPresent:[]};
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  for(const mode of ['legacy','batch','partial','rollback']){
   const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
   await require('./open-notebook.js')(page);
   await page.addInitScript(()=>localStorage.setItem('yuitei.session','fixture'));
   await page.route('**/cloud-config.json',route=>route.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
   const batches=[],single=[];
   await page.route(endpoint,route=>{
    const req=route.request().postDataJSON();
    const send=data=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
    switch(req.action){
     case 'session':return send({member:{id:'demo',name:'小春',role:'viewer',mealAttendance:true,mealAttendanceRevision:2,rehearsalBatch:mode!=='legacy'}});
     case 'read':return send({doc:{items:req.name==='rehearsals'?items:[],revision:1}});
     case 'planAttendanceReadMany':
      batches.push(req.ids);
      if(mode==='rollback')return send({ok:false,error:'この操作は利用できません。'});
      return send({reports:req.ids.filter(id=>mode!=='partial'||id!=='practice-11').reverse().map(id=>({id,report:report(id)}))});
     case 'planAttendanceRead':single.push(req.id);return send(report(req.id));
     default:return send({});
    }
   });
   await page.goto(new URL('rehearsals.html',base).href);
   const cards=page.locator('notebook-attendance');
   await cards.nth(11).waitFor({state:'attached'});
   assert.equal(await page.locator('#attendance-overview').count(),0);
   if(mode==='legacy'){
    for(const card of await cards.all()){
     await card.scrollIntoViewIfNeeded();
     await card.locator('.quick-attendance').waitFor();
    }
    assert.equal(single.length,12);
    assert.equal(batches.length,0);
   }else{
    await cards.first().locator('.quick-attendance').waitFor();
    assert.deepEqual(batches.map(ids=>ids.slice().sort()),[items.map(i=>i.id).sort()]);
    assert.equal(single.length,mode==='rollback'?12:0);
    if(mode==='partial'){
     const retry=cards.last().getByRole('button',{name:'再試行'});
     await retry.waitFor();
     const input=cards.first().locator('textarea');
     await input.fill('入力途中');
     const y=await page.evaluate(()=>scrollY);
     await retry.evaluate(button=>button.click());
     await cards.last().locator('.quick-attendance').waitFor();
     assert.deepEqual(single,['practice-11']);
     assert.equal(await input.inputValue(),'入力途中');
     assert.equal(await page.evaluate(()=>scrollY),y);
    }
    await page.waitForFunction(()=>document.querySelectorAll('notebook-attendance .quick-attendance').length===12);
    assert.equal(await cards.first().locator('[data-field=status][value=出席]').getAttribute('aria-pressed'),'true');
    if(mode==='batch'){
     require('node:fs').mkdirSync('test-artifacts',{recursive:true});
     await page.screenshot({path:'test-artifacts/rehearsal-batch.png'});
    }
   }
   console.log('PASS',mode,{single:single.length,batches:batches.length});
   await page.close();
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
