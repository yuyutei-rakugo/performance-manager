const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const url='http://127.0.0.1:8151/rehearsals.html';
const endpoint='https://script.google.com/macros/s/names-fixture/exec';
const practice={id:'practice',title:'自主稽古',date:'2026-12-19',time:'14:00',venue:'中央会館',notes:'',meal:{state:'none',name:'食事会',details:''}};
const people=['春風','若葉','小鈴','青空','白雪'].map((name,i)=>({
 id:'m'+i,name,status:['出席','出席','欠席','未定','未回答'][i],mealStatus:'未回答',
 comment:i===1?'会場の鍵を持っていきます':i?'':'少し遅れます',changes:i?[]:[{field:'status',before:'未定',after:'出席',at:Date.now()}]
}));
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  for(const role of ['viewer','editor','admin']){
   const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
   page.setDefaultTimeout(7500);
   await page.clock.setFixedTime(new Date('2026-12-19T03:00:00Z'));
   await page.addInitScript(()=>localStorage.setItem('yuitei.session','fixture'));
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   const viewer=role==='viewer';
   const rows=viewer?people.map(({name,status,comment})=>({name,status,comment})):structuredClone(people);
   let hold=false,release;
   const gate=new Promise(resolve=>release=resolve);
   await page.route('**/cloud-config.json',async r=>{
    if(hold)await gate;
    await r.fulfill({json:{enabled:true,provider:'apps-script',endpoint}});
   });
   await page.route(endpoint,async r=>{
    const q=r.request().postDataJSON();
    if(hold)await gate;
    const send=data=>r.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
    if(q.action==='session')return send({member:{id:'m0',name:'春風',role,mealAttendance:true,mealAttendanceRevision:2}});
    if(q.action==='read')return send({doc:{revision:1,items:q.name==='rehearsals'?[practice]:[]}});
    if(q.action==='planAttendanceSaveChecked'){
     assert.equal(q.memberId,undefined);
     assert.equal(q.expected.comment,rows[0].comment);
     rows[0].comment=q.comment;
    }
    if(['planAttendanceRead','planAttendanceSaveChecked'].includes(q.action))return send({people:rows,own:{status:rows[0].status,comment:rows[0].comment},checkedAttendanceSave:1,meal:practice.meal,present:['春風','若葉'],mealPresent:[]});
    return send({members:[],previous:null});
   });
   const shot=name=>page.screenshot({path:'test-artifacts/pr3/'+name+'.png'});
   await page.goto(url);
   const card=page.locator('.member-home').first();
   await card.locator('[data-totals]').first().waitFor();
   if(viewer){
    hold=true;
    await page.reload({waitUntil:'domcontentloaded'});
    await card.getByText('中央会館',{exact:false}).first().waitFor();
    assert.equal(await page.locator('[data-field]:enabled').count(),0);
    assert(!await page.evaluate(()=>localStorage.getItem('yuitei.session.views.v1').includes('白雪')));
    await shot('startup');
    hold=false;release();
    await card.locator('[data-totals]').first().waitFor();
   }
   await card.locator('[data-open-rehearsal]').click();
   const dialog=page.locator('dialog[open]').first();
   const detail=dialog.locator('[data-breakdown=status]').first();
   await detail.locator('summary').click();
   for(const person of people)assert((await detail.innerText()).includes(person.name));
   assert((await detail.innerText()).includes('若葉：会場の鍵を持っていきます'));
   if(viewer){
    assert.equal(await dialog.locator('[data-manage],[data-history],[data-remind],[name=memberId]').count(),0);
    const input=dialog.locator('notebook-attendance textarea');
    assert.equal(await input.inputValue(),'少し遅れます');
    await input.fill('10分ほど遅れます');
    await input.blur();
    await detail.getByText('春風：10分ほど遅れます').waitFor();
    assert.equal(await input.inputValue(),'10分ほど遅れます');
    assert.equal(rows[0].comment,'10分ほど遅れます');
    await detail.evaluate(el=>el.scrollIntoView({block:'center'}));
    await shot(role);
   }else{
    const mode=dialog.locator('[data-management-mode]');
    if(await mode.getAttribute('aria-pressed')!=='true')await mode.click();
    const manage=dialog.locator('[data-manage]>summary');
    await manage.click();
    await dialog.locator('[data-history]').waitFor();
    assert.equal(await detail.locator('p.memo').filter({hasText:'少し遅れます'}).count(),1);
    assert.equal(await dialog.locator('[data-manage]').getByText('少し遅れます',{exact:false}).count(),0);
    await manage.evaluate(el=>el.scrollIntoView({block:'center'}));
    await shot(role);
   }
   assert.deepEqual(errors,[]);
   await page.close();
   console.log('PASS',role);
  }
 }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
