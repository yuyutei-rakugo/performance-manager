import {searchRegionalPlaces} from './regional-places.js?v=20261208-final-review';

const clean=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const valid=xy=>Array.isArray(xy)&&xy.length===2&&xy.every(Number.isFinite)&&Math.abs(xy[1])<=90&&Math.abs(xy[0])<=180;
export function placeCandidates(features,name,region){
 return (features||[]).flatMap(feature=>{
  const {properties:p,geometry:g}=feature;
  const candidateName=clean(p?.name),requestedName=clean(name);
  const nameMatches=candidateName&&requestedName&&(candidateName.includes(requestedName)||(candidateName.length>=2&&requestedName.includes(candidateName)));
  if(!nameMatches||![p.city,p.district,p.county,p.locality].some(value=>clean(value)===clean(region))||!valid(g?.coordinates))return [];
  const address=[...new Set([p.state,p.city||p.county||region,p.district,p.locality,p.street,p.housenumber].filter(value=>typeof value==='string'&&value))].join('');
  return [{name:p.name,address,lat:g.coordinates[1],lng:g.coordinates[0]}];
 }).slice(0,6);
}
export async function searchPlaces(name,region,{includeNeighbors=false,signal}={}){
 let localError;
 const areas=includeNeighbors?[...new Set([region,'神栖市','銚子市'])]:[region];
 const matches=await Promise.all(areas.map(async area=>{
  try{return await searchRegionalPlaces(name,area)}catch(error){localError=error;return []}
 }));
 if(matches.some(rows=>rows.length))return matches.flat().slice(0,12);
 signal?.throwIfAborted();
 const url=new URL('https://photon.komoot.io/api/');
 url.search=new URLSearchParams({q:name+' '+region,limit:12});
 const response=await fetch(url,{referrerPolicy:'no-referrer',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000)});
 if(!response.ok)throw localError||Error('検索先に接続できません。');
 return placeCandidates((await response.json()).features,name,region);
}
export function showPlaceCandidates(host,candidates,choose){
 host.replaceChildren();
 if(!candidates.length){host.textContent='候補が見つかりません。「地図を開いて場所を指定」か、下のGoogleマップから確認できます。';return}
 for(const candidate of candidates){
  const row=document.createElement('div');row.className='flyer-place-candidate';
  const title=document.createElement('strong');title.textContent=candidate.name;
  const address=document.createElement('p');address.textContent=candidate.address||candidate.region||'住所未収録：地図で場所を確認してください。';
  const info=document.createElement('p');info.className='muted';info.textContent=[candidate.cachedCopy?'前回保存した地域データ':null,candidate.category,candidate.datasetDate?'収録：'+candidate.datasetDate.slice(0,10):null,candidate.position==='representative'?'建物・敷地の代表位置：地図で確認':null].filter(Boolean).join(' ／ ');
  const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=candidate.registered?'登録済み・一覧で見る':'この施設を選ぶ';
  button.onclick=()=>choose(candidate);
  row.append(title,address,info,button);host.append(row);
 }
}
