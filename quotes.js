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
  ['落語は、時代に合わせて変わる部分と、変えない芯の両方がいる','林家たい平'],
  ['「今なんどきだい」「へい、四つで」「五つ、六つ、七つ…」','『時そば』'],
  ['あんまり名前が長いもんだから、こぶが治っちまったよ','『寿限無』'],
  ['さんまは目黒にかぎる','『目黒のさんま』'],
  ['ここらで濃いお茶が一杯こわい','『饅頭こわい』'],
  ['抱かれているのは確かに俺だが、抱いている俺は一体誰だろう','『粗忽長屋』'],
  ['よそう、また夢になるといけねえ','『芝浜』'],
  ['半鐘はいけないよ、おジャンになるから','『火焔太鼓』'],
  ['酒柱が立った','『長屋の花見』'],
  ['こんなことやったら、お父つぁんなんか連れてこなんだらよかった','『初天神』'],
  ['一つにしては、たいそうお若く見える。どう見ても、ただだ','『子ほめ』'],
  ['穴が隠れて、屁の用心になります','『牛ほめ』'],
  ['ええ、屁でもありません','『転失気』'],
  ['それがこっちの思うツボじゃ','『壺算』'],
  ['こうしておりますと、ときどき猫が三両で売れます','『猫の皿』'],
  ['剃っても剃っても、髭がぞろぞろ','『ぞろぞろ』'],
  ['割れても末に、買わんとぞ思う','『崇徳院』'],
  ['磨くのはおよしなさい。また小判が出るといけません','『井戸の茶碗』'],
  ['あそこが私の寝床でございます','『寝床』'],
  ['ほら見ろ、やっぱり怒った。教えないほうがよかった','『長短』'],
  ['けがしてみねえ、あしたっから遊んでて酒飲むことができねえ','『厩火事』'],
  ['旦那……あなたも下駄履いたまんまじゃありませんか！','『宿屋の富』'],
  ['なに、うちへ来たのは先妻だ','『天災』'],
  ['うーん、弁慶にしておけ','『青菜』'],
  // 以下4件は2026年12月30日原文確認済み
  // https://www.cpra.jp/library/plaza_interview/vol022.html
  ['弟子に噺を教えることはできますが、間を教えることはできないんです。','桂歌丸'],
  // https://origin.city.komae.tokyo.jp/index.cfm/47,136347,605,3656,html
  ['落語は世界で最も省スペースでできる演劇なんですよ。','春風亭昇太'],
  // https://www.shiruporuto.jp/public/document/container/kataru/061_ichinosuke_shunputei.html
  ['お客さんの前でそのネタを話すことで、ようやく自分のものになっていく。','春風亭一之輔'],
  // https://www.saiseikai.or.jp/feature/konohito/momoka_chokaroh/
  ['それを笑ってもらい、少しでも心を軽くしてもらうのも私の仕事。','蝶花楼桃花'],
 ];
 const key='yuitei.lastQuote';
 let last;
 try{last=localStorage.getItem(key)}catch{}
 function showQuote(panel){
  const choices=quotes.filter(([line])=>line!==last);
  const [line,name]=choices[Math.floor(Math.random()*choices.length)];
  panel.classList.toggle('long-quote',line.length>45);
  panel.querySelector('blockquote').textContent=line;
  panel.querySelector('figcaption').textContent=name;
  last=line;
  try{localStorage.setItem(key,line)}catch{}
 }
 const figure='<figure class="rakugo-quote" aria-live="polite"><blockquote></blockquote><figcaption></figcaption></figure>';
 // ゲージの先端に直接描き、画像の通信・読み込みを待たずに動かす。
 function openingPerformer(){
  const colors=['#ce4529','#305da1','#8c4384','#d56b12','#187466','#695398','#a62d50'];
  const key='yuitei.lastKimono';
  let previous;
  try{previous=localStorage.getItem(key)}catch{}
  const choices=colors.filter(color=>color!==previous);
  const kimono=choices[Math.floor(Math.random()*choices.length)];
  try{localStorage.setItem(key,kimono)}catch{}
  return `<svg class="opening-performer" viewBox="0 0 100 100" focusable="false" fill="${kimono}"
    stroke="#3b211c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
   <path fill="#913451" d="M12 84Q42 80 75 84L86 94Q52 101 3 95Z"/>
   <path d="M26 50Q12 56 12 80Q7 92 41 90Q77 93 70 80L64 60Q80 66 81 43L69 38L53 52Z"/>
   <path fill="#fff4d4" d="M24 52L47 69L58 52L46 55L41 61L35 55Z"/>
   <path fill="#efb747" d="M25 69Q41 74 57 69V76H25Z"/>
   <path fill="none" d="M17 85Q34 78 44 87Q52 80 65 84M54 61L57 69"/>
   <path fill="#ffdbb2" d="M21 75Q28 70 38 76Q45 84 25 82ZM69 42Q67 31 77 34Q86 37 78 46Z"/>
   <path fill="#ffdbb2" d="M11 30C1 29 4 44 15 43C22 64 64 61 67 39C76 36 72 25 66 28C60-2 14 1 11 30Z"/>
   <path fill="#382222" d="M12 34C-2 5 42-8 60 10Q70 15 66 31Q60 16 50 14Q41 20 33 15Q15 16 12 34Z"/>
   <path fill="none" d="M20 25Q24 21 29 23M46 22Q51 19 55 22M21 34Q26 26 32 33M45 32Q50 25 55 31"/>
   <path fill="#d63f30" d="M31 40L49 38C48 55 35 56 31 40Z"/>
   <g fill="#f5917b" stroke="none"><ellipse cx="21" cy="41" rx="6" ry="4"/><ellipse cx="58" cy="38" rx="6" ry="4"/></g>
   <path fill="#fff1c8" d="M75 37L68 10Q87 4 98 21Z"/>
   <path fill="none" stroke="#ad602a" stroke-width="1.7" d="M75 36L77 11M75 36L85 13M75 36L92 17"/>
   <path stroke="#ac3725" stroke-width="4" d="M71 12Q85 8 95 21"/>
  </svg>`;
 }
 const opening=document.getElementById('opening-quote');
 opening?.addEventListener('start',()=>{
  opening.querySelector(':scope > div > button').insertAdjacentHTML('beforebegin',figure);
  showQuote(opening);
  opening.oncancel=e=>e.preventDefault();
  opening.showModal();
  const button=opening.querySelector(':scope > div > button');
  const duration=5000;
  const gauge=document.createElement('div');
  gauge.className='opening-gauge';
  gauge.setAttribute('aria-hidden','true');
  gauge.style.setProperty('--duration',duration+'ms');
  gauge.innerHTML='<div class="opening-track"><div class="opening-progress"></div></div>';
  let timer;
  button.onclick=()=>{clearTimeout(timer);opening.remove()};
  opening.addEventListener('loaded',()=>{
   gauge.querySelector('.opening-progress').innerHTML=openingPerformer();
   button.before(gauge);
   timer=setTimeout(()=>opening.remove(),duration);
   button.disabled=false;
   button.textContent='帳面を開く';
  },{once:true});
 },{once:true});

 document.addEventListener('click',event=>{
  if(!event.target.closest('.quote-link'))return;
  let dialog=document.querySelector('.quote-reader');
  if(!dialog){
   dialog=document.createElement('dialog');
   dialog.className='record-dialog quote-reader';
   dialog.setAttribute('aria-label','落語家の名言');
   dialog.innerHTML='<div class="dialog-body"><h2>落語家の名言</h2>'+figure+
    '<button type="button" class="primary">次の名言</button></div>';
   document.body.append(dialog);
   dialog.querySelector('button').onclick=()=>showQuote(dialog);
  }
  showQuote(dialog);
  dialog.showModal();
 });
})();
