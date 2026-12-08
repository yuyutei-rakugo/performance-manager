const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const dom=new JSDOM('<dialog open><section data-push-settings><button data-push-toggle></button><button data-push-test></button><p role="status"></p></section></dialog>');
const menu=dom.window.document.querySelector('dialog');
const calls=[];
let subscribed=false;
const subscription={endpoint:'https://web.push.apple.com/token',toJSON:()=>({keys:{}})};
const notification={permission:'default',requestPermission:async()=>{calls.push('permission');return 'granted'}};
const context=vm.createContext({navigator:{userAgent:'Android',serviceWorker:{getRegistration:async()=>({active:true,pushManager:{getSubscription:async()=>subscribed?subscription:null,subscribe:async()=>{subscribed=true;return subscription}}})}},window:{PushManager:{},Notification:notification},Notification:notification,document:dom.window.document,Uint8Array,atob,matchMedia:()=>({matches:false})});
vm.runInContext(fs.readFileSync('push-settings.js','utf8').replace('export function','function'),context);
const cloud={state:{role:'viewer',provider:'apps-script'},push:async action=>{calls.push(action);if(action==='pushConfig')return {allowed:true,publicKey:'AAAA'};if(action==='pushStatus')return {enabled:subscribed};return {}}};
(async()=>{
 const open=context.mountPushSettings(menu,cloud);await open();
 menu.querySelector('[data-push-toggle]').click();
 await new Promise(resolve=>setImmediate(resolve));
 assert(calls.indexOf('permission')<calls.indexOf('pushEnable'));
 assert(calls.indexOf('pushEnable')<calls.indexOf('pushTest'));
 assert.match(menu.querySelector('[role=status]').textContent,/通知を押して/);
 assert.equal(menu.querySelector('[data-push-test]').hidden,false);
 context.navigator.userAgent='Mozilla/5.0 Android Line/15.1.0';
 const before=calls.length;
 await open();
 assert.equal(calls.length,before);
 assert.equal(menu.querySelector('[data-push-toggle]').hidden,true);
 assert.match(menu.querySelector('[role=status]').textContent,/ブラウザで開く/);
 console.log('PASS permission, registration, automatic test order and member confirmation instructions');
})().catch(e=>{console.error(e);process.exitCode=1});
(async()=>{
 const page=new JSDOM('<div class="header-actions"></div>',{url:'https://notebook.example/#notifications'});
 const {window}=page;
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 window.HTMLDialogElement.prototype.close=function(){this.open=false};
 const ctx=vm.createContext({window,document:window.document,location:window.location,history:window.history,localStorage:window.localStorage,navigator:{},queueMicrotask,CustomEvent:window.CustomEvent,URL,console});
 const source=fs.readFileSync('cloud.js','utf8').replace(/^import .*\n/,'').replace(/export /g,'');
 vm.runInContext(source,ctx);
 vm.runInContext('mountAccount();Object.assign(state,{ready:true,configured:true,provider:"apps-script"});emit()',ctx);
 await new Promise(r=>setImmediate(r));
 assert.match(window.document.querySelector('dialog[open] h2').textContent,/会員ログイン/);
 // Following authentication, the same notification route resumes without another login.
 vm.runInContext('Object.assign(state,{user:{uid:"member"},role:"viewer",provider:"fixture"});emit()',ctx);
 await new Promise(r=>setImmediate(r));
 assert(window.document.querySelector('.settings-dialog').open);
 console.log('PASS direct notification link prompts login and resumes settings after authentication');
})().catch(e=>{console.error(e);process.exitCode=1});

(async()=>{
 const {window}=new JSDOM('<div class="header-actions"></div>',{url:'https://example.test/'});
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 const ctx=vm.createContext({window,document:window.document,location:window.location,navigator:{},
   queueMicrotask,CustomEvent:window.CustomEvent});
 vm.runInContext(fs.readFileSync('cloud.js','utf8').replace(/^import .*\n/,'').replace(/export /g,''),ctx);
 const calls=[];
 ctx.load=action=>new Promise(resolve=>calls.push({action,resolve}));
 vm.runInContext('cloud.push=load;mountAccount();Object.assign(state,{ready:true,provider:"apps-script",role:"admin",user:{uid:"admin"}});emit()',ctx);
 const d=window.document;
 d.querySelector('#settings-open').click();
 const report=d.querySelector('#push-report'),usage=d.querySelector('#usage-report');
 const tick=()=>new Promise(r=>setTimeout(r,15));
 const toggle=async(panel,open)=>{panel.open=open;await tick()};
 assert.equal(calls.length,0);
 assert.equal(report.querySelector('button'),null);
 assert.equal(usage.querySelector('button'),null);
 await toggle(report,true);
 assert.equal(report.querySelector('[role=status]').textContent,'読み込み中…');
 assert.deepEqual(calls.map(c=>c.action),['pushReport']);
 await toggle(report,false);
 await toggle(report,true);
 calls[1].resolve({mode:'members',registered:3,limit:50,devices:[
  {name:'模擬会員A',registered:true,testAt:Date.UTC(2026,11,8),accepted:true,openedAt:Date.UTC(2026,11,8)},
  {name:'模擬会員A',registered:true},
  {name:'模擬会員B',registered:true},
  {name:'模擬会員C',registered:false},
 ]});
 await tick();
 calls[0].resolve({mode:'members',registered:1,limit:50});
 await tick();
 assert.match(report.textContent,/登録端末 3／50台/);
 const details=report.querySelector('[data-push-devices] details');
 assert.equal(details.querySelector('summary').textContent,'会員・端末別の登録とテスト結果');
 assert.deepEqual([...details.querySelectorAll('strong')].map(node=>node.textContent),[
  '模擬会員A（端末 1） ・ 登録済み','模擬会員A（端末 2） ・ 登録済み','模擬会員B ・ 登録済み','模擬会員C ・ 未登録',
 ]);
 assert.match(details.textContent,/テスト通知の開封 2026/);
 assert.match(details.textContent,/テスト通知の開封 未確認/);
 await toggle(usage,true);
 assert.equal(calls[2].action,'usageReport');
 calls[2].resolve({used7:1,used30:1,total:2,rows:[{name:'模擬会員A',count7:1,count30:2,days30:2,last:Date.UTC(2026,11,8)}]});
 await tick();
 assert.match(usage.textContent,/50％/);
 const usageDetails=usage.querySelector('[data-usage-rows] details');
 assert(!usageDetails.open);
 assert.match(usageDetails.textContent,/模擬会員A/);
 assert.equal(usage.querySelectorAll('[role=status] strong').length,2);
 for(const role of ['editor','viewer']){
  vm.runInContext(`state.role="${role}";emit()`,ctx);
  assert(report.hidden&&usage.hidden);
  assert.equal(usage.querySelector('[role=status]').textContent,'');
  await toggle(report,true);
  assert.equal(calls.length,3);
  await toggle(report,false);
 }
 window.close();
 console.log('PASS administrator reports load on opening, refresh, and ignore stale responses');
})().catch(e=>{console.error(e);process.exitCode=1});
