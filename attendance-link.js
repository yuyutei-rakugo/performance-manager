const validId=id=>typeof id==='string'&&id.length>=1&&id.length<=160&&!/[^A-Za-z0-9:_-]/.test(id)&&
 !['__proto__','constructor','prototype'].includes(id);

export function attendanceLink(type,id){
 if(!['event','rehearsal'].includes(type)||!validId(id))throw Error('出欠リンクを確認してください。');
 const page='rehearsals';
 const url=new URL(type==='rehearsal'?`${page}.html`:'./',location.href);
 url.searchParams.set('attendance',id);
 return url;
}

export function mountAttendanceLink(type,{state,items,loaded,failed,title,createForm,keepPage}){
 const destination=document.createElement('section');
 destination.className='attendance-destination';
 destination.hidden=true;
 destination.innerHTML='<h2 tabindex="-1">出欠の回答</h2><p role="status"></p><div data-answer></div><div class="form-actions"><button type="button" class="secondary" data-retry hidden>再読み込み</button><button type="button" class="primary" data-login hidden>会員ログイン</button><button type="button" class="secondary" data-back>帳面に戻る</button></div>';
 document.querySelector('main .tabs').after(destination);
 const heading=destination.querySelector('h2');
 const status=destination.querySelector('[role=status]');
 const form=destination.querySelector('[data-answer]');
 const retry=destination.querySelector('[data-retry]');
 const login=destination.querySelector('[data-login]');
 let shownKey, scroll=true;

 function focus(){
  if(!scroll||document.querySelector('dialog[open]'))return;
  scroll=false;
  heading.focus({preventScroll:true});
  heading.scrollIntoView({block:'start'});
 }
 function update(){
  const url=new URL(location.href);
  const ids=url.searchParams.getAll('attendance');
  destination.hidden=!ids.length;
  if(!ids.length){form.replaceChildren();shownKey=undefined;return}
  const id=ids[0], account=state();
  let message='', item, unavailable=false, loginRequired=false;
  const valid=ids.length===1&&validId(id);
  if(!valid)message='出欠リンクを確認してください。';
  else if(account.ready===false)message='出欠の回答画面を準備しています。';
  else if(account.connectionIssue){
   message='会員情報を確認できませんでした。通信環境を確認して再読み込みしてください。';
   unavailable=true;
  }else if(account.configured&&!account.role){
   message='回答するには会員ログインしてください。';
   loginRequired=true;
  }else if(!account.configured||!account.mealAttendance)message='この画面では出欠リンクを利用できません。';
  else if(failed()){
   message='予定を取得できませんでした。通信環境を確認して再読み込みしてください。';
   unavailable=true;
  }else if(!loaded())message='出欠の回答画面を準備しています。';
  else{
   item=items().find(item=>item.id===id);
   if(!item)message='この予定を表示できません。';
   else if((type==='event'&&item.meal?.state!=='planned')||item.archivedAt||item.cancelled||item.canceled||item.status==='中止'){
    message='この予定の出欠は受け付けていません。';
    item=null;
   }
  }
  retry.hidden=!unavailable;
  login.hidden=!loginRequired;
  status.textContent=message;
  if(item){
   const key=JSON.stringify([account.user?.uid,account.role,item]);
   if(key!==shownKey){
    heading.textContent='出欠の回答';
    const answer=createForm(item);
    answer.addEventListener('attendance-link-verified',()=>{
     if(answer.isConnected)heading.textContent=item.date.replaceAll('-','/')+'　'+title(item);
    });
    form.replaceChildren(answer);
    shownKey=key;
   }
   focus();
  }else{
   heading.textContent='出欠の回答';
   form.replaceChildren();shownKey=undefined;
   if(!valid||loginRequired||unavailable||account.role&&loaded())focus();
  }
 }
 function samePath(url){
  return url.origin===location.origin&&url.pathname.replace(/index\.html$/,'')===location.pathname.replace(/index\.html$/,'');
 }
 function open(url){
  if(!samePath(url))return false;
  if(url.href!==location.href)history.pushState(null,'',url);
  shownKey=undefined;
  scroll=true;
  update();
  return true;
 }
 document.addEventListener('click',event=>{
  const anchor=event.target.closest?.('a[data-attendance-link]');
  if(!anchor||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const url=new URL(anchor.href);
  if(open(url))event.preventDefault();
  else if(keepPage()){
   event.preventDefault();
   window.open(url.href,'_blank','noopener,noreferrer');
  }
 });
 const workerPrefix='./sw';
 const workerUrl=new URL(`${workerPrefix}.js`,location.href);
 const noticeBar=document.createElement('aside');
 noticeBar.hidden=true;
 noticeBar.setAttribute('aria-label','通知からの移動');
 const noticeText=document.createElement('p');
 noticeText.setAttribute('role','status');
 noticeText.textContent='通知から回答画面を開けます。編集中の内容はこの画面に残ります。';
 const openNotice=document.createElement('button');
 openNotice.type='button';openNotice.className='secondary';
 openNotice.textContent='回答画面を別のタブで開く';
 const dismissNotice=document.createElement('button');
 dismissNotice.type='button';dismissNotice.className='secondary';
 dismissNotice.textContent='閉じる';
 noticeBar.append(noticeText,openNotice,dismissNotice);
 destination.before(noticeBar);
 const noticeObserver=new MutationObserver(()=>{
  if(noticeBar.hidden)return;
  if(!noticeDialog?.open)restoreNotice();
  else if(noticeBar.parentElement!==noticeDialog)noticeDialog.append(noticeBar);
 });
 let noticeDialog;
 function restoreNotice(){
  noticeObserver.disconnect();
  noticeDialog=undefined;
  destination.before(noticeBar);
 }
 function dismiss(){
  noticeBar.hidden=true;
  restoreNotice();
 }
 dismissNotice.onclick=dismiss;
 function trustedWorker(scriptURL){
  if(typeof scriptURL!=='string')return false;
  try{
   const source=new URL(scriptURL);
   return source.origin===workerUrl.origin&&source.pathname===workerUrl.pathname&&
    !source.username&&!source.password&&!source.hash&&(!source.search||/^\?v=[A-Za-z0-9_-]{1,80}$/.test(source.search));
  }catch{return false}
 }
 navigator.serviceWorker?.addEventListener('message',event=>{
  if(event.data?.kind!=='open-attendance-link'||!trustedWorker(event.source?.scriptURL))return;
  const notice=event.data;
  if(!validId(notice.id)||notice.type!==type)return;
  const url=attendanceLink(notice.type,notice.id);
  if(keepPage()||!noticeBar.hidden||document.querySelector('dialog[open]')){
   const dialog=document.querySelector('dialog[open]');
   restoreNotice();
   if(dialog){
    noticeDialog=dialog;
    // Keep the editor's first-child identity intact while a save is in flight.
    dialog.append(noticeBar);
    noticeObserver.observe(dialog,{childList:true,attributes:true,attributeFilter:['open']});
   }
   noticeBar.hidden=false;
   openNotice.onclick=()=>{window.open(url.href,'_blank','noopener,noreferrer');dismiss()};
   event.ports[0]?.postMessage(true);
  }else if(open(url))event.ports[0]?.postMessage(true);
 });
 destination.querySelector('[data-back]').onclick=()=>{
  const url=new URL(location.href);
  url.searchParams.delete('attendance');
  history.replaceState(null,'',url);
  update();
  const overview=document.querySelector('#attendance-overview:not([hidden]) details[open] > summary, #attendance-overview:not([hidden]) > ul a');
  (overview||document.querySelector('main .tabs [aria-pressed=true],main .tabs a[aria-current=page]'))?.focus();
 };
 retry.onclick=()=>location.reload();
 login.onclick=()=>document.getElementById('cloud-login')?.click();
 document.addEventListener('close',event=>{
  if(event.target===noticeDialog&&!noticeDialog.open)restoreNotice();
  if(!destination.hidden&&state().role)focus();
 },true);
 window.addEventListener('popstate',()=>{scroll=true;update()});
 return update;
}

export function attendanceShareText(label,url){
 return '【'+label+'の出欠確認】\n\n出欠の回答をお願いします。\n予定が決まっていなければ「未定」で大丈夫です。\n\n▼ 出欠を回答する\n'+url.href;
}

export async function copyAttendanceText(value,container,status){
 const previous=container.querySelector('[data-copy-fallback]');
 previous?.remove();
 try{
  await navigator.clipboard.writeText(value);
  status.textContent='コピーしました。';
 }catch{
  const label=document.createElement('label');
  label.dataset.copyFallback='';
  label.textContent='選択した文字を長押しでコピーしてください。';
  const field=document.createElement('textarea');
  field.value=value;
  field.readOnly=true;
  field.rows=3;
  label.append(field);
  container.append(label);
  field.focus();field.select();
  status.textContent='';
 }
}
