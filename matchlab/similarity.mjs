// Référence descriptive versionnée, indépendante du modèle probabiliste MatchLab.
export const reference = {
 id:'toulouse-rennes-3-2-v1', recordedAt:'2026-12-04', season:'2026/2027',
 source:'Screenshot_20261204-230115.png', teams:['Toulouse','Rennes'],
 outcome:{score:[3,2], source:'Résultat déclaré par l’utilisateur, non vérifié extérieurement'},
 matchDate:null, venueOrientation:null, sampleMatches:null,
 stats:{rating:[6.89,6.88], goalsFor:[1.5,2], goalsAgainst:[1.5,2.1], possession:[49.2,52.2], cleanSheets:[2,2]},
 form:[['L','W','D','W','L'],['D','L','D','L','L']],
 formOrder:'De gauche à droite sur la capture ; chronologie non certifiée',
 h2h:[12,6,13], h2hTotal:31,
 caveat:'Période des moyennes et nombre de matchs inconnus. Le score 3–2 ne figure pas dans les critères.'
};
// Périmètre de travail explicite, pas un classement UEFA certifié.
export const leagues = {
 'eng.1':'Angleterre · Premier League','esp.1':'Espagne · LaLiga',
 'ita.1':'Italie · Serie A','ger.1':'Allemagne · Bundesliga','fra.1':'France · Ligue 1',
 'por.1':'Portugal · Primeira Liga','ned.1':'Pays-Bas · Eredivisie',
 'bel.1':'Belgique · Pro League','tur.1':'Turquie · Süper Lig','gre.1':'Grèce · Super League'
};
export const criteria = [
 {key:'goalsFor',label:'Buts marqués / match',weight:25,tolerance:2,min:0,max:20},
 {key:'goalsAgainst',label:'Buts encaissés / match',weight:25,tolerance:2,min:0,max:20},
 {key:'rating',label:'Note FotMob',weight:10,tolerance:1,min:0,max:10},
 {key:'possession',label:'Possession (%)',weight:10,tolerance:20,min:0,max:100},
 {key:'cleanSheets',label:'Cages inviolées (nombre)',weight:10,tolerance:5,min:0,max:100,integer:true},
 {key:'form',label:'Forme (5 résultats)',weight:10},
 {key:'h2h',label:'Confrontations (parts V/N/V)',weight:10}
];
const number = (v,min,max,integer=false) => typeof v==='number' && Number.isFinite(v) && v>=min && v<=max && (!integer||Number.isInteger(v));
function orientationScore(candidate, reversed){
 const details=criteria.map(c=>{
  let similarity=null;
  if(c.key==='form'){
   const f=candidate.form;
   if(Array.isArray(f)&&f.length===2&&f.every(a=>Array.isArray(a)&&a.length===5&&a.every(v=>['W','D','L'].includes(v)))) {
    similarity=reference.form.flatMap((a,i)=>a.map((v,j)=>v===f[reversed?1-i:i][j]?1:0)).reduce((a,b)=>a+b,0)/10;
   }
  }else if(c.key==='h2h'){
   const h=candidate.h2h;
   if(Array.isArray(h)&&h.length===3&&h.every(v=>number(v,0,1e6,true))&&h.reduce((a,b)=>a+b,0)>0){
    const vals=reversed?[h[2],h[1],h[0]]:h, total=h.reduce((a,b)=>a+b,0);
    similarity=1-reference.h2h.reduce((s,v,i)=>s+Math.abs(v/31-vals[i]/total),0)/2;
   }
  }else{
   const values=candidate.stats?.[c.key];
   if(Array.isArray(values)&&values.length===2&&values.every(v=>number(v,c.min,c.max,c.integer))){
    similarity=reference.stats[c.key].reduce((s,v,i)=>s+Math.max(0,1-Math.abs(v-values[reversed?1-i:i])/c.tolerance),0)/2;
   }
  }
  return {key:c.key,label:c.label,weight:c.weight,similarity,points:similarity===null?0:similarity*c.weight};
 });
 const coverage=details.filter(d=>d.similarity!==null).reduce((s,d)=>s+d.weight,0);
 const score=details.reduce((s,d)=>s+d.points,0);
 return {score,coverage,details,reversed};
}
export function compare(candidate, now=Date.now()){
 candidate=candidate&&typeof candidate==='object'?candidate:{};
 const direct=orientationScore(candidate,false), reverse=orientationScore(candidate,true);
 const result=reverse.score>direct.score?reverse:direct;
 const reasons=[];
 if(!Object.hasOwn(leagues,candidate.leagueId))reasons.push('Championnat hors du périmètre des dix ligues.');
 if(typeof candidate.home!=='string'||!candidate.home.trim()||typeof candidate.away!=='string'||!candidate.away.trim()||candidate.home===candidate.away)reasons.push('Deux équipes distinctes sont requises.');
 if(candidate.status!=='NS'||!Number.isFinite(Date.parse(candidate.kickoff))||Date.parse(candidate.kickoff)<=now)reasons.push('Une affiche future non commencée est requise.');
 const collected=Date.parse(candidate.collectedAt);
 if(!Number.isFinite(collected)||collected>now||now-collected>48*3600000)reasons.push('Relevé pré-match absent, futur ou vieux de plus de 48 h.');
 if(typeof candidate.source!=='string'||!candidate.source.trim())reasons.push('Source du relevé requise.');
 if(candidate.comparableBasisConfirmed!==true)reasons.push('Comparabilité des périodes, compétitions et ordre de forme non confirmée par le saisissant (non vérifiée automatiquement).');
 if(result.coverage<100)reasons.push('Indicateurs manquants ou invalides : aucun classement à 85 % avec des données partielles.');
 return {...result,eligible:reasons.length===0,matched:reasons.length===0&&result.score>=85,reasons};
}
export function scan(candidates,now=Date.now()){
 if(!Array.isArray(candidates)||candidates.length>2000)throw new Error('Fournir un tableau JSON de 2 000 affiches maximum.');
 return candidates.map(candidate=>({candidate,result:compare(candidate,now)})).sort((a,b)=>Number(b.result.matched)-Number(a.result.matched)||b.result.score-a.result.score);
}
