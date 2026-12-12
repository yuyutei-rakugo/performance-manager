const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('flyer-map.js','utf8').replace(/^import .*;$/gm,'').replace(/export /g,'');
let timer,request,attempts=0;
const layers=[],moves=[];
const layer=(xy,style)=>({addTo(){layers.push(style);return {bindTooltip(label){assert.equal(label,"現在地")},getLatLng:()=>({lat:xy[0],lng:xy[1]})}}});
const context={
 circle:layer,circleMarker:layer,
 navigator:{geolocation:{getCurrentPosition(success,error,options){attempts++;request={success,error};assert.equal(options.timeout,10000)}}},
 setTimeout(fn,delay){assert.equal(delay,10000);timer=fn},clearTimeout(){timer=null}
};
vm.runInNewContext(source,context);
const status={dataset:{}},button={},view={createPane:()=>({style:{}})};
const open=()=>context.showCurrentPosition(view,button,status,(xy,auto)=>moves.push([...xy,auto]));
const position={coords:{latitude:35.74,longitude:140.82,accuracy:42}};
const close=open();
assert.equal(attempts,1);
assert.equal(status.textContent,'現在地を確認中…');
timer();
assert.match(status.textContent,/位置情報/);
request.success(position);
assert.equal(layers.length,0);
button.onclick();request.error({code:1});
assert(!button.disabled);
assert.match(status.textContent,/位置情報/);
button.onclick();request.success(position);
assert.deepEqual(layers.map(x=>x.radius),[42,9]);
assert.equal(layers[1].fillColor,'#2e86de');
button.onclick();
assert.equal(attempts,4);
close();
open();request.success(position);
assert.deepEqual(moves.at(-1),[35.74,140.82,true]);
const stop=open();stop();request.success(position);
assert.equal(layers.length,4);
assert.equal(timer,null);
delete context.navigator.geolocation;
open();
assert.match(status.textContent,/位置情報/);
console.log('PASS automatic location, accuracy, recenter, denial, timeout, late callbacks, teardown and unavailable GPS');
