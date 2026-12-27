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
   page.on('pageerror',console.error);page.setDefaultTimeout(30000);
   const event=type==='event';
   const item={id:'demo-plan',date:event?'2099-04-16':'2099-04-15',time:'10:00',venue:'市民会館',title:event?'春の寄席':'前日準備',
    performers:[],checklist:[{label:'受付',done:false}],practices:[],notes:'',memo:'',...(event?{eventAttendance:true,meal:{name:'打ち上げ',state:'planned',details:''}}:{})};
   const own={status:'未回答',comment:'',mealStatus:'未回答'};
   let helpers={count:0,note:'',revision:0};
   await page.addInitScript(()=>localStorage.setItem('yuitei.session','demo'));
   await page.route('**/cloud-config.json',r=>r.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
   await page.route(endpoint,route=>{
    const req=route.request().postDataJSON();
    const send=data=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
    const member={id:'demo',name:'小春',role:'editor',mealAttendance:true,mealAttendanceRevision:2};
    if(req.action==='session')return send({member});
    if(req.action==='roster')return send({members:[member]});
    if(req.action==='read')return send({doc:{items:req.name===type+'s'?[item]:[],revision:1}});
    if(req.action==='planAttendanceRead'||req.action.startsWith('planAttendanceSave')){
     for(const field of ['status','mealStatus'])if(req[field])own[field]=req[field];
     if(req.helpers)helpers={...req.helpers,revision:helpers.revision+1};
     const people=[{...member,...own,changes:[]},{id:'peer',name:'若葉',status:'出席',mealStatus:'未定',changes:[]}];
     return send({own,access:{state:'open'},people,helpers,checkedAttendanceSave:1,meal:item.meal,
      present:people.filter(row=>row.status==='出席').map(row=>row.name),mealPresent:[]});
    }
    return send({});
   });
   await page.goto(new URL((event?'':'rehearsals.html')+'?attendance=demo-plan',base).href);
   const card=page.locator('.attendance-destination notebook-attendance');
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
   await card.getByText('その他の人数を入力').click();
   await card.locator('[name=count]').fill(event?'3':'1');
   await card.locator('[name=note]').fill('受付のお手伝い');
   await card.getByText('その他を保存').click();
   await card.getByText(event?'公演のお弁当　合計5人':'稽古のお弁当　合計3人').waitFor();
   assert.equal(helpers.note,'受付のお手伝い');
   await card.getByText('その他の人数を入力').click();
   await card.locator('[data-helpers]').evaluate(el=>el.scrollIntoView({block:'end'}));
   assert(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await page.screenshot({path:'test-artifacts/'+type+'-390.png'});
   await page.close();
  }
 }finally{await browser.close()}
})();
