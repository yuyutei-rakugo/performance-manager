// v20261230-gather1
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {execFileSync}=require('node:child_process');
const {readFileSync}=require('node:fs');

const base=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(base.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/link-fixture/exec';
const meal={state:'planned',name:'模擬食事会',details:''};
const practice={id:'practice-one',date:'2099-12-13',title:'師匠稽古',time:'14:00',gatherTime:'12:00',venue:'模擬会館',notes:'',meal};
const second={...practice,id:'practice-two',date:'2099-12-14'};
const event={...practice,id:'event-one',title:'模擬公演',performers:[],checklist:[{label:'準備',done:false}],memo:''};
const own={id:'viewer',name:'模擬会員',role:'viewer',mealAttendance:true,mealAttendanceRevision:2};
const route=(type,id,legacy=false)=>{
 const url=new URL(type==='rehearsal'?'rehearsals.html':'./',base);
 if(legacy)url.searchParams.set('v','20261207-pr80final');
 url.searchParams.set('attendance',id);
 return url.href;
};

async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  let expired=false,closed=false,ineligible=false,unreachable=false,writes=0;
  let comment='',deepReads=0,date=practice.date,role='viewer',oldGas=false;
  const errors=[];
  const context=await browser.newContext({viewport:{width:320,height:850},serviceWorkers:'block'});
  const page=await context.newPage();
  await require('./open-notebook.js')(page);
  page.setDefaultTimeout(7000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/cloud-config.json',route=>route.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
  await page.route(endpoint,route=>{
   const req=route.request().postDataJSON();
   const reply=data=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
   if(req.action!=='login'&&(expired||req.token!=='fixture'))return reply({ok:false,error:'ログインの期限が切れました。再ログインしてください。'});
   switch(req.action){
    case 'login':expired=false;return reply({token:'fixture',member:{...own,role}});
    case 'session':return reply({member:{...own,role}});
    case 'read':
     return reply({doc:{revision:1,items:req.name==='events'?[event]:[{...practice,date},second]}});
    case 'roster':return reply({members:[own]});
    case 'usageRecord':return reply({});
    case 'planAttendanceRead':
     if(req.deepLink){
      deepReads++;
      if(ineligible)return reply({ok:false,error:'この予定を表示できません。'});
      if(unreachable)return route.abort();
     }
     return reply({checkedAttendanceSave:1,...(!oldGas?{access:{state:closed?'closed':'open'}}:{}),writable:!closed,meal,
      own:{status:'未回答',mealStatus:'未定',comment},present:[],mealPresent:[],...(role==='admin'?{people:[]}:{})});
    case 'planAttendanceSaveFromLink':
     if(oldGas)return reply({ok:false,error:'この操作は利用できません。'});
     writes++;comment=req.comment;
     return reply({checkedAttendanceSave:1,access:{state:'open'},own:{status:'未回答',mealStatus:'未定',comment},present:[],mealPresent:[]});
    case 'planAttendanceSaveChecked':writes++;return reply({});
    default:return reply({ok:false,error:'試験対象外'});
   }
  });
  const destination=page.locator('.attendance-destination');
  async function login(){
   const dialog=page.locator('dialog[open]');
   if(!await dialog.count())await destination.getByRole('button',{name:'会員ログイン'}).click();
   await dialog.locator('[name=memberName]').fill(own.name);
   await dialog.locator('[name=pin]').fill('1234');
   await dialog.getByRole('button',{name:'ログイン',exact:true}).click();
  }
  await page.goto(route('rehearsal',practice.id,true));
  await destination.getByText('回答するには会員ログインしてください。').waitFor();
  assert.equal(deepReads,0);
  await login();
  await destination.getByText('2099/12/13　師匠稽古',{exact:true}).waitFor();
  await destination.locator('[data-current=mealStatus]').getByText('自分の回答：未定').waitFor();
  assert.equal(deepReads,1);
  await destination.locator('textarea').fill('移動中の入力');
  await destination.locator('textarea').blur();
  await destination.getByText(/保存しました /).waitFor();
  await page.evaluate(url=>{
   const link=document.createElement('a');
   link.href=url;
   link.dataset.attendanceLink='';
   document.body.append(link);
   link.click();
   link.remove();
  },route('rehearsal',second.id));
  await destination.getByText('2099/12/14　師匠稽古',{exact:true}).waitFor();
  await page.goBack();
  assert.equal(await destination.locator('textarea').inputValue(),'移動中の入力');
  await destination.getByRole('button',{name:'帳面に戻る'}).click();
  await destination.waitFor({state:'hidden'});
  assert.equal(writes,1);
  console.log('PASS signed-out and legacy links resume after login, latest answer displayed, same-page route and back preserve auto-saved comments');

  page.once('dialog',dialog=>dialog.accept());
  await page.goto(route('event',event.id));
  await destination.getByText('2099/12/13　模擬公演',{exact:true}).waitFor();
  assert.equal(await destination.locator('[data-field=status]').count(),0);
  await destination.locator('[data-field=mealStatus]').first().waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  closed=true;
  await page.reload();
  await destination.getByText('この予定の出欠は受け付けていません。').waitFor();
  assert.equal(await destination.locator('[data-submit]').count(),0);
  closed=false;
  oldGas=true;
  await page.reload();
  await destination.getByText(/回答の受付状態を確認できません/).waitFor();
  assert.equal(await destination.locator('[data-submit]').count(),0);
  await page.locator('.event-card [data-field=mealStatus]').first().waitFor();
  const currentModule=readFileSync(require.resolve('../../meal-attendance.js'),'utf8');
  const oldModule=execFileSync('git',['show','db325697440b7a02ec3f7859ab145477b0319a13:meal-attendance.js'],{encoding:'utf8'})
   .replace(/(attendance-link|cloud)\.js\?v=[\w-]+/g,(_,name)=>
    currentModule.match(new RegExp(name+'[.]js[?]v=[\\w-]+'))[0]);
  const oldFrontend=route=>route.fulfill({contentType:'text/javascript',body:oldModule});
  await page.route('**/meal-attendance.js?*',oldFrontend);
  await page.reload();
  await destination.locator('[data-submit]').waitFor();
  oldGas=false;
  await page.reload();
  await destination.locator('[data-submit]').waitFor();
  await page.unroute('**/meal-attendance.js?*',oldFrontend);
  await page.reload();
  await destination.locator('[data-field=mealStatus]').first().waitFor();
  oldGas=true;
  await destination.locator('[data-field=mealStatus][value=出席]').click();

  await destination.getByText(/共通保存がこの版の出欠保存に対応していません/).waitFor();
  assert.equal(writes,1,'old GAS activated after form load must reject the dedicated save action');
  oldGas=false;
  console.log('PASS mixed old/new attendance form and GAS capabilities, rollback after read');
  ineligible=true;
  await page.reload();
  await destination.getByText('この予定を表示できません。').waitFor();
  assert.equal(await destination.getByText('模擬公演',{exact:false}).count(),0);
  ineligible=false;
  unreachable=true;
  await page.reload();
  await destination.getByText(/出欠を取得できませんでした/).waitFor();
  unreachable=false;
  await destination.getByRole('button',{name:'再試行'}).click();
  await destination.locator('[data-field=mealStatus]').first().waitFor();
  for(const invalid of ['fixture%0A','fixture&attendance=fixture','constructor','']){
   await page.goto(new URL('?attendance='+invalid,base).href);
   await destination.getByText('出欠リンクを確認してください。').waitFor();
  }
  await page.goto(route('event','removed'));
  await destination.getByText('この予定を表示できません。').waitFor();
  expired=true;
  await page.goto(route('rehearsal',practice.id));
  await destination.getByText('回答するには会員ログインしてください。').waitFor();
  date='2099-12-21';
  await login();
  await destination.getByText('2099/12/21　師匠稽古',{exact:true}).waitFor();
  assert.equal(writes,1);
  console.log('PASS event meal only, closed, inaccessible, invalid, missing, failed fetch retry, renewed session and rescheduled link');

  role='admin';
  await page.evaluate(()=>sessionStorage.clear());
  await page.reload();
  await page.locator("body > nav [data-management-mode]").click();
  await destination.locator('[data-manage] > summary').click();
  await destination.getByText('出欠の回答をお願いする',{exact:true}).click();
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:base.origin});
  await destination.getByRole('button',{name:'回答リンクをコピー'}).click();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),route('rehearsal',practice.id));
  await destination.getByRole('button',{name:'LINE用の文をコピー'}).click();
  const message=await page.evaluate(()=>navigator.clipboard.readText());
  assert.match(message,/集合 12:00/);
  assert.match(message,/「未定」で大丈夫です/);
  assert(message.endsWith(route('rehearsal',practice.id)));
  await page.evaluate(()=>{
   window.open=url=>{window.lineShareUrl=url};
   navigator.clipboard.writeText=async()=>{throw Error('unavailable')};
  });
  await destination.getByRole('button',{name:'LINEで共有'}).click();
  const shared=new URL(await page.evaluate(()=>window.lineShareUrl));
  assert.equal(shared.origin,'https://line.me');
  assert.equal(shared.searchParams.get('text'),message);
  await destination.getByRole('button',{name:'回答リンクをコピー'}).click();
  const fallback=destination.locator('[data-copy-fallback] textarea');
  assert.equal(await fallback.inputValue(),route('rehearsal',practice.id));
  assert.equal(await fallback.evaluate(field=>field.selectionEnd-field.selectionStart),route('rehearsal',practice.id).length);
  assert.deepEqual(errors,[]);
  console.log('PASS manager copies canonical URL and LINE text, opens matching LINE share URL and falls back to selected text');
 }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
