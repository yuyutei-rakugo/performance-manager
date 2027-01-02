// Each modal and nested editor owns one same-document history entry.
(()=>{
 let modeLabel='';
 let owner='',active=false,depth=0,stack=[],moving=false;
 const toggle=()=>{
  if(!owner)return;
  const d=[...dialogs].at(-1);
  if(active&&d?.querySelector('.schedule-editor,#practice-form,.editor-bar:not(.flyer-save-footer)')){
   exit(d,true);
   if(d.open&&d.querySelector('.editor-bar'))return;
  }
  if(active&&d?.querySelector('#audience-form')&&changedInputs(d)){
   if(!confirm('入力した変更を破棄しますか？'))return;
   d.querySelector('#audience-form').reset();
  }
  active=!active;
  apply();
  window.dispatchEvent(new CustomEvent('notebook-mode',{detail:active}));
 };
 function apply(){
  document.body.classList.toggle('standard-view',!active);
  for(const b of document.querySelectorAll('[data-management-mode]')){
   b.hidden=!owner;const label=modeLabel+(active?'中':'');if(b.textContent!==label)b.textContent=label;b.setAttribute('aria-pressed',String(active));
  }
 }
 window.addEventListener('cloud-state',({detail:s})=>{
  const next=s.canEdit?s.user.uid+':'+s.role:'';
  if(next!==owner)active=false;
  owner=next;modeLabel=s.administrator?'管理':'編集';
  apply();
 });
 window.addEventListener('pageshow',event=>{
  if(event.persisted){active=false;apply();window.dispatchEvent(new CustomEvent('notebook-mode',{detail:false}))}
 });
 function bar(dialog){
  const row=document.createElement('nav');
  row.className='return-bar';
  row.innerHTML='<button type="button" class="secondary" data-return>← 戻る</button><button type="button" hidden data-management-mode>管理者</button><button type="button" class="secondary" aria-label="閉じる" data-dismiss>閉じる</button>';
  row.children[1].onclick=toggle;
  const settings=document.createElement('button');
  settings.type='button';settings.className='secondary';settings.textContent='設定';
  settings.dataset.openSettings='';
  settings.setAttribute('aria-haspopup','dialog');
  settings.onclick=()=>{
   if(dialog?.classList.contains('settings-dialog')){exit(dialog,false);return}
   const opener=document.getElementById('settings-open');
   if(opener)opener.click();
   else location.assign('./#settings');
  };
  row.lastChild.before(settings);
  const leave=back=>{
   if(!dialog){
    const link=document.querySelector('.attendance-destination:not([hidden]) [data-back]');
    if(link)link.click();
    else if(back&&document.referrer.startsWith(location.origin+'/')&&history.length>1)history.back();
    else location.assign('./');
   }else exit(dialog,back);
  };
  row.firstChild.onclick=()=>leave(true);
  row.lastChild.onclick=()=>leave(false);
  if(!dialog)row.lastChild.remove();
  if(dialog?.matches('.settings-dialog,#data-dialog,.record-dialog:not(#event-dialog):not(#rehearsal-dialog),.pin-login-dialog,.discard-dialog,.compact-confirm,.reservation-dialog,.flyer-editor')||
     dialog?.querySelector('form:not(#audience-form):not(notebook-attendance form)')||
     !dialog&&location.pathname.endsWith('/admin.html')){
   row.querySelector('[data-management-mode]').remove();
  }
  if(dialog?.matches('.settings-dialog,.quote-reader,.discard-dialog,.compact-confirm,.pin-login-dialog,#data-dialog')){
   settings.remove();row.classList.add('compact-bar');
  }
  if(!dialog&&document.getElementById('opening-quote')){
   row.firstChild.remove();
   settings.insertAdjacentHTML('beforebegin','<button type="button" class="secondary quote-link" aria-haspopup="dialog">名言</button>');
  }
  if(dialog?.matches('.compact-confirm,.discard-dialog')&&
     [...dialog.querySelectorAll('button')].some(button=>button.textContent==='閉じる'||button.textContent==='編集を続ける')){
   row.hidden=true;
   row.replaceChildren();
  }
  return row;
 }
 function changedInputs(dialog){
  return [...dialog.querySelectorAll('#audience-form input,#audience-form textarea,#settings-pin input')].some(e=>e.value!==e.defaultValue);
 }
 function exit(dialog,back){
  if(back&&dialog.returnToPlace?.())return;
  const cancel=back&&dialog.querySelector('#cancel-edit,[data-cancel-edit],#cancel-practices');
  if(cancel){cancel.click();return}
  const pending=[...dialog.querySelectorAll('notebook-attendance')].some(el=>{
   const state=el.state;
   return state&&(state.busy||state.proxyBusy||Object.keys(state.draft).length||
    state.proxyDraft?.status||state.proxyDraft?.mealStatus);
  });
  if((pending||changedInputs(dialog))&&!confirm('入力した変更を破棄しますか？'))return;
  if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
 }
 const root=bar(null);
 document.body.prepend(root);
 // Modules and deferred scripts may finish in either order.
 const opener=document.getElementById('settings-open');
 if(opener)root.querySelector('[data-open-settings]').replaceWith(opener);
 document.body.classList.add('standard-view');
 const dialogs=new Set();
 function sync(){
  for(const d of dialogs)if(!d.open||!d.isConnected){dialogs.delete(d);delete d.dataset.hasDetail}
  for(const d of document.querySelectorAll('dialog[open]:not(#opening-quote)')){
   dialogs.add(d);
   if(!d.querySelector(':scope > .return-bar')){
    d.prepend(bar(d));
    for(const b of d.querySelectorAll(':scope > :not(.return-bar) button')){
     if(b.textContent.trim()==='×')b.hidden=true;
    }
    apply();
   }
  }
  document.body.classList.toggle("has-modal",dialogs.size>0);
  stack=[];
  for(const d of dialogs){
   stack.push(d);
   if(d.querySelector('#practice-form')||d.dataset.hasDetail&&d.querySelector('.schedule-editor'))stack.push(d);
   if(d.querySelector('#event-heading,#attendance')&&!d.querySelector('.schedule-editor'))d.dataset.hasDetail='true';
   if(d.hasPlaceStep?.())stack.push(d);
  }
  if(moving)return;
  if(depth>stack.length&&history.state?.notebookLayer){
   moving=true;history.go(stack.length-depth);return;
  }
  while(depth<stack.length)history.pushState({...history.state,notebookLayer:++depth},'');
 }
 window.addEventListener('popstate',e=>{
  const before=depth;
  depth=e.state?.notebookLayer||0;
  if(!moving&&depth<before&&stack.length)exit(stack.at(-1),true);
  moving=false;sync();
 });
 // Ignore list, countdown and text updates outside modal navigation.
 new MutationObserver(records=>{
  for(const {target,type,addedNodes,removedNodes} of records){
   if(type==='attributes'){
    if(target.matches('dialog')||target.closest('dialog[open]')?.hasPlaceStep)return sync();
   }else if(target.closest?.('dialog[open]')||
    [...addedNodes,...removedNodes].some(node=>node.matches?.('dialog')||node.querySelector?.('dialog')))return sync();
  }
 }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden']});
 sync();
})();
