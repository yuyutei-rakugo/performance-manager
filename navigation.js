// Each modal and nested editor owns one same-document history entry.
(()=>{
 const key='yuitei.management';
 let owner='',active=false,depth=0,stack=[],moving=false;
 const toggle=()=>{
  if(!owner)return;
  const d=[...dialogs].at(-1);
  if(active&&d?.querySelector('.schedule-editor,#practice-form,.editor-bar:not(.flyer-save-footer)')){
   exit(d,true);
   if(d.open&&d.querySelector('.editor-bar'))return;
  }
  if(active&&d?.querySelector('#audience-form')&&changedInputs(d)){
   if(!confirm('保存されていません。戻りますか'))return;
   d.querySelector('#audience-form').reset();
  }
  active=!active;
  try{sessionStorage.setItem(key,active?owner:'')}catch{}
  apply();
 };
 function apply(){
  document.body.classList.toggle('standard-view',!active);
  for(const b of document.querySelectorAll('[data-management-mode]')){
   b.hidden=!owner;b.setAttribute('aria-pressed',String(active));
  }
  for(const el of document.querySelectorAll('#settings-title')){
   const label=active&&owner.endsWith(':admin')?'管理者設定':'設定';
   if(el.textContent!==label)el.textContent=label;
  }
 }
 window.addEventListener('cloud-state',({detail:s})=>{
  owner=s.ready&&s.user?.uid&&['editor','admin'].includes(s.role)?s.user.uid+':'+s.role:'';
  active=false;
  try{
   if(s.ready&&!owner)sessionStorage.removeItem(key);
   active=!!owner&&sessionStorage.getItem(key)===owner;
  }catch{}
  apply();
 });
 function bar(dialog){
  const row=document.createElement('nav');
  row.className='return-bar';
  row.innerHTML='<button type="button" class="secondary" data-return>← 戻る</button><button type="button" hidden data-management-mode>管理者</button><button type="button" class="secondary" aria-label="閉じる" data-dismiss>×</button>';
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
  if((pending||changedInputs(dialog))&&!confirm('保存されていません。戻りますか'))return;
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
  for(const d of document.querySelectorAll('dialog[open]')){
   dialogs.add(d);
   if(!d.querySelector(':scope > .return-bar')){
    d.prepend(bar(d));
    for(const b of d.querySelectorAll(':scope > :not(.return-bar) button')){
     if(b.textContent.trim()==='×')b.hidden=true;
    }
    apply();
   }
  }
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
 new MutationObserver(sync).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden']});
 sync();
})();
