// Modèle attaque–défense v2 : aucune note, forme, cote, possession ou similarité.
export const reference = {
 id:'toulouse-rennes-goals-v2',teams:['Toulouse','Rennes'],
 goalsFor:[1.5,2],goalsAgainst:[1.5,2.1],
 outcome:'3–2 déclaré par l’utilisateur ; exclu du calcul',
 caveat:'Moyenne du championnat non visible : référence conforme seulement si μ < 1,5.'
};
export const leagues = {
 'eng.1':'Angleterre · Premier League','esp.1':'Espagne · LaLiga',
 'ita.1':'Italie · Serie A','ger.1':'Allemagne · Bundesliga','fra.1':'France · Ligue 1',
 'por.1':'Portugal · Primeira Liga','ned.1':'Pays-Bas · Eredivisie',
 'bel.1':'Belgique · Pro League','tur.1':'Turquie · Süper Lig','gre.1':'Grèce · Super League'
};
export const sources = {
 openligadb:{name:'OpenLigaDB',url:'https://www.openligadb.de/',attribution:'OpenLigaDB — ODbL 1.0',terms:'https://www.openligadb.de/lizenz'},
 'football-data.org':{name:'Football-Data.org',url:'https://www.football-data.org/',attribution:'Football data provided by the Football-Data.org API',terms:'https://www.football-data.org/terms'},
 'api-football':{name:'API-Football / API-Sports',url:'https://www.api-football.com/',attribution:'Données API-Football / API-Sports',terms:'https://www.api-football.com/terms'},
 personal:{name:'Import personnel non vérifié',attribution:'Saisie personnelle ; comparabilité non authentifiée'}
};
const numeric=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const integer=v=>Number.isSafeInteger(v)&&v>=0&&v<=100000;
const validDate=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))return false;
 const [y,m,d]=v.slice(0,10).split('-').map(Number),day=new Date(Date.UTC(y,m-1,d));
 return day.getUTCFullYear()===y&&day.getUTCMonth()===m-1&&day.getUTCDate()===d;
};
// Comparaison rationnelle lorsque possible : pas de seuil arrondi à l’affichage.
function fractions(a,b){const delta=a[0]*b[1]-b[0]*a[1];return delta===0?0:delta>0?1:-1;}
function rules(attackA,defenseA,attackB,mu,relation){
 return [
  {id:'defense',label:'Défense A > μ',left:defenseA,right:mu,operator:'>',passed:relation('da','mu')>0},
  {id:'coverage',label:'Attaque B ≥ défense A',left:attackB,right:defenseA,operator:'≥',passed:relation('ab','da')>=0},
  {id:'attack',label:'μ < attaque A < attaque B',left:attackA,right:attackB,mu,operator:'double',passed:relation('aa','mu')>0&&relation('aa','ab')<0}
 ];
}
// Calculateur descriptif : ne prétend ni vérifier un calendrier ni une collecte.
export function evaluateRates({goalsFor,goalsAgainst,mu}={}){
 if(!Array.isArray(goalsFor)||goalsFor.length!==2||!Array.isArray(goalsAgainst)||goalsAgainst.length!==2||
  ![...goalsFor,...goalsAgainst,mu].every(numeric))return {verdict:'insufficient',reasons:['Les quatre moyennes et μ sont nécessaires.'],conditions:[]};
 const tiedDefense=goalsAgainst[0]===goalsAgainst[1];
 const orientations=tiedDefense?[0,1]:[goalsAgainst[0]<goalsAgainst[1]?0:1];
 const results=orientations.map(a=>{
  const b=1-a,vals={aa:goalsFor[a],ab:goalsFor[b],da:goalsAgainst[a],mu};
  const conditions=rules(vals.aa,vals.da,vals.ab,mu,(x,y)=>Math.sign(vals[x]-vals[y]));
  return {verdict:conditions.every(c=>c.passed)?'conform':'nonconform',a,b,tiedDefense,conditions,reasons:[],mu};
 });
 return results.find(r=>r.verdict==='conform')||results[0];
}
export function tableMetrics(rows){
 if(!Array.isArray(rows)||rows.length<2||rows.length>40)throw new Error('Classement complet requis (2 à 40 équipes).');
 const ids=new Set(),names=new Set();let gf=0,ga=0,mp=0;
 for(const r of rows){
  if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id)||typeof r.name!=='string'||!r.name.trim()||names.has(r.name)||
   ![r.played,r.gf,r.ga].every(integer)||r.played>100||r.gf>2000||r.ga>2000||(!r.played&&(r.gf||r.ga)))throw new Error('Classement invalide : équipes uniques, MJ/BM/BE entiers et cohérents requis.');
  ids.add(r.id);names.add(r.name);gf+=r.gf;ga+=r.ga;mp+=r.played;
 }
 if(gf!==ga||mp%2!==0||mp===0)throw new Error('Classement incohérent : ΣBM = ΣBE, ΣMJ pair et non nul requis.');
 return {mu:gf/mp,totalGoals:gf,teamAppearances:mp,matchesPlayed:mp/2,teams:rows};
}
export function evaluateFixture(league,fixture,now=Date.now()){
 const reasons=[];let metrics;
 const fail=()=>({verdict:'insufficient',conditions:[],reasons});
 try{metrics=tableMetrics(league?.standings);}catch(error){reasons.push(error.message);return fail();}
 if(!Object.hasOwn(leagues,league.id))reasons.push('Championnat hors des dix premières divisions retenues.');
 if(!Object.hasOwn(sources,league.sourceId))reasons.push('Source inconnue.');
 if(!/^\d{4}-\d{4}$/.test(league.season||'')||Number(league.season.slice(5))!==Number(league.season.slice(0,4))+1)reasons.push('Saison invalide.');
 const collected=validDate(league.collectedAt)?Date.parse(league.collectedAt):NaN;
 if(!Number.isFinite(collected)||collected>now||now-collected>48*3600000)reasons.push('Classement absent, futur ou vieux de plus de 48 h.');
 const kickoff=validDate(fixture?.kickoff)?Date.parse(fixture.kickoff):NaN;
 if(!Number.isFinite(kickoff)||kickoff<=now||fixture?.status!=='NS')reasons.push('Rencontre future non commencée avec horaire UTC confirmé requise.');
 if(Number.isFinite(kickoff)&&Number.isFinite(collected)&&collected>=kickoff)reasons.push('Le classement doit précéder le coup d’envoi.');
 if(Number.isFinite(kickoff)&&/^\d{4}-\d{4}$/.test(league.season||'')){
  const start=Number(league.season.slice(0,4));
  if(kickoff<Date.UTC(start,6,1)||kickoff>=Date.UTC(start+1,6,1))reasons.push('Rencontre hors de la saison du classement.');
 }
 if(league.status!=='ready')reasons.push('Collecte actuelle non validée : données conservées à titre informatif.');
 if(league.complete!==true||league.basis!=='season-total')reasons.push('Classement complet de saison, domicile + extérieur, requis.');
 if(Array.isArray(league.issues))reasons.push(...league.issues.filter(v=>typeof v==='string'));
 // Un classement instantané ne permet pas de passer une rencontre intermédiaire :
 // tous les nouveaux résultats du championnat modifient potentiellement μ.
 if(!Array.isArray(league.fixtures)||!league.fixtures.length)reasons.push('Calendrier du championnat absent.');
 else if(Number.isFinite(collected)&&league.fixtures.some(f=>['NS','TBD','LIVE','UNKNOWN','SUSP'].includes(f.status)&&
  (!validDate(f.kickoff)||Date.parse(f.kickoff)<=now)&&(!validDate(f.kickoff)||Date.parse(f.kickoff)>=collected-3*3600000||f.status==='LIVE')))
  reasons.push('Une rencontre du calendrier a commencé ou son horaire est incertain : actualiser le classement avant tout verdict.');
 const home=metrics.teams.find(t=>t.id===fixture?.homeId),away=metrics.teams.find(t=>t.id===fixture?.awayId);
 if(!home||!away||home.id===away.id)reasons.push('Deux équipes distinctes du classement sont requises.');
 if(home?.played===0||away?.played===0)reasons.push('Moyenne indéfinie : une équipe n’a joué aucun match.');
 if(reasons.length)return fail();
 const teams=[home,away],ga=t=>t.ga/t.played,gf=t=>t.gf/t.played;
 const defenseOrder=fractions([home.ga,home.played],[away.ga,away.played]);
 // En cas d’égalité, les deux équipes sont des minima. Tester les deux affectations
 // sans ajouter une condition d’inégalité défensive absente de la règle utilisateur.
 const orientations=defenseOrder===0?[0,1]:[defenseOrder<0?0:1];
 const results=orientations.map(a=>{
  const b=1-a,A=teams[a],B=teams[b];
  const vals={aa:[A.gf,A.played],ab:[B.gf,B.played],da:[A.ga,A.played],mu:[metrics.totalGoals,metrics.teamAppearances]};
  const conditions=rules(gf(A),ga(A),gf(B),metrics.mu,(x,y)=>fractions(vals[x],vals[y]));
  return {verdict:conditions.every(c=>c.passed)?'conform':'nonconform',a,b,conditions,mu:metrics.mu,teams:teams.map(t=>({...t,attack:gf(t),defense:ga(t)})),reasons:[],tiedDefense:defenseOrder===0};
 });
 return results.find(r=>r.verdict==='conform')||results[0];
}
export function validateSnapshot(data){
 if(!data||data.schemaVersion!==2||data.model!=='attack-defense'||!Array.isArray(data.leagues)||data.leagues.length>10)throw new Error('Fichier attendu : instantané attaque–défense v2, dix ligues maximum.');
 const ids=new Set();
 for(const league of data.leagues){
  if(!league||!Object.hasOwn(leagues,league.id)||ids.has(league.id)||!Array.isArray(league.fixtures)||league.fixtures.length>1000||!Array.isArray(league.standings)||league.standings.length>40||!Array.isArray(league.issues)||league.issues.length>100||league.issues.some(v=>typeof v!=='string'||v.length>1000))throw new Error('Ligues, classements ou calendrier invalides.');
  ids.add(league.id);
  if(league.standings.some(t=>!t||typeof t.id!=='string'||typeof t.name!=='string'||t.id.length>180||t.name.length>180))throw new Error('Équipe mal formée dans le classement.');
  const games=new Set();
  for(const f of league.fixtures){if(!f||typeof f.id!=='string'||!f.id||f.id.length>180||games.has(f.id)||typeof f.status!=='string')throw new Error('Identifiant de rencontre absent ou dupliqué.');games.add(f.id);}
 }
 return data;
}
export function scan(data,now=Date.now()){
 validateSnapshot(data);
 return data.leagues.flatMap(league=>league.fixtures.filter(f=>!['FT','CANC','PST'].includes(f.status)).map(fixture=>({league,fixture,result:evaluateFixture(league,fixture,now)})))
  .sort((a,b)=>({conform:0,nonconform:1,insufficient:2}[a.result.verdict]-{conform:0,nonconform:1,insufficient:2}[b.result.verdict])||String(a.fixture.kickoff).localeCompare(String(b.fixture.kickoff)));
}
