export function createPinClient(endpoint,state,emit){
 const sessionKey='yuitei.session';
 const identityKey=sessionKey+'.identity';
 const viewKey=sessionKey+'.views.v1';
 const identityMaxAge=30*60*1000;
 const freshFor=60*1000,maxViewAge=10*60*1000;

 const readStorage=store=>{try{return store.getItem(sessionKey)||''}catch{return ''}};
 const removeStorage=store=>{try{store.removeItem(sessionKey)}catch{}};
 let token=readStorage(localStorage)||readStorage(sessionStorage),remember=!!readStorage(localStorage),epoch=0,rosterVersion=0,rosterRequest=null;
 function forget(){removeStorage(localStorage);removeStorage(sessionStorage);try{sessionStorage.removeItem(sessionKey+'.temporary')}catch{}}
 function persist(){forget();try{(remember?localStorage:sessionStorage).setItem(sessionKey,token);if(!remember)sessionStorage.setItem(sessionKey+'.temporary','yes')}catch{try{sessionStorage.setItem(sessionKey,token)}catch{}}}
 // Upgrade a still-valid tab session without retaining the PIN.
 if(token&&!remember){try{if(sessionStorage.getItem(sessionKey+'.temporary')!=='yes'){remember=true;persist()}}catch{}}

 // This tab may show recent server responses while new authenticated reads are in flight.
 const views=new Map();
 const cacheable=action=>action==='read'||action==='roster';
 const viewStorage=()=>remember&&readStorage(localStorage)===token?localStorage:sessionStorage;
 function readViews(){
  try{
   const saved=JSON.parse(viewStorage().getItem(viewKey));
   if(!saved||saved.token!==token||saved.endpoint!==endpoint||!Array.isArray(saved.entries))return;
   for(const [key,entry] of saved.entries){
    const age=Date.now()-entry.time;
    if(Number.isFinite(entry.time)&&cacheable(...JSON.parse(key))&&age>=0&&age<maxViewAge)views.set(key,entry);
   }
  }catch{}
 }
 function saveView(key,value,time=Date.now()){
  views.delete(key);views.set(key,{value,time});
  flushViews();
 }
 function flushViews(){
  try{
   for(const [key,entry] of views)if(!Number.isFinite(entry.time)||entry.time>Date.now()||Date.now()-entry.time>=maxViewAge)views.delete(key);
   while(views.size>20)views.delete(views.keys().next().value);
   const serialized=JSON.stringify({token,endpoint,entries:[...views]});
   if(serialized.length<=1500000)viewStorage().setItem(viewKey,serialized);
   else viewStorage().removeItem(viewKey);
  }catch{}
 }
 const streams=new Map(),pending=new Map(),attendanceWrites=new Set();
 const overviewVisible=!!document.getElementById?.('attendance-overview');
 const offlineList=overviewVisible||!!document.getElementById?.('rehearsals');
 const overviewWrites=new Set(['attendanceSave','attendanceProxy','planAttendanceSave','planAttendanceSaveChecked','planAttendanceSaveFromLink',
  'archivePast','backupRestore','memberSave']);
 let overviewRequest=0,latestOverviewRequest=0,latestOverviewTime=0,completedOverviewWrite=0;
 function publishOverview(overview,error=false){
  if(overview)state.attendanceOverview=overview;
  state.attendanceOverviewError=error;
  window.dispatchEvent(new Event('attendance-overview-change'));
 }
 async function call(action,body={},fresh=false){
  const protectedAttendance=/^(attendance|planAttendance)/.test(action)||
   ['archivePast','importLocal','backupRestore'].includes(action)||
   action==='read'&&body.name==='history'||
   action==='save'&&['events','rehearsals','history'].includes(body.name);
  if(protectedAttendance&&state.mealAttendanceRevision!==2)
   throw Error('出欠・記録を安全に利用するには共通保存の更新が必要です。');
  const version=epoch;
  const read=!fresh&&['session','read','roster','members'].includes(action),key=JSON.stringify([epoch,action,body]);
  if(read&&pending.has(key))return pending.get(key);
  const schedule=['events','rehearsals'].includes(body.name);
  const overviewRead=overviewVisible&&action==='read'&&schedule;
  const overviewWrite=overviewVisible&&(action==='save'&&schedule||overviewWrites.has(action));
  const requestId=overviewRead||overviewWrite?++overviewRequest:0;
  const previousWrite=completedOverviewWrite;
  const request=(async()=>{
   const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);
   try{
    const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,token,...body,...(offlineList&&action==='read'&&schedule?{offlineList:true}:{}),...(requestId?{attendanceOverview:true}:{})}),redirect:'follow',keepalive:action==='usageRecord',signal:controller.signal});
    if(!response.ok)throw Error('共通保存に接続できません。');
    const result=await response.json();
    if(version!==epoch&&action!=='logout')throw Error('ログイン状態が変わりました。');
    if(!result.ok){
     const error=Error(result.error||'操作できませんでした。');
     error.sessionInvalid=action!=='login'&&action!=='usageRecord'&&/会員ログインが必要|ログインの期限/.test(error.message);
     if(version===epoch&&token&&error.sessionInvalid)signOut();
     throw error;
    }
    if(schedule&&version===epoch&&state.user&&result.doc?.items){
     try{
      const store=viewStorage(),key='yuitei.offline';
      const old=JSON.parse(store.getItem(key)||'{}');
      const snapshot=old.token===token&&old.endpoint===endpoint?old:{token,endpoint};
      const saveList=(name,items)=>{
       snapshot[name]={time:Date.now(),rows:items.filter(r=>!r.archivedAt).map(r=>
        [r.date,r.time,r.title||r.otherContent,r.venue].filter(Boolean).join('　')).sort()};
      };
      saveList(body.name,result.doc.items);
      if(result.companion)saveList(body.name==='events'?'rehearsals':'events',result.companion);
      store.setItem(key,JSON.stringify(snapshot));
     }catch{}
    }
    if(requestId){
     const overview=result.attendanceOverview;
     const timestamp=overview?.asOf;
     if(overviewWrite)completedOverviewWrite++;
     // No response that started before a confirmed answer can replace that answer.
     if(Number.isFinite(timestamp)&&Array.isArray(overview.items)&&
        (overviewWrite||previousWrite===completedOverviewWrite)&&
        (timestamp>latestOverviewTime||timestamp===latestOverviewTime&&requestId>latestOverviewRequest)){
      latestOverviewTime=timestamp;latestOverviewRequest=requestId;
      publishOverview(overview);
     }else if(result.attendanceOverviewUnavailable&&requestId>latestOverviewRequest)publishOverview(undefined,true);
    }
    return result;
   }catch(error){
    if(overviewRead&&version===epoch&&requestId>latestOverviewRequest&&previousWrite===completedOverviewWrite)
     publishOverview(undefined,true);
    if(error.name==='AbortError')throw Error('接続に時間がかかっています。接続を確認して再度お試しください。');
    if(error instanceof TypeError||error instanceof SyntaxError||/^[ -~]+$/.test(error.message))throw Error('電波が弱いようです。接続を確認してください。');
    throw error;
   }finally{clearTimeout(timeout)}
  })();
  if(read)pending.set(key,request);
  try{return await request}finally{if(read&&pending.get(key)===request)pending.delete(key)}
 }
 // The snapshot only starts the UI. Every data request still sends the token to Apps Script.
 function cachedMember(){
  try{
   const saved=JSON.parse(viewStorage().getItem(identityKey));
   const age=Date.now()-saved.checkedAt;
   if(!Number.isFinite(saved.checkedAt)||age<0||age>=identityMaxAge){
    viewStorage().removeItem(identityKey);viewStorage().removeItem(viewKey);
    return null;
   }
   return saved.token===token&&saved.endpoint===endpoint?saved.member:null;
  }catch{return null}
 }
 function rememberMember(member){
  try{viewStorage().setItem(identityKey,JSON.stringify({token,endpoint,member,checkedAt:Date.now()}))}catch{}
 }
 function clear(){
  state.attendanceOverview=null;state.attendanceOverviewError=false;latestOverviewTime=0;latestOverviewRequest=0;completedOverviewWrite=0;
  for(const store of [localStorage,sessionStorage]){
   try{for(const key of [identityKey,viewKey,'yuitei.offline'])store.removeItem(key)}catch{}
  }
  views.clear();epoch++;rosterRequest=null;for(const entry of streams.values()){stopTimer(entry);entry.closed=true}streams.clear();pending.clear();attendanceWrites.clear()}
 function identity(member){state.connectionIssue=null;state.user=member?{uid:member.id,email:member.name}:null;state.eventTools=member?.eventTools===true;state.stageName=member?.name||null;state.role=member?.role||null;state.owner=!!member?.owner;state.attendanceProxy=member?.attendanceProxy===true;state.attendanceReminderRevision=member?.attendanceReminderRevision;state.mealAttendanceRevision=member?.mealAttendanceRevision;state.rehearsalBatch=member?.rehearsalBatch===true;state.mealAttendance=member?.mealAttendance===true&&member.mealAttendanceRevision===2;state.ready=true;state.message=member?'共通保存：'+member.name+'（'+({admin:'管理者',editor:'編集可',viewer:'会員'}[member.role])+'）':'登録名と4桁の暗証番号でログインしてください。';emit()}
 function signOut(){
  if(readStorage(localStorage)===token)removeStorage(localStorage);
  if(readStorage(sessionStorage)===token)removeStorage(sessionStorage);
  try{localStorage.removeItem('yuitei.login.name')}catch{}
  token='';remember=false;clear();identity(null);
 }
 const streamKey=(action,args)=>JSON.stringify([action,args]);
 function deliver(entry,error,changed=true){
  for(const subscriber of [...entry.subscribers]){
   try{
    if(error){subscriber.needsValue=true;subscriber.onError?.(error)}
    else if(changed||subscriber.needsValue){subscriber.needsValue=false;subscriber.fn(structuredClone(entry.value),entry.updatedAt)}
   }catch{}
  }
 }
 function stopTimer(entry){
  if(entry.timer!==null){clearInterval(entry.timer);entry.timer=null}
 }
 async function load(entry,supersede=false){
  if(entry.closed||!entry.subscribers.size||entry.inFlight&&!supersede)return;
  const request={};
  entry.inFlight=request;
  const version=entry.version;
  try{
   const result=await call(entry.action,entry.args,supersede);
   if(entry.closed||version!==entry.version)return;
   const value=entry.action==='read'?result.doc:result.rows;
   const changed=!entry.hasValue||(entry.action==='read'
    ? value?.revision!==entry.value?.revision||entry.restored&&JSON.stringify(value)!==JSON.stringify(entry.value)
    : JSON.stringify(value)!==JSON.stringify(entry.value));
   entry.restored=false;entry.value=value;entry.hasValue=true;entry.updatedAt=Date.now();entry.error='';
   if(state.user&&cacheable(entry.action,entry.args))saveView(streamKey(entry.action,entry.args),value,entry.updatedAt);
   deliver(entry,null,changed||entry.action==='attendanceRead');
  }catch(error){
   if(!entry.closed&&version===entry.version){entry.error=error.message;deliver(entry,error.message)}
  }finally{
   if(entry.inFlight===request){
    entry.inFlight=false;
    if(entry.again){entry.again=false;load(entry)}
   }
  }
 }
 function refreshIfStale(entry,now){
  if(entry.restored&&(now<entry.updatedAt||now-entry.updatedAt>=maxViewAge)){
   entry.restored=false;entry.hasValue=false;entry.value=null;
   views.delete(streamKey(entry.action,entry.args));flushViews();
   deliver(entry,null);
  }
  if(entry.action==='attendanceRead'||entry.error||!entry.hasValue||now-entry.updatedAt>=freshFor)load(entry);
 }
 function watch(action,args,fn,onError){
  const now=Date.now(),key=streamKey(action,args);
  for(const [id,other] of streams){
   if(!other.subscribers.size&&!other.inFlight&&!attendanceWrites.has(other.args.id)&&now-other.updatedAt>60000)streams.delete(id);
  }
  let entry=streams.get(key);
  if(!entry){
   const saved=views.get(key);
   // Revalidate restored documents even within the normal polling interval.
   entry={action,args,restored:!!saved,subscribers:new Set(),hasValue:!!saved,value:saved?.value,updatedAt:saved?.time||0,error:'',version:0,inFlight:false,closed:false,timer:null};
   streams.set(key,entry);
  }
  const subscriber={fn,onError,needsValue:true};
  entry.subscribers.add(subscriber);
  if(entry.timer===null)entry.timer=setInterval(()=>{if(document.visibilityState!=='hidden')refreshIfStale(entry,Date.now())},60000);
  if(action!=='attendanceRead'&&entry.hasValue&&now>=entry.updatedAt&&now-entry.updatedAt<maxViewAge){
   queueMicrotask(()=>{
    if(entry.closed||!entry.hasValue||!entry.subscribers.has(subscriber)||!subscriber.needsValue)return;
    subscriber.needsValue=false;
    fn(structuredClone(entry.value));
    if(entry.error)onError?.(entry.error);
   });
  }
  if(action==='attendanceRead'){
   if(entry.inFlight){entry.version++;entry.again=true}else load(entry);
  }else if(action==='read'&&(entry.restored||overviewVisible&&!overviewRequest&&['events','rehearsals'].includes(args.name)))load(entry);
  else refreshIfStale(entry,now);
  return()=>{entry.subscribers.delete(subscriber);if(!entry.subscribers.size)stopTimer(entry)};
 }
 function refresh(action,name){
  for(const key of views.keys()){const [type,args]=JSON.parse(key);if((!action||type===action)&&(!name||args.name===name))views.delete(key)}
  flushViews();
  for(const entry of streams.values())if((!action||entry.action===action)&&(!name||entry.args.name===name)){
   entry.version++;entry.updatedAt=0;
   if(entry.inFlight)entry.again=true;else load(entry);
  }
 }
 function confirmed(action,args,value){
  const key=streamKey(action,args),entry=streams.get(key);
  if(action==='read'&&(entry?.value?.revision??views.get(key)?.value?.revision)>value.revision)return;
  const time=Date.now();
  if(state.user&&cacheable(action,args))saveView(key,value,time);
  if(!entry)return;
  entry.version++;entry.restored=false;entry.value=value;entry.hasValue=true;entry.updatedAt=time;deliver(entry);
 }
 async function writeAttendance(id,action,fields){
   if(attendanceWrites.has(id))throw Error('出欠を保存しています。しばらくお待ちください。');
   const version=epoch;
   attendanceWrites.add(id);
   try{
    const result=await call(action,{id,...fields});
    if(version!==epoch)throw Error('会員ログインを確認してください。');
    const entry=streams.get(streamKey('attendanceRead',{id}));
    // Supersede reads started before the acknowledgement. Only server rows are published.
    if(entry){
     entry.version++;
     entry.again=false;load(entry,true);
    }
    return result;
   }finally{if(version===epoch)attendanceWrites.delete(id)}
 }
 window.addEventListener('storage',event=>{if(event.storageArea===localStorage&&(event.key===sessionKey||event.key===null)&&readStorage(localStorage)!==token&&remember){signOut()}});
 function refreshVisible(){
  const now=Date.now();
  for(const entry of streams.values())if(entry.subscribers.size)refreshIfStale(entry,now);
 }
 let usageRequest,trackForeground=false;
 function recordVisibleUsage(){
  if(!trackForeground||!token||!state.user||document.hidden||usageRequest?.version===epoch)return;
  const request={version:epoch};
  usageRequest=request;
  function send(){
   if(usageRequest!==request||request.version!==epoch||request.sent)return;
   request.sent=true;
   clearTimeout(request.timer);
   void call('usageRecord',{},true).catch(()=>{}).finally(()=>{
    if(usageRequest===request)usageRequest=null;
   });
  }
  // Bound the delay even if the first read stalls or frames are throttled.
  request.flush=send;
  request.timer=setTimeout(send,3000);
  window.requestAnimationFrame(()=>window.requestAnimationFrame(async()=>{
   await Promise.allSettled([...pending.values()]);
   if(window.requestIdleCallback)window.requestIdleCallback(send,{timeout:1000});
   else setTimeout(send,0);
  }));
 }
 window.addEventListener('focus',refreshVisible);
 window.addEventListener('pagehide',()=>usageRequest?.flush());
 document.addEventListener('visibilitychange',()=>{if(document.hidden)usageRequest?.flush();else {refreshVisible();recordVisibleUsage()}});
 window.addEventListener('pageshow',event=>{
  if(!event.persisted||!token)return;
  if((readStorage(localStorage)||readStorage(sessionStorage))!==token)signOut();
  else {refreshVisible();recordVisibleUsage()}
 });
 async function deviceSubscription(){
  try{
   const registration=await navigator.serviceWorker?.getRegistration();
   return await registration?.pushManager?.getSubscription();
  }catch{return null}
 }
 async function reconcileDeviceSubscription(version){
  const sub=await deviceSubscription();
  if(!sub||version!==epoch)return;
  try{
   const status=await call('pushStatus',{endpoint:sub.endpoint},true);
   if(status.differentMember&&version===epoch)await sub.unsubscribe();
  }catch{} // A missing notification API must not block sign-in.
 }
 async function roster({force=false}={}){
  const key=streamKey('roster',{});
  const cached=views.get(key);
  if(!force&&cached&&Date.now()>=cached.time&&Date.now()-cached.time<freshFor)return structuredClone(cached.value);
  if(rosterRequest)return rosterRequest;
  if(force){views.delete(key);flushViews()}
  const version=epoch, generation=rosterVersion;
  const request=call('roster',{},true).then(result=>{
   if(version!==epoch)throw Error('ログイン状態が変わりました。');
   if(generation!==rosterVersion)return roster();
   saveView(key,result.members);
   return structuredClone(result.members);
  }).finally(()=>{if(rosterRequest===request)rosterRequest=null});
  rosterRequest=request;
  return request;
 }
 return {
  async start({recordUsage=false}={}){
   trackForeground=recordUsage;
   state.provider='apps-script';
   if(!token){identity(null);return}
   const member=cachedMember();
   if(member?.mealAttendanceRevision===2){
    readViews();identity(member);
    if(recordUsage)recordVisibleUsage();
    const version=epoch;
    void call('session',{remember}).then(({member:fresh})=>{
     if(version!==epoch||!fresh)return;
     if(member.id!==fresh.id||member.role!==fresh.role)clear();
     rememberMember(fresh);
     if(JSON.stringify(member)!==JSON.stringify(fresh))identity(fresh);
    }).catch(()=>{}); // call handles invalid sessions. A failure never extends the TTL.
    return;
   }
   try{
    const {member}=await call('session',{remember});
    rememberMember(member);if(member.mealAttendanceRevision===2)readViews();identity(member);if(recordUsage)recordVisibleUsage();
   }catch(error){if(!error.sessionInvalid)throw error}
  },
  async login(name,pin,keep=true){const result=await call('login',{name,pin,remember:keep});clear();token=result.token;remember=keep;persist();rememberMember(result.member);identity(result.member);if(trackForeground)recordVisibleUsage();void reconcileDeviceSubscription(epoch)},
  async push(action,data){
   const result=await call(action,data,true);
   if(action==='eventTask'&&result.doc)confirmed('read',{name:'events'},result.doc);
   return result;
  },
  async logout(){
   const unsubscribe=deviceSubscription().then(sub=>sub?.unsubscribe());
   const request=call('logout');signOut();
   const [server,local]=await Promise.allSettled([request,unsubscribe]);
   if(server.status==='rejected')throw server.reason;
   if(local.status==='rejected')throw local.reason;
  },
  reservation(action,data){return call(action,data,true)},
  flyer(action,data){return call(action,data,true)},
  backups(){return call('backupList',{},true)},
  createBackup(){return call('backupCreate',{},true)},
  async restoreBackup(id,expected){const result=await call('backupRestore',{id,expected},true);views.clear();flushViews();refresh();return result},
  async readShared(name){return (await call('read',{name},true)).doc},
  async readAttendance(id){return (await call('attendanceRead',{id})).rows},
  watch(name,fn,onError){return watch('read',{name},fn,onError)},watchAttendance(id,fn,onError){return watch('attendanceRead',{id},fn,onError)},
  async save(name,payload,revision){
   try{
    const result=await call('save',{name,items:payload.items,revision,...(payload.dataManagement?{dataManagement:true}:{})});
    // The reset instruction belongs to the successful request, not the saved schedule.
    if(name==='events'||name==='rehearsals')for(const item of payload.items)delete item.resetMeal;
    confirmed('read',{name},{items:payload.items,revision:result.revision});
    return result.revision;
   }catch(error){
    if(/ほかの端末で更新/.test(error.message))refresh('read',name);
    throw error;
   }
  },
  async respondAttendance(id,status){await writeAttendance(id,'attendanceSave',{status})},
  proxyAttendance(id,name,status){return writeAttendance(id,'attendanceProxy',{name,status})},
  roster,
  async archivePast(data){const version=epoch,result=await call('archivePast',data);if(version===epoch){if(result.rehearsals)confirmed('read',{name:'rehearsals'},result.rehearsals);refresh('read')}return result},
  async importLocal(data){const result=await call('importLocal',data);refresh();return result},
  async members(){return (await call('members')).members},async memberSave(member){const result=await call('memberSave',{member});rosterVersion++;rosterRequest=null;views.delete(streamKey('roster',{}));flushViews();return result.member},
  async changePin(pin){await call('changePin',{pin});signOut()}
 };
}
