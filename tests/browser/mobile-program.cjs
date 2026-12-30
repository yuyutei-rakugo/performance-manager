const assert=require('node:assert/strict');
const {mkdir}=require('node:fs/promises');
const {chromium}=require('playwright');

const root=new URL(process.env.AUDIT_URL||'http://127.0.0.1:8151/');
assert.equal(root.hostname,'127.0.0.1');
const endpoint='https://script.google.com/macros/s/program-fixture/exec';
const baseline=process.env.CAPTURE_BASELINE==='1';
const title='年末に開催する結友亭の模擬落語会・全員で楽しむ長い題名の確認'.repeat(3);
const longName='長い高座名でご案内する模擬演者';
const longPiece='年の瀬にみんなで聞きたいとても長い演目の題名';
const event={id:'late-event',title,date:'2099-12-21',time:'23:50',venue:'模擬会場',memo:'',
 performers:[
  {name:'',stageName:longName,piece:longPiece,minutes:10.5,guest:true},
  {name:'',stageName:'仲入り',piece:'休憩',type:'break',minutes:5},
  {name:'',stageName:'模擬の二番手',piece:'演目未定',minutes:1},
  {name:'',stageName:'模擬の三番手',piece:'寿限無',minutes:3,endTime:'00:30'},
 ],checklist:[{label:'準備',done:false}]};
const practice={id:'practice',title:'通常稽古',date:'2099-12-20',time:'14:00',venue:'模擬会場',notes:'',practices:[]};
const views=baseline?[[320,345,200]]:[
 ...[320,360,390,430].flatMap(w=>[100,200].map(z=>[w,740,z])),
 [900,740,100],[740,390,100],[740,390,200],[320,345,100],[320,345,200],
];
const dir='test-artifacts/mobile-program';
async function run(browser,[width,height,zoom]){
 const tag=[baseline?'before':'after',width,height,zoom].join('-');
 const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
 try{
  const page=await context.newPage();
  await require('./open-notebook.js')(page);
  const cancelLabel=width<=650||height<=480?'取消':'キャンセル';
  page.setDefaultTimeout(6500);
  await page.addInitScript(()=>localStorage.setItem('yuitei.session','fixture'));
  await page.route('**/*',r=>r.request().url().startsWith(root.href)||r.request().url()===endpoint?r.fallback():r.abort());
  await page.route('**/cloud-config.json',r=>r.fulfill({json:{enabled:true,provider:'apps-script',endpoint}}));
  const unsetTime=width===430&&zoom===100;
  const items={events:[{...structuredClone(event),time:unsetTime?'':event.time}],rehearsals:[structuredClone(practice)]};
  const revisions={events:1,rehearsals:1};
  let rejectSave=width===320&&height===345&&zoom===200;
  let writes=0;
  await page.route(endpoint,r=>{
   const req=r.request().postDataJSON();
   let response={ok:true};
   if(req.action==='session')response.member={id:'editor',name:'模擬編集者',role:'editor',mealAttendanceRevision:2,active:true};
   if(req.action==='read')response.doc={items:items[req.name]||[],revision:revisions[req.name]||0};
   if(req.action==='roster')response.members=[];
   if(req.action==='attendanceRead')response.rows=[];
   if(req.action==='save'){
    writes++;
    assert.equal(req.revision,revisions[req.name]);
    if(rejectSave){rejectSave=false;response={ok:false,error:'模擬通信失敗'}}
    else{items[req.name]=req.items;response.revision=++revisions[req.name]}
   }
   return r.fulfill({headers:{'access-control-allow-origin':'*'},json:response});
  });
  async function go(part=''){
   await page.goto(new URL(part,root).href);
   const toggle=page.locator('body > nav [data-management-mode]');await toggle.waitFor();if(await toggle.getAttribute('aria-pressed')==='false')await toggle.click();
   if(zoom===200)await page.addStyleTag({content:'html{font-size:200%!important}'});
  }
  async function fit(dialog){
   assert(await dialog.evaluate(node=>document.documentElement.scrollWidth<=innerWidth&&node.scrollWidth<=node.clientWidth+1));
  }
  async function shot(name){
   if(width===320&&height===345&&zoom===200)await page.screenshot({path:`${dir}/${tag}-${name}.png`});
  }
  await go();
  await page.locator('[data-event=late-event]').click();
  const detail=page.locator('#event-dialog');
  assert.equal(await detail.locator('h2').textContent(),title);
  const table=detail.locator('.event-program-table');
  await table.locator('tbody tr').first().locator('td').nth(2).scrollIntoViewIfNeeded();
  await shot('program');
  const edit=detail.getByRole('button',{name:'編集する',exact:true});
  await edit.scrollIntoViewIfNeeded();
  await shot('detail');
  if(baseline){
   await edit.click({timeout:1400}).then(()=>console.log('Baseline edit clicked'),()=>console.log('Baseline edit obstructed'));
   // Capture the underlying old table as well. The untouched screenshot above
   // records the sticky heading which otherwise obscures it.
   const unpin=await page.addStyleTag({content:'#event-dialog .dialog-head{position:static}'});
   await table.locator('tbody tr').first().locator('td').nth(2).scrollIntoViewIfNeeded();
   await shot('program-table-only');
   await unpin.evaluate(node=>node.remove());
  }else{
   await fit(detail);
   const rows=table.locator('tbody tr');
   assert.equal(await rows.count(),4);
   assert.match(await rows.nth(0).textContent(),unsetTime?/10分30秒.*時間未定/:/10分30秒.*翌日 00:00:30/);
   assert.match(await rows.nth(1).textContent(),/仲入り.*5分00秒/);
   assert.match(await rows.nth(3).textContent(),unsetTime?/終了予定00:30/:/翌日 00:30/);
   const expectCards=width<=430||zoom===200;
   assert.equal(await rows.first().evaluate(el=>getComputedStyle(el).display),expectCards?'grid':'table-row');
   if(expectCards){
    const widths=await rows.first().locator('td').evaluateAll(cells=>cells.map(cell=>cell.getBoundingClientRect().width));
    assert.equal(widths[1],widths[2],'performer and piece must each use the full row');
    if(width===320&&zoom===200)assert.equal(widths[3],widths[2],'duration and end time must stack at 320px and 200%');
   }
   if((width===320&&height===345&&zoom===200)||((width===390||width===900)&&zoom===100)){
    await page.evaluate(()=>{window.print=()=>{}});
    await detail.locator('#print-program').click();
    const sheet=page.locator('body > #program-sheet');
    assert.equal(await sheet.count(),1);
    assert(!await sheet.isVisible());
    await page.emulateMedia({media:'print'});
    assert(await sheet.isVisible());
    assert(!await detail.isVisible());
    assert.equal(await sheet.locator('tbody tr').count(),4);
    assert.equal(await sheet.locator('thead').evaluate(el=>getComputedStyle(el).display),'table-header-group');
    assert.equal(await sheet.locator('h1').textContent(),title);
    assert.match(await sheet.innerText(),/模擬会場/);
    const pdf=await page.pdf({format:'A4',preferCSSPageSize:true,path:dir+'/preview-'+width+'.pdf'});
    assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,1);
    await page.emulateMedia({media:'screen'});
    await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
    assert.equal(await sheet.count(),0);
    assert(await detail.isVisible());
    assert(!await page.locator('body.print-program').count());
   }
   await edit.click();
   const form=detail.locator('#event-form');
   const venue=form.locator('[name=venue]');
   await venue.click();
   await venue.fill('変更後の模擬会場');
   await form.getByText('未保存',{exact:true}).waitFor();
   const save=form.getByRole('button',{name:'変更を保存する'});
   await save.click();
   if(width===320&&height===345&&zoom===200){
    await form.getByText(/模擬通信失敗/).waitFor();
    assert.equal(await venue.inputValue(),'変更後の模擬会場');
    assert((await save.boundingBox()).height<85);
    await shot('event-save-failure');
    await save.click();
   }
   await detail.getByText('公演を保存しました。',{exact:true}).waitFor();
   assert.equal(items.events[0].venue,'変更後の模擬会場');
   assert.equal(items.events[0].performers[0].minutes,10.5);
   await edit.click();
   await form.locator('[name=venue]').fill('破棄する変更');
   const cancel=form.getByRole('button',{name:cancelLabel,exact:true});
   assert.equal(await cancel.innerText(),cancelLabel);
   await cancel.click();
   await page.getByRole('button',{name:'編集を続ける'}).click();
   assert.equal(await form.locator('[name=venue]').inputValue(),'破棄する変更');
   await detail.getByRole('button',{name:'閉じる',exact:true}).click();
   await page.getByRole('button',{name:'変更を破棄する'}).click();
   assert.equal(writes,width===320&&height===345&&zoom===200?2:1);
  }
  await go('rehearsals.html');
  await page.locator('[data-open-rehearsal=practice]').click();
  const rehearsal=page.locator('#rehearsal-dialog');
  await rehearsal.locator('#edit-rehearsal-inside').click();
  const rehearsalForm=rehearsal.locator('#rehearsal-form');
  const rehearsalSave=rehearsalForm.getByRole('button',{name:'変更を保存する'});
  await rehearsalSave.waitFor();
  await shot('rehearsal-editor');
  if(!baseline){
   await fit(rehearsal);
   const cancel=rehearsalForm.getByRole('button',{name:cancelLabel,exact:true});
   assert.equal(await cancel.innerText(),cancelLabel);
   assert((await rehearsalSave.boundingBox()).height<120);
   const venue=rehearsalForm.locator('[name=venue]');
   await venue.click();
   await venue.fill('稽古の新しい模擬会場');
   await rehearsalSave.click();
   await rehearsal.getByText('稽古予定を保存しました。',{exact:true}).waitFor();
   assert.equal(items.rehearsals[0].venue,'稽古の新しい模擬会場');
  }
  console.log('PASS',tag);
 }finally{await context.close()}
}
(async()=>{
 await mkdir(dir,{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{for(const view of views)await run(browser,view)}
 finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
