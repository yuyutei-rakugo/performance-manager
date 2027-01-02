import {escapeHtml as esc} from './ui-text.js?v=20270103-notebook';
import {previewFlyerMigration} from './flyer-migration.js?v=20270103-notebook';
import {flyerLocation,flyerLocationInfo,confirmedGoogleShare,plusPosition,googleSharePreview,exactAddressPosition,normalizeLocationAddress,flyerLinkConflicts} from './flyer-locations.js?v=20270103-notebook';
import {startEditor,finishEditor,leaveEditor,guardEditor,editorState} from './editor-dialog.js?v=20270103-notebook';
import {cloud} from './cloud.js?v=20270118-review';

const statuses=['未依頼','依頼済み','掲示済み','今回は見送り'];
const searchName=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-0x60)).replace(/[\s・･〜～ー‐－-]/g,'');
const matchesSearch=(names,query)=>{const words=String(query||'').trim().split(/[\s　]+/).map(searchName).filter(Boolean),text=names.map(searchName).join(' ');return words.every(word=>text.includes(word))};
const compare=new Intl.Collator('ja',{numeric:true,sensitivity:'base'}).compare;
const orderName=row=>row.source?.name===row.name&&row.source.reading?row.source.reading:row.name;
const venueKey=row=>JSON.stringify([row.region,row.name].map(value=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,'')));
const mapUrl=row=>/^https:\/\//.test(flyerLocationInfo(row)?.mapUrl)
 ?flyerLocationInfo(row).mapUrl:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(flyerLocation(row)?.join(',')||flyerLocationInfo(row)?.address||row.region+' '+row.name);
function editorChoice(name,label,values,value){
 const entries=[...new Set([...values,value].filter(Boolean))].sort(compare);
 return `<div><label>${label}<select aria-label="${label}" name="${name}">${entries.map(option=>`<option value="${esc(option)}" ${option===value?'selected':''}>${esc(option)}</option>`).join('')}<option value="">新しく追加</option></select></label><label data-custom-${name} hidden>新しい${label}<input name="${name}New" maxlength="80"></label></div>`;
}
function wireChoice(form,name){
 const select=form.elements[name],field=form.elements[name+'New'];
 const change=()=>{field.parentElement.hidden=!!select.value;field.required=!select.value};
 select.onchange=()=>{change();if(!select.value)field.focus()};change();
 return ()=>select.value||field.value.trim();
}
const options=(values,all)=>[new Option(all,''),...values.map(value=>new Option(value,value))];

let catalogPromise;

const importedCatalogs=new Set();
export function openFlyerVenues(event,addImmediately=false,restoreMap=false){
 if(document.querySelector('.flyer-dialog[open]'))return;
 const dialog=document.createElement('dialog');
 dialog.className='flyer-dialog';dialog.dataset.eventId=event.id;
 dialog.setAttribute('aria-label','チラシ配布・掲示');
 dialog.innerHTML='<div class="dialog-body"><div class="dialog-head"><h2>チラシ配布・掲示</h2><button type="button" data-close-flyers aria-label="閉じる">×</button></div><p></p><p data-add-guide hidden></p><div class="flyer-actions form-actions"><button type="button" class="secondary" data-open-map>地図で見る</button><button type="button" data-add>施設を追加</button></div><p data-message role="status"></p><div class="flyer-quick-filters"><div class="flyer-list-search"><label>登録済みの施設を探す<input type="search" data-search placeholder="施設名を入力" enterkeyhint="search"></label><button type="button" class="primary" data-search-flyers>検索する</button></div><details data-filters><summary>絞り込み</summary><div class="record-filters flyer-filters"><label>地域<select data-region></select></label><label>施設の種類<select data-category></select></label></div></details><div class="flyer-chips" role="group" aria-label="状況で絞り込み"><input type="hidden" data-filter-status></div></div><div data-flyer-migration hidden><button type="button" class="secondary" data-migration-preview>既存施設の共通化を確認</button><div data-migration-plan></div></div><p data-count class="muted" role="status"></p><details class="flyer-tools"><summary>その他の操作</summary><button type="button" data-refresh class="secondary">一覧を更新</button><p data-updated class="muted" role="status"></p><p data-position-count class="muted"></p><div class="flyer-actions form-actions"><label>引き継ぎ元<select data-source></select></label><button type="button" data-carry>選んだ公演から引き継ぐ</button></div></details><button type="button" class="secondary" data-review-places>ピンのない施設</button><section data-map-panel hidden></section><div data-results><details open><summary>要約</summary><div data-totals></div></details><details><summary>明細</summary><div data-list></div></details></div><details><summary>お断りの履歴</summary><ul data-refused></ul></details></div>';
 dialog.querySelector('.dialog-head + p').textContent=event.title;
 const q=selector=>dialog.querySelector(selector);
 const filter=q('[data-filter-status]');
 const details=q('[data-list]').closest('details');
 function showMatches(){details.open=true;redraw()}
 const previous=document.createElement('button');
 previous.type='button';previous.className='secondary';previous.textContent='前回掲示してくれた所';
 previous.setAttribute('aria-pressed','false');
 previous.onclick=()=>{
  previous.setAttribute('aria-pressed',String(previous.getAttribute('aria-pressed')!=='true'));
  showMatches();
 };
 q('.flyer-quick-filters').append(previous);
 let origin;
 const near=document.createElement('button');
 near.type='button';near.className='secondary';near.textContent='現在地から近い順';
 q('.flyer-quick-filters').append(near);
 near.onclick=()=>{
  if(origin){origin=null;near.removeAttribute('aria-pressed');near.textContent='現在地から近い順';redraw();return}
  const fail=()=>{near.disabled=false;near.textContent='現在地を取得できません。再試行'};
  if(!navigator.geolocation)return fail();
  near.disabled=true;
  navigator.geolocation.getCurrentPosition(({coords})=>{
   origin=coords;near.disabled=false;near.textContent='近い順を解除';near.setAttribute('aria-pressed','true');showMatches();
  },fail,{timeout:10000});
 };
 function distance(row){
  if(!origin)return 0;
  const point=flyerLocation(row);
  if(!point)return Infinity;
  const rad=Math.PI/180;
  return Math.sin((point[0]-origin.latitude)*rad/2)**2+
   Math.cos(origin.latitude*rad)*Math.cos(point[0]*rad)*Math.sin((point[1]-origin.longitude)*rad/2)**2;
 }
 for(const value of ['',...statuses]){
  const chip=document.createElement('button');chip.type='button';chip.className='secondary';
  chip.value=value;chip.textContent=value==='今回は見送り'?'見送り':value||'すべて';
  chip.onclick=()=>{filter.value=value;showMatches()};
  filter.parentElement.append(chip);
 }
 q('.flyer-quick-filters').append(q('[data-review-places]'));
 const pinHelp=document.createElement('section');
 pinHelp.innerHTML='<h3>ピンのない施設</h3><p></p>';
 q('[data-review-places]').after(pinHelp);
 q('[data-results]').after(q('.flyer-tools'));
 const message=q('[data-message]'),source=q('[data-source]'),region=q('[data-region]'),category=q('[data-category]');
 const allowed=()=>cloud.state.provider==='apps-script'&&!!cloud.state.role;
 const editing=()=>cloud.can('editing');
 const catalogKey=JSON.stringify([cloud.state.user?.uid,event.id]);
 const identity=cloud.state.user?.uid;
 let data,busy=false,editor,editedId,lastRead=0,refreshQueued=false,reviewOnly=false;
 const rowNodes=new Map(),groupNodes=new Map(),rowMessages=new Map();
 const markRead=()=>{lastRead=Date.now();q('[data-updated]').textContent='最終取得 '+new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Asia/Tokyo'}).format(lastRead);};
 let mapView,mapOpening=false,refusedMarkup;
 const snapshotCatalog=()=>catalogPromise||(catalogPromise=fetch('./flyer-candidates.json?v=20270103-notebook').then(response=>{if(!response.ok)throw Error('施設一覧を読み込めませんでした。');return response.json()}).catch(error=>{catalogPromise=null;throw error}));
 const normalize=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
 const canMapStatus=()=>allowed()&&cloud.state.user?.uid===identity&&!!data&&!data.archived;
 async function request(action,payload={}){
  if(action==='flyerMapStatus'){
   if(!canMapStatus())throw Error('状況を変更できません。');
   const row=data.rows.find(item=>item.id===payload.id);
   if(!row||row.revision!==payload.revision)throw Error('この掲示先は更新されました。');
   return cloud.flyer(action,{eventId:event.id,row:{...row,memo:payload.memo??row.memo},status:payload.status,sharedFacility:!!data.sharedFacilities});
  }
  if(action!=='flyerRead'&&!editing())throw Error('編集モードが必要です。');
  return cloud.flyer(action,{eventId:event.id,...payload});
 }
 let lastRegion;
 const regionKey='flyerRegion:'+identity;
 try{lastRegion=localStorage.getItem(regionKey)}catch{}
 const usageKey='flyerUsage:'+identity;
 let usage={};
 try{usage=JSON.parse(localStorage.getItem(usageKey))||{}}catch{}
 function remember(row){
  const key=venueKey(row);
  usage[key]={count:(usage[key]?.count||0)+1,last:Date.now()};
  try{localStorage.setItem(usageKey,JSON.stringify(usage))}catch{}
 }
 function byUsage(a,b){
  const x=usage[venueKey(a)],y=usage[venueKey(b)];
  return (y?.count||0)-(x?.count||0)||(y?.last||0)-(x?.last||0);
 }
 const drafts=new Map();
 let undo;
 function offerUndo(before,after){
  if(!after||!before.id||before.status===after.status)return;
  undo?.remove();
  const button=document.createElement('button');
  undo=button;
  button.type='button';button.className='secondary flyer-undo';
  button.textContent=after.name+'の状況を元に戻す';
  dialog.querySelector('.dialog-body').prepend(button);
  const timer=setTimeout(()=>button.remove(),7000);
  button.onclick=async()=>{
   if(busy)return;
   clearTimeout(timer);button.remove();
   const ok=await run('flyerMapStatus',{id:after.id,revision:after.revision,status:before.status,memo:after.memo},'状況を元に戻しました。');
   if(!ok)message.scrollIntoView?.({block:'center'});
  };
 }
 function quick(row,{withMemo=false,mapStatus=false}={}){
  const box=document.createElement('div');box.className='flyer-quick';
  if(mapStatus)box.dataset.mapStatus='';
  const feedback=document.createElement('p');feedback.setAttribute('role','status');
  async function save(status,saveMemo=false){
   if(busy||!allowed()||data.archived||!(mapStatus?canMapStatus():editing()))return;
   const {name,region,category}=row;
   const draft=withMemo&&(!mapStatus||saveMemo)?drafts.get(row.id):null;
   if(draft&&draft.revision!==row.revision){feedback.textContent='他の変更があります。メモを確認して入力し直してください。';return}
   const entry={name,region,category,status,memo:draft?.text??row.memo??''};
   const sharedFacility=!!data.sharedFacilities;
   const saved=mapStatus
    ?await run('flyerMapStatus',{id:row.id,revision:row.revision,status,memo:entry.memo},name+'を保存しました。')
    :await run('flyerSave',{id:row.id,revision:row.revision,sharedFacility,entry},name+'を保存しました。');
   if(saved){
    if(draft===drafts.get(row.id))drafts.delete(row.id);
    else if(mapStatus&&!saveMemo){
     const pending=drafts.get(row.id),updated=data.rows.find(item=>item.id===row.id);
     if(pending?.revision===row.revision&&updated&&updated.memo===row.memo)pending.revision=updated.revision;
    }
    offerUndo(row,data.rows.find(item=>item.id===row.id));
    remember(row);
    rowMessages.set(row.id,{text:'保存しました。'});
   }else rowMessages.set(row.id,{text:message.textContent});
   redraw();
  }
  const apply=document.createElement('button');
  apply.type='button';apply.hidden=true;
  apply.onclick=()=>save(apply.value);
  for(const status of statuses){
   const button=document.createElement('button');
   button.type='button';button.className='secondary';button.dataset.quickStatus='';
   button.textContent=status==='今回は見送り'?'見送り':status;
   button.setAttribute('aria-pressed',String(status===row.status));
   button.onclick=()=>{
    for(const choice of box.querySelectorAll('[data-quick-status]'))choice.setAttribute('aria-pressed',String(choice===button));
    apply.hidden=status===row.status;
    apply.value=status;apply.textContent='「'+status+'」で保存';
   };box.append(button);
  }
  box.append(apply);
  if(withMemo){
   const memo=document.createElement('textarea');memo.maxLength=2000;memo.rows=2;
   memo.setAttribute('aria-label','メモ');memo.value=drafts.get(row.id)?.text??row.memo??'';
   const label=document.createElement('label');label.textContent='メモ';label.append(memo);
   memo.oninput=()=>{feedback.textContent='';rowMessages.delete(row.id);drafts.set(row.id,{revision:row.revision,text:memo.value})};
   const button=document.createElement('button');button.type='button';button.dataset.saveMemo='';
   button.textContent='メモを保存';button.onclick=()=>save(row.status,true);box.append(label,button);
  }
  feedback.textContent=rowMessages.get(row.id)?.text||'';box.append(feedback);
  return box;
 }
 function redraw(){
  for(const chip of filter.parentElement.querySelectorAll('button'))chip.setAttribute('aria-pressed',String(filter.value===chip.value));
  const rows=data?.rows||[];
  const excluded=new Set((data?.refused||[]).filter(row=>!row.restoredAt).flatMap(row=>[venueKey(row),...(row.keys||[])]));
  const visibleOnMap=row=>![venueKey(row),...(row.keys||[])].some(key=>excluded.has(key));
  const registered=rows.filter(visibleOnMap);
  const pastDeclines=new Set((data?.declineHistory||[]).filter(log=>log.eventId!==event.id).flatMap(log=>[venueKey(log),...(log.keys||[])]));
  const confirmed=registered.filter(flyerLocation).length;
  q('[data-position-count]').textContent=data?'掲示対象 '+registered.length+'件 ／ 位置確認済み '+confirmed+'件 ／ ピンのない施設 '+(registered.length-confirmed)+'件':'';
  const nextOptions=(select,next)=>{
   const selected=select.value;
   if(JSON.stringify([...select.options].map(item=>[item.value,item.text]))===JSON.stringify(next.map(item=>[item.value,item.text])))return;
   select.replaceChildren(...next);if(next.some(item=>item.value===selected))select.value=selected;
  };
  nextOptions(region,options([...new Set(rows.map(row=>row.region))].sort(compare),'すべての地域'));
  nextOptions(category,options([...new Set(rows.map(row=>row.category))].sort(compare),'すべての施設の種類'));
  nextOptions(source,[new Option('公演を選択',''),...(data?.sources||[]).map(row=>new Option(row.date+' '+row.title,row.id))]);
  const missing=registered.filter(row=>!flyerLocation(row));
  q('[data-review-places]').textContent=reviewOnly?'すべての施設に戻る':'ピンのない施設（'+missing.length+'件）';
  pinHelp.hidden=!reviewOnly;
  pinHelp.querySelector('p').textContent=data?.archived?'転記済みのため場所は変更できません。':editing()?'施設名を押し、「場所を登録・変更」で地図上の位置を指定して保存してください。':cloud.can('edit')?'「管理」または「編集」を押して施設名を選び、「場所を登録・変更」から位置を指定して保存してください。':'場所を登録するには、施設名と住所を管理者・編集者にお知らせください。';
  const match=rows.filter(row=>(!reviewOnly||missing.some(item=>item.id===row.id))&&(!region.value||row.region===region.value)&&(!category.value||row.category===category.value)&&(!filter.value||row.status===filter.value)&&(previous.getAttribute('aria-pressed')!=='true'||[venueKey(row),...(row.keys||[])].some(key=>data?.previousPostedKeys?.includes(key)))&&matchesSearch([row.name,...(row.aliases||[]),...(flyerLocationInfo(row)?.aliases||[])],q('[data-search]').value));
  const scrollTop=dialog.scrollTop;
  if(!mapView)renderList(match,rows,visibleOnMap,pastDeclines);
  q('[data-count]').textContent=data?match.length+'施設':'';
  const refused=(data?.declineHistory||data?.refused||[]).map(row=>`<li><strong>${esc(row.name)}</strong> ／ ${esc(row.eventTitle)} ／ ${esc(row.refusedOn)}${row.memo?`<p class="memo">${esc(row.memo)}</p>`:''}</li>`).join('')||'<li>履歴はありません。</li>';
  const recovery=data?.declineFields&&!data.archived&&editing()?(data.refused||[]).filter(row=>!row.restoredAt):[];
  const restoreMarkup=recovery.map(row=>`<li><button type="button" class="secondary" data-restore-flyer="${esc(row.id)}" data-from="${esc(row.eventId)}">一覧に戻す</button> ${esc(row.region)} ／ ${esc(row.name)}</li>`).join('');
  if(refused+restoreMarkup!==refusedMarkup){q('[data-refused]').innerHTML=refused+restoreMarkup;refusedMarkup=refused+restoreMarkup}
  mapView?.update(match.filter(visibleOnMap),!!data?.archived,busy,rowMessages);
  if(dialog.scrollTop!==scrollTop)dialog.scrollTop=scrollTop;
  updateControls();
 }
 function renderList(match,rows,visibleOnMap,pastDeclines){
  const list=q('[data-list]'),desired=[];
  q('[data-totals]').replaceChildren(...statuses.map(status=>{
   const item=document.createElement('span');
   item.textContent=(status==='今回は見送り'?'見送り':status)+' '+match.filter(row=>row.status===status).length+'件';
   return item;
  }));
  let lastGroup;
  for(const row of match.sort((a,b)=>distance(a)-distance(b)||compare(a.region,b.region)||compare(a.category,b.category)||compare(orderName(a),orderName(b)))){
   const group=JSON.stringify([row.region,row.category]);
   if(!origin&&group!==lastGroup){
    if(!groupNodes.has(group)){const heading=document.createElement('h3');heading.className='flyer-group';heading.textContent=row.region+' ／ '+row.category;groupNodes.set(group,heading)}
    desired.push(groupNodes.get(group));lastGroup=group;
   }
   const mapAllowed=visibleOnMap(row);
   const position=flyerLocationInfo(row);
   const linkConflicts=flyerLinkConflicts(row,rows);
   const aliases=[venueKey(row),...(row.keys||[])];
   const history=aliases.some(key=>pastDeclines.has(key));
   const signature=JSON.stringify([row,editing(),canMapStatus(),!!data.archived,mapAllowed,history,data.declineFields,linkConflicts]);
   let cached=rowNodes.get(row.id);
   if(!cached||cached.signature!==signature){
    const template=document.createElement('template');
    template.innerHTML=`<article class="flyer-item" data-venue-id="${esc(row.id)}" data-status="${statuses.indexOf(row.status)}"><div class="flyer-heading"><span class="flyer-badge">${esc(row.status)}</span><h3><button type="button" class="flyer-card-name" aria-expanded="false">${esc(row.name)}</button>${flyerLocation(row)?'':`<small class="flyer-unlocated" title="${esc(position?.reason||'緯度と経度が登録されていません。')}">位置未確認</small>`}</h3><a class="flyer-map" href="${esc(linkConflicts.length?'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(row.region+' '+row.name):mapUrl(row))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(row.name)}をGoogleマップで検索">地図</a></div>${linkConflicts.length?`<p class="flyer-meta">${esc(linkConflicts.join('・'))}と同じ地図リンクです。施設名で検索して場所を確認してください。</p>`:''}${row.memo?`<p class="memo flyer-visible-memo">${esc(row.memo)}</p>`:''}${history?'<p class="flyer-meta">以前お断りあり</p>':''}<div class="flyer-row-details" hidden>${!editing()||data.archived?'':`<button type="button" class="secondary" data-edit-flyer="${esc(row.id)}">メモ・詳細を編集</button>`}${mapAllowed&&flyerLocation(row)?`<button type="button" class="secondary" data-focus-pin="${esc(row.id)}">地図でこの施設を見る</button>`: ''}<p data-row-message role="status"></p><p class="flyer-meta">${esc(row.region)} ／ ${esc(row.category)}</p>${position?.address?`<p class="flyer-meta">${esc(position.address)}</p>`:''}${!flyerLocation(row)?`<p class="flyer-meta">${esc(position?.reason||'緯度と経度が登録されていません。')}</p>`:''}${!editing()||data.archived?'':`<button type="button" class="secondary" data-find-flyer="${esc(row.id)}">場所を登録・変更</button>`}${row.source?`<p><a href="${esc(row.source.url)}" target="_blank" rel="noopener noreferrer">確認元</a> <time>${esc(row.source.date)}</time></p>`:''}</div></article>`;
    cached={signature,node:template.content.firstElementChild};
    const card=cached.node,details=card.querySelector('.flyer-row-details'),name=card.querySelector('.flyer-card-name');
    const placeAction=details.querySelector('[data-find-flyer]');
    if(placeAction){
     const hide=document.createElement('button');
     hide.type='button';hide.className='secondary';hide.textContent='この公演で非表示にする';
     hide.onclick=async()=>{
      if(!busy&&confirm(row.name+'をこの公演の一覧から非表示にしますか？ 他の公演には残ります。')&&
        await run('flyerHide',{id:row.id,revision:row.revision},'非表示にしました。'))drafts.delete(row.id);
     };
     details.append(hide);
    }
    details.prepend(...card.querySelectorAll('.flyer-unlocated,.flyer-map,.flyer-item > p'));
    if(canMapStatus())details.prepend(quick(row,{mapStatus:!editing(),withMemo:true}));
    function expand(open){
     details.hidden=!open;name.setAttribute('aria-expanded',String(open));
    }
    expand(rowNodes.get(row.id)?.node.querySelector('.flyer-row-details').hidden===false);
    card.onclick=event=>{
     if(event.target.closest('a,[data-find-flyer],.flyer-quick,.flyer-row-details'))return;
     expand(details.hidden);
    };
    rowNodes.set(row.id,cached);
   }
   const feedback=cached.node.querySelector('[data-row-message]'),result=rowMessages.get(row.id);
   if(feedback.dataset.text!==(result?.text||'')){
    feedback.dataset.text=result?.text||'';
    const quickFeedback=cached.node.querySelector('.flyer-quick p');if(quickFeedback)quickFeedback.textContent=result?.text||'';
    feedback.textContent=quickFeedback?'':result?.text||'';
   }
   cached.node.classList.toggle('flyer-just-edited',row.id===editedId);
   desired.push(cached.node);
  }
  const keep=new Set(desired);
  for(const node of [...list.children])if(!keep.has(node))node.remove();
  desired.forEach((node,index)=>{if(list.children[index]!==node)list.insertBefore(node,list.children[index]||null)});
  const ids=new Set(rows.map(row=>row.id));
  for(const id of rowNodes.keys())if(!ids.has(id)){rowNodes.delete(id);rowMessages.delete(id)}
  if(!desired.length&&data){
   const term=q('[data-search]').value.trim();
   list.innerHTML='<p role="status">'+(term?'この条件では、登録済みの施設が見つかりませんでした。別名や表記の違いも考えられます。名前の一部でも探せます。':'条件に合う施設はありません。')+'</p>';
   if(editing()&&term&&!rows.some(row=>searchName(row.name)===searchName(term))&&!data.archived){
    const add=document.createElement('button');add.type='button';add.className='primary';add.dataset.addFromSearch='';add.textContent='「'+term+'」を新しく追加';add.disabled=busy||!allowed();list.append(add);
   }
  }
 }
 function updateControls(){
  const guide=q('[data-add-guide]');
  guide.hidden=editing()||!!data?.archived;
  guide.textContent=cloud.can('admin')?'施設の追加は上の「管理」から':cloud.can('edit')?'施設の追加は上の「編集」から':'施設の追加は編集担当にご依頼ください。';
  q('[data-add]').hidden=source.closest('.flyer-actions').hidden=!editing()||!!data?.archived;
  const available=editing()&&allowed()&&data&&!data.archived&&!busy;
  q('[data-refresh]').disabled=busy||!allowed();
  q('[data-flyer-migration]').hidden=!(data?.migrationRequired===true&&!data?.archived&&editing());
  q('[data-migration-preview]').disabled=busy;
  for(const button of dialog.querySelectorAll('[data-add],[data-save-memo],.flyer-quick textarea,[data-quick-status],[data-edit-flyer],[data-find-flyer],[data-restore-flyer]'))button.disabled=!available;
  for(const button of dialog.querySelectorAll('[data-map-status] :is(button,textarea)'))button.disabled=busy||!canMapStatus();
  source.disabled=!available;region.disabled=category.disabled=busy;
  q('[data-close-flyers]').disabled=busy;
  q('[data-carry]').disabled=!available||!source.value;
 }
 async function run(action,body={},success=''){
  if(busy||!allowed())return;
  busy=true;updateControls();
  message.textContent=action==='flyerRead'?'読み込み中…':'保存中…';
  try{
   const next=await request(action,body);
   if(!dialog.open)return;
   data=next;markRead();redraw();message.textContent=success;return true;
  }catch(error){if(dialog.open){redraw();message.textContent=(action==='flyerRead'?'最新の情報を取得できませんでした。':'保存を確認できませんでした。')+error.message+' 「一覧を更新」で確認してから、もう一度お試しください。'}return false;}
  finally{busy=false;if(dialog.open){redraw();if(refreshQueued&&!editor?.open)void refreshRead()}}
 }
 function reportEditIssue(text){
  message.textContent=text;
  message.scrollIntoView({block:'center'});
 }
 function edit(row={},openPlace=false){
  if(!allowed()||!data)return reportEditIssue('施設一覧を読み込めません。一覧を更新してください。');
  if(data.archived)return reportEditIssue('転記済みの公演は編集できません。');
  if(!editing())return reportEditIssue(cloud.can('edit')
   ?'編集するには上部の「'+(cloud.can('admin')?'管理':'編集')+'」を押してください。'
   :'施設の編集には編集者または管理者の権限が必要です。');
  if(busy)return reportEditIssue('処理中です。少し待ってからもう一度お試しください。');
  const position=flyerLocationInfo(row);
  editor=document.createElement('dialog');
  editor.setAttribute('aria-label','掲示先を編集');
  editor.dataset.discardLabel='変更を破棄して一覧に戻る';
  editor.innerHTML=`<div class="dialog-body"><h2>${row.id?'状況を変更':'施設を追加'}</h2>${row.id?`<p class="flyer-editor-name">${esc(row.name)}</p>`:''}<form><div class="editor-bar"><div class="form-actions"><button type="submit" class="primary">変更を保存する</button><button type="button" data-cancel class="secondary">一覧に戻る</button></div><p data-editor-status role="status" hidden></p></div><fieldset class="flyer-choices"><legend>状況（１つ選択）</legend>${statuses.map((status,i)=>`<label class="flyer-choice flyer-status" data-status="${i}"><input type="radio" name="status" value="${status}" ${(row.status||statuses[0])===status?'checked':''} required><span>${status==='今回は見送り'?'見送り':status}</span></label>`).join('')}</fieldset>${data.declineFields?`<label class="flyer-decline" data-decline-field><input type="checkbox" name="declined" ${row.declined?'checked':''}>過去または今回、お断りがあったため見送り</label>`:''}<label>自由メモ（任意・この公演のみ）<textarea name="memo" aria-label="自由メモ（任意）" maxlength="2000" rows="4"></textarea></label><details class="quick-help" ${row.id?'':'open'}><summary>施設名・地域・施設の種類</summary><label>施設名<input name="name" required maxlength="120" value="${esc(row.name)}"></label>${data.sharedFacilities?(!row.id||row.facilityId?'<p class="muted">施設情報は他の公演にも反映されます。</p>':!row.source?'<p class="muted">この施設は共通化前です。管理者が一覧で共通化を確認できます。</p>':''):'<p class="muted">共通保存の更新までは、この公演に保存されます。</p>'}${editorChoice('region','地域',['銚子市','神栖市',...(data.regions||[]),...data.rows.map(item=>item.region)],row.region||region.value||lastRegion||'神栖市')}${editorChoice('category','施設の種類',data.categories,row.category||category.value||'その他')}<button type="button" class="secondary" data-find-place>場所を探す</button><div data-place-results aria-live="polite"></div></details><details ${row.id&&!flyerLocation(row)?'open':''}><summary>住所・地図の位置</summary><button type="button" class="secondary" data-pick-place>地図上で位置を指定</button><div data-picker></div><label>住所<input name="address" maxlength="250" value="${esc(position?.address)}"></label><button type="button" class="secondary" data-search-address>住所を地図で確認</button> <button type="button" class="secondary" data-locate-address>完全一致する住所から座標を入れる</button><p data-address-result role="status"></p><label>地図URL<input name="mapUrl" type="url" maxlength="1000" value="${esc(position?.mapUrl)}"></label><p class="muted">住所や地図リンクだけも保存できます。ピンを表示するには、ピンの座標が入った地図URL、または緯度・経度を入力してください。</p><label>緯度<input name="lat" type="number" min="-90" max="90" step="any" value="${esc(position?.lat)}"></label><label>経度<input name="lng" type="number" min="-180" max="180" step="any" value="${esc(position?.lng)}"></label></details></form></div>`;
  const form=editor.querySelector('form');
  // Keep the common location task visible, before status and optional metadata.
  const facilityDetails=form.querySelector('.quick-help');
  const locationDetails=form.querySelector('[data-picker]').closest('details');
  const placeSection=document.createElement('section');
  placeSection.className='flyer-place-steps';
  placeSection.innerHTML='';
  placeSection.append(form.elements.name.closest('label'),form.elements.region.closest('div'),form.querySelector('[data-find-place]'),form.querySelector('[data-place-results]'));
  const pinStatus=document.createElement('p');pinStatus.setAttribute('role','status');
  const searchCredit=document.createElement('p');searchCredit.className='muted';
  searchCredit.innerHTML='<small>施設検索：© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a></small>';
  placeSection.append(pinStatus,searchCredit);
  locationDetails.open=false;
  locationDetails.querySelector('summary').textContent='住所・地図から指定';
  const coordinates=document.createElement('details');
  coordinates.innerHTML='<summary>詳細入力（地図URL・緯度・経度）</summary>';
  for(const name of ['mapUrl','lat','lng'])coordinates.append(form.elements[name].closest('label'));
  locationDetails.querySelector('.muted').remove();locationDetails.append(coordinates);
  placeSection.append(locationDetails);
  const googleButton=document.createElement('button');
  googleButton.type='button';googleButton.className='secondary';googleButton.textContent='Googleマップで開く';
  const linkInput=placeSection.querySelector('[name=mapUrl]');
  const linkLabel=linkInput.closest('label');
  linkLabel.firstChild.textContent='Googleマップの共有リンク（任意）';
  linkInput.placeholder='コピーしたリンクを貼り付け';linkInput.autocomplete='off';linkInput.spellcheck=false;
  const pasteLink=document.createElement('button');pasteLink.type='button';pasteLink.className='secondary';pasteLink.textContent='貼り付け';
  const lookupLink=document.createElement('button');lookupLink.type='button';lookupLink.className='secondary';lookupLink.textContent='リンクから場所を確認';
  const linkMessage=document.createElement('p');linkMessage.setAttribute('role','status');
  const shareSection=document.createElement('section');shareSection.className='flyer-share-link';
  shareSection.append(googleButton,linkLabel,pasteLink,' ',lookupLink,linkMessage);
  placeSection.prepend(shareSection);
  if(!data.googleShare)linkMessage.textContent='短縮リンクの読み取りは共通保存の更新後に使えます。';
  const previewButton=document.createElement('button');
  previewButton.type='button';previewButton.className='secondary';previewButton.textContent='地図で指定';
  const preview=document.createElement('div');preview.className='flyer-inline-map';
  const fallback=document.createElement('details');fallback.className='flyer-place-fallback';
  fallback.innerHTML='<summary>その他の登録方法</summary>';
  const manualFields=[...placeSection.children].filter(child=>child!==shareSection&&child!==locationDetails);
  fallback.append(...manualFields,previewButton,locationDetails);placeSection.append(fallback);
  let searchTimer,searchRequest,autoSearch=false;
  const stopSearch=()=>{clearTimeout(searchTimer);searchRequest?.abort()};
  editor.addEventListener('close',stopSearch,{once:true});
  const suggestions=document.createElement('div');suggestions.className='flyer-suggestions';
  const results=placeSection.querySelector('[data-place-results]');
  {
   form.querySelector('.editor-bar').after(placeSection);
   const nameLabel=form.elements.name.closest('label');
   nameLabel.firstChild.textContent='1. 施設名（打つと候補が出ます）';
   form.elements.name.setAttribute('aria-label','施設名');
   const here=document.createElement('button');here.type='button';here.className='secondary';here.dataset.currentPlace='';here.textContent='現在地から登録';
   const placeTitle=document.createElement('strong');placeTitle.textContent='2. 場所';
   const controls=document.createElement('div');controls.className='flyer-location-buttons';
   const toggle=document.createElement('button');toggle.type='button';toggle.className='secondary';toggle.textContent='Googleマップのリンクを貼る';
   shareSection.hidden=true;
   toggle.onclick=()=>{shareSection.hidden=!shareSection.hidden;if(!shareSection.hidden){googleButton.hidden=false;linkInput.focus()}};
   controls.append(here,previewButton);
   toggle.className='secondary link-assist';
   const regionSearch=document.createElement('div');regionSearch.className='place-search-row';
   regionSearch.append(form.elements.region.closest('div'),form.querySelector('[data-find-place]'));
   googleButton.textContent='Googleマップで探す';googleButton.hidden=true;
   placeSection.prepend(nameLabel,regionSearch,suggestions,results,placeTitle,controls);
   controls.after(pinStatus);
   fallback.querySelector('summary').textContent='詳しく入力（任意）';
   fallback.append(facilityDetails);
   for(const group of [locationDetails,coordinates,facilityDetails]){
    group.querySelector('summary').remove();group.replaceWith(...group.children);
   }
   fallback.append(form.elements.memo.closest('label'));
   pinStatus.after(toggle,shareSection);
   form.append(fallback);
   form.querySelector('legend').textContent='3. 状況';
   autoSearch=true;
   const suggest=()=>{
    const term=form.elements.name.value.trim();
    stopSearch();
    suggestions.replaceChildren();results.replaceChildren();googleButton.hidden=true;
    if(!term||(!row.id&&linkInput.value))return;
    const matches=data.rows.filter(item=>item.id!==row.id&&matchesSearch([item.name,item.source?.reading,...(item.aliases||[]),...(flyerLocationInfo(item)?.aliases||[])],term)).sort(byUsage);
    if(!matches.length){
     results.textContent='候補を検索中…';
     searchTimer=setTimeout(()=>{if(form.isConnected)search.click()},400);
    }
    for(const item of matches.slice(0,term?8:3)){
     const button=document.createElement('button');button.type='button';button.className='secondary';
     button.textContent=item.name+'（'+item.region+'）';
     button.onclick=()=>{
      if(busy)return;
      const select=()=>{finishEditor(editor);editor.close();edit(item,true)};
      if(form.elements.memo.value||form.elements.address.value||form.elements.category.value!=='その他'||positionChosen||linkInput.value||form.elements.status.value!==statuses[0])leaveEditor(editor,select);
      else select();
     };
     suggestions.append(button);
    }
   };
   form.elements.name.addEventListener('input',suggest);linkInput.addEventListener('input',suggest);
   if(!row.id&&form.elements.name.value)suggest();
   here.onclick=()=>{
    if(linkPreview){linkPreview=false;backToSearch.click()}
    if(!navigator.geolocation){pinStatus.textContent='この端末では現在地を取得できません。';return}
    const before=[linkInput.value,form.elements.lat.value,form.elements.lng.value].join('|');
    here.disabled=true;pinStatus.textContent='現在地を確認しています…';
    navigator.geolocation.getCurrentPosition(async({coords})=>{
     here.disabled=false;
     if(!form.isConnected||busy||!confirmation.hidden||before!==[linkInput.value,form.elements.lat.value,form.elements.lng.value].join('|'))return;
     const xy=[coords.latitude,coords.longitude];
     removePreview?.();removePreview=null;(previewButton.closest('.flyer-location-buttons')||previewButton).after(preview);
     adjustPin(xy);
     try{
      const {mountPlacePicker}=await import('./flyer-place-picker.js?v=20270118-review');
      removePreview=await mountPlacePicker(preview,xy,()=>{},{...adjustableMap,userPosition:coords});
      previewButton.textContent='地図を閉じる';
      preview.scrollIntoView?.({block:'nearest'});
     }catch{preview.textContent='地図を開けませんでした。現在地は選択済みです。'}
    },()=>{here.disabled=false;pinStatus.textContent='現在地を取得できません。地図で指定できます。'},{timeout:10000,maximumAge:30000});
   };
   if(openPlace)editor.querySelector('h2').textContent='場所を登録・変更';
  }
  form.elements.name.placeholder='施設名を入力';form.elements.name.enterKeyHint='search';
  form.elements.memo.rows=2;
  const topBar=form.querySelector('.editor-bar');
  if(facilityDetails.querySelector('summary'))facilityDetails.querySelector('summary').textContent='施設の種類・施設の共有について';
  facilityDetails.open=false;
  const updatePinStatus=()=>{
   const hasPin=form.elements.lat.value!==''&&form.elements.lng.value!=='';
   pinStatus.textContent=hasPin?'✓ ピンの位置を選択済み。最後に保存してください。':form.elements.mapUrl.value.trim()?'リンクは保存できます。ピンは未設定のため、ピンのない施設に残ります。':autoSearch?'':'施設名だけで登録できます。場所の設定は任意です。';
  };
  form.elements.memo.value=row.memo||'';
  const declineField=form.querySelector('[data-decline-field]');
  const updateStatus=()=>{if(declineField){declineField.hidden=form.elements.status.value!=='今回は見送り';form.elements.declined.disabled=declineField.hidden}};
  form.addEventListener('change',updateStatus);updateStatus();
  const readRegion=wireChoice(form,'region'),readCategory=wireChoice(form,'category');
  form.elements.region.addEventListener("change",()=>{
   lastRegion=readRegion();
   try{localStorage.setItem(regionKey,lastRegion)}catch{}
  });
  const search=form.querySelector('[data-find-place]');
  const picker=form.querySelector('[data-picker]');
  let removePicker,positionChosen=false,candidateSelection,adjustedPin;
  const savedPin=flyerLocation(row);
  const preservedPin=()=>adjustedPin||savedPin;
  const adjustPin=([lat,lng])=>{
   adjustedPin=[lat,lng];
   const checkedCandidate=candidateSelection;
   usePlace(lat,lng,undefined,true);
   candidateSelection=checkedCandidate;
  };
  const adjustableMap={inline:true,onMove:adjustPin};
  const confirmation=document.createElement('section');confirmation.className='flyer-confirmation';confirmation.hidden=true;
  const confirmationStep=document.createElement('strong');
  confirmationStep.textContent='2. 場所';
  const confirmationTitle=document.createElement('h3'),confirmationAddress=document.createElement('p');
  const rename=document.createElement('button');rename.type='button';rename.className='secondary';rename.hidden=true;
  const registeredName=document.createElement('p');registeredName.hidden=true;
  const backToSearch=document.createElement('button');backToSearch.type='button';backToSearch.className='secondary';backToSearch.textContent='検索に戻る';
  const changePlace=document.createElement('button');changePlace.type='button';changePlace.className='secondary';changePlace.textContent='場所を変更';
  const approve=document.createElement('button');approve.type='button';approve.className='secondary';approve.textContent='この位置を使う';
  let linkPreview=false;
  approve.onclick=()=>{
   if(!form.elements.name.value.trim()){form.elements.name.focus();return}
   linkPreview=false;backToSearch.click();
   form.querySelector('.flyer-choices').scrollIntoView?.({block:'center'});
  };
  confirmation.append(confirmationTitle,confirmationStep,confirmationAddress,registeredName,rename,preview,changePlace,backToSearch);
  placeSection.append(confirmation);
  function showConfirmation(candidate,fromLink=false){
   linkPreview=fromLink;
   editor.classList.add('flyer-confirming');confirmation.hidden=false;confirmationTitle.textContent=(fromLink?'':'1. 施設名　')+candidate.name;confirmationAddress.textContent=candidate.address||'住所は地域データに未収録です。';
   registeredName.hidden=rename.hidden=!candidate.name||form.elements.name.value===candidate.name;
   registeredName.textContent='現在の登録名：'+form.elements.name.value;
   rename.textContent='施設名を「'+candidate.name+'」に変更';
   rename.onclick=()=>{form.elements.name.value=candidate.name;candidateSelection={name:candidate.name,region:readRegion()};registeredName.textContent='保存する名前：'+candidate.name;rename.hidden=true;form.dispatchEvent(new Event('input',{bubbles:true}))};
   for(const child of placeSection.children)if(child!==confirmation)child.hidden=!(fromLink&&(child===shareSection||child.classList.contains('link-assist')||child===fallback||child.contains(form.elements.name)||child.classList.contains('flyer-location-buttons')));
   editor.querySelector('h2').textContent='この施設ですか？';
  }
  backToSearch.onclick=()=>{
   if(linkPreview){
    editor.classList.remove('flyer-confirming');confirmation.hidden=true;
    linkInput.value=position?.mapUrl||'';
    resetLink();
   }
   editor.classList.remove('flyer-confirming');confirmation.hidden=true;for(const child of placeSection.children)if(child!==confirmation)child.hidden=false;
   if(autoSearch||openPlace){shareSection.hidden=true;googleButton.hidden=true}
   removePreview?.();removePreview=null;preview.replaceChildren();previewButton.textContent='地図で指定';
   editor.querySelector('h2').textContent=row.id?'場所を登録・変更':'施設を追加';
  };
  editor.hasPlaceStep=()=>!confirmation.hidden||!!removePreview||!!removePicker;
  editor.returnToPlace=()=>{
   if(!confirmation.hidden)backToSearch.click();
   else if(removePreview)previewButton.click();
   else if(removePicker)pickButton.click();
   else return false;
   return true;
  };
  changePlace.onclick=()=>{linkPreview=false;backToSearch.click();fallback.open=true;previewButton.click()};
  function usePlace(lat,lng,address,keepLink=false){
   setPinSave(false);
   candidateSelection=null;positionChosen=true;linkChoicePending=false;
   [form.elements.lat.value,form.elements.lng.value]=[lat,lng];
   if(linkProblem){linkProblem='';linkMessage.textContent='';keepLink=false}
   if(!keepLink)form.elements.mapUrl.value='';
   if(address!==undefined)form.elements.address.value=address;
   updateAddressButton();updatePinStatus();
   form.dispatchEvent(new Event('input',{bubbles:true}));
  }
  search.textContent='施設名で場所を検索';search.className='secondary';
  googleButton.onclick=()=>{
   const name=form.elements.name.value.trim();
   if(!name&&!form.elements.address.value.trim()){window.open('https://www.google.com/maps','_blank','noopener,noreferrer');return}
   window.open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([name,readRegion(),form.elements.address.value.trim()].filter(Boolean).join(' ')),'_blank','noopener,noreferrer');
  };
  let linkProblem='',resolvingLink=false,linkSearchAbort,linkChoicePending=false;
  const linkCandidates=document.createElement('div');
  linkCandidates.setAttribute('aria-live','polite');
  shareSection.append(linkCandidates);
  editor.addEventListener('close',()=>linkSearchAbort?.abort(),{once:true});
  let autoName='';
  linkInput.addEventListener('paste',event=>{
   const text=event.clipboardData?.getData('text')?.trim();
   const url=text?.match(/https:\/\/[^\s]+/)?.[0];
   if(!url&&!plusPosition(text||''))return;
   event.preventDefault();linkInput.value=url||text;
   linkInput.dispatchEvent(new Event('input',{bubbles:true}));
  });
  function linkFailure(reason){
   linkProblem=reason+' リンクを貼り直すか、「地図で指定」で施設の位置を押してください。';
   linkMessage.textContent=linkProblem;
   editorState(form,linkProblem);
  }
  function resetLink(){
   setPinSave(false);
   resolvingLink=false;lookupLink.disabled=false;linkProblem='';
   if(linkPreview)adjustedPin=null;
   previewButton.textContent='地図で指定';
   if(!row.id&&autoName===form.elements.name.value)form.elements.name.value='';
   autoName='';
   if(!row.id&&candidateSelection)adjustedPin=null;
   linkSearchAbort?.abort();linkCandidates.replaceChildren();linkChoicePending=false;
   if(linkPreview||candidateSelection&&positionChosen&&!adjustedPin){
    candidateSelection=null;positionChosen=false;
    form.elements.lat.value=position?.lat??'';form.elements.lng.value=position?.lng??'';
    form.elements.address.value=position?.address||'';
    removePreview?.();removePreview=null;preview.replaceChildren();
   }
   linkPreview=false;
   linkMessage.textContent='';
   updatePinStatus();
  }
  linkInput.addEventListener('input',()=>{
   resetLink();
   if(!confirmation.hidden){backToSearch.click();shareSection.hidden=false;googleButton.hidden=false}
   const pasted=linkInput.value.trim();
   if(plusPosition(pasted))linkInput.value='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(pasted);
   if(pasted)void lookupLink.onclick();
  });
  pasteLink.onclick=async()=>{
   try{
    const copied=(await navigator.clipboard.readText()).trim();
    const url=copied.match(/https:\/\/[^\s]+/)?.[0];
    if(!url&&!plusPosition(copied))throw Error();
    linkInput.value=url||copied;
    linkInput.dispatchEvent(new Event('input',{bubbles:true}));

   }catch{linkInput.focus();linkMessage.textContent='自動で貼り付けられませんでした。入力欄を長押しするか、貼り付け操作をしてください。'}
  };
  lookupLink.onclick=async()=>{
   const url=linkInput.value.trim();
   if(!url){linkInput.focus();linkMessage.textContent='共有リンクを貼り付けてください。';return}
   if(linkPreview){resetLink();backToSearch.click();shareSection.hidden=false;googleButton.hidden=false}
   linkSearchAbort?.abort();linkProblem='';resolvingLink=true;lookupLink.disabled=true;linkMessage.textContent='リンクを確認しています…';
   const lookup=new AbortController();linkSearchAbort=lookup;
   const isCurrent=()=>form.isConnected&&!lookup.signal.aborted&&linkInput.value.trim()===url;
   linkCandidates.replaceChildren();linkChoicePending=false;
   try{
    const confirmedLink=confirmedGoogleShare(url);
    const short=['maps.app.goo.gl','goo.gl'].includes(new URL(url).hostname);
    let remote;
    if(short&&data.googleShare){
     try{remote=await request('flyerResolveGoogleLink',{url})}
     catch{if(isCurrent())linkFailure('短縮リンクを開けませんでした。');return}
    }
    const resolved=remote?.expandedUrl?googleSharePreview(remote.expandedUrl):remote||confirmedLink||googleSharePreview(url);
    if(!isCurrent())return;
    const conflicts=flyerLinkConflicts({...row,location:{mapUrl:url}},data.rows);
    if(conflicts.length){linkMessage.textContent=conflicts.join('・')+'と同じリンクが登録済みです。一覧で確認してください。';return}
    const name=resolved.name||form.elements.name.value.trim();
    const address=resolved.address||confirmedLink?.address||'';
    if(!row.id&&resolved.name){autoName=resolved.name;form.elements.name.value=autoName}
    if(!name){form.elements.name.focus()}
    linkMessage.textContent='住所と施設名から地図の位置を探しています…';
    const {resolveFlyerLinkPosition}=await import('./flyer-link-geocode.js?v=20270103-notebook');
    if(!isCurrent())return;
    const candidates=await resolveFlyerLinkPosition({...resolved,name,address},{known:confirmedLink,region:readRegion(),signal:lookup.signal});
    if(!isCurrent())return;
    if(!candidates.length){
     linkFailure(address?'住所に一致する位置が見つかりませんでした。':'リンクに施設の座標や住所が含まれていません。');
     return;
    }
    const showLinkPin=async candidate=>{
     if(!isCurrent())return;
     const {mountPlacePicker}=await import('./flyer-place-picker.js?v=20270118-review');
     if(!isCurrent())return;
     const approximate=candidate.quality==='approximate';
     const initial=[candidate.lat,candidate.lng];
     const pinAddress=address||candidate.address||form.elements.address.value;
     removePreview?.();removePreview=null;preview.replaceChildren();
     linkCandidates.replaceChildren();
     adjustedPin=null;
     linkChoicePending=true;
     confirmation.append(preview,changePlace,backToSearch);
     approve.remove();
     showConfirmation({name,address:pinAddress},true);
     const instruction=approximate?'概略ピンのまま保存できます。直すときは地図を押してください。':'ピンの位置を確認して保存してください。違う場合は地図上で正しい場所を押してください。';
     confirmationAddress.textContent=pinAddress||candidate.source;
     if(savedPin)confirmationAddress.textContent+='（保存すると登録済みの位置を更新します）';
     linkMessage.textContent='';
     const commitPin=xy=>{
      if(!isCurrent())return;
      if(!row.id&&candidate.region&&[...form.elements.region.options].some(option=>option.value===candidate.region)){
       form.elements.region.value=candidate.region;
       form.elements.region.dispatchEvent(new Event('change'));
      }
      usePlace(...xy,pinAddress,true);
      candidateSelection={name:form.elements.name.value.trim(),region:readRegion()};
     };
     const dispose=await mountPlacePicker(preview,initial,()=>{},{inline:true,instruction,onMove:(xy,{restored=false}={})=>{
      if(!isCurrent())return;
      adjustedPin=xy;
      commitPin(xy);
      setPinSave(true,approximate&&restored);
     }});
     if(!isCurrent()){dispose();return}
     removePreview=dispose;
     commitPin(initial);
     setPinSave(true,approximate);
     if(!form.elements.name.value.trim()){linkMessage.textContent='施設名を入力してください。';form.elements.name.focus()}
     else confirmationStep.scrollIntoView?.({block:'start'});
    };
    if(candidates.length===1){
     await showLinkPin(candidates[0]);
    }else{
     linkChoicePending=true;
     linkMessage.textContent='位置候補が複数あります。施設に合う候補を選んでください。';
     for(const candidate of candidates){
      const button=document.createElement('button');
      button.type='button';button.className='secondary';
      button.textContent=(candidate.quality==='approximate'?'概略位置を地図で確認':'この候補を地図で確認')+' ／ '+(candidate.address||address||name)+'（'+candidate.source+'）';
      button.onclick=()=>void showLinkPin(candidate).catch(()=>{if(isCurrent())linkFailure('地図を開けませんでした。')});
      linkCandidates.append(button);
     }
    }
   }catch(error){
    if(!isCurrent())return;
    if(!confirmation.hidden){preview.textContent='地図を開けませんでした。「場所を変更」で開き直してください。';linkFailure('地図を開けませんでした。')}
    else if(error.message.startsWith('位置の検索先'))linkFailure('位置の検索先につながりませんでした。');
    else if(error.message.startsWith('短縮リンク'))linkFailure('短縮リンクの読み取りには共通保存の更新が必要です。');
    else linkFailure('Googleマップの共有リンクを読み取れませんでした。');
   }finally{if(linkSearchAbort===lookup){resolvingLink=false;lookupLink.disabled=false}}
  };
  let removePreview;
  previewButton.onclick=async()=>{
   (previewButton.closest('.flyer-location-buttons')||previewButton).after(preview);preview.hidden=false;
   if(previewButton.disabled)return;
   if(linkPreview){linkPreview=false;backToSearch.click()}
   if(linkProblem&&removePreview){removePreview();removePreview=null}
   if(removePreview){removePreview();removePreview=null;preview.replaceChildren();previewButton.textContent='地図で指定';return}
   previewButton.disabled=true;previewButton.textContent='地図を読み込み中…';preview.textContent='地図を読み込んでいます…';preview.scrollIntoView?.({block:'nearest'});
   try{
    const {mountPlacePicker}=await import('./flyer-place-picker.js?v=20270118-review');
    const xy=form.elements.lat.value!==''&&form.elements.lng.value!==''?[Number(form.elements.lat.value),Number(form.elements.lng.value)]:null;
    removePreview=await mountPlacePicker(preview,xy,([lat,lng])=>{usePlace(lat,lng,undefined,true);results.textContent='ピンの位置を選びました。最後に保存してください。'},{onMove:adjustPin});
    previewButton.textContent='地図を閉じる';preview.querySelector('.flyer-map-canvas')?.scrollIntoView?.({block:'nearest'});
   }catch{preview.textContent='地図を開けませんでした。もう一度押すと再試行できます。施設だけ先に登録しても構いません。';previewButton.textContent='地図をもう一度開く'}
   finally{previewButton.disabled=false}
  };
  editor.addEventListener('close',()=>removePreview?.(),{once:true});
  form.elements.name.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();if(!suggestions.childElementCount)search.click()}});
  search.onclick=async()=>{
   const name=form.elements.name.value.trim(),region=readRegion();
   if(!name||!region){results.textContent='施設名と地域を入力してください。';return}
   stopSearch();searchRequest=new AbortController();
   const {signal}=searchRequest;
   const latest=()=>form.isConnected&&!signal.aborted&&name===form.elements.name.value.trim()&&region===readRegion();
   results.textContent='候補を検索中…';
   try{
    const {searchPlaces,showPlaceCandidates}=await import('./flyer-search.js?v=20270103-notebook');
    if(!latest())return;
    const seen=new Set();
    const local=[...[...data.rows].sort(byUsage),...await snapshotCatalog().catch(()=>[])].filter(item=>item.region===region&&matchesSearch([item.name,...(item.aliases||[]),...(flyerLocationInfo(item)?.aliases||[])],name)).flatMap(item=>{
     const location=flyerLocationInfo(item),xy=flyerLocation(item),key=JSON.stringify([item.name,xy]);
     if((!xy&&(!item.id||row.id))||seen.has(key))return [];seen.add(key);
     return [{name:item.name,region:item.region,category:item.category,address:location?.address||'',lat:xy?.[0],lng:xy?.[1],registered:data.rows.some(saved=>saved.id===item.id)}];
    }).slice(0,12);
    if(!latest())return;
    const found=local.length?local:await searchPlaces(name,region,{includeNeighbors:autoSearch,signal});
    const candidates=found.map(candidate=>({...candidate,registered:candidate.registered||data.rows.some(saved=>saved.region===(candidate.region||region)&&searchName(saved.name)===searchName(candidate.name))}));
    if(!latest())return;
    googleButton.hidden=autoSearch&&!!candidates.length;
    showPlaceCandidates(results,candidates,async candidate=>{
     if(name!==form.elements.name.value.trim()||region!==readRegion()){results.textContent='施設名または地域が変わりました。もう一度検索してください。';return}
     if(!row.id&&candidate.registered){
      const existing=data.rows.find(saved=>saved.region===(candidate.region||region)&&searchName(saved.name)===searchName(candidate.name));
      if(existing){finishEditor(editor);editor.close();reviewOnly=false;q('[data-search]').value='';q('[data-filter-status]').value='';q('[data-region]').value='';q('[data-category]').value='';editedId=existing.id;showMatches();message.textContent='登録済みです：'+existing.name;rowNodes.get(existing.id)?.node.scrollIntoView?.({block:'nearest'});return}
     }
     if(!row.id){
      form.elements.name.value=candidate.name;
      if(candidate.region&&candidate.region!==region){
       form.elements.region.value=candidate.region;
       form.elements.region.dispatchEvent(new Event('change'));
      }
     }
     stopSearch();results.replaceChildren();suggestions.replaceChildren();
     const [lat,lng]=preservedPin()||[candidate.lat,candidate.lng];
     usePlace(lat,lng,form.elements.address.value||candidate.address,true);
     candidateSelection={name:form.elements.name.value.trim(),region:readRegion()};
     confirmation.append(preview,approve,changePlace,backToSearch);showConfirmation(candidate);
     removePreview?.();removePreview=null;preview.replaceChildren();
     try{
      const {mountPlacePicker}=await import('./flyer-place-picker.js?v=20270118-review');
      if(!form.isConnected||!candidateSelection)return;
      removePreview=await mountPlacePicker(preview,[lat,lng],()=>{},adjustableMap);
      confirmation.scrollIntoView?.({block:'start'});
     }catch{preview.textContent='確認用の地図を開けませんでした。住所を確認し、保存ボタンで登録できます。'}
    });
    if(!candidates.length)results.textContent='候補がありません。施設名だけでも登録できます。';
   }catch{
    if(latest()){googleButton.hidden=false;results.textContent='検索できません。施設名だけでも登録できます。'}
   }
  };
  const invalidateCandidate=()=>{

   if(linkPreview){confirmationTitle.textContent=form.elements.name.value;return}
   if(!candidateSelection||adjustedPin||candidateSelection.name===form.elements.name.value.trim()&&candidateSelection.region===readRegion())return;
   candidateSelection=null;positionChosen=false;form.elements.lat.value='';form.elements.lng.value='';form.elements.address.value='';
   removePreview?.();removePreview=null;preview.replaceChildren();results.textContent='施設名または地域が変わりました。もう一度検索してください。';updatePinStatus();
  };
  form.elements.name.addEventListener('input',invalidateCandidate);
  form.elements.region.addEventListener('change',invalidateCandidate);
  form.elements.regionNew.addEventListener('input',invalidateCandidate);
  const pickButton=form.querySelector('[data-pick-place]');
  pickButton.hidden=true;
  pickButton.onclick=async()=>{
   if(removePicker){removePicker();removePicker=null;picker.replaceChildren();pickButton.textContent='地図上で位置を指定';return}
   picker.closest('details').open=true;
   pickButton.disabled=true;
   try{
    const {mountPlacePicker}=await import('./flyer-place-picker.js?v=20270118-review');
    const initial=form.elements.lat.value&&form.elements.lng.value?[Number(form.elements.lat.value),Number(form.elements.lng.value)]:null;
    removePicker=await mountPlacePicker(picker,initial,([lat,lng])=>{
     adjustPin([lat,lng]);picker.replaceChildren();removePicker?.();removePicker=null;pickButton.textContent='地図上で位置を指定';
     results.textContent='地図で指定した位置を入力しました。';
    },{onMove:adjustPin});
    pickButton.textContent='地図を閉じる';
   }catch{picker.textContent='地図を開けませんでした。'}
   finally{pickButton.disabled=false}
  };
  const addressButton=form.querySelector('[data-search-address]');
  const locateButton=form.querySelector('[data-locate-address]'),addressResult=form.querySelector('[data-address-result]');
  let locating=false;
  const updateAddressButton=()=>{
   const hasAddress=!!form.elements.address.value.trim();
   addressButton.disabled=!hasAddress;locateButton.disabled=!hasAddress||locating;
  };
  locateButton.onclick=async()=>{
   const address=form.elements.address.value.trim();
   locating=true;updateAddressButton();addressResult.textContent='住所を確認しています…';
   try{
    const response=await fetch('https://msearch.gsi.go.jp/address-search/AddressSearch?q='+encodeURIComponent(normalizeLocationAddress(address)),{referrerPolicy:'no-referrer'});
    if(!response.ok)throw Error();
    const candidate=exactAddressPosition(address,await response.json());
    if(!editor?.contains(form)||address!==form.elements.address.value.trim())return;
    if(candidate){
     if(preservedPin()){addressResult.textContent='保存済み・調整済みのピンを保持しました。変更は地図上で行ってください。';return}
     usePlace(candidate[0],candidate[1],undefined,true);
     addressResult.textContent='住所に一致する座標を入力しました。確認して保存してください。';
    }else addressResult.textContent='住所に完全一致する座標は見つかりませんでした。地図URLまたは緯度・経度を入力してください。';
   }catch{addressResult.textContent='住所を確認できませんでした。もう一度お試しください。'}
   finally{locating=false;updateAddressButton()}
  };
  form.elements.address.addEventListener('input',updateAddressButton);
  addressButton.onclick=()=>window.open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(form.elements.address.value.trim()),'_blank','noopener,noreferrer');
  updateAddressButton();updatePinStatus();
  for(const name of ['lat','lng'])form.elements[name].addEventListener('input',()=>{positionChosen=true;const lat=form.elements.lat.value,lng=form.elements.lng.value;adjustedPin=lat!==''&&lng!==''?[Number(lat),Number(lng)]:null;updatePinStatus()});
  document.body.append(editor);
  editor.classList.add('flyer-editor');
  const saveLabel=row.id?'保存する':'登録する';
  const footer=document.createElement('div');footer.className='editor-bar flyer-save-footer';
  footer.innerHTML=`<button type="submit" class="primary">${saveLabel}</button><p data-editor-status data-editing="まだ保存されていません" role="status" hidden></p><p data-save-feedback role="status" hidden></p>`;
  const saveButton=footer.querySelector('button');
  const caution=document.createElement('p');
  caution.className='pin-caution';caution.hidden=true;
  caution.textContent='位置が少しずれることがあります。あとから直せます';
  footer.prepend(caution);
  function setPinSave(active,approximate=false){
   saveButton.textContent=saveLabel;
   caution.hidden=!approximate;
  }
  topBar.remove();
  const scrollArea=document.createElement('div');scrollArea.className='flyer-editor-content';
  scrollArea.append(...form.children);form.append(scrollArea,footer);
  startEditor(editor,form);const unguard=guardEditor(editor);
  // Keep the form open while the confirmed save is outstanding.
  editor.addEventListener('cancel',event=>{if(busy){event.preventDefault();event.stopImmediatePropagation()}},{capture:true});
  const current=editor;
  editor.addEventListener('close',()=>{removePicker?.();unguard();current.remove();if(editor===current)editor=null;if(refreshQueued)void refreshRead()},{once:true});
  form.onsubmit=async event=>{
   event.preventDefault();
   if(busy||!allowed())return;

   if(linkProblem){editorState(form,linkProblem);linkMessage.scrollIntoView?.({block:'center'});return}
   if(linkChoicePending){editorState(form,linkMessage.textContent);(linkPreview?preview:linkCandidates).scrollIntoView?.({block:'center'});return}
   if(placeSection.querySelector('[data-current-place]:disabled')){editorState(form,'現在地を確認しています。');return}
   if(resolvingLink){editorState(form,'リンクの確認が終わってから保存してください。');return}

   if(locating){editorState(form,'住所の確認が終わってから保存してください。');return}
   const {address,mapUrl,lat,lng,regionNew,categoryNew,...entry}=Object.fromEntries(new FormData(form));
   entry.region=readRegion();entry.category=readCategory();
   if(!row.id&&data.rows.some(saved=>venueKey(saved)===venueKey(entry))){editorState(form,'この施設は登録済みです。一覧から開いてください。');return}
   if(data.declineFields)entry.declined=entry.status==='今回は見送り'&&form.elements.declined.checked;
   const original=row.location;
   const changed=address.trim()!==(position?.address||'')||mapUrl.trim()!==(position?.mapUrl||'')||lat!==String(position?.lat??'')||lng!==String(position?.lng??'');
   if(changed){
    if(!data.locationFields){editorState(form,'位置情報を保存するには共通保存の更新が必要です。');return}
    try{
     if(Boolean(lat)!==Boolean(lng))throw Error('緯度と経度は両方入力してください。');
     const coordinatesChanged=lat!==String(position?.lat??'')||lng!==String(position?.lng??'');
     const addressChanged=address.trim()!==(position?.address||'');
     const manual=lat&&lng&&(!addressChanged||coordinatesChanged||positionChosen)?[Number(lat),Number(lng)]:null;
     const changedUrl=mapUrl.trim()!==(position?.mapUrl||'');
     if(changedUrl&&flyerLinkConflicts({...row,location:{mapUrl:mapUrl.trim()}},data.rows).length)throw Error('同じ地図リンクが別の施設に登録済みです。');
     if(changedUrl&&flyerLocation(row)&&!positionChosen&&!coordinatesChanged)throw Error('リンクの位置を確認するか、地図で指定してください。');
     const coordinates=manual;
     const location={address:address.trim(),mapUrl:mapUrl.trim(),...(coordinates?{lat:coordinates[0],lng:coordinates[1]}:{})};
     if(location.address||location.mapUrl||coordinates)entry.location=location;
     else if(original||position)entry.location=null;
    }catch(error){editorState(form,'位置情報を保存できませんでした。'+error.message);return}
   }
   busy=true;editorState(form,'保存中…',true);
   try{
    const next=await request('flyerSave',{id:row.id,revision:row.revision,sharedFacility:!!data.sharedFacilities,entry});
    if(!dialog.open)return;
    const saved=next.rows.find(item=>row.id?item.id===row.id:venueKey(item)===venueKey(entry));
    if(!saved)throw Error('保存結果に施設が見つかりません。一覧を更新して確認してください。');
    if('location' in entry){
     if(!saved||JSON.stringify(saved.location??null)!==JSON.stringify(entry.location)){
      data=next;
      throw Error('施設情報は保存されましたが、位置情報は保存されませんでした。共通保存の更新後に、位置情報を登録してください。');
     }
    }
    offerUndo(row,saved);
    lastRegion=saved.region;
    try{localStorage.setItem(regionKey,lastRegion)}catch{}
    remember(saved);data=next;markRead();refreshQueued=false;editedId=saved?.id;finishEditor(current);current.close();
    if(editedId)rowMessages.set(editedId,{text:flyerLocation(saved)?'施設とピンを保存しました。':'施設を保存しました。ピンはまだ設定されていません。'});
    q('[data-search]').value='';q('[data-filter-status]').value='';region.value='';category.value='';reviewOnly=false;
    redraw();message.textContent='保存しました：'+entry.name+'。'+(flyerLocation(saved)?'施設とピンを保存しました。':'施設を登録しました。場所は確認待ちです。');
    if(saved&&!flyerLocation(saved)){const setup=document.createElement('button');setup.type='button';setup.className='secondary';setup.textContent='場所を設定する（任意）';setup.onclick=()=>{const latest=data.rows.find(item=>item.id===saved.id);if(latest)edit(latest,true)};message.append(' ',setup)}
    rowNodes.get(editedId)?.node.scrollIntoView?.({block:'nearest'});
   }catch(error){
    if(current.open)editorState(form,'保存できませんでした。'+error.message+' 入力はそのままです。競合した場合は、入力を控えてから一覧を更新してください。');
   }finally{busy=false;if(dialog.open){redraw();if(refreshQueued&&!editor?.open)void refreshRead()}}
  };
  editor.showModal();
  if(openPlace&&savedPin){
   (previewButton.closest('.flyer-location-buttons')||previewButton).after(preview);
   void import('./flyer-place-picker.js?v=20270118-review').then(async({mountPlacePicker})=>{
    if(form.isConnected&&!removePreview&&!resolvingLink){
     removePreview=await mountPlacePicker(preview,savedPin,()=>{},adjustableMap);
     previewButton.textContent='地図を閉じる';
    }
   }).catch(()=>{if(form.isConnected)preview.textContent='地図を開けませんでした。「その他の登録方法」からもう一度開けます。'});
  }else if(openPlace)form.elements.name.focus();
  else if(!row.id)form.elements.name.focus();
 }
 q('[data-review-places]').onclick=()=>{
  reviewOnly=!reviewOnly;
  if(reviewOnly){
   if(mapView)void openMap();
   q('[data-list]').closest('details').open=true;
  }
  q('[data-search]').value='';filter.value='';region.value='';category.value='';previous.setAttribute('aria-pressed','false');redraw();
  if(reviewOnly)q('[data-review-places]').scrollIntoView({block:'start'});
 };
 q('[data-search]').oninput=showMatches;
 q('[data-search-flyers]').onclick=()=>{q('.flyer-tools').open=false;showMatches();q('[data-count]').scrollIntoView?.({block:'nearest'})};
 q('[data-search]').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();q('[data-search-flyers]').click()}};
 q('[data-filter-status]').onchange=redraw;
 region.onchange=category.onchange=showMatches;source.onchange=updateControls;
 q('[data-close-flyers]').onclick=()=>{if(!busy)dialog.close()};
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
 q('[data-refresh]').title='掲示状況と一覧を読み直します。編集内容の保存は、編集画面の保存ボタンで行います。';
 q('[data-refresh]').onclick=()=>{
  importedCatalogs.delete(catalogKey);
  void import('./regional-places.js?v=20270103-notebook').then(module=>module.refreshRegionalPlaces()).catch(()=>{});
  void loadAllVenues();
 };
 q('[data-add]').onclick=()=>edit({name:q('[data-search]').value.trim()});
 q('[data-migration-preview]').onclick=()=>previewFlyerMigration(q('[data-migration-plan]'),request,async()=>{
  data={...data,migrationRequired:false};redraw();
  if(!await run('flyerRead',{},'共通化しました。一覧を更新しました。'))message.textContent='共通化しました。一覧を更新できませんでした。「一覧を更新」で確認してください。';
 });
 q('[data-refused]').onclick=event=>{
  const button=event.target.closest('[data-restore-flyer]');
  if(!button||busy)return;
  const row=data.refused.find(item=>item.id===button.dataset.restoreFlyer&&item.eventId===button.dataset.from);
  if(row&&confirm(row.region+'の「'+row.name+'」を一覧に戻しますか。以前のお断り履歴は残ります。')){
   void run('flyerRestore',{id:row.id,from:row.eventId},row.name+'を一覧に戻しました。');
  }
 };
 async function loadAllVenues(){
  if(busy||!allowed())return;
  busy=true;updateControls();message.textContent='施設一覧を読み込み中…';
  try{
   data=await request('flyerRead');markRead();
   if(!dialog.open)return;
   redraw();
   if(editing()&&!data.archived&&!importedCatalogs.has(catalogKey)){
    const catalog=await snapshotCatalog();
    if(!Array.isArray(catalog))throw Error('施設一覧を読み込めませんでした。');
    const excluded=new Set([...(data.rows||[]),...(data.refused||[]).filter(row=>!row.restoredAt)].flatMap(row=>[venueKey(row),...(row.keys||[])]));
    for(const key of data.hiddenKeys||[])excluded.add(key);
    const missing=catalog.filter(row=>!excluded.has(venueKey(row)));
    for(let i=0;i<missing.length;i+=50){
     if(!dialog.open||!allowed()||cloud.state.user?.uid!==identity)return;
     message.textContent='施設一覧を準備中…';
     data=await request('flyerImport',{entries:missing.slice(i,i+50)});
     if(!dialog.open)return;
     redraw();
    }
    importedCatalogs.add(catalogKey);
   }
   message.textContent='';
  }catch(error){if(dialog.open){redraw();message.textContent='施設一覧をすべて取得できませんでした。'+error.message+' 「一覧を更新」で再試行してください。登録済みの状況とメモは保持されます。'}}
  finally{busy=false;if(dialog.open){redraw();if(refreshQueued&&!editor?.open)void refreshRead()}}
 }
 q('[data-carry]').onclick=()=>run('flyerCarry',{from:source.value},'引き継ぎを確認しました。未登録の施設のみ追加しました。');
 dialog.hasPlaceStep=()=>!!mapView;
 dialog.returnToPlace=()=>{
  if(!mapView)return false;
  void openMap();return true;
 };
 let retryMap=false;
 const loadMap=()=>retryMap?import('./flyer-map.js?v=20270118-review&retry='+Date.now()):import('./flyer-map.js?v=20270118-review');
 if(window.requestIdleCallback)window.requestIdleCallback(()=>{
  if(dialog.open&&!mapView&&!mapOpening)loadMap().then(module=>module.loadStyles()).catch(()=>{});
 });
 q('[data-open-map]').onclick=()=>openMap();
 async function openMap(focusId){
  const host=q('[data-map-panel]'),button=q('[data-open-map]');
  if(mapOpening)return;
  if(mapView&&focusId){mapView.focus(focusId);return}
  if(mapView){mapView.destroy();mapView=null;host.hidden=true;q('[data-results]').hidden=false;button.textContent='地図で見る';redraw();return}
  mapOpening=true;host.hidden=false;host.textContent='地図を読み込み中…';host.scrollIntoView({block:'nearest'});
  try{
   const {mountFlyerMap}=await loadMap();
   if(!dialog.open)return;
   mapView=await mountFlyerMap(host,{
    origin,canEdit:editing,canMapStatus,
    quick,
    edit:id=>{const row=data?.rows.find(row=>row.id===id);if(row)edit(row)},
    find:id=>{const row=data?.rows.find(row=>row.id===id);if(row)edit(row,true)}
   });
   if(!dialog.open){mapView.destroy();mapView=null;return}
   button.textContent='一覧に戻る';q('[data-results]').hidden=true;redraw();
   if(focusId)mapView.focus(focusId);
   else host.querySelector('.flyer-map-canvas').scrollIntoView({block:'center'});
  }catch{
   retryMap=true;
   if(!dialog.open)return;
   host.innerHTML='<p role="status"></p><button type="button" class="primary version-action">新しい版に開き直す</button><button type="button" class="secondary">地図を再試行</button>';
   const [reload,retry]=host.querySelectorAll('button');
   const explain=()=>{
    host.querySelector('p').textContent=navigator.onLine
     ?'地図を読み込めませんでした。古い画面が残っている可能性があります。'
     :'通信が切れています。接続後に地図を再試行してください。';
    reload.hidden=!navigator.onLine;
   };
   explain();
   reload.onclick=()=>window.notebookUpdate.reopen();
   retry.onclick=()=>openMap(focusId);
   host.scrollIntoView({block:'center'});
   window.notebookUpdate?.check().then(newer=>{
    if(newer&&reload.isConnected)host.querySelector('p').textContent='新しい版があります。開き直して地図を表示してください。';
   });
  }
  finally{mapOpening=false}
 };
 q('[data-list]').onclick=event=>{
  const button=event.target.closest('button');if(!button)return;
  if(button.hasAttribute('data-add-from-search')){edit({name:q('[data-search]').value.trim()});return}
  if(button.dataset.focusPin){void openMap(button.dataset.focusPin);return}
  const id=button.dataset.editFlyer||button.dataset.findFlyer;
  const row=data?.rows.find(row=>row.id===id);
  if(!row)return;
  if(button.dataset.editFlyer||button.dataset.findFlyer)edit(row,!!button.dataset.findFlyer);
 };
 // Refresh only reads: returning to the app must never import or write data.
 async function refreshRead(){
  if(!dialog.open||!allowed())return;
  if(busy||editor?.open){refreshQueued=true;return}
  if(!refreshQueued&&Date.now()-lastRead<1000)return;
  refreshQueued=false;
  await run('flyerRead');
 }
 const onMode=()=>{
  redraw();
  if(editing()&&!importedCatalogs.has(catalogKey))void loadAllVenues();
 };
 window.addEventListener('notebook-mode',onMode);
 const onVisible=()=>{if(!document.hidden)void refreshRead()};
 document.addEventListener('visibilitychange',onVisible);
 window.addEventListener('focus',onVisible);
 window.addEventListener('pageshow',onVisible);
 const refreshTimer=setInterval(onVisible,60000);
 document.body.append(dialog);
 dialog.showModal();
 const stop=cloud.onState(()=>{if(!allowed()||cloud.state.user?.uid!==identity){editor?.close();dialog.close()}else redraw()});
 dialog.addEventListener('close',()=>{stop();window.removeEventListener('notebook-mode',onMode);clearInterval(refreshTimer);document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('focus',onVisible);window.removeEventListener('pageshow',onVisible);mapView?.destroy();editor?.close();dialog.remove()},{once:true});
 redraw();void loadAllVenues().then(()=>{
  if(restoreMap&&dialog.open)void openMap();
  if(addImmediately&&dialog.open&&data&&!data.archived)edit();
 });
}
