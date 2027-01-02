import {loadCloudConfig} from './schedule-bootstrap.js?v=20270103-notebook';
// Configuration is enabled only after the Firebase project and access rules are ready.
const listeners = new Set();
const state = {ready:false, configured:false, connectionIssue:null, user:null, role:null,stageName:null, message:'共通保存への接続を確認しています。'};
let api, auth, db, userWatch, roleWatch, pinClient;
const watchers = new Set();
const attendanceFeedback=new Map();
let attendanceIdentity='';
function publishAttendance(id,status,phase,message){
 const feedback={status,phase,message};
 attendanceFeedback.set(id,feedback);
 window.dispatchEvent(new CustomEvent('attendance-save-state',{detail:{id}}));
 return feedback;
}
// Authorization and display mode are independent. The server rechecks every write.
function can(operation,account=state){
 if(!account.ready||!account.configured||!account.user||account.connectionIssue)return false;
 if(operation==='admin')return account.role==='admin';
 if(operation==='edit')return ['admin','editor'].includes(account.role);
 if(operation==='editing')return can('edit',account)&&!document.body.classList.contains('standard-view');
 return false;
}
const emit=()=>{
 let warning=document.getElementById('connection-warning');
 if(!warning&&state.ready&&(!state.configured||state.connectionIssue)){
  warning=document.createElement('p');warning.id='connection-warning';warning.className='sync-warning';warning.setAttribute('role','alert');
  document.querySelector('main')?.prepend(warning);
 }
 if(warning){warning.hidden=!!state.configured&&!state.connectionIssue;warning.textContent='共通保存に接続できないため保存できません。設定と通信をご確認ください。'}
 const identity=JSON.stringify([state.user?.uid,state.stageName]);
 if(identity!==attendanceIdentity){attendanceIdentity=identity;attendanceFeedback.clear()}
 document.body?.classList.toggle('member-view',!can('edit'));listeners.forEach(fn=>fn({...state}));window.dispatchEvent(new CustomEvent('cloud-state',{detail:{...state,canEdit:can('edit'),administrator:can('admin')}}));};
const errorMessage=e=>e?.code==='permission-denied'?'閲覧・編集の権限がありません。管理者に確認してください。':e?.message==='conflict'?'ほかの端末で更新されています。最新の内容を確認し、もう一度編集してください。':'通信または保存に失敗しました。接続を確認して再度お試しください。';
export const cloud={
 can,
 async reservation(action,data){
  if(!can('editing'))throw Error('編集権限が必要です。');
  if(!pinClient||!state.role)throw Error('会員ログインが必要です。');
  try{return await pinClient.reservation(action,data)}
  catch(error){if(/この操作は利用できません/.test(error.message))throw Error('予約書類には共通保存の更新が必要です。');throw error}
 },
 async flyer(action,data){
  // Only existing flyer rows may use the status shortcut outside editing mode.
  if(action==='flyerMapStatus'){
   const {eventId,row,status,sharedFacility}=data;
   if(!state.role||!row?.id||!Number.isInteger(row.revision)||!['未依頼','依頼済み','掲示済み','今回は見送り'].includes(status))throw Error('状況を変更できません。');
   const {id,revision,name,region,category,memo}=row;
   if(state.role==='viewer'){
    action='flyerRecord';data={eventId,id,revision,memo:memo??'',status};
   }else{
    action='flyerSave';
    data={eventId,id,revision,sharedFacility,entry:{name,region,category,memo:memo??'',status}};
   }
  }else if(action!=='flyerRead'&&!can('editing'))throw Error('編集権限が必要です。');
  if(!pinClient||!state.role)throw Error('会員ログインが必要です。');
  try{return await pinClient.flyer(action,data)}
  catch(error){if(/この操作は利用できません/.test(error.message))throw Error('掲示先を利用するには共通保存の更新が必要です。');throw error}
 },
 async push(action,fields){if(!pinClient||!state.role)throw Error('会員ログインが必要です。');return pinClient.push(action,fields)},
 async seed(kind){
  const {seed}=await cloud.push(kind==='history'?'seedHistory':'seedSchedule',{});
  if(!seed)throw Error('原本を取得できません。管理者に確認してください。');
  return seed;
 },
 async backups(){if(!pinClient)throw Error('共通保存に接続してください。');return pinClient.backups()},
 async createBackup(){if(!pinClient)throw Error('共通保存に接続してください。');return pinClient.createBackup()},
 async restoreBackup(id,expected){if(!pinClient)throw Error('共通保存に接続してください。');return pinClient.restoreBackup(id,expected)},
 async readShared(name){if(!pinClient)throw Error('管理者用の共通接続が必要です。');return pinClient.readShared(name)},
 async readAttendance(id){if(!pinClient)throw Error('管理者用の共通接続が必要です。');return pinClient.readAttendance(id)},
 async members(){if(!pinClient)throw Error('会員管理の共通接続が必要です。');return pinClient.members()},
 async memberSave(member){if(!pinClient)throw Error('会員管理の共通接続が必要です。');return pinClient.memberSave(member)},
 async roster(options){if(!pinClient)return [];return pinClient.roster(options)},
 async archivePast(data){if(!pinClient)throw Error('管理者用の共通接続が必要です。');return pinClient.archivePast(data)},
 async importLocal(data){if(!pinClient)throw Error('管理者用の共通接続が必要です。');return pinClient.importLocal(data)},
 async changePin(pin){if(!pinClient)throw Error('会員管理の共通接続が必要です。');return pinClient.changePin(pin)},
 get state(){return {...state}},
 onState(fn){listeners.add(fn);fn({...state});return()=>listeners.delete(fn)},
 async login(name,pin,remember=true){if(pinClient)return pinClient.login(name,pin,remember);if(!auth)throw Error('共通保存の設定が必要です。');await api.signInWithPopup(auth,new api.GoogleAuthProvider())},
 async logout(){if(pinClient)return pinClient.logout();if(auth)await api.signOut(auth)},
 watch(name,fn,onError){if(pinClient)return pinClient.watch(name,fn,onError);
  if(!db||!state.role)throw Error('会員ログインが必要です。');
  const stop=api.onSnapshot(api.doc(db,'shared',name),snap=>fn(snap.exists()?snap.data():null),e=>onError(errorMessage(e)));
  watchers.add(stop);return()=>{watchers.delete(stop);stop()};
 },
 watchAttendance(id,fn,onError){if(pinClient)return pinClient.watchAttendance(id,fn,onError);
  if(!db||!state.role)throw Error('会員ログインが必要です。');
  const stop=api.onSnapshot(api.collection(db,'rehearsalAttendance',id,'responses'),{includeMetadataChanges:true},snap=>{if(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites)fn(snap.docs.map(d=>d.data()),Date.now())},e=>onError(errorMessage(e)));
  watchers.add(stop);return()=>{watchers.delete(stop);stop()};
 },
 attendanceFeedback(id){return attendanceFeedback.get(id)},
 async proxyAttendance(id,name,status){
  if(!pinClient||!can('edit')||!state.attendanceProxy)throw Error('編集者または管理者のみ操作できます。');
  return pinClient.proxyAttendance(id,name,status);
 },
 async respondAttendance(id,status){
  if(!state.role||!state.stageName)throw Error('会員の高座名登録が必要です。');
  if(!['出席','欠席','未定','未回答'].includes(status))throw Error('出欠を選択してください。');
  if(attendanceFeedback.get(id)?.phase==='pending')throw Error('出欠を保存しています。');
  const pending=publishAttendance(id,status,'pending','保存中…');
  try{
   if(pinClient)await pinClient.respondAttendance(id,status);
   else try{
    await api.setDoc(api.doc(db,'rehearsalAttendance',id,'responses',auth.currentUser.uid),{stageName:state.stageName,status,updatedAt:api.serverTimestamp()});
   }catch(error){throw Error(errorMessage(error))}
   if(attendanceFeedback.get(id)===pending)publishAttendance(id,status,'saved',status==='未回答'?'回答を未登録に戻しました。':status+'で登録しました。');
  }catch(error){
   if(attendanceFeedback.get(id)===pending)publishAttendance(id,status,'error','保存できませんでした。'+error.message+' もう一度回答してください。');
   throw error;
  }
 },
 async save(name,payload,revision){
  if(!can(payload.dataManagement?'admin':'edit'))throw Error('保存権限がありません。');
  if(pinClient)return pinClient.save(name,payload,revision);
  if(!can('edit'))throw Error('編集を許可された会員のみ保存できます。');
  try{return await api.runTransaction(db,async tx=>{
   const ref=api.doc(db,'shared',name),snap=await tx.get(ref),actual=snap.exists()?snap.data().revision:0;
   if(actual!==revision)throw Error('conflict');
   const {dataManagement,...fields}=payload;
   const next={...fields,revision:actual+1,updatedBy:auth.currentUser.uid,updatedAt:api.serverTimestamp()};tx.set(ref,next);return actual+1;
  })}catch(e){throw Error(errorMessage(e))}
 }
};
export async function startCloud(){
 try{
  const config=await loadCloudConfig();
  if(!config.enabled){state.ready=true;state.connectionIssue='configuration';state.message='共通保存が未設定のため保存できません。';emit();return}
  state.configured=true;state.provider=config.provider||'firebase';state.message='ログイン状態を確認しています。';emit();
  if(config.provider==='apps-script'){if(!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(config.endpoint||'')){
   state.connectionIssue='configuration';state.ready=true;state.message='共通保存の接続先設定を確認してください。';emit();return
  }const {createPinClient}=await import('./pin-cloud.js?v=20270103-notebook');pinClient=createPinClient(config.endpoint,state,emit);await pinClient.start({recordUsage:true});return}
  const base='https://www.gstatic.com/firebasejs/12.6.0/';
  const [app,authApi,store]=await Promise.all([import(base+'firebase-app.js'),import(base+'firebase-auth.js'),import(base+'firebase-firestore.js')]);
  api={...authApi,...store};const firebase=app.initializeApp(config.firebase);auth=api.getAuth(firebase);db=api.getFirestore(firebase);
  userWatch=api.onAuthStateChanged(auth,user=>{
   roleWatch?.();watchers.forEach(stop=>stop());watchers.clear();state.user=user?{uid:user.uid,email:user.email}:null;state.role=null;state.stageName=null;state.connectionIssue=null;state.ready=!user;
   state.message=user?'会員権限を確認しています。':'共通保存：ログインしてください。';emit();
   if(user)roleWatch=api.onSnapshot(api.doc(db,'members',user.uid),snap=>{
    state.connectionIssue=null;
    const role=snap.exists()&&snap.data().active===true?snap.data().role:null;
    state.role=['admin','editor','viewer'].includes(role)?role:null;state.stageName=state.role&&typeof snap.data().stageName==='string'?snap.data().stageName:null;state.ready=true;
    state.message=state.role?`共通保存：${user.email}（${{admin:'管理者',editor:'編集可',viewer:'閲覧のみ'}[state.role]}）`:`このアカウントは未承認です。管理者に会員IDを伝えてください：${user.uid}`;
    emit();
   },()=>{state.ready=true;state.role=null;state.connectionIssue='network';state.message='会員権限を確認できませんでした。';emit()});
  });
 }catch{state.configured=true;state.ready=true;state.connectionIssue='network';state.message='共通保存に接続できません。接続を確認して再読み込みしてください。';emit()}
}
function mountReservations(){
 const reservationsButton=document.createElement('button');
 reservationsButton.type='button';reservationsButton.className='secondary reservation-launch';
 reservationsButton.textContent='予約書類を追加';reservationsButton.hidden=true;
 document.querySelector('.workspace')?.append(reservationsButton);
 cloud.onState(state=>{reservationsButton.hidden=state.provider!=='apps-script'||!cloud.can('edit')});
 reservationsButton.onclick=async()=>{
  if(!cloud.can('editing'))return;
  const {openReservationDocuments}=await import('./reservation-documents.js?v=20270118-review');
  if(cloud.state.role)openReservationDocuments();
 };
}
export function mountAccount({reservations=false}={}){
 if(reservations)mountReservations();
 const actions=document.querySelector('.header-actions');
 try{document.documentElement.classList.toggle('large-text',localStorage.getItem('yuitei.large')==='1')}catch{}
 const dataButton=actions.querySelector('#data-open');
 const menu=document.createElement('dialog');
 menu.className='record-dialog settings-dialog';
 menu.setAttribute('aria-labelledby','settings-title');
 menu.innerHTML=`<div class="dialog-body"><div class="dialog-head"><h2 id="settings-title">設定</h2><button type="button" data-settings-close aria-label="閉じる">×</button></div>
 <p id="cloud-status" role="status"></p>
 <div class="settings-actions">
  <label><input type="checkbox" data-large> 文字を大きくする</label>
  <button type="button" class="secondary" data-install>ホーム画面に追加</button>
  <button type="button" class="secondary" data-share>LINEで共有</button>
  <a class="secondary" id="settings-admin" href="./admin.html?v=20270118-review" hidden>管理者ページ</a>

 </div>
 <section data-push-settings hidden><h3>公演の通知を受け取る</h3><p>「通知を受け取る」を押して許可します。</p><button type="button" class="secondary" data-push-toggle>通知を受け取る</button> <button type="button" class="secondary" data-push-test hidden>テスト通知を送る</button><p role="status"></p></section>
 <details id="push-report" hidden><summary>通知の配信状況</summary><p role="status"></p><div data-push-devices></div></details>
 <details id="usage-report" hidden><summary>利用状況</summary><p class="usage-report-summary" role="status"></p><div data-usage-rows></div></details>
 <details class="quick-help"><summary>帳面の使い方</summary>
 <h3>予定を見る・出欠を答える</h3><p>「公演一覧」「稽古出欠」「稽古・公演記録」で切り替えます。予定のカードで出欠を選びます。稽古した演目やメモは「稽古ネタ・メモ」から確認できます。</p>
 <h3>編集と保存</h3><p>編集担当・管理者は上部の「編集」または「管理」を押して予定の編集を開き、「変更を保存する」で確定します。「閉じる」は変更を保存しません。保存できなかった場合は入力を残して再試行できます。</p>
 <h3>変更のお知らせ</h3><p>「変更あり」は、今後保存された名称・日時・会場の変更を7日間表示します。LINE通知は自動送信しません。</p>
 <h3>準備項目のひな形</h3><p>公演の編集で「準備項目のひな形」を開きます。ひな形にする操作の後、公演を保存すると共有されます。使う時は作業名だけをコピーします。元の公演を削除すると、その公演だけに保存したひな形は候補から外れます。</p>
 <h3>ホーム画面に追加</h3><p>AndroidはChromeのメニューから「ホーム画面に追加」→「インストール」。iPhoneはSafariの共有メニューから「ホーム画面に追加」を選びます。</p>
 <h3>反映されない時</h3><p>通信を確認し、編集内容を保存してから帳面を開き直してください。最新の内容は「最新に更新」で確認できます。困った時は勇水さんへ。暗証番号をLINEのグループには送らないでください。</p>
 <h3>利用状況について</h3><p>帳面の運用改善のため、利用回数と最終利用日時を集計しています。個々の操作履歴は記録しません。</p></details>
 <details id="settings-pin" hidden><summary>暗証番号を変更</summary><form><label>新しい暗証番号（数字4桁）<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="new-password" required></label><button type="submit" class="primary">変更を保存する</button><p role="status"></p></form></details><button type="button" class="secondary" id="cloud-logout" hidden>ログアウト</button></div>`;
 document.body.append(menu);
 const large=menu.querySelector('[data-large]');
 large.checked=document.documentElement.classList.contains('large-text');
 large.onchange=()=>{
  document.documentElement.classList.toggle('large-text',large.checked);
  try{localStorage.setItem('yuitei.large',large.checked?'1':'0')}catch{}
 };
 const settings=document.createElement('button'),login=document.createElement('button');
 settings.type=login.type='button';settings.id='settings-open';login.id='cloud-login';
 settings.className='data-button';login.className='data-button primary';
 settings.textContent='設定';login.textContent='会員ログイン';login.hidden=true;
 settings.setAttribute('aria-haspopup','dialog');
 actions.append(login);
 const slot=document.querySelector('body > .return-bar [data-open-settings]');
 if(slot)slot.replaceWith(settings);
 else actions.append(settings);
 if(dataButton){
  dataButton.className='secondary';dataButton.hidden=true;
  menu.querySelector('.settings-actions').prepend(dataButton);
  dataButton.addEventListener('click',()=>{if(can('admin'))menu.close()},true);
 }
 const title=menu.querySelector('h2'),status=menu.querySelector('#cloud-status');
 const pinTools=menu.querySelector('#settings-pin'),pinForm=pinTools.querySelector('form'),pinMessage=pinForm.querySelector('p');
 const logout=menu.querySelector('#cloud-logout'),admin=menu.querySelector('#settings-admin');
 menu.querySelector('[data-settings-close]').onclick=()=>menu.close();
 let loadPush,loadReminders,showReminders;
 const reminderAccount=()=>can('admin')&&cloud.state.provider==='apps-script'&&
  cloud.state.attendanceReminderRevision===1?cloud.state.user?.uid:null;
 settings.onclick=()=>{
  menu.showModal();
  if(reminderAccount()&&!showReminders){
   loadReminders??=import('./attendance-reminder-admin.js?v=20270103-notebook').then(mod=>{
    showReminders=mod.mountAttendanceReminderAdmin(menu,cloud);
    showReminders(reminderAccount());
   }).catch(()=>{loadReminders=null});
  }
  if(cloud.state.provider==='apps-script'&&cloud.state.role){
   (loadPush??=import('./push-settings.js?v=20270103-notebook').then(mod=>mod.mountPushSettings(menu,cloud)).catch(()=>{loadPush=null})).then(open=>open?.());
  }
 };
 menu.querySelector('[data-install]').onclick=()=>menu.close();
 function mountReport(id,action,rowsSelector,failure,render){
  const panel=menu.querySelector(id);
  const status=panel.querySelector('[role=status]');
  const rows=panel.querySelector(rowsSelector);
  let account, request=0;
  function reset(){
   request++;
   panel.open=false;
   status.textContent='';
   rows.replaceChildren();
  }
  menu.addEventListener('close',reset);
  panel.addEventListener('toggle',async()=>{
   const current=++request;
   if(!panel.open||panel.hidden||!menu.open||!account)return;
   status.textContent='読み込み中…';
   rows.replaceChildren();
   try{
    const result=await cloud.push(action);
    if(current===request&&panel.open&&!panel.hidden&&menu.open)render(result,status,rows);
   }catch{
    if(current===request&&panel.open&&!panel.hidden&&menu.open)status.textContent=failure;
   }
  });
  return next=>{
   if(next!==account){reset();account=next}
   panel.hidden=!account;
  };
 }
 const reportLine=(parent,tag,text)=>{
  const line=document.createElement(tag);
  line.textContent=text;
  parent.append(line);
  return line;
 };
 const reportTime=value=>new Date(value).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});
 const showReport=mountReport('#push-report','pushReport','[data-push-devices]',
  '確認できませんでした。閉じてから開き直してください。',(result,reportStatus,devices)=>{
   const mode={off:'停止',pilot:'管理者テスト',members:'会員向け'}[result.mode];
   const run=result.lastRun, test=result.lastTest;
   reportStatus.textContent=mode+' ・ 登録端末 '+result.registered+'／'+result.limit+'台';
   if(run){
    reportLine(devices,'p','定期配信　'+reportTime(run.at));
    reportLine(devices,'p',`通知サービス受付 ${run.accepted}件 ／ 再試行予定 ${run.retry}件 ／ 失敗 ${run.failed}件 ／ 失効 ${run.expired}件`);
   }else reportLine(devices,'p','定期配信の記録はまだありません。');
   if(test)reportLine(devices,'p','最終テスト　'+reportTime(test.at)+' ・ '+(test.accepted?'通知サービス受付済み':'通知サービス受付未確認'));
   reportLine(devices,'p','端末への到達は端末の通知欄で確認してください。');
   if(!result.devices?.length)return;
   const details=document.createElement('details');
   reportLine(details,'summary','会員・端末別の登録とテスト結果');
   const list=document.createElement('ul');
   list.className='settings-report-list';
   const totals=new Map(),numbers=new Map();
   for(const device of result.devices){
    if(device.registered)totals.set(device.name,(totals.get(device.name)||0)+1);
   }
   for(const device of result.devices){
    let name=device.name;
    if(device.registered&&totals.get(name)>1){
     const number=(numbers.get(name)||0)+1;
     numbers.set(name,number);
     name+=`（端末 ${number}）`;
    }
    const row=document.createElement('li');
    reportLine(row,'strong',name+' ・ '+(device.registered?'登録済み':'未登録'));
    reportLine(row,'span',device.testAt?(device.accepted?'テスト受付済み':'テスト受付未確認')+' '+reportTime(device.testAt):'テスト未実施');
    reportLine(row,'span','テスト通知の開封 '+(device.openedAt?reportTime(device.openedAt):'未確認'));
    list.append(row);
   }
   details.append(list);
   devices.append(details);
 });
 const showUsage=mountReport('#usage-report','usageReport','[data-usage-rows]',
  '利用状況を取得できませんでした。閉じてから開き直してください。',(result,usageStatus,usageRows)=>{
   const rate=count=>result.total?Math.round(count/result.total*100)+'％':'—';
   usageStatus.replaceChildren();
   for(const [period,count] of [['過去7日',result.used7],['過去30日',result.used30]]){
    const group=reportLine(usageStatus,'span','');
    reportLine(group,'span',period);
    reportLine(group,'strong',count+'／'+result.total+'人（'+rate(count)+'）');
   }
   if(!result.rows.length)return;
   const details=document.createElement('details');
   reportLine(details,'summary','会員別の利用回数・最終利用');
   const list=document.createElement('ul');
   list.className='settings-report-list';
   for(const row of result.rows){
    const item=document.createElement('li');
    reportLine(item,'strong',row.name);
    reportLine(item,'span',`7日 ${row.count7}回 ／ 30日 ${row.count30}回（${row.days30}日利用）`);
    reportLine(item,'span',row.last?'最終利用 '+new Date(row.last).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}):'利用記録なし');
    list.append(item);
   }
   details.append(list);
   usageRows.append(details);
 });
 cloud.onState(s=>{
  const administrator=can('admin',s);
  title.textContent='設定';
  if(dataButton)dataButton.hidden=!administrator;
  admin.hidden=!s.ready||!administrator;
  const reportAccount=s.ready&&administrator&&s.provider==='apps-script'?s.user?.uid:null;
  showReport(reportAccount);
  showReminders?.(reminderAccount());
  showUsage(reportAccount);
  login.hidden=!s.configured||!s.ready||!!s.user;
  login.textContent=s.provider==='apps-script'?'会員ログイン':'Googleで会員ログイン';
  logout.hidden=!s.user;
  if(!s.user)menu.querySelector('[data-push-settings]').hidden=true;
  pinTools.hidden=!s.user||s.provider!=='apps-script';
  if(pinTools.hidden){pinTools.open=false;pinForm.reset();pinMessage.textContent=''}
  const name=s.stageName||s.user?.email;
  const role={admin:'管理者',editor:'編集者',viewer:'会員'}[s.role];
  status.textContent=name&&role&&s.ready&&!s.connectionIssue?name+'さん（'+role+'）でログイン中':s.message;
 });
 let routeBusy=false, loginRequested=false;
 async function openNotificationRoute(){
  if(routeBusy||!cloud.state.ready)return;
  const hash=location.hash;
  if(!cloud.state.user&&/[?&]attendance=/.test(location.search)){
   if(!loginRequested){loginRequested=true;showPinLogin()}
   return;
  }
  if(hash==='#data'&&can('admin')){
   history.replaceState(history.state,'',location.pathname+location.search);
   dataButton?.click();return;
  }
  if(hash==='#settings'){
   history.replaceState(history.state,'',location.pathname+location.search);
   if(!menu.open)settings.click();
   return;
  }
  if(hash!=='#notifications'&&!/^#push-open=[a-zA-Z0-9-]{36}$/.test(hash))return;
  if(!cloud.state.user){
   if(!loginRequested){loginRequested=true;showPinLogin()}
   return;
  }
  routeBusy=true;
  try{
   if(!menu.open)settings.click();
   if(hash.startsWith('#push-open=')){
    const registration=await navigator.serviceWorker?.getRegistration();
    const sub=await registration?.pushManager?.getSubscription();
    if(!sub)throw Error('通知を登録した端末で開いてください。');
    await cloud.push('pushOpened',{endpoint:sub.endpoint,receipt:hash.slice(11)});
    status.textContent='テスト通知を開いたことを確認しました。設定完了です。';
    const cleanUrl=new URL(location.href);
    cleanUrl.searchParams.delete('notification');
    cleanUrl.hash='';
    history.replaceState(null,'',cleanUrl.href);
   }
  }catch(error){status.textContent='受信確認を保存できませんでした。'+error.message}
  finally{routeBusy=false}
 }
 cloud.onState(()=>queueMicrotask(openNotificationRoute));
 window.addEventListener('hashchange',openNotificationRoute);
 pinForm.onsubmit=async e=>{
  e.preventDefault();
  const button=pinForm.querySelector('button');
  if(button.disabled)return;
  button.disabled=true;pinForm.elements.pin.disabled=true;pinMessage.textContent='保存中…';
  try{await cloud.changePin(pinForm.elements.pin.value);pinForm.reset();pinMessage.textContent='保存しました。新しい番号でログインしてください。'}
  catch(error){pinMessage.textContent='保存できませんでした。'+error.message}
  finally{button.disabled=false;pinForm.elements.pin.disabled=false}
 };
 login.onclick=async()=>{
  if(state.provider==='apps-script'){showPinLogin();return}
  try{await cloud.login()}
  catch{status.textContent='ログインできませんでした。接続を確認して再度お試しください。';menu.showModal()}
 };
 logout.onclick=async()=>{
  const detail={};
  if(!window.dispatchEvent(new CustomEvent('attendance-before-logout',{cancelable:true,detail}))){
   if(detail.message)status.textContent=detail.message;
   return;
  }
  try{await cloud.logout();menu.close()}
  catch{status.textContent='この端末からログアウトしました。サーバーへの通知を確認できませんでした。'}
 };
}

export function showPinLogin(){const dialog=document.createElement('dialog');dialog.className='record-dialog pin-login-dialog';dialog.innerHTML='<form class="dialog-body"><h2>会員ログイン</h2><p>登録名は高座名です。ログインできないときは結友亭の管理者にご連絡ください。</p><label>登録名<input name="memberName" autocomplete="username" required placeholder="高座名"></label><label>暗証番号（数字4桁）<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="current-password" required></label><label class="remember-login"><input name="remember" type="checkbox" checked>この端末でログイン状態を記憶する</label><p class="muted">180日間使わなかった場合は再ログインします。共有端末ではチェックを外してください。</p><p role="alert"></p><div class="form-actions"><button class="primary">ログイン</button><button type="button" data-close>閉じる</button></div></form>';document.body.append(dialog);try{dialog.querySelector('[name=memberName]').value=localStorage.getItem('yuitei.login.name')||''}catch{}dialog.querySelector('[data-close]').onclick=()=>{dialog.close();dialog.remove()};dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=e.target,b=f.querySelector('button');b.disabled=true;try{await cloud.login(f.elements.memberName.value.trim(),f.elements.pin.value,f.elements.remember.checked);try{if(f.elements.remember.checked)localStorage.setItem('yuitei.login.name',f.elements.memberName.value.trim());else localStorage.removeItem('yuitei.login.name')}catch{}f.elements.pin.value='';dialog.close();dialog.remove()}catch(error){f.querySelector('[role=alert]').textContent=error.message}finally{b.disabled=false}};dialog.showModal()}
