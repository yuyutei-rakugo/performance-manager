const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

const endpoint = 'https://script.google.com/macros/s/reminder-fixture/exec';
const notebook = 'http://127.0.0.1:8151/';
const root = path.resolve(__dirname, '../..');
const fixture = {
  enabled:false, revision:0, events:[{
    type:'rehearsal', id:'practice', title:'師匠稽古・食事会', date:'2099-12-16',
    available:true, enabled:true, deadline:'2099-12-15T18:00', revision:1,
    targets:[{name:'模擬会員A',registered:true},{name:'模擬会員B',registered:false}],
    result:{at:'2099-12-12T23:40:00Z',target:2,accepted:1,failed:0,unknown:1,expired:0,skipped:0}
  }]
};
const mime = {'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg'};

async function main() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  const evidence = process.env.ATTENDANCE_ADMIN_EVIDENCE || 'test-artifacts';
  await fs.mkdir(evidence,{recursive:true});
  try {
    for (const width of [320,360,390]) {
      const page = await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'});
      await require('./open-notebook.js')(page);
      const errors = [];
      const requests = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.href === endpoint) {
          const req = route.request().postDataJSON();
          requests.push(req.action);
          const reply = data => route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,...data}});
          if (req.action === 'session') return reply({member:{id:'admin-fixture',name:'模擬管理者',role:'admin',
            mealAttendance:true,mealAttendanceRevision:2,attendanceGuidanceRevision:1,attendanceReminderRevision:1}});
          if (req.action === 'read') return reply({doc:{revision:1,items:[]}});
          if (req.action === 'attendanceReminderAdmin') return reply(fixture);
          if (req.action === 'roster') return reply({members:[]});
          return reply({allowed:false});
        }
        if (url.origin !== new URL(notebook).origin) return route.abort();
        if (url.pathname === '/cloud-config.json') return route.fulfill({json:{enabled:true,provider:'apps-script',endpoint}});
        const relative = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        if (!/^[\w.-]+$/.test(relative)) return route.fulfill({status:404,body:''});
        const suffix = path.extname(relative);
        const body = await fs.readFile(path.join(root,relative)).catch(() => null);
        return route.fulfill(body ? {body,contentType:mime[suffix] || 'application/octet-stream'} : {status:404,body:''});
      });
      await page.addInitScript(() => localStorage.setItem('yuitei.session','mock-token'));
      await page.goto(notebook);
    await page.locator('body > nav [data-management-mode]').click();
      await page.getByRole('button',{name:'設定',exact:true}).click();
      const dialog = page.getByRole('dialog',{name:'設定'});
      await dialog.getByText('出欠リマインド',{exact:true}).waitFor();
      assert.equal(requests.filter(action => action === 'attendanceReminderAdmin').length,0);
      await dialog.getByText('出欠リマインド',{exact:true}).click();
      await dialog.getByLabel('対象の予定').selectOption({index:1});
      await dialog.getByText('模擬会員B ／ 通知未登録').waitFor();
      assert.match(await dialog.locator('[data-result]').textContent(),/受付不明 1件/);
      assert.deepEqual(errors,[]);
      assert(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth));
      await dialog.getByText('出欠リマインド',{exact:true}).evaluate(node => node.scrollIntoView({block:'start'}));
      await page.screenshot({path:path.join(evidence,`reminder-admin-${width}.png`)});
      await dialog.locator('[data-result]').evaluate(node => node.scrollIntoView({block:'center'}));
      await page.screenshot({path:path.join(evidence,`reminder-admin-results-${width}.png`)});
      await page.close();
    }
    console.log('PASS isolated reminder admin rendering at 320, 360 and 390 px');
  } finally {
    await browser.close();
  }
}
main().catch(error => {console.error(error);process.exitCode=1;});
