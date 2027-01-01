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
 const performers=['rakugo_02.png', 'rakugo_03.png', 'rakugo_05.png', 'rakugo_18.png', 'stamp1.png', 'stamp2.png', 'stamp3.png'];
 function openingPerformer(){
  const key='yuitei.lastOpeningPicture';
  let previous;
  try{previous=localStorage.getItem(key)}catch{}
  const choices=performers.filter(file=>file!==previous);
  const file=choices[Math.floor(Math.random()*choices.length)];
  const image=new Image();
  image.className='opening-performer';
  image.alt='';
  image.onerror=()=>image.remove();
  image.src='./'+file+'?v=20270110-transparent';
  return {image,remember(){try{localStorage.setItem(key,file)}catch{}}};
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
  const performer=openingPerformer();
  gauge.querySelector('.opening-progress').append(performer.image);
  let timer;
  button.onclick=()=>{clearTimeout(timer);opening.remove()};
  opening.addEventListener('loaded',()=>{
   performer.remember();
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
