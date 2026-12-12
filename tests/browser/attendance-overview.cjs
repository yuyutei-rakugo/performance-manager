const assert=require('node:assert/strict');
const {mkdir}=require('node:fs/promises');
const {chromium,devices}=require('playwright');
const base=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(base.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/overview-fixture/exec';
const event={id:'event-meal',date:'2099-12-20',time:'14:00',title:'第六回 結友亭落語会',
 venue:'会館',memo:'',performers:[],checklist:[{label:'準備',done:false}],meal:{state:'planned',name:'打ち上げ',details:''}};
const practice={id:'practice-meal',date:'2099-12-15',time:'14:00',title:'師匠稽古',
 venue:'会場',notes:'',practices:[],meal:{state:'planned',name:'食事会',details:''}};
const field=(kind,label,state='unanswered')=>({kind,label,state});

async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  await mkdir('test-artifacts',{recursive:true});
  for(const width of [320,360,390]){
   const context=await browser.newContext({...devices['Pixel 7'],viewport:{width,height:740},serviceWorkers:'block'});
   try{
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>localStorage.setItem('yuitei.session','overview-fixture'));
    await page.route('**/cloud-config.json',route=>route.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
    let lastStamp=0,failSave=true,delayRead,releaseRead,oldReadStarted;
    let practicePending=true;
    const own={mealStatus:'未回答',comment:''};
    const overview=()=>({asOf:++lastStamp,items:[
     ...(practicePending?[{...practice,type:'rehearsal',fields:[field('practice','稽古',width===320?'tentative':'answered'),field('meal','食事会')]}]:[]),
     ...(own.mealStatus==='未回答'?[{...event,type:'event',fields:[field('meal','打ち上げ')]}]:[])
    ],...(width===320?{tentativeItems:[]}:{})});
    await page.route(endpoint,async route=>{
     const req=route.request().postDataJSON();
     const send=data=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
     switch(req.action){
      case 'session':return send({member:{id:'fixture',name:'模擬会員',role:'viewer',mealAttendance:true,mealAttendanceRevision:2}});
      case 'usageRecord':return send({});
      case 'roster':return send({members:[{name:'模擬会員'}]});
      case 'read':{
       const snapshot={doc:{revision:1,items:req.name==='events'?[event]:[practice]},attendanceOverview:overview()};
       if(delayRead){delayRead=false;await new Promise(resolve=>{releaseRead=resolve;oldReadStarted()})}
       assert.equal(req.attendanceOverview,true);
       return send(snapshot);
      }
      case 'planAttendanceRead':return send({checkedAttendanceSave:1,access:{state:'open'},own,present:[],mealPresent:[],mealGeneration:0,writable:true});
      case 'planAttendanceSaveFromLink':case 'planAttendanceSaveChecked':
       if(failSave){failSave=false;return send({ok:false,error:'模擬通信失敗'})}
       own.mealStatus=req.mealStatus;
       return send({checkedAttendanceSave:1,own,present:[],mealPresent:[],mealGeneration:0,writable:true,attendanceOverview:overview()});
      default:throw Error('Unexpected request: '+req.action);
     }
    });
    await page.clock.install();
    await page.goto(base.href);
    const panel=page.locator('#attendance-overview');
    const summary=panel.locator('summary');
    await summary.getByText('未回答 2件').waitFor();
    assert.equal(await panel.locator('details').getAttribute('open'),null);
    assert(await page.locator('main .tabs').isVisible());
    await page.screenshot({path:`test-artifacts/attendance-overview-collapsed-${width}.png`});
    await summary.click();
    if(width===390){
     for(let repeat=0;repeat<2;repeat++){
      await page.reload();
      await panel.locator('details[open] li').first().waitFor();
     }
    }
    assert.equal(await panel.getByText('稽古 未定',{exact:true}).isVisible(),width===320);
    await page.addStyleTag({content:'html { font-size: 200% !important; }'});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:`test-artifacts/attendance-overview-200pct-${width}.png`});
    await page.addStyleTag({content:'html { font-size: 100% !important; }'});
    assert.equal(await panel.locator('li strong').first().textContent(),'12月15日　師匠稽古');
    assert.equal(await panel.getByRole('link',{name:/食事会 未回答.*回答を開く/}).getAttribute('href'),new URL('rehearsals.html?attendance=practice-meal',base).href);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:`test-artifacts/attendance-overview-${width}.png`});
    if(width===320){
     await panel.getByRole('link',{name:/打ち上げ 未回答.*回答を開く/}).click();
     const form=page.locator('.attendance-destination notebook-attendance');
     await form.getByRole('button',{name:'回答を保存する'}).waitFor();
     await page.screenshot({path:'test-artifacts/attendance-destination-320.png'});
     await form.locator('[data-field=mealStatus][value=出席]').click();
     const save=form.getByRole('button',{name:'回答を保存する'});
     await save.click();
     await form.getByText(/模擬通信失敗/).waitFor();
     assert(await panel.getByText('未回答 2件').isVisible());
     assert.equal(await form.locator('[data-field=mealStatus][value=出席]').getAttribute('aria-pressed'),'true');
     const oldRead=new Promise(resolve=>{oldReadStarted=resolve;delayRead=true});
     await page.clock.fastForward(61000);
     await oldRead;
     await save.click();
     await panel.getByRole('link',{name:/食事会 未回答.*回答を開く/}).waitFor();
     const oldResponse=page.waitForResponse(response=>response.url()===endpoint&&response.request().postDataJSON().action==='read');
     releaseRead();
     await oldResponse;
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     assert.equal(await panel.getByRole('link',{name:/打ち上げ 未回答.*回答を開く/}).count(),0);
    }
    if(width!==320){
     if(width===360)await summary.click();
     own.mealStatus='出席';
     await page.reload();
     await panel.getByRole('link',{name:/食事会 未回答/}).waitFor();
     assert.equal(await panel.locator('summary').isVisible(),false);
     if(width===360){
      const practiceLink=panel.getByRole('link',{name:/食事会 未回答/});
      const firstTab=page.locator('#list-tab');
      const refresh=async()=>{
       const read=page.waitForResponse(response=>response.url()===endpoint&&response.request().postDataJSON().action==='read');
       await page.clock.fastForward(61000);
       await read;
      };
      await firstTab.focus();
      await page.keyboard.press('Shift+Tab');
      assert(await practiceLink.evaluate(link=>link===document.activeElement));

      own.mealStatus='未回答';
      await refresh();
      await summary.getByText('未回答 2件').waitFor();
      await page.screenshot({path:'test-artifacts/attendance-focus-one-to-many.png'});
      assert(await summary.evaluate(node=>node===document.activeElement),'one to many moves focus to the collapsed summary');
      await page.keyboard.press('Tab');
      assert(await firstTab.evaluate(node=>node===document.activeElement));

      await page.keyboard.press('Shift+Tab');
      own.mealStatus='出席';
      await refresh();
      await practiceLink.waitFor();
      assert(await practiceLink.evaluate(link=>link===document.activeElement),'many to one moves focus to the remaining response');

      own.mealStatus='未回答';
      await refresh();
      await summary.waitFor();
      assert(await summary.evaluate(node=>node===document.activeElement));
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      assert(await practiceLink.evaluate(link=>link===document.activeElement));
      practicePending=false;
      await refresh();
      const eventLink=panel.getByRole('link',{name:/打ち上げ 未回答/});
      await eventLink.waitFor();
      assert(await eventLink.evaluate(link=>link===document.activeElement),'a removed expanded response moves focus to the remaining response');

      own.mealStatus='出席';
      await refresh();
      await panel.waitFor({state:'hidden'});
      assert(await firstTab.evaluate(node=>node===document.activeElement),'the final response moves focus to navigation');

      const outside=page.locator('#calendar-tab');
      await page.keyboard.press('Tab');
      assert(await outside.evaluate(node=>node===document.activeElement));
      practicePending=true;
      await refresh();
      await practiceLink.waitFor();
      assert(await outside.evaluate(node=>node===document.activeElement),'a new response does not steal focus from outside the panel');
      console.log('PASS attendance overview keyboard focus for zero, one and multiple responses');
     }
    }
    assert.deepEqual(errors,[]);
   }finally{await context.close()}
  }
 }finally{await browser.close()}
 console.log('PASS attendance overview, save failure, stale response and mobile 320/360/390px');
}
main().catch(error=>{console.error(error);process.exitCode=1});
