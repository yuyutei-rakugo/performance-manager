export function mountAttendanceReminderAdmin(menu, cloud) {
  const panel = document.createElement('details');
  panel.hidden = true;
  panel.innerHTML = `<summary>出欠リマインド</summary>
<p role="status"></p>
<button type="button" class="secondary" data-reload>最新の状況を確認</button>
<div data-controls hidden>
  <p>未回答の会員に、受付開始の3日後と通知締切の前日の午前8時台にお知らせします。</p>
  <p data-capacity></p>
  <div class="form-actions"><button type="button" class="secondary" data-global></button></div>
  <label>対象の予定<select data-events></select></label>
  <div data-event hidden>
    <h4 data-event-title></h4>
    <form>
      <label><input type="checkbox" name="enabled"> この予定の自動リマインドを有効にする</label>
      <label>通知締切（任意・日本時間）<input type="datetime-local" name="deadline"></label>
      <p>締切を過ぎると催促を止めます。回答欄は既存の受付設定に従います。</p>
      <button type="submit" class="secondary">予定の設定を保存</button>
    </form>
    <h4>現在の未回答者</h4>
    <p data-target-count></p><ul data-targets></ul>
    <h4>この予定の配信結果</h4>
    <p data-result></p>
    <p>端末への到達は、端末の通知欄で確認してください。</p>
    <button type="button" class="secondary" data-test>この端末にテスト通知を送る</button>
  </div>
</div>`;
  menu.querySelector('#push-report').after(panel);
  const get = selector => panel.querySelector(selector);
  const status = get('[role=status]');
  const controls = get('[data-controls]');
  const reload = get('[data-reload]');
  const global = get('[data-global]');
  const events = get('[data-events]');
  const details = get('[data-event]');
  const form = get('form');
  const submit = get('[type=submit]');
  const test = get('[data-test]');
  let account, report, pending = false, generation = 0;
  const eventKey = event => JSON.stringify([event.type, event.id]);
  const selected = () => report?.events.find(event => eventKey(event) === events.value);

  function syncButtons() {
    const event = selected();
    global.disabled = events.disabled = reload.disabled = pending;
    form.elements.enabled.disabled = form.elements.deadline.disabled = submit.disabled = pending || !event?.available;
    test.disabled = pending || !event?.available;
  }

  function renderEvent() {
    const event = selected();
    details.hidden = !event;
    if (!event) return;
    get('[data-event-title]').textContent = event.date + '　' + event.title;
    form.elements.enabled.checked = event.enabled;
    form.elements.deadline.value = event.deadline || '';
    const targets = event.targets || [];
    get('[data-target-count]').textContent = `${targets.length}人（通知登録 ${targets.filter(row => row.registered).length}人）`;
    get('[data-targets]').replaceChildren(...targets.map(row => {
      const item = document.createElement('li');
      item.textContent = row.name + ' ／ ' + (row.registered ? '通知登録済み' : '通知未登録');
      return item;
    }));
    const result = event.result;
    get('[data-result]').textContent = result
      ? new Date(result.at).toLocaleString('ja-JP', {timeZone:'Asia/Tokyo'}) +
        `　対象 ${result.target}人、通知サービス受付 ${result.accepted}件、失敗 ${result.failed}件、受付不明 ${result.unknown}件、失効 ${result.expired}件、除外 ${result.skipped}人。`
      : '配信記録はまだありません。';
    syncButtons();
  }

  function renderReport(next) {
    const previous = events.value;
    report = next;
    const capacity=get('[data-capacity]');
    const usage=report.capacity;
    capacity.hidden=!usage;
    if(usage){
      const kib=bytes=>(bytes/1024).toFixed(1)+' KiB';
      const near=usage.used>=usage.limit*0.8||usage.shared>=usage.sharedLimit*0.8;
      capacity.textContent='通知台帳 '+kib(usage.used)+' / '+kib(usage.limit)+'。保存領域全体 '+kib(usage.shared)+' / '+kib(usage.sharedLimit)+'。';
      if(usage.stopReason==='capacity'||near)
        capacity.textContent+=(usage.stopReason==='capacity'?' 容量不足のため自動リマインドを停止しました。':' 上限に近づいています。')+
          ' 送信記録は保持し、必要ならLINEで案内してください。管理者が保存領域を確認し、空き容量を確保してから再開してください。';
    }
    global.textContent = report.enabled ? '自動通知を停止' : '自動通知を有効にする';
    events.replaceChildren(new Option('予定を選んでください', ''), ...report.events.map(event =>
      new Option(event.date + '　' + event.title + (event.enabled ? '（有効）' : ''), eventKey(event))));
    if (report.events.some(event => eventKey(event) === previous)) events.value = previous;
    controls.hidden = false;
    renderEvent();
  }

  function reset() {
    generation++;
    panel.open = false;
    report = undefined;
    pending = false;
    controls.hidden = details.hidden = true;
    status.textContent = '';
    get('[data-event-title]').textContent = '';
    get('[data-target-count]').textContent = '';
    get('[data-targets]').replaceChildren();
    get('[data-result]').textContent = '';
    events.replaceChildren();
    form.reset();
    syncButtons();
  }

  async function run(operation, success, message = '確認中…') {
    if (!account || !menu.open || !panel.open || pending) return;
    const current = generation;
    pending = true;
    syncButtons();
    status.textContent = message;
    try {
      await operation(() => current === generation && menu.open && panel.open);
      if (current === generation && menu.open && panel.open) status.textContent = success;
    } catch (error) {
      if (current === generation && menu.open && panel.open)
        status.textContent = '操作を確認できませんでした。' + error.message;
    } finally {
      if (current === generation) {
        pending = false;
        syncButtons();
      }
    }
  }

  function request(fields, message = '') {
    return run(async current => {
      const next = await cloud.push('attendanceReminderAdmin', fields);
      if (current()) renderReport(next);
    }, message, fields.operation === 'report' ? '読み込み中…' : '保存中…');
  }
  const load = () => request({operation:'report'});
  panel.addEventListener('toggle', () => {
    if (panel.open) {
      if (!report) void load();
    } else {
      reset();
    }
  });
  reload.onclick = () => load();
  global.onclick = () => {
    if (!report) return;
    const enabled = !report.enabled;
    return request({operation:'configure', enabled, revision:report.revision},
      enabled ? '自動リマインドを有効にしました。' : '自動リマインドを停止しました。');
  };
  events.onchange = renderEvent;
  form.onsubmit = event => {
    event.preventDefault();
    const item = selected();
    if (!item?.available) return;
    return request({operation:'configureEvent', type:item.type, id:item.id, revision:item.revision,
      enabled:form.elements.enabled.checked, deadline:form.elements.deadline.value || null},
    '予定の設定を保存しました。');
  };
  test.onclick = () => {
    const event = selected();
    if (!event?.available) return;
    return run(async current => {
      const registration = await navigator.serviceWorker?.getRegistration();
      const subscription = await registration?.pushManager?.getSubscription();
      if (!subscription) throw Error('先にこの端末の通知を登録してください。');
      if (!current()) return;
      await cloud.push('attendanceReminderTest', {type:event.type,id:event.id,
        endpoint:subscription.endpoint,keys:subscription.toJSON().keys});
    }, '通知サービスがテストを受け付けました。端末の通知欄を確認してください。', 'テストを送信中…');
  };
  menu.addEventListener('close', reset);
  return next => {
    if (next !== account) {
      reset();
      account = next;
    }
    panel.hidden = !account;
  };
}
