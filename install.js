(() => {
 let deferred;
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;});
 window.addEventListener('appinstalled',()=>{deferred=null;});
 async function showInstall(){
  if(deferred){const prompt=deferred;deferred=null;try{await prompt.prompt();await prompt.userChoice;return;}catch{}}
  let dialog=document.getElementById('install-guide');
  if(!dialog){
   dialog=document.createElement('dialog');dialog.id='install-guide';dialog.className='install-guide';
   const apple=/iPad|iPhone|iPod/.test(navigator.userAgent);
   const androidSteps='<ol><li>Chromeで公開ページを開き、右上の「︙」から「ホーム画面に追加」→「インストール」を選びます。</li><li>ホーム画面ではアプリ一覧の「結友亭」からアイコンを置きます。</li></ol><details><summary>インストール済みで絵が古いとき</summary><p>Chromeで <code>about://webapks</code> を開き、「結友亭」の Update を押します。アプリ一覧の絵を見て確認してください。</p><p>絵が変わらない場合は、別の端末やChromeから同じ会員でログインし、必要な予定・出欠・記録が最新まで見えることを確認します。確認できてから「結友亭」アプリだけをアンインストールし、公開ページから再インストールしてください。</p></details>';
   dialog.innerHTML='<div class="dialog-body"><div class="dialog-head"><h2>アプリをホーム画面へ</h2><button type="button" aria-label="閉じる">×</button></div><div style="display:flex;align-items:center;gap:16px;margin:16px 0"><img src="notebook-pixel-maskable-512-v3.png" width="96" height="96" style="border-radius:50%" alt="丸い枠でも帳面全体が見えるアプリアイコン"><strong>結友亭の帳面</strong></div>'+(apple?'<ol><li>Safariでこのページを開きます。</li><li>共有ボタンから「ホーム画面に追加」を選びます。</li><li>「追加」を押します。</li></ol>':androidSteps)+'<p>予定・出欠・記録のデータを消す操作はしないでください。</p></div>';
   dialog.querySelector('button').onclick=()=>dialog.close();document.body.append(dialog);
  }
  dialog.showModal();
 }
 document.addEventListener('click',event=>{
  if(event.target.closest('[data-install]'))showInstall();
  if(event.target.closest('[data-share]')){
   const url=new URL('./',location.href);
   window.open('https://line.me/R/share?text='+encodeURIComponent('結友亭の帳面\n公演予定・稽古出欠はこちら\n'+url.href),'_blank','noopener,noreferrer');
  }
 });
 const worker='./sw.js?v=20270118-review';
 const current=new URL(document.currentScript?.src||worker,location.href).searchParams.get('v');
 const service=navigator.serviceWorker;
 let registration,lastCheck=0,checking,opening=false,available;
 const touched=new Set();
 function track(event){
  const field=event.target;
  if(field.matches?.('input,textarea,select,[contenteditable]'))touched.add(field);
 }
 document.addEventListener('input',track,true);
 document.addEventListener('change',track,true);
 function editing(){
  // Reuse the application's cancelable unload guards (including pending saves).
  if(!window.dispatchEvent(new Event('beforeunload',{cancelable:true})))return true;
  for(const field of touched){
   if(!field.isConnected||field.closest('dialog:not([open])')){touched.delete(field);continue}
   if(field.isContentEditable)return true;
   if(field.matches('select')?Array.from(field.options).some(o=>o.selected!==o.defaultSelected):
      field.matches('[type=checkbox],[type=radio]')?field.checked!==field.defaultChecked:field.value!==field.defaultValue)return true;
  }
  return false;
 }
 function button(label,action){
  const b=document.createElement('button');
  b.type='button';b.className='primary version-action';b.textContent=label;b.onclick=action;
  return b;
 }
 const reloadKey=version=>'notebook-reopened:'+new URL('./',location.href).pathname+':'+version;
 function reopen(auto=false){
  if(opening)return;
  if(!navigator.onLine){if(!auto)alert('通信が切れています。接続後にもう一度お試しください。');return}
  const url=new URL(location.href);
  const flyer=document.querySelector('.flyer-dialog[open]');
  if(flyer){
   url.searchParams.set('detail',flyer.dataset.eventId);
   url.searchParams.set('flyers',flyer.querySelector('[data-map-panel]').hidden?'list':'map');
  }
  url.searchParams.set('_refresh',String(Date.now()));
  if(available){
   url.searchParams.set('v',available);
   try{sessionStorage.setItem(reloadKey(available),'1')}catch{if(auto){showNotice();return}}
  }
  opening=true;
  location.replace(url);
  setTimeout(()=>{opening=false},3000);
 }
 const manual=button('最新に更新',()=>{
  if(!editing()||confirm('保存していない入力は失われます。開き直しますか？'))reopen();
 });
 manual.className='secondary';manual.dataset.refresh='';
 document.addEventListener('DOMContentLoaded',()=>{
  document.querySelector('body > .return-bar :is([data-open-settings],#settings-open)')?.before(manual);
 });

 const banner=document.createElement('aside');
 banner.className='version-notice';banner.setAttribute('role','alert');
 banner.append('新しい版があります。保存してから開き直してください',button('今すぐ開き直す',()=>reopen()));
 function showNotice(){
  // The opening dialog is removed outright, taking any children with it.
  const host=Array.from(document.querySelectorAll('dialog[open]:not(#opening-quote)')).at(-1)||document.body;
  if(banner.parentNode!==host)host.prepend(banner);
 }
 function handleVersion(version){
  if(!version||opening)return;
  if(version===current){available=null;banner.remove();return}
  available=version;
  if(document.hidden)return;
  if(editing()){showNotice();return}
  try{
   if(sessionStorage.getItem(reloadKey(version))){showNotice();return}
  }catch{showNotice();return}
  reopen(true);
 }
 async function latest(){
  // update() keeps the original script URL, even when its contents change.
  const url=new URL('./index.html?v=20270118-review',location.href);
  url.searchParams.set('_check',Date.now());
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error();
  return (await response.text()).match(/src=["'](?:\.\/)?install\.js\?v=([\w.-]+)["']/)?.[1];
 }
 function check(force=false,update=true){
  if(!navigator.onLine||document.hidden)return;
  if(checking)return checking;
  if(!force&&Date.now()-lastCheck<60000)return;
  lastCheck=Date.now();
  if(update)updateWorker();
  checking=latest().catch(()=>null).finally(()=>{checking=null});
  return checking;
 }
 async function refresh(force=false,update=true){
  const version=await check(force,update);
  if(version)handleVersion(version);
 }
 window.notebookUpdate={
  async check(){
   const version=await check(true);
   if(version&&version!==current)available=version;
   return !!version&&version!==current;
  },
  reopen:()=>reopen()
 };
 let lastUpdate=0;
 function updateWorker(){
  if(!registration||Date.now()-lastUpdate<60000)return;
  lastUpdate=Date.now();
  registration.update().catch(()=>{document.documentElement.dataset.workerUpdateFailed='true'});
 }
 if(service&&window.isSecureContext){
  service.addEventListener('controllerchange',()=>refresh(true,false));
  service.register(worker,{scope:'./',updateViaCache:'none'}).then(r=>{
   registration=r;updateWorker();refresh();
  }).catch(()=>{document.documentElement.dataset.workerUpdateFailed='true'});
 }
 for(const name of ['focus','pageshow','online'])window.addEventListener(name,()=>refresh());
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)refresh(!!available);
 });
 new MutationObserver(records=>{
  for(const {target} of records){
   if(!target.matches('dialog'))continue;
   if(!target.open)for(const field of touched)if(target.contains(field))touched.delete(field);
   if(available&&banner.parentNode)showNotice();
   if(target.open)refresh();
  }
 }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
 if(window.fetch)setInterval(()=>refresh(),300000);
})();
