(()=>{
 const quotes=[
  ['落語とは一期一会。いつ最高の落語ができるか、自分でもわからない','立川談志'],
  ['落語を面白くするには、面白くしようとしないことだ。','古今亭志ん生・5代目'],
  ['他人の芸を見て、あいつは下手だなと思ったら、そいつは自分と同じくらい。同じくらいだなと思ったら、かなり上。うまいなあと感じたら、とてつもなく先へ行っているもんだ。','古今亭志ん生・5代目'],
  ['芸は人なり。やっぱり大事なんは人間性や','桂米朝'],
  ['落語を聞きなはれ。落語には生きていく方法がたくさん隠されています','桂米朝'],
  ['緊張の緩和によって笑いが生まれる','桂枝雀・2代目'],
  ['落語とは『人間の業』の肯定である','立川談志'],
  ['落語はお客さんの前で演じて、初めて完成する芸。','春風亭一之輔'],
  ['一流の人ほど、下の人間に優しい','桂文枝・6代目'],
  ['人の意見を聞き入れるということは、すごく大事','笑福亭鶴瓶'],
  ['稽古は裏切らない、ただし本番は稽古通りにはいかない','古今亭志ん朝'],
  ['客は神様じゃない、一緒に噺を作る仲間だ','三遊亭圓楽・5代目'],
  ['落語は「間」だ。言葉より、黙っている時間がものを言う','柳家小三治'],
  ['まくらは、お客さんの体温を測る時間だ','柳家権太楼'],
  ['落語は、聴く人の想像力に半分を預ける文学だ','矢野誠一'],
  ['江戸落語の粋は、説明しすぎない余白にある','暉峻康隆'],
  ['客席が静まり返る瞬間こそ、落語が一番熱くなっている','春風亭柳朝・5代目'],
  ['初心者の「わからない」は、演者の「伝え足りなさ」だ','柳家喬太郎'],
  ['稽古場でできないことは、高座でもできない','橘家圓蔵・8代目'],
  ['落語は、時代に合わせて変わる部分と、変えない芯の両方がいる','林家たい平']
 ];
 const key='yuitei.lastQuote';
 let last;
 try{last=localStorage.getItem(key)}catch{}
 function showQuote(panel){
  const choices=quotes.filter(([line])=>line!==last);
  const [line,name]=choices[Math.floor(Math.random()*choices.length)];
  panel.querySelector('blockquote').textContent=line;
  panel.querySelector('figcaption').textContent=name;
  last=line;
  try{localStorage.setItem(key,line)}catch{}
 }
 const figure='<figure class="rakugo-quote" aria-live="polite"><blockquote></blockquote><figcaption></figcaption></figure>';
 const opening=document.getElementById('opening-quote');
 opening?.addEventListener('start',()=>{
  opening.querySelector('button').insertAdjacentHTML('beforebegin',figure);
  showQuote(opening);
  opening.oncancel=e=>e.preventDefault();
  opening.showModal();
  const button=opening.querySelector('button');
  const finish=()=>opening.remove();
  button.onclick=finish;
  let elapsed=false;
  setTimeout(()=>{
   elapsed=true;
   if(!button.disabled)finish();
  },1200);
  opening.addEventListener('loaded',()=>{
   if(elapsed)return finish();
   button.disabled=false;
   button.textContent='帳面を開く';
  },{once:true});
 },{once:true});

 document.addEventListener('DOMContentLoaded',()=>{
  const actions=document.querySelector('.settings-actions');
  if(!actions)return;
  const opener=document.createElement('button');
  opener.type='button';
  opener.className='secondary quote-link';
  opener.textContent='落語家の名言';
  opener.setAttribute('aria-haspopup','dialog');
  actions.after(opener);
  const dialog=document.createElement('dialog');
  dialog.className='record-dialog quote-reader';
  dialog.setAttribute('aria-label','落語家の名言');
  dialog.innerHTML='<div class="dialog-body"><h2>落語家の名言</h2>'+figure+
   '<button type="button" class="primary">次の名言</button></div>';
  document.body.append(dialog);
  dialog.querySelector('button').onclick=()=>showQuote(dialog);
  opener.onclick=()=>{
   showQuote(dialog);
   dialog.showModal();
  };
 });
})();
