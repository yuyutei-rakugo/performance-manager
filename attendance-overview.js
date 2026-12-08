import {cloud} from './cloud.js?v=20261208-mobile-program';
import {attendanceLink} from './attendance-link.js?v=20261208-adoption3';

const panel=document.getElementById('attendance-overview');
if(panel){
 const element=(tag,value)=>{
  const node=document.createElement(tag);
  node.textContent=value;
  return node;
 };
 const japaneseDate=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'long',day:'numeric'});
 let lastView='',lastMember;
 function render(){
  const state=cloud.state;
  const {items=[],uncertain=false}=state.attendanceOverview||{};
  const error=state.attendanceOverviewError&&(state.attendanceOverview||state.mealAttendance);
  const key=JSON.stringify([state.user?.uid,state.role,items,uncertain,!!error]);
  if(key===lastView)return;
  lastView=key;
  const expanded=lastMember===state.user?.uid&&panel.querySelector('details')?.open;
  lastMember=state.user?.uid;
  panel.replaceChildren();
  panel.hidden=!state.role||(!items.length&&!error&&!uncertain);
  if(panel.hidden)return;
  if(items.length){
   const count=items.reduce((total,item)=>total+item.fields.filter(field=>field.state==='unanswered').length,0);
   const list=document.createElement('ul');
   if(count>1){
    const details=document.createElement('details');
    details.open=!!expanded;
    details.append(element('summary',`出欠の未回答 ${count}件`),list);
    panel.append(details);
   }else panel.append(list);
   for(const item of items){
    const missing=item.fields.filter(field=>field.state==='unanswered');
    if(!missing.length)continue;
    const row=document.createElement('li');
    row.append(element('h3',japaneseDate.format(new Date(item.date+'T12:00:00+09:00'))+'　'+item.title));
    row.append(element('p',missing.map(field=>field.label).join('・')+'：未回答'));
    const anchor=element('a',missing.length===1?missing[0].label+'の回答を開く':'回答を開く');
    anchor.href=attendanceLink(item.type,item.id).href;
    anchor.className='secondary';
    anchor.dataset.attendanceLink='';
    row.append(anchor);
    list.append(row);
   }
  }
  if(error||uncertain){
   const message=element('p',error?'回答状況を更新できませんでした。':'一部の回答状況を確認できませんでした。');
   message.setAttribute('role','status');
   const retry=element('button','再読み込み');
   retry.type='button';
   retry.className='secondary';
   retry.onclick=()=>location.reload();
   panel.append(message,retry);
  }
 }
 cloud.onState(render);
 window.addEventListener('attendance-overview-change',render);
}
