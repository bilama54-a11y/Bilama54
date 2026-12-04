import { analyze, markets, expectedValue } from './model.mjs';
import { importLocalFiles, localTeams, buildLocalFixture, localLeagues, maxLocalFiles } from './local-data.mjs';
import { groups } from './stats.mjs';
import { validateFreeSnapshot, unavailableSnapshot, snapshotHealth, initialFreeDate, freeSources } from './free-data.mjs';

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (n, digits=2) => Number.isFinite(n) ? n.toLocaleString('fr-FR',{maximumFractionDigits:digits,minimumFractionDigits:digits}) : '—';
const pct = p => `${fmt(p*100,0)} %`;
const paths = {
 grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
 chart:'<path d="M4 20V10m6 10V4m6 16v-7m6 7H2"/>',
 book:'<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M8 3v18M12 8h4m-4 4h4"/>',
 layers:'<path d="m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
 database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
 shield:'<path d="M12 3 3 7v6c0 5 9 9 9 9s9-4 9-9V7Z"/><path d="m8 12 3 3 5-6"/>',
 settings:'<path d="m9 3-1 3-3 1-2 5 2 4 3 1 1 4h6l1-4 3-1 2-4-2-5-3-1-1-3Z"/><circle cx="12" cy="12" r="3"/>',
 refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 7a8 8 0 0 1 13-2l2 3M4 16l2 3a8 8 0 0 0 13-2"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
 activity:'<path d="M2 12h4l3-8 6 16 3-8h4"/>',
 target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
 ball:'<circle cx="12" cy="12" r="9"/><path d="m12 7 5 4-2 6H9l-2-6Zm0-4v4m9 5-4-1m-2 6 3 3m-9-3-3 3m-1-8-4 1"/>',
 users:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m3-17a3 3 0 0 1 0 6m1 4a6 6 0 0 1 3 5v2"/>',
 calculator:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h1m6 0h1m-8 4h1m6 0h1m-8 4h1m6 0h1"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 sparkle:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||paths.info}</svg>`;
document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon));
let dataset, selected, result, category=0, tab='overview', activeView='analysis', busy=false, generation=0;
let toastTimer, localData;
const leagueNames = {...Object.fromEntries(Object.values(localLeagues).map(l=>[l.id,l.name])),'2':'Champions League'};
let journal=[];
try { const saved=JSON.parse(localStorage.getItem('matchlab-journal-v1')||'[]'); if(Array.isArray(saved)) journal=saved.filter(x=>x&&typeof x.id==='string'&&typeof x.home==='string'&&typeof x.away==='string'&&typeof x.market==='string').slice(0,500); } catch { /* Le stockage privé peut être indisponible. */ }
$('journal-count').textContent=journal.length;
document.querySelector('.tiny-tag').textContent=new Set(groups.flatMap(([,rows])=>rows.map(([key])=>key))).size;
$('date').value = new Date().toISOString().slice(0,10);
$('market-select').innerHTML=markets.map(([id,label])=>`<option value="${id}">${esc(label)}</option>`).join('');
function notify(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,6500);}
async function getJSON(url, timeout=180000){
 const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(timeout)});
 const type=response.headers.get('content-type')||'';
 if(!type.includes('application/json')) throw new Error('Le serveur de collecte n’est pas disponible sur cet hébergement. Consultez « Sources de données ».');
 const data=await response.json();
 if(!response.ok) throw new Error(data.error||'La collecte a échoué.');
 return data;
}
function setBusy(value){busy=value;$('refresh').disabled=value;$('refresh').innerHTML=icon('refresh')+(value?(['free','local'].includes($('mode').value)?' Lecture du fichier…':' Chargement…'):' Actualiser les données');$('fixture-list').classList.toggle('loading',value);$('league').disabled=value;$('date').disabled=value;$('mode').disabled=value;}
function showView(view){
 activeView=view==='stats'?'analysis':view;
 for(const name of ['analysis','journal','method','sources']) $(name+'-view').hidden=name!==activeView;
 document.querySelectorAll('.nav-item').forEach(e=>e.classList.toggle('active',e.dataset.view===view));
 $('page-name').textContent=({analysis:'Analyse des matchs',stats:'Statistiques',journal:'Mon journal',method:'La méthodologie',sources:'Sources de données'})[view];
 if(view==='stats') setTab('stats');
 if(view==='analysis') setTab('overview');
 if(view==='journal') renderJournal();
 if(view==='sources') renderFreeStatus();
}
function setTab(name){
 tab=name;
 if(activeView==='analysis'){
  const view=name==='stats'?'stats':'analysis';
  document.querySelectorAll('.nav-item').forEach(e=>e.classList.toggle('active',e.dataset.view===view));
  $('page-name').textContent=view==='stats'?'Statistiques':'Analyse des matchs';
 }
 for(const t of ['overview','markets','stats']) {$(t+'-panel').hidden=t!==name;$('tab-'+t).classList.toggle('active',t===name);$('tab-'+t).setAttribute('aria-selected',String(t===name));}
}
function fixturesForFilter({ignoreDate=false}={}){
 if(!dataset) return [];
 return dataset.fixtures.filter(f=>f.id!=='capture'&&($('league').value==='all'||
  (f.leagueId?f.leagueId===$('league').value:f.league===leagueNames[$('league').value]))&&
  (ignoreDate||!['free','local'].includes(dataset.mode)||f.date?.slice(0,10)===$('date').value));
}
function renderFreeStatus(){
 const data=dataset?.mode==='free'?dataset:null;
 const health=snapshotHealth(data);
 $('free-status-title').textContent=health.title;
 $('free-status-detail').textContent=health.detail+(data?.warnings?.length?' '+data.warnings.slice(0,2).join(' '):'');
 const names=[...new Set((data?.leagues||[]).map(l=>freeSources[l.sourceId]?.name).filter(Boolean))];
 $('free-status-sources').textContent=names.length?'Sources : '+names.join(' / ')+(names.includes('Football-Data.org')?' · Football data provided by the Football-Data.org API':' · OpenLigaDB — ODbL 1.0')+' · vérifiez la date de collecte de l’affiche.':'Aucune simulation n’est présentée comme une donnée réelle.';
 $('free-notice').classList.toggle('warning',health.level==='warning');
 $('free-provider-status').textContent=data?health.title+' '+health.detail+' '+(data.message||''):'Choisissez « Données gratuites réelles » pour charger le dernier instantané publié.';
 $('free-league-coverage').innerHTML=(data?.leagues||[]).length?'<h3>Couverture du dernier fichier</h3><ul>'+data.leagues.map(l=>
  `<li>${esc(l.name)} : ${l.sourceId?esc(freeSources[l.sourceId]?.name||l.sourceId):'non disponible'} · ${l.collectedAt?esc(new Date(l.collectedAt).toLocaleString('fr-FR',{timeZone:'UTC'}))+' UTC':'aucune collecte'}${l.status==='cached'?' · ancien instantané conservé':''}</li>`).join('')+'</ul>':'';
}
function renderSourceState(){
 const mode=dataset?.mode||$('mode').value;
 $('league').querySelectorAll('[data-local-only]').forEach(option=>{option.hidden=option.disabled=mode!=='local';});
 $('demo-notice').hidden=mode!=='demo';
 $('local-import-panel').hidden=mode!=='local';
 $('free-notice').hidden=mode!=='free';
 $('source-pill').innerHTML='<i></i> '+(mode==='local'?'CSV personnel · non vérifié':mode==='free'?'Données réelles gratuites':mode==='live'?'Source API-Football':'Mode démonstration');
 $('update-label').textContent=mode==='local'?'Import privé · pas de synchronisation':mode==='demo'?'Données de démonstration':mode==='free'?'Instantané · collecte programmée':
  dataset?.updatedAt?'Collecté à '+new Date(dataset.updatedAt).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit',timeZone:'UTC'})+' UTC':'Collecte absente';
 $('refresh').setAttribute('aria-label',mode==='free'?'Relire le dernier instantané publié':'Actualiser les données');
 if(mode==='free')renderFreeStatus();
}
function applyLocalFilters(){
 selected=null;result=null;
 $('save-pick').disabled=true;
 renderFixtureList();
 const first=fixturesForFilter()[0];
 if(first)selectFixture(first.id);
}
function renderFixtureList(){
 const fixtures=fixturesForFilter();
 // La capture reste accessible même quand la liste est filtrée.
 $('match-count').textContent=fixtures.length;
 $('fixture-list').innerHTML=fixtures.map(f=>`<button class="fixture-card ${selected?.id===f.id?'selected':''}" data-fixture="${esc(f.id)}" aria-pressed="${selected?.id===f.id}"><div class="fixture-league">${icon('ball')} ${esc(f.league)}</div><div class="fixture-pair"><span class="mini-shield">${esc(f.home[0])}</span><span>${esc(f.home)}</span><span class="vs-small">vs</span><span class="fixture-away">${esc(f.away)}</span></div><div class="fixture-time">${f.simulated?'SIMULATION · HISTORIQUES FICTIFS':f.datePrecision==='day'?esc(f.date.slice(0,10))+' · heure non vérifiée · FT':esc(new Date(f.date).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short',timeZone:'UTC'}))+' UTC · '+esc(f.status)}</div></button>`).join('');
 $('fixture-list').querySelectorAll('[data-fixture]').forEach(e=>e.onclick=()=>selectFixture(e.dataset.fixture));
 $('empty-state').hidden=fixtures.length>0||selected?.id==='capture';
 const isFree=dataset?.mode==='free';
 const isLocal=dataset?.mode==='local';
 $('empty-title').textContent=isFree&& !dataset.fixtures.length?'Aucune affiche réelle disponible':'Aucun match pour cette sélection';
 $('empty-detail').textContent=isFree?(dataset.fixtures.length?'Essayez une autre date dans les 14 prochains jours ou un championnat couvert. Consultez Sources de données pour la couverture.':dataset.message||'La collecte n’a pas fourni de données. Aucune simulation n’est utilisée à sa place.'):'Choisissez une autre date ou une autre compétition.';
 if(isLocal){$('empty-title').textContent='Aucune affiche locale pour cette date';$('empty-detail').textContent=dataset.message||'Choisissez une date de résultats dans vos fichiers, ou saisissez une affiche à venir dans le formulaire ci-dessus.';}
 $('show-demo').hidden=!isFree;
 $('match-content').hidden=!selected;
}
async function loadData(){
 if(busy) return;
 const token=++generation;
 const requested=$('mode').value;
 if(requested!=='local'&&$('league').selectedOptions[0]?.hasAttribute('data-local-only'))$('league').value='all';
 const previousId=selected?.id;
 const autoDate=!dataset||dataset.mode!==requested;
 setBusy(true);
 try{
  let incoming;
  if(requested==='live'){
   if($('league').value==='all')$('league').value='61';
   incoming=await getJSON(`/api/fixtures?date=${encodeURIComponent($('date').value)}&league=${encodeURIComponent($('league').value)}`);
  }else if(requested==='free'){
   incoming=validateFreeSnapshot(await getJSON('./data/free.json',20000));
  }else if(requested==='local')incoming=localData||{mode:'local',source:'CSV personnel',fixtures:[],message:'Choisissez vos fichiers CSV ci-dessus. Rien ne sera publié.'};
  else incoming=await getJSON('./data/demo.json',15000);
  if(token!==generation)return;
  if(!Array.isArray(incoming.fixtures))throw new Error('Le fichier de données est invalide.');
  dataset=incoming;
  if(requested==='local'&&autoDate&&incoming.games?.length)$('date').value=incoming.games[0].day;
  if(requested==='free'&&autoDate){
   $('date').value=initialFreeDate(fixturesForFilter({ignoreDate:true}),$('date').value);
  }
  renderSourceState();
  selected=null;result=null;renderFixtureList();
  const available=fixturesForFilter();
  if(available.length){
   setBusy(false);
   await selectFixture(available.find(f=>f.id===previousId)?.id||available[0].id);
  }
 }catch(error){
  const message=error.name==='TimeoutError'?'Délai de lecture dépassé. Réessayez plus tard.':error.message;
  notify(message);
  if(requested==='free'){
   if(dataset?.mode!=='free')dataset=unavailableSnapshot(message);
   else dataset={...dataset,warnings:[message,...(dataset.warnings||[])]};
   selected=null;result=null;
   renderSourceState();renderFixtureList();
  }else{
   $('mode').value=dataset?.mode||'free';
   renderFixtureList();
  }
 }finally{setBusy(false);}
}
async function selectFixture(id){
 if(busy)return;
 let fixture=dataset.fixtures.find(f=>f.id===id);
 if(!fixture)return;
 if(dataset.mode==='live'){
  setBusy(true);
  // Ne pas laisser une ancienne projection visible comme celle du nouveau match.
  $('match-content').hidden=true;
  try {
   const details=await getJSON('/api/analysis?id='+encodeURIComponent(id));
   fixture=details.fixtures[0];
   fixture.collectedAt=details.updatedAt;
   dataset.fixtures=dataset.fixtures.map(f=>f.id===id?fixture:f);
   dataset.updatedAt=details.updatedAt;
   if(details.warnings?.length)notify(details.warnings.join(' '));
  }catch(e){notify(e.message);selected=null;renderFixtureList();return;}
  finally{setBusy(false);}
 }
 selected=fixture;
 $('odds').value='';
 result=analyze(selected,selected.simulated?new Date().toISOString():(selected.collectedAt||dataset.updatedAt));
 if(!result.blocked)$('market-select').value=result.best.id;
 renderFixtureList();renderMatch();
}
function renderMatch(){
 const f=selected;
 $('home-name').textContent=f.home;$('away-name').textContent=f.away;
 $('home-crest').textContent=f.home[0];$('away-crest').textContent=f.away[0];
 $('hero-league').textContent=f.league.toUpperCase();
 $('hero-time').textContent=f.id==='capture'?'CAPTURES FOURNIES · DATE INCONNUE':f.simulated?'SIMULATION AVANT-MATCH':f.datePrecision==='day'?f.date.slice(0,10)+' · HEURE NON VÉRIFIÉE':new Date(f.date).toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'})+' UTC';
 $('hero-status').textContent=['FT','AET','PEN'].includes(f.status)?'MATCH TERMINÉ':f.simulated?'SIMULATION':f.status==='NS'?'AVANT-MATCH':f.status;
 $('score-label').textContent=['FT','AET','PEN'].includes(f.status)&&f.score?f.score.join(' – '):'VS';
 $('score-sub').textContent=['FT','AET','PEN'].includes(f.status)?'Score final connu':'Projection pré-match';
 $('sample-label').textContent=f.id==='capture'?'Statistiques retranscrites des captures':`Historique : ${result.counts[0]} + ${result.counts[1]} matchs antérieurs`;
 if(dataset.mode==='free')$('sample-label').textContent+=` · collecte ${new Date(f.collectedAt).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short',timeZone:'UTC'})+' UTC'}`;
 $('result-history').hidden=dataset.mode!=='free'&&!f.localImport;
 if(dataset.mode==='free'||f.localImport)$('result-history').innerHTML='<h2>Forme récente · résultats connus</h2><div class="history-columns">'+['home','away'].map(side=>{
  const rows=f.history[side];
  const mean=key=>rows.length?fmt(rows.reduce((total,r)=>total+r[key],0)/rows.length):'N/D';
  return `<div><h3>${esc(f[side])}</h3><p>${rows.length} matchs · ${mean('gf')} buts marqués / ${mean('ga')} encaissés en moyenne</p><ol>${rows.slice(0,6).map(r=>`<li><time>${esc(r.date.slice(0,10))}</time><strong>${r.gf} – ${r.ga}</strong><span>${r.gf>r.ga?'Victoire':r.gf===r.ga?'Nul':'Défaite'}</span></li>`).join('')}</ol></div>`;
 }).join('')+'</div><p class="microcopy">Scores du point de vue de l’équipe · jusqu’à 10 matchs du même championnat · collectés avant cette affiche, sans statistiques avancées.</p>';
 $('hero-quality').textContent=f.simulated?'Historique fictif · non calibré':(f.source||'Modèle pédagogique')+' · non calibré';
 const kpis=[['Buts projetés',result.blocked?'—':fmt(result.home+result.away),'buts','Somme des deux λ de Poisson','target'],['Projection domicile',result.blocked?'—':fmt(result.home),'but(s)',f.home+' · buts estimés','chart'],['Projection extérieur',result.blocked?'—':fmt(result.away),'but(s)',f.away+' · buts estimés','activity'],['Échantillon analysé',f.id==='capture'?'0':result.counts.join(' + '),'matchs',f.simulated?'Historique entièrement fictif':'Jusqu’à 10 matchs par équipe','layers']];
 $('kpi-grid').innerHTML=kpis.map(([label,value,unit,note,i])=>`<div class="kpi"><div class="kpi-label">${label}${icon(i)}</div><div class="kpi-value">${value}<small>${unit}</small></div><div class="kpi-note">${esc(note)}</div></div>`).join('');
 if(result.blocked){
  $('recommendation').innerHTML=`<div class="eyebrow">${icon('shield')} SAVOIR S’ABSTENIR</div><div class="rec-main"><div><h2>Pas de pari.</h2><p>Aucune projection exploitable</p></div></div><div class="blocked-note">${result.reasons.map(esc).join('<br>')}</div><div class="rec-bottom">${icon('info')} Un résultat connu n’est pas une prédiction.</div>`;
  $('probability-list').innerHTML='<div class="stats-empty">Les probabilités ne sont pas calculées.<br>Choisissez une affiche avant-match avec un historique suffisant.</div>';
  $('markets-body').innerHTML='<tr><td colspan="5">Aucune projection disponible pour cette affiche.</td></tr>';
 }else{
  const b=result.best;
  $('recommendation').innerHTML=`<div class="eyebrow">${icon('sparkle')} ${f.simulated?'ILLUSTRATION DU MODÈLE':'SCÉNARIO LE PLUS PROBABLE'}</div><div class="rec-main"><div><h2>${esc(b.label)}</h2><p>${esc(b.description)}</p></div><div class="prob-ring" style="--progress:${b.win*360}deg"><strong>${fmt(b.win*100,0)}<small> %</small></strong></div></div><div class="rec-label">${f.simulated?'Simulation · ne pas utiliser pour miser':'Probabilité estimée · non calibrée'}</div><p class="rec-copy">Le modèle projette <strong>${fmt(result.home+result.away)} buts</strong> au total. Ce scénario ressort en tête par probabilité, pas par rentabilité.</p><button class="rec-button" id="compare-odds">Comparer avec une cote ↗</button><div class="rec-bottom">${icon('shield')} ${f.simulated?'Historique fictif · aucun pronostic réel':'Sans cote : aucun avantage de valeur établi'}</div>`;
  $('compare-odds').onclick=()=>{$('market-select').value=b.id;updateOdds();$('odds').focus();};
  const ids=['o15','o25','u25','u35','1x','x2'];
  $('probability-list').innerHTML=ids.map(id=>{const m=result.rows.find(r=>r.id===id);return `<div class="prob-row ${id===b.id?'best':''}"><div class="prob-row-top"><strong>${esc(m.label)}<span class="market-desc">${esc(m.description)}</span></strong><span class="prob-pct">${pct(m.win)}</span></div><div class="prob-bar" role="img" aria-label="${esc(m.label)} : ${pct(m.win)}"><span style="width:${m.win*100}%"></span></div></div>`;}).join('');
  $('markets-body').innerHTML=result.rows.map(m=>`<tr><td><strong>${esc(m.label)}</strong><small>${esc(m.description)}</small></td><td>${pct(m.win)}</td><td>${m.push?pct(m.push):'—'}</td><td>${fmt(m.fair)}</td><td><button data-market="${m.id}">Comparer ↗</button></td></tr>`).join('');
  $('markets-body').querySelectorAll('[data-market]').forEach(e=>e.onclick=()=>{$('market-select').value=e.dataset.market;setTab('overview');updateOdds();$('odds').focus();});
 }
 $('market-select').disabled=result.blocked;$('odds').disabled=result.blocked;
 updateOdds();renderStats();
}
function updateOdds(){
 const row=result?.rows.find(m=>m.id===$('market-select').value);
 $('fair-odds').textContent=row?fmt(row.fair):'—';
 const ev=row?expectedValue(row,Number($('odds').value)):null;
 const el=$('ev-result');el.className='ev-result';
 if(ev===null)el.textContent=result?.blocked?'Aucune comparaison pour ce match.':'Saisissez une cote entre 1,01 et 1 000 pour estimer l’espérance de gain.';
 else {el.classList.add(ev>0?'positive':'negative');el.textContent=`EV théorique : ${ev>0?'+':''}${fmt(ev*100,1)} % par unité misée. ${ev>0?'Écart théorique positif, non garanti.':'S’abstenir à cette cote selon le modèle.'}${selected.simulated?' Simulation uniquement.':''}`;}
 $('save-pick').disabled=ev===null;
}
function renderStats(){
 const f=selected;
 $('stats-info').textContent=f.statsBasis||'Statistiques détaillées indisponibles.';
 if(f.simulated)$('stats-info').innerHTML+=' <button class="text-button" id="stats-capture">Consulter les vraies valeurs des captures ↗</button>';
 if($('stats-capture'))$('stats-capture').onclick=()=>openCapture().catch(e=>notify(e.message));
 $('legend-home').textContent=f.home;$('legend-away').textContent=f.away;
 $('stats-categories').innerHTML=groups.map(([label],i)=>`<button class="${category===i?'active':''}" aria-pressed="${category===i}" data-category="${i}">${esc(label)}</button>`).join('');
 $('stats-categories').querySelectorAll('[data-category]').forEach(e=>e.onclick=()=>{category=Number(e.dataset.category);renderStats();});
 $('stats-rows').innerHTML=groups[category][1].map(([key,label,suffix])=>{
  const values=f.stats?.[key]||[null,null];
  const format=(v,side)=>v===null||v===undefined?'N/D':esc(typeof v==='number'?v.toLocaleString('fr-FR',{maximumFractionDigits:2}):v)+(suffix?' '+suffix:'')+(f.coverage?`<small>n = ${f.coverage[side]?.[key]||0}</small>`:'');
  const numeric=values.every(v=>typeof v==='number'&&Number.isFinite(v));
  const total=numeric?values[0]+values[1]:0;
  const left=total>0?values[0]/total*100:50;
  return `<div class="stat-row"><div class="stat-row-line"><span class="stat-values">${format(values[0],0)}</span><span>${esc(label)}</span><span class="stat-values">${format(values[1],1)}</span></div>${numeric?`<div class="stat-compare"><span class="purple-bg" style="width:${left}%"></span><span class="red-bg" style="width:${100-left}%"></span></div>`:''}</div>`;
 }).join('');
 $('attack-zones').innerHTML=f.zones?`<div class="pitch" aria-label="Répartition des zones d’attaque"><div class="zone-side">${f.zones[0].map(v=>`<span>← ${v} %</span>`).join('')}</div><div class="zone-side">${f.zones[1].map(v=>`<span>${v} % →</span>`).join('')}</div></div><p class="zone-caption">Valeurs des captures · non utilisées par le modèle</p>`:'<div class="stats-empty">N/D<br>Répartition non fournie par la source.</div>';
}
async function openCapture(){
 if(busy)return;
 if(dataset?.mode!=='demo'){
  const demo=await getJSON('./data/demo.json',15000);
  dataset=demo;$('mode').value='demo';renderSourceState();
 }
 await selectFixture('capture');showView('stats');
}
function download(name,data){const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function persistJournal(){try{localStorage.setItem('matchlab-journal-v1',JSON.stringify(journal));$('journal-count').textContent=journal.length;return true;}catch{notify('Stockage indisponible. Exportez le journal avant de fermer cette page.');return false;}}
function savePick(){
 const row=result?.rows.find(r=>r.id===$('market-select').value),odds=Number($('odds').value);
 if(!row||expectedValue(row,odds)===null)return;
 const entry={id:crypto.randomUUID(),createdAt:new Date().toISOString(),home:selected.home,away:selected.away,fixtureId:selected.id,fixtureDate:selected.date,market:row.label,odds,probability:row.win,push:row.push,ev:expectedValue(row,odds),simulated:!!selected.simulated,localImport:dataset.mode==='local',source:selected.source||dataset.source,updatedAt:selected.collectedAt||dataset.updatedAt,modelVersion:'poisson-gfga-v1',lambda:[result.home,result.away],counts:result.counts};
 journal.unshift(entry);journal=journal.slice(0,500);const ok=persistJournal();if(ok)notify(selected.simulated?'Simulation enregistrée au journal (pas un pari réel).':'Analyse ajoutée au journal local. Aucun pari n’a été placé.');
}
function renderJournal(){
 if(!journal.length){$('journal-content').innerHTML=`<div class="journal-empty">${icon('book')}<h2>La première page reste à écrire.</h2><p>Comparez un marché à une cote, puis ajoutez votre analyse ici.</p><button class="button green" id="back-analysis">Analyser un match ↗</button></div>`;$('back-analysis').onclick=()=>showView('analysis');return;}
 $('journal-content').innerHTML=journal.map(j=>`<article class="journal-item"><div><strong>${esc(j.home)} – ${esc(j.away)}</strong><p>${esc(j.market)} · cote ${esc(fmt(j.odds))} · probabilité ${esc(pct(j.probability))}</p><small>${esc(new Date(j.createdAt).toLocaleString('fr-FR'))} · ${j.simulated?'SIMULATION · historique fictif':j.localImport?'CSV privé · affiche déclarée':'Analyse pré-match'} · EV théorique ${esc(fmt(j.ev*100,1))} %</small></div><button data-delete="${esc(j.id)}" aria-label="Supprimer l’analyse ${esc(j.home)} – ${esc(j.away)}">Supprimer</button></article>`).join('');
 $('journal-content').querySelectorAll('[data-delete]').forEach(e=>e.onclick=()=>{journal=journal.filter(j=>j.id!==e.dataset.delete);persistJournal();renderJournal();});
}
async function checkProvider(){
 try{const health=await getJSON('/api/health',8000);$('provider-status').textContent=health.configured?'Clé détectée côté serveur. La validité et le quota seront vérifiés à la collecte.':'Serveur disponible · clé absente. Configurez API_FOOTBALL_KEY pour activer la collecte.';}
 catch{$('provider-status').textContent='Serveur de collecte non joignable. Le serveur personnel n’est pas joignable. Sur GitHub Pages, utilisez « Données gratuites réelles », qui lit un instantané sans serveur personnel.';}
}
document.querySelectorAll('[data-view]').forEach(e=>e.onclick=()=>showView(e.dataset.view));
document.querySelectorAll('[data-tab]').forEach(e=>e.onclick=()=>setTab(e.dataset.tab));
function populateLocalTeams(){
 if(!localData)return;
 const teams=localTeams(localData,$('local-league').value);
 for(const side of ['home','away'])$('local-'+side).innerHTML=teams.map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('');
 $('local-away').selectedIndex=Math.min(1,teams.length-1);
 $('local-complete').checked=false;
}
$('import-shortcut').onclick=()=>{if(busy)return;$('mode').value='local';loadData().then(()=>$('local-files').focus());};
$('local-files').onchange=async()=>{
 if(busy)return;
 const files=[...$('local-files').files];
 if(!files.length)return;
 setBusy(true);
 try{
  if(files.length>maxLocalFiles||files.some(f=>f.size>2*1024*1024))throw new Error('Choisissez au plus sept CSV de moins de 2 Mo chacun.');
  const imported=importLocalFiles(await Promise.all(files.map(async file=>({name:file.name,text:await file.text()}))));
  localData=imported;
  const ids=[...new Set(imported.games.map(g=>g.leagueId))];
  $('local-league').innerHTML=ids.map(id=>`<option value="${id}">${esc(leagueNames[id])}</option>`).join('');
  populateLocalTeams();
  $('local-fixture-form').hidden=false;
  $('local-kickoff').value=new Date(Date.now()+86400000).toISOString().slice(0,16);
  $('local-status').textContent=imported.reports.map(r=>`${r.name} : ${r.rows} lignes, ${r.missingMetrics} valeurs statistiques absentes ou invalides (N/D).`).join(' ')+` ${imported.games.length} matchs distincts, ${imported.duplicates} doublons identiques ignorés. Dates : ${imported.games.at(-1).day} à ${imported.games[0].day}. Fichiers non authentifiés ; fraîcheur non garantie. Les cotes CSV ne sont pas importées.`;
  dataset=imported;$('mode').value='local';$('league').value='all';$('date').value=imported.games[0].day;
  selected=null;result=null;renderSourceState();renderFixtureList();
  setBusy(false);if(fixturesForFilter().length)await selectFixture(fixturesForFilter()[0].id);
 }catch(e){notify(e.message);$('local-status').textContent='Import refusé : '+e.message+(localData?' Les données précédentes sont conservées.':'');}
 finally{$('local-files').value='';setBusy(false);}
};
$('local-league').onchange=populateLocalTeams;
for(const id of ['local-home','local-away','local-kickoff'])$(id).onchange=()=>{$('local-complete').checked=false;};
$('local-fixture-form').onsubmit=e=>{
 e.preventDefault();if(busy||!localData)return;
 try{
  const fixture=buildLocalFixture(localData,{leagueId:$('local-league').value,home:$('local-home').value,away:$('local-away').value,date:$('local-kickoff').value,confirmed:$('local-complete').checked});
  localData.fixtures=[fixture,...localData.fixtures.filter(f=>f.id!=='local-preview')];
  dataset=localData;$('mode').value='local';$('league').value=fixture.leagueId;$('date').value=fixture.date.slice(0,10);
  renderSourceState();showView('analysis');selectFixture(fixture.id);
 }catch(error){notify(error.message);}
};
$('clear-local').onclick=()=>{
 if(busy)return;
 localData=undefined;$('local-fixture-form').hidden=true;$('local-status').textContent='Fichiers retirés de la mémoire de cet onglet. Le journal et vos exports personnels ne sont pas effacés.';
 if(dataset?.mode==='local'){dataset=undefined;selected=null;result=null;$('save-pick').disabled=true;loadData();}
};
$('source-shortcut').onclick=$('connect-button').onclick=()=>showView('sources');
$('footer-method').onclick=()=>showView('method');
$('free-help').onclick=()=>showView('sources');
$('use-free').onclick=()=>{$('mode').value='free';showView('analysis');loadData();};
$('show-demo').onclick=()=>{$('mode').value='demo';loadData();};
document.querySelector('.server-details').addEventListener('toggle',e=>{if(e.currentTarget.open)checkProvider();});
$('use-live').onclick=()=>{$('mode').value='live';showView('analysis');loadData();};
$('capture-button').onclick=()=>openCapture().catch(e=>notify(e.message));
$('refresh').onclick=loadData;
$('mode').onchange=loadData;
$('date').onchange=()=>{if(['free','local'].includes($('mode').value))applyLocalFilters();else if($('mode').value==='live')loadData();else notify('Le calendrier ne modifie pas les affiches fictives. Choisissez les données gratuites pour une date réelle.');};
$('league').onchange=()=>{if($('mode').value==='live')loadData();else applyLocalFilters();};
$('market-select').onchange=$('odds').oninput=updateOdds;
$('save-pick').onclick=savePick;
$('export-journal').onclick=()=>download('matchlab-journal.json',{exportedAt:new Date().toISOString(),entries:journal});
$('export-analysis').onclick=()=>{if(selected)download('matchlab-analyse.json',{fixture:selected,source:dataset.source,mode:dataset.mode,updatedAt:selected.collectedAt||dataset.updatedAt,model:result,warning:'Modèle non calibré. Aucune garantie de gain.'});};
// Navigation clavier entre onglets, sans changer le focus ailleurs dans la page.
document.querySelector('.tabs').addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const tabs=['overview','markets','stats'];let i=tabs.indexOf(tab);i=e.key==='Home'?0:e.key==='End'?2:(i+(e.key==='ArrowRight'?1:2))%3;setTab(tabs[i]);$('tab-'+tabs[i]).focus();e.preventDefault();});
setInterval(()=>{if(!document.hidden&&!busy&&activeView==='analysis'&&['live','free'].includes($('mode').value))loadData();},15*60*1000);
// L'application garde les anciennes données visibles mais invalide la projection dès qu'elles sont périmées.
setInterval(()=>{if(dataset?.mode==='free')renderFreeStatus();if(selected&&!selected.simulated&&result&&!result.blocked){const fresh=analyze(selected,selected.collectedAt||dataset.updatedAt);if(fresh.blocked){result=fresh;renderMatch();}}},60000);
await loadData();
