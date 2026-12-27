// Settings and delivery history are independent of attendance backups and performance notifications.
const attendanceAutoPrefix_='ATTENDANCE_AUTO_';
const attendanceAutoControlKey_=attendanceAutoPrefix_+'CONTROL';
const attendanceAutoDayMs_=86400000;
const attendanceAutoRetention_=30*attendanceAutoDayMs_;
const attendanceAutoSlots_=['threeDays','beforeDeadline'];

function attendanceAutoKey_(type,id){
 return attendanceAutoPrefix_+'EVENT_'+digest_(JSON.stringify([type,id]));
}
function attendanceAutoSlotKey_(key,slot){return key+'_'+slot}
function attendanceAutoDay_(now){
 return new Date(now+9*3600000).toISOString().slice(0,10);
}
function attendanceAutoShiftDay_(day,offset){
 return new Date(Date.parse(day+'T00:00:00Z')+offset*attendanceAutoDayMs_).toISOString().slice(0,10);
}
function attendanceAutoWindow_(now){
 // Leave the first half of the existing 08:00 performance-notification hour free.
 const minute=Math.floor((now+9*3600000)%attendanceAutoDayMs_/60000);
 return minute>=510&&minute<540;
}
function attendanceAutoRead_(values,key){
 return JSON.parse(values[key]||'null');
}
function attendanceAutoControl_(values){
 return attendanceAutoRead_(values,attendanceAutoControlKey_)||{enabled:false,revision:0,generation:0,enabledAt:0};
}
function attendanceAutoEnabled_(control,config){
 return control.enabled===true&&config?.enabled===true&&config.generation===control.generation;
}
function attendanceAutoBytes_(text){return unescape(encodeURIComponent(text)).length}
function attendanceAutoCapacity_(values){
 let used=0,shared=0;
 for(const [name,value] of Object.entries(values)){
  const size=attendanceAutoBytes_(name+value);
  shared+=size;
  if(name.startsWith(attendanceAutoPrefix_))used+=size;
 }
 return {used,limit:64000,shared,sharedLimit:460000};
}
function attendanceAutoWrite_(props,values,key,record){
 const value=JSON.stringify(record),size=attendanceAutoBytes_(value);
 const added=attendanceAutoBytes_(key+value)-(values[key]===undefined?0:attendanceAutoBytes_(key+values[key]));
 const capacity=attendanceAutoCapacity_(values);
 if(size>8000||added>0&&(capacity.used+added>capacity.limit||capacity.shared+added>capacity.sharedLimit)){
  const error=Error('通知台帳の容量不足のため、自動リマインドを停止しました。');
  error.attendanceCapacity=true;
  throw error;
 }
 props.setProperty(key,value);
 values[key]=value;
}
function attendanceAutoCapacityStop_(props,values){
 const control=attendanceAutoControl_(values);
 props.setProperty(attendanceAutoControlKey_,JSON.stringify({...control,enabled:false,enabledAt:0,
  revision:control.revision+1,stopReason:'capacity'}));
}
function attendancePerformanceKey_(id){return attendanceAutoPrefix_+'PERFORMANCE_'+digest_(id)}
// Call under the same script lock as attendanceAutoClaim_. A committed claim wins
// even on an unknown transport outcome, and outlives device replacement or Drive restore.
function attendancePerformanceMayClaim_(props,payload,memberId,day){
 if(!props.getProperty(attendanceAutoControlKey_))return true;
 const eventKey=attendanceAutoKey_('event',payload.detail);
 if(!attendanceAutoSlots_.some(slot=>props.getProperty(attendanceAutoSlotKey_(eventKey,slot)))&&
    !props.getProperty(eventKey))return true;
 const values=props.getProperties(),memberKey=attendanceAutoMemberKey_({id:memberId});
 if(attendanceAutoSlots_.some(slot=>{
  const ledger=attendanceAutoRead_(values,attendanceAutoSlotKey_(eventKey,slot));
  const attempt=ledger?.attempts?.[memberKey];
  return ledger?.day===day&&(ledger.closed||attempt&&attempt!=='pending'&&attempt!=='skipped');
 }))return false;
 if(!attendanceAutoEnabled_(attendanceAutoControl_(values),attendanceAutoRead_(values,eventKey)))return true;
 const key=attendancePerformanceKey_(payload.detail);
 const previous=attendanceAutoRead_(values,key);
 const record=previous?.day===day?previous:{day,members:{}};
 if(record.members[memberKey])return record.members[memberKey]===payload.id;
 record.members[memberKey]=payload.id;
 try{attendanceAutoWrite_(props,values,key,record)}
 catch(error){
  if(!error.attendanceCapacity)throw error;
  // Stop the optional channel before allowing a legacy performance delivery.
  attendanceAutoCapacityStop_(props,values);
 }
 return true;
}
function attendanceAutoCompact_(props,values,now){
 for(const [key,text] of Object.entries(values)){
  if(key.startsWith(attendanceAutoPrefix_+'PERFORMANCE_')&&JSON.parse(text).day<attendanceAutoDay_(now)){
   props.deleteProperty(key);
   delete values[key];
   continue;
  }
  if(!key.startsWith(attendanceAutoPrefix_+'EVENT_')||!attendanceAutoSlots_.some(slot=>key.endsWith('_'+slot)))continue;
  const row=JSON.parse(text);
  if(!row.closed&&now-Date.parse(row.at)>=attendanceAutoRetention_)
   attendanceAutoWrite_(props,values,key,{day:row.day,at:row.at,closed:true});
 }
}
function attendanceAutoPlanAvailable_(db,plan,now){
 return attendanceGuidancePlanReason_(db,plan,now)===null;
}
function attendanceAutoFields_(db,member,plan,now){
 if(!member?.active)return [];
 const result=attendanceGuidance_(db,member,plan,now);
 if(result.reason||result.fields.some(field=>field.state!=='answered'&&field.state!=='unanswered'))return [];
 return result.fields.filter(field=>field.state==='unanswered');
}
function attendanceAutoDevices_(values,db){
 const members=new Map(db.members.filter(member=>member.active).map(member=>[member.id,member]));
 const devices=new Map();
 for(const [id,raw] of Object.entries(values)){
  if(!id.startsWith('PUSH_SUB_'))continue;
  const row=JSON.parse(raw),member=members.get(row?.memberId);
  if(!member||member.epoch!==row.epoch||!row.registration||!row.session||!row.endpoint)continue;
  const previous=devices.get(member.id);
  // Existing registrations may have no date. Use a stable tie-breaker for those rows.
  const at=Number(row.registeredAt||0),previousAt=Number(previous?.row.registeredAt||0);
  if(!previous||at>previousAt||at===previousAt&&id<previous.id)devices.set(member.id,{id,row});
 }
 return devices;
}
function attendanceAutoSummary_(ledger){
 if(!ledger||ledger.closed)return null;
 const states=Object.values(ledger.attempts);
 return {
  at:ledger.lastAt||ledger.at,target:states.length,accepted:states.filter(state=>state==='accepted').length,
  failed:states.filter(state=>state==='failed').length,expired:states.filter(state=>state==='expired').length,
  unknown:states.filter(state=>state==='unknown').length,
  skipped:ledger.skipped+states.filter(state=>state==='skipped').length,
 };
}
function attendanceAutoManualToday_(values,type,id,day){
 const last=attendanceAutoRead_(values,'ATTENDANCE_REMINDER_'+digest_(type+':'+id));
 return !!last?.at&&attendanceAutoDay_(Date.parse(last.at))===day;
}
function attendanceAutoManualBlocked_(props,type,id,now){
 const key=attendanceAutoKey_(type,id),values=props.getProperties(),day=attendanceAutoDay_(now);
 return attendanceAutoEnabled_(attendanceAutoControl_(values),attendanceAutoRead_(values,key))||
  attendanceAutoSlots_.some(slot=>{
   const ledger=attendanceAutoRead_(values,attendanceAutoSlotKey_(key,slot));
   return ledger?.day===day&&Object.values(ledger.attempts||{}).some(state=>state!=='pending'&&state!=='skipped');
  });
}
function attendanceAutoStopForRestore_(){
 const props=PropertiesService.getScriptProperties(),values=props.getProperties();
 if(!Object.keys(values).some(key=>key.startsWith(attendanceAutoPrefix_)))return;
 const control=attendanceAutoControl_(values);
 props.setProperty(attendanceAutoControlKey_,JSON.stringify({
  ...control,enabled:false,enabledAt:0,revision:control.revision+1,generation:control.generation+1,
 }));
}
function attendanceAutoStopRemoved_(props,type,items,previous){
 const remaining=new Set(items.map(item=>item.id));
 for(const item of previous){
  if(remaining.has(item.id))continue;
  const key=attendanceAutoKey_(type,item.id),config=JSON.parse(props.getProperty(key)||'null');
  if(config?.enabled)props.setProperty(key,JSON.stringify({...config,enabled:false,revision:config.revision+1}));
 }
}
function attendanceAutoReport_(db,values,now){
 const control=attendanceAutoControl_(values);
 const devices=attendanceAutoDevices_(values,db);
 const events=[],found=new Set();
 for(const [type,collection] of [['event','events'],['rehearsal','rehearsals']]){
  for(const item of db.shared[collection]?.items||[]){
   let plan;
   try{plan=attendancePlan_(db,type,item.id)}catch{continue}
   const key=attendanceAutoKey_(type,item.id),config=attendanceAutoRead_(values,key);
   found.add(key);
   const available=attendanceAutoPlanAvailable_(db,plan,now);
   const result=attendanceAutoSlots_.map(slot=>attendanceAutoSummary_(attendanceAutoRead_(values,attendanceAutoSlotKey_(key,slot))))
    .filter(Boolean).sort((a,b)=>b.at.localeCompare(a.at))[0]||null;
   if(!available&&!result&&!config?.enabled)continue;
   const targets=available?db.members.flatMap(member=>attendanceAutoFields_(db,member,plan,now).length?
    [{name:member.name,registered:devices.has(member.id)}]:[]):[];
   events.push({type,id:item.id,title:item.title,date:item.date,available,
    enabled:config?.enabled===true&&config.generation===control.generation,deadline:config?.deadline??null,
    revision:config?.revision||0,targets,result});
  }
 }
 // Deleted schedules no longer have a shared row; keep a recent delivery summary visible.
 for(const key of Object.keys(values)){
  if(!key.startsWith(attendanceAutoPrefix_+'EVENT_')||found.has(key)||attendanceAutoSlots_.some(slot=>key.endsWith('_'+slot)))continue;
  const config=attendanceAutoRead_(values,key);
  const last=attendanceAutoSlots_.map(slot=>attendanceAutoRead_(values,attendanceAutoSlotKey_(key,slot)))
   .filter(row=>row?.event&&!row.closed).sort((a,b)=>b.at.localeCompare(a.at))[0];
  if(last)events.push({...last.event,available:false,enabled:false,deadline:config.deadline,
   revision:config.revision,targets:[],result:attendanceAutoSummary_(last)});
 }
 events.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 return {enabled:control.enabled,revision:control.revision,events,capacity:{...attendanceAutoCapacity_(values),stopReason:control.stopReason||null}};
}
function attendanceAutoDeadline_(deadline,now){
 if(deadline===null)return null;
 if(typeof deadline!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(deadline))
  throw Error('通知締切の日付と時刻を確認してください。');
 const parsed=Date.parse(deadline+':00+09:00');
 if(!Number.isFinite(parsed)||new Date(parsed+9*3600000).toISOString().slice(0,16)!==deadline||parsed<=now)
  throw Error('通知締切は未来の日時を入力してください。');
 return deadline;
}
function attendanceAutoAdmin_(db,member,req){
 admin_(member);
 const props=PropertiesService.getScriptProperties(),values=props.getProperties(),now=Date.now();
 const control=attendanceAutoControl_(values);
 if(req.operation==='report')attendanceAutoCompact_(props,values,now);
 if(req.operation==='configure'){
  if(typeof req.enabled!=='boolean')throw Error('設定を確認してください。');
  // A stale settings page may always stop delivery. Further enables require a fresh revision.
  if(req.enabled&&req.revision!==control.revision)throw Error('設定が変更されました。再読み込みしてください。');
  if(!req.enabled||req.enabled!==control.enabled){
   const record={...control,enabled:req.enabled,revision:control.revision+1,enabledAt:req.enabled?now:0,stopReason:req.enabled?null:control.stopReason};
   if(req.enabled){
    attendanceAutoCompact_(props,values,now);
    attendanceAutoWrite_(props,values,attendanceAutoControlKey_,record);
   }else{
    const text=JSON.stringify(record);
    props.setProperty(attendanceAutoControlKey_,text);
    values[attendanceAutoControlKey_]=text;
   }
  }
 }else if(req.operation==='configureEvent'){
  if(typeof req.enabled!=='boolean')throw Error('設定を確認してください。');
  const plan=attendancePlan_(db,req.type,req.id);
  const key=attendanceAutoKey_(req.type,req.id),saved=attendanceAutoRead_(values,key);
  const revision=saved?.revision||0;
  if(req.enabled&&req.revision!==revision)throw Error('予定の通知設定が変更されました。再読み込みしてください。');
  const deadline=req.enabled?attendanceAutoDeadline_(req.deadline??null,now):saved?.deadline??null;
  const record={type:req.type,id:req.id,enabled:req.enabled,revision:revision+1,generation:control.generation,
   opensAt:saved?.generation===control.generation&&saved.opensAt||now,
   enabledAt:saved?.enabled&&saved.generation===control.generation?saved.enabledAt:now,
   deadline,deadlineChangedAt:deadline===saved?.deadline?saved.deadlineChangedAt||0:now};
  if(req.enabled){
   if(!attendanceAutoPlanAvailable_(db,plan,now))throw Error('現在この予定は通知対象にできません。');
   attendanceAutoCompact_(props,values,now);
   attendanceAutoWrite_(props,values,key,record);
  }else if(saved){
   const text=JSON.stringify(record);
   props.setProperty(key,text);
   values[key]=text;
  }
 }else if(req.operation!=='report')throw Error('通知の設定操作を確認してください。');
 return attendanceAutoReport_(db,values,now);
}
function attendanceAutoDueDates_(control,config,now){
 if(!attendanceAutoEnabled_(control,config)||!attendanceAutoWindow_(now))return null;
 const day=attendanceAutoDay_(now),deadline=config.deadline?Date.parse(config.deadline+':00+09:00'):Infinity;
 if(Number.isNaN(deadline)||now>=deadline||day<=attendanceAutoDay_(Math.max(control.enabledAt,config.enabledAt)))return null;
 return {
  threeDays:attendanceAutoShiftDay_(attendanceAutoDay_(config.opensAt),3),
  beforeDeadline:config.deadline&&day>attendanceAutoDay_(config.deadlineChangedAt||0)?
   attendanceAutoShiftDay_(config.deadline.slice(0,10),-1):null,
 };
}
function attendanceAutoSlot_(db,plan,values,key,control,config,now){
 const dates=attendanceAutoDueDates_(control,config,now);
 if(!dates||!attendanceAutoPlanAvailable_(db,plan,now))return null;
 if(attendancePaused_()||attendanceCompatibility_()||pushMode_()!=='members')return null;
 const day=attendanceAutoDay_(now);
 if(attendanceAutoManualToday_(values,plan.type,plan.item.id,day))return null;
 if(plan.type==='event'&&pushDue_([plan.item],Date.parse(day+'T08:00:00+09:00')).length)return null;
 let existing=null;
 for(const slot of attendanceAutoSlots_){
  const ledger=attendanceAutoRead_(values,attendanceAutoSlotKey_(key,slot));
  if(ledger?.day===day){
   if(ledger.closed||dates[slot]!==day)return null;
   existing=slot;
  }
 }
 return existing||attendanceAutoSlots_.find(slot=>dates[slot]===day&&!values[attendanceAutoSlotKey_(key,slot)])||null;
}
function attendanceAutoMemberKey_(member){return digest_('attendance-auto-member:'+member.id)}
function attendanceAutoClaim_(props,configKey){
 const values=props.getProperties(),control=attendanceAutoControl_(values),config=attendanceAutoRead_(values,configKey);
 const beforeRead=Date.now(),day=attendanceAutoDay_(beforeRead),dates=attendanceAutoDueDates_(control,config,beforeRead);
 if(!dates||!Object.values(dates).includes(day))return null;
 if(attendanceAutoSlots_.some(slot=>{
  const ledger=attendanceAutoRead_(values,attendanceAutoSlotKey_(configKey,slot));
  return ledger?.day===day&&!Object.values(ledger.attempts||{}).includes('pending');
 }))return null;
 const db=readDb_(),now=Date.now();
 let plan;
 try{plan=attendancePlan_(db,config.type,config.id)}catch{return null}
 const slot=attendanceAutoSlot_(db,plan,values,configKey,control,config,now);
 if(!slot)return null;
 const key=attendanceAutoSlotKey_(configKey,slot);
 let ledger=attendanceAutoRead_(values,key);
 const devices=attendanceAutoDevices_(values,db);
 const performance=plan.type==='event'?attendanceAutoRead_(values,attendancePerformanceKey_(plan.item.id)):null;
 const candidates=db.members.filter(member=>member.active&&devices.has(member.id)&&
  !(performance?.day===day&&performance.members[attendanceAutoMemberKey_(member)])&&
  attendanceAutoFields_(db,member,plan,now).length);
 if(!ledger){
  ledger={day:attendanceAutoDay_(now),at:new Date(now).toISOString(),
   event:{type:plan.type,id:plan.item.id,title:plan.item.title,date:plan.item.date},
   skipped:db.members.filter(member=>member.active).length-candidates.length,
   attempts:Object.fromEntries(candidates.map(member=>[attendanceAutoMemberKey_(member),'pending']))};
 }
 const candidate=candidates.find(member=>ledger.attempts[attendanceAutoMemberKey_(member)]==='pending');
 if(!candidate){
  for(const memberKey of Object.keys(ledger.attempts)){
   if(ledger.attempts[memberKey]==='pending')ledger.attempts[memberKey]='skipped';
  }
  attendanceAutoWrite_(props,values,key,ledger);
  return null;
 }
 const memberKey=attendanceAutoMemberKey_(candidate);
 const device=devices.get(candidate.id);
 const fields=attendanceAutoFields_(db,candidate,plan,now);
 const names=fields.map(field=>field.kind==='practice'?(plan.type==='event'?'公演':'稽古'):plan.type==='event'?'打ち上げ':'食事会');
 const deadline=config.deadline?Date.parse(config.deadline+':00+09:00'):Infinity;
 const end=Date.parse(plan.item.date+'T'+(plan.item.endTime||'23:59')+(plan.item.endTime?':00':':59')+'+09:00');
 const ttl=Math.min(900,Math.floor((Math.min(deadline,end)-now)/1000));
 if(!names.length||!Number.isFinite(ttl)||ttl<1)return null;
 const payload={kind:'attendance',type:plan.type,detail:plan.item.id,
  id:digest_(JSON.stringify(['attendance-auto',configKey,slot,memberKey])),
  title:'結友亭の帳面｜出欠確認',body:plan.item.date.slice(5).replace('-','/')+'の'+names.join('・')+'の出欠をお願いします。'};
 // Persist uncertainty before the external call. This entry cannot be reclaimed after a crash.
 ledger.attempts[memberKey]='unknown';
 ledger.lastAt=new Date(now).toISOString();
 attendanceAutoWrite_(props,values,key,ledger);
 return {key,memberKey,device,payload,ttl};
}
function attendanceAutoResult_(props,work,code){
 const values=props.getProperties(),ledger=attendanceAutoRead_(values,work.key);
 if(ledger?.attempts?.[work.memberKey]!=='unknown')return;
 let state='unknown';
 if(code>=200&&code<300)state='accepted';
 else if(code===404||code===410){
  state='expired';
  const current=attendanceAutoRead_(values,work.device.id);
  if(pushSameRegistration_(current,work.device.row))props.deleteProperty(work.device.id);
 }else if(code>=400&&code<500&&![408,429].includes(code))state='failed';
 ledger.attempts[work.memberKey]=state;
 attendanceAutoWrite_(props,values,work.key,ledger);
}

// Owner/editor emergency stop. The web setting uses the same property and lock.
function stopAttendanceReminders(){
 const props=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();
 lock.waitLock(20000);
 try{
  const control=attendanceAutoControl_(props.getProperties());
  props.setProperty(attendanceAutoControlKey_,JSON.stringify({...control,enabled:false,enabledAt:0,revision:control.revision+1}));
 }finally{lock.releaseLock()}
}

// Install separately from the existing performance-notification trigger after approval.
function sendAttendanceReminders(){
 const start=Date.now(),props=PropertiesService.getScriptProperties();
 if(!attendanceAutoWindow_(start)||attendancePaused_()||attendanceCompatibility_()||pushMode_()!=='members')return;
 const values=props.getProperties(),control=attendanceAutoControl_(values);
 if(!control.enabled)return;
 const keys=Object.keys(values).filter(key=>key.startsWith(attendanceAutoPrefix_+'EVENT_')&&
  !attendanceAutoSlots_.some(slot=>key.endsWith('_'+slot))&&attendanceAutoEnabled_(control,attendanceAutoRead_(values,key)));
 const lock=LockService.getScriptLock();
 let sent=0;
 for(const key of keys){
  while(sent<10&&Date.now()-start<60000&&attendanceAutoWindow_(Date.now())){
   if(!lock.tryLock(1000))return;
   let work;
   try{work=attendanceAutoClaim_(props,key)}
   catch(error){
    if(!error.attendanceCapacity)throw error;
    attendanceAutoCapacityStop_(props,props.getProperties());
    return;
   }finally{lock.releaseLock()}
   if(!work)break;
   sent++;
   const code=pushTryDelivery_(work.device.row,work.payload,work.ttl);
   if(!lock.tryLock(1000))return; // The durable claim remains unknown.
   try{attendanceAutoResult_(props,work,code)}
   catch(error){
    if(!error.attendanceCapacity)throw error;
    attendanceAutoCapacityStop_(props,props.getProperties());
    return;
   }finally{lock.releaseLock()}
  }
 }
}
