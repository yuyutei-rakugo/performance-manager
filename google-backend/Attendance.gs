const attendanceChoices_=['出席','欠席','未定','未回答'];
const mealStates_=['none','considering','planned','cancelled'];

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
 return {item,key:type==='event'?'#event:'+id:id,meal:mealSetting_(item.meal)};
}
function attendanceMemberRow_(rows,member){
 return rows[member.id]||Object.entries(rows).find(([key,row])=>key.startsWith('imported-')&&row.stageName===member.name)?.[1];
}
function attendanceReport_(db,actor,plan){
 const rows=db.attendance[plan.key]||{};
 const manage=attendanceCanManage_(actor);
 const active=db.members.filter(member=>member.active);
 const roster=plan.item.attendanceRoster&&plan.item.archivedAt?plan.item.attendanceRoster:active.map(member=>({id:member.id,name:member.name}));
 const people=roster.map(member=>{
  const row=attendanceMemberRow_(rows,member);
  return {id:member.id,name:member.name,status:row?.status||'未回答',mealStatus:row?.mealStatus||'未回答',
   comment:row?.comment||'',changes:(row?.changes||[]).map((change,index)=>({...change,id:change.id||member.id+':'+index+':'+change.at}))};
 });
 const own=attendanceMemberRow_(rows,actor);
 return {own:{status:own?.status||'未回答',mealStatus:own?.mealStatus||'未回答',comment:own?.comment||''},
  present:people.filter(row=>row.status==='出席').map(row=>row.name),
  mealPresent:plan.meal.state!=='planned'?[]:people.filter(row=>row.mealStatus==='出席').map(row=>row.name),
  ...(manage?{people}:{}), archived:!!plan.item.archivedAt, writable:attendanceEligible_(plan.item)};
}
function attendanceEligible_(item){
 return !item.archivedAt&&!item.cancelled&&!item.canceled&&item.status!=='中止';
}
function attendanceUpdate_(db,actor,req,plan){
 if(plan.item.archivedAt)throw Error('この予定は記録へ移動済みです。出欠は変更できません。');
 if(!attendanceEligible_(plan.item))throw Error('この予定の出欠は変更できません。');
 const proxy=req.memberId!==undefined&&req.memberId!==actor.id;
 if(proxy&&!attendanceCanManage_(actor))throw Error('編集権限が必要です。');
 const target=proxy?db.members.find(member=>member.active&&member.id===req.memberId):actor;
 if(!target)throw Error('対象の会員を確認してください。');
 const rows=db.attendance[plan.key]||{};
 const previous=attendanceMemberRow_(rows,target)||{};
 const row={...previous,stageName:target.name,status:previous.status||'未回答'};
 const at=new Date().toISOString();
 for(const field of ['status','mealStatus']){
  if(req[field]===undefined)continue;
  if(!attendanceChoices_.includes(req[field]))throw Error('出欠を確認してください。');
  if(field==='mealStatus'&&plan.meal.state!=='planned')throw Error('食事会の回答は受け付けていません。');
  const before=row[field]||'未回答';
  if(before!=='未回答'&&before!==req[field]){
   (row.changes||=[]).push({id:Utilities.getUuid(),field,before,after:req[field],at,proxy,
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
 return attendanceReport_(db,actor,plan);
}
function confirmAttendanceChanges_(db,actor,req,plan){
 if(!attendanceCanManage_(actor))throw Error('編集権限が必要です。');
 if(!Array.isArray(req.ids)||!req.ids.every(id=>typeof id==='string'))throw Error('確認対象を指定してください。');
 const ids=new Set(req.ids);
 const confirmedAt=new Date().toISOString();
 for(const [memberId,row] of Object.entries(db.attendance[plan.key]||{}))
  for(const [index,change] of (row.changes||[]).entries())if(!change.confirmed&&ids.has(change.id||memberId+':'+index+':'+change.at)){
   change.confirmed=true;change.confirmedBy=actor.id;change.confirmedAt=confirmedAt;
  }
 return attendanceReport_(db,actor,plan);
}
function prepareMealSettings_(db,collection,items,previous,actor){
 const prior=new Map((previous?.items||[]).map(item=>[item.id,item]));
 for(const item of items){
  const old=prior.get(item.id);
  if(item.meal===undefined&&old?.meal)item.meal=old.meal;
  if(item.meal!==undefined)item.meal=mealSetting_(item.meal);
  if(item.resetMeal!==undefined){
   if(item.resetMeal!==true||item.meal?.state!=='planned'||old?.meal?.state==='planned'||!old)
    throw Error('食事会の再開設定を確認してください。');
   const key=collection==='events'?'#event:'+item.id:item.id;
   for(const row of Object.values(db.attendance[key]||{})){
    if(row.mealStatus&&row.mealStatus!=='未回答'){
     (row.changes||=[]).push({id:Utilities.getUuid(),field:'mealStatus',before:row.mealStatus,after:'未回答',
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

function attendanceSharedDoc_(doc,collection,actor){
 if(!doc)return null;
 if(collection!=='history'&&collection!=='events'&&collection!=='rehearsals')return doc;
 return {...doc,items:doc.items.map(item=>{
  const {attendanceRoster,...publicItem}=item;
  if(collection!=='history'||attendanceCanManage_(actor))return publicItem;
  const {attendance,...record}=publicItem;
  if(attendance)record.attendance=Object.fromEntries(Object.entries(attendance).filter(([name,status])=>name===actor.name||status==='出席'));
  return record;
 })};
}

function attendanceReminderTargets_(db,plan,criteria){
 const rows=db.attendance[plan.key]||{};
 const active=db.members.filter(member=>member.active);
 const groups={
  unanswered:member=>(attendanceMemberRow_(rows,member)?.status||'未回答')==='未回答',
  undecided:member=>attendanceMemberRow_(rows,member)?.status==='未定',
  mealUnanswered:member=>plan.meal.state==='planned'&&
   (attendanceMemberRow_(rows,member)?.mealStatus||'未回答')==='未回答',
  mealUndecided:member=>plan.meal.state==='planned'&&attendanceMemberRow_(rows,member)?.mealStatus==='未定',
 };
 if(!Array.isArray(criteria)||!criteria.length||criteria.some(key=>!Object.hasOwn(groups,key)))throw Error('通知対象を選んでください。');
 const counts=Object.fromEntries(Object.entries(groups).map(([key,match])=>[key,active.filter(match).length]));
 const members=active.filter(member=>criteria.some(key=>groups[key](member)));
 return {counts,members};
}
function attendanceReminderPlan_(db,req){
 const plan=attendancePlan_(db,req.type,req.id);
 const today=Utilities.formatDate(new Date(),'Asia/Tokyo','yyyy-MM-dd');
 if(!attendanceEligible_(plan.item)||plan.item.date<today||
    (plan.item.date===today&&plan.item.endTime&&Date.now()>=Date.parse(today+'T'+plan.item.endTime+'+09:00')))
  throw Error('終了・中止した予定には送信できません。');
 return plan;
}
function sendAttendanceReminder_(req,token,initial,attempts,checkpoint){
 const props=PropertiesService.getScriptProperties();
 const result={target:initial.length,accepted:0,acceptedDevices:0,unregistered:[],failed:[],unknown:[],partial:[],skipped:0,at:new Date().toISOString()};
 for(const target of initial){
  const db=readDb_();const actor=authorize_(db,token);
  if(!attendanceCanManage_(actor))throw Error('編集権限が必要です。');
  let plan;
  try{plan=attendanceReminderPlan_(db,req)}catch{result.skipped++;continue}
  if(!attendanceReminderTargets_(db,plan,req.criteria).members.some(member=>member.id===target.id)){
   result.skipped++;continue;
  }
  const current=db.members.find(member=>member.active&&member.id===target.id);
  const devices=props.getKeys().filter(key=>key.startsWith('PUSH_SUB_'))
   .map(key=>[key,JSON.parse(props.getProperty(key)||'null')])
   .filter(([,row])=>row?.memberId===current.id&&row.epoch===current.epoch&&pushAllowed_(current)&&pushMode_()==='members');
  if(!devices.length){result.unregistered.push(target.name);continue}
  const {own}=attendanceReport_(db,target,plan);
  const payload={kind:'attendance',id:digest_(req.operation+':'+target.id),
   type:req.type,detail:req.id,title:'出欠の回答をお願いします',
   body:pushEventLabel_(plan.item)+'\n'+(req.type==='event'?'公演':'稽古')+'：'+own.status+
    (plan.meal.state==='planned'?'\n'+plan.meal.name+'：'+own.mealStatus:'')};
  let accepted=0,unknown=0;
  for(const [key,device] of devices){
   const attempt=digest_(target.id+':'+key);
   let code=attempts[attempt];
   if(code===undefined||code>=500){
    // Persist the uncertain outcome before making the request. An interrupted run
    // must not resend a request whose outcome can no longer be determined.
    attempts[attempt]=0;checkpoint();
    code=pushTryDelivery_(device,payload,900);
    attempts[attempt]=code;checkpoint();
   }
   if(code>=200&&code<300)accepted++;
   else if(!code)unknown++;
  }
  if(unknown)result.unknown.push(target.name);
  result.acceptedDevices+=accepted;
  if(accepted){result.accepted++;if(accepted<devices.length)result.partial.push(target.name)}
  else if(unknown<devices.length)result.failed.push(target.name);
 }
 return result;
}
