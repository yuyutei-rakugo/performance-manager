import {map, tileLayer, circle, circleMarker, canvas as canvasRenderer, latLngBounds} from './vendor/leaflet/leaflet.min.esm.js';
import {flyerLocation,flyerLocationInfo,flyerSearchUrl,approximateAddressPosition,normalizeLocationAddress} from './flyer-locations.js?v=20270103-notebook';

const statuses=['未依頼','依頼済み','掲示済み','今回は見送り'];
let styles;
export function loadStyles(){
 if(styles)return styles;
 styles=new Promise((resolve,reject)=>{
  const link=document.createElement('link');
  link.rel='stylesheet';link.href='./vendor/leaflet/leaflet.css';
  const failed=()=>{clearTimeout(timer);styles=null;link.remove();reject(Error('地図のスタイルを読み込めませんでした。'))};
  const timer=setTimeout(failed,12000);
  link.onload=()=>{clearTimeout(timer);resolve()};
  link.onerror=failed;
  document.head.append(link);
 });
 return styles;
}
// A permission prompt may outlive the geolocation API timeout.
export function showCurrentPosition(view,button,status,onPosition,known){
 const pane=view.createPane('currentPosition');
 pane.style.pointerEvents='none';
 pane.style.zIndex='610';
 let point,accuracy,timer,closed=false;
 function locate(automatic){
  let settled=false;
  status.textContent='現在地を確認中…';button.disabled=true;
  function finish(coords){
   if(closed||settled)return;
   settled=true;clearTimeout(timer);button.disabled=false;
   if(!coords){status.textContent='位置情報の許可・通信をご確認ください。';return}
   status.textContent='';
   const xy=[coords.latitude,coords.longitude];
   const style={pane:'currentPosition',interactive:false,color:'#2e86de'};
   point?.remove?.();accuracy?.remove?.();
   if(coords.accuracy>0)accuracy=circle(xy,{...style,radius:coords.accuracy,weight:1,opacity:.5,fillOpacity:.14}).addTo(view);
   point=circleMarker(xy,{...style,radius:9,color:'#fff',weight:3,fillColor:style.color,fillOpacity:1}).addTo(view);
   point.bindTooltip('現在地',{permanent:true,direction:'top',offset:[0,-10],className:'current-label'});
   status.dataset.located='true';
   onPosition(xy,automatic);
  }
  if(automatic&&known){finish(known);return}
  timer=setTimeout(()=>finish(),10000);
  try{navigator.geolocation.getCurrentPosition(({coords})=>finish(coords),()=>finish(),{timeout:10000,maximumAge:automatic?30000:0})}
  catch{finish()}
 }
 button.onclick=()=>locate(false);
 locate(true);
 return ()=>{closed=true;clearTimeout(timer)};
}

export async function mountFlyerMap(host,actions){
 host.textContent='地図を読み込み中…';
 await loadStyles();
 host.innerHTML='<p class="flyer-map-legend"></p><div class="flyer-map-actions"><button type="button" class="secondary" data-locate-me>現在地へ戻る</button> <button type="button" class="secondary" data-nearby hidden>近い順に見る</button></div><p data-location-result role="status"></p><details data-unlocated hidden><summary>ピンのない施設</summary><p>施設は登録済みです。場所を登録すると、この地図にピンが出ます。</p><ul></ul></details><div class="flyer-map-canvas" role="region" aria-label="掲示先の地図"></div><section data-pin-details class="flyer-pin-details" aria-label="選んだ施設" hidden></section><p data-map-count></p><div data-nearby-list hidden></div><p data-tile-warning role="status" hidden>地図の背景を取得できませんでした。ピンの情報は開けます。</p>';
 const legend=host.querySelector('.flyer-map-legend'),canvas=host.querySelector('.flyer-map-canvas');
 for(const [index,status] of statuses.entries()){
  const item=document.createElement('span');item.className='flyer-status';item.dataset.status=index;item.textContent=index===3?'見送り':status;legend.append(item);
 }
 const approximateLabel=document.createElement('span');
 approximateLabel.className='flyer-approx-label';approximateLabel.textContent='輪郭のピンは概略位置';host.querySelector('[data-map-count]').after(approximateLabel);
 const details=host.querySelector('[data-pin-details]');
 canvas.after(details,legend,host.querySelector('[data-map-count]'),approximateLabel,host.querySelector('[data-unlocated]'));
 const view=map(canvas,{preferCanvas:true,scrollWheelZoom:false,maxZoom:21}).setView([35.85,140.72],11);
 const background=tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',{
  attribution:'<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener noreferrer">地理院タイル</a> | © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',updateWhenIdle:true,keepBuffer:1,updateWhenZooming:false,maxNativeZoom:17,maxZoom:21,referrerPolicy:'no-referrer'
 });
 const warning=host.querySelector('[data-tile-warning]');
 background.on('loading',()=>{warning.hidden=true});
 background.on('tileerror',()=>{warning.hidden=false});
 const pins=new Map();
 const estimated=new Map();
 const nearbyList=host.querySelector('[data-nearby-list]'),nearbyButton=host.querySelector('[data-nearby]');
 const locateButton=host.querySelector('[data-locate-me]'),locationResult=host.querySelector('[data-location-result]');
 let previousIds,selected,active=true,userPosition,lastUpdate;
 const addressKey=row=>JSON.stringify([row.region,flyerLocationInfo(row)?.address]);
 const position=row=>flyerLocation(row)||estimated.get(addressKey(row));
 const distanceText=pin=>{
  const meters=view.distance(userPosition,pin.coordinate);
  return (pin.approximate?'概略位置 · 現在地から直線で約 ':'現在地から直線で約 ')+(meters<1000?Math.round(meters)+' m':(meters/1000).toFixed(1)+' km');
 };
 function renderNearby(){
  if(nearbyList.hidden||!userPosition)return;
  const sorted=[...pins].sort((a,b)=>view.distance(userPosition,a[1].coordinate)-view.distance(userPosition,b[1].coordinate));
  const list=document.createElement('ol');
  for(const [id,pin] of sorted){
   const item=document.createElement('li'),button=document.createElement('button');
   button.type='button';button.textContent=pin.label+' ／ '+distanceText(pin);
   button.onclick=()=>focus(id);
   item.append(button);list.append(item);
  }
  nearbyList.replaceChildren(sorted.length?list:'条件に合う施設がありません。');
 }
 nearbyButton.onclick=()=>{
  nearbyList.hidden=!nearbyList.hidden;nearbyButton.textContent=nearbyList.hidden?'近い順に見る':'近い順を閉じる';
  renderNearby();if(!nearbyList.hidden)nearbyList.scrollIntoView({block:'nearest'});
 };
 const stopLocation=showCurrentPosition(view,locateButton,locationResult,(xy,automatic)=>{
  userPosition=xy;nearbyButton.hidden=false;
  if(automatic&&pins.size){
   if(!view.getBounds().pad(-.1).contains(xy))view.fitBounds([xy,...Array.from(pins.values(),pin=>pin.coordinate)],{padding:[30,30],maxZoom:16,animate:false});
  }else view.setView(xy,Math.max(view.getZoom(),16),{animate:false});
  if(selected)details.querySelector('[data-distance]').textContent=distanceText(pins.get(selected));
  renderNearby();
 },actions.origin);
 function showUnlocated(rows,readOnly,busy){
  const panel=host.querySelector('[data-unlocated]'),list=panel.querySelector('ul');
  const missing=rows.filter(row=>!position(row));
  const signature=JSON.stringify([readOnly,busy,missing.map(row=>[row.id,row.name,row.region,flyerLocationInfo(row)?.address,flyerLocationInfo(row)?.mapUrl])]);
  if(list.dataset.signature===signature)return;
  list.dataset.signature=signature;panel.hidden=!missing.length;
  panel.querySelector('summary').textContent='ピンのない施設（'+missing.length+'件）';
  let help=panel.querySelector('p');
  if(!help){help=document.createElement('p');list.before(help)}
  help.textContent=readOnly?'場所の登録は管理者・編集者が「管理」または「編集」から行います。施設名と住所をお知らせください。':'「場所を登録」で地図上の位置を指定して保存してください。';
  // Keep the optional review list collapsed so the map remains visible.
  const items=missing.map(row=>{
   const item=document.createElement('li'),address=flyerLocationInfo(row)?.address;
   const search=document.createElement('a');
   search.href=flyerSearchUrl(row);search.textContent='Googleマップで探す';search.target='_blank';search.rel='noopener noreferrer';
   item.append(row.name+' ／ '+(address?'座標未登録':flyerLocationInfo(row)?.mapUrl?'地図リンクのみ・ピン未設定':'住所・座標未登録')+' ',search);
   if(!readOnly&&actions.find){
    const register=document.createElement('button');register.type='button';register.className='secondary';register.textContent='場所を登録';register.setAttribute('aria-label',row.name+'の場所を登録');register.disabled=busy;register.onclick=()=>actions.find(row.id);item.append(' ',register);
   }
   if(address){
    const button=document.createElement('button');button.type='button';button.textContent='住所から位置を探す';
    const feedback=document.createElement('span');feedback.setAttribute('role','status');
    button.onclick=async()=>{
     if(navigator.onLine===false){feedback.textContent='通信を確認してから再試行してください。';return}
     button.disabled=true;feedback.textContent='確認中…';
     try{
      const response=await fetch('https://msearch.gsi.go.jp/address-search/AddressSearch?q='+encodeURIComponent(normalizeLocationAddress(address)),{referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error();
      const xy=approximateAddressPosition(address,row.region,await response.json());
      if(!active)return;
      if(xy){estimated.set(addressKey(row),xy);update(...lastUpdate);focus(row.id)}
      else feedback.textContent='住所と一致する範囲を確認できませんでした。';
     }catch{if(active)feedback.textContent='検索できませんでした。もう一度お試しください。'}
     finally{button.disabled=false}
    };
    item.append(' ',button,' ',feedback);
   }
   return item;
  });
  list.replaceChildren(...items);
 }
 function show(id,scroll=false){
  selected=id;
  const pin=pins.get(id);
  details.hidden=!pin;
  if(pin){details.dataset.status=pin.statusIndex;details.replaceChildren(pin.content());}
  else details.replaceChildren();
  if(pin&&scroll)details.scrollIntoView({block:'start'});
 }
 function venueDetails(row,readOnly,mapStatus,busy,result,neighbors,approximate){
  const content=document.createElement('div');
  const title=document.createElement('strong');title.textContent=row.name;
  const status=document.createElement('span');status.className='flyer-badge';status.textContent=row.status;
  const memo=document.createElement('p');memo.className='memo';memo.textContent=row.memo||'';
  content.append(title,' ',status);
  if(readOnly&&!mapStatus&&row.memo)content.append(memo);
  if(approximate){
   const notice=document.createElement('p');notice.textContent='概略位置（住所に基づく目安）';content.append(notice);
  }
  const distance=document.createElement('p');distance.dataset.distance='';
  if(userPosition)distance.textContent=distanceText(pins.get(row.id));
  content.append(distance);
  const search=document.createElement('a');
  search.href=flyerSearchUrl(row);search.textContent='Googleマップで探す';search.target='_blank';search.rel='noopener noreferrer';content.append(search);
  if(!readOnly){
   const place=document.createElement('button');
   place.type='button';place.className='secondary';place.textContent=approximate?'場所を登録':'場所を変更';
   place.disabled=busy;place.onclick=()=>actions.find(row.id);
   content.append(place);
   const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='詳細を編集';
   button.disabled=busy;button.onclick=event=>{event.stopPropagation();actions.edit(row.id)};
   content.append(actions.quick(row,{withMemo:true}),button);
  }
  if(mapStatus)content.append(actions.quick(row,{mapStatus:true,withMemo:true}));
  if(result&&readOnly&&!mapStatus){
   const feedback=document.createElement('p');feedback.setAttribute('role','status');feedback.textContent=result.text;
   content.append(feedback);
  }
  if(neighbors.length){
   const label=document.createElement('p');label.textContent='同じ場所にある施設';content.append(label);
   for(const neighbor of neighbors){
    const button=document.createElement('button');button.type='button';button.className='secondary';
    button.textContent=neighbor.name;button.onclick=event=>{event.stopPropagation();show(neighbor.id,true)};content.append(button);
   }
  }
  return content;
 }
 function focus(id){
   const pin=pins.get(id)?.coordinate;
   if(!pin)return;
   view.setView(pin,Math.max(view.getZoom(),17),{animate:false});show(id,true);
 }
 // Retain offscreen coordinates for focus and nearby sorting, without Leaflet layers.
 const renderer=canvasRenderer({tolerance:10});
 const colors=[...legend.querySelectorAll('[data-status]')].map(el=>getComputedStyle(el).getPropertyValue('--flyer-color').trim());
 const keyboard=document.createElement('div');keyboard.className='flyer-pin-keys';canvas.after(keyboard);
 function drawVisible(){
  const bounds=view.getBounds();
  for(const [id,pin] of pins){
   if(!bounds.contains(pin.coordinate)){pin.node?.remove();pin.node=null;continue}
   if(pin.node)continue;
   const color=colors[pin.statusIndex];
   const dot=circleMarker(pin.coordinate,{renderer,radius:12,weight:3,
    color:pin.approximate?color:'#fff',fillColor:pin.approximate?'#fff':color,
    fillOpacity:1,opacity:1,bubblingMouseEvents:false}).addTo(view);
   dot.on('click',()=>show(id,true));
   // Canvas has no focusable children. Keep an equivalent keyboard control.
   const button=document.createElement('button');
   button.type='button';button.textContent=pin.label;
   button.onclick=()=>show(id,true);keyboard.append(button);
   pin.node={remove(){dot.remove();button.remove()}};
  }
 }
 view.on('moveend resize',drawVisible);
 function update(rows,archived,busy,messages){
   lastUpdate=[rows,archived,busy,messages];
   const readOnly=archived||!actions.canEdit();
   const mapStatus=readOnly&&!archived&&actions.canMapStatus();
   const located=rows.filter(position),ids=new Set(located.map(row=>row.id));
   for(const [id,pin] of pins)if(!ids.has(id)){pin.node?.remove();pins.delete(id)}
   const byCoordinate=new Map();
   for(const row of located){
    const key=String(position(row));
    if(!byCoordinate.has(key))byCoordinate.set(key,[]);
    byCoordinate.get(key).push(row);
   }
   for(const row of located){
    const coordinate=position(row),approximate=!flyerLocation(row);
    const neighbors=byCoordinate.get(String(coordinate)).filter(item=>item.id!==row.id);
    const signature=JSON.stringify([row.revision,row.name,row.status,row.memo,coordinate,approximate,readOnly,mapStatus,busy,messages.get(row.id),neighbors.map(item=>[item.id,item.name])]);
    const current=pins.get(row.id);
    if(current?.signature===signature)continue;
    const index=statuses.indexOf(row.status);
    current?.node?.remove();
    const label=row.name+' '+row.status+(approximate?' 概略位置':'');
    pins.set(row.id,{signature,coordinate,approximate,label,statusIndex:index,content:()=>venueDetails(row,readOnly,mapStatus,busy,messages.get(row.id),neighbors,approximate)});
    if(row.id===selected)show(selected);
   }
   if(selected&&!pins.has(selected))show(null);
   const idsKey=JSON.stringify([...ids]);
   if(!userPosition&&idsKey!==previousIds&&located.length)view.fitBounds(latLngBounds(located.map(position)),{padding:[28,28],maxZoom:15,animate:false});
   if(!view.hasLayer(background))background.addTo(view);
   previousIds=idsKey;drawVisible();
   const approximateCount=located.filter(row=>!flyerLocation(row)).length;
   approximateLabel.hidden=!approximateCount;
   host.querySelector('[data-map-count]').textContent='ピン'+located.length+'件・ピンのない施設'+(rows.length-located.length)+'件';
   showUnlocated(rows,readOnly,busy);renderNearby();
 }
 return {focus,update,destroy(){stopLocation();active=false;view.remove();host.replaceChildren()}
 };
}
