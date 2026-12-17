const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const src=fs.readFileSync(require('node:path').join(__dirname,'../record-transfer.js'),'utf8').replace(/^import .*;\n/gm,'').replace(/export /g,'');
const ctx={URL,location:{href:'https://example.test/performance-manager/'}};
vm.createContext(ctx);
vm.runInContext(src+'\nthis.invite=scheduleInvite;this.party=eventAfterparty;',ctx);
const base={id:'one',title:'公演',date:'2026-12-20',time:'14:00',venue:'会館'};
const baseline=ctx.invite('event',base);
for(const meal of [undefined,{state:'none',name:'打ち上げ',details:'旧詳細 https://example.test/menu'},{state:'cancelled',name:'打ち上げ'},{state:'considering'}]){
 assert.equal(ctx.party({...base,meal}),null);
 assert.equal(ctx.invite('event',{...base,meal}),baseline);
}
const make=(details,name='打ち上げ')=>({...base,meal:{state:'planned',name,details}});
assert.equal(ctx.invite('event',make('17:00〜 プライムリブ')),baseline+'\n打ち上げは17:00〜 プライムリブです。');
const linked=make('17:00〜 プライムリブ\nhttps://example.test/menu?q=1&v=2');
assert.equal(ctx.party(linked).details,'17:00〜 プライムリブ');
assert.equal(ctx.invite('event',linked),baseline+'\n打ち上げは17:00〜 プライムリブです。\n混むので、先に注文します。下のメニューから選んで、注文リストをコピーしてここへ送ってください。\nhttps://example.test/menu?q=1&v=2');
assert.equal(ctx.invite('event',make('','懇親会')),baseline+'\n懇親会があります。');
assert.equal(ctx.invite('rehearsal',linked),ctx.invite('rehearsal',base));
assert.equal(ctx.party(make('17:00\n会館','')).name,'打ち上げ');
assert.equal(ctx.party(make('17:00\n会館','')).details,'17:00 会館');
console.log('PASS event afterparty invite, optional links, inactive states and unchanged rehearsal invite');
