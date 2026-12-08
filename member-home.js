import {attendanceSlot} from './meal-attendance.js?v=20261208-attendance-review';
import {escapeHtml as esc} from './ui-text.js?v=20261207-attendance6';
import {cloud} from './cloud.js?v=20261208-attendance-review';
import {validRehearsal,validAttendance,japanDate,untilJapanMidnight,featuredRehearsal,rehearsalBadge,rehearsalDateTime} from './rehearsal-model.js?v=20261207-attendance6';
import {scheduleChangeBadge,rehearsalTitle,loadLegacyRoster} from './record-transfer.js?v=20261208-attendance-review';
const label=s=>s==='未回答'||!s?'未登録':s;
export function mountMemberHome(){
 if(!location.pathname.endsWith('/rehearsals.html'))return;
 const panel=document.createElement('section');panel.className='member-home';panel.setAttribute('aria-label','次回の予定と自分の出欠');
 const tabs=document.querySelector('main .tabs');if(!tabs)return;tabs.after(panel);
 let practices=[],answers={},names=[],stopSchedule,stopAnswer,watching='',answerState='loading',response={},error='',generation=0,loadedPractices=false,scheduleError=false;
 function local(){try{const p=JSON.parse(localStorage.getItem('yuitei.rehearsals.v1')||'{"items":[],"attendance":{}}');if(!Array.isArray(p.items)||!p.items.every(validRehearsal)||!p.attendance||!Object.values(p.attendance).every(validAttendance))throw Error();practices=p.items;answers=p.attendance;error=''}catch{error='端末の予定を読み込めません。データ管理から保存済みの内容を確認してください。'}render()}
 function person(){return cloud.state.configured?cloud.state.stageName:localStorage.getItem('yuitei.attendance.person')||''}
 function plan(r){
  return `${scheduleChangeBadge(r,esc)}<h3>${rehearsalBadge(r,rehearsalTitle(r),esc)}</h3><p>${rehearsalDateTime(r,esc)}<br>会場：${esc(r.venue)}</p>`;
 }
 let renderedKey='',renderedPlan,featuredId;
 function render(){
  const shared=cloud.state.configured,authorized=!shared||!!cloud.state.role;
  const today=japanDate();
  const p=authorized?featuredRehearsal(practices,today):null,self=person();
  const expandedAttendance=shared&&cloud.state.mealAttendance;
  watchAnswer(shared&&authorized&&!expandedAttendance?p?.id:'');
  if(response.id!==p?.id||response.person!==self)response={id:p?.id,person:self};
  const activeResponse=response;
  const save=p&&shared?cloud.attendanceFeedback?.(p.id):null;
  const confirmed=p&&(!shared||answerState==='ready')?answers[p.id]?.[self]:undefined;
  const canAnswer=!!self&&(shared?authorized:names.includes(self));
  const current=shared&&answerState!=='ready'?(answerState==='error'?'取得できませんでした':'確認中…'):label(confirmed);
  const key=JSON.stringify([p?.id,self,shared,shared?null:names,expandedAttendance,p?.meal]);
  // Keep the actual buttons connected while polling updates the displayed answer.
  if(key!==renderedKey){
   renderedKey=key;renderedPlan=undefined;
   panel.innerHTML=`<h2>次回の稽古</h2><div data-next-plan></div>${p&&expandedAttendance?attendanceSlot('rehearsal',p)+`<div class="event-actions"><a data-open-rehearsal="${esc(p.id)}" href="rehearsals.html?v=20261208-attendance-review&detail=${encodeURIComponent(p.id)}">詳細を見る</a></div>`:p?`<div class="quick-attendance">${!shared?`<label>自分の名前<select id="quick-person"><option value="">選んでください</option>${names.map(n=>`<option value="${esc(n)}" ${n===self?'selected':''}>${esc(n)}</option>`).join('')}</select></label><p class="muted">名前をこのブラウザに覚えます。共有端末では自分の名前に切り替えてください。現在は端末内保存で、本人認証・端末間の同期は未接続です。</p>`:''}<p>自分の回答${self?'（'+esc(self)+'）':''}：<strong></strong></p><p class="sync-warning" hidden>出欠を更新できませんでした。</p><div class="rsvp-buttons">${['出席','欠席','未定'].map(s=>`<button type="button" class="secondary" data-quick-status="${s}">${s}</button>`).join('')}</div><a data-open-rehearsal="${esc(p.id)}" href="rehearsals.html?v=20261208-attendance-review&detail=${encodeURIComponent(p.id)}">詳細を見る</a></div>`:''}<p class="save-feedback" role="status"></p>`;
  }
  if(featuredId!==p?.id){
   featuredId=p?.id;
   window.dispatchEvent(new CustomEvent('featured-rehearsal-change',{detail:{id:featuredId}}));
  }
  panel.querySelector('h2').textContent=p?.date===today?'今日の稽古':'次回の稽古';
  const markup=!authorized?'<p>会員ログインすると、稽古の予定と自分の出欠を確認できます。</p>':
   p?plan(p):shared&&!loadedPractices?'<p>予定を読み込み中…</p>':'<p>これからの予定はありません。</p>';
  if(markup!==renderedPlan){
   panel.querySelector('[data-next-plan]').innerHTML=markup;
   renderedPlan=markup;
  }
  const quick=panel.querySelector(':scope > .quick-attendance');
  if(quick){
   quick.querySelector('strong').textContent=current;
   quick.querySelector('.sync-warning').hidden=answerState!=='error';
   for(const button of quick.querySelectorAll('[data-quick-status]')){
    button.disabled=!canAnswer||activeResponse.busy||save?.phase==='pending';
    button.setAttribute('aria-pressed',String(confirmed===button.dataset.quickStatus));
   }
  }
  panel.querySelector('.save-feedback').textContent=save?.message||(activeResponse.message||error);
  const detail=panel.querySelector('[data-open-rehearsal]');
  if(detail)detail.onclick=event=>{event.preventDefault();window.dispatchEvent(new CustomEvent('rehearsal-detail',{detail:{id:p.id}}))};
  const picker=panel.querySelector('#quick-person');
  if(picker)picker.onchange=event=>{try{localStorage.setItem('yuitei.attendance.person',event.target.value);window.dispatchEvent(new Event('member-person-changed'));render()}catch{error='名前を記憶できませんでした。ブラウザの保存設定を確認してください。';render()}};
  for(const b of panel.querySelectorAll('[data-quick-status]'))b.onclick=async()=>{
   if(!panel.contains(b)||activeResponse.busy||!canAnswer||!p||cloud.attendanceFeedback?.(p.id)?.phase==='pending')return;
   if(p.date<japanDate()){render();return}
   const status=b.dataset.quickStatus,version=generation;activeResponse.busy=true;activeResponse.message='保存しています…';render();
   try{if(cloud.state.configured){await cloud.respondAttendance(p.id,status);if(version!==generation)return;if(!cloud.attendanceFeedback&&watching===p.id){answers[p.id]={...answers[p.id],[self]:status};answerState='ready'}}
    else{const stored=JSON.parse(localStorage.getItem('yuitei.rehearsals.v1')||'null');if(!stored||!Array.isArray(stored.items)||!stored.items.every(validRehearsal)||!stored.items.some(r=>r.id===p.id&&!r.archivedAt)||!stored.attendance||!Object.values(stored.attendance).every(validAttendance))throw Error('予定が変更されています。再読み込みしてから回答してください。');stored.attendance[p.id]={...stored.attendance[p.id],[self]:status};localStorage.setItem('yuitei.rehearsals.v1',JSON.stringify(stored));answers=stored.attendance;window.dispatchEvent(new Event('schedule-data-changed'))}
    activeResponse.message=status+'で登録しました。'+(cloud.state.configured?'':'この端末に保存しました。');
   }catch(ex){if(version!==generation)return;activeResponse.message='保存できませんでした。'+ex.message+' 回答を選び直してお試しください。'}finally{if(version===generation){activeResponse.busy=false;render()}}
  };
 }
 function watchAnswer(id=''){
  if(watching===id)return;
  stopAnswer?.();stopAnswer=null;watching=id;answerState='loading';
  if(!id)return;
  stopAnswer=cloud.watchAttendance(id,rows=>{
   if(watching!==id)return;
   answers[id]=Object.fromEntries(rows.map(r=>[r.stageName,r.status]));
   answerState='ready';render();
  },()=>{
   if(watching!==id)return;
   delete answers[id];answerState='error';render();
  });
 }
 cloud.onState(async s=>{
  if(s.ready===false)return;
  const version=++generation;
  stopSchedule?.();stopSchedule=null;stopAnswer?.();stopAnswer=null;
  watching='';answerState='loading';practices=[];answers={};names=[];
  loadedPractices=false;response={};error='';scheduleError=false;
  if(!s.configured){
   local();
   try{
    const roster=await loadLegacyRoster();
    if(version!==generation)return;
    names=roster;render();
   }catch{if(version===generation){error='会員名を読み込めません。再読み込みしてください。';render()}}
   return;
  }
  if(s.stageName)names=[s.stageName];
  render();
  if(!s.role)return;
  stopSchedule=cloud.watch('rehearsals',doc=>{
   if(version!==generation)return;
   if(doc&&!Array.isArray(doc.items)){error='予定の形式を確認してください。';render();return}
   if(scheduleError)error='';scheduleError=false;
   practices=doc?.items||[];loadedPractices=true;
   render();
  },message=>{scheduleError=true;error=loadedPractices?'更新できませんでした。前回取得した予定を表示しています。':message;render()});
 });
 {
  let midnightTimer;
  function refreshAtMidnight(){
   clearTimeout(midnightTimer);
   midnightTimer=setTimeout(()=>{render();refreshAtMidnight()},untilJapanMidnight());
  }
  function refreshVisible(){render();refreshAtMidnight()}
  refreshAtMidnight();
  window.addEventListener('pageshow',refreshVisible);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshVisible()});
 }
 window.addEventListener('attendance-save-state',e=>{
  const id=e.detail.id,save=cloud.attendanceFeedback?.(id);
  if(save?.phase==='saved'&&cloud.state.provider==='apps-script'&&watching===id){delete answers[id];answerState='loading'}
  if(watching===id)render();
 });
 window.addEventListener('schedule-data-changed',()=>{if(!cloud.state.configured)local()});window.addEventListener('member-person-changed',()=>render());
}
