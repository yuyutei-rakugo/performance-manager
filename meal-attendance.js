import {attendanceLink,attendanceShareText,copyAttendanceText} from './attendance-link.js?v=20270103-notebook';
import {cloud} from './cloud.js?v=20270119-batch';
import {escapeHtml as esc} from './ui-text.js?v=20270103-notebook';

const states={none:'開催なし',considering:'開催検討中',planned:'開催予定・出欠確認あり',cancelled:'開催中止'};
const answers=['出席','欠席','未定'];
const defaultMeal={state:'none',name:'食事会',details:''};

export function mountMealEditor(form,meal=defaultMeal,eventAttendance=false){
 const field=document.createElement('fieldset');
 field.className='meal-settings';
 field.innerHTML=`<legend>食事会</legend><label>開催設定<select name="mealState">${Object.entries(states).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></label><div><label>名称<input name="mealName" maxlength="80" value="${esc(meal.name)}"></label><label>詳細（任意）<textarea name="mealDetails" maxlength="1000" placeholder="17:30頃から・会費2,000円程度">${esc(meal.details)}</textarea></label><label data-reopen>回答の再開方法<select name="mealRestart"><option value="keep">以前の回答を引き継ぐ</option><option value="reset">改めて出欠を確認する</option></select></label></div>`;
 form.querySelector('.fields').after(field);
 const select=form.elements.mealState;
 select.value=meal.state;
 if(form.id==='event-form'){
  const main=document.createElement('fieldset');
  main.className='meal-settings';
  main.innerHTML='<legend>公演当日</legend><label><input type="checkbox" name="eventAttendance">公演当日の出欠を取る</label>';
  main.querySelector('input').checked=!!eventAttendance;
  field.before(main);
  form.elements.mealDetails.rows=4;
  form.elements.mealDetails.parentElement.firstChild.textContent='日時・場所・予約・備考（任意）';
  const toggle=document.createElement('input');toggle.type='checkbox';
  toggle.checked=meal.state==='planned';
  field.querySelector('legend').textContent='打ち上げ';
  select.parentElement.hidden=true;
  const label=document.createElement('label');label.append(toggle,'打ち上げの出欠を取る');
  select.parentElement.before(label);
  if(meal===defaultMeal)form.elements.mealName.value='打ち上げ';
  toggle.onchange=()=>{
   select.value=toggle.checked?'planned':meal.state==='planned'?'none':meal.state;
   sync();
  };
 }
 function sync(){
  field.querySelector('div').hidden=form.id==='event-form'?select.value!=='planned':select.value==='none';
  field.querySelector('[data-reopen]').hidden=select.value!=='planned'||!['considering','cancelled','none'].includes(meal.state);
 }
 select.addEventListener('change',sync);sync();
}
export function mealFormValues(form,previous){
 const state=form.get('mealState');
 const reset=state==='planned'&&previous&&previous.state!=='planned'&&form.get('mealRestart')==='reset';
 if(reset&&!confirm('以前の食事会の回答をリセットしますか？'))return null;
 return {meal:{state,name:String(form.get('mealName')||'').trim()||'食事会',details:String(form.get('mealDetails')||'')},
  ...(reset?{resetMeal:true}:{})};
}
export function attendanceSlot(type,item,readOnly=false){
 if(!cloud.state.mealAttendance||type==='event'&&!item.eventAttendance&&(!item.meal||item.meal.state==='none')&&!item.mealHistory)return '';
 return `<notebook-attendance data-main="${!!item.eventAttendance}" data-readonly="${readOnly}" data-type="${type}" data-id="${esc(item.id)}" data-date="${esc(item.date)}" data-gather="${esc(item.gatherTime||'')}" data-meal="${esc(JSON.stringify(item.meal||defaultMeal))}"></notebook-attendance>`;
}
export function attendanceLinkForm(type,item){
 const wrapper=document.createElement('div');
 wrapper.innerHTML=attendanceSlot(type,item);
 const form=wrapper.firstElementChild;
 form.dataset.deepLink='true';
 return form;
}
const drafts=new Map();
cloud.onState(state=>{
 for(const key of drafts.keys())if(!key.startsWith((state.user?.uid||'')+':'+state.role+':')){clearTimeout(drafts.get(key).timer);drafts.delete(key)}
});
export function attendanceEdits(){
 let dirty=false;
 for(const state of drafts.values()){
  if(state.busy||state.proxyBusy)return 'saving';
  dirty||=!!state.helpersDraft||Object.keys(state.draft).length>0||!!(state.proxyDraft?.status||state.proxyDraft?.mealStatus);
 }
 return dirty?'dirty':'clean';
}
window.addEventListener('attendance-before-logout',event=>{
 const changes=attendanceEdits();
 if(changes==='saving'){
  event.detail.message='出欠を保存中です。結果が出てからログアウトしてください。';
  event.preventDefault();
 }else if(changes==='dirty'&&!confirm('保存していない出欠があります。破棄してログアウトしますか？'))event.preventDefault();
});
window.addEventListener('beforeunload',event=>{
 if(attendanceEdits()==='clean')return;
 event.preventDefault();
 event.returnValue='';
});
const checkedSaveUnavailable='共通保存がこの版の出欠保存に対応していません。入力は残しています。管理者に連絡してください。';
async function run(el,action,fields={}){
 const request={id:el.dataset.id,type:el.dataset.type,...fields};
 const linked=el.dataset.deepLink==='true';
 if(linked&&el.linkAccess!=='open'&&['Save','Confirm'].includes(action))throw Error(checkedSaveUnavailable);
 if(action!=='Save')return cloud.push('planAttendance'+action,request);
 try{return await cloud.push(linked?'planAttendanceSaveFromLink':'planAttendanceSaveChecked',request)}
 catch(error){
  // The backend can be rolled back after the report was loaded.
  if(error.message==='この操作は利用できません。')throw Error(checkedSaveUnavailable);
  throw error;
 }
}
const text=(el,selector,value)=>{el.querySelector(selector).textContent=value};
const inactiveMealMessage='食事会の受付が終了したため、食事会の未保存の選択を取り消しました。保存済みの回答は保持しています。';
const reportValue=(row,field)=>row?.[field]??(field==='comment'?'':'未回答');
const answerOrder=[...answers,'未回答'];
function groupAttendance(report,field){
 if(!report.people)return null;
 const totals=new Map(answerOrder.map(answer=>[answer,0]));
 const names=new Map(answerOrder.map(answer=>[answer,[]]));
 const roster=[];
 for(const row of report.people){
  if(row.former)continue;
  const answer=reportValue(row,field);
  if(totals.has(answer))totals.set(answer,totals.get(answer)+1);
  if(row.name){
   roster.push(row);
   names.get(answer)?.push(row.name);
  }
 }
 return {totals,names,roster};
}
function attendanceCounts(report,field,grouped=groupAttendance(report,field)){
 const totals=report.counts?.[field];
 // Older deployments only provide attendee lists.
 if(!grouped&&!totals)return '出席'+(field==='status'?report.present:report.mealPresent).length+'人';
 return answerOrder.map(answer=>{
  const count=grouped?grouped.totals.get(answer):totals[answer];
  return `<span>${answer}${esc(count)}人</span>`;
 }).join('・');
}
function attendanceSummary(report,field,label,showLabel,showComments=true,helperForm=''){
 const grouped=groupAttendance(report,field);
 const roster=grouped?.roster??[];
 const counts=(showLabel?`<span class="attendance-count-label">${esc(label)}</span>`:'')+
  `<span class="attendance-totals" data-totals="${field}">${attendanceCounts(report,field,grouped)}</span>`;
 if(!roster?.length&&!helperForm)return `<div class="attendance-count">${counts}</div>`;
 const groups=answerOrder.map(answer=>{
  const names=grouped?.names.get(answer)??[];
  return `<p><strong>${answer}</strong>　${esc(names.join('、')||'なし')}</p>`;
 }).join('');
 const comments=showComments?roster.filter(row=>row.comment).map(row=>
  `<p class="memo"><strong>${esc(row.name)}</strong>：${esc(row.comment)}</p>`
 ).join(''):'';
 return `<details class="attendance-count" data-breakdown="${field}"><summary>${counts}<strong><span>内訳を見る</span><span>閉じる</span></strong></summary>${groups}${comments}${helperForm}</details>`;
}

const expectedFields=(fields,row)=>Object.fromEntries(fields.map(field=>[field,reportValue(row,field)]));
const changedElsewhere=error=>error.message.includes('ほかの画面で回答が変更されました');
function clearInactiveMeal(state){
 if(state.report.meal?.state==='planned')return false;
 const discarded='mealStatus' in state.draft||!!state.proxyDraft?.mealStatus;
 delete state.draft.mealStatus;
 if(state.proxyDraft)delete state.proxyDraft.mealStatus;
 if(discarded)state.message=inactiveMealMessage;
 return discarded;
}
function repaint(state){
 window.dispatchEvent(new Event('attendance-report-change'));
 for(const el of document.querySelectorAll('notebook-attendance'))if(el.state===state){
  const input=el.querySelector('textarea');
  if(input&&input===document.activeElement){
   const {selectionStart,selectionEnd}=input;
   input.onblur=null;
   el.render();
   const next=el.querySelector('textarea');
   next?.focus({preventScroll:true});next?.setSelectionRange(selectionStart,selectionEnd);
  }else el.render();
 }
}

// Older reports have no explicit flag. An unanswered member may have no status.
function hasMainAttendance(report){
 return report.mainAttendance??(Object.hasOwn(report.own,'status')||!!report.helpers);
}
function lineButton(id,label){
 return `<button class="secondary" type="button" data-line-plan="${esc(id)}" data-party="${label==='打ち上げ'}">${label}のLINE文面を作る</button>`;
}
// The featured card and the list can be mounted by different watchers in one turn.
const pendingRehearsals=new Map();
function queueRehearsal(el){
 return new Promise((resolve,reject)=>{
  if(!pendingRehearsals.size)setTimeout(readRehearsals,0);
  pendingRehearsals.set(el.state,{el,resolve,reject});
 });
}
async function readRehearsals(){
 const batch=[...pendingRehearsals.values()];
 pendingRehearsals.clear();
 const active=batch.filter(({el,reject})=>{
  if(drafts.get(el.key)===el.state)return true;
  reject(Error('ログイン状態が変わりました。'));
  return false;
 });
 if(!active.length)return;
 try{
  const ids=active.map(({el})=>el.dataset.id);
  const {reports}=await cloud.push('planAttendanceReadMany',{type:'rehearsal',ids});
  const byId=new Map(reports.map(({id,report})=>[id,report]));
  for(const {el,resolve,reject} of active){
   const report=byId.get(el.dataset.id);
   if(report?.own)resolve(report);
   else reject(Error('出欠を取得できませんでした。'));
  }
 }catch(error){
  for(const {el,resolve,reject} of active){
   // A cached session may still advertise batching after a server rollback.
   if(error.message==='この操作は利用できません。'&&drafts.get(el.key)===el.state)resolve(run(el,'Read'));
   else reject(error);
  }
 }
}

class NotebookAttendance extends HTMLElement {
 get mealOnly(){
  return this.dataset.type==='event'&&!(this.dataset.main==='true'&&hasMainAttendance(this.state.report));
 }
 connectedCallback(){
  this.meal=JSON.parse(this.dataset.meal);
  this.label=this.dataset.type==='event'?'公演':'稽古';
  this.key=cloud.state.user?.uid+':'+cloud.state.role+':'+this.dataset.type+':'+this.dataset.id;
  this.state=drafts.get(this.key)||{draft:{},expected:{},busy:false};
  drafts.set(this.key,this.state);
  this.innerHTML='<p role="status">出欠を読み込み中…</p>';
  if(this.dataset.deepLink==='true'){
   void this.loadDeepLink();
  }else if(this.dataset.type==='rehearsal'&&cloud.state.rehearsalBatch&&document.getElementById('rehearsals')){
   void this.load(false,true);
  }else if('IntersectionObserver' in window){
   this.observer=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting)){this.observer.disconnect();void this.load()}
   },{rootMargin:'150px'});
   this.observer.observe(this);
  }else void this.load();
 }
 disconnectedCallback(){this.observer?.disconnect()}
 async loadDeepLink(){
  const state=this.state;
  const generation=state.generation;
  try{
   const report=await run(this,'Read',{deepLink:true});
   if(!this.isConnected)return;
   if(state.generation===generation&&!state.busy&&!state.proxyBusy){
    state.report=report;
    state.generation=(generation||0)+1;
    state.loadedAt=Date.now();
    if(report.meal)clearInactiveMeal(state);
   }
   this.linkAccess=['open','closed'].includes(report.access?.state)?report.access.state:'unavailable';
   this.linkVerified=true;
   this.dispatchEvent(new Event('attendance-link-verified'));
   repaint(state);
  }catch(error){
   if(!this.isConnected)return;
   this.innerHTML='<p role="status"></p><button type="button" class="secondary">再試行</button>';
   const unavailable=/表示できません|見つかりません|対象外/.test(error.message);
   this.querySelector('p').textContent=unavailable?'この予定を表示できません。':'出欠を取得できませんでした。通信環境を確認して再試行してください。';
   const retry=this.querySelector('button');
   retry.hidden=unavailable;
   retry.onclick=()=>this.loadDeepLink();
  }
 }
 async load(force=false,batch=false){
  const state=this.state;
  if(state.busy||state.proxyBusy){if(state.report&&!this.querySelector('.quick-attendance'))this.render();return}
  const settingChanged=this.dataset.type==='event'&&state.report&&
   ((this.dataset.main==='true')!==hasMainAttendance(state.report)||
    state.report.meal&&['state','name','details'].some(key=>this.meal[key]!==state.report.meal[key]));
  if(!force&&!settingChanged&&state.report&&Date.now()-state.loadedAt<15000){this.render();return}
  if(state.loading)return;
  state.loading=true;
  const generation=state.generation;
  try{
   const report=await (batch?queueRehearsal(this):run(this,'Read'));
   if(state.generation!==generation||drafts.get(this.key)!==state)return;
   state.report=report;
   if(report.meal)clearInactiveMeal(state);
   state.loadedAt=Date.now();
   repaint(state);
  }catch{
   if(state.generation!==generation)return;
   for(const card of document.querySelectorAll('notebook-attendance')){
    if(card.state!==state||card.dataset.deepLink==='true')continue;
    if(state.report&&card.querySelector('.quick-attendance')){card.paint('出欠を更新できませんでした。再試行してください。');continue}
    card.innerHTML='<p role="status">出欠を取得できませんでした。</p><button type="button" class="secondary">再試行</button>';
    card.querySelector('button').onclick=()=>card.load();
   }
  }finally{state.loading=false}
 }
 render(){
  if(this.dataset.deepLink==='true'&&!this.linkVerified)return;
  const {report,draft}=this.state;
  const eventOnly=this.mealOnly;
  const meal=this.meal=report.meal||this.meal;
  this.state.saved||=(!eventOnly&&reportValue(report.own,'status')!=='未回答')||reportValue(report.own,'mealStatus')!=='未回答'||!!report.own.comment;
  const expanded=new Set([...this.querySelectorAll('[data-breakdown][open]')].map(el=>el.dataset.breakdown));
  const canManage=report.people&&['admin','editor'].includes(cloud.state.role)&&report.people.every(row=>Array.isArray(row.changes));
  const managing=this.querySelector('[data-manage]')?.open;
  const planned=meal.state==='planned';
  const readOnly=this.dataset.readonly==='true'||(this.dataset.deepLink==='true'&&this.linkAccess!=='open')||report.writable===false||report.archived;
  const unavailable=eventOnly&&this.dataset.main==='true';
  const warning='<p role="status">公演当日の出欠を取得できません。最新に更新しても解消しない場合は、管理者に共通保存の版を確認してください。</p>';
  if(unavailable&&!planned){this.innerHTML=warning;return}
  const instant=eventOnly&&this.dataset.deepLink!=='true'&&this.dataset.readonly!=='true';
  if(instant&&!planned){this.replaceChildren();return}
  const pastMeal=eventOnly&&!planned&&report.people&&report.mealHistory;
  if(eventOnly&&!planned&&!pastMeal){
   this.innerHTML=meal.state==='none'?'':`<p>${esc(meal.name)}：${states[meal.state]}</p>${meal.details?`<p class="memo">${esc(meal.details)}</p>`:''}`;
   return;
  }
  const helperForm=!eventOnly&&canManage&&!readOnly&&report.helpers?this.helperForm():'';
  const card=this.closest('.event-card,.member-home');
  const detail=card||this.closest('#event-dialog');
  const counts=(eventOnly?'':attendanceSummary(report,'status',this.label,planned,true,helperForm))+
   (planned?attendanceSummary(report,'mealStatus',meal.name,!eventOnly,eventOnly):'');
  const group=(field,label)=>`<fieldset class="attendance-group"><legend>${esc(label)}</legend><p data-current="${field}"></p><div class="rsvp-buttons">${answers.map(answer=>`<button type="button" class="secondary" data-field="${field}" value="${answer}">${answer}</button>`).join('')}</div></fieldset>`;
  this.innerHTML=`<section class="quick-attendance ${instant?'event-meal':''}">
   ${unavailable?warning:''}
   ${this.dataset.deepLink==='true'&&readOnly?(this.linkAccess==='unavailable'?'<p role="status">回答の受付状態を確認できません。帳面を再読み込みし、解消しない場合は管理者にお問い合わせください。</p>':'<p>この予定の出欠は受け付けていません。</p>'):''}
   ${eventOnly?(readOnly&&!pastMeal?`<p>${esc(meal.name)}：${esc(report.own.mealStatus)}</p>`:''):readOnly?'<p>保存されている出欠回答（参加実績とは別）</p>'+esc(reportValue(report.own,'status'))+(planned?' ／ '+esc(report.own.mealStatus):'') : group('status',this.label==='稽古'?'出欠':this.label+'の出欠')}
   ${planned&&!readOnly?group('mealStatus',instant?'打ち上げの出欠':this.label+'後の'+meal.name):meal.state==='none'?'':`<p>${esc(meal.name)}：${states[meal.state]}</p>`}
   ${meal.state!=='none'&&meal.details?`<p class="memo">${esc(meal.details)}</p>`:''}
   ${planned&&!readOnly&&this.dataset.canEditMeal==='true'?'<button type="button" class="secondary" data-edit-meal>打ち上げの内容を変更</button>':''}
   ${card&&this.dataset.type==='event'&&planned&&!readOnly&&cloud.can('edit')?`<button class="secondary" type="button" data-card-party="${esc(this.dataset.id)}">打ち上げの内容を変更</button>`:''}
   ${detail&&!pastMeal?counts:''}
   ${card&&!readOnly?`<div class="line-actions">${!eventOnly?lineButton(this.dataset.id,this.label):''}${planned&&this.dataset.type==='event'?lineButton(this.dataset.id,'打ち上げ'):''}</div>`:''}
   ${instant||pastMeal||!Object.hasOwn(report.own,'comment')?'':readOnly?`<p class="memo">自分のコメント：${esc(report.own.comment||'なし')}</p>`:`<label>ひとこと（任意）<textarea maxlength="500" rows="1"></textarea></label>`}
   <p class="attendance-feedback" role="status"></p>
   ${detail||pastMeal?'':counts}
   ${!eventOnly&&!report.helpers&&canManage&&!readOnly?'<p role="status">「その他」を取得できません。共通保存の版を確認してください。</p>':''}
   ${!report.people&&!report.counts?'<span class="attendance-private">出席人数のみ表示しています。</span>':''}
   ${canManage?`<details data-manage><summary>${card?'出欠の管理操作':'管理操作'}</summary><div></div></details>`:''}</section>`;
  const helpers=this.querySelector('[data-helpers]');
  if(helpers){
   const rows=helpers.querySelector('[data-names]');
   const update=()=>{
    const names=Array.from(rows.querySelectorAll('input'),input=>input.value);
    const filled=names.map(name=>name.trim()).filter(Boolean);
    this.state.helpersDraft={names,revision:this.state.helpersDraft?.revision??report.helpers.revision};
    text(helpers,'output',filled.length+'人');
    text(helpers,'[data-hint]',filled.join('\n').length>500?'名前は改行を含めて合計500文字以内にしてください。':'未保存');
   };
   helpers.oninput=update;
   helpers.onclick=event=>{
    if(event.target.matches('[data-add-name]')){
     rows.insertAdjacentHTML('beforeend',this.helperRow(''));
     rows.lastElementChild.querySelector('input').focus();
    }else if(event.target.matches('[data-remove-name]')){
     event.target.parentElement.remove();
     update();
    }
   };
   helpers.onsubmit=event=>{event.preventDefault();void this.saveHelpers()};
  }
  const comment=this.querySelector('textarea');
  if(comment)comment.value=draft.comment??report.own.comment;
  if(comment){
   comment.oninput=event=>{
    this.edit('comment',comment.value);
    clearTimeout(this.state.timer);
    if(!event.isComposing)this.state.timer=setTimeout(()=>this.save(),750);
   };
   comment.onblur=()=>this.save();
  }
  for(const button of this.querySelectorAll('[data-field]'))button.onclick=()=>{
   this.edit(button.dataset.field,button.value);
   void this.save();
  };
  for(const el of this.querySelectorAll('[data-breakdown]'))el.open=expanded.has(el.dataset.breakdown);
  if(managing&&canManage)this.querySelector('[data-manage]').open=true;
  this.paint(this.state.message);
  if(canManage){
   const manage=this.querySelector('[data-manage]');
   const mount=()=>{
    if(!manage.open||manage.dataset.loaded)return;
    manage.dataset.loaded='true';
    this.renderManagement(readOnly&&this.dataset.deepLink==='true');
    this.mountReminder(readOnly||pastMeal);
   };
   manage.addEventListener('toggle',mount);
   mount();
  }
 }
 helperRow(name){
  return `<div><input name="helperName" aria-label="その他の名前" placeholder="名前" maxlength="500" value="${esc(name)}">
   <button type="button" class="secondary" data-remove-name>削除</button></div>`;
 }
 helperForm(){
  const {report,helpersDraft}=this.state;
  const saved=(report.helpers.note||'').split(/\r?\n/).filter(name=>name.trim());
  const names=helpersDraft?.names??(saved.length?saved:['']);
  return `<form data-helpers>
   <strong>その他　<output>${names.filter(name=>name.trim()).length}人</output></strong>
   <small>名前は管理者・編集者のみ閲覧できます。</small>
   ${saved.length!==report.helpers.count?`<small>以前の登録は${esc(report.helpers.count)}人です。名前を確認してください。保存すると入力済みの名前の数に変わります。</small>`:''}
   <div data-names>${names.map(name=>this.helperRow(name)).join('')}</div>
   <button type="button" class="secondary" data-add-name>＋ 名前を追加</button>
   <button type="submit">その他を保存</button>
   <small role="status" data-hint>${helpersDraft?'未保存':''}</small></form>`;
 }
 async saveHelpers(){
  const state=this.state;
  if(!state.helpersDraft||state.busy||state.proxyBusy)return;
  const names=state.helpersDraft.names.map(name=>name.trim()).filter(Boolean);
  const helpers={count:names.length,note:names.join('\n'),revision:state.helpersDraft.revision};
  if(helpers.note.length>500){
   text(this,'[data-hint]','名前は改行を含めて合計500文字以内にしてください。');
   return;
  }
  state.busy=true;state.generation=(state.generation||0)+1;
  for(const el of document.querySelectorAll('notebook-attendance'))if(el.state===state){
   el.paint();
   el.paintManagementBusy();
   for(const input of el.querySelectorAll('[data-helpers] input'))input.disabled=true;
  }
  try{
   const report=await run(this,'Save',{helpers});
   if(!report.helpers||report.helpers.revision!==helpers.revision+1)throw Error('保存結果を確認できません。');
   state.report=report;state.loadedAt=Date.now();delete state.helpersDraft;state.message='保存済み';
  }catch(error){
   state.message='その他を保存できませんでした。'+error.message;
   if(error.message.includes('更新されました')){
    try{
     state.report=await run(this,'Read');
     state.helpersDraft.revision=state.report.helpers.revision;
     state.message+=' 現在の名前メモ：'+state.report.helpers.note;
    }catch{}
   }
  }finally{
   state.busy=false;repaint(state);
   if(state.queued)void this.save();
  }
 }
 edit(field,value){
  const {draft,report,busy}=this.state;
  if(!busy&&value===report.own[field])delete draft[field];
  else{
   if(!(field in draft))this.state.expected[field]=reportValue(report.own,field);
   draft[field]=value;
  }
  if(field==='mealStatus')this.state.mealDraftGeneration=report.mealGeneration??0;
  this.state.message='';
  this.paint();
 }
 paint(message){
  const {draft,report,busy}=this.state;
  for(const field of ['status','mealStatus']){
   const label=this.querySelector(`[data-current="${field}"]`);
   if(!label)continue;
   const current=reportValue(report.own,field);
   const changed=field in draft&&draft[field]!==current;
   label.textContent=!changed&&current==='未回答'?'出欠を選んでください':'自分の回答：'+current+(changed?' ／ 未保存：'+draft[field]:'');
   label.dataset.state=changed?'draft':current==='未回答'?'unanswered':'confirmed';
   for(const button of this.querySelectorAll(`[data-field="${field}"]`)){
    button.disabled=!!this.state.proxyBusy;
    button.setAttribute('aria-pressed',String(button.value===(draft[field]??current)));
    button.toggleAttribute('data-draft',button.value===draft[field]&&draft[field]!==report.own[field]);
   }
  }
  for(const button of this.querySelectorAll('[data-helpers] button'))button.disabled=busy||this.state.proxyBusy;
  const dirty=Object.keys(draft).length>0;
  text(this,'.attendance-feedback',busy?'保存中…':message||(dirty?'未保存の変更があります。':''));
 }
 async save(){
  const state=this.state;
  clearTimeout(state.timer);
  if(drafts.get(this.key)!==state||!Object.keys(state.draft).length)return;
  if(state.busy||state.proxyBusy){state.queued=true;return}
  state.queued=false;
  const submitted={...state.draft,expected:expectedFields(Object.keys(state.draft),state.expected)};
  if(submitted.mealStatus!==undefined)submitted.mealGeneration=state.mealDraftGeneration??0;
  state.busy=true;state.generation=(state.generation||0)+1;this.paint();
  for(const el of document.querySelectorAll('notebook-attendance'))if(el.state===state)el.paintManagementBusy();
  try{
   const result=await run(this,'Save',submitted);
   if(!result?.own)throw Error('保存結果を確認できません。');
   state.report=result;
   state.loadedAt=Date.now();
   for(const field of Object.keys(state.draft))
    if(state.draft[field]===state.report.own[field])delete state.draft[field];
   state.saved=true;state.message=('comment' in submitted&&submitted.comment===result.own.comment?'保存しました ':'保存済み ')+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Tokyo'});
   if(state.report.mealSkipped){clearInactiveMeal(state);state.message=this.label+'の回答・コメントを保存しました。'+inactiveMealMessage;}
   for(const field of Object.keys(state.draft)){
    if(field in submitted)state.expected[field]=reportValue(state.report.own,field);
   }
  }catch(error){
   for(const key of ['status','mealStatus']){
    if(state.draft[key]===submitted[key])delete state.draft[key];
   }
   state.message='保存できませんでした。もう一度押してください'+(error.message?'　'+error.message:'');
   if(changedElsewhere(error)||/取り直されています|受け付けていません/.test(error.message)){
    try{
     state.report=await run(this,'Read');state.loadedAt=Date.now();
     if(changedElsewhere(error)){
      state.expected=expectedFields(Object.keys(state.draft),state.report.own);
      state.message+=' 未保存の回答を確認し、保存する場合はもう一度押してください。';
     }
     if(state.report.meal)clearInactiveMeal(state);
    }catch{}
   }
  }
  finally{
   state.busy=false;
   if(state.queued&&Object.keys(state.draft).length){void this.save();return}
   repaint(state);
  }
 }

 mountReminder(readOnly){
  const root=this.querySelector('[data-manage] div');
  const panel=document.createElement('details');
  panel.innerHTML='<summary>出欠の回答をお願いする</summary><div></div><p role="status"></p><button type="button" class="secondary" data-result>前回の配信結果を確認</button> <button type="button" class="secondary" data-preview>対象人数を確認</button> <button type="button" class="secondary" data-remind hidden>通知を送る</button> <button type="button" class="secondary" data-line>LINEで共有</button> <button type="button" class="secondary" data-copy-link>回答リンクをコピー</button> <button type="button" class="secondary" data-copy-line>LINE用の文をコピー</button>';
  root.append(panel);
  const labels=this.mealOnly?{}:{unanswered:this.label+'の未回答者',undecided:this.label+'の未定者'};
  if(this.meal.state==='planned')Object.assign(labels,{mealUnanswered:this.meal.name+'の未回答者',mealUndecided:this.meal.name+'の未定者'});
  const fields=panel.querySelector('div');
  fields.innerHTML=Object.entries(labels).map(([key,label])=>`<label><input type="checkbox" value="${key}" ${key===(this.mealOnly?'mealUnanswered':'unanswered')?'checked':''}> ${esc(label)} <span></span></label>`).join('');
  const status=panel.querySelector('[role=status]'),send=panel.querySelector('[data-remind]');
  const criteria=()=>[...fields.querySelectorAll(':checked')].map(input=>input.value);
  let confirmed,reviewedOperation;
  function showResult(result){
   const formatGroup=(key,label)=>{
    const names=result[key]||[];
    const count=result[key+'Count']??names.length;
    return label+' '+count+'人'+(names.length?' '+names.join('、'):'')+
     (count>names.length?'（残り'+(count-names.length)+'人の氏名はこの配信記録にありません）':'');
   };
   const parts=result.pending?
    [result.interrupted?'中断':'送信中','受付済み '+(result.acceptedDevices||0)+'端末','受付不明 '+(result.unknownDevices||0)+'端末']:
    ['対象 '+result.target+'人','受付成功 '+result.accepted+'人（'+result.acceptedDevices+'端末）',
     formatGroup('unregistered','未登録'),formatGroup('failed','失敗'),formatGroup('unknown','受付結果不明'),
     formatGroup('partial','一部端末未受付'),'状態変更等により除外 '+result.skipped+'人（'+(result.skippedDevices||0)+'端末）'];
   status.textContent=parts.join('／')+'　'+new Date(result.at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});
  }
  const preview=async()=>{
   send.hidden=true;status.textContent='確認中…';confirmed=null;
   const selected=criteria();
   try{
    const result=await run(this,'Preview',{criteria:selected});
    if(selected.join()!==criteria().join())return;
    for(const input of fields.querySelectorAll('input'))input.nextElementSibling.textContent=result.counts[input.value]+'人';
    status.textContent='通知対象：'+result.target+'人';
    if(result.previous&&(result.previous.pending&&!result.previous.interrupted||reviewedOperation!==result.previous.operation)){
     showResult(result.previous);
     status.append('。新たに依頼する場合は「前回の配信結果を確認」を押してください。');
     return;
    }
    confirmed={criteria:selected,ticket:result.ticket,operation:result.ticket,reviewedOperation};
    send.hidden=!result.target;
    send.textContent=reviewedOperation?'新しい通知を送る':'通知を送る';
   }catch(error){status.textContent=error.message}
  };
  fields.onchange=()=>{confirmed=null;send.hidden=true};
  panel.querySelector('[data-preview]').onclick=preview;
  panel.querySelector('[data-result]').onclick=async()=>{
   confirmed=null;send.hidden=true;
   try{
    const {previous}=await run(this,'ReminderStatus');
    if(!previous){status.textContent='配信履歴はありません。';return}
    showResult(previous);
    if(!previous.pending||previous.interrupted){
     reviewedOperation=previous.operation;
     status.append('。新たに依頼する場合は対象人数を確認してください。');
    }
   }catch(error){status.textContent=error.message}
  };
  if(readOnly){
   panel.querySelector('summary').textContent='通知の配信結果';
   fields.hidden=true;
   panel.querySelector('[data-preview]').hidden=true;
   for(const button of panel.querySelectorAll('[data-line],[data-copy-link],[data-copy-line]'))button.hidden=true;
  }else panel.addEventListener('toggle',()=>{if(panel.open)void preview()});
  send.onclick=async()=>{
   if(!confirmed||send.disabled)return;
   send.disabled=true;status.textContent='送信中…';
   try{showResult(await run(this,'Remind',confirmed))}
   catch(error){status.textContent=error.message+' 前回の配信結果を確認してください。'}
   finally{confirmed=null;reviewedOperation=undefined;send.hidden=true;send.disabled=false}
  };
  const share=()=>{
   const url=attendanceLink(this.dataset.type,this.dataset.id);
   const day=this.dataset.date?this.dataset.date.replaceAll('-','/')+'　':'';
   const label=this.mealOnly?this.meal.name:this.label+(this.meal.state==='planned'?'・'+this.meal.name:'');
   return {url,message:attendanceShareText(day+label,url,this.mealOnly?'':this.dataset.gather)};
  };
  panel.querySelector('[data-line]').onclick=()=>{
   window.open('https://line.me/R/share?text='+encodeURIComponent(share().message),'_blank','noopener,noreferrer');
  };
  panel.querySelector('[data-copy-link]').onclick=()=>copyAttendanceText(share().url.href,panel,status);
  panel.querySelector('[data-copy-line]').onclick=()=>copyAttendanceText(share().message,panel,status);
 }
 renderManagement(linkReadOnly=false){
  const eventOnly=this.mealOnly;
  const {archived}=this.state.report;
  const people=this.state.report.people.map(row=>eventOnly?{...row,changes:row.changes.filter(change=>change.field==='mealStatus')}:row);
  const planned=this.meal.state==='planned';
  const root=this.querySelector('[data-manage] div');
  const roster=people.filter(row=>!row.former);
  const choice=field=>[...answers,'未回答'].map(answer=>`<option>${answer}</option>`).join('');
  // Keep comments here only for people absent from the breakdown (including past meals).
  const managementComment=row=>row.former||eventOnly&&!planned?row.comment:'';
  const changed=people.filter(row=>row.changes.some(change=>!change.confirmed));
  root.innerHTML=`<button type="button" class="secondary" data-refresh-attendance>出欠を更新</button>${changed.length?`<details data-history><summary>回答変更あり：${changed.length}人</summary><div></div>
   ${!linkReadOnly?'<button type="button" class="secondary" data-confirm>確認済みにする</button>':''}</details>`:''}
   ${people.map(row=>managementComment(row)||row.former||!planned&&row.mealStatus&&row.mealStatus!=='未回答'?
    `<p class="memo">${esc(row.name)}：${row.former&&!eventOnly?esc(row.status)+' ':''}${(row.former||!planned)&&row.mealStatus&&row.mealStatus!=='未回答'?esc(this.meal.name)+'（過去：'+esc(row.mealStatus)+'） ':''}${esc(managementComment(row)||'')}</p>`:'').join('')}
   ${linkReadOnly||eventOnly&&!planned||archived||this.state.report.writable===false||this.dataset.readonly==='true'?'':`<form><label>代理回答する会員<select name="memberId" required><option value="">選択してください</option>${roster.map(row=>`<option value="${esc(row.id)}">${esc(row.name)}</option>`).join('')}</select></label>${eventOnly?'':`<label>${this.label}<select name="status"><option value="">変更しない</option>${choice()}</select></label>`}${this.meal.state==='planned'?`<label>${esc(this.meal.name)}<select name="mealStatus"><option value="">変更しない</option>${choice()}</select></label>`:''}<button type="submit" class="secondary">代理回答を保存する</button><p role="status"></p></form>`}`;
  const history=root.querySelector('[data-history]');
  history?.addEventListener('toggle',()=>{
   if(!history.open||history.dataset.loaded)return;
   history.dataset.loaded='true';
   const dateFormat=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'short',timeStyle:'medium'});
   history.querySelector('div').innerHTML=people.map(row=>row.changes.length?`<p>${esc(row.name)}</p><ul>${row.changes.map(change=>{
    const actor=change.reset?'回答リセット（'+esc(change.by)+'）':change.proxy?'代理（'+esc(change.by)+'）':'本人';
    const label=change.field==='mealStatus'?esc(this.meal.name):this.label;
    const time=new Date(change.at);
    return `<li>${Number.isNaN(+time)?'日時不明':esc(dateFormat.format(time))}　${actor}　${label}：${esc(change.before)} → ${esc(change.after)}${change.confirmed?'（確認済み）':''}</li>`;
   }).join('')}</ul>`:'').join('');
  });
  root.querySelector('[data-refresh-attendance]').onclick=()=>this.dataset.deepLink==='true'?this.loadDeepLink():this.load(true);
  const update=async(action,data)=>{
   const {state}=this;
   if(state.busy||state.proxyBusy)return;
   state.proxyBusy=true;
   state.generation=(state.generation||0)+1;
   for(const el of document.querySelectorAll('notebook-attendance'))if(el.state===state)el.paintManagementBusy();
   try{
    state.report=await run(this,action,data);
    state.loadedAt=Date.now();
    if(action==='Save'){state.proxyDraft=null;state.proxyExpected=null;}
    state.message=state.report.mealSkipped?this.label+'の代理回答を保存しました。'+inactiveMealMessage:'';
   }catch(error){
    state.message=error.message;
    if(changedElsewhere(error)||/取り直されています|受け付けていません/.test(error.message)){
     try{
      state.report=await run(this,'Read');state.loadedAt=Date.now();
      if(changedElsewhere(error)&&state.proxyDraft){
       const row=state.report.people.find(person=>person.id===state.proxyDraft.memberId);
       state.proxyExpected=expectedFields(['status','mealStatus'],row);
       state.message+=' 一覧の最新回答と未保存の選択を確認し、保存する場合はもう一度押してください。';
      }
      if(state.report.meal)clearInactiveMeal(state);
     }catch{}
    }
   }finally{
    state.proxyBusy=false;
    repaint(state);
   }
  };
  const confirmButton=root.querySelector('[data-confirm]');
  if(confirmButton)confirmButton.onclick=()=>{
   const ids=changed.flatMap(row=>row.changes.filter(change=>!change.confirmed).map(change=>change.id));
   void update('Confirm',{ids});
  };
  const form=root.querySelector('form');
  if(form){
   const {state}=this;
   this.syncProxyForm();
   form.onchange=event=>{
    if(state.proxyBusy||state.busy)return;
    const {name,value}=event.target;
    if(name==='memberId'){
     state.proxyDraft=value?{memberId:value}:null;
     state.proxyExpected=expectedFields(['status','mealStatus'],people.find(row=>row.id===value));
     state.proxyDraftGeneration=state.report.mealGeneration??0;
    }else if(state.proxyDraft){
     state.proxyDraft[name]=value;
     if(name==='mealStatus')state.proxyDraftGeneration=state.report.mealGeneration??0;
    }
    for(const el of document.querySelectorAll('notebook-attendance'))if(el.state===state)el.syncProxyForm();
   };
   form.onsubmit=event=>{
    event.preventDefault();
    const fields=Object.fromEntries([...new FormData(form)].filter(([,value])=>value));
    const changedFields=['status','mealStatus'].filter(field=>fields[field]!==undefined);
    if(!fields.memberId||!changedFields.length)return;
    fields.expected=expectedFields(changedFields,state.proxyExpected);
    if(fields.mealStatus)fields.mealGeneration=state.proxyDraftGeneration??0;
    void update('Save',fields);
   };
  }

  this.paintManagementBusy();
 }
 syncProxyForm(){
  const form=this.querySelector('[data-manage] form');
  if(!form)return;
  for(const select of form.querySelectorAll('select'))select.value=this.state.proxyDraft?.[select.name]||'';
  form.querySelector('button[type=submit]').disabled=this.state.proxyBusy||this.state.busy||
   !this.state.proxyDraft?.memberId||!['status','mealStatus'].some(field=>form.elements[field]?.value);
 }
 paintManagementBusy(){
  for(const control of this.querySelectorAll('[data-helpers] button,[data-manage] form :is(select,button),[data-confirm],[data-refresh-attendance]'))
   control.disabled=this.state.proxyBusy||this.state.busy;
  if(!this.state.proxyBusy&&!this.state.busy&&this.state.queued)void this.save();
  this.syncProxyForm();

 }
}
customElements.define('notebook-attendance',NotebookAttendance);
