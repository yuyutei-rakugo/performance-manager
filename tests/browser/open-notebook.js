// Follow the normal start action on each navigation in tests of the main screen.
module.exports=page=>page.addInitScript(()=>{
 document.addEventListener('loaded',event=>{
  if(event.target.id==='opening-quote'){
   requestAnimationFrame(()=>event.target.querySelector(':scope > div > button:enabled')?.click());
  }
 },true);
});
