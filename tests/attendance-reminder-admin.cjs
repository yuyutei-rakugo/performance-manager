const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

(async () => {
  const {mountAttendanceReminderAdmin} = await import('../attendance-reminder-admin.js');
  const {window} = new JSDOM('<dialog open><details id="push-report"></details></dialog>');
  const {document} = window;
  global.document = document;
  global.Option = window.Option;
  const tests = [];
  const calls = [];
  const endpoint = 'https://example.invalid/fixture';
  Object.defineProperty(globalThis, 'navigator', {configurable:true, value:{
    serviceWorker:{getRegistration:async () => ({pushManager:{getSubscription:async () => ({
      endpoint,toJSON:() => ({keys:{p256dh:'fixture',auth:'fixture'}})
    })}})}
  }});
  const sample = {
    type:'rehearsal', id:'fixture', title:'<師匠稽古>', date:'2026-12-25', enabled:false,
    deadline:null, revision:0, available:true,
    targets:[{name:'会員A',registered:true},{name:'会員B',registered:false}],
    result:{at:'2026-12-24T23:30:00Z',target:2,accepted:1,failed:0,unknown:1,expired:0,skipped:1},
  };
  const report = {enabled:false,revision:0,events:[sample]};
  let delayed;
  const cloud = {push:async (action, fields) => {
    calls.push({action,fields});
    if (action === 'attendanceReminderTest') {tests.push(fields);return {};}
    if (delayed) return delayed;
    if (fields.operation === 'configure') return {...report,enabled:fields.enabled,revision:1};
    if (fields.operation === 'configureEvent') return {...report,events:[{...sample,...fields}]};
    return report;
  }};
  const menu = document.querySelector('dialog');
  const syncAccount = mountAttendanceReminderAdmin(menu,cloud);
  const panel = menu.querySelector('#push-report + details');
  const get = selector => panel.querySelector(selector);
  assert.equal(panel.hidden,true);
  syncAccount('admin-1');
  assert.equal(panel.hidden,false);
  assert.equal(calls.length,0,'do not read before opening the report');
  panel.open = true;
  await get('[data-reload]').onclick();
  const picker = get('[data-events]');
  picker.selectedIndex = 1;
  picker.onchange();
  assert.equal(picker.selectedOptions[0].textContent,'2026-12-25　<師匠稽古>');
  assert.match(get('[data-target-count]').textContent,/2人（通知登録 1人）/);
  assert.match(get('[data-targets]').textContent,/会員B ／ 通知未登録/);
  assert.match(get('[data-result]').textContent,/通知サービス受付 1件.*受付不明 1件/);
  const form = get('form');
  form.elements.enabled.checked = true;
  form.elements.deadline.value = '2026-12-24T18:30';
  await form.onsubmit(new window.Event('submit'));
  assert.deepEqual(calls.at(-1).fields,{operation:'configureEvent',type:'rehearsal',id:'fixture',enabled:true,deadline:'2026-12-24T18:30',revision:0});
  await get('[data-global]').onclick();
  assert.equal(calls.at(-1).fields.enabled,true);
  await get('[data-global]').onclick();
  assert.equal(calls.at(-1).fields.enabled,false);
  await get('[data-test]').onclick();
  assert.equal(tests.length,1);
  assert.equal(tests[0].endpoint,endpoint);
  assert.equal(tests[0].id,'fixture');
  assert.match(get('[role=status]').textContent,/通知サービスがテストを受け付けました/);

  let release;
  delayed = new Promise(resolve => {release = resolve;});
  const pending = get('[data-reload]').onclick();
  syncAccount(null);
  release(report);
  await pending;
  assert.equal(panel.hidden,true);
  assert.equal(get('[data-targets]').textContent,'');
  assert.equal(picker.options.length,0);
  window.close();
  console.log('PASS reminder admin lazy loading, controls and report, self-device test, and stale-account cleanup');
})().catch(error => { console.error(error); process.exitCode = 1; });
