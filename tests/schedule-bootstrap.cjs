const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 for(const enabled of [false,true]){
  const w=new JSDOM('',{url:'https://example.test',runScripts:'outside-only'}).window;
  const seed=JSON.stringify([{title:'既存の予定'}]);
  w.localStorage.setItem('yuitei.events.v1',seed);
  w.localStorage.setItem('yuitei.rehearsals.v1','broken');
  let requests=0;
  w.fetch=async()=>{requests++;return {ok:true,json:async()=>({enabled})}};
  w.eval(fs.readFileSync('schedule-bootstrap.js','utf8').replace(/export /g,''));
  assert.equal((await w.loadCloudConfig()).enabled,enabled);
  await w.loadCloudConfig();
  assert.equal(requests,1);
  assert.equal(w.localStorage.getItem('yuitei.events.v1'),seed);
  assert.equal(w.localStorage.getItem('yuitei.rehearsals.v1'),'broken');
  assert.equal(w.applyConfirmedSchedule,undefined);
  w.close();
 }
 console.log('PASS configuration cache, offline and online startup leave legacy data untouched');
})();
