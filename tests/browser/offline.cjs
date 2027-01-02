const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(12000);
  const endpoint='https://script.google.com/macros/s/offline/exec';
  await page.addInitScript(()=>localStorage.setItem('yuitei.session','test'));
  await page.route('**/cloud-config.json',r=>r.fulfill({json:{provider:'apps-script',enabled:true,endpoint}}));
  await page.route(endpoint,r=>{
   const req=r.request().postDataJSON();
   const data=req.action==='session'?{member:{id:'1',name:'例',role:'viewer'}}:
    req.action==='read'?{doc:{revision:1,items:[{id:'1',title:'春の会',date:'2028-01-01',venue:'会館',time:'',memo:'',checklist:[{label:'受付',done:false}],performers:[]}]},
     companion:req.offlineList?[{date:'2028-01-02',title:'自主稽古'}]:[]}: {};
   return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
  });
  await page.goto('http://127.0.0.1:8151/');
  await page.waitForFunction(()=>navigator.serviceWorker.controller&&localStorage.getItem('yuitei.offline'));
  await page.context().setOffline(true);
  await page.reload();
  await page.getByText(/自主稽古/).waitFor();
  assert.match(await page.locator('main').innerText(),/春の会/);
  assert.equal(await page.getByText(/時点の内容/).count(),2);
  await page.evaluate(()=>localStorage.removeItem('yuitei.offline'));
  await page.reload();
  assert.equal(await page.locator('main').innerText(),'保存済みの予定がありません。電波のある場所で一度開いてから、もう一度お試しください。');
  console.log('PASS offline navigation, dated event and rehearsal lists, empty cache');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
