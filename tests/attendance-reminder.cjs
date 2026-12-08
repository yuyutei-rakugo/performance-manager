const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

function fixture(){
 let now=Date.parse('2026-12-08T09:00+09:00');
 class Clock extends Date{
  constructor(...args){super(...(args.length?args:[now]))}
  static now(){return now}
 }
 const properties={AUTH_SECRET:'fixture-only',PUSH_MODE:'members'};
 const props={
  getProperties:()=>({...properties}),getKeys:()=>Object.keys(properties),getProperty:key=>properties[key]??null,
  setProperty(key,text){properties[key]=String(text)},deleteProperty(key){delete properties[key]},
 };
 let held=false;
 const lock={
  waitLock(){assert(!held,'lock requested twice');held=true},
  tryLock(){if(held)return false;held=true;return true},
  releaseLock(){assert(held);held=false},
 };
 const member=(id,role='viewer')=>({id,name:'会員 '+id,active:true,epoch:1,role});
 const owner=member('owner','admin');
 const rehearsal={id:'practice',title:'本番に含めない個人名',date:'2026-12-18',time:'14:00',endTime:'18:00',
  meal:{state:'planned',name:'会食',details:''}};
 const event={...rehearsal,id:'event',title:'公開予定',date:'2026-12-18'};
 const db={version:1,members:[owner],shared:{rehearsals:{items:[rehearsal]},events:{items:[event]}},
  attendance:{practice:{}},attendancePolicies:{}};
 const sandbox=vm.createContext({
  Date:Clock,PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>lock},
  Utilities:{
   formatDate(date,zone,format){
    assert.equal(zone,'Asia/Tokyo');
    const jst=new Date(date.valueOf()+9*3600000).toISOString();
    if(format==='yyyy-MM-dd')return jst.slice(0,10);
    if(format==='HH')return jst.slice(11,13);
    throw Error(format);
   },
   getUuid:()=>crypto.randomUUID(),
   base64EncodeWebSafe:bytes=>Buffer.from(bytes).toString('base64url'),
   computeHmacSha256Signature:(value,key)=>crypto.createHmac('sha256',key).update(value).digest(),
  },
  ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>text})},
 });
 for(const file of ['Code.gs','Attendance.gs','AttendanceReminder.gs','Push.gs']){
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','google-backend',file),'utf8'),sandbox,{filename:file});
 }
 sandbox.readDb_=()=>{assert(held,'recheck must use shared lock');return structuredClone(db)};
 sandbox.authorize_=(_db,token)=>token==='admin'?owner:member('viewer');
 const sent=[];
 sandbox.pushTryDelivery_=(row,payload,ttl)=>{
  assert(!held,'network request must release attendance lock');
  assert(ttl>=1&&ttl<=900);
  sent.push({row,payload,ttl});
  return 201;
 };
 function request(action,options={},token='admin'){
  return JSON.parse(sandbox.doPost({postData:{contents:JSON.stringify({action,token,...options})}}));
 }
 function configure(operation,options={}){
  const result=request('attendanceReminderAdmin',{operation,...options});
  assert(result.ok,result.error);
  return result;
 }
 function enable(deadline=null){
  configure('configure',{enabled:true,revision:0});
  configure('configureEvent',{type:'rehearsal',id:rehearsal.id,enabled:true,revision:0,deadline});
 }
 function device(id,suffix=id,registeredAt=0){
  const endpoint='https://fcm.googleapis.com/fcm/send/'+suffix;
  const key='PUSH_SUB_'+sandbox.digest_(endpoint);
  const row={memberId:id,epoch:1,registeredAt,registration:'fixture-'+suffix,session:sandbox.digest_(id==='owner'?'admin':id),endpoint,key:'key'};
  properties[key]=JSON.stringify(row);
  return {key,row};
 }
 const setTime=text=>{now=Date.parse(text+':00+09:00')};
 const push=()=>sandbox.sendAttendanceReminders();
 const result=()=>configure('report').events.find(item=>item.id===rehearsal.id).result;
 return {sandbox,properties,props,lock,db,member,rehearsal,event,sent,request,configure,enable,device,setTime,push,result};
}

{
 const f=fixture();
 const {db,properties,sent,configure,enable,device,setTime,push,result,sandbox}=f;
 assert.equal(configure('report').enabled,false);
 assert.match(f.request('attendanceReminderAdmin',{operation:'report'},'viewer').error,/管理者/);
 assert.match(f.request('attendanceReminderTest',{type:'rehearsal',id:f.rehearsal.id},'viewer').error,/管理者/);
 for(const id of ['answered','meal','proxy','unregistered','unknown','expired','stale','excluded','invalid','concurrent'])
  db.members.push(f.member(id));
 for(const id of ['answered','meal','proxy','unknown','expired','stale','excluded','invalid','concurrent'])device(id);
 const newer=device('meal','meal-new',20),expired=device('expired','replaced',20);
 db.members.find(member=>member.id==='stale').epoch++;
 db.attendancePolicies.practice={excludedMemberIds:['excluded']};
 db.attendance.practice.answered={status:'出席',mealStatus:'欠席'};
 db.attendance.practice.meal={status:'未定',mealStatus:'未回答'};
 db.attendance.practice.proxy={status:'欠席',mealStatus:'出席',delegated:true};
 db.attendance.practice.invalid={status:'unexpected'};
 const testDevice=device('owner');
 const existingTest={testAt:Date.parse('2026-12-07T12:00:00Z'),testReceipt:'previous-opened-receipt',testOpenedAt:'2026-12-07T12:00:00Z',testAccepted:true};
 properties[testDevice.key]=JSON.stringify({...testDevice.row,...existingTest});
 properties.PUSH_LAST_TEST='{"accepted":true,"code":201}';
 const before=configured=>configured.events.find(item=>item.id==='practice');
 assert(!before(configure('report')).enabled);
 const test=f.request('attendanceReminderTest',{type:'rehearsal',id:'practice',endpoint:testDevice.row.endpoint});
 assert(test.ok,test.error);
 assert.equal(sent[0].row.memberId,'owner');
 assert.equal(sent[0].payload.detail,'practice');
 assert.match(sent[0].payload.title,/テスト/);
 const stored=JSON.parse(properties[testDevice.key]);
 for(const [key,value] of Object.entries(existingTest))assert.equal(stored[key],value);
 assert.equal(properties.PUSH_LAST_TEST,'{"accepted":true,"code":201}');
 assert.match(f.request('attendanceReminderTest',{type:'rehearsal',id:'practice',endpoint:testDevice.row.endpoint}).error,/1分/);
 assert.equal(result(),null,'admin test never consumes a live reminder slot');
 sent.length=0;
 enable('2026-12-15T16:00');
 assert.deepEqual(before(configure('report')).targets.map(row=>[row.name,row.registered]),
  [['会員 owner',true],['会員 meal',true],['会員 unregistered',false],['会員 unknown',true],['会員 expired',true],['会員 stale',false],['会員 concurrent',true]]);
 db.attendance.practice.owner={status:'未定',mealStatus:'未定'};
 setTime('2026-12-11T08:20');push();assert.equal(sent.length,0);
 setTime('2026-12-11T08:35');
 let reentered=false;
 sandbox.pushTryDelivery_=(row,payload,ttl)=>{
  assert(ttl<=900);
  sent.push({row,payload});
  if(row.memberId==='meal'&&!reentered){
   reentered=true;
   db.attendance.practice.concurrent={status:'出席',mealStatus:'未定',delegated:true};
   push(); // Reenter while the first attempt exists but has no external result yet.
  }
  if(row.memberId==='unknown')return 0;
  if(row.memberId==='expired'){
   properties[expired.key]=JSON.stringify({...expired.row,registration:'new-registration'});
   return 410;
  }
  return 202;
 };
 push();push();
 assert.deepEqual(sent.map(send=>send.row.memberId),['meal','unknown','expired']);
 assert.equal(sent[0].row.endpoint,newer.row.endpoint);
 assert.match(sent[0].payload.body,/食事会/);
 assert.doesNotMatch(sent[0].payload.body,/稽古|個人名|未定/);
 assert.equal(JSON.parse(properties[expired.key]).registration,'new-registration');
 assert.deepEqual(result(),{at:'2026-12-10T23:35:00.000Z',target:4,accepted:1,failed:0,unknown:1,expired:1,skipped:8});
 const adminState=configure('report');
 configure('configure',{enabled:false,revision:-1});
 assert.match(f.request('attendanceReminderAdmin',{operation:'configure',enabled:true,revision:adminState.revision}).error,/再読み込み/);
 assert(sandbox.attendanceAutoManualBlocked_(f.props,'rehearsal','practice',sandbox.Date.now()),
  'a durable same-day auto attempt keeps manual delivery blocked even after emergency stop');
 setTime('2026-12-14T08:40');push();assert.equal(sent.length,3);
 assert.equal(properties.PUSH_MODE,'members');
 console.log('PASS auto reminder admin-only test, latest answers, partial fields, one device, competing trigger, unknown, 410 re-registration and emergency stop');
}
{
 const f=fixture();
 f.device('owner');f.enable('2026-12-12T18:00'); // Both configured slots are December 11.
 f.setTime('2026-12-11T08:35');
 f.push();f.push();
 assert.equal(f.sent.length,1);
 f.configure('configureEvent',{type:'rehearsal',id:'practice',enabled:true,revision:1,deadline:'2026-12-17T18:00'});
 f.setTime('2026-12-16T08:35');
 f.push();f.push();
 assert.equal(f.sent.length,2);
 f.configure('configureEvent',{type:'rehearsal',id:'practice',enabled:true,revision:2,deadline:'2026-12-18T18:00'});
 f.setTime('2026-12-17T08:35');f.push();
 assert.equal(f.sent.length,2,'moving the deadline cannot create a third slot');
 assert(f.sandbox.attendanceAutoManualBlocked_(f.props,'rehearsal','practice',f.sandbox.Date.now()));
 f.sandbox.attendanceAutoStopForRestore_();
 assert.equal(f.configure('report').enabled,false);
 assert.equal(f.configure('report').events.find(event=>event.id==='practice').enabled,false);
 console.log('PASS coalesced same-day slots, shifted deadline without a third slot and restoration gate');
}
{
 const f=fixture();
 f.device('owner');
 f.enable();
 f.setTime('2026-12-12T08:48');f.push();
 assert.equal(f.sent.length,0,'missed window never backfills');
 f.configure('configureEvent',{type:'rehearsal',id:'practice',enabled:false,revision:1});
 f.configure('configureEvent',{type:'rehearsal',id:'practice',enabled:true,revision:2,deadline:'2026-12-16T15:00'});
 f.setTime('2026-12-15T08:45');
 f.properties['ATTENDANCE_REMINDER_'+f.sandbox.digest_('rehearsal:practice')]=JSON.stringify({at:'2026-12-14T23:40:00Z'});
 f.push();
 assert.equal(f.sent.length,0,'manual same-day ledger blocks automation');
 delete f.properties['ATTENDANCE_REMINDER_'+f.sandbox.digest_('rehearsal:practice')];
 f.db.attendancePolicies.practice={closed:true};
 f.push();assert.equal(f.sent.length,0);
 f.db.attendancePolicies.practice={closed:false};
 f.props.setProperty=(key,text)=>{
  if(key.endsWith('_beforeDeadline'))throw Error('fixture property quota');
  f.properties[key]=String(text);
 };
 assert.throws(()=>f.push(),/quota/);
 assert.equal(f.sent.length,0,'failure to reserve a durable claim prevents sending');
 f.setTime('2026-12-16T16:00');f.push();
 assert.equal(f.sent.length,0);
 console.log('PASS no backfill, manual deduplication, explicit closure, deadline and durable reservation failure');
}
{
 const f=fixture();
 f.device('owner');
 f.configure('configure',{enabled:true,revision:0});
 f.configure('configureEvent',{type:'event',id:'event',enabled:true,revision:0,deadline:null});
 f.setTime('2026-12-11T08:35');f.push();
 assert.equal(f.sent.length,0,'coinciding performance notification keeps priority');
 f.event.date='2026-12-19';
 f.push();
 assert.equal(f.sent.length,1);
 assert.match(f.sent[0].payload.body,/打ち上げ/);
 assert.doesNotMatch(f.sent[0].payload.body,/公演|稽古/);
 f.sandbox.attendanceAutoStopRemoved_(f.props,'event',[],[f.event]);
 f.db.shared.events.items=[];
 const removed=f.configure('report').events.find(event=>event.id==='event');
 assert(!removed.available&&!removed.enabled);
 assert.equal(removed.result.accepted,1);
 console.log('PASS performance-notification collision suppression, meal-only event and deleted-event receipt summary');
}

{
 const f=fixture();
 f.device('owner');
 f.configure('configureEvent',{type:'rehearsal',id:'practice',enabled:true,revision:0,deadline:null});
 f.sandbox.attendanceAutoStopForRestore_();
 const report=f.configure('report');
 assert(!report.enabled&&!report.events.find(event=>event.id==='practice').enabled,
  'restoring also invalidates event settings staged before global enable');
 f.configure('configure',{enabled:true,revision:report.revision});
 f.configure('configureEvent',{type:'rehearsal',id:'practice',enabled:true,revision:1,deadline:null});
 f.setTime('2026-12-11T08:35');
 f.sandbox.pushTryDelivery_=(row,payload)=>{f.sent.push({row,payload});return 400};
 f.push();f.push();
 assert.equal(f.sent.length,1);
 assert.equal(f.result().failed,1);
 assert.equal(f.result().unknown,0);
 f.setTime('2027-01-15T08:35');
 assert(!f.configure('report').events.some(item=>item.id==='practice'&&item.result));
 const records=Object.values(f.properties).map(text=>{
  try{return JSON.parse(text)}catch{return {}}
 });
 assert(records.some(record=>record?.closed===true&&record.day==='2026-12-11'),
  'expired results keep a minimal durable slot tombstone');
 console.log('PASS staged event settings invalidated by restore, definite HTTP failure and bounded result retention');
}

{
 const make=()=>{
  const f=fixture();
  f.device('owner');
  f.configure('configure',{enabled:true,revision:0});
  f.configure('configureEvent',{type:'event',id:f.event.id,enabled:true,revision:0});
  return f;
 };
 const reservePerformance=f=>{
  const key=Object.keys(f.properties).find(key=>key.startsWith('PUSH_SUB_'));
  const now=Date.parse('2026-12-11T08:45:00+09:00');
  const [candidate]=f.sandbox.pushDue_([f.event],now);
  assert(candidate);
  f.lock.waitLock();
  try{return f.sandbox.pushClaim_(f.props,key,candidate,'2026-12-11',now)}
  finally{f.lock.releaseLock()}
 };
 const first=make();
 first.setTime('2026-12-11T08:45');
 first.event.date='2026-12-11';
 assert(reservePerformance(first),'performance should claim first');
 first.event.date='2026-12-19';
 first.device('owner','new-registration',100);
 first.push();
 assert.equal(first.sent.length,0,'rescheduling and device replacement cannot hide a performance claim with unknown outcome');
 first.lock.waitLock();
 first.sandbox.attendanceAutoStopForRestore_();
 first.lock.releaseLock();
 assert(first.properties[first.sandbox.attendancePerformanceKey_(first.event.id)],'restore must retain the claim');

 const second=make();
 second.setTime('2026-12-11T08:45');
 second.event.date='2026-12-19';
 second.sandbox.pushTryDelivery_=()=>{
  second.event.date='2026-12-11';
  assert.equal(reservePerformance(second),null,'competing performance trigger must see the durable auto claim under the lock');
  return 0;
 };
 second.push();
 second.device('owner','replaced-registration',100);
 assert.equal(reservePerformance(second),null);
 second.configure('configure',{enabled:false});
 assert.equal(reservePerformance(second),null,'stopping reminders does not discard the same-day in-flight claim');

 const disabled=fixture();
 disabled.device('owner');
 disabled.event.date='2026-12-11';
 assert(reservePerformance(disabled));
 assert(!disabled.properties[disabled.sandbox.attendancePerformanceKey_(disabled.event.id)]);
 console.log('PASS mutual claim arbitration, schedule changes, device replacement, restore and unknown delivery');
}
{
 const f=fixture();
 f.enable();
 f.device('owner');
 f.setTime('2026-12-11T08:45');
 for(let i=0;i<8;i++)f.properties['ATTENDANCE_AUTO_fixture_'+i]='x'.repeat(8000);
 f.push();
 assert.equal(f.sent.length,0);
 const report=f.configure('report');
 assert.equal(report.enabled,false);
 assert.equal(report.capacity.stopReason,'capacity');
 assert(report.capacity.used>=report.capacity.limit);
 assert(Object.hasOwn(f.properties,'ATTENDANCE_AUTO_fixture_0'));
 console.log('PASS capacity stops optional delivery, reports the reason and retains records');
}
