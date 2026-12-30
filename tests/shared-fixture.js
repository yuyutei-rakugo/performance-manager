// Use the test window's storage as a mock server so reload tests can share snapshots.
module.exports=w=>({
 async seed(kind){return (await w.fetch(kind==='schedule'?'schedule-photo':'history-data')).json()},
 state:{configured:true,ready:true,user:{uid:'test'},role:'admin',stageName:'勇水'},
 can:op=>op!=='editing'||!w.document.body.classList.contains('standard-view'),
 onState(fn){fn(this.state)},
 watch(name,fn){
  const data=JSON.parse(w.localStorage.getItem('yuitei.'+name+'.v1')||'null');
  fn(name==='events'?{items:data||[],revision:1}:{...data,useBuiltInHistory:true,revision:1});
  return ()=>{};
 },
 async readShared(){return {items:[],revision:1}},
 async save(name,{items}){
  w.localStorage.setItem('yuitei.'+name+'.v1',JSON.stringify(name==='events'?items:{items}));
  return 2;
 }
});
