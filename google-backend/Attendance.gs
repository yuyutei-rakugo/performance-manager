// v20261227-rsvp2
function takesAttendance_(plan){
 return plan.type==='rehearsal'||plan.item.eventAttendance===true;
}
function validateHelpers_(helpers){
 if(!helpers||!Number.isSafeInteger(helpers.count)||helpers.count<0||helpers.count>9999||
    typeof helpers.note!=='string'||helpers.note.length>500)throw Error('その他の人数または名前メモを確認してください。');
}
const attendanceChoices_=['出席','欠席','未定','未回答'];
const mealStates_=['none','considering','planned','cancelled'];

// Keep the same property across deployments, including the recovery version.
function attendancePaused_(){
 return PropertiesService.getScriptProperties().getProperty('ATTENDANCE_PAUSED')==='1';
}
function assertAttendanceOpen_(){
 if(attendancePaused_())throw Error('出欠と関連する更新を一時停止しています。');
}
function attendanceCompatibility_(){
 return PropertiesService.getScriptProperties().getProperty('ATTENDANCE_COMPAT')==='1';
}
function setAttendanceCompatibility_(mode){
 const lock=LockService.getScriptLock();lock.waitLock(20000);
 try{
  const props=PropertiesService.getScriptProperties();
  props.setProperty('ATTENDANCE_PAUSED','1');
  props.setProperty('ATTENDANCE_COMPAT',mode);
 }finally{lock.releaseLock()}
}
function activateAttendanceCompatibility(){setAttendanceCompatibility_('1')}
function activateFullAttendance(){setAttendanceCompatibility_('0')}
function pauseAttendance(){setAttendancePause_('1')}
function resumeAttendance(){setAttendancePause_('0')}
function setAttendancePause_(value){
 const lock=LockService.getScriptLock();
 lock.waitLock(20000);
 try{PropertiesService.getScriptProperties().setProperty('ATTENDANCE_PAUSED',value)}
 finally{lock.releaseLock()}
}

function attendanceCanManage_(member){
 return ['admin','editor'].includes(member.role);
}
function mealSetting_(value){
 if(value===undefined)return {state:'none',name:'食事会',details:''};
 if(!value||!mealStates_.includes(value.state)||typeof value.name!=='string'||!value.name.trim()||
    value.name.length>80||typeof value.details!=='string'||value.details.length>1000)
  throw Error('食事会の設定を確認してください。');
 return {state:value.state,name:value.name.trim(),details:value.details};
}
function attendancePlan_(db,type,id){
 checkId_(id);
 if(!['event','rehearsal'].includes(type))throw Error('予定の種類を確認してください。');
 const item=db.shared[type==='event'?'events':'rehearsals']?.items.find(row=>row.id===id);
 if(!item)throw Error('予定が見つかりません。');
 return {item,type,key:type==='event'?'#event:'+id:id,meal:mealSetting_(item.meal)};
}
function attendanceMemberRow_(rows,member){
 return rows[member.id]||Object.entries(rows).find(([key,row])=>key.startsWith('imported-')&&row.stageName===member.name)?.[1];
}
function hasMealResponse_(row){
 return !!(row.mealStatus&&row.mealStatus!=='未回答')||(row.changes||[]).some(change=>change.field==='mealStatus');
}
function hasMealResponses_(rows){
 return Object.values(rows||{}).some(hasMealResponse_);
}
function attendanceValue_(row,field){
 return row?.[field]??(field==='comment'?'':'未回答');
}
function attendanceReport_(db,actor,plan,paused=attendancePaused_()){
 const rows=db.attendance[plan.key]||{};
 const manage=attendanceCanManage_(actor);
 const main=takesAttendance_(plan);
 const active=db.members.filter(member=>member.active);
 const roster=plan.item.attendanceRoster&&plan.item.archivedAt?[...plan.item.attendanceRoster]:active.map(member=>({id:member.id,name:member.name}));
 if(manage&&plan.meal.state!=='planned'){
  const listed=new Set(roster.map(member=>member.id));
  for(const [id,row] of Object.entries(rows))
   if(!listed.has(id)&&hasMealResponse_(row))roster.push({id,name:row.stageName,former:true});
 }
 const people=roster.map(member=>{
  const row=attendanceMemberRow_(rows,member);
  return {id:member.id,name:member.name,...(member.former?{former:true}:{}),...(main?{status:attendanceValue_(row,'status')}:{}),mealStatus:row?.mealStatus||'未回答',
   comment:row?.comment||'',...(manage?{changes:(row?.changes||[]).map((change,index)=>({...change,id:change.id||member.id+':'+index+':'+change.at})).filter(change=>main||change.field==='mealStatus')}:{})};
 });
 const totals=field=>Object.fromEntries(attendanceChoices_.map(answer=>[
  answer,people.filter(row=>!row.former&&row[field]===answer).length
 ]));
 const own=attendanceMemberRow_(rows,actor);
 const helpers=plan.item.helpers||{count:0,note:'',revision:0};
 return {mainAttendance:main,...(main?{helpers:manage?helpers:{count:helpers.count}}:{}),checkedAttendanceSave:1,own:{...(main?{status:attendanceValue_(own,'status')}:{}),...(manage||plan.meal.state==='planned'?{mealStatus:own?.mealStatus||'未回答'}:{}),comment:own?.comment||''},
  ...(main?{present:people.filter(row=>!row.former&&row.status==='出席').map(row=>row.name)}:{}),
  mealPresent:plan.meal.state!=='planned'?[]:people.filter(row=>row.mealStatus==='出席').map(row=>row.name),
  ...(manage?{people,mealHistory:hasMealResponses_(rows)}:{
   people:people.map(({name,status,mealStatus,comment})=>({name,comment,...(main?{status}:{}),...(plan.meal.state==='planned'?{mealStatus}:{})})),
   counts:{
   ...(main?{status:totals('status')}:{}),
   ...(plan.meal.state==='planned'?{mealStatus:totals('mealStatus')}:{})
  }}), meal:plan.meal, mealGeneration:plan.item.mealGeneration||0, archived:!!plan.item.archivedAt, writable:!paused&&attendanceEligible_(plan.item)};
}
function attendanceEligible_(item){
 return !item.archivedAt&&!item.cancelled&&!item.canceled&&item.status!=='中止';
}
function attendanceUpdate_(db,actor,req,plan){
 if(plan.item.archivedAt)throw Error('この予定は記録へ移動済みです。出欠は変更できません。');
 if(!attendanceEligible_(plan.item))throw Error('この予定の出欠は変更できません。');
 if(!takesAttendance_(plan)&&req.status!==undefined)
  throw Error('公演本体の出欠は受け付けていません。帳面を再読み込みしてください。');
 const mealSkipped=req.mealStatus!==undefined&&plan.meal.state!=='planned';
 if(plan.meal.state!=='planned'&&(!takesAttendance_(plan)||mealSkipped&&req.status===undefined&&req.comment===undefined))
  throw Error('食事会の回答は受け付けていません。');
 if(!mealSkipped&&req.mealStatus!==undefined&&(req.mealGeneration??0)!==(plan.item.mealGeneration||0))
  throw Error('食事会の出欠が取り直されています。最新の出欠を確認し、食事会の回答を選び直してください。');
 const proxy=req.memberId!==undefined&&req.memberId!==actor.id;
 if(proxy&&!attendanceCanManage_(actor))throw Error('編集権限が必要です。');
 const target=proxy?db.members.find(member=>member.active&&member.id===req.memberId):actor;
 if(!target||attendanceExcluded_(db,target,plan))throw Error('対象の会員を確認してください。');
 if(attendanceExplicitlyClosed_(db,plan)||(req.deepLink===true||req.action==='planAttendanceSaveFromLink')&&attendanceGuidancePlanReason_(db,plan,Date.now()))
  throw Error('この予定の出欠受付は終了しています。');
 const rows=db.attendance[plan.key]||{};
 if(req.helpers!==undefined){
  if(!attendanceCanManage_(actor)||!takesAttendance_(plan)||proxy)throw Error('その他の人数を変更できません。');
  validateHelpers_(req.helpers);
  const revision=plan.item.helpers?.revision||0;
  if(req.helpers.revision!==revision)throw Error('その他の人数が更新されました。最新の内容を確認してください。');
  plan.item.helpers={count:req.helpers.count,note:req.helpers.note,revision:revision+1};
  return attendanceReport_(db,actor,plan);
 }
 const previous=attendanceMemberRow_(rows,target)||{};
 const fields=['status','mealStatus','comment'].filter(field=>req[field]!==undefined&&!(mealSkipped&&field==='mealStatus'));
 if(['planAttendanceSaveChecked','planAttendanceSaveFromLink'].includes(req.action)||req.expected!==undefined){
  if(!req.expected||typeof req.expected!=='object'||fields.some(field=>typeof req.expected[field]!=='string'))
   throw Error('回答の確認情報を取得できませんでした。帳面を再読み込みしてください。');
  if(fields.some(field=>req.expected[field]!==attendanceValue_(previous,field)&&req[field]!==attendanceValue_(previous,field)))
   throw Error('ほかの画面で回答が変更されました。最新の回答を確認してください。');
 }else if(fields.some(field=>{
  const value=attendanceValue_(previous,field);
  const answered=field==='comment'?Object.hasOwn(previous,field):
   value!=='未回答'||(previous.changes||[]).some(change=>change.field===field);
  return answered&&req[field]!==value;
 })){
  throw Error('登録済みの回答は現在の画面から変更できません。帳面を再読み込みし、最新の回答と入力内容を確認してください。');
 }
 if(fields.every(field=>req[field]===attendanceValue_(previous,field)))
  return {...attendanceReport_(db,actor,plan),...(mealSkipped?{mealSkipped:true}:{})};
 const row={...previous,stageName:target.name,status:previous.status||'未回答'};
 const at=new Date().toISOString();
 for(const field of ['status','mealStatus']){
  if(!fields.includes(field))continue;
  if(!attendanceChoices_.includes(req[field]))throw Error('出欠を確認してください。');
  const before=row[field]||'未回答';
  if(before!=='未回答'&&before!==req[field]){
   if(!row.changes)row.changes=[];
   row.changes.push({id:Utilities.getUuid(),field,before,after:req[field],at,proxy,
    ...(proxy?{by:actor.name}:{}),confirmed:false});
  }
  row[field]=req[field];
 }
 if(req.comment!==undefined){
  if(typeof req.comment!=='string'||req.comment.length>500)throw Error('コメントは500文字までです。');
  row.comment=req.comment;
 }
 row.updatedAt=at;
 row.delegated=proxy;
 rows[target.id]=row;
 db.attendance[plan.key]=rows;
 return {...attendanceReport_(db,actor,plan),...(mealSkipped?{mealSkipped:true}:{})};
}
function confirmAttendanceChanges_(db,actor,req,plan){
 if(!attendanceCanManage_(actor))throw Error('編集権限が必要です。');
 if(!Array.isArray(req.ids)||!req.ids.every(id=>typeof id==='string'))throw Error('確認対象を指定してください。');
 const ids=new Set(req.ids);
 const confirmedAt=new Date().toISOString();
 for(const [memberId,row] of Object.entries(db.attendance[plan.key]||{}))
  for(const [index,change] of (row.changes||[]).entries())if((takesAttendance_(plan)||change.field==='mealStatus')&&!change.confirmed&&ids.has(change.id||memberId+':'+index+':'+change.at)){
   change.confirmed=true;change.confirmedBy=actor.id;change.confirmedAt=confirmedAt;
  }
 return attendanceReport_(db,actor,plan);
}
function prepareMealSettings_(db,collection,items,previous,actor){
 const prior=new Map((previous?.items||[]).map(item=>[item.id,item]));
 for(const item of items){
  const old=prior.get(item.id);
  // Schedule edits must never overwrite a concurrent headcount update.
  if(old?.helpers)item.helpers=old.helpers;
  else delete item.helpers;
  if(collection==='events'){
   if(item.eventAttendance===undefined&&old?.eventAttendance)item.eventAttendance=true;
   if(item.eventAttendance!==undefined&&typeof item.eventAttendance!=='boolean')throw Error('公演の出欠設定を確認してください。');
  }
  if(item.meal===undefined&&old?.meal)item.meal=old.meal;
  if(item.meal!==undefined)item.meal=mealSetting_(item.meal);
  if(old?.mealGeneration)item.mealGeneration=old.mealGeneration;
  else delete item.mealGeneration;
  if(item.resetMeal!==undefined){
   if(attendanceCompatibility_())throw Error('互換運用中は食事会の出欠を取り直せません。');
   if(item.resetMeal!==true||item.meal?.state!=='planned'||old?.meal?.state==='planned'||!old)
    throw Error('食事会の再開設定を確認してください。');
   item.mealGeneration=Utilities.getUuid();
   const key=collection==='events'?'#event:'+item.id:item.id;
   for(const row of Object.values(db.attendance[key]||{})){
    if(row.mealStatus&&row.mealStatus!=='未回答'){
     if(!row.changes)row.changes=[];
     row.changes.push({id:Utilities.getUuid(),field:'mealStatus',before:row.mealStatus,after:'未回答',
      at:new Date().toISOString(),proxy:true,by:actor.name,reset:true,confirmed:false});
    }
    delete row.mealStatus;
   }
  }
  delete item.resetMeal;
  if(old?.archivedAt)item.attendanceRoster=old.attendanceRoster;
  else delete item.attendanceRoster;
 }
}

function validateAttendanceBackup_(shared,attendance){
 for(const collection of ['events','rehearsals'])for(const item of shared[collection]?.items||[]){
  if(item.helpers!==undefined)validateHelpers_(item.helpers);
  if(item.attendanceRoster===undefined)continue;
  const roster=item.attendanceRoster;
  if(!Array.isArray(roster)||!roster.every(member=>member&&typeof member.id==='string'&&member.id&&
    typeof member.name==='string'&&member.name)||new Set(roster.map(member=>member.id)).size!==roster.length)
   throw Error('当時の名簿の形式を確認してください。');
 }
 for(const [key,rows] of Object.entries(attendance)){
  checkId_(key.startsWith('#event:')?key.slice(7):key);
  if(!isBackupMap_(rows))throw Error('出欠の形式を確認してください。');
  for(const row of Object.values(rows)){
   if(!row||typeof row.stageName!=='string'||!attendanceChoices_.includes(row.status)||
     row.mealStatus!==undefined&&!attendanceChoices_.includes(row.mealStatus)||
     row.comment!==undefined&&(typeof row.comment!=='string'||row.comment.length>500)||
     row.changes!==undefined&&(!Array.isArray(row.changes)||!row.changes.every(validAttendanceChange_)))
    throw Error('出欠の形式を確認してください。');
  }
 }
}
function validAttendanceChange_(change){
 return change&&['status','mealStatus'].includes(change.field)&&
  attendanceChoices_.includes(change.before)&&attendanceChoices_.includes(change.after)&&
  typeof change.at==='string'&&Number.isFinite(Date.parse(change.at))&&typeof change.proxy==='boolean'&&
  typeof change.confirmed==='boolean'&&(!change.proxy||typeof change.by==='string')&&
  (change.id===undefined||typeof change.id==='string'&&!!change.id)&&
  (change.confirmedAt===undefined||change.confirmed&&typeof change.confirmedBy==='string'&&
   typeof change.confirmedAt==='string'&&Number.isFinite(Date.parse(change.confirmedAt)));
}

function isEventHistory_(item){
 return item.sourceType==='event'||item.id.startsWith('transferred:event:');
}

// Reattach server-owned fields to surviving IDs only. Reads deliberately omit them.
function preserveAttendanceFields_(collection,items,current){
 const previous=new Map((current?.items||[]).map(item=>[item.id,item]));
 for(const item of items){
  const stored=previous.get(item.id);
  delete item.mealHistory;
  if(collection!=='history')continue;
  delete item.attendanceRoster;
  if(stored&&Object.hasOwn(stored,'attendanceRoster'))item.attendanceRoster=stored.attendanceRoster;
  if(stored&&(stored.sourceType||stored.sourceId||Object.hasOwn(stored,'sourceData')||isEventHistory_(stored))){
   for(const field of ['sourceType','sourceId','sourceData']){
    delete item[field];
    if(Object.hasOwn(stored,field))item[field]=stored[field];
   }
  }
  if(isEventHistory_(item)||stored&&isEventHistory_(stored)){
   delete item.attendance;
   if(stored&&Object.hasOwn(stored,'attendance'))item.attendance=stored.attendance;
  }
 }
}

function attendanceSharedDoc_(doc,collection,actor,db){
 if(!doc)return null;
 if(collection!=='history'&&collection!=='events'&&collection!=='rehearsals')return doc;
 return {...doc,items:doc.items.map(item=>{
  const {attendanceRoster,helpers,mealHistory,...publicItem}=item;
  const eventId=collection==='events'?item.id:collection==='history'&&item.sourceType==='event'?item.sourceId:null;
  if(eventId&&attendanceCanManage_(actor)&&hasMealResponses_(db.attendance['#event:'+eventId]))
   publicItem.mealHistory=true;
  if(collection==='history'&&item.sourceData&&typeof item.sourceData==='object'){
   const {attendanceRoster,helpers,...sourceData}=item.sourceData;
   if(isEventHistory_(item)||!attendanceCanManage_(actor))delete sourceData.attendance;
   publicItem.sourceData=sourceData;
  }
  if(collection==='history'&&isEventHistory_(item))delete publicItem.attendance;
  if(collection!=='history'||attendanceCanManage_(actor))return publicItem;
  const {attendance,...record}=publicItem;
  if(attendance)record.attendance=Object.fromEntries(Object.entries(attendance).filter(([name])=>name===actor.name));
  return record;
 })};
}

function attendanceReminderMatches_(db,member,plan,now){
 const result=attendanceGuidance_(db,member,plan,now);
 if(result.reason||result.fields.some(field=>field.state==='unknown'))return {};
 const row=attendanceMemberRow_(db.attendance[plan.key]||{},member);
 // Preserve the legacy manual-only option to follow up on an explicit "未定".
 return {
  unanswered:result.fields.some(field=>field.kind==='practice'&&field.state==='unanswered'),
  undecided:takesAttendance_(plan)&&row?.status==='未定',
  mealUnanswered:result.fields.some(field=>field.kind==='meal'&&field.state==='unanswered'),
  mealUndecided:plan.meal.state==='planned'&&row?.mealStatus==='未定',
 };
}
function attendanceReminderTargets_(db,plan,criteria){
 const counts={...(takesAttendance_(plan)?{unanswered:0,undecided:0}:{}),...(plan.meal.state==='planned'?{mealUnanswered:0,mealUndecided:0}:{})};
 if(!Array.isArray(criteria)||!criteria.length||criteria.some(key=>!Object.hasOwn(counts,key)))throw Error('通知対象を選んでください。');
 const members=[],now=Date.now();
 for(const member of db.members){
  const matches=attendanceReminderMatches_(db,member,plan,now);
  for(const [key,matched] of Object.entries(matches))if(matched)counts[key]++;
  if(criteria.some(key=>matches[key]))members.push(member);
 }
 return {counts,members};
}
function attendanceReminderPlan_(db,req){
 const plan=attendancePlan_(db,req.type,req.id);
 if(attendanceGuidancePlanReason_(db,plan,Date.now()))
  throw Error('終了・中止した予定には送信できません。');
 return plan;
}
const attendanceResultGroups_=['unregistered','failed','unknown','partial'];
function storeAttendanceResultNames_(props,result,operation){
 const summary={...result};
 const parts=[];
 for(const group of attendanceResultGroups_){
  const names=summary[group];
  summary[group+'Count']=names.length;
  summary[group]=[];
  for(let i=0;i<names.length;i+=20){
   const key='ATTENDANCE_NAMES_'+digest_(operation+':'+group+':'+i);
   props.setProperty(key,JSON.stringify({group,names:names.slice(i,i+20),at:Date.now()}));
   parts.push(key);
  }
 }
 return {...summary,namesParts:parts};
}
function readAttendanceResultNames_(props,record){
 if(!record)return null;
 const {namesParts=[],...result}=record;
 for(const key of namesParts){
  const part=JSON.parse(props.getProperty(key)||'null');
  if(part&&attendanceResultGroups_.includes(part.group))result[part.group]=[...result[part.group],...part.names];
 }
 return result;
}
function maintainAttendanceLedger_(props){
 let bytes=0;
 const referenced=new Set();
 const names=[];
 for(const key of props.getKeys().filter(key=>/^ATTENDANCE_(PREVIEW|REMINDER|RESULT|NAMES)_/.test(key))){
  const value=props.getProperty(key);
  const record=JSON.parse(value||'null');
  if(key.startsWith('ATTENDANCE_NAMES_')){
   names.push({key,at:record?.at,size:unescape(encodeURIComponent(key+(value||''))).length});
   continue;
  }
  const pastResult=key.startsWith('ATTENDANCE_REMINDER_')&&attendanceResultExpired_(record);
  if(pastResult||key.startsWith('ATTENDANCE_PREVIEW_')&&(!record||record.expires<=Date.now())||
     key.startsWith('ATTENDANCE_RESULT_')&&record?.expires<=Date.now()){
   props.deleteProperty(key);continue;
  }
  for(const part of (record?.result||record)?.namesParts||[])referenced.add(part);
  bytes+=unescape(encodeURIComponent(key+(value||''))).length;
 }
 for(const {key,at,size} of names){
  if(!referenced.has(key)&&at+360000<=Date.now())props.deleteProperty(key);
  else bytes+=size;
 }
 // Leave ample space for sessions, push subscriptions and other Script Properties.
 if(bytes>96000)throw Error('配信台帳の容量に達しました。過去の配信結果は引き続き確認できます。');
}
function attendanceResultExpired_(record){
 if(!record||record.pending||record.unknownCount||record.unknown?.length)return false;
 const planEnd=Date.parse(record.planDate+'T23:59:59+09:00');
 return Math.max(Date.parse(record.at),Number.isFinite(planEnd)?planEnd:0)+30*86400000<=Date.now();
}
function attendanceResultKey_(planKey,operation){
 return 'ATTENDANCE_RESULT_'+digest_(planKey+':'+operation);
}
function writeAttendanceReminder_(props,key,record){
 const value=JSON.stringify(record);
 // Reserve space for the final summary and fail closed at the per-value quota.
 if(unescape(encodeURIComponent(value)).length>(record.pending?6500:8500))
  throw Error('配信台帳の保存上限に達しました。送信を中断しました。前回の配信結果を確認してください。');
 props.setProperty(key,value);
}
function attendanceReminderStatus_(record){
 if(!record)return null;
 const {attempts={},...result}=record;
 if(!result.pending)return result;
 const codes=Object.values(attempts);
 return {...result,interrupted:Date.now()-Date.parse(result.at)>=360000,
  acceptedDevices:codes.filter(code=>code>=200&&code<300).length,
  unknownDevices:codes.filter(code=>code===0).length,failedDevices:codes.filter(code=>code>=400).length};
}
function prepareAttendanceDevice_(req,token,target,key,attempts,checkpoint){
 const lock=LockService.getScriptLock();
 lock.waitLock(20000);
 try{
  if(attendancePaused_()||attendanceCompatibility_())return null;
  const db=readDb_();
  if(!attendanceCanManage_(authorize_(db,token)))throw Error('編集権限が必要です。');
  let plan;
  try{plan=attendanceReminderPlan_(db,req)}catch{return null}
  const current=db.members.find(member=>member.id===target.id&&member.active);
  if(!current)return null;
  const own=attendanceMemberRow_(db.attendance[plan.key]||{},current);
  const matches=attendanceReminderMatches_(db,current,plan,Date.now());
  if(!req.criteria.some(key=>matches[key]))return null;
  const props=PropertiesService.getScriptProperties();
  const device=JSON.parse(props.getProperty(key)||'null');
  if(device?.memberId!==current.id||device.epoch!==current.epoch||!pushAllowed_(current)||pushMode_()!=='members')return null;
  const attempt=digest_(current.id+':'+key);
  const code=attempts[attempt];
  if(code!==undefined&&code<500)return {attempt,code};
  const payload={kind:'attendance',id:digest_(req.operation+':'+current.id),
   type:req.type,detail:req.id,title:'出欠の回答をお願いします',
   body:pushEventLabel_(plan.item)+(takesAttendance_(plan)?'\n'+(plan.type==='event'?'公演':'稽古')+'：'+(own?.status||'未回答'):'')+
    (plan.meal.state==='planned'?'\n'+plan.meal.name+'：'+(own?.mealStatus||'未回答'):'')};
  attempts[attempt]=0;checkpoint();
  return {attempt,device,payload};
 }finally{lock.releaseLock()}
}
function sendAttendanceReminder_(req,token,initial,attempts,checkpoint){
 const props=PropertiesService.getScriptProperties();
 const result={target:initial.length,accepted:0,acceptedDevices:0,unregistered:[],failed:[],unknown:[],partial:[],skipped:0,skippedDevices:0,at:new Date().toISOString()};
 const registrations=new Map();
 for(const key of props.getKeys().filter(key=>key.startsWith('PUSH_SUB_'))){
  const id=JSON.parse(props.getProperty(key)||'null')?.memberId;
  if(!id)continue;
  if(!registrations.has(id))registrations.set(id,[]);
  registrations.get(id).push(key);
 }
 for(const target of initial){
  const keys=registrations.get(target.id)||[];
  if(!keys.length){result.unregistered.push(target.name);continue}
  let accepted=0,unknown=0,skipped=0;
  for(const key of keys){
   const ready=prepareAttendanceDevice_(req,token,target,key,attempts,checkpoint);
   if(!ready){skipped++;continue}
   let code=ready.code;
   if(ready.device){
    code=pushTryDelivery_(ready.device,ready.payload,900);
    attempts[ready.attempt]=code;checkpoint();
   }
   if(code>=200&&code<300)accepted++;
   else if(!code)unknown++;
  }
  result.skippedDevices+=skipped;
  if(skipped)result.skipped++;
  if(unknown)result.unknown.push(target.name);
  result.acceptedDevices+=accepted;
  if(accepted){result.accepted++;if(accepted<keys.length)result.partial.push(target.name)}
  else if(unknown+skipped<keys.length)result.failed.push(target.name);
 }
 return result;
}

function attendancePolicy_(db,plan){
 const policies=db.attendancePolicies;
 return policies&&Object.hasOwn(policies,plan.key)?policies[plan.key]:null;
}
function attendanceExcluded_(db,member,plan){
 const policy=attendancePolicy_(db,plan);
 return !member.active||Array.isArray(policy?.excludedMemberIds)&&policy.excludedMemberIds.includes(member.id);
}
function attendanceExplicitlyClosed_(db,plan){
 return plan.item.attendanceClosed===true||attendancePolicy_(db,plan)?.closed===true;
}
function attendanceGuidanceContext_(now){
 return {closed:attendancePaused_()||attendanceCompatibility_(),
  today:Utilities.formatDate(new Date(now),'Asia/Tokyo','yyyy-MM-dd')};
}
function attendanceGuidancePlanReason_(db,plan,now,context=attendanceGuidanceContext_(now)){
 if(context.closed||!attendanceEligible_(plan.item)||attendanceExplicitlyClosed_(db,plan))
  return 'closed';
 const policy=attendancePolicy_(db,plan);
 if(policy&&(typeof policy!=='object'||Array.isArray(policy)||
    Object.hasOwn(policy,'closed')&&typeof policy.closed!=='boolean'||
    Object.hasOwn(policy,'excludedMemberIds')&&(!Array.isArray(policy.excludedMemberIds)||policy.excludedMemberIds.some(id=>typeof id!=='string'))))
  return 'unknown';
 const {date,endTime}=plan.item;
 const {today}=context;
 const midnight=Date.parse(date+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||!Number.isFinite(midnight)||
    new Date(midnight).toISOString().slice(0,10)!==date||endTime&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime))
  return 'unknown';
 if(date<today||date===today&&endTime&&now>=Date.parse(date+'T'+endTime+'+09:00')||
    !takesAttendance_(plan)&&plan.meal.state!=='planned')return 'closed';
 return null;
}
function attendanceGuidance_(db,member,plan,now,context,includeTentative=false){
 if(attendanceExcluded_(db,member,plan))return {reason:'ineligible',fields:[]};
 const reason=attendanceGuidancePlanReason_(db,plan,now,context);
 if(reason)return {reason,fields:[]};
 const attendance=db.attendance;
 if(!attendance||typeof attendance!=='object'||Array.isArray(attendance))return {reason:'unknown',fields:[]};
 const rows=Object.hasOwn(attendance,plan.key)?attendance[plan.key]:{};
 if(!rows||typeof rows!=='object'||Array.isArray(rows))return {reason:'unknown',fields:[]};
 const imported=Object.entries(rows).filter(([key,row])=>key.startsWith('imported-')&&row?.stageName===member.name);
 const hasOwnRow=Object.hasOwn(rows,member.id);
 const own=hasOwnRow?rows[member.id]:imported[0]?.[1];
 const corrupt=(hasOwnRow||imported.length>0)&&(!own||typeof own!=='object'||Array.isArray(own));
 const ambiguous=!Object.hasOwn(rows,member.id)&&imported.length>0&&
  (imported.length>1||db.members.filter(person=>person.active&&person.name===member.name).length!==1);
 const fields=[];
 function add(kind,label,field){
  const value=own&&Object.hasOwn(own,field)?own[field]:'未回答';
  const state=ambiguous||corrupt?'unknown':value==='未回答'?'unanswered':
   includeTentative&&value==='未定'?'tentative':['出席','欠席','未定'].includes(value)?'answered':'unknown';
  fields.push({kind,label,state});
 }
 if(takesAttendance_(plan))add('practice',plan.type==='event'?'公演':'稽古','status');
 if(plan.meal.state==='planned')add('meal',plan.meal.name,'mealStatus');
 return {reason:fields.length?null:'closed',fields};
}
function attendanceOverview_(db,member,now){
 const context=attendanceGuidanceContext_(now);
 const lastDate=new Date(Date.parse(context.today+'T00:00:00Z')+14*86400000).toISOString().slice(0,10);
 const items=[],tentativeItems=[];
 let uncertain=false;
 for(const [type,collection] of [['rehearsal','rehearsals'],['event','events']]){
  const planned=db.shared[collection]?.items;
  if(planned&&!Array.isArray(planned)){uncertain=true;continue}
  for(const item of planned||[]){
   let result;
   try{
    checkId_(item.id);
    result=attendanceGuidance_(db,member,{item,type,key:type==='event'?'#event:'+item.id:item.id,meal:mealSetting_(item.meal)},now,context,true);
   }catch{uncertain=true;continue}
   if(result.reason==='unknown'||result.fields.some(field=>field.state==='unknown'))uncertain=true;
   if(item.date>lastDate)continue;
   const target=result.fields.some(field=>field.state==='unanswered')?items:
    result.fields.some(field=>field.state==='tentative')?tentativeItems:null;
   if(!target)continue;
   target.push({type,id:item.id,title:item.title||(type==='rehearsal'?'稽古':'公演'),date:item.date,time:typeof item.time==='string'?item.time:'',fields:result.fields});
  }
 }
 const bySchedule=(a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time)||a.id.localeCompare(b.id)||a.type.localeCompare(b.type);
 // Keep tentative-only plans out of the legacy list so earlier clients still render it correctly.
 return {asOf:now,items:items.sort(bySchedule),tentativeItems:tentativeItems.sort(bySchedule),uncertain};
}
