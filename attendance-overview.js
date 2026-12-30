import {cloud} from './cloud.js?v=20270103-notebook';
import {attendanceLink} from './attendance-link.js?v=20270103-notebook';

const panel=document.getElementById('attendance-overview');
if(panel){
 const element=(tag,value)=>{
  const node=document.createElement(tag);
  node.textContent=value;
  return node;
 };
 const japaneseDate=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'long',day:'numeric'});
 const details=document.createElement('details');
 const summary=element('summary','');
 const list=document.createElement('ul');
 details.append(summary,list);
 const notice=document.createElement('div');
 notice.className='attendance-overview-notice';
 const message=element('p','');
 message.setAttribute('role','status');
 const retry=element('button','再読み込み');
 retry.type='button';
 retry.className='secondary';
 retry.onclick=()=>location.reload();
 notice.append(message,retry);
 panel.append(details,notice);

 const labels={unanswered:'未回答',tentative:'未定'};
 const expansionKey='yuitei.attendance-overview.expanded:'+new URL('.',location.href).pathname;
 let lastView='',lastMember,wantsExpanded=false;
 summary.addEventListener('click',()=>{
  if(!lastMember)return;
  wantsExpanded=!details.open;
  try{
   if(wantsExpanded)sessionStorage.setItem(expansionKey,lastMember);
   else sessionStorage.removeItem(expansionKey);
  }catch{}
 });
 function render(){
  const state=cloud.state;
  const {items=[],tentativeItems,uncertain=false}=state.attendanceOverview||{};
  const hasTentativeCount=Array.isArray(tentativeItems);
  const error=state.attendanceOverviewError&&(state.attendanceOverview||state.mealAttendance);
  const signedOut=state.ready&&!state.user&&!state.connectionIssue;
  const key=JSON.stringify([state.user?.uid,state.role,signedOut,items,tentativeItems,uncertain,!!error]);
  if(key===lastView)return;
  lastView=key;
  const member=state.role?state.user?.uid:undefined;
  if(member!==lastMember||signedOut){
   lastMember=member;
   wantsExpanded=false;
   try{
    const stored=sessionStorage.getItem(expansionKey);
    wantsExpanded=!!member&&stored===member;
    if(stored&&(member||signedOut)&&!wantsExpanded)
     sessionStorage.removeItem(expansionKey);
   }catch{}
  }

  const plans=[...items,...(hasTentativeCount?tentativeItems:[])].sort((a,b)=>a.date.localeCompare(b.date)||
   (a.time||'').localeCompare(b.time||'')||a.id.localeCompare(b.id)||a.type.localeCompare(b.type));
  const counts={unanswered:0,tentative:0};
  const rows=[];
  const focused=document.activeElement;
  const hadFocus=panel.contains(focused);
  const activeLink=list.contains(focused)?focused.href:null;
  let replacement;
  for(const item of plans){
   const fields=item.fields.filter(field=>Object.hasOwn(labels,field.state));
   if(!fields.length)continue;
   const row=document.createElement('li');
   const date=japaneseDate.format(new Date(item.date+'T12:00:00+09:00'));
   const anchor=element('a','');
   anchor.href=attendanceLink(item.type,item.id).href;
   anchor.dataset.attendanceLink='';
   anchor.setAttribute('aria-label',date+' '+item.title+' '+fields.map(field=>field.label+' '+labels[field.state]).join('、')+' 回答を開く');
   anchor.append(element('strong',date+'　'+item.title));
   const statuses=document.createElement('span');
   statuses.className='attendance-overview-statuses';
   for(const field of fields){
    counts[field.state]++;
    const status=element('span',field.label+' '+labels[field.state]);
    status.dataset.responseState=field.state;
    statuses.append(status);
   }
   anchor.append(statuses);
   if(anchor.href===activeLink)replacement=anchor;
   row.append(anchor);
   rows.push(row);
  }
  const direct=rows.length===1&&counts.unanswered+counts.tentative===1;
  if(direct&&list.parentElement!==panel)panel.insertBefore(list,notice);
  if(!direct&&list.parentElement!==details)details.append(list);
  details.hidden=!rows.length||direct;
  details.open=!!member&&!details.hidden&&wantsExpanded;
  notice.hidden=!error&&!uncertain;
  panel.hidden=!state.role||(!rows.length&&notice.hidden);
  summary.textContent='出欠の確認';
  const total=element('span','');
  total.append(element('span',`未回答 ${counts.unanswered}件`));
  if(hasTentativeCount)total.append(element('span',`未定 ${counts.tentative}件`));
  summary.append(total);
  list.replaceChildren(...rows);
  if(hadFocus){
   let nextFocus;
   if(panel.hidden)nextFocus=document.querySelector('main .tabs')?.querySelector('button, a[href]');
   else if(focused===retry&&!notice.hidden)nextFocus=retry;
   else if(!rows.length)nextFocus=retry;
   else if(direct)nextFocus=list.querySelector('a');
   else nextFocus=(details.open&&replacement)||summary;
   if(nextFocus!==document.activeElement)nextFocus?.focus();
  }
  message.textContent=error?'回答状況を更新できませんでした。':'一部の回答状況を確認できませんでした。';
 }
 cloud.onState(render);
 window.addEventListener('attendance-overview-change',render);
}
