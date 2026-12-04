// Contrat de l'instantané public. Rien ici ne connaît ni ne transmet de clé API.
export const freeSources = {
 'football-data.org': {name:'Football-Data.org',url:'https://www.football-data.org/',license:'Conditions Football-Data.org'},
 openligadb: {name:'OpenLigaDB',url:'https://www.openligadb.de/',license:'ODbL 1.0'}
};
const knownLeagues = new Set(['61','39','140','135','78','2']);
export function validateFreeSnapshot(data) {
 if(!data || data.schemaVersion!==1 || data.mode!=='free' || !Array.isArray(data.fixtures) || !Array.isArray(data.leagues)) {
  throw new Error('L’instantané gratuit est invalide. Aucune simulation n’est utilisée à sa place.');
 }
 const seen=new Set();
 for(const f of data.fixtures){
  if(!f || typeof f.id!=='string' || !/^(fdo|oldb)-\d+$/.test(f.id) || seen.has(f.id) ||
     f.simulated!==false || !Object.hasOwn(freeSources,f.sourceId) || !knownLeagues.has(f.leagueId) ||
     (f.sourceId==='openligadb'?!f.id.startsWith('oldb-'):!f.id.startsWith('fdo-')) ||
     !Number.isFinite(Date.parse(f.date)) || !Number.isFinite(Date.parse(f.collectedAt)) ||
     !['home','away','league','status'].every(k=>typeof f[k]==='string' && f[k].length>0) ||
     !Array.isArray(f.history?.home) || !Array.isArray(f.history?.away)) {
   throw new Error('Un match réel est mal identifié ou non daté. Instantané refusé.');
  }
  for(const rows of [f.history.home,f.history.away]){
   if(rows.some(r=>!r || typeof r!=='object' || !Number.isFinite(Date.parse(r.date)) ||
     r.status!=='FT' || ![r.gf,r.ga].every(v=>Number.isInteger(v)&&v>=0&&v<=20))) {
    throw new Error('Historique réel mal formé : instantané refusé.');
   }
  }
  seen.add(f.id);
 }
 return data;
}
export function unavailableSnapshot(message) {
 return {schemaVersion:1,mode:'free',status:'unavailable',updatedAt:null,fixtures:[],leagues:[],sources:{},warnings:[],message};
}
export function snapshotHealth(data, now=Date.now()) {
 const count=data?.fixtures?.length||0;
 const fresh=(data?.leagues||[]).filter(l=>l.collectedAt && Number.isFinite(Date.parse(l.collectedAt)) &&
  now-Date.parse(l.collectedAt)<=48*3600000 && Date.parse(l.collectedAt)<=now+300000);
 if(!fresh.length) return {level:'warning',title:count?'Données conservées, mais périmées.':'Aucune collecte réelle disponible.',
  detail:count?'Les anciennes données restent consultables, mais les pronostics sont bloqués.':data?.message||'La première collecte programmée n’a pas encore fourni de données.'};
 const ready=(data.leagues||[]).filter(l=>l.status==='ready').length;
 return {level:ready?'ready':'warning',title:ready?'Données réelles gratuites.':'Dernier instantané conservé.',
  detail:`${fresh.length} championnat(s) avec une collecte de moins de 48 h. Calendriers et résultats uniquement ; statistiques avancées N/D. Vérifiez aussi les avertissements de chaque match.`};
}
export function initialFreeDate(fixtures, fallback, now=Date.now()) {
 if(fixtures.some(f=>f.date.slice(0,10)===fallback)) return fallback;
 const upcoming=fixtures.filter(f=>Date.parse(f.date)>now).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
 return upcoming[0]?.date.slice(0,10)||fallback;
}
