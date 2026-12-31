import {leagues,sources,validateSnapshot,tableMetrics,scan,evaluateRates} from './similarity.mjs';
const $=id=>document.getElementById(id);
const text=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el;};
const fmt=n=>Number.isFinite(n)?n.toLocaleString('fr-FR',{maximumFractionDigits:3}):'—';
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('fr-FR',{timeZone:'UTC'})+' UTC':'non renseignée';
const labels={conform:'Conforme',nonconform:'Non conforme',insufficient:'Données insuffisantes'};
let dataset=null,personal=false,generation=0;
for(const [id,label] of Object.entries(leagues)){const el=text('option',label);el.value=id;$('league').append(el);}
function conditionList(result){
 const ul=document.createElement('ul');
 for(const c of result.conditions){
  const expression=c.operator==='double'?`${fmt(c.mu)} < ${fmt(c.left)} < ${fmt(c.right)}`:`${fmt(c.left)} ${c.operator} ${fmt(c.right)}`;
  ul.append(text('li',`${c.passed?'✓':'✗'} ${c.label} : ${expression} — ${c.passed?'vérifiée':'non vérifiée'}`));
 }
 return ul;
}
function render(){
 $('results').replaceChildren();$('coverage').replaceChildren();
 if(!dataset){$('summary').textContent='Aucun instantané exploitable. Aucune sélection annoncée.';return;}
 const now=Date.now(),all=scan(dataset,now);
 const filtered=all.filter(({league,fixture})=>($('league').value==='all'||league.id===$('league').value)&&(!$('day').value||fixture.kickoff?.slice(0,10)===$('day').value));
 const selected=filtered.filter(r=>!$('only-conform').checked||r.result.verdict==='conform');
 $('summary').textContent=`${filtered.length} affiche(s) dans le filtre · ${filtered.filter(r=>r.result.verdict==='conform').length} conforme(s) · ${filtered.filter(r=>r.result.verdict==='nonconform').length} non conforme(s) · ${filtered.filter(r=>r.result.verdict==='insufficient').length} à vérifier.`;
 if(!selected.length)$('results').append(text('p','Aucune affiche à afficher dans ce filtre. Consultez la couverture ci-dessous : absence de sélection ne signifie pas que les dix ligues ont été analysées.'));
 for(const {league,fixture:f,result:r} of selected.slice(0,150)){
  const home=league.standings.find(t=>t.id===f.homeId)?.name||'Équipe inconnue',away=league.standings.find(t=>t.id===f.awayId)?.name||'Équipe inconnue';
  const card=document.createElement('article');card.className=r.verdict==='conform'?'match':'no-match';
  card.append(text('h3',`${home} – ${away}`),text('p',`${leagues[league.id]} · ${date(f.kickoff)}`),text('strong',labels[r.verdict]));
  if(r.teams){
   card.append(text('p',`A : ${r.teams[r.a].name} · B : ${r.teams[r.b].name} · μ = ${fmt(r.mu)}${r.tiedDefense?' · défenses à égalité':''}`));
   for(const t of r.teams)card.append(text('p',`${t.name} : attaque ${t.gf}/${t.played} = ${fmt(t.attack)} ; défense ${t.ga}/${t.played} = ${fmt(t.defense)}`));
  }
  card.append(conditionList(r));
  if(r.reasons.length){const ul=document.createElement('ul');r.reasons.forEach(v=>ul.append(text('li',v)));card.append(ul);}
  card.append(text('small',`${sources[league.sourceId]?.attribution||'Source absente'} · relevé ${date(league.collectedAt)}${personal?' · import personnel non authentifié':''}`));
  $('results').append(card);
 }
 if(selected.length>150)$('results').append(text('p','Affichage limité aux 150 premières affiches ; utilisez les filtres pour affiner.'));
 for(const [id,title] of Object.entries(leagues)){
  const league=dataset.leagues.find(l=>l.id===id),block=document.createElement('details');block.className='league-block';
  let metrics;try{metrics=tableMetrics(league?.standings);}catch{/* N/D explicite. */}
  const fresh=league?.collectedAt&&now-Date.parse(league.collectedAt)<=48*3600000&&now>=Date.parse(league.collectedAt);
  const ready=league?.complete===true&&league.status==='ready'&&fresh&&!league.issues?.length;
  block.append(text('summary',`${title} · ${ready?'classement disponible':league?.status==='cached'?'ancien relevé conservé — suspendu':'non validé / indisponible'} · μ ${fmt(metrics?.mu)}`));
  if(league){
   block.append(text('p',`${sources[league.sourceId]?.attribution||'Aucune source configurée'} · saison ${league.season||'non renseignée'} · relevé ${date(league.collectedAt)}`));
   if(!fresh)block.append(text('p','Fraîcheur non valide : relevé absent, futur ou vieux de plus de 48 h.'));
   for(const issue of league.issues||[])if(typeof issue==='string')block.append(text('p',issue));
  }else block.append(text('p','Cette ligue n’est pas présente dans le fichier.'));
  if(metrics){
   block.append(text('p',`μ = ${metrics.totalGoals} buts / ${metrics.teamAppearances} participations = ${fmt(metrics.mu)} but(s) par équipe et par match. ${metrics.matchesPlayed} matchs joués.`));
   const wrap=document.createElement('div');wrap.className='table-wrap';const table=document.createElement('table'),head=document.createElement('thead'),row=document.createElement('tr');
   for(const label of ['Équipe','MJ','BM','BE','BM/MJ','BE/MJ'])row.append(text('th',label));head.append(row);table.append(head);const body=document.createElement('tbody');
   for(const t of metrics.teams){const tr=document.createElement('tr');for(const v of [t.name,t.played,t.gf,t.ga,t.played?fmt(t.gf/t.played):'N/D',t.played?fmt(t.ga/t.played):'N/D'])tr.append(text('td',v));body.append(tr);}
   table.append(body);wrap.append(table);block.append(wrap);
  }
  $('coverage').append(block);
 }
}
async function load(){
 const token=++generation;$('refresh').disabled=true;$('connection').textContent='Lecture du dernier instantané publié…';
 try{
  const response=await fetch('data/goals.json',{cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error('Fichier publié inaccessible.');
  const data=validateSnapshot(await response.json());if(token!==generation)return;
  dataset=data;personal=false;$('connection').textContent='Dernier fichier publié chargé.';
  $('source-state').textContent=`Données publiées · génération ${date(data.updatedAt)}. La validité dépend du relevé propre à chaque ligue. Actualiser relit ce fichier, sans déclencher de collecte distante.`;
  render();
 }catch(error){
  if(token!==generation)return;
  $('connection').textContent='Connexion ou instantané indisponible.';
  $('source-state').textContent=dataset?'Dernier fichier conservé en mémoire avec ses dates d’origine ; contrôles de fraîcheur toujours actifs.':'Aucune donnée inventée. Réessayez en ligne ou utilisez un relevé personnel.';
  render();
 }finally{if(token===generation)$('refresh').disabled=false;}
}
for(const id of ['league','day','only-conform'])$(id).onchange=render;
$('refresh').onclick=load;$('published').onclick=load;
window.addEventListener('online',()=>{if(!personal)load();});
window.addEventListener('offline',()=>{$('connection').textContent='Hors ligne : dernier fichier en mémoire, dates d’origine conservées.';render();});
setInterval(()=>{if(!personal&&navigator.onLine)load();else render();},15*60000);
setInterval(render,60000); // Rebloquer dès qu’une rencontre intermédiaire a commencé.
$('manual-form').onsubmit=event=>{
 event.preventDefault();
 const names=[$('manual-home').value.trim(),$('manual-away').value.trim()];
 const read=id=>$(id).value===''?null:Number($(id).value);
 const input={goalsFor:[read('manual-gf0'),read('manual-gf1')],goalsAgainst:[read('manual-ga0'),read('manual-ga1')],mu:read('manual-mu')};
 const result=evaluateRates(input);$('manual-result').replaceChildren(text('h3',labels[result.verdict]+' · calcul descriptif personnel'));
 if(result.a!==undefined)$('manual-result').append(text('p',`A : ${names[result.a]} · B : ${names[result.b]} · μ = ${fmt(input.mu)}`));
 $('manual-result').append(conditionList(result));
 for(const reason of result.reasons)$('manual-result').append(text('p',reason));
 $('manual-result').append(text('p','Valeurs saisies non vérifiées : ni le calendrier ni l’actualité de cette capture ne sont authentifiés.'));
};
$('batch').onchange=async()=>{
 const token=++generation,file=$('batch').files[0];if(!file){$('refresh').disabled=false;return;}
 try{
  if(file.size>2*1024*1024)throw new Error('Fichier trop volumineux (maximum 2 Mo).');
  const data=validateSnapshot(JSON.parse(await file.text()));if(token!==generation)return;
  // L’import ne peut se faire passer pour une collecte publique authentifiée.
  data.leagues=data.leagues.map(l=>({...l,sourceId:'personal'}));dataset=data;personal=true;
  $('source-state').textContent='Import personnel privé — relevés et complétude déclarés par le saisissant, non authentifiés.';
  $('connection').textContent='Mode import personnel local.';$('import-message').textContent='Lecture locale terminée, sans envoi ni stockage persistant.';
  render();
 }catch(error){if(token!==generation)return;$('import-message').textContent='Import refusé : '+error.message;}
 finally{if(token===generation){$('batch').value='';$('refresh').disabled=false;}}
};
$('template').onclick=()=>{
 const sample={schemaVersion:2,model:'attack-defense',updatedAt:null,leagues:[{id:'fra.1',season:'2026-2027',sourceId:'personal',collectedAt:null,status:'ready',complete:false,basis:'season-total',issues:[],standings:[{id:'equipe-1',name:'',played:null,gf:null,ga:null}],fixtures:[{id:'match-1',homeId:'equipe-1',awayId:'equipe-2',kickoff:null,status:'NS'}]}]};
 const url=URL.createObjectURL(new Blob([JSON.stringify(sample,null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='modele-classements-calendrier-v2.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
load();
