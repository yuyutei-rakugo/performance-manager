const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createServer}=require('node:http');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright');

const old=execFileSync('git',['show','db325697440b7a02ec3f7859ab145477b0319a13:sw.js']);
const current=readFileSync('sw.js');
const html=`<!doctype html><main><nav class="tabs"></nav><dialog><form method="dialog"><input value="編集中"><button>保存する</button><button type="button" data-cancel>キャンセル</button></form></dialog></main>
<script type="module">
import {mountAttendanceLink} from './attendance-link.js';
const render=mountAttendanceLink('event',{state:()=>({ready:true,role:'admin',configured:true,mealAttendance:true}),
 items:()=>[{id:'fixture',date:'2099-01-01',title:'模擬',meal:{state:'planned'}}],loaded:()=>true,failed:()=>false,title:x=>x.title,
 createForm:()=>document.createElement('div'),keepPage:()=>!!window.draft});
render();
const dialog=document.querySelector('dialog');
const editor=dialog.firstElementChild;
dialog.querySelector('[data-cancel]').onclick=()=>{dialog.replaceChildren(editor);dialog.close('cancel')};
</script>`;
async function main(){
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname.endsWith('/sw.js')){
   res.setHeader('content-type','application/javascript');
   res.end(url.searchParams.get('v')==='legacy'?old:current);
  }else if(url.pathname.endsWith('/attendance-link.js')){
   res.setHeader('content-type','application/javascript');
   res.end(readFileSync('attendance-link.js'));
  }else{res.setHeader('content-type','text/html;charset=utf-8');res.end(html)}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const context=await browser.newContext();
  const home=`http://127.0.0.1:${server.address().port}/performance-manager/`;
  const page=await context.newPage();
  await page.goto(home);
  async function register(version){
   await page.evaluate(v=>navigator.serviceWorker.register('./sw.js?v='+v,{scope:'./',updateViaCache:'none'}).then(()=>true),version);
   await page.waitForFunction(v=>navigator.serviceWorker.controller?.scriptURL.endsWith('?v='+v),version);
   return context.serviceWorkers().find(worker=>worker.url().endsWith('?v='+version));
  }
  await register('legacy');
  const worker=await register('candidate');
  assert(worker);
  async function tap(target=worker){
   return target.evaluate(async()=>{
    // The registered worker executes the real click handler. Stub openWindow
    // because a synthetic notification event has no OS user activation.
    self.clients.openWindow=async url=>{self.opened=url};
    self.opened=null;
    const events=[];
    const click=new Event('notificationclick');
    Object.defineProperties(click,{
     notification:{value:{data:{attendance:{type:'event',id:'fixture'}},close(){}}},
     waitUntil:{value:promise=>events.push(promise)}
    });
    self.dispatchEvent(click);
    await Promise.all(events);
    return self.opened;
   });
  }
  assert.equal(await tap(),null);
  await page.waitForURL('**/?attendance=fixture');
  await page.evaluate(()=>{window.draft={comment:'未保存コメント',answer:'出席'}});
  assert.equal(await tap(),null);
  await page.getByRole('button',{name:'回答画面を別のタブで開く'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.draft),{comment:'未保存コメント',answer:'出席'});
  await page.getByRole('button',{name:'閉じる',exact:true}).click();
  await page.evaluate(()=>document.querySelector('dialog').showModal());
  assert.equal(await tap(),null);
  await page.locator('dialog').getByRole('button',{name:'回答画面を別のタブで開く'}).waitFor();
  assert.equal(await page.locator('dialog input').inputValue(),'編集中');
  assert.equal(await page.locator('dialog > :first-child').evaluate(el=>el.tagName),'FORM','save completion still recognizes its editor');
  const notice=page.locator('aside[aria-label="通知からの移動"]');
  await tap();
  assert.equal(await notice.count(),1,'repeated notification still uses one notice');
  await page.getByRole('button',{name:'保存する'}).click();
  await page.locator('main > aside').waitFor();
  assert.equal(await page.locator('dialog input').inputValue(),'編集中');
  await page.evaluate(()=>document.querySelector('dialog').showModal());
  await tap();
  await page.getByRole('button',{name:'キャンセル'}).click();
  await page.locator('main > aside').waitFor();
  assert.equal(await page.locator('dialog input').inputValue(),'編集中');
  const [opened]=await Promise.all([
   context.waitForEvent('page'),
   notice.getByRole('button',{name:'回答画面を別のタブで開く'}).click()
  ]);
  await opened.waitForURL(home+'?attendance=fixture');
  await notice.waitFor({state:'hidden'});
  await opened.close();
  await tap();
  await notice.getByRole('button',{name:'閉じる',exact:true}).click();
  await notice.waitFor({state:'hidden'});
  console.log('PASS notice survives save, cancel/replaced dialog contents, and clears only when opened or dismissed');
  const invalid=await register('candidate%26extra=1');
  assert.equal(await tap(invalid),home+'?attendance=fixture','unexpected query must not reuse the page');
  await page.close();
  assert.equal(await tap(invalid),home+'?attendance=fixture','no window uses the canonical URL');
  console.log('PASS registered worker upgrade, versioned handoff, draft, dialog, invalid source, missing window');
 }finally{
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
 }
}
main().catch(error=>{console.error(error);process.exitCode=1});
