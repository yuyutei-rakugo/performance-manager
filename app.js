import {mountAttendanceLink} from './attendance-link.js?v=20270103-notebook';
import {attendanceEdits,attendanceLinkForm,attendanceSlot,mountMealEditor,mealFormValues} from './meal-attendance.js?v=20270108-mobile';
import {escapeHtml as esc} from './ui-text.js?v=20270103-notebook';
import {performanceCountdown,japanDay} from './performance-countdown.js?v=20270103-notebook';
import {startEditor,finishEditor,hasEditorDraft,leaveEditor,guardEditor,editorState,saveRecovery,recoveryScope,recoveredEditState} from './editor-dialog.js?v=20270103-notebook';
import {performerPicker,updatePerformerPickers,readPerformer,showPerformerRoster} from './performer-picker.js?v=20270103-notebook';
import {readCategories,saveCategories,validCategories,categoryOptions,mountCategories,mountCategoryAdder} from './categories.js?v=20270103-notebook';
import {mountScheduleImport} from './schedule-import.js?v=20270103-notebook';
import {scheduleTimes,loadLegacyRoster,scheduleChange,scheduleChangeBadge,preparationTemplates,draftTask,duplicateSchedule,copyScheduleInvite,eventAfterparty,validPerformer,timeline,formatDuration,toRecord,readRecords,importRecords,mergedRecords} from './record-transfer.js?v=20270103-notebook';
import {cloud,startCloud,mountAccount} from './cloud.js?v=20270103-notebook';
'use strict';

const key = 'yuitei.events.v1';
const tasks = ['会場を予約する', '開催日時を確定する', '出演者に連絡する', '演目を確認する', '出演順を決める', '持ち時間を確認する', 'チラシを作る', '公演を告知する', '予約を確認する', '番組表を作る', '高座と座布団を準備する', '音響を確認する', '受付担当を決める', '当日の進行を共有する', '搬入・撤収の手順を確認する'];
const $ = id => document.getElementById(id);
const eventDialog = $('event-dialog');
const clone = value => JSON.parse(JSON.stringify(value));
const localDate = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part, i) => String(part).padStart(i ? 2 : 4, '0')).join('-');
const today = () => localDate(new Date());
const dateLabel = value => new Intl.DateTimeFormat('ja-JP', {year:'numeric',month:'long',day:'numeric',weekday:'short'}).format(new Date(value + 'T00:00:00'));
const newTasks = () => tasks.map(draftTask);
let cloudLoadError='';
let memberNames=[],cloudRevision=0,cloudLoaded=false,stopCloud,cloudIdentity='',saving=false;

const editable=()=>cloud.can('edit')&&cloudLoaded;
function assigneeNames(assigned){
  const roster=cloud.state.configured&&cloud.state.provider==='apps-script'?performerNames:memberNames;
  return [...new Set([...roster,...assigned])];
}
function assigneePicker(item){
  const assigned=item.assignees||[];
  const options=assigneeNames(assigned).map(name=>
    `<label><input type="checkbox" data-owner value="${esc(name)}" ${assigned.includes(name)?'checked':''}>${esc(name)}</label>`).join('');
  return `<fieldset class="assignee-picker"><legend>担当者（任意・複数選択可）</legend><div class="assignee-options">${options}</div></fieldset>`;
}
function progress(event){
 const applicable=event.checklist.filter(item=>!item.excluded);
 return {done:applicable.filter(item=>item.done).length,total:applicable.length,excluded:event.checklist.length-applicable.length};
}

function copiedTasks() {
  const edited=events.filter(event=>typeof event.checklistUpdatedAt==='string');
  const latest=[...(edited.length?edited:events)].sort((a,b)=>(b.checklistUpdatedAt||b.date+'T'+b.time).localeCompare(a.checklistUpdatedAt||a.date+'T'+a.time))[0];
  return latest?latest.checklist.map(item=>draftTask(item.label)):newTasks();
}

function samples() {
  const sample = (offset, title, time, venue, done) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return {id:'sample-' + offset,title,date:localDate(date),time,venue,memo:'試作用のサンプル公演です。',performers:[{name:'',stageName:'結友亭 こはる',piece:'寿限無',minutes:15}],checklist:newTasks().map((item,i) => ({...item,done:i < done}))};
  };
  return [
    sample(4,'結友亭 定例寄席','14:00','結友会館 和室',9),
    sample(18,'まちかど落語会','13:30','中央公民館 ホール',4),
    sample(42,'結友亭 お楽しみ寄席','15:00','市民文化センター',0)
  ];
}

const isText = value => typeof value === 'string';
function validEvent(event) {
  if (!event || !['id','title','date','time','venue','memo'].every(field => isText(event[field]))) return false;
  if (!event.id.trim() || !event.title.trim() || !event.venue.trim()) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date) || localDate(new Date(event.date + 'T00:00:00')) !== event.date || (event.time!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(event.time))) return false;
  return Array.isArray(event.performers) && event.performers.length<=200 && event.performers.every(validPerformer)
    && Array.isArray(event.checklist) && event.checklist.length > 0 && event.checklist.length <= 200 && event.checklist.every(item => item && isText(item.label) && item.label.trim() && typeof item.done === 'boolean' && (item.excluded===undefined||typeof item.excluded==='boolean'&&!(item.excluded&&item.done)) && (item.dueDate===undefined||item.dueDate===''||(isText(item.dueDate)&&/^\d{4}-\d{2}-\d{2}$/.test(item.dueDate)&&localDate(new Date(item.dueDate+'T00:00:00'))===item.dueDate)) && (item.assignees === undefined || (Array.isArray(item.assignees)&&item.assignees.every(isText))));
}

let events = [];
let noticeTimer;
let storageReadable = true;

function canViewFlyers(){
  return cloud.state.provider==='apps-script'&&!!cloud.state.role;
}
async function openFlyerVenues(event,add=false,restoreMap=false,cardActions=null){
  const actions=cardActions||eventDialog.querySelector('.event-flyer-actions');
  if(actions.hasAttribute('aria-busy'))return;
  actions.setAttribute('aria-busy','true');
  const status=document.createElement('p');
  status.setAttribute('role','status');
  status.textContent='掲示先を読み込んでいます…';
  actions.after(status);
  try{
    const flyers=await import('./flyer-venues.js?v=20270103-notebook');
    status.remove();
    if(actions.isConnected&&(cardActions||eventDialog.open)&&canViewFlyers()&&(!add||cloud.can('editing')))flyers.openFlyerVenues(event,add,restoreMap);
  }catch{
    window.notebookUpdate?.check();
    status.textContent=navigator.onLine?'掲示先を読み込めませんでした。':'通信が切れています。接続後に再試行してください。';
    const reload=document.createElement('button');
    reload.type='button';reload.className='primary version-action';reload.textContent='新しい版に開き直す';
    reload.onclick=()=>window.notebookUpdate.reopen();
    status.append(reload);
  }finally{
    actions.removeAttribute('aria-busy');
  }
}

function notify(message) {
  const notice = $('notice');
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 4500);
}
async function save(next, expectedRevision=cloudRevision,report=notify,dataManagement=false) {
  if(saving)return false;
  if(cloud.state.configured){
    if(!editable()){report('会員ログインと編集権限、共通データの読み込みが必要です。');return false}
    saving=true;
    let savedRevision;
    try{savedRevision=await cloud.save('events',{items:next,dataManagement},expectedRevision)}
    catch(e){report(e.message);return false}
    finally{saving=false}
    if(cloudRevision<=savedRevision){events=next;cloudRevision=savedRevision;renderSavedList()}
    return true;
  }
  report('共通保存に接続できないため保存できません。');return false;
}

function renderSavedList(){
 try{render()}
 catch{notify('保存しました。一覧を更新できませんでした。再読み込みして確認してください。')}
}

function sortedEvents(list) {
  const filter=document.getElementById('event-kind-filter'),order=document.getElementById('event-sort');list=list.filter(e=>!filter?.value||(e.kind||'その他公演')===filter.value);if(order?.value==='kind'){const kinds=readCategories(events.map(e=>e.kind));return [...list].sort((a,b)=>kinds.indexOf(a.kind||'その他公演')-kinds.indexOf(b.kind||'その他公演')||(a.date+a.time).localeCompare(b.date+b.time))}
  return [...list].sort((a,b) => (a.date + a.time).localeCompare(b.date + b.time));
}
function progressMarkup(event) {
  const {done,total}=progress(event);
  const label=total?done+'／'+total+'件 完了':'対象作業なし';
  return `<div class="progress"><div class="progress-label"><span>${label}</span></div>${total?`<progress aria-label="準備進捗" value="${done}" max="${total}"></progress>`:''}</div>`;
}
let nextEventId, countdownTimer, featuredMarkup;
function card(event,featured=false,countdownText='') {
  const [,mon,day]=event.date.split('-');
  const flyerButton=canViewFlyers()
    ? `<button type="button" class="secondary" data-card-flyers="${esc(event.id)}">チラシ配布・掲示</button>`
    : '';
  const party=eventAfterparty(event);
  return `<article data-plan-id="${esc(event.id)}" class="event-card${featured?' featured-performance':''}"><div class="date-badge" role="img" aria-label="${esc(event.date)}"><small>${Number(mon)}月</small><strong>${Number(day)}</strong></div><div>${featured?`<div class="next-event-heading"><h2 class="next-event-label">次回の公演</h2><span class="performance-countdown" role="status">${esc(countdownText)}</span></div>`:''}<h3>${esc(event.title)}</h3>${scheduleChangeBadge(event,esc)}<div class="meta"><span>${featured?esc(dateLabel(event.date)):new Intl.DateTimeFormat('ja-JP',{weekday:'long'}).format(new Date(event.date+'T00:00:00'))}${event.gatherTime?'</span><span>':' '}${esc(scheduleTimes('event',event))}</span><span>会場：${esc(event.venue)}</span></div></div>${(party||event.eventAttendance)&&cloud.state.mealAttendance?attendanceSlot('event',event):''}<div class="event-actions">${editable()?`<button class="secondary" data-card-edit="${esc(event.id)}">公演を編集</button>`:''}<button class="secondary" data-event="${esc(event.id)}">番組表・準備を見る</button>${flyerButton}</div>${progressMarkup(event)}</article>`;
}
const updateAttendanceLink=mountAttendanceLink('event',{
 state:()=>cloud.state,items:()=>events,loaded:()=>cloudLoaded,failed:()=>cloudLoadError,
 title:item=>item.title,createForm:item=>attendanceLinkForm('event',item),
 keepPage:()=>attendanceEdits()!=='clean'||hasEditorDraft(eventDialog),
});
let requestedEvent=new URLSearchParams(location.search).get('detail');
const entryUrl=new URL(location.href);
const restoreFlyers=entryUrl.searchParams.get('flyers');
if(entryUrl.searchParams.has('_refresh')){
  entryUrl.searchParams.delete('_refresh');
  entryUrl.searchParams.delete('flyers');
  if(restoreFlyers)entryUrl.searchParams.delete('detail');
  history.replaceState(history.state,'',entryUrl);
}
function render() {
  updateAttendanceLink();
  if(requestedEvent&&cloud.state.ready!==false&&(!cloud.state.configured||cloudLoaded)){
    const id=requestedEvent;requestedEvent='';
    if(events.some(item=>item.id===id&&!item.archivedAt))queueMicrotask(()=>{
      renderDetails(id);
      if(restoreFlyers&&eventDialog.querySelector('[data-flyers]')){
        openFlyerVenues(events.find(item=>item.id===id),false,restoreFlyers==='map');
      }
    });
    else notify('指定の公演予定は見つかりませんでした。');
  }
  eventRecovery.render();
  $('new-event').hidden=!editable();
  const filter=document.getElementById('event-kind-filter');if(filter){const value=filter.value;filter.innerHTML='<option value="">全区分</option>'+categoryOptions(value,events.map(e=>e.kind));filter.value=value;}
  const {event:next,text,updateAt}=performanceCountdown(events);
  nextEventId=next?.id;
  const featured=$('next-performance');
  if(featured){
   featured.hidden=!next||(cloud.state.configured&&(!cloudLoaded||!cloud.state.role));
   const markup=featured.hidden?'':card(next,true,text);
   // Keep the shared attendance element connected during unchanged schedule polls.
   if(markup!==featuredMarkup){featuredMarkup=markup;featured.innerHTML=markup}
  }
  const tasksPanel=$('my-tasks');
  if(tasksPanel){
   const buttons=[];
   for(const plan of events){
    if(!cloud.state.role||plan.archivedAt||plan.date<japanDay(Date.now()))continue;
    const tasks=plan.checklist.filter(t=>!t.done&&!t.excluded&&t.assignees?.includes(cloud.state.stageName));
    if(!tasks.length)continue;
    const button=document.createElement('button');
    button.className='secondary';
    button.textContent=plan.title+'　'+tasks.map(t=>t.label).join('、');
    button.onclick=()=>{
     const find=()=>[...document.querySelectorAll('[data-plan-id]')].find(card=>card.dataset.planId===plan.id);
     if(!find()&&filter){filter.value='';render()}
     find()?.scrollIntoView({block:'center'});
    };
    buttons.push(button);
   }
   tasksPanel.hidden=!buttons.length;
   tasksPanel.replaceChildren('あなたの担当の作業',...buttons);
  }
  scheduleCountdownUpdate(updateAt);
  const warning=cloudLoaded&&cloudLoadError?'<p class="sync-warning" role="status">更新できませんでした。前回取得した公演予定を表示しています。</p>':'';
  $('schedule').innerHTML = !cloud.state.configured&&cloud.state.ready?'<p class="empty">共通保存に接続できないため保存できません。</p>':cloud.state.configured&&!cloudLoaded ? '<p class="empty">'+(cloud.state.role?esc(cloudLoadError||'公演予定を読み込んでいます。'):'公演予定を見るには会員ログインしてください。端末内のデータは保持しています。')+'</p>' : sortedEvents(events.filter(e=>!e.archivedAt&&e.id!==nextEventId)).map(e=>card(e)).join('') || (nextEventId?'<p class="empty">このほかの公演予定はありません。</p>':'<p class="empty">公演がありません。</p>');

  if(warning)$('schedule').insertAdjacentHTML('afterbegin',warning);
}
function scheduleCountdownUpdate(updateAt) {
  clearTimeout(countdownTimer);
  countdownTimer=setTimeout(refreshCountdown,Math.max(0,updateAt-Date.now()));
}
function refreshCountdown() {
  const {event,text,updateAt}=performanceCountdown(events);
  if(event?.id!==nextEventId){render();return}
  const message=$('next-performance')?.querySelector('.performance-countdown');
  if(message&&message.textContent!==text)message.textContent=text;
  const tasksPanel=$('my-tasks');
  if(tasksPanel){
   const buttons=[];
   for(const plan of events){
    if(!cloud.state.role||plan.archivedAt||plan.date<japanDay(Date.now()))continue;
    const tasks=plan.checklist.filter(t=>!t.done&&!t.excluded&&t.assignees?.includes(cloud.state.stageName));
    if(!tasks.length)continue;
    const button=document.createElement('button');
    button.className='secondary';
    button.textContent=plan.title+'　'+tasks.map(t=>t.label).join('、');
    button.onclick=()=>{
     const find=()=>[...document.querySelectorAll('[data-plan-id]')].find(card=>card.dataset.planId===plan.id);
     if(!find()&&filter){filter.value='';render()}
     find()?.scrollIntoView({block:'center'});
    };
    buttons.push(button);
   }
   tasksPanel.hidden=!buttons.length;
   tasksPanel.replaceChildren('あなたの担当の作業',...buttons);
  }
  scheduleCountdownUpdate(updateAt);
}
window.addEventListener('pageshow',refreshCountdown);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCountdown()});
function showEvent() {
  if (!eventDialog.open) eventDialog.showModal();
  eventDialog.scrollTop = 0;
}
// Keep the live dialog and its scroll position intact while the print document
// is laid out in normal flow, outside the browser's modal top layer.
function printProgram(event){
  document.getElementById('program-sheet')?.remove();
  const sheet=document.createElement('article');
  sheet.id='program-sheet';
  const title=document.createElement('h1');
  title.textContent=event.title;
  const info=document.createElement('p');
  info.textContent=dateLabel(event.date)+' '+(event.time||'時間未定')+'　会場　'+event.venue;
  const table=$('event-program').querySelector('table').cloneNode(true);
  table.removeAttribute('class');
  table.querySelectorAll('.program-mobile-label').forEach(label=>label.remove());
  sheet.append(title,info,table);
  document.body.append(sheet);
  // Measure at the A4 content width, even on a narrow screen.
  const height=sheet.getBoundingClientRect().height;
  if(height)sheet.style.zoom=Math.min(1,268*96/25.4/height);
  document.body.classList.add('print-program');
  const cleanup=()=>{
    sheet.remove();
    document.body.classList.remove('print-program');
    window.removeEventListener('afterprint',cleanup);
    window.removeEventListener('focus',cleanup);
  };
  window.addEventListener('afterprint',cleanup);
  window.addEventListener('focus',cleanup);
  try{window.print()}catch(error){cleanup();throw error}
}

function taskAction(item,index,event){
  if(!cloud.state.eventTools||event.archivedAt||item.excluded)return '';
  const own=item.assignees?.includes(cloud.state.stageName);
  if(!own&&!editable())return '';
  return `<button type="button" class="secondary" data-own-task="${index}" ${own?'':'data-managed-task'}>${item.done?'未完了に戻す':'完了にする'}</button><span role="status" class="task-feedback"></span>`;
}

document.addEventListener('click',e=>{
  const button=e.target.closest('[data-card-flyers]');
  if(!button||!canViewFlyers())return;
  const item=events.find(row=>row.id===button.dataset.cardFlyers&&!row.archivedAt);
  if(item)openFlyerVenues(item,false,false,button.closest('.event-actions'));
});

let cardEditor=false;
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-card-edit],[data-card-party]');
  if(!button||!editable())return;
  const item=events.find(row=>row.id===(button.dataset.cardEdit||button.dataset.cardParty)&&!row.archivedAt);
  if(!item)return;
  renderForm(item);
  cardEditor=true;
  if(button.hasAttribute('data-card-party'))focusParty();
});
function focusParty(){
  const details=$('event-form').elements.mealDetails;
  details.focus({preventScroll:true});
  details.scrollIntoView({block:'center'});
}
function renderDetails(id,message='',toolsOnly=false) {
  const event = events.find(item => item.id === id);
  if (!event) {eventDialog.close();return}
  toolsOnly=toolsOnly||(eventDialog.open&&eventDialog.dataset.eventId===id&&eventDialog.dataset.toolsOnly==='true');
  eventDialog.dataset.toolsOnly=String(toolsOnly);
  eventDialog.dataset.eventId=id;
  const day=japanDay(Date.now()),isToday=event.date===day;
  const detailRevision=cloudRevision;
  const rows=event.performers.some(p=>p.type!=='break'&&p.stageName?.trim())?timeline(event.time,event.performers):[];
  const program=rows.length?`<div class="program-scroll event-program-layout"><table class="program-table event-program-table" role="table" aria-label="出演順・演目"><colgroup><col class="program-order"><col class="program-performer"><col><col class="program-duration"><col class="program-end"></colgroup><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">順</th><th scope="col" role="columnheader">演者・仲入り</th><th scope="col" role="columnheader">ネタ・演し物</th><th scope="col" role="columnheader" class="duration-value">持ち<wbr>時間</th><th scope="col" role="columnheader">終了<wbr>予定</th></tr></thead><tbody role="rowgroup">${rows.map((p,i)=>`<tr role="row"><td role="cell">${i+1}</td><td role="cell">${esc(p.type==='break'?'仲入り':p.stageName)}</td><td role="cell">${esc(p.piece)}</td><td role="cell" class="duration-value"><span class="program-mobile-label" aria-hidden="true">持ち時間</span><span>${formatDuration(Number.isFinite(p.minutes)?p.minutes*60:null).replace('分','分<wbr>')}</span></td><td role="cell"><span class="program-mobile-label" aria-hidden="true">終了予定</span><span>${p.end}</span></td></tr>`).join('')}</tbody></table></div>`:'';

  const programBlock=rows.length?`<section class="block" id="event-program"><h3>出演順・演目</h3>${program}${rows.length?'<button type="button" class="secondary" id="print-program">番組表を印刷</button>':''}</section>`:'';
  const showAudience=editable()&&event.date<=day&&!event.archivedAt;
  const transfer=showAudience&&!isToday&&cloud.state.provider==='apps-script';
  eventDialog.innerHTML = `<div class="dialog-body"><div class="dialog-head"><h2 id="event-heading">${esc(event.title)}</h2><button type="button" data-close="event-dialog" aria-label="閉じる">×</button></div>
    ${scheduleChangeBadge(event,esc)}<p class="${isToday?'show-today':''}">${isToday?'<strong>本日開催</strong> ':''}${dateLabel(event.date)} ${esc(event.time||'時間未定')}<br>会場：${esc(event.venue)}<br>区分　${esc(event.kind||'その他公演')}</p>
    ${isToday?programBlock:''}
    ${!toolsOnly&&cloud.state.mealAttendance&&(event.eventAttendance||event.meal?.state==='planned')?attendanceSlot('event',event):''}
    ${canViewFlyers()?'<div class="event-flyer-actions"><button type="button" class="primary" data-flyers>チラシ配布・掲示</button><button type="button" class="secondary" data-add-flyer>掲示先を追加</button></div>':''}
    <div class="event-small-actions">${editable()?'<button class="secondary" data-edit>編集する</button><button type="button" class="secondary" data-duplicate>予定を複製</button><button type="button" class="secondary" data-copy-invite>LINE案内文をコピー</button>':''}</div><p class="save-feedback" role="status">${esc(message)}</p>
    ${isToday?'':programBlock}
    <section class="block"><h3>準備チェックリスト</h3>${progressMarkup(event)}${event.checklist.map((item,index) => `<div class="check-row task-summary ${item.excluded?'is-excluded':item.done?'is-complete':'is-pending'}"><span class="task-status">${item.excluded?'対象外':item.done?'✓ 完了':'未完了'}</span><strong>${esc(item.label)}</strong><small>担当：${esc((item.assignees||[]).join('・')||'未設定')} ／ 完了予定：${esc(item.dueDate||'未設定')}</small>${taskAction(item,index,event)}</div>`).join('')}</section>
    ${showAudience?`<form class="block" id="audience-form"><h3>来場者の記録</h3><label>来場者数（人）<input type="number" name="count" min="0" step="1" max="9007199254740991" value="${esc(event.audienceCount??'')}"></label><label>一言メモ<input name="note" maxlength="300" placeholder="天候・反響など" value="${esc(event.audienceNote)}"></label>${transfer?'<button class="primary" id="transfer-event">終了して記録へ移す</button><p class="muted">来場者数とメモも保存します。元データは転記済みの一覧に残ります。</p>':'<button class="secondary">記録を保存</button>'}<p role="status"></p></form>`:''}
    ${event.memo?.trim()?`<section class="block"><h3>メモ</h3><p class="memo">${esc(event.memo)}</p></section>`:''}</div>`;
  const current=()=>eventDialog.open&&eventDialog.dataset.eventId===id&&!$('event-form');
  for(const button of eventDialog.querySelectorAll('[data-own-task]'))button.onclick=async()=>{
   const index=Number(button.dataset.ownTask),done=!event.checklist[index].done;
   if(button.hasAttribute('data-managed-task')&&!cloud.can('editing'))return;
   const feedback=button.nextElementSibling;
   const taskScroll=eventDialog.scrollTop;
   feedback.textContent='保存中…';
   button.disabled=true;
   try{
    const result=await cloud.push('eventTask',{id,index,done,revision:detailRevision});
    if(cloudRevision===detailRevision&&events.includes(event)){
     event.checklist[index].done=done;cloudRevision=result.revision;render();
     if(current()&&!$('audience-form')?.dataset.dirty)renderDetails(id,'準備項目を保存しました。');
    }
    // The shared subscription can redraw the detail before push resolves.
    if(current()&&cloudRevision===result.revision)eventDialog.scrollTop=taskScroll;
   }catch(error){
    button.disabled=false;
    if(button.isConnected)feedback.textContent='保存できませんでした。'+error.message;
   }
  };
  const audience=$('audience-form');
  if($('print-program'))$('print-program').onclick=()=>printProgram(event);
  if(audience){
   if(isToday){
    const plus=document.createElement('button');
    plus.type='button';plus.className='secondary';plus.dataset.plus='';plus.textContent='来場者 ＋1';
    plus.onclick=()=>{audience.elements.count.stepUp();audience.dataset.dirty='true'};
    audience.elements.count.parentElement.after(plus);
    (eventDialog.querySelector('#event-program')||eventDialog.querySelector('.show-today')).after(audience);
   }
   audience.oninput=()=>audience.dataset.dirty='true';
   audience.onsubmit=async e=>{
    e.preventDefault();
    if(!editable()||audience.inert||!audience.reportValidity())return;
    if(transfer&&!confirm('終了した公演を記録へ移しますか？'))return;
    const count=audience.elements.count.value===''?null:Number(audience.elements.count.value);
    const note=audience.elements.note.value.trim();
    const feedback=audience.querySelector('[role=status]');
    audience.inert=true;
    feedback.textContent='保存中…';
    try{
     const latest=events.find(item=>item.id===id);
     if(!latest||latest.archivedAt||latest.date!==event.date)throw Error('公演日または転記状況が変わりました。公演を確認してください。');
     const revision=cloudRevision;
     const updated=await mergeFields(event,{audienceCount:count??undefined,audienceNote:note},latest,
      {audienceCount:'来場者数',audienceNote:'一言メモ'});
     if(!transfer){
      const ok=await save(events.map(item=>item.id===id?updated:item),revision,error=>feedback.textContent=error);
      if(ok&&current())renderDetails(id,'公演後の記録を保存しました。');
      return;
     }
     const [history,roster]=await Promise.all([cloud.readShared('history'),cloud.roster({force:true})]);
     const record=toRecord('event',updated,roster.map(m=>m.name));
     await cloud.archivePast({transfers:[{type:'event',id,record,audience:{count:updated.audienceCount??null,note:updated.audienceNote||''}}],
      revisions:{events:revision,history:history?.revision||0}});
     if(current()){
      eventDialog.dataset.eventId='';
      eventDialog.innerHTML='<div class="dialog-body"><h2 id="event-heading">公演を記録へ移しました。</h2><a class="primary" href="history.html?v=20270103-notebook&record='+encodeURIComponent(record.id)+'">移した記録を見る</a><button data-close="event-dialog">閉じる</button></div>';
     }else notify('公演を記録へ移しました。');
    }catch(error){feedback.textContent=error.message}
    finally{audience.inert=false}
   };
  }
  const attendance=eventDialog.querySelector('notebook-attendance');
  if(attendance&&editable()&&!event.archivedAt){
    attendance.dataset.canEditMeal='true';
    attendance.addEventListener('click',e=>{
      if(!e.target.closest('[data-edit-meal]')||!editable())return;
      renderForm(events.find(item=>item.id===id));
      focusParty();
    });
  }
  eventDialog.querySelector('[data-edit]')?.addEventListener('click',()=>renderForm(events.find(item=>item.id===id)));
  eventDialog.querySelector('[data-add-flyer]')?.addEventListener('click',()=>cloud.can('editing')&&openFlyerVenues(event,true));
  eventDialog.querySelector('[data-flyers]')?.addEventListener('click',()=>openFlyerVenues(event));
  eventDialog.querySelector('[data-copy-invite]')?.addEventListener('click',()=>copyScheduleInvite('event',event,notify));
  eventDialog.querySelector('[data-duplicate]')?.addEventListener('click',()=>{const value=duplicateSchedule('event',event);renderForm(null,{value,duplicated:true});notify('日時を確認して保存してください。演目と出欠は引き継ぎません。')});
  showEvent();
}

async function deleteEvent(id) {
  if (!editable()) { notify('編集できる会員でログインしてください。'); return; }
  const event = events.find(item => item.id === id);
  if (!event) return;
  const dialogContent=eventDialog.querySelector('.dialog-body');
  if (confirm('「' + event.title + '」を削除しますか？既に転記した記録は残ります。'+(event.preparationTemplate?' この公演だけに保存したひな形は候補から外れます。':'')) && await save(events.filter(item => item.id !== id))) {
    if(eventDialog.open&&eventDialog.querySelector('.dialog-body')===dialogContent)eventDialog.close();
    notify('公演を削除しました。');
  }
}

let performerNames=[];
function updateFormRoster(form){
  for(const fieldset of form.querySelectorAll('.assignee-picker')){
    const inputs=[...fieldset.querySelectorAll('[data-owner]')];
    const assignees=inputs.filter(input=>input.checked).map(input=>input.value);
    const names=assigneeNames(assignees);
    if(names.length===inputs.length&&names.every((name,index)=>name===inputs[index].value))continue;
    fieldset.outerHTML=assigneePicker({assignees});
  }
  updatePerformerPickers(form,performerNames);
}
async function loadPerformerRoster(form,force=false){
  const shared=cloud.state.configured&&cloud.state.provider==='apps-script';
  const active=()=>$('event-form')===form&&eventDialog.open;
  const retry=()=>loadPerformerRoster(form,true);
  if(!shared)performerNames=memberNames;
  showPerformerRoster(form,'loading',performerNames,retry);
  try{
    const names=shared?(await cloud.roster({force})).map(row=>row.name):await loadLegacyRoster({force});
    if(!active())return;
    if(!shared)memberNames=names;
    performerNames=names;
    updateFormRoster(form);
    showPerformerRoster(form,'ready',names,retry);
  }catch{
    if(active())showPerformerRoster(form,'error',performerNames,retry);
  }
}
function programMinutes(row){
  const minutes=row.querySelector('[name=minutes]').valueAsNumber,seconds=row.querySelector('[name=seconds]').valueAsNumber||0;
  const original=Number(row.dataset.originalMinutes);
  return minutes*60+seconds===Math.round(original*60)?original:minutes+seconds/60;
}

function performerRow(person) {
  const seconds=Math.round(person.minutes*60);

  const row = document.createElement('div');
  row.className = 'performer';
  row.dataset.originalMinutes=person.minutes;
  row.innerHTML = `<div class="performer-head"><strong></strong><button type="button" class="icon-button" data-move="-1" aria-label="出演順を上げる">↑</button><button type="button" class="icon-button" data-move="1" aria-label="出演順を下げる">↓</button><button type="button" class="danger" data-remove>削除</button></div>
    <div class="performance-fields"><input type="hidden" name="type" value="${person.type||'performance'}">
    ${person.type==='break'?'<p>演者・仲入り<strong class="break-name">仲入り</strong><input type="hidden" name="stageName" value="'+esc(person.stageName)+'"></p>':'<div data-performer-slot></div>'}
    <label>ネタ・演し物<input name="piece" value="${esc(person.piece)}" required></label>
    <fieldset class="duration-fields"><legend>持ち時間</legend><label>分<input name="minutes" type="number" inputmode="numeric" min="0" max="1440" step="1" value="${Math.floor(seconds/60)}" required></label><label>秒<input name="seconds" type="number" inputmode="numeric" min="0" max="59" step="1" value="${seconds%60}"></label></fieldset>
    <label>氏名（任意）<input name="name" value="${esc(person.name)}"></label><label>終了予定時刻（任意）<input name="endTime" type="time" value="${esc(person.endTime||'')}"></label><p class="performance-end">終了予定（自動計算・指定反映） <output data-end-time></output></p></div>`;
  row.querySelector('[data-performer-slot]')?.replaceWith(performerPicker(person,performerNames));
  return row;
}
const eventRecovery=saveRecovery('events',()=>recoveryScope(cloud),draft=>{
 if(editable())renderForm(events.find(item=>item.id===draft.id),draft);
},editable);
const eventFields={title:'公演名',date:'開催日',time:'開始時刻',gatherTime:'集合時間',venue:'会場',kind:'区分',memo:'メモ',
 room:'部屋',endTime:'利用終了時刻',performers:'出演順・演目',checklist:'準備項目',eventAttendance:'公演の出欠',meal:'打ち上げ',preparationTemplate:'準備のひな形'};
const sameValue=(a,b)=>JSON.stringify(a??'')===JSON.stringify(b??'');

function chooseEdit(label,remote,local){
 const dialog=document.createElement('dialog');
 dialog.className='compact-confirm edit-conflict';
 const describe=value=>typeof value==='boolean'?(value?'はい':'いいえ'):Array.isArray(value)?value.map(describe).join('\n'):
  value&&typeof value==='object'?Object.entries(value).map(([key,v])=>
   key==='done'?(v?'完了':'未完了'):key==='excluded'?(v?'対象外':''):Array.isArray(v)?v.join('、'):v
  ).filter(v=>v!==''&&v!=null).join(' ／ '):String(value??'')||'（空欄）';
 dialog.innerHTML='<div class="dialog-body"><h2>'+esc(label)+'が変更されました</h2><p>保存する内容を選んでください。</p>'+
  '<form method="dialog"><button class="secondary" value="remote">相手の内容<br>'+esc(describe(remote))+'</button>'+
  '<button class="primary" value="local">自分の内容<br>'+esc(describe(local))+'</button>'+
  '<button value="cancel">編集に戻る</button></form></div>';
 document.body.append(dialog);
 return new Promise((resolve,reject)=>{
  dialog.onclose=()=>{
   dialog.remove();
   if(['remote','local'].includes(dialog.returnValue))resolve(dialog.returnValue==='local');
   else reject(Error('保存を中断しました。入力内容は残っています。'));
  };
  dialog.showModal();
 });
}

async function mergeFields(base,local,remote,fields,initial=base){
 const result={...remote};
 for(const [key,label] of Object.entries(fields)){
  if(sameValue(local[key],initial[key])||sameValue(local[key],remote[key]))continue;
  // Match stable rows only. Insertions and reordering need a choice of whole lists.
  if((key==='checklist'||key==='performers')&&!sameValue(remote[key],base[key])){
   const identity=key==='checklist'?'label':'stageName';
   const labels=rows=>rows.map(row=>row[identity]);
   const ids=labels(base[key]);
   if(new Set(ids).size===ids.length&&[initial,local,remote].every(item=>sameValue(labels(item[key]),ids))){
    result[key]=[];
    for(const [index,row] of base[key].entries()){
     const names=key==='checklist'?{done:'完了',excluded:'対象外',dueDate:'完了予定日',assignees:'担当'}:
      {type:'種類',name:'氏名',piece:'演目',minutes:'持ち時間',endTime:'終了時刻',guest:'ゲスト'};
     const fields=Object.fromEntries(Object.entries(names).map(([name,title])=>[name,ids[index]+'の'+title]));
     const merged=await mergeFields(row,local[key][index],remote[key][index],fields,initial[key][index]);
     if(merged.excluded&&merged.done){
      const mine=await chooseEdit(ids[index]+'の状態',remote[key][index],local[key][index]);
      const state=(mine?local:remote)[key][index];
      merged.done=state.done;
      merged.excluded=state.excluded;
     }
     result[key].push(merged);
    }
    if(key==='checklist')result.checklistUpdatedAt=local.checklistUpdatedAt;
    continue;
   }
  }
  if(!sameValue(remote[key],base[key])&&!await chooseEdit(label,remote[key],local[key]))continue;
  result[key]=local[key];
  if(key==='meal'&&local.resetMeal)result.resetMeal=true;
  if(key==='checklist')result.checklistUpdatedAt=local.checklistUpdatedAt;
 }
 return result;
}

async function saveEdit(base,initial,next,revision,report){
 const identity=cloudIdentity;
 try{
  let doc={items:events,revision:cloudRevision};
  for(let attempt=0;attempt<3;attempt++){
   let item=next;
   if(doc.revision!==revision){
    const remote=doc.items.find(row=>row.id===next.id);
    if(base?(!remote||remote.archivedAt):remote)throw Error('公演が削除・転記または登録済みです。一覧を確認してください。');
    if(base){
     item=await mergeFields(base,next,remote,eventFields,initial);
     item.scheduleChange=scheduleChange(remote,item);
    }
   }
   if(!validEvent(item))throw Error('合わせた内容の日時・出演順・準備項目を確認してください。');
   if(identity!==cloudIdentity||!editable())throw Error('ログイン状態を確認してください。');
   const items=base?doc.items.map(row=>row.id===item.id?item:row):[...doc.items,item];
   let reason='';
   if(await save(items,doc.revision,message=>reason=message))return true;
   if(!/ほかの端末で更新/.test(reason)||attempt===2)throw Error(reason||'保存中です。');
   doc=await cloud.readShared('events');
   if(!doc?.items?.every(validEvent))throw Error('最新の予定を取得できませんでした。');
  }
 }catch(error){report(error.message);return false}
}

function renderForm(existing,recovery) {
  cardEditor=false;
  if(!editable()){notify('編集できる会員でログインしてください。');return}
  const base=recovery?.base||existing;
  const restoringChanged=existing&&base&&!sameValue(base,existing);
  const formRevision=restoringChanged?null:cloudRevision;
  const submissionId=existing?.id||recovery?.id||(globalThis.crypto.randomUUID?.() ?? 'event-' + Date.now() + '-' + Math.random().toString(36).slice(2));
  const event = recovery?.value || existing || {title:'',date:today(),time:'14:00',venue:'',memo:'',performers:[],checklist:copiedTasks()};
  eventDialog.onchange = null;
  eventDialog.innerHTML = `<div class="dialog-body"><div class="dialog-head"><h2 id="event-heading">${existing ? '公演を編集' : '公演を登録'}</h2><button type="button" data-close="event-dialog" aria-label="閉じる">×</button></div>
    <form id="event-form" class="schedule-editor"><div class="editor-bar"><div class="form-actions"><button class="primary" type="submit" aria-label="変更を保存する"><span class="editor-action-label">変更を保存する</span><span class="editor-short-label" aria-hidden="true">保存</span></button><button class="secondary" type="button" id="cancel-edit">閉じる</button></div><p id="form-feedback" role="status" data-editor-status hidden></p></div><div class="fields"><label class="wide">公演名<input name="title" value="${esc(event.title)}" required></label><label>区分<select name="kind">${categoryOptions(event.kind||'その他公演',events.map(e=>e.kind))}</select></label><label>開催日<input name="date" type="date" value="${event.date}" required></label><label>集合時間（任意）<input name="gatherTime" type="time" value="${esc(event.gatherTime||'')}"></label><label>開始時刻（空欄は時間未定）<input name="time" type="time" value="${esc(event.time)}"></label><label class="wide">会場<input name="venue" value="${esc(event.venue)}" required></label><label>部屋（任意）<input name="reservationRoom" maxlength="100" value="${esc(event.room||'')}"></label><label>利用終了時刻（任意）<input type="time" name="reservationEnd" value="${esc(event.endTime||'')}"></label></div>
    <section class="block"><h3>出演順・演目</h3><p class="muted">会員を選ぶか、「ゲスト演者を入力」から高座名を入力できます。終了予定は開演時刻と持ち時間から計算します。</p><p class="muted" role="status" data-roster-status></p><button type="button" class="secondary" data-roster-retry hidden>名簿を更新</button><div id="performers"></div><div class="entry-actions"><button type="button" class="secondary" id="add-performer">＋ 出演者を追加</button> <button type="button" class="secondary" id="add-break">＋ 仲入りを追加</button></div></section>
    <section class="block"><h3>準備チェックリスト</h3>${!existing?'<p class="muted">最新のリストの項目をコピーしました。完了・対象外・担当者・完了予定日はリセットしています。</p>':''}<div id="task-rows"></div><button type="button" class="secondary" id="add-task">＋ 末尾に項目を追加</button></section>
    <section class="block"><label>公演メモ<textarea name="memo" rows="4"></textarea></label></section>${existing?'<section class="delete-zone"><button type="button" class="secondary" id="show-delete" aria-expanded="false" aria-controls="delete-confirmation">この公演を削除する…</button><div id="delete-confirmation" hidden><p>削除すると、この公演の出演者・準備リスト・メモも削除されます。</p><label><input type="checkbox" id="confirm-delete">この公演を削除することを確認しました</label><button type="button" class="danger" id="delete-event" disabled>公演を削除する</button></div></section>':''}</form></div>`;
  if(cloud.state.eventTools&&existing){
   const status=document.createElement('small');status.className='delivery-line';
   $('event-form').querySelector('.fields').after(status);
   status.textContent='通知の配信状況を確認中…';
   cloud.push('eventDelivery').then(({run})=>{
    status.textContent=run?'直近の定期通知（全体） '+new Date(run.at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' 受付'+run.accepted+'件・失敗'+run.failed+'件':'定期通知の配信記録はありません。';
   }).catch(()=>status.textContent='通知の配信状況を取得できませんでした。');
  }
  mountCategoryAdder($('event-form').elements.kind,()=>events.map(e=>e.kind));
  $('event-form').elements.memo.value = event.memo;
  const taskRows=$('task-rows');
  let templateValue=event.preparationTemplate||null;
  const templates=preparationTemplates(events);
  const templateBox=document.createElement('details');templateBox.className='template-tools';
  templateBox.innerHTML='<summary>準備項目のひな形</summary><p class="muted">作業名だけを使います。完了・対象外・担当・期限は引き継ぎません。</p><label>ひな形を選ぶ<select data-template-choice><option value="">選んでください</option><option value="standard">標準の準備項目</option>'+templates.map((t,i)=>'<option value="'+i+'">'+esc(t.name)+'</option>').join('')+'</select></label><button type="button" class="secondary" data-template-apply>このひな形を使う</button><label>ひな形の名前<input data-template-name maxlength="80" placeholder="例：来らっせ寄席用"></label><button type="button" class="secondary" data-template-create>この作業内容をひな形にする</button><p role="status"></p>';
  taskRows.before(templateBox);
  const templateMessage=templateBox.querySelector('[role=status]');
  templateBox.querySelector('[data-template-create]').onclick=()=>{
   const name=templateBox.querySelector('[data-template-name]').value.trim();
   const labels=[...taskRows.querySelectorAll('[name=label]')].map(el=>el.value.trim());
   if(!name||!labels.length||labels.some(label=>!label||label.length>500)){templateMessage.textContent='名前とすべての作業名を入力してください。';return}
   if(templates.some(t=>t.name===name)&&!confirm('同じ名前のひな形を今回の作業内容で更新しますか？'))return;
   templateValue={name,labels,updatedAt:new Date().toISOString()};
   templateMessage.textContent='「変更を保存する」を押すと、この公演と一緒にひな形を共有保存します。';
  };
  templateBox.querySelector('[data-template-apply]').onclick=()=>{
   const value=templateBox.querySelector('[data-template-choice]').value;
   const labels=value==='standard'?tasks:templates[Number(value)]?.labels;
   if(value===''||!labels){templateMessage.textContent='ひな形を選んでください。';return}
   if(!confirm('現在の準備項目をひな形に置き換えます。完了・対象外・担当・期限は解除されます。よろしいですか？'))return;
   taskRows.replaceChildren();labels.forEach(label=>addTask(draftTask(label)));
   if(value!=='standard')templateValue=templates[Number(value)];
   taskRows.dispatchEvent(new Event('change',{bubbles:true}));
   templateMessage.textContent='ひな形を適用しました。確認して「変更を保存する」を押してください。';
  };
  function addTask(item,before=null) {
    const row=document.createElement('div');row.className='check-row task-edit-row';
    row.innerHTML=`<div class="task-fields"><label>作業名<input name="label" value="${esc(item.label)}" required></label><label>完了予定日（任意）<input type="date" data-due value="${esc(item.dueDate||'')}"></label></div><div class="task-options"><label class="task-toggle"><input type="checkbox" data-done ${item.done?'checked':''}><span data-task-title>完了</span></label><label class="task-toggle"><input type="checkbox" data-excluded ${item.excluded?'checked':''}>今回は対象外</label><span class="task-edit-status" data-task-status></span></div>${assigneePicker(item)}<details class="task-tools"><summary>項目の挿入・削除</summary><div class="task-row-actions"><button type="button" class="secondary" data-insert-before>＋ 前に挿入</button><button type="button" class="secondary" data-insert-after>＋ 後に挿入</button><button type="button" class="secondary" data-remove-task>項目を外す</button></div></details>`;
    const done=row.querySelector('[data-done]'),excluded=row.querySelector('[data-excluded]');
    const showStatus=()=>{
      row.querySelector('[data-task-status]').textContent=excluded.checked?'対象外':done.checked?'完了':'未完了';
      row.dataset.taskState=excluded.checked?'excluded':done.checked?'complete':'pending';
    };
    done.onchange=()=>{if(done.checked)excluded.checked=false;showStatus()};
    excluded.onchange=()=>{if(excluded.checked)done.checked=false;showStatus()};
    showStatus();
    taskRows.insertBefore(row,before);return row;
  }
  event.checklist.forEach(item=>addTask(item));
  const blankTask=()=>draftTask('');
  $('add-task').onclick=()=>{if(taskRows.children.length>=200){notify('準備項目は200件までです。');return}addTask(blankTask()).querySelector('[name="label"]').focus()};
  taskRows.onclick=click=>{
    const button=click.target.closest('button');if(!button)return;const row=button.closest('.task-edit-row');
    if(button.hasAttribute('data-remove-task')){if(taskRows.children.length===1){notify('準備項目を1件以上残してください。');return}if(confirm('この準備項目をリストから外しますか？'))row.remove();return}
    if(taskRows.children.length>=200){notify('準備項目は200件までです。');return}
    addTask(blankTask(),button.hasAttribute('data-insert-before')?row:row.nextElementSibling).querySelector('[name="label"]').focus();
  };
  if(existing){
    $('show-delete').onclick=()=>{const panel=$('delete-confirmation');panel.hidden=!panel.hidden;$('show-delete').setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)panel.scrollIntoView?.({block:'nearest'});};
    $('confirm-delete').onchange=e=>{$('delete-event').disabled=!e.target.checked};
    $('delete-event').onclick=()=>{if($('confirm-delete').checked)deleteEvent(existing.id)};
  }

  const list = $('performers');
  function updateTimes(){const people=[...list.children].map(row=>({minutes:programMinutes(row),endTime:row.querySelector('[name=endTime]').value}));timeline($('event-form').elements.time.value,people).forEach((p,i)=>list.children[i].querySelector('[data-end-time]').textContent=p.end)}
  list.oninput=updateTimes;$('event-form').elements.time.oninput=updateTimes;
  function renumber() {
    [...list.children].forEach((row,i) => {
      row.querySelector('.performer-head strong').textContent = '出演順 ' + (i + 1);
      row.querySelector('[data-move="-1"]').disabled = i === 0;
      row.querySelector('[data-move="1"]').disabled = i === list.children.length - 1;
    });updateTimes();
  }
  event.performers.forEach(person => list.append(performerRow(person)));
  renumber();
  list.onclick = click => {
    const button = click.target.closest('button');
    if (!button) return;
    const row = button.closest('.performer');
    if (button.hasAttribute('data-remove')) row.remove();
    else if (button.dataset.move === '-1' && row.previousElementSibling) list.insertBefore(row,row.previousElementSibling);
    else if (row.nextElementSibling) list.insertBefore(row.nextElementSibling,row);
    renumber();
    if (!button.disabled && button.isConnected) button.focus();
    else if (row.isConnected) row.querySelector('select, input:not([type=hidden])').focus();
    else $('add-performer').focus();
  };
  $('add-performer').onclick = () => {
    const row = performerRow({name:'',stageName:'',piece:'',minutes:15});
    list.append(row);
    renumber();
    row.querySelector('select, input:not([type=hidden])').focus();
  };
  $('add-break').onclick=()=>{list.append(performerRow({type:'break',name:'',stageName:'仲入り',piece:'休憩',minutes:10}));renumber()};
  $('cancel-edit').onclick = () => leaveEditor(eventDialog,()=>existing&&!cardEditor ? renderDetails(existing.id) : eventDialog.close());
  if(cloud.state.mealAttendance)mountMealEditor($('event-form'),event.meal,event.eventAttendance);
  startEditor(eventDialog,$('event-form'));
  const canRetry=recovery?.duplicated||restoringChanged||recoveredEditState($('event-form'),recovery,existing);
  if(restoringChanged)editorState($('event-form'),'入力を復元しました。保存時に最新の公演と照合します。');
  if(recovery?.duplicated)editorState($('event-form'),'複製した予定です。開催日を入力して保存してください。');
  function readEdit(){
    const form = new FormData($('event-form'));
    const text = field => (form.get(field)||'').trim();
    const meal=cloud.state.mealAttendance?mealFormValues(form,existing?.meal):{};
    if(!meal)return;
    const next = {
      ...existing,
      ...meal,
      ...(cloud.state.mealAttendance?{eventAttendance:form.has('eventAttendance')}:{}),
      id:submissionId,
      kind:text('kind'),title:text('title'),date:text('date'),time:text('time'),gatherTime:text('gatherTime'),venue:text('venue'),memo:form.get('memo'),room:text('reservationRoom'),endTime:text('reservationEnd'),
      performers:[...list.children].map(row => {
        const input=name=>row.querySelector(`[name=${name}]`);
        const type=input('type').value;
        return {
          type,...(type==='break'?{stageName:input('stageName').value}:readPerformer(row)),
          name:input('name').value.trim(),piece:input('piece').value.trim(),
          minutes:programMinutes(row),endTime:input('endTime').value
        };
      }),
      checklist:[...taskRows.children].map(row=>({label:row.querySelector('[name="label"]').value.trim(),done:row.querySelector('[data-done]').checked,excluded:row.querySelector('[data-excluded]').checked,dueDate:row.querySelector('[data-due]').value,assignees:[...row.querySelectorAll('[data-owner]:checked')].map(el=>el.value)}))
    };
    if(templateValue)next.preparationTemplate=templateValue;
    next.scheduleChange=scheduleChange(existing,next);
    const checklistShape=items=>items.map(({label,done,excluded,dueDate,assignees})=>[label,done,!!excluded,dueDate||'',assignees||[]]);
    if(!existing||JSON.stringify(checklistShape(existing.checklist))!==JSON.stringify(checklistShape(next.checklist)))next.checklistUpdatedAt=new Date().toISOString();
    return next;
  }
  // Compare with the rendered defaults so legacy rows do not look like edits.
  const initial=existing&&!recovery?readEdit():recovery?.initial||base;
  $('event-form').onsubmit = async submit => {
    submit.preventDefault();
    if(saving||!canRetry)return;
    const next=readEdit();
    if(!next)return;
    const feedback = $('form-feedback');
    if (!validEvent(next)) {
      feedback.textContent = '必須項目と日時・持ち時間を確認してください。';
      feedback.hidden = false;
      return;
    }
    const activeForm=submit.currentTarget;
    const done=eventRecovery.begin(activeForm,next.title,{id:next.id,base,initial,value:next});
    editorState(activeForm,'保存中…',true);
    const saved=await saveEdit(base,initial,next,formRevision,reason=>editorState(activeForm,'保存できませんでした。'+reason+' 入力を確認し、もう一度保存してください。'));
    const failure=feedback.textContent==='保存中…'?'保存できませんでした。もう一度保存してください。':feedback.textContent;
    done(saved?null:failure);
    if(!activeForm.isConnected||!eventDialog.open){
      if(saved)notify('公演を保存しました。');
      return;
    }
    if(!saved){
      editorState(activeForm,failure);
      return;
    }
    finishEditor(eventDialog);
    if(cardEditor){eventDialog.close();notify('公演を保存しました。')}else renderDetails(next.id,'公演を保存しました。');
  };
  showEvent();
  loadPerformerRoster($('event-form'));
}

$('schedule').onclick = async click => {
  const button = click.target.closest('button');
  if (!button) return;
  if (button.dataset.editEvent !== undefined) { renderForm(events.find(item => item.id === button.dataset.editEvent)); return; }
  if (button.dataset.deleteEvent !== undefined) { await deleteEvent(button.dataset.deleteEvent); return; }
  if (button.dataset.event !== undefined) renderDetails(button.dataset.event,'',true);
};
document.getElementById('next-performance')?.addEventListener('click',event=>{const button=event.target.closest('[data-event]');if(button)renderDetails(button.dataset.event,'',true)});
$('list-tab').onclick = () => render();
$('calendar-tab').onclick = () => {location.href = 'rehearsals.html?v=20270103-notebook';};
$('new-event').onclick = () => renderForm();
$('data-open').onclick = () => $('data-dialog').showModal();
guardEditor(eventDialog);
document.addEventListener('click', click => {
  const button = click.target.closest('[data-close]');
  if (!button) return;
  const dialog=$(button.dataset.close);
  if(dialog===eventDialog)leaveEditor(dialog,()=>dialog.close());
  else dialog.close();
});
$('export-file').onclick = async () => {try{
  if(!cloud.can('admin'))return;
  const url = URL.createObjectURL(new Blob([JSON.stringify({version:1,categories:readCategories(events.map(e=>e.kind)),events,records:(await cloud.readShared('history'))?.items||[]},null,2)],{type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'yuitei-' + today() + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}catch(e){notify(e.message)}};
$('import-submit').onclick = async () => {
  const button=$('import-submit');
  if(!cloud.can('admin')||saving||button.disabled)return;
  const input=$('import-file'),feedback=$('import-feedback'),file=input.files[0];
  if(!file){
    feedback.textContent='JSONファイルを選んでください。';
    return;
  }
  button.disabled=true;
  try{
    let data;
    try{
      data=JSON.parse(await file.text());
      if(data?.version!==1||!Array.isArray(data.events)||!data.events.every(validEvent)||new Set(data.events.map(event=>event.id)).size!==data.events.length)throw Error('Invalid import');
      if(data.records!==undefined)mergedRecords(data.records);
      if(data.categories!==undefined&&!validCategories(data.categories))throw Error('Invalid categories');
    }catch{
      feedback.textContent='取り込めませんでした。JSONの形式と必須項目を確認してください。';
      return;
    }
    const merged=new Map(events.map(event=>[event.id,event]));
    data.events.forEach(event=>merged.set(event.id,event));
    if(!await save([...merged.values()],cloudRevision,notify,true)){
      feedback.textContent='取り込んだデータを保存できませんでした。';
      return;
    }
    input.value='';
    try{
      if(data.records?.length)await importRecords(data.records);
      if(data.categories!==undefined)saveCategories(data.categories);
      feedback.textContent=data.events.length+'件の公演を取り込みました。';
      if(cloud.state.configured&&data.records?.length)feedback.textContent+=' 同梱の記録も共通保存に取り込みました。';
    }catch(error){feedback.textContent='公演は保存しました。記録または区分を取り込めませんでした。'+error.message}
  }finally{button.disabled=false}
};

render();

mountAccount();
const openingQuote=$('opening-quote');
openingQuote?.dispatchEvent(new Event('start'));
cloud.onState(state=>{
 if(state.ready&&(!state.role||state.connectionIssue))openingQuote?.remove();
 eventRecovery.render();
 const identity=state.configured?`${state.user?.uid||''}:${state.role||''}`:'local';
 if(identity===cloudIdentity){if(state.ready!==false&&requestedEvent)render();else updateAttendanceLink();return;}cloudIdentity=identity;performerNames=[];stopCloud?.();cloudLoaded=false;cloudLoadError='';
 if(state.configured){events=[];eventDialog.close();if($('data-dialog').open)$('data-dialog').close();render();if(state.role){stopCloud=cloud.watch('events',doc=>{if(doc&&(!Array.isArray(doc.items)||!doc.items.every(validEvent))){openingQuote?.remove();notify('共通データの形式を確認してください。');return}const detailId=eventDialog.open&&!$('event-form')?eventDialog.dataset.eventId:'';
 const previous=detailId&&events.find(item=>item.id===detailId);
 events=doc?.items||[];cloudRevision=doc?.revision||0;cloudLoaded=true;cloudLoadError='';render();
 openingQuote?.dispatchEvent(new Event('loaded'));
 if(detailId&&!$('audience-form')?.dataset.dirty&&!$('audience-form')?.inert&&JSON.stringify(previous)!==JSON.stringify(events.find(item=>item.id===detailId)))renderDetails(detailId)},message=>{openingQuote?.remove();cloudLoadError=message;notify(message);render()})}}
});
startCloud();

const organize=document.createElement('div');organize.className='record-filters';organize.innerHTML='<label>区分<select id="event-kind-filter"><option value="">全区分</option></select></label><label>表示順<select id="event-sort"><option value="date">日付順</option><option value="kind">区分順</option></select></label>';$('schedule').before(organize);mountCategories(organize,()=>events.map(e=>e.kind));organize.onchange=()=>render();window.addEventListener('categories-changed',()=>render());mountScheduleImport(document.querySelector('#data-dialog .dialog-body')||organize,'events',()=>events,next=>save(next,cloudRevision,notify,true),notify,copiedTasks);render();

const reservationsButton=document.createElement('button');
reservationsButton.type='button';reservationsButton.className='secondary reservation-launch';
reservationsButton.textContent='予約書類を追加';reservationsButton.hidden=true;
document.querySelector('.workspace')?.append(reservationsButton);
cloud.onState(state=>{reservationsButton.hidden=state.provider!=='apps-script'||!cloud.can('edit')});
reservationsButton.onclick=async()=>{
 if(!cloud.can('editing'))return;
 const {openReservationDocuments}=await import('./reservation-documents.js?v=20270103-notebook');
 if(cloud.state.role)openReservationDocuments();
};
