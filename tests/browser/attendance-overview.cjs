const assert=require('node:assert/strict');
const {mkdir,writeFile}=require('node:fs/promises');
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
  const heights=[];
  for(const width of [320,360,390]){
   const context=await browser.newContext({...devices['Pixel 7'],viewport:{width,height:740},serviceWorkers:'block'});
   try{
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>localStorage.setItem('yuitei.session','overview-fixture'));
    await page.route('**/cloud-config.json',route=>route.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
    let lastStamp=0,failSave=true,delayRead,releaseRead,oldReadStarted;
    let legacy=false;
    const answers={
     [event.id]:{mealStatus:'未回答',comment:''},
     [practice.id]:{status:'出席',mealStatus:'未回答',comment:''},
    };
    const plans=[
     {...practice,type:'rehearsal',label:'食事会'},
     {...event,type:'event',label:'打ち上げ'},
    ];
    const overview=()=>{
     const matching=(value,state)=>plans.filter(plan=>answers[plan.id].mealStatus===value)
      .map(plan=>({...plan,fields:[field('meal',plan.label,state)]}));
     return {asOf:++lastStamp,items:matching('未回答','unanswered'),
      ...(legacy?{}:{tentativeItems:matching('未定','tentative')})};
    };
    await page.route(endpoint,async route=>{
     const req=route.request().postDataJSON();
     const own=answers[req.id];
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
    const collapsed=(await panel.boundingBox()).height;
    assert.equal(await panel.locator('details').getAttribute('open'),null);
    assert(await page.locator('main .tabs').isVisible());
    await page.screenshot({path:`test-artifacts/attendance-overview-collapsed-${width}.png`});
    await summary.click();
    await page.addStyleTag({content:'html { font-size: 200% !important; }'});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:`test-artifacts/attendance-overview-200pct-${width}.png`});
    await page.addStyleTag({content:'html { font-size: 100% !important; }'});
    heights.push({width,collapsed,expanded:(await panel.boundingBox()).height});
    assert.equal(await panel.locator('strong').first().textContent(),'12/15　師匠稽古');
    assert.equal(await panel.getByRole('link',{name:'師匠稽古 食事会 未回答'}).getAttribute('href'),new URL('rehearsals.html?attendance=practice-meal',base).href);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:`test-artifacts/attendance-overview-${width}.png`});
    if(width===320){
     await panel.getByRole('link',{name:'第六回 結友亭落語会 打ち上げ 未回答'}).click();
     const form=page.locator('.attendance-destination notebook-attendance');
     await form.getByRole('button',{name:'回答を保存する'}).waitFor();
     await page.screenshot({path:'test-artifacts/attendance-destination-320.png'});
     if(!await panel.locator('details').evaluate(node=>node.open))await summary.click();
     await form.locator('[data-field=mealStatus][value=未定]').click();
     const save=form.getByRole('button',{name:'回答を保存する'});
     await save.click();
     await form.getByText(/模擬通信失敗/).waitFor();
     assert(await summary.getByText('未回答 2件').isVisible());
     assert.equal(await form.locator('[data-field=mealStatus][value=未定]').getAttribute('aria-pressed'),'true');
     await save.click();
     await summary.getByText('未定 1件').waitFor();
     assert(await panel.getByRole('link',{name:/打ち上げ 未定/}).isVisible());
     await form.locator('[data-field=mealStatus][value=出席]').click();
     const oldRead=new Promise(resolve=>{oldReadStarted=resolve;delayRead=true});
     await page.clock.fastForward(61000);
     await oldRead;
     await save.click();
     await panel.getByRole('link',{name:'師匠稽古 食事会 未回答'}).waitFor();
     const oldResponse=page.waitForResponse(response=>response.url()===endpoint&&response.request().postDataJSON().action==='read');
     releaseRead();
     await oldResponse;
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     await summary.getByText('未回答 1件').waitFor();
     assert.equal(await panel.getByRole('link',{name:/打ち上げ/}).count(),0);
     assert.equal(await panel.locator('details').evaluate(node=>node.open),true);
     answers[event.id].mealStatus='未定';
     legacy=true;
     await page.reload();
     await summary.getByText('未回答 1件').waitFor();
     assert.equal(await summary.getByText(/未定/).count(),0);
     assert(await panel.getByRole('link',{name:/食事会 未回答/}).isVisible());
     await page.screenshot({path:'test-artifacts/legacy-overview-320.png'});

     answers[event.id].mealStatus='未回答';
     legacy=false;
     await page.reload();
     await summary.getByText('未定 0件').waitFor();
     await panel.getByRole('link',{name:/食事会 未回答/}).click();
     await page.waitForURL('**/rehearsals.html?attendance=practice-meal');
     await form.locator('[data-field=mealStatus][value=未定]').click();
     await save.click();
     await page.locator('.attendance-destination [data-back]').click();
     assert(await panel.getByRole('link',{name:/食事会 未定/}).isVisible());
     assert(await summary.evaluate(node=>node===document.activeElement));
     await panel.getByRole('link',{name:/打ち上げ 未回答/}).click();
     await page.waitForURL('**/?attendance=event-meal');
     await form.locator('[data-field=mealStatus][value=欠席]').click();
     await save.click();
     await page.locator('.attendance-destination [data-back]').click();
     assert(await panel.getByRole('link',{name:/食事会 未定/}).isVisible());
     assert(await summary.evaluate(node=>node===document.activeElement));
     await summary.getByText('未回答 0件').waitFor();
     await page.screenshot({path:'test-artifacts/cross-page-overview-320.png'});
     await summary.click();
     await page.reload();
     const direct=panel.getByRole('link',{name:/食事会 未定/});
     await direct.waitFor();
     assert.equal(await summary.isVisible(),false);
     assert((await direct.boundingBox()).height>=44);
     await page.screenshot({path:'test-artifacts/single-attendance-overview-320.png'});
     await direct.click();
     await page.waitForURL('**/rehearsals.html?attendance=practice-meal');
     await form.locator('[data-submit]').waitFor();
    }
    assert.deepEqual(errors,[]);
   }finally{await context.close()}
  }
  await writeFile('test-artifacts/attendance-overview-heights.json',JSON.stringify(heights,null,2)+'\n');
 }finally{await browser.close()}
 console.log('PASS attendance overview, save failure, stale response and mobile 320/360/390px');
}
main().catch(error=>{console.error(error);process.exitCode=1});
