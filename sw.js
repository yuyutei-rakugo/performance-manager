const prefix='notebook-static-'+self.registration.scope+'-';
const staticCache=prefix+'20270116-offline-guide';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 if(typeof caches!=='undefined')for(const key of await caches.keys().catch(()=>[]))if(key.startsWith(prefix)&&key!==staticCache)await caches.delete(key);
 await self.clients.claim();
})()));
async function staticAsset(request){
 const hit=await caches.match(request,{cacheName:staticCache}).catch(()=>null);
 if(hit)return hit;
 const response=await fetch(request);
 if(response.ok&&!response.redirected&&/javascript|text\/css/i.test(response.headers.get('content-type'))){
  try{await (await caches.open(staticCache)).put(request,response.clone())}catch{}
 }
 return response;
}
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method==='GET'&&request.mode!=='navigate'&&request.url.startsWith(self.registration.scope)&&
    /\.(js|css)$/.test(url.pathname)&&/^\?v=[\w.-]+$/.test(url.search)){
  event.respondWith(staticAsset(request));
  return;
 }
 if(event.request.mode!=='navigate'||new URL(event.request.url).origin!==self.location.origin)return;
 event.respondWith(fetch(event.request,{cache:'no-store'}).catch(()=>new Response(offlinePage,{status:200,headers:{'Content-Type':'text/html; charset=utf-8'}})));
});

// Only the read-only shell is bundled. Personal data stays in the signed-in browser.
function showOffline(){
 const add=(tag,value)=>{
  const node=document.createElement(tag);
  node.textContent=value;document.querySelector('main').append(node);
 };
 try{
  const store=localStorage.getItem('yuitei.session')?localStorage:sessionStorage;
  let saved;try{saved=JSON.parse(store.getItem('yuitei.offline'));}catch{saved=null;}
  if(!saved?.token||saved.token!==store.getItem('yuitei.session')){add('p','保存済みの予定がありません。電波のある場所で一度開いてから、もう一度お試しください。');return;}
  let shown=false;for(const[name,title]of [['events','公演'],['rehearsals','稽古']]){
   const list=saved[name];
   if(!list){if(name==='rehearsals'&&!shown)add('p','保存済みの予定がありません。電波のある場所で一度開いてから、もう一度お試しください。');continue;}shown=true;
   add('h2',title);
   add('small',new Date(list.time).toLocaleString('ja-JP')+' 時点の内容');
   for(const row of list.rows)add('p',row);
   if(!list.rows.length)add('p','予定はありません。');
  }
 }catch{}
}
const offlinePage=`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>結友亭の帳面</title><body style="padding:16px;color:#071d42;background:#fffaf0">
<h1>結友亭の帳面</h1><p>電波が弱いようです。閲覧のみできます。</p>
<button onclick="location.reload()" style="font-size:20px;padding:16px 32px;min-height:56px">再読み込み</button><main></main><script>(${showOffline.toString()})()</script></body></html>`;

self.addEventListener('push',event=>{
 if(!event.data)return;
 event.waitUntil((async()=>{
  let message;
  try{message=event.data.json()}catch{return}
  if(!message?.id||typeof message.title!=='string'||typeof message.body!=='string')return;
  const url=new URL('./',self.registration.scope);
  await self.registration.showNotification(message.title,{
   data:message.kind==='attendance'&&['event','rehearsal'].includes(message.type)&&validAttendanceId(message.detail)
    ?{attendance:{type:message.type,id:message.detail}}
    :message.kind==='test'&&/^[a-zA-Z0-9-]{36}$/.test(message.receipt||'')?{receipt:message.receipt}:null,
   body:message.body,tag:message.id,renotify:false,
   icon:new URL('notebook-pixel-any-192-v3.png',url).href,
  });
 })());
});
function validAttendanceId(id){
 return typeof id==='string'&&id.length>=1&&id.length<=160&&!/[^A-Za-z0-9:_-]/.test(id)&&
  !['__proto__','constructor','prototype'].includes(id);
}
async function openAttendanceInClient(client,attendance){
 if(!client?.postMessage||typeof MessageChannel!=='function')return false;
 const channel=new MessageChannel();
 return new Promise(resolve=>{
  function done(opened){
   clearTimeout(timeout);
   channel.port1.close();
   resolve(opened);
  }
  const timeout=setTimeout(()=>done(false),400);
  channel.port1.onmessage=event=>done(event.data===true);
  try{client.postMessage({kind:'open-attendance-link',...attendance},[channel.port2])}
  catch{done(false)}
 });
}
self.addEventListener('notificationclick',event=>{
 const target=event.notification.data?.attendance;
 const attendance=['event','rehearsal'].includes(target?.type)&&validAttendanceId(target?.id)?target:null;
 const rehearsalPage='rehearsals';
 const url=new URL(attendance?.type==='rehearsal'?`${rehearsalPage}.html`:'./',self.registration.scope);
 if(attendance){
  url.searchParams.set('attendance',attendance.id);
 }
 const receipt=event.notification.data?.receipt;
 const test=/^[a-zA-Z0-9-]{36}$/.test(receipt||'');
 if(test){
  // Make this a document navigation even when the app is open at its home URL.
  // The receipt remains in the fragment and is not sent with the page request.
  url.searchParams.set('notification','test');
  url.hash='push-open='+receipt;
 }
 event.notification.close();
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const indexPath=new URL('index.html?v=20270103-notebook',self.registration.scope).pathname;
  const existing=windows.find(client=>{
   const page=new URL(client.url);
   return page.origin===url.origin&&(page.pathname===url.pathname||
    url.pathname===new URL('./',self.registration.scope).pathname&&page.pathname===indexPath);
  });
  if(attendance){
   if(await openAttendanceInClient(existing,attendance)){
    try{await existing.focus()}catch{}
   }else await self.clients.openWindow(url.href);
   return;
  }
  // A scheduled notice needs only the existing list. A test receipt needs its
  // own navigation, so leave any open tab and its drafts intact.
  if(existing&&!test){
   try{await existing.focus();return}catch{}
  }
  await self.clients.openWindow(url.href);
 })());
});
