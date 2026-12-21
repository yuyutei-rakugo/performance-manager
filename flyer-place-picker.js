import {loadStyles,showCurrentPosition} from './flyer-map.js?v=20261221-pin-save';
import {map, tileLayer, marker, divIcon, control} from './vendor/leaflet/leaflet.min.esm.js';
export async function mountPlacePicker(host,initial,choose,options={}){
 host.textContent='地図を読み込み中…';
 await loadStyles();
 if(!host.isConnected)return ()=>{};
 const canvas=document.createElement('div');canvas.className='flyer-map-canvas';canvas.setAttribute('aria-label','施設の位置を地図で指定');
 const feedback=document.createElement('p');feedback.className='pin-guide';feedback.setAttribute('role','status');feedback.textContent='地図を拡大し、施設の位置を押してください。';
 const submit=document.createElement('button');submit.type='button';submit.className='secondary';submit.textContent=options.submitLabel||'この位置を使う';submit.disabled=true;
 host.replaceChildren(feedback,canvas,...(options.readOnly||options.inline?[]:[submit]));
 const view=map(canvas,{preferCanvas:true,scrollWheelZoom:false,maxZoom:21,zoomControl:false}).setView(initial||[35.85,140.72],initial?18:11);
 control.zoom({zoomInTitle:'拡大',zoomOutTitle:'縮小'}).addTo(view);
 const tileOptions={attribution:'<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener noreferrer">地理院タイル</a> | © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',updateWhenIdle:true,keepBuffer:0,updateWhenZooming:false,maxNativeZoom:17,maxZoom:21,referrerPolicy:'no-referrer'};
 const standard=tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',tileOptions).addTo(view);
 const aerial=tileLayer('https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',tileOptions);
 let background=standard;
 const tileWarning=document.createElement('p');tileWarning.className='flyer-tile-warning';tileWarning.setAttribute('role','status');tileWarning.hidden=true;tileWarning.textContent='地図の背景を取得できませんでした。地図を閉じて開き直すと再試行できます。施設だけ先に登録しても構いません。';host.prepend(tileWarning);
 for(const layer of [standard,aerial]){
  layer.on('tileerror',()=>{if(layer===background&&tileWarning.hidden){tileWarning.hidden=false;tileWarning.scrollIntoView?.({block:'nearest'})}});
  layer.on('loading',()=>{if(layer===background)tileWarning.hidden=true});
 }
 const switchLayer=document.createElement('button');
 switchLayer.type='button';switchLayer.className='secondary';switchLayer.textContent='航空写真';
 switchLayer.setAttribute('aria-label','航空写真に切り替え');
 switchLayer.onclick=()=>{
  background.remove();tileWarning.hidden=true;
  background=background===standard?aerial:standard;
  background.addTo(view);
  switchLayer.textContent=background===aerial?'通常の地図':'航空写真';
  switchLayer.setAttribute('aria-label',switchLayer.textContent+'に切り替え');
 };
 host.insertBefore(switchLayer,canvas);
 let selected=initial,positionMarker;
 const pin=divIcon({className:'flyer-adjust-pin',iconSize:[44,44],iconAnchor:[22,36]});
 const undo=document.createElement('button');
 undo.type='button';undo.className='secondary';undo.hidden=true;undo.textContent='最初の位置に戻す';
 const placed=latlng=>{
  undo.hidden=!initial;
  selected=[latlng.lat,latlng.lng];
  submit.disabled=false;feedback.textContent='ピンを移動しました。位置を確認して保存してください。';
  // Keep the pin's full touch target clear of the map controls and attribution.
  view.panInside(latlng,{paddingTopLeft:[60,60],paddingBottomRight:[24,60],animate:false});
  options.onMove?.(selected);
 };
 const setMarker=xy=>{
  if(positionMarker){positionMarker.setLatLng(xy);return}
  positionMarker=marker(xy,{icon:pin,draggable:!options.readOnly,keyboard:false,autoPan:false}).addTo(view);
  positionMarker.getElement().setAttribute('aria-label',options.readOnly?'施設のピン':'動かせる施設のピン');
  positionMarker.on('dragend',()=>placed(positionMarker.getLatLng()));
 };
 if(initial){
  setMarker(initial);
  host.append(undo);
  undo.onclick=()=>{
   selected=initial;setMarker(initial);view.setView(initial,18,{animate:false});
   feedback.textContent=originalGuide;undo.hidden=true;options.onMove?.(initial,{restored:true});
   feedback.scrollIntoView({block:'nearest'});
  };
 }
 if(initial){submit.disabled=!!options.requireMove;feedback.textContent=options.instruction||'赤いピンを指で動かすか、正しい場所を押してください。拡大・縮小は＋／−で操作できます。'}
 const originalGuide=feedback.textContent;
 const locate=document.createElement('button');locate.type='button';locate.className='secondary';locate.textContent='現在地へ戻る';
 if(!options.readOnly)host.insertBefore(locate,canvas);
 if(options.readOnly){feedback.textContent='この場所で登録します。違う場合だけ「場所を変更」を押してください。';canvas.setAttribute('aria-label','登録する施設の場所')}
 const status=document.createElement('p');status.dataset.locationResult='';status.setAttribute('role','status');
 host.insertBefore(status,canvas);
 host.insertBefore(feedback,canvas);
 const stopLocation=showCurrentPosition(view,locate,status,(xy,automatic)=>{
  if(!automatic||!selected)view.setView(xy,17,{animate:false});
 },options.userPosition);
 view.on('click',({latlng})=>{
  if(options.readOnly)return;
  setMarker([latlng.lat,latlng.lng]);
  placed(latlng);
 });
 submit.onclick=()=>choose(selected);
 return ()=>{stopLocation();view.remove()};
}
