const assert=require('node:assert/strict');
const {mkdir}=require('node:fs/promises');
const {chromium,devices}=require('playwright');
const base=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(base.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/meal-fixture/exec';
const plan={id:'meal-event',date:'2099-12-13',time:'14:00',title:'模擬公演',venue:'会館',memo:'',
 performers:[],checklist:[{label:'準備',done:false}],meal:{state:'planned',name:'食事会',details:'会館の近くで17時から'}};
async function test(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  for(const device of ['Pixel 7','iPhone 13']){
   const context=await browser.newContext({...devices[device],viewport:{width:320,height:700},serviceWorkers:'block'});
   try{
    const page=await context.newPage();
    const failures=[];
    page.on('pageerror',error=>failures.push(error.message));
    const own={status:'未回答',mealStatus:'未回答',comment:''};
    let fail=true, releaseSave, startedSave, mealGeneration=0, resetPending=false;
    const saving=new Promise(resolve=>{startedSave=resolve});
    const pending=new Promise(resolve=>{releaseSave=resolve});
    await page.addInitScript(()=>localStorage.setItem('yuitei.session','fixture'));
    await page.route('**/cloud-config.json',r=>r.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
    await page.route(endpoint,async route=>{
     const req=route.request().postDataJSON();
     const respond=data=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
     switch(req.action){
      case 'session':return respond({member:{id:'fixture',name:'模擬会員',role:'viewer',mealAttendance:true,mealAttendanceRevision:2}});
      case 'read':return respond({doc:{revision:1,items:req.name==='events'?[plan]:[]}});
      case 'usageRecord':return respond({});
      case 'planAttendanceRead':return respond({access:{state:'open'},checkedAttendanceSave:1,own,present:[],mealPresent:[],mealGeneration});
      case 'planAttendanceSaveFromLink':case 'planAttendanceSaveChecked':
       if(resetPending){
        resetPending=false;
        mealGeneration++;
        own.mealStatus='未回答';
       }
       if(req.mealStatus&&(req.mealGeneration??0)!==mealGeneration)return respond({ok:false,error:'食事会の出欠が取り直されています。'});
       if(fail){fail=false;return respond({ok:false,error:'模擬通信失敗'})}
       if(req.comment==='遅れて参加します。'){startedSave();await pending}
       for(const field of ['status','mealStatus','comment'])if(req[field]!==undefined)own[field]=req[field];
       return respond({checkedAttendanceSave:1,own,present:[],mealPresent:['模擬会員'],mealGeneration});
      default:throw Error('Unexpected API action: '+req.action);
     }
    });
    await page.goto(new URL('?attendance=meal-event',base).href);
    const card=page.locator('.attendance-destination notebook-attendance');
    const save=card.getByRole('button',{name:'回答を保存する'});
    await save.waitFor();
    assert(await save.isDisabled());
    const comment=card.locator('textarea');
    await comment.fill('一時入力');
    assert(await save.isEnabled());
    await comment.fill('');
    assert(await save.isDisabled());
    await card.locator('[data-field=mealStatus][value=出席]').click();
    await card.locator('textarea').fill('遅れて参加します。');
    const warning=page.waitForEvent('dialog',{timeout:5000}).then(async dialog=>{
     assert.equal(dialog.type(),'beforeunload');
     await dialog.dismiss();
    });
    const reload=page.reload({timeout:5000}).catch(error=>{
     assert.match(error.message,/ERR_ABORTED|navigation.*aborted|Timeout 5000ms exceeded/i);
    });
    await Promise.all([warning,reload]);
    assert.equal(await comment.inputValue(),'遅れて参加します。');
    await save.click();
    await card.getByText(/模擬通信失敗/).waitFor();
    assert.equal(await card.locator('textarea').inputValue(),'遅れて参加します。');
    assert.equal(own.mealStatus,'未回答');
    await save.click();
    await saving;
    assert(await card.getByRole('button',{name:'保存中…'}).isDisabled());
    await comment.fill('通信中に追加した入力');
    releaseSave();
    await card.getByText('未保存の変更があります。').waitFor();
    assert.equal(await comment.inputValue(),'通信中に追加した入力');
    assert.equal(own.comment,'遅れて参加します。');
    await save.click();
    await card.getByRole('button',{name:'✓ 保存済み'}).waitFor();
    assert.equal(own.comment,'通信中に追加した入力');
    assert.equal(own.status,'未回答');
    assert.equal(own.mealStatus,'出席');
    assert.equal(await card.locator('summary:visible').count(),0,'一般会員には打ち上げの回答一覧を表示しない');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(failures,[]);
    await mkdir('test-artifacts',{recursive:true});
    await page.screenshot({path:'test-artifacts/meal-'+device.replaceAll(' ','-')+'.png'});
    const absent=card.locator('[data-field=mealStatus][value=欠席]');
    await absent.click();
    resetPending=true;
    await save.click();
    await card.getByText(/取り直されています/).waitFor();
    assert.equal(await absent.getAttribute('aria-pressed'),'true');
    assert.equal(own.mealStatus,'未回答');
    await save.click();
    await card.getByText(/取り直されています/).waitFor();
    assert.equal(own.mealStatus,'未回答');
    await absent.click();
    await save.click();
    await card.getByRole('button',{name:'✓ 保存済み'}).waitFor();
    assert.equal(own.mealStatus,'欠席');

   }finally{await context.close()}
  }
 }finally{await browser.close()}
 console.log('PASS meal-only response, draft recovery, confirmed totals and a 320px layout');
}
test().catch(error=>{console.error(error);process.exitCode=1});
