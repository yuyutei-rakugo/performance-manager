import {cloud} from './cloud.js?v=20261230-gather1';
let legacyRoster;
export function loadLegacyRoster({force=false}={}){
 if(force)legacyRoster=null;
 if(!legacyRoster){
  const request=fetch('./history-data.json?v=20261208-final-review').then(response=>{
   if(response.ok===false)throw Error('会員名を読み込めません。');
   return response.json();
  }).then(data=>{
   const names=data.localRoster??data.names;
   if(!Array.isArray(names)||!names.every(name=>typeof name==='string'))
    throw Error('会員名の形式を確認してください。');
   return names;
  }).catch(error=>{
   if(legacyRoster===request)legacyRoster=null;
   throw error;
  });
  legacyRoster=request;
 }
 return legacyRoster.then(names=>[...names]);
}
export const historyKey='yuitei.history.v1';
export const validRecord=r=>r&&typeof r.id==='string'&&typeof r.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&typeof r.kind==='string'&&typeof r.occasion==='string'&&typeof r.note==='string'&&r.pieces&&typeof r.pieces==='object'&&!Array.isArray(r.pieces)&&Object.values(r.pieces).every(v=>typeof v==='string');
export function readRecords(){const raw=JSON.parse(localStorage.getItem(historyKey)||'{"version":1,"items":[]}');if(raw.version!==1||!Array.isArray(raw.items)||!raw.items.every(validRecord))throw Error('保存済みの記録を読み込めません。上書きを停止しています。');return raw.items;}
export function mergedRecords(incoming,existing=[]){
 if(!Array.isArray(incoming)||!incoming.every(validRecord))throw Error('記録の形式を確認してください。');
 const map=new Map(existing.map(record=>[record.id,record]));
 incoming.forEach(record=>map.set(record.id,record));
 if(map.size>500)throw Error('追加記録は500件までです。');
 return [...map.values()];
}
export async function importRecords(incoming){
 if(!cloud.can('admin'))throw Error('管理者のみ操作できます。');
 const history=await cloud.readShared('history');
 const items=mergedRecords(incoming,history?.items||[]);
 await cloud.save('history',{items,dataManagement:true},history?.revision||0);
}
export function validPerformer(p){return p&&['name','stageName','piece'].every(k=>typeof p[k]==='string')&&p.stageName.trim()&&p.piece.trim()&&Number.isFinite(p.minutes)&&p.minutes>0&&p.minutes<=1440&&(p.type===undefined||['performance','break'].includes(p.type))&&(p.endTime===undefined||p.endTime===''||typeof p.endTime==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(p.endTime));}
export function timeline(start,people){if(!start)return people.map(p=>({...p,begin:'時間未定',end:p.endTime||'時間未定'}));let total=(Number(start.slice(0,2))*60+Number(start.slice(3)))*60;const label=seconds=>{const days=Math.floor(seconds/86400);seconds%=86400;const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60),secs=seconds%60;return (days?'翌'+(days>1?days:'')+'日 ':'')+String(hours).padStart(2,'0')+':'+String(minutes).padStart(2,'0')+(secs?':'+String(secs).padStart(2,'0'):'')};return people.map(p=>{const begin=label(total),previous=total;total+=Math.round((Number(p.minutes)||0)*60);if(p.endTime){total=Math.floor(previous/86400)*86400+(Number(p.endTime.slice(0,2))*60+Number(p.endTime.slice(3)))*60;if(total<previous)total+=86400;}return {...p,begin,end:label(total)}});}

export function rehearsalTitle(r){return ['その他','その他稽古'].includes(r.title)?'その他'+(r.otherContent?'：'+r.otherContent:''):r.title;}
export function formatDuration(seconds){
 if(!Number.isFinite(seconds))return '未入力';
 const total=Math.round(seconds);
 return Math.floor(total/60)+'分'+String(total%60).padStart(2,'0')+'秒';
}
const duration=seconds=>`（${formatDuration(seconds)}）`;
function memberName(name,names){const short=name.replace(/^結友亭[ 　]*/, '').trim();return names.includes(short)?short:name;}
export function isIntermission(name){
 return /^(仲入り|中入り|仲入|中入)$/.test(name.replace(/\s/g,'').replace(/^結友亭/,''));
}
export function toRecord(type,source,names=[],responses={}){
 const pieces=Object.create(null);
 const add=(name,piece,guest)=>{
  if(isIntermission(name))return;
  const n=guest?name:memberName(name,names);
  pieces[n]=[pieces[n],piece].filter(Boolean).join('／');
 };
 if(type==='event'){
  for(const p of source.performers){
   if(p.type!=='break')add(p.stageName,p.piece+duration(Number.isFinite(p.minutes)?p.minutes*60:null),p.guest);
  }
 }
 else{
  const practices=source.practices||[];
  practices.forEach(p=>add(p.stageName,p.piece+duration(p.durationSeconds),p.guest));
  for(const n of names)if(!isIntermission(n)&&responses[n]==='出席'&&!pieces[n])pieces[n]='○';
 }

 return {id:`transferred:${type}:${source.id}`,date:source.date,kind:type==='event'?(source.kind||'その他公演'):(source.title==='師匠稽古'?'師匠稽古':source.title==='自主稽古'?'自主稽古':source.title==='通常稽古'?'通常稽古':'その他'),occasion:type==='event'?source.title:rehearsalTitle(source),pieces,note:[`会場：${source.venue}`,`開始：${source.time||'時間未定'}`,source.memo||source.notes||''].filter(Boolean).join('\n'),sourceType:type,sourceId:source.id,sourceData:structuredClone(source),attendance:type==='rehearsal'?structuredClone(responses):{},transferredAt:new Date().toISOString()};
}

export function draftTask(label){return {label,done:false,excluded:false,assignees:[],dueDate:''}}

export function duplicateSchedule(type,source){
 const copy={title:source.title,date:'',time:source.time||'',venue:source.venue};
 if(type==='event')Object.assign(copy,{kind:source.kind||'その他公演',memo:source.memo||'',performers:[],checklist:(source.checklist||[]).map(task=>draftTask(task.label))});
 else Object.assign(copy,{otherContent:source.otherContent||'',notes:source.notes||'',practices:[]});
 return copy;
}
export function eventAfterparty(source){
 const meal=source.meal;
 if(meal?.state!=='planned')return null;
 const name=String(meal.name||'').trim().replace(/\s+/g,' ')||'打ち上げ';
 const raw=String(meal.details||'');
 const urls=raw.match(/https?:\/\/[^\s<>"']+/gi)||[];
 const details=raw.replace(/https?:\/\/[^\s<>"']+/gi,'').replace(/\s+/g,' ').trim();
 return {name,details,urls};
}
export function scheduleTimes(type,item){
 const time=item.time||'時間未定';
 return item.gatherTime?'集合 '+item.gatherTime+'　'+(type==='event'?'開演 ':'開始 ')+time:time;
}
export function scheduleInvite(type,source){
 const url=new URL(type==='event'?'./':'rehearsals.html?v=20261230-gather1',location.href);
 url.search='';url.hash='';url.searchParams.set('detail',source.id);
 const day=/^\d{4}-\d{2}-\d{2}$/.test(source.date)?new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'long',day:'numeric',weekday:'short'}).format(new Date(source.date+'T12:00:00+09:00')):source.date;
 const party=type==='event'?eventAfterparty(source):null;
 const extra=party?[
  party.details?party.name+'は'+party.details+'です。':party.name+'があります。',
  ...(party.urls.length?['混むので、先に注文します。下のメニューから選んで、注文リストをコピーしてここへ送ってください。',...party.urls]:[])
 ]:[];
 return ['【結友亭 '+(type==='event'?'公演':'稽古')+'のご案内】',type==='event'?source.title:rehearsalTitle(source),'日時：'+day+' '+scheduleTimes(type,source),'場所：'+source.venue,type==='rehearsal'?'出欠は「帳面」からお願いします。':'詳しくは「帳面」でご確認ください。',url.href,...extra].filter(Boolean).join('\n');
}
export async function copyScheduleInvite(type,source,report){
 const text=scheduleInvite(type,source);
 try{if(!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(text);report('案内文をコピーしました。LINEに貼り付けて送ってください。')}
 catch{
  const prompt=document.createElement('dialog');prompt.className='compact-confirm';prompt.innerHTML='<div class="dialog-body"><h2>LINE案内文</h2><p>案内文を長押し、または全選択してコピーしてください。</p><textarea aria-label="LINE案内文" rows="10" readonly></textarea><button type="button">閉じる</button></div>';
  prompt.querySelector('textarea').value=text;prompt.querySelector('button').onclick=()=>prompt.close();prompt.addEventListener('close',()=>prompt.remove(),{once:true});document.body.append(prompt);prompt.showModal();prompt.querySelector('textarea').select();
 }
}

// Small, optional schedule metadata; older schedules remain valid.
export function scheduleChange(previous,next,now=new Date()){
 if(!previous)return next.scheduleChange;
 const fields=[];
 if(previous.title!==next.title)fields.push('名称');
 if(previous.date!==next.date||previous.time!==next.time)fields.push('日時');
 if(previous.venue!==next.venue)fields.push('会場');
 return fields.length?{at:now.toISOString(),fields}:previous.scheduleChange;
}
export function scheduleChangeBadge(row,escape,now=Date.now()){
 const change=row.scheduleChange,age=now-Date.parse(change?.at);
 if(!change||!Array.isArray(change.fields)||!change.fields.length||!Number.isFinite(age)||age<0||age>7*86400000)return '';
 const fields=change.fields.filter(v=>['名称','日時','会場'].includes(v));
 if(!fields.length)return '';
 const date=new Date(change.at).toLocaleDateString('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric'});
 return '<span class="schedule-change">変更あり：'+escape(fields.join('・'))+'（'+escape(date)+'）</span>';
}
export function preparationTemplates(rows){
 const names=new Map();
 for(const row of rows){
  const value=row.preparationTemplate;
  if(!value||typeof value.name!=='string'||!value.name.trim()||value.name.length>80||!Array.isArray(value.labels)||!value.labels.length||value.labels.length>200||!value.labels.every(v=>typeof v==='string'&&v.trim()&&v.length<=500)||!Number.isFinite(Date.parse(value.updatedAt)))continue;
  if(!names.has(value.name)||Date.parse(names.get(value.name).updatedAt)<Date.parse(value.updatedAt))names.set(value.name,value);
 }
 return [...names.values()].sort((a,b)=>a.name.localeCompare(b.name,'ja'));
}
