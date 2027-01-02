// v20261227-rsvp2
const vm=require('vm'),fs=require('fs'),crypto=require('crypto'),assert=require('node:assert/strict'),path=require('path'),root=path.resolve(__dirname,'..');let properties={OWNER_PIN:'2468'},files={},n=0;
const props={getProperty:k=>properties[k]??null,setProperty(k,v){properties[k]=String(v)},deleteProperty(k){delete properties[k]},getProperties:()=>({...properties}),getKeys:()=>Object.keys(properties)};
const sandbox={Date,Map,JSON,Error,Object,Array,String,PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},Utilities:{newBlob:(text,type)=>({text,type}),getUuid:()=>crypto.randomUUID(),base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),computeHmacSha256Signature:(v,k)=>crypto.createHmac('sha256',k).update(v).digest(),formatDate:()=> '2026-11-19'},MimeType:{PLAIN_TEXT:'text/plain'},Drive:{Files:{create(meta,blob){const id=String(++n);files[id]=blob.text;return {id}},update(meta,id,blob){assert(id in files);files[id]=blob.text;return {id}}}},ScriptApp:{getOAuthToken:()=> 'test-token'},UrlFetchApp:{fetch(url,options){assert.match(url,/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/[^?]+\?alt=media$/);assert.equal(options.headers.Authorization,'Bearer test-token');const id=decodeURIComponent(url.split('/').pop().split('?')[0]);return {getResponseCode:()=>id in files?200:404,getContentText:()=>files[id],getBlob:()=>({getBytes:()=>files[id]})}}},ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>text})}};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(process.env.REVIEW_BACKEND||path.join(root,'google-backend'),'Code.gs'),'utf8'),sandbox);vm.runInContext(fs.readFileSync(path.join(process.env.REVIEW_BACKEND||path.join(root,'google-backend'),'Attendance.gs'),'utf8'),sandbox);
const call=(action,body={})=>JSON.parse(sandbox.doPost({postData:{contents:JSON.stringify({action,...body})}}));const expectError=(r,pattern)=>{assert.equal(r.ok,false);assert.match(r.error,pattern)};
sandbox.initializeOwner();assert.equal(properties.OWNER_PIN,undefined);assert.throws(()=>sandbox.initializeOwner());let db=JSON.parse(files[properties.DB_FILE_ID]);assert.equal(db.members.length,1);assert.equal(db.members[0].name,'勇水');assert(!JSON.stringify(db).includes('2468'));expectError(call('members'),/ログイン/);const owner=call('login',{name:'勇水',pin:'2468'});assert(owner.ok);const token=owner.token;assert(!JSON.stringify(owner).includes('pinHash'));
const remembered=call('login',{name:'勇水',pin:'2468',remember:true});const sessionKey='SESSION_'+sandbox.digest_(remembered.token);assert(JSON.parse(properties[sessionKey]).expires>Date.now()+179*24*60*60*1000);let rememberedState=JSON.parse(properties[sessionKey]);rememberedState.expires=Date.now()+10000;properties[sessionKey]=JSON.stringify(rememberedState);assert(call('session',{token:remembered.token,remember:true}).ok);assert(JSON.parse(properties[sessionKey]).expires>Date.now()+179*24*60*60*1000);rememberedState=JSON.parse(properties[sessionKey]);rememberedState.expires=Date.now()-1;properties[sessionKey]=JSON.stringify(rememberedState);expectError(call('session',{token:remembered.token,remember:true}),/期限/);console.log('PASS remembered 180-day lifetime, active renewal and expired-session rejection');
assert(call('memberSave',{token,member:{name:'ぐう',role:'viewer',active:true,pin:'1357'}}).ok);const member=call('login',{name:'ぐう',pin:'1357'});assert(member.ok);expectError(call('memberSave',{token:member.token,member:{name:'勝手な管理者',role:'admin',active:true,pin:'5678'}}),/管理者/);expectError(call('save',{token:member.token,name:'events',items:[],revision:0}),/編集権限/);expectError(call('attendanceSave',{token:member.token,id:'__proto__',status:'出席'}),/ID/);
expectError(call('attendanceSave',{token:member.token,id:'missing-practice',status:'出席'}),/予定が見つかりません/);
expectError(call('eventDelivery',{token:member.token}),/編集権限/);
assert.deepEqual(call('eventDelivery',{token}),{ok:true,run:null});
const originalEvents=JSON.parse(files[properties.DB_FILE_ID]);
const scoped=structuredClone(originalEvents);
scoped.shared.events={revision:4,items:[{id:'task-test',date:'2099-01-01',title:'テスト',time:'14:00',venue:'会館',memo:'',performers:[],checklist:[
 {label:'自分',done:false,assignees:['ぐう']},{label:'他の会員',done:false,assignees:['勇水']},{label:'除外',done:false,excluded:true,assignees:['ぐう']}
]}]};
files[properties.DB_FILE_ID]=JSON.stringify(scoped);
const taskChange={token:member.token,id:'task-test',revision:4,index:0,done:true};
for(const index of [1,2,-1])expectError(call('eventTask',{...taskChange,index}),/担当/);
expectError(call('save',{token:member.token,name:'events',items:scoped.shared.events.items,revision:4}),/権限/);
assert.equal(call('eventTask',{...taskChange,assignees:['他人']}).revision,5);
expectError(call('eventTask',taskChange),/最新/);
const tasksAfter=call('read',{token,name:'events'}).doc.items;
assert.deepEqual(tasksAfter[0].checklist[0],{label:'自分',done:true,assignees:['ぐう']});
expectError(call('save',{token,name:'events',items:[{...tasksAfter[0],audienceCount:0}],revision:5}),/公演当日/);
expectError(call('save',{token,name:'events',items:[{...tasksAfter[0],audienceCount:-1}],revision:5}),/来場者/);
assert.equal(call('save',{token,name:'events',items:[{...tasksAfter[0],date:'2026-11-19',audienceCount:0}],revision:5}).revision,6);
files[properties.DB_FILE_ID]=JSON.stringify(originalEvents);
console.log('PASS task ownership, revision, delivery scope and post-show restrictions');
const fixtureDb=JSON.parse(files[properties.DB_FILE_ID]);
fixtureDb.shared.rehearsals={items:[{id:'practice-1',title:'通常稽古',date:'2026-11-21',time:'17:00',venue:'和室'}],revision:0};
files[properties.DB_FILE_ID]=JSON.stringify(fixtureDb);
assert(checkedSave({token:member.token,id:'practice-1',type:'rehearsal',status:'出席'}).ok);const response=call('attendanceRead',{token,id:'practice-1'});assert.equal(response.rows[0].stageName,'ぐう');
assert(call('memberSave',{token,member:{name:'初期番号の会員',role:'viewer',active:true,pin:''}}).ok);let initial=call('login',{name:'初期番号の会員',pin:'1111'});assert(initial.ok);assert(call('changePin',{token:initial.token,pin:'1111'}).ok);initial=call('login',{name:'初期番号の会員',pin:'1111'});assert(initial.ok);
assert(call('memberSave',{token,member:{name:'他の管理者',role:'admin',active:true,pin:'5678'}}).ok);const other=call('login',{name:'他の管理者',pin:'5678'});expectError(call('memberSave',{token:other.token,member:{name:'増員',role:'admin',active:true,pin:'9876'}}),/勇水のみ/);
assert.deepEqual(call('attendanceRead',{token:initial.token,id:'practice-1'}).rows,[]);
const publicCounts=call('planAttendanceRead',{token:initial.token,type:'rehearsal',id:'practice-1'});
assert.deepEqual(publicCounts.counts,{status:{出席:1,欠席:0,未定:0,未回答:3}});
assertMemberReport(publicCounts);assert.deepEqual(publicCounts.present,['ぐう']);
assert.equal(initial.member.rehearsalBatch,true);
for(const who of [initial.token,token]){
 const before=files[properties.DB_FILE_ID];
 const one=call('planAttendanceRead',{token:who,type:'rehearsal',id:'practice-1'});
 delete one.ok;
 const many=call('planAttendanceReadMany',{token:who,type:'rehearsal',ids:['missing','practice-1','practice-1']});
 assert.deepEqual(many,{ok:true,reports:[{id:'practice-1',report:one}]});
 assert.equal(files[properties.DB_FILE_ID],before);
}
for(const invalid of [{type:'event'},{ids:[]},{ids:Array(501).fill('practice-1')},{deepLink:true},{token:''}]){
 assert.equal(call('planAttendanceReadMany',{token:initial.token,type:'rehearsal',ids:['practice-1'],...invalid}).ok,false);
}
assert(call('roster',{token:member.token}).members.some(m=>m.name==='勇水'));
assert(call('roster',{token:member.token}).members.some(m=>m.name==='他の管理者'));
assert(call('attendanceSave',{token,id:'practice-1',status:'未定'}).ok);
assert(checkedSave({token:member.token,id:'practice-1',type:'rehearsal',status:'欠席'}).ok);
assert.deepEqual(call('attendanceRead',{token,id:'practice-1'}).rows.map(({stageName,status})=>[stageName,status]).sort(),[['ぐう','欠席'],['勇水','未定']].sort());
assert(checkedSave({token:member.token,id:'practice-1',type:'rehearsal',status:'出席'}).ok);
const rehearsal={id:'shared-rsvp',date:'2026-11-21',title:'通常稽古',time:'14:00',venue:'会場',notes:'',practices:[{stageName:'勇水',piece:'寿限無',durationSeconds:null}]};
assert(call('save',{token,name:'rehearsals',items:[rehearsal],revision:0}).ok);
assert(call('attendanceSave',{token:member.token,id:rehearsal.id,status:'出席'}).ok);
const expanded={...rehearsal,practices:[...rehearsal.practices,{stageName:'客演',guest:true,piece:'芝浜',durationSeconds:600}]};
assert(call('save',{token,name:'rehearsals',items:[expanded],revision:1}).ok);
assert(call('attendanceSave',{token,id:rehearsal.id,status:'未定'}).ok);
assert.deepEqual(call('read',{token,name:'rehearsals'}).doc.items[0].practices,expanded.practices);
assert.equal(call('attendanceRead',{token,id:rehearsal.id}).rows.length,2);
const proxy={token,id:rehearsal.id,name:'ぐう',status:'欠席'};
expectError(call('attendanceProxy',{...proxy,token:member.token}),/管理者/);
assert(call('memberSave',{token,member:{name:'編集担当',role:'editor',active:true,pin:'3456'}}).ok);
const editor=call('login',{name:'編集担当',pin:'3456'});
{
 const backup=files[properties.DB_FILE_ID],db=JSON.parse(backup);
 const testEvent=structuredClone(scoped.shared.events.items[0]);
 testEvent.checklist.push({label:'未担当',done:false,assignees:[]},{label:'担当欄なし',done:false});
 db.shared.events={revision:4,items:[testEvent,{...testEvent,id:'archived',archivedAt:'2026-01-01'}]};
 files[properties.DB_FILE_ID]=JSON.stringify(db);
 for(const name of ['rehearsals','history']){
  const rows=['a','b'].map(id=>({id,date:'2026-11-20',kind:'通常稽古',occasion:'稽古',pieces:{},note:'',title:'通常稽古',time:'14:00',venue:'会館',notes:''}));
  db.shared[name]={items:rows,revision:4};
  files[properties.DB_FILE_ID]=JSON.stringify(db);
  expectError(call('save',{token:editor.token,name,revision:3,items:[]}),/ほかの端末で更新/);
  expectError(call('save',{token:editor.token,name,revision:4,items:[]}),/管理者/);
 }
 const stale=db.shared.events.items.map(row=>({...row,venue:'変更前の会館'}));
 expectError(call('save',{token:editor.token,name:'events',revision:3,items:stale}),/ほかの端末で更新/);
 expectError(call('save',{token:editor.token,name:'events',revision:4,items:stale}),/管理者/);
 let revision=4;
 const update=(token,index,changes={})=>call('eventTask',{...taskChange,token,index,revision,...changes});
 for(const index of [1,2,3,4])expectError(update(member.token,index),/担当/);
 for(const actor of [token,editor.token,member.token]){
  expectError(update(actor,2),/担当/);
  expectError(update(actor,0,{id:'archived'}),/担当/);
  expectError(update(actor,0,{revision:0}),/最新/);
 }
 for(const actor of [token,editor.token]){
  for(const index of [3,4,0]){
   const done=actor===token;
   assert.equal(update(actor,index,{done}).revision,++revision);
   assert.equal(call('read',{token,name:'events'}).doc.items[0].checklist[index].done,done);
  }
 }
 assert.equal(update(member.token,0).revision,++revision);
 files[properties.DB_FILE_ID]=backup;
 console.log('PASS eventTask admin/editor unassigned and other, viewer own only, excluded, archived and stale revision');
}
assert.equal(call('attendanceProxy',{...proxy,token:editor.token}).applied,false);
const beforeConflict=files[properties.DB_FILE_ID];
assert.equal(call('attendanceProxy',proxy).applied,false);
assert.equal(files[properties.DB_FILE_ID],beforeConflict);
assert.equal(call('attendanceRead',{token,id:rehearsal.id}).rows.find(r=>r.stageName==='ぐう').status,'出席');
assert.equal(call('attendanceProxy',{...proxy,name:'初期番号の会員'}).applied,true);
assert.equal(call('attendanceProxy',{...proxy,name:'初期番号の会員',status:'未定'}).applied,false);
const targetRow=()=>call('attendanceRead',{token,id:rehearsal.id}).rows.find(r=>r.stageName==='初期番号の会員');
assert.equal(targetRow().delegated,true);
const target=call('login',{name:'初期番号の会員',pin:'1111'});
assert(checkedSave({token:target.token,id:rehearsal.id,type:'rehearsal',status:'未定',name:'ぐう'}).ok);
assert.equal(targetRow().status,'未定');
assert.equal(targetRow().delegated,undefined);
assert.equal(call('attendanceRead',{token,id:rehearsal.id}).rows.find(r=>r.stageName==='ぐう').status,'出席');
expectError(call('attendanceProxy',{...proxy,id:'missing'}),/予定/);
expectError(call('attendanceProxy',{...proxy,status:'未回答'}),/出欠/);
console.log('PASS editor and admin proxy, both write orders, repeat refusal and self-only ownership');
const event={id:'past-1',date:'2026-11-18',title:'試験寄席',time:'14:00',venue:'和室',memo:'',performers:[],checklist:[{label:'確認',done:false}]};assert(call('save',{token,name:'events',items:[event,{...event,id:'future-1',date:'2026-11-21'}],revision:0}).ok);expectError(call('save',{token,name:'events',items:[],revision:0}),/更新/);const record={id:'transferred:event:past-1',date:event.date,kind:'その他公演',occasion:'試験寄席',note:'テスト',pieces:{'勇水':'寿限無'}};expectError(call('archivePast',{token:member.token,transfers:[]}),/管理者/);const future={type:'event',id:'future-1',record:{...record,id:'transferred:event:future-1',date:'2026-11-21'}};expectError(call('archivePast',{token,revisions:{events:1,history:0},transfers:[future]}),/日付が過ぎた/);assert.equal(call('archivePast',{token:other.token,revisions:{events:1,history:0},transfers:[{type:'event',id:event.id,record,audience:{count:58,note:'満席'}}]}).count,1);assert(call('read',{token,name:'events'}).doc.items[0].archivedAt);assert.equal(call('read',{token,name:'history'}).doc.items[0].pieces['勇水'],'寿限無');expectError(call('archivePast',{token,revisions:{events:2,history:1},transfers:[{type:'event',id:event.id,record}]}),/未転記/);
for(const row of [call('read',{token,name:'events'}).doc.items[0],call('read',{token,name:'history'}).doc.items[0].sourceData]){
 assert.equal(row.audienceCount,58);assert.equal(row.audienceNote,'満席');
}
const sameDay={...rehearsal,id:'archive-today',date:'2026-11-19'};
const later={...rehearsal,id:'archive-future',date:'2026-11-20'};
assert(call('save',{token,name:'rehearsals',items:[expanded,sameDay,later],revision:2}).ok);
assert(call('attendanceSave',{token:member.token,id:sameDay.id,status:'出席'}).ok);
const detailed=(item,status,actor=token)=>call('archivePast',{
 token:actor,rehearsalDetail:true,revisions:{rehearsals:3,history:1},
 transfers:[{type:'rehearsal',id:item.id,record:{...record,id:'transferred:rehearsal:'+item.id,date:item.date,attendance:{ぐう:status},sourceData:item}}]
});
expectError(detailed(sameDay,'出席',member.token),/管理者/);
expectError(detailed(later,'出席'),/当日以前/);
expectError(detailed(sameDay,'欠席'),/出欠が更新/);
assert.equal(detailed(sameDay,'出席').count,1);
assert.equal(detailed(sameDay,'出席').count,0);
assert(call('read',{token,name:'rehearsals'}).doc.items.find(r=>r.id===sameDay.id).archivedAt);
assert.equal(call('read',{token,name:'history'}).doc.items.filter(r=>r.id==='transferred:rehearsal:'+sameDay.id).length,1);
expectError(call('attendanceSave',{token:member.token,id:sameDay.id,status:'欠席'}),/移動済み/);
console.log('PASS JST same-day detail archive, stale attendance rejected, atomic archival, retry and closed attendance');
const migration={documents:{events:[{...event,id:'different',title:'同日の置き換えを拒否'}],rehearsals:[],history:[{...record,note:'既存記録を置き換えない'}]},attendance:{'practice-1':{'ぐう':'欠席'}}};
expectError(call('importLocal',{...migration,token:member.token}),/管理者/);
assert(call('importLocal',{...migration,token}).ok);
assert.equal(call('read',{token,name:'events'}).doc.items[0].title,event.title);
assert.equal(call('read',{token,name:'history'}).doc.items[0].note,record.note);
assert.equal(call('attendanceRead',{token,id:'practice-1'}).rows[0].status,'出席');
const beforeBadMigration=files[properties.DB_FILE_ID];
expectError(call('importLocal',{...migration,token,attendance:{'practice-1':{'ぐう':'不正な値'}}}),/出欠の形式/);
expectError(call("importLocal",{...migration,token,attendance:{"practice-1":[]}}),/出欠の形式/);
assert.equal(files[properties.DB_FILE_ID],beforeBadMigration);
const first='future-1',nextFlyer='next-flyer';
const scheduleBefore=call('read',{token,name:'events'}).doc;
assert(call('save',{token,name:'events',revision:scheduleBefore.revision,items:[...scheduleBefore.items,{...event,id:nextFlyer,date:'2026-12-20'}]}).ok);
const scheduled=call('read',{token,name:'events'}).doc;
const location={address:'千葉県銚子市試験町1',mapUrl:'https://www.google.com/maps?q=35.73,140.83',lat:35.73,lng:140.83};
const entry={name:'試験商店',region:'銚子市',category:'商店街（追加区分）',status:'掲示済み',memo:'自由なメモ'};
expectError(call('flyerRead',{eventId:first}),/ログイン/);
for(const action of ['flyerSave','flyerCarry','flyerImport','reservationAdd','reservationList'])expectError(call(action,{token:member.token,eventId:first}),/権限|管理者/);
expectError(call('save',{token:editor.token,name:'events',dataManagement:true,items:[]}),/管理者/);
expectError(call('flyerSave',{token:editor.token,eventId:first,entry:{...entry,location:{...location,lat:91}}}),/緯度/);
const put=call('flyerSave',{token:editor.token,eventId:first,entry:{...entry,location}});
assert(put.ok);
const row=put.rows[0];
assert.deepEqual(call('flyerRead',{token:editor.token,eventId:first}).rows[0].location,location);
assert.equal(call('flyerRead',{token:editor.token,eventId:first}).rows[0].memo,entry.memo);
assert(call('flyerSave',{token:editor.token,eventId:first,entry:{...entry,name:'別の店',location}}).ok);
assert(call('flyerSave',{token:editor.token,eventId:first,id:row.id,revision:1,entry:{...entry,memo:'更新されたメモ'}}).ok);
expectError(call('flyerSave',{token:editor.token,eventId:first,id:row.id,revision:1,entry}),/更新/);
expectError(call('flyerSave',{token:editor.token,eventId:first,entry:{...entry,name:'試験 商店'}}),/登録済み/);
{
 const req={token:member.token,eventId:first,id:row.id,revision:2,status:'依頼済み',memo:'受付に連絡',location:null,name:'変更不可'};
 for(const action of ['flyerRefuse','flyerSave','flyerMigrationApply'])expectError(call(action,req),/権限/);
 expectError(call('flyerRecord',{...req,id:'unknown'}),/更新/);
 const saved=call('flyerRecord',req).rows[0];
 assert.deepEqual([saved.name,saved.location,saved.status,saved.memo],[row.name,location,req.status,req.memo]);
 expectError(call('flyerRecord',req),/更新/);
}
const candidates=require('../flyer-candidates.json');
assert(!call('flyerImport',{token:editor.token,eventId:first,entries:candidates.slice(0,51)}).ok);
let imported;for(let i=0;i<candidates.length;i+=50){imported=call('flyerImport',{token:editor.token,eventId:first,entries:candidates.slice(i,i+50)});assert(imported.ok)}
assert(imported.ok);assert.equal(imported.rows.length,candidates.length+2);
assert.equal(imported.rows.find(row=>row.source).status,'未依頼');
function legacyRefuse(eventId,id){
 const data=JSON.parse(files[properties.DB_FILE_ID]);
 const entries=data.flyers.events[eventId],index=entries.findIndex(row=>row.id===id);
 const [item]=entries.splice(index,1);
 data.flyers.refused.push({...item,eventId,eventTitle:event.title,refusedOn:'2026-11-19'});
 files[properties.DB_FILE_ID]=JSON.stringify(data);
 return call('flyerRead',{token,eventId});
}
const refusal=legacyRefuse(first,row.id);
assert(refusal.ok);assert.equal(refusal.refused[0].eventTitle,event.title);assert.equal(refusal.refused[0].memo,'受付に連絡');
assert.deepEqual(refusal.refused[0].location,location);
assert.equal(refusal.refused[0].refusedOn,'2026-11-19');
assert(call('flyerImport',{token:editor.token,eventId:nextFlyer,entries:[{...entry,name:'試験 商店',url:'https://example.test',date:'2026-11-23'}]}).ok);
assert.equal(call('flyerRead',{token,eventId:nextFlyer}).rows.length,0);
const originalFlyers=call('flyerRead',{token,eventId:first}).rows;
const carried=call('flyerCarry',{token:editor.token,eventId:nextFlyer,from:first});
assert(carried.ok);
assert(carried.rows.every(row=>row.status==='未依頼'));
assert.equal(carried.rows.find(row=>row.name==='別の店').memo,entry.memo);
assert.deepEqual(carried.rows.find(row=>row.name==='別の店').location,location);
assert.deepEqual(call('flyerCarry',{token:editor.token,eventId:nextFlyer,from:first}).rows,carried.rows);
assert.deepEqual(call('flyerRead',{token,eventId:first}).rows,originalFlyers);
assert.deepEqual(call('read',{token,name:'events'}).doc,scheduled);
console.log('PASS editor flyer permissions, independent readback, conflicts, import provenance, refusal exclusion, repeated carry and schedule isolation');
const flyerMember=editor.token;
const getFlyers=eventId=>call('flyerRead',{token:editor.token,eventId}).rows;
const fixture=JSON.parse(files[properties.DB_FILE_ID]);
const ambiguousVenue='同名の別施設';
fixture.flyers.events[first].push({...entry,name:ambiguousVenue,id:'same-venue-a',revision:1,location});
fixture.flyers.events[nextFlyer].push({...entry,name:ambiguousVenue,id:'same-venue-b',revision:1,location:{...location,address:'千葉県銚子市別の町1',lat:35.74}});
const expiredVenueEvent='expired-flyers';
fixture.shared.events.items.push({...event,id:expiredVenueEvent,date:'2025-01-02'});
fixture.flyers.events[expiredVenueEvent]=[{...entry,name:'過去の掲示先',id:'past-venue-a',revision:1,location}];
files[properties.DB_FILE_ID]=JSON.stringify(fixture);
{
 const hide={eventId:first,id:"same-venue-a",revision:1};
 expectError(call("flyerHide",{...hide,token:member.token}),/権限/);
 expectError(call("flyerHide",{...hide,token:editor.token,revision:0}),/更新/);
 assert(call("flyerHide",{...hide,token:editor.token}).ok);
 assert(!getFlyers(first).some(row=>row.id===hide.id));
 assert(getFlyers(nextFlyer).some(row=>row.id==="same-venue-b"));
 files[properties.DB_FILE_ID]=JSON.stringify(fixture);
}
const pastFlyers=getFlyers(expiredVenueEvent);
const listBeforeMigration=getFlyers(first);
assert.equal(call('flyerRead',{token,eventId:first}).migrationRequired,true);
const plan=call('flyerMigrationPreview',{token:editor.token,eventId:first});
expectError(call('flyerMigrationPreview',{token:member.token,eventId:first}),/管理者/);
assert(plan.facilities.some(row=>row.name.includes('別の店')));
assert(plan.skipped.some(name=>name.includes(ambiguousVenue)));
assert(!plan.targets.some(item=>item.date==='2025-01-02'));
expectError(call('flyerMigrationApply',{token,eventId:first,expected:'out of date'}),/データが変更/);
const migrated=call('flyerMigrationApply',{token,eventId:first,expected:plan.expected});
assert(migrated.ok&&migrated.applied>0&&migrated.backupCreatedAt);
const previousRow=listBeforeMigration.find(row=>row.name==='別の店');
const migratedRow=getFlyers(first).find(row=>row.name==='別の店');
assert.equal(migratedRow.memo,previousRow.memo);
assert.deepEqual(migratedRow.location,previousRow.location);
const sharedEntry={...entry,name:'公演間で共有する模擬施設',location};
const added=call('flyerSave',{token:flyerMember,eventId:first,sharedFacility:true,entry:sharedEntry});
assert(added.ok);
const sharedRow=added.rows.find(row=>row.name===sharedEntry.name);
assert(sharedRow.facilityId);
const otherEventRow=getFlyers(nextFlyer).find(row=>row.facilityId===sharedRow.facilityId);
assert.equal(otherEventRow.status,'未依頼');
assert.equal(otherEventRow.memo,'');
assert.deepEqual(otherEventRow.location,location);
expectError(call('flyerSave',{token:flyerMember,eventId:nextFlyer,sharedFacility:true,entry:sharedEntry}),/同名|登録済み/);
assert(call('flyerSave',{token:flyerMember,eventId:nextFlyer,id:otherEventRow.id,revision:otherEventRow.revision,entry:{...sharedEntry,memo:'別の公演のメモ',status:'依頼済み'}}).ok);
const currentOther=getFlyers(nextFlyer).find(row=>row.id===otherEventRow.id);
assert(call('flyerSave',{token:flyerMember,eventId:first,id:sharedRow.id,revision:sharedRow.revision,entry:{...sharedEntry,category:'文化施設'}}).ok);
const updatedOther=getFlyers(nextFlyer).find(row=>row.id===otherEventRow.id);
assert.equal(updatedOther.category,'文化施設');
assert.equal(updatedOther.memo,'別の公演のメモ');
assert.equal(updatedOther.status,'依頼済み');
expectError(call('flyerSave',{token:flyerMember,eventId:nextFlyer,id:otherEventRow.id,revision:currentOther.revision,entry:sharedEntry}),/更新されました/);
const schedulesBeforeNew=call('read',{token,name:'events'}).doc;
const newEventId='new-shared-event';
assert(call('save',{token,name:'events',revision:schedulesBeforeNew.revision,items:[...schedulesBeforeNew.items,{...event,id:newEventId,date:'2028-01-02'}]}).ok);
assert.equal(getFlyers(newEventId).find(row=>row.facilityId===sharedRow.facilityId).memo,'');
assert.equal(call('flyerRead',{token,eventId:first}).migrationRequired,false);
const skipped=call('flyerSave',{token:flyerMember,eventId:first,id:sharedRow.id,revision:getFlyers(first).find(row=>row.id===sharedRow.id).revision,entry:{...sharedEntry,category:'文化施設',status:'今回は見送り',declined:true,memo:'次回は相談'}});
assert(skipped.ok&&skipped.declineHistory.some(row=>row.memo==='次回は相談'));
assert.equal(getFlyers(nextFlyer).find(row=>row.id===updatedOther.id).status,'依頼済み');
const fresh=call('read',{token,name:'events'}).doc;
assert(call('save',{token,name:'events',revision:fresh.revision,items:[...fresh.items,{...event,id:'after-decline',date:'2029-01-02'}]}).ok);
const inherited=getFlyers('after-decline').find(row=>row.facilityId===sharedRow.facilityId);
assert.equal(inherited.status,'今回は見送り');assert.equal(inherited.memo,'');assert(!inherited.declined);
assert(call('flyerSave',{token:flyerMember,eventId:'after-decline',id:inherited.id,revision:inherited.revision,entry:{...sharedEntry,category:'文化施設',status:'依頼済み'}}).ok);
expectError(call('flyerRefuse',{token:flyerMember,eventId:nextFlyer,id:updatedOther.id,revision:updatedOther.revision}),/見送り/);
legacyRefuse(nextFlyer,updatedOther.id);
assert(!getFlyers(first).some(row=>row.facilityId===sharedRow.facilityId));
assert(!getFlyers(newEventId).some(row=>row.facilityId===sharedRow.facilityId));
expectError(call('flyerRestore',{token:member.token,eventId:nextFlyer,from:nextFlyer,id:updatedOther.id}),/管理者/);
const restored=call('flyerRestore',{token,eventId:nextFlyer,from:nextFlyer,id:updatedOther.id});
assert(restored.ok&&restored.refused.some(row=>row.id===updatedOther.id&&row.restoredAt));
assert.equal(restored.rows.filter(row=>row.facilityId===sharedRow.facilityId).length,1);
assert.equal(restored.rows.find(row=>row.facilityId===sharedRow.facilityId).status,'今回は見送り');
assert.equal(getFlyers('after-decline').find(row=>row.id===inherited.id).status,'依頼済み');
assert(call('flyerMigrationPreview',{token,eventId:first}).facilities.length===0);
assert.equal(getFlyers(first).find(row=>row.name===ambiguousVenue).facilityId,undefined);
assert.deepEqual(getFlyers(expiredVenueEvent),pastFlyers);
console.log('PASS shared flyers, guarded migration, private backup, cross-event revisions, future event seeding and global refusal');
const scheduleState=call('read',{token,name:'events'}).doc;
const reserved={...event,id:'reservation-test',date:'2027-01-16',time:'17:00',endTime:'21:00',room:'和室A'};
const ambiguous={...reserved,date:'2027-02-20'};
assert(call('save',{token,name:'events',revision:scheduleState.revision,items:[...scheduleState.items,reserved,{...ambiguous,id:'multiple-a'},{...ambiguous,id:'multiple-b'}]}).ok);
const unmodified=call('read',{token,name:'events'}).doc;
sandbox.Utilities.base64Decode=value=>Buffer.from(value,'base64');
sandbox.Utilities.base64Encode=value=>Buffer.from(value).toString('base64');
let imageNo=0;
const photo=()=>Buffer.from([255,216,255,++imageNo]).toString('base64');
const fields={date:reserved.date,venue:reserved.venue,room:reserved.room,start:'17:00',end:'21:00',issued:'2026-12-01'};
const add=(changes={},image=photo())=>call('reservationAdd',{token:editor.token,photo:image,fields:{...fields,...changes}});
const upload=photo();
const matched=add({},upload).documents.at(-1);
assert.equal(matched.status,'一致');assert.equal(matched.link.id,reserved.id);assert(matched.latest);
assert.equal(add({},upload).duplicate,true);
expectError(call('reservationPhoto',{id:matched.id}),/ログイン/);
assert.equal(call('reservationPhoto',{token:editor.token,id:matched.id}).photo,upload);
assert.equal(call('reservationList',{token:editor.token}).documents[0].photoId,undefined);
const early=add({issued:'2026-12-02',start:'15:00'}).documents.at(-1);
assert.equal(early.status,'確認待ち');assert.match(early.reasons.join(''),/2時間早く/);
assert.match(add({issued:'2026-12-03',end:'20:30'}).documents.at(-1).reasons.join(''),/30分早く/);
const colliding=add({issued:'2026-12-03',start:'18:00'}).documents.at(-1);
assert.match(colliding.reasons.join(''),/同じ発行日/);
expectError(call('reservationReview',{token:editor.token,id:colliding.id,revision:1,fields:colliding.fields,link:{type:'events',id:reserved.id},reason:'競合確認'}),/同じ発行日/);
assert.match(add({issued:''}).documents.at(-1).reasons.join(''),/発行日/);
assert.match(add({date:'2027-02-20'}).documents.at(-1).reasons.join(''),/候補が複数/);
assert.match(add({date:'2027-03-20'}).documents.at(-1).reasons.join(''),/該当する予定/);
assert(add({issued:'2026-11-01'}).documents.at(-1).older);
assert.equal(add({issued:'',start:'',end:'',date:'',venue:'',room:''}).documents.at(-1).status,'確認待ち');
const review={id:early.id,revision:early.revision,fields:early.fields,needed:{start:'15:00',end:'21:00'},link:{type:'events',id:reserved.id},reason:'準備時間として必要'};
expectError(call('reservationReview',{token:member.token,...review}),/権限/);
properties.RESERVATION_REVIEWER_ICHIGO_ID=member.member.id;
expectError(call('reservationReview',{token:member.token,...review}),/権限/);
const verified=call('reservationReview',{token:editor.token,...review}).documents.find(row=>row.id===early.id);
assert.equal(verified.status,'確認済み');assert.equal(verified.contact,undefined);
expectError(call('reservationReview',{token:editor.token,...review}),/更新/);
assert(call('reservationContact',{token:editor.token,id:early.id,revision:verified.revision,contacted:true}).ok);
assert.equal(add({issued:'2026-12-04',start:'16:00'}).documents.at(-1).status,'確認待ち');
const beforePhotoFailure=files[properties.DB_FILE_ID],normalFileCreate=sandbox.Drive.Files.create;
sandbox.Drive.Files.create=()=>{throw Error('模擬写真保存失敗')};
const failedPhoto=photo();expectError(add({},failedPhoto),/模擬写真保存失敗/);
assert.equal(files[properties.DB_FILE_ID],beforePhotoFailure);
sandbox.Drive.Files.create=normalFileCreate;
assert(add({},failedPhoto).ok);
assert.deepEqual(call('read',{token,name:'events'}).doc,unmodified);
expectError(call('save',{token:member.token,name:'events',items:[],revision:unmodified.revision}),/編集権限/);
console.log('PASS reservation matching, extra/missing time, issue-date ordering/conflicts, duplicate images, retry, roles and concurrent review');
for(let i=0;i<9;i++)expectError(call('login',{name:'ぐう',pin:'0000'}),/違います/);expectError(call('login',{name:'ぐう',pin:'0000'}),/失敗.*180秒/);
expectError(call('login',{name:'ぐう',pin:'1357'}),/失敗.*秒/);assert(call('changePin',{token:member.token,pin:'8080'}).ok);expectError(call('session',{token:member.token}),/期限/);db=JSON.parse(files[properties.DB_FILE_ID]);const guu=db.members.find(m=>m.name==='ぐう');assert(call('memberSave',{token,member:{id:guu.id,name:'ぐう',role:'viewer',active:false,pin:''}}).ok);expectError(call('session',{token:member.token}),/期限/);assert(!call('roster',{token}).members.some(m=>m.name==='ぐう'));console.log('PASS server-side PIN login and lockout, single owner bootstrap, no PIN disclosure, role enforcement, owner-only admin grants, attendance ownership, invalid IDs, revision conflict, past-only atomic archival, session revocation');

const manifest=JSON.parse(fs.readFileSync(path.join(root,'google-backend/appsscript.json')));assert.deepEqual(manifest.oauthScopes,['https://www.googleapis.com/auth/drive.file','https://www.googleapis.com/auth/script.external_request']);assert(!fs.readFileSync(path.join(root,'google-backend/Code.gs'),'utf8').includes('DriveApp'));console.log('PASS restricted scopes, dedicated file read/write, no broad DriveApp access');

const ordinaryMap='https://www.google.com/maps/place/Test+Venue/@35,140,14z/data=!4m6!3m5!1s0x1!8m2!3d35.75!4d140.85!16s%2Fg%2Ftest';
expectError(call('flyerResolveGoogleLink',{url:ordinaryMap}),/ログイン/);
assert.deepEqual(call('flyerResolveGoogleLink',{token,url:ordinaryMap}),{ok:true,name:'Test Venue',address:'',lat:35.75,lng:140.85});
assert(!('lat' in call('flyerResolveGoogleLink',{token,url:'https://www.google.com/maps/place/Test/@35,140,17z'})));
assert.deepEqual(call('flyerResolveGoogleLink',{token,url:'https://www.google.com/maps/search/?api=1&query=35.7%2C140.8'}),{ok:true,name:'',address:'',lat:35.7,lng:140.8});
const originalMapsFetch=sandbox.UrlFetchApp.fetch;
let redirects=0;
sandbox.UrlFetchApp.fetch=(url,options)=>{
 if(!url.startsWith("https://maps.app.goo.gl/"))return originalMapsFetch(url,options);
 redirects++;assert.equal(options.followRedirects,false);
 return {getAllHeaders:()=>({location:url.endsWith('/valid')?ordinaryMap:'https://example.test/maps'}),getResponseCode:()=>302};
};
const expandedLink=call('flyerResolveGoogleLink',{token,url:'https://maps.app.goo.gl/valid'});
assert.equal(expandedLink.lat,35.75);
assert.equal(expandedLink.expandedUrl,ordinaryMap);
expectError(call('flyerResolveGoogleLink',{token,url:'https://maps.app.goo.gl/invalid'}),/共有リンク/);
expectError(call('flyerResolveGoogleLink',{token,url:'https://maps.app.goo.gl@example.test/maps'}),/共有リンク/);
assert.equal(redirects,2);
sandbox.UrlFetchApp.fetch=originalMapsFetch;
console.log('PASS authenticated Google share link parsing, safe short redirects and viewport rejection');
vm.runInContext(fs.readFileSync(path.join(root,'google-backend/Usage.gs'),'utf8'),sandbox);
expectError(call('usageRecord'),/ログイン/);
assert(call('memberSave',{token,member:{name:'集計試験会員',role:'viewer',active:true,pin:'4321'}}).ok);
const usageViewer=call('login',{name:'集計試験会員',pin:'4321'});
assert(usageViewer.ok);
expectError(call('usageReport',{token:usageViewer.token}),/管理者/);
const beforeUsage=files[properties.DB_FILE_ID];
assert(call('usageRecord',{token}).ok);
const otherDevice=call('login',{name:'勇水',pin:'2468'});
assert(otherDevice.ok);
assert(call('usageRecord',{token:otherDevice.token}).ok);
assert.equal(call('usageReport',{token}).rows.find(row=>row.last).count7,1);
assert.equal(call('usageReport',{token:token}).used7,1);
assert.equal(files[properties.DB_FILE_ID],beforeUsage);
console.log('PASS authenticated usage and isolated storage');

const mealPlan={...rehearsal,id:'meal-practice',date:'2099-01-01',meal:{state:'planned',name:'打ち上げ',details:'任意の詳細'}};
const rehearsalDoc=call('read',{token,name:'rehearsals'}).doc;
assert(call('save',{token,name:'rehearsals',revision:rehearsalDoc.revision,items:[...rehearsalDoc.items,mealPlan]}).ok);
const mealRequest={type:'rehearsal',id:mealPlan.id};
function checkedSave(req){
 const report=call('planAttendanceRead',req);
 const row=report.people?.find(person=>req.memberId&&person.id===req.memberId)||report.own;
 const expected=Object.fromEntries(['status','mealStatus','comment'].filter(field=>req[field]!==undefined)
  .map(field=>[field,row?.[field]??(field==='comment'?'':'未回答')]));
 return call('planAttendanceSaveChecked',{...req,expected});
}
const mealCall=(action,session,fields={})=>action==='Save'?checkedSave({...mealRequest,token:session,...fields}):call('planAttendance'+action,{...mealRequest,token:session,...fields});
assert(mealCall('Save',usageViewer.token,{mealStatus:'出席',comment:'個別連絡'}).ok);
assert.equal(mealCall('Read',usageViewer.token).own.status,'未回答');
assert(mealCall('Save',usageViewer.token,{status:'欠席'}).ok);
assert.equal(mealCall('Read',usageViewer.token).own.mealStatus,'出席');
const privateView=mealCall('Read',usageViewer.token);
function assertMemberReport(report){
 assert(report.ok&&report.people.length);
 assert.doesNotMatch(JSON.stringify(report),/"changes":/);
 assert.equal(typeof report.own.comment,'string');
 assert(report.people.every(row=>typeof row.comment==='string'));
 for(const row of report.people)assert(Object.keys(row).every(key=>['name','status','mealStatus','comment'].includes(key)));
}
assertMemberReport(privateView);
assert.equal(privateView.own.comment,'個別連絡');
const otherView=mealCall('Read',initial.token);
assertMemberReport(otherView);
assert.equal(otherView.people.find(row=>row.name===usageViewer.member.name).comment,'個別連絡');
assert.equal(otherView.own.comment,'');
assert(privateView.people.some(row=>row.name===usageViewer.member.name&&row.status==='欠席'&&row.mealStatus==='出席'));
assert.deepEqual(privateView.present,[]);
assert.deepEqual(privateView.mealPresent,[usageViewer.member.name]);
assert.equal(privateView.counts.status.欠席,1);
assert.equal(privateView.counts.mealStatus.出席,1);
assert(!JSON.stringify(call('attendanceRead',{token:usageViewer.token,id:mealPlan.id})).includes('個別連絡'));
expectError(mealCall('Save',usageViewer.token,{memberId:'owner',status:'出席'}),/編集権限/);
expectError(mealCall('Preview',usageViewer.token,{criteria:['unanswered']}),/編集権限/);
const mealEditor=call('login',{name:'編集担当',pin:'3456'});
assert(mealEditor.ok);
const memberId=usageViewer.member.id;
assert(mealCall('Save',mealEditor.token,{memberId,mealStatus:'未定'}).ok);
assertMemberReport(mealCall('Save',usageViewer.token,{mealStatus:'欠席',comment:''}));
assert(mealCall('Save',usageViewer.token,{mealStatus:'欠席'}).ok);
const getMember=()=>mealCall('Read',token).people.find(row=>row.id===memberId);
assert.equal(getMember().changes.length,2);
assert.equal(getMember().changes[0].proxy,true);
assert.equal(getMember().comment,'');
const seenChanges=getMember().changes.map(change=>change.id);
assertMemberReport(mealCall('Read',usageViewer.token));
assert.deepEqual(mealCall('Read',mealEditor.token).people.find(row=>row.id===memberId).changes.map(change=>change.id),seenChanges);
expectError(mealCall('Confirm',usageViewer.token,{ids:seenChanges}),/編集権限/);
expectError(mealCall('Remind',usageViewer.token,{}),/編集権限/);
assert(mealCall('Save',usageViewer.token,{mealStatus:'未定'}).ok);
assert(mealCall('Confirm',mealEditor.token,{ids:seenChanges}).ok);
assert.equal(getMember().changes.at(-1).confirmed,false);
assert(getMember().changes.slice(0,-1).every(change=>change.confirmed&&change.confirmedBy&&change.confirmedAt));
assert(mealCall('Save',usageViewer.token,{mealStatus:'欠席'}).ok);
const updateMeal=(state,extras={})=>{
 const doc=call('read',{token,name:'rehearsals'}).doc;
 return call('save',{token,name:'rehearsals',revision:doc.revision,items:doc.items.map(row=>row.id===mealPlan.id?{...row,meal:{...row.meal,state},...extras}:row)});
};
assert(updateMeal('cancelled').ok);
expectError(mealCall('Save',usageViewer.token,{mealStatus:'出席'}),/受け付け/);
assert(updateMeal('planned').ok);
assert.equal(getMember().mealStatus,'欠席');
assert(updateMeal('considering').ok);
assert(updateMeal('planned',{resetMeal:true}).ok);
assert.equal(getMember().status,'欠席');
assert.equal(getMember().mealStatus,'未回答');
assert.equal(getMember().changes.length,5);
assert.equal(getMember().changes.at(-1).reset,true);
console.log('PASS independent attendance, editor proxy, shared comments, restricted history, confirmed history, and meal reopening');

const preview=mealCall('Preview',mealEditor.token,{criteria:['unanswered','mealUnanswered']});
assert(preview.ok);
assert(preview.target<=preview.counts.unanswered+preview.counts.mealUnanswered);
assert(preview.target>=preview.counts.unanswered);
assert(updateMeal('cancelled').ok);
expectError(mealCall('Preview',token,{criteria:['mealUnanswered']}),/通知対象/);

const oldMealDoc=call('read',{token,name:'rehearsals'}).doc;
const archivedMealSource={...mealPlan,date:'2026-11-18'};
assert(call('save',{token,name:'rehearsals',revision:oldMealDoc.revision,items:oldMealDoc.items.map(row=>row.id===mealPlan.id?archivedMealSource:row)}).ok);
const archiveMealDocs=Object.fromEntries(['events','rehearsals','history'].map(name=>[name,call('read',{token,name}).doc]));
const archiveMealRecord={id:'transferred:rehearsal:meal-practice',date:archivedMealSource.date,kind:'通常稽古',occasion:'模擬稽古',note:'',pieces:{},sourceId:'meal-practice',sourceType:'rehearsal',sourceData:archivedMealSource,attendance:{'集計試験会員':'欠席'}};
assert(call('archivePast',{token,transfers:[{id:mealPlan.id,type:'rehearsal',record:archiveMealRecord}],revisions:Object.fromEntries(Object.entries(archiveMealDocs).map(([name,doc])=>[name,doc?.revision||0]))}).ok);
assert(mealCall('Read',token).archived);
assert.equal(getMember().status,'欠席');
assert.deepEqual(call('read',{token:usageViewer.token,name:'history'}).doc.items.find(row=>row.id===archiveMealRecord.id).attendance,{'集計試験会員':'欠席'});
expectError(mealCall('Save',usageViewer.token,{status:'出席'}),/変更できません/);
expectError(mealCall('Preview',token,{criteria:['unanswered']}),/終了/);
console.log('PASS archived responses, readonly behavior and cancellation checks');

const futureDoc=call('read',{token,name:'events'}).doc;
const notifyEvent={id:'reminder-fixture',title:'試験公演',date:'2099-01-01',time:'14:00',venue:'会館',memo:'管理用メモ',
 performers:[],checklist:[{label:'準備',done:false}],meal:{state:'planned',name:'食事会',details:''}};
assert(call('save',{token,name:'events',revision:futureDoc.revision,items:[...futureDoc.items,notifyEvent]}).ok);
props.getKeys=()=>Object.keys(properties);
sandbox.pushMode_=()=> 'members';
sandbox.pushAllowed_=()=>true;
sandbox.pushEventLabel_=event=>event.title;
const received=[];
sandbox.pushTryDelivery_=(device,payload)=>{received.push(payload);return device.fail?503:201};
const viewerFromDb=JSON.parse(files[properties.DB_FILE_ID]).members.find(m=>m.id===memberId);
for(const [suffix,fail] of [['first',false],['second',true]])
 props.setProperty('PUSH_SUB_'+suffix,JSON.stringify({memberId,epoch:viewerFromDb.epoch,fail}));
const sendRequest={token:mealEditor.token,type:'event',id:notifyEvent.id,criteria:['mealUnanswered','mealUndecided']};
const answerRequest={type:'event',id:notifyEvent.id};
assert(checkedSave({...answerRequest,token,mealStatus:'出席'}).ok);
const original=call('planAttendancePreview',{...sendRequest,criteria:['mealUnanswered']});
assert(checkedSave({...answerRequest,token,mealStatus:'未回答'}).ok);
assert(checkedSave({...answerRequest,token:usageViewer.token,mealStatus:'出席'}).ok);
expectError(call('planAttendanceRemind',{...sendRequest,criteria:['mealUnanswered'],ticket:original.ticket,operation:original.ticket}),/対象が変わりました/);
assert.equal(received.length,0);
assert(checkedSave({...answerRequest,token:usageViewer.token,mealStatus:'未回答'}).ok);
const {ticket}=call('planAttendancePreview',sendRequest);
const operation=ticket;
const delivery=call('planAttendanceRemind',{...sendRequest,ticket,operation});
assert(delivery.ok);
assert.equal(delivery.accepted,1);
assert.equal(delivery.acceptedDevices,1);
assert.deepEqual(delivery.partial,['集計試験会員']);
assert.equal(received.length,2);
assert(received.every(payload=>payload.detail===notifyEvent.id&&!payload.body.includes('管理用メモ')&&!payload.body.includes('公演：')));
expectError(call('planAttendanceRemind',{...sendRequest,ticket,operation}),/送信済み/);
assert.equal(received.length,2);
console.log('PASS reminder deduplication, device versus member counts, partial delivery and minimal payload');

const reminderKey='ATTENDANCE_REMINDER_'+sandbox.digest_('event:'+notifyEvent.id);
props.deleteProperty(reminderKey);
const interrupted=call('planAttendancePreview',sendRequest);
const attempted=[];
sandbox.pushTryDelivery_=(device)=>{
 attempted.push(device.fail);
 if(device.fail)throw Error('模擬実行中断');
 return 201;
};
expectError(call('planAttendanceRemind',{...sendRequest,ticket:interrupted.ticket,operation:interrupted.ticket}),/模擬実行中断/);
assert.deepEqual(attempted,[false,true]);
const pendingHistory=JSON.parse(props.getProperty(reminderKey));
pendingHistory.at=new Date(Date.now()-361000).toISOString();
props.setProperty(reminderKey,JSON.stringify(pendingHistory));
const resumed=call('planAttendancePreview',sendRequest);
assert.equal(resumed.previous.pending,true);
assert(!('attempts' in resumed.previous));
const finalReminder=call('planAttendanceRemind',{...sendRequest,ticket:resumed.ticket,operation:resumed.ticket,reviewedOperation:resumed.previous.operation});
assert(finalReminder.ok);
assert.equal(finalReminder.accepted,1);
assert.deepEqual(finalReminder.unknown,['集計試験会員']);
assert.deepEqual(attempted,[false,true]);
console.log('PASS interruption preserves accepted and indeterminate device outcomes without resending');

// Each independent-review reproduction can also run alone against the review baseline.
const reviewCases={
 'P1-01'(){
  const prior=files[properties.DB_FILE_ID];
  if(sandbox.pauseAttendance)sandbox.pauseAttendance();
  else props.setProperty('ATTENDANCE_PAUSED','1');
  try{
   for(const [action,params] of [
    ['attendanceSave',{token:usageViewer.token,id:'shared-rsvp',status:'出席'}],
    ['attendanceProxy',{token,id:'shared-rsvp',name:'ぐう',status:'出席'}],
    ['planAttendanceSave',{...answerRequest,token,status:'出席'}],
    ['planAttendanceConfirm',{...answerRequest,token,ids:[]}],
    ['archivePast',{token,transfers:[]}],['backupRestore',{token}],
    ['save',{token,name:'rehearsals',items:[],revision:0}],
    ['planAttendanceRemind',sendRequest],
   ])expectError(call(action,params),/一時停止/);
   assert.equal(files[properties.DB_FILE_ID],prior);
   const backup=call('backupCreate',{token});
   assert(backup.ok);
   assert.deepEqual(JSON.parse(files[backup.backups[0].id]).attendance,JSON.parse(prior).attendance);
   const safe=call('planAttendanceRead',{...answerRequest,token:usageViewer.token});
   assert(safe.ok&&!safe.writable);assertMemberReport(safe);
   assert(call('attendanceRead',{token:usageViewer.token,id:'meal-practice'}).ok);
   assert(!JSON.stringify(call('attendanceRead',{token:usageViewer.token,id:'meal-practice'})).includes('changes'));
   sandbox.activateAttendanceCompatibility();
   assert.equal(call('session',{token}).member.mealAttendance,false);
   expectError(call('attendanceSave',{token:usageViewer.token,id:'shared-rsvp',status:'出席'}),/一時停止/);
   sandbox.resumeAttendance();
   expectError(call('planAttendanceSave',{...answerRequest,token,status:'出席'}),/互換運用/);
   const retained=JSON.parse(files[properties.DB_FILE_ID]).attendance['meal-practice'];
   assert(call('attendanceSave',{token:usageViewer.token,id:'shared-rsvp',status:'出席'}).ok);
   assert.deepEqual(JSON.parse(files[properties.DB_FILE_ID]).attendance['meal-practice'],retained);
   sandbox.activateFullAttendance();
  }finally{if(sandbox.resumeAttendance)sandbox.resumeAttendance();else props.deleteProperty('ATTENDANCE_PAUSED')}
  assert(checkedSave({...answerRequest,token,mealStatus:'出席'}).ok);
 },
 'P1-02'(){
  const input={...answerRequest,mealStatus:'出席',comment:'保持'};
  const before=call('planAttendanceRead',{...answerRequest,token:usageViewer.token}).mealGeneration??0;
  const saveState=(state,resetMeal)=>{
   const doc=call('read',{token,name:'events'}).doc;
   assert(call('save',{token,name:'events',revision:doc.revision,items:doc.items.map(row=>row.id===notifyEvent.id?
    {...row,meal:{...row.meal,state},...(resetMeal?{resetMeal:true}:{})}:row)}).ok);
  };
  saveState('considering');saveState('planned',true);
  const afterReset=files[properties.DB_FILE_ID];
  expectError(call('planAttendanceSave',{...input,token:usageViewer.token,mealGeneration:before}),/取り直され/);
  expectError(call('planAttendanceSave',{...input,token:mealEditor.token,memberId,mealGeneration:before}),/取り直され/);
  assert.equal(files[properties.DB_FILE_ID],afterReset);
  const justMain=call('planAttendanceRead',{...answerRequest,token:usageViewer.token});
  assert(justMain.ok&&justMain.own.mealStatus==='未回答');
  assert(checkedSave({...input,token:usageViewer.token,mealGeneration:justMain.mealGeneration}).ok);
 },
 'P1-03'(){
  const doc=call('read',{token,name:'rehearsals'}).doc;
  const historyDoc=call('read',{token,name:'history'}).doc;
  const items=['review-archive-a','review-archive-b'].map(id=>({...rehearsal,id,date:'2026-11-17'}));
  assert(call('save',{token,name:'rehearsals',revision:doc.revision,items:[...doc.items,...items]}).ok);
  assert(call('attendanceSave',{token:usageViewer.token,id:items[1].id,status:'欠席'}).ok);
  const transfers=items.map((item,i)=>({type:'rehearsal',id:item.id,record:{id:'transferred:rehearsal:'+item.id,
   date:item.date,kind:'通常稽古',occasion:item.title,note:'',pieces:{},attendance:i?{'集計試験会員':'出席'}:{}}}));
  const revisions={rehearsals:doc.revision+1,history:historyDoc.revision};
  const before=files[properties.DB_FILE_ID];
  expectError(call('archivePast',{token,transfers,revisions}),/出欠が更新/);
  assert.equal(files[properties.DB_FILE_ID],before);
  transfers[1].record.attendance['集計試験会員']='欠席';
  assert.equal(call('archivePast',{token,transfers,revisions}).count,2);
  expectError(call('attendanceSave',{token:usageViewer.token,id:items[1].id,status:'出席'}),/移動済み/);
 },
 'P1-04'(){
  for(const kind of ['中止','回答']){
   props.deleteProperty(reminderKey);
   const doc=call('read',{token,name:'events'}).doc;
   assert(call('save',{token,name:'events',revision:doc.revision,items:doc.items.map(row=>row.id===notifyEvent.id?{...row,cancelled:false}:row)}).ok);
   assert(checkedSave({...answerRequest,token:usageViewer.token,mealStatus:'未回答'}).ok);
   let sends=0;
   sandbox.pushTryDelivery_=()=>{
    sends++;
    if(sends===1&&kind==='中止'){
     const current=call('read',{token,name:'events'}).doc;
     assert(call('save',{token,name:'events',revision:current.revision,items:current.items.map(row=>row.id===notifyEvent.id?{...row,cancelled:true}:row)}).ok);
    }
    if(sends===1&&kind==='回答')assert(checkedSave({...answerRequest,token:usageViewer.token,mealStatus:'出席'}).ok);
    return 201;
   };
   const request={...sendRequest,criteria:['mealUnanswered']};
   const {ticket}=call('planAttendancePreview',request);
   const result=call('planAttendanceRemind',{...request,ticket,operation:ticket});
   assert(result.ok&&sends===1);
   assert.equal(result.acceptedDevices,1);
   assert.equal(result.skippedDevices,1);
  }
 },
 'P1-05'(){
  props.deleteProperty(reminderKey);
  let sends=0;
  sandbox.pushTryDelivery_=()=>{sends++;return 201};
  const request={...sendRequest,criteria:['mealUnanswered']};
  assert(checkedSave({...answerRequest,token:usageViewer.token,mealStatus:'未回答'}).ok);
  const first=call('planAttendancePreview',request).ticket;
  assert(call('planAttendanceRemind',{...request,ticket:first,operation:first}).ok);
  const saved=JSON.parse(props.getProperty(reminderKey));
  saved.at=new Date(Date.now()-61000).toISOString();
  props.setProperty(reminderKey,JSON.stringify(saved));
  const status=call('planAttendanceReminderStatus',{...answerRequest,token,operation:first});
  assert(status.ok&&status.previous.acceptedDevices===2);
  expectError(call('planAttendanceReminderStatus',{...answerRequest,token:usageViewer.token}),/編集権限/);
  const second=call('planAttendancePreview',request).ticket;
  expectError(call('planAttendanceRemind',{...request,ticket:second,operation:second}),/明示的/);
  assert.equal(sends,2);
  assert(call('planAttendanceRemind',{...request,ticket:second,operation:second,reviewedOperation:first}).ok);
  assert.equal(call('planAttendanceReminderStatus',{...answerRequest,token,operation:first}).previous.acceptedDevices,2);
 },
};
for(const [id,test] of Object.entries(reviewCases)){
 if(process.env.REVIEW_CASE&&process.env.REVIEW_CASE!==id)continue;
 const original=files[properties.DB_FILE_ID],savedProperties={...properties};
 try{
  test();console.log('PASS '+id+' independent-review regression');
 }finally{files[properties.DB_FILE_ID]=original;properties=savedProperties}
}

if(!process.env.REVIEW_CASE){
 const original=files[properties.DB_FILE_ID],savedProperties={...properties};
 try{
  const db=JSON.parse(original);
  db.members.find(row=>row.id===memberId).name='長'.repeat(40);
  const sample=db.attendance['meal-practice'][memberId];
  sample.changes=Array.from({length:1000},(_,i)=>({...sample.changes[0],id:'stress-'+i}));
  files[properties.DB_FILE_ID]=JSON.stringify(db);
  for(const key of props.getKeys().filter(key=>key.startsWith('PUSH_SUB_')))props.deleteProperty(key);
  for(let i=0;i<50;i++){
   props.setProperty('PUSH_SUB_stress_'+i,JSON.stringify({memberId,epoch:viewerFromDb.epoch}));
  }
  props.deleteProperty(reminderKey);
  assert.equal(mealCall('Read',token).people.find(row=>row.id===memberId).changes.length,1000);
  assert(checkedSave({...answerRequest,token:usageViewer.token,mealStatus:'未回答'}).ok);
  let sends=0;sandbox.pushTryDelivery_=()=>{sends++;return 201};
  const request={...sendRequest,criteria:['mealUnanswered']};
  const {ticket}=call('planAttendancePreview',request);
  const stress=call('planAttendanceRemind',{...request,ticket,operation:ticket});
  assert(stress.ok&&sends===50&&stress.acceptedDevices===50);
  assert(Buffer.byteLength(props.getProperty(reminderKey))<9000);
  props.setProperty('ATTENDANCE_PREVIEW_expired',JSON.stringify({expires:0}));
  assert(call('planAttendancePreview',request).ok);
  assert.equal(props.getProperty('ATTENDANCE_PREVIEW_expired'),null);
  console.log('PASS 50 devices, 40-character names, 1000 changes and expiry cleanup');
 }finally{files[properties.DB_FILE_ID]=original;properties=savedProperties}
}

if(process.env.REVIEW_LEGACY_CLIENT&&process.env.REVIEW_LEGACY_BACKEND){
 async function clientMatrix(){
  const original=files[properties.DB_FILE_ID];
  const candidate=fs.readFileSync(path.join(root,'pin-cloud.js'),'utf8');
  const legacy=fs.readFileSync(process.env.REVIEW_LEGACY_CLIENT,'utf8');
  const old=vm.createContext({...sandbox});
  vm.runInContext(fs.readFileSync(process.env.REVIEW_LEGACY_BACKEND,'utf8'),old);
  function client(source,backend){
   const calls=[],state={},values=new Map([['yuitei.session',usageViewer.token]]);
   const store={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
   const env={state,localStorage:store,sessionStorage:store,window:{addEventListener(){}},
    document:{addEventListener(){},visibilityState:'visible'},AbortController,setTimeout,clearTimeout,structuredClone,
    fetch:async(_url,options)=>{
     const req=JSON.parse(options.body);calls.push(req.action);
     return {ok:true,json:async()=>JSON.parse(backend.doPost({postData:{contents:options.body}}))};
    }};
   const api=vm.runInNewContext(source.replace('export function','function')+
    '\ncreatePinClient("https://fixture.invalid",state,()=>{});',env);
   return {api,calls,state};
  }
  try{
   const incompatible=client(candidate,old);
   await incompatible.api.start();
   assert.equal(incompatible.state.mealAttendance,false);
   await assert.rejects(incompatible.api.respondAttendance('shared-rsvp','出席'),/共通保存の更新/);
   await assert.rejects(incompatible.api.readAttendance('shared-rsvp'),/共通保存の更新/);
   assert.deepEqual(incompatible.calls,['session']);
   assert.equal(files[properties.DB_FILE_ID],original);
   const revised=client(candidate,sandbox);
   await revised.api.start();
   assert(revised.state.mealAttendance);
   assert((await revised.api.push('planAttendanceRead',{id:notifyEvent.id,type:'event'})).own);
   const legacyClient=client(legacy,sandbox);
   await legacyClient.api.start();
   await legacyClient.api.respondAttendance('shared-rsvp','出席');
   const prePause=files[properties.DB_FILE_ID];
   sandbox.activateAttendanceCompatibility();
   const recovery=vm.createContext({...sandbox});
   for(const file of ['Attendance.gs','Code.gs'])
    vm.runInContext(fs.readFileSync(path.join(root,'google-backend',file),'utf8'),recovery);
   const recovered=client(legacy,recovery);
   await recovered.api.start();
   await assert.rejects(recovered.api.respondAttendance('shared-rsvp','欠席'),/一時停止/);
   assert.equal(files[properties.DB_FILE_ID],prePause);
   assert((await recovered.api.readAttendance('shared-rsvp')).every(row=>!('changes' in row)&&!('comment' in row)));
   recovery.resumeAttendance();
   await assert.rejects(recovered.api.respondAttendance('shared-rsvp','欠席'),/再読み込み/);
   assert.deepEqual(JSON.parse(files[properties.DB_FILE_ID]).attendance['meal-practice'],JSON.parse(prePause).attendance['meal-practice']);
   console.log('PASS four client/API configurations and byte-identical recovery pause');
  }finally{files[properties.DB_FILE_ID]=original;sandbox.activateFullAttendance();sandbox.resumeAttendance()}
 }
 clientMatrix().catch(error=>{console.error(error);process.exitCode=1});
}

if(!process.env.REVIEW_CASE){
 const original=files[properties.DB_FILE_ID],savedProperties={...properties};
 try{
  const backup=call('backupCreate',{token});
  const planReq={...answerRequest,token:usageViewer.token};
  const before=call('planAttendanceRead',planReq);
  assert(checkedSave({...planReq,mealStatus:'欠席',comment:'復元前の更新'}).ok);
  expectError(call('backupRestore',{token,id:backup.backups[0].id,expected:backup.expected}),/ほかの会員が更新/);
  const current=call('backupList',{token});
  assert(call('backupRestore',{token,id:backup.backups[0].id,expected:current.expected}).ok);
  const restored=call('planAttendanceRead',planReq);
  assert.notEqual(restored.mealGeneration,before.mealGeneration);
  assert.deepEqual(restored.own,before.own);
  for(const actor of [{token:usageViewer.token},{token:mealEditor.token,memberId}]){
   expectError(call('planAttendanceSave',{...planReq,...actor,mealGeneration:before.mealGeneration,
    mealStatus:'欠席',comment:'古い下書き'}),/取り直され/);
  }
  assert.deepEqual(call('planAttendanceRead',planReq).own,before.own);
  assert(checkedSave({...planReq,mealStatus:'未定',mealGeneration:restored.mealGeneration}).ok);
  assert(checkedSave({...planReq,comment:'復元後'}).ok);
  assert(checkedSave({...planReq,mealGeneration:restored.mealGeneration,mealStatus:'出席'}).ok);
  assertMemberReport(call('planAttendanceRead',planReq));
  assert.equal(call('planAttendanceRead',{...planReq,token}).people.find(row=>row.id===memberId).comment,'復元後');
  console.log('PASS restore rejects old self/proxy drafts, preserves atomicity and accepts fresh answers');
 }finally{files[properties.DB_FILE_ID]=original;properties=savedProperties}
 try{
  const db=JSON.parse(original);
  for(const key of props.getKeys().filter(key=>key.startsWith('PUSH_SUB_')))props.deleteProperty(key);
  props.deleteProperty(reminderKey);
  const classifications=['unregistered','failed','unknown','partial'];
  const expectedNames={};
  for(const group of classifications){
   expectedNames[group]=[];
   for(let i=0;i<6;i++){
    const id=group+'-'+i,name='長'.repeat(30)+id;
    db.members.push({id,name,role:'viewer',active:true,epoch:1});
    expectedNames[group].push(name);
    if(group==='unregistered')continue;
    props.setProperty('PUSH_SUB_a_'+id,JSON.stringify({memberId:id,epoch:1,code:group==='failed'?503:group==='unknown'?0:201}));
    if(group==='partial')props.setProperty('PUSH_SUB_b_'+id,JSON.stringify({memberId:id,epoch:1,code:503}));
   }
  }
  files[properties.DB_FILE_ID]=JSON.stringify(db);
  sandbox.pushTryDelivery_=device=>device.code;
  const request={...sendRequest,criteria:['mealUnanswered']};
  const {ticket}=call('planAttendancePreview',request);
  const result=call('planAttendanceRemind',{...request,ticket,operation:ticket});
  assert(result.ok);
  const status=call('planAttendanceReminderStatus',{...answerRequest,token,operation:ticket}).previous;
  for(const group of classifications){
   assert.equal(status[group+'Count'],status[group].length);
   assert(expectedNames[group].every(name=>status[group].includes(name)));
  }
  assert(!('namesParts' in status));
  assert(props.getKeys().filter(key=>key.startsWith('ATTENDANCE_NAMES_')).every(key=>Buffer.byteLength(props.getProperty(key))<9000));
  console.log('PASS six or more names per delivery classification, complete follow-up and bounded storage');
 }finally{files[properties.DB_FILE_ID]=original;properties=savedProperties}
}

if(!process.env.REVIEW_CASE){
 const original=files[properties.DB_FILE_ID],savedProperties={...properties};
 try{
  const viewer={...answerRequest,token:usageViewer.token};
  const manager={...answerRequest,token:mealEditor.token};
  const db=JSON.parse(original);
  db.attendance['#event:'+notifyEvent.id][memberId]={
   stageName:'集計試験会員',status:'出席',mealStatus:'欠席',comment:'非公開メモ',
   changes:[{id:'old-main',field:'status',before:'欠席',after:'出席',at:new Date().toISOString(),proxy:false,confirmed:false},
    {id:'old-meal',field:'mealStatus',before:'未定',after:'欠席',at:new Date().toISOString(),proxy:false,confirmed:false}]};
  files[properties.DB_FILE_ID]=JSON.stringify(db);
  const before=files[properties.DB_FILE_ID];
  {
   const events=call('read',{token,name:'events'}).doc;
   const enable=state=>call('save',{token,name:'events',revision:events.revision,items:events.items.map(row=>
    row.id===notifyEvent.id?{...row,eventAttendance:true,meal:{...row.meal,state}}:row)});
   assert(enable('planned').ok);
   assert.equal(call('read',{token:viewer.token,name:'events'}).doc.items.find(row=>row.id===notifyEvent.id).eventAttendance,true);
   assert.equal(call('planAttendanceRead',viewer).mainAttendance,true);
   const self=checkedSave({...viewer,status:'未定',mealStatus:'欠席',comment:'準備から参加'});
   assert.equal(self.own.status,'未定');
   const proxy=checkedSave({...manager,memberId,status:'出席'}).people.find(row=>row.id===memberId);
   assert.equal(proxy.mealStatus,'欠席');
   assert.equal(proxy.status,'出席');
   assert(proxy.changes.some(row=>row.field==='status'&&row.proxy));
   const helpers={count:2,note:'受付の方',revision:0};
   expectError(checkedSave({...viewer,helpers}),/変更できません/);
   expectError(checkedSave({...manager,helpers:{...helpers,count:-1}}),/人数/);
   assert.equal(checkedSave({...manager,helpers}).helpers.count,2);
   expectError(checkedSave({...manager,helpers}),/更新/);
   assert.equal(checkedSave({id:'shared-rsvp',type:'rehearsal',token,helpers:{...helpers,count:4}}).helpers.count,4);
   assert.deepEqual(call('planAttendanceRead',viewer).helpers,{count:2});
   assert(!JSON.stringify(call('read',{token:viewer.token,name:'events'})).includes(helpers.note));
   events.revision++;
   assert(enable('none').ok);
   assert.equal(call('planAttendanceRead',manager).helpers.note,helpers.note);
   assert.equal(checkedSave({...viewer,status:'出席'}).own.status,'出席');
   files[properties.DB_FILE_ID]=before;
  }
  expectError(call('planAttendanceSave',{...viewer,status:'未定'}),/公演本体/);
  expectError(call('planAttendanceSave',{...manager,memberId,status:'欠席',mealStatus:'出席'}),/公演本体/);
  assert.equal(files[properties.DB_FILE_ID],before);
  assert(!('status' in call('planAttendanceRead',viewer).own));
  assert(!('present' in call('planAttendanceRead',viewer)));
  assertMemberReport(call('planAttendanceRead',viewer));
  assert.deepEqual(call('planAttendanceRead',manager).people.find(row=>row.id===memberId).changes.map(row=>row.id),['old-meal']);
  assert(call('planAttendanceConfirm',{...manager,ids:['old-main','old-meal']}).ok);
  const history=JSON.parse(files[properties.DB_FILE_ID]).attendance['#event:'+notifyEvent.id][memberId].changes;
  assert.equal(history[0].confirmed,false);
  assert.equal(history[1].confirmed,true);
  expectError(call('planAttendancePreview',{...manager,criteria:['unanswered']}),/通知対象/);
  expectError(call('planAttendanceRemind',{...manager,criteria:['undecided']}),/通知対象/);
  const events=call('read',{token,name:'events'}).doc;
  assert.equal(events.items.find(row=>row.id===notifyEvent.id).mealHistory,true);
  assert(!('mealHistory' in call('read',{token:usageViewer.token,name:'events'}).doc.items.find(row=>row.id===notifyEvent.id)));
  assert(call('save',{token,name:'events',revision:events.revision,items:events.items.map(row=>row.id===notifyEvent.id?{...row,date:'2026-11-18',meal:{...row.meal,state:'none'}}:row)}).ok);
  const closed=call('planAttendanceRead',manager);
  assert(closed.mealHistory&&closed.people.some(row=>row.id===memberId&&row.mealStatus==='欠席'));
  expectError(call('planAttendanceSave',{...viewer,mealStatus:'出席'}),/受け付け/);
  const docs=Object.fromEntries(['events','history'].map(name=>[name,call('read',{token,name}).doc]));
  const source=docs.events.items.find(row=>row.id===notifyEvent.id);
  const record={id:'transferred:event:'+source.id,date:source.date,kind:'その他公演',occasion:source.title,
   pieces:{},note:'',sourceId:source.id,sourceType:'event',sourceData:source,attendance:{'模擬会員':'出席'}};
  assert(call('archivePast',{token:editor.token,transfers:[{type:'event',id:source.id,record}],
   revisions:{events:docs.events.revision,history:docs.history.revision}}).ok);
  const archived=call('read',{token,name:'history'}).doc.items.find(row=>row.id===record.id);
  assert(archived.mealHistory&&!('attendance' in archived));
  assert(!('mealHistory' in call('read',{token:usageViewer.token,name:'history'}).doc.items.find(row=>row.id===record.id)));
  assert(call('planAttendanceRead',manager).archived);
  console.log('PASS event main API is disabled, legacy data preserved, archived meal projection private');

  const rehearsal={type:'rehearsal',id:'shared-rsvp',token:usageViewer.token};
  const open=call('read',{token,name:'rehearsals'}).doc;
  const setMeal=(doc,state)=>call('save',{token,name:'rehearsals',revision:doc.revision,items:doc.items.map(row=>
   row.id===rehearsal.id?{...row,meal:{state,name:'食事会',details:''}}:row)});
  assert(setMeal(open,'planned').ok);
  assert(checkedSave({...rehearsal,status:'未定',mealStatus:'出席'}).ok);
  assert(setMeal(call('read',{token,name:'rehearsals'}).doc,'cancelled').ok);
  const partial=call('planAttendanceSave',{...rehearsal,status:'欠席',mealStatus:'欠席',expected:{status:'未定',mealStatus:'出席'}});
  assert(partial.ok&&partial.mealSkipped&&partial.own.status==='欠席'&&!('mealStatus' in partial.own));
  const proxy={...rehearsal,token:mealEditor.token,memberId};
  expectError(call('planAttendanceSave',{...proxy,status:'出席',expected:{status:'未定'}}),/ほかの画面/);
  assert(checkedSave({...rehearsal,comment:'別項目',expected:{comment:''}}).ok);
  assert(checkedSave({...proxy,status:'出席',expected:{status:'欠席'}}).ok);
  expectError(call('planAttendanceSave',{...rehearsal,status:'未定',expected:{status:'欠席'}}),/ほかの画面/);
  assert.equal(call('planAttendanceRead',rehearsal).own.status,'出席');
  console.log('PASS closed meal draft does not block rehearsal; stale self and proxy field writes rejected');

  const key='ATTENDANCE_REMINDER_'+sandbox.digest_('rehearsal:'+rehearsal.id);
  const expired={operation:'old-result',at:'2001-01-01T00:00:00.000Z',planDate:'2001-01-01',accepted:1};
  props.setProperty(key,JSON.stringify(expired));
  assert.equal(call('planAttendanceReminderStatus',{...proxy}).previous,null);
  props.setProperty(key,JSON.stringify({...expired,unknownCount:1}));
  assert.equal(call('planAttendanceReminderStatus',{...proxy}).previous.unknownCount,1);
  console.log('PASS expired resolved notification hidden; unknown delivery retained');
 }finally{files[properties.DB_FILE_ID]=original;properties=savedProperties}
}

if(!process.env.REVIEW_CASE){
 const original=files[properties.DB_FILE_ID],savedProperties={...properties};
 try{
  const db=JSON.parse(original),history=db.shared.history;
  const legacy={id:'transferred:event:legacy-fixture',sourceType:'event',sourceId:'legacy-fixture',
   date:'2026-11-01',kind:'定期落語会',occasion:'旧公演',note:'旧注記',pieces:{},
   attendance:{'模擬会員':'欠席'},sourceData:{attendance:{'模擬会員':'欠席'}}};
  const other={id:'unrelated-fixture',date:legacy.date,kind:'通常稽古',occasion:'別の記録',note:'',pieces:{}};
  history.items.push(legacy,other);
  files[properties.DB_FILE_ID]=JSON.stringify(db);
  const raw=()=>JSON.parse(files[properties.DB_FILE_ID]);
  const read=(session=token)=>call('read',{token:session,name:'history'}).doc;
  const save=(doc,items,session=token)=>call('save',{token:session,name:'history',revision:doc.revision,items});
  const hidden=(doc)=>doc.items.find(row=>row.id===legacy.id);
  const editor=mealEditor.token;
  const first=read(editor);
  for(const session of [token,editor,usageViewer.token]){
   const record=hidden(read(session));
   assert(!('attendance' in record));
   assert(!('attendance' in record.sourceData));
  }
  assert(save(first,first.items.map(row=>row.id===other.id?{...row,note:'別の記録を更新'}:row),editor).ok);
  assert.deepEqual(hidden(raw().shared.history).attendance,legacy.attendance);
  expectError(save(first,first.items),/ほかの端末/);
  const second=read();
  const newRecord={...other,id:'new-record-fixture'};
  assert(save(second,[...second.items.map(row=>row.id===legacy.id?
   {...row,note:'旧公演を編集',attendance:{'模擬会員':'出席'},sourceType:'rehearsal',sourceData:{}}:
   {...row,note:'一括編集'}),newRecord]).ok);
  assert.equal(hidden(raw().shared.history).note,'旧公演を編集');
  assert.deepEqual(hidden(raw().shared.history).attendance,legacy.attendance);
  assert.deepEqual(hidden(raw().shared.history).sourceData,legacy.sourceData);
  assert(raw().shared.history.items.some(row=>row.id===newRecord.id));
  assert.deepEqual(raw().attendance,db.attendance);
  for(const name of ['events','rehearsals']){
   const before=raw().shared[name];
   const document=call('read',{token,name}).doc;
   assert(call('save',{token,name,revision:document.revision,items:document.items}).ok);
   for(const item of before.items.filter(row=>row.archivedAt))
    assert.deepEqual(raw().shared[name].items.find(row=>row.id===item.id).attendanceRoster,item.attendanceRoster);
  }
  const checkpoint=call('backupCreate',{token}).backups[0];
  const third=read();
  assert(save(third,third.items.filter(row=>row.id!==legacy.id),editor).ok);
  assert(!hidden(raw().shared.history));
  assert(call('backupRestore',{token,id:checkpoint.id,expected:call('backupList',{token}).expected}).ok);
  assert.deepEqual(hidden(raw().shared.history).attendance,legacy.attendance);
  assert.deepEqual(raw().attendance,db.attendance);
  assert(!('attendance' in hidden(read())));
  console.log('PASS hidden legacy history survives full editor/admin saves, stale revision, schedule roster retention and restoration; deletion remains explicit');

  const req={token:usageViewer.token,type:'rehearsal',id:'shared-rsvp'};
  const own=call('planAttendanceRead',req);
  assert.equal(own.checkedAttendanceSave,1);
  expectError(call('planAttendanceSaveChecked',{...req,status:'出席'}),/確認情報/);
  const selected=own.own.status==='出席'?'欠席':'出席';
  assert(call('planAttendanceSaveChecked',{...req,status:selected,expected:{status:own.own.status}}).ok);
  expectError(call('planAttendanceSaveChecked',{...req,status:'未定',expected:{status:own.own.status}}),/ほかの画面/);
  assert(checkedSave({...req,status:'未定'}).ok);
  sandbox.activateAttendanceCompatibility();
  expectError(call('planAttendanceSaveChecked',{...req,status:'出席',expected:{status:'未定'}}),/一時停止/);
  sandbox.resumeAttendance();
  expectError(call('planAttendanceSaveChecked',{...req,status:'出席',expected:{status:'未定'}}),/互換運用/);
  assert.equal(call('planAttendanceRead',req).own.status,'未定');
  console.log('PASS checked save requires expected values, retains legacy client support, and honors pause and compatibility');
 }finally{
  files[properties.DB_FILE_ID]=original;
  properties=savedProperties;
 }
}

if(!process.env.REVIEW_CASE){
 const original=files[properties.DB_FILE_ID];
 try{
  const req={token:usageViewer.token,type:'rehearsal',id:'legacy-guard'};
  const doc=call('read',{token,name:'rehearsals'}).doc;
  const saveMeal=state=>{
   const current=call('read',{token,name:'rehearsals'}).doc;
   return call('save',{token,name:'rehearsals',revision:current.revision,items:current.items.map(row=>row.id===req.id?
    {...row,meal:{...row.meal,state}}:row)});
  };
  assert(call('save',{token,name:'rehearsals',revision:doc.revision,items:[...doc.items,{...mealPlan,id:req.id}]}).ok);
  assert(checkedSave({...req,status:'出席'}).ok);
  const before=files[properties.DB_FILE_ID];
  expectError(call('planAttendanceSave',{...req,status:'欠席',comment:'保存されない'}),/再読み込み/);
  assert.equal(before,files[properties.DB_FILE_ID]);
  assert(call('planAttendanceSave',{...req,status:'出席',mealStatus:'未定',comment:'初回'}).ok);
  assert(checkedSave({...req,memberId,token:mealEditor.token,mealStatus:'出席',comment:'代理編集'}).ok);
  expectError(call('planAttendanceSave',{...req,mealStatus:'欠席'}),/再読み込み/);
  expectError(call('planAttendanceSave',{...req,comment:''}),/再読み込み/);
  for(const state of ['none','considering','cancelled']){
   assert(saveMeal(state).ok);
   const viewer=call('planAttendanceRead',req);
   assert.equal(viewer.own.status,'出席');
   assert(!('mealStatus' in viewer.own)&&viewer.people.every(row=>!('mealStatus' in row))&&!viewer.mealPresent.length);
   for(const manager of [token,mealEditor.token]){
    const detail=call('planAttendanceRead',{...req,token:manager});
    assert(detail.people.some(row=>row.id===memberId&&row.mealStatus==='出席'&&row.comment==='代理編集'));
   }
  }
  assert(saveMeal('planned').ok);
  assert.equal(call('planAttendanceRead',req).own.mealStatus,'出席');
  sandbox.activateAttendanceCompatibility();
  expectError(call('attendanceSave',{...req,status:'欠席'}),/一時停止/);
  sandbox.resumeAttendance();
  expectError(call('planAttendanceSave',{...req,status:'欠席'}),/互換運用/);
  expectError(call('attendanceSave',{...req,status:'欠席'}),/再読み込み/);
  assert(call('attendanceSave',{...req,status:'出席'}).ok);
  console.log('PASS stale legacy self and proxy changes blocked; same value and new fields supported; inactive meal privacy and reopening across roles');
 }finally{
  files[properties.DB_FILE_ID]=original;
  sandbox.activateFullAttendance();sandbox.resumeAttendance();
 }
}

{
 const prior=files[properties.DB_FILE_ID];
 const sample=JSON.parse(prior);
 const actor=sample.members.find(row=>row.id===usageViewer.member.id);
 const planned={state:'planned',name:'食事会',details:''};
 sample.shared.rehearsals={revision:1,items:[
  {id:'guidance-practice',date:'2026-12-02',title:'師匠稽古',meal:planned},
  {id:'guidance-far',date:'2026-12-04'},
  {id:'guidance-history',date:'2026-11-18',title:'終了した稽古'},
  {id:'guidance-cancelled',date:'2026-12-02',cancelled:true},
  {id:'guidance-closed',date:'2026-12-02',attendanceClosed:true},
  {id:'guidance-excluded',date:'2026-12-01'},
  {id:'guidance-unknown',date:'2026-12-01'},
  {id:'guidance-imported',date:'2026-12-01'}
 ]};
 sample.shared.events={revision:1,items:[
  {id:'guidance-meal',date:'2026-12-03',title:'試験公演',meal:{...planned,name:'打ち上げ'}},
  {id:'guidance-no-meal',date:'2026-12-01'}
 ]};
 sample.attendancePolicies={'guidance-excluded':{excludedMemberIds:[actor.id]}};
 sample.attendance={
  'guidance-practice':{[actor.id]:{stageName:actor.name,status:'未定',delegated:true}},
  'guidance-unknown':{[actor.id]:{stageName:actor.name,status:'異常値'}},
  'guidance-imported':{'imported-test':{stageName:actor.name,status:'出席'}},
  '#event:guidance-meal':{[actor.id]:{stageName:actor.name,status:'出席'}}
 };
 files[properties.DB_FILE_ID]=JSON.stringify(sample);
 const read=()=>call('read',{token:usageViewer.token,name:'events',attendanceOverview:true}).attendanceOverview;
 assert(!call('read',{name:'events',attendanceOverview:true}).ok);
 assert(!Object.hasOwn(call('read',{token:usageViewer.token,name:'events'}),'attendanceOverview'));
 const before=read();
 assert.equal(before.uncertain,true);
 assert.deepEqual(before.items.map(row=>row.id),['guidance-practice','guidance-meal']);
 assert.deepEqual(before.items[0].fields.map(row=>row.state),['tentative','unanswered']);
 assert.deepEqual(before.items[1].fields.map(row=>row.kind),['meal']);
 assert(!JSON.stringify(before).includes(actor.name));
 const link=id=>call('planAttendanceRead',{token:usageViewer.token,type:'rehearsal',id,deepLink:true});
 assert.equal(link('guidance-practice').access.state,'open');
 assert.equal(link('guidance-far').access.state,'open');
 assert.equal(link('guidance-closed').writable,false);
 assert.equal(link('guidance-history').access.state,'closed');
 assert(!link('guidance-excluded').ok);
 assert(!link('guidance-missing').ok);
 assert.equal(call('attendanceSave',{token:usageViewer.token,id:'guidance-closed',status:'出席'}).ok,false);
 assert.equal(call('attendanceSave',{token:usageViewer.token,id:'guidance-excluded',status:'出席'}).ok,false);
 const save=call('planAttendanceSaveChecked',{token:usageViewer.token,type:'rehearsal',id:'guidance-practice',
  expected:{mealStatus:'未回答'},mealStatus:'欠席',attendanceOverview:true});
 assert(save.ok,save.error);
 assert.deepEqual(save.attendanceOverview.items.map(row=>row.id),['guidance-meal']);
 assert.deepEqual(save.attendanceOverview.tentativeItems.map(row=>row.id),['guidance-practice']);
 const resolved=call('planAttendanceSaveChecked',{token:usageViewer.token,type:'rehearsal',id:'guidance-practice',
  expected:{status:'未定'},status:'出席',attendanceOverview:true});
 assert(resolved.ok,resolved.error);
 assert.deepEqual(resolved.attendanceOverview.tentativeItems,[]);
 const rejected=call('planAttendanceSaveChecked',{token:usageViewer.token,type:'rehearsal',id:'guidance-practice',
  expected:{mealStatus:'未回答'},mealStatus:'出席',attendanceOverview:true});
 assert(!rejected.ok);
 assert(!Object.hasOwn(rejected,'attendanceOverview'));
 assert.deepEqual(read().items.map(row=>row.id),['guidance-meal']);
 files[properties.DB_FILE_ID]=prior;
 console.log('PASS shared attendance guidance, proxy/undecided, legacy matching, access and committed-only refresh');
}

{
 const formatDate=sandbox.Utilities.formatDate;
 sandbox.Utilities.formatDate=date=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(date);
 try{
  const member={id:'boundary',name:'境界試験',active:true};
  const meal={state:'planned',name:'打ち上げ',details:''};
  const plan=(id,date,endTime)=>({id,date,endTime,meal});
  const db={members:[member],shared:{
   rehearsals:{items:[plan('same-day','2026-12-20','09:00'),plan('day14','2027-01-03')]},
   events:{items:[plan('day15','2027-01-04')]},
  },attendance:{'#event:day15':{[member.id]:{mealStatus:'未定'}}}};
  const overview=iso=>JSON.parse(JSON.stringify(sandbox.attendanceOverview_(db,member,Date.parse(iso))));
  const beforeMidnight=overview('2026-12-20T14:59:59Z');
  assert.deepEqual(beforeMidnight.items.map(row=>row.id),['day14']);
  assert.deepEqual(beforeMidnight.tentativeItems,[]);
  assert.deepEqual(overview('2026-12-20T15:00:00Z').tentativeItems.map(row=>row.id),['day15']);
  assert.deepEqual(overview('2026-12-19T23:59:59Z').items.map(row=>row.id),['same-day','day14']);
  assert.deepEqual(overview('2026-12-20T00:00:00Z').items.map(row=>row.id),['day14']);
  assert.deepEqual(overview('2026-12-19T14:59:59Z').items.map(row=>row.id),['same-day']);
 }finally{sandbox.Utilities.formatDate=formatDate}
 console.log('PASS JST midnight, year boundary, day 14/15 and end-time cutoff');
}
