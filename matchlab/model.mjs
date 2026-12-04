/* Modèle pédagogique pré-match. Aucun paramètre appris ni taux de réussite validé. */
export const markets = [
  ['o15','Over 1.5','Au moins 2 buts'], ['o25','Over 2.5','Au moins 3 buts'],
  ['u25','Under 2.5','Au plus 2 buts'], ['u35','Under 3.5','Au plus 3 buts'],
  ['1x','X1','Domicile ou nul'], ['x2','X2','Extérieur ou nul'],
  ['1','V1','Victoire domicile'], ['2','V2','Victoire extérieur'],
  ['dnb1','Handicap (0) · 1','Nul remboursé · domicile'],
  ['dnb2','Handicap (0) · 2','Nul remboursé · extérieur'],
  ['h1','Handicap (−1.5) · 1','Domicile gagne de 2 buts ou plus'],
  ['h2','Handicap (−1.5) · 2','Extérieur gagne de 2 buts ou plus']
];
const avg = a => a.reduce((s,v)=>s+v,0)/a.length;
export function poisson(lambda) {
  if (!Number.isFinite(lambda) || lambda <= 0 || lambda > 12) throw new Error('Projection de buts invalide');
  const p=[Math.exp(-lambda)];
  for(let k=1;k<=60;k++) p.push(p[k-1]*lambda/k);
  return p;
}
export function distribution(home, away) {
  const p=poisson(home), q=poisson(away);
  const result=Object.fromEntries(markets.map(([id])=>[id,{win:0,push:0}]));
  p.forEach((a,i)=>q.forEach((b,j)=>{
    const w=a*b;
    const conditions={o15:i+j>=2,o25:i+j>=3,u25:i+j<=2,u35:i+j<=3,'1x':i>=j,x2:j>=i,'1':i>j,'2':j>i,dnb1:i>j,dnb2:j>i,h1:i-j>=2,h2:j-i>=2};
    for(const [id,yes] of Object.entries(conditions)) if(yes) result[id].win+=w;
    if(i===j) { result.dnb1.push+=w; result.dnb2.push+=w; }
  }));
  return markets.map(([id,label,description])=>{
    const {win,push}=result[id];
    return {id,label,description,win,push,loss:Math.max(0,1-win-push),fair:(1-push)/win};
  });
}
export function expectedValue(m, odds) {
  return Number.isFinite(odds) && odds>1 && odds<=1000 ? m.win*(odds-1)-m.loss : null;
}
export function analyze(fixture, updatedAt, now=Date.now()) {
  const cutoff=Date.parse(fixture.date);
  // Filtrage strict : jamais de rencontre postérieure au coup d'envoi étudié.
  const valid = rows => (rows||[]).filter(r=>Date.parse(r.date)<Math.min(cutoff,now) && r.status==='FT' &&
    [r.gf,r.ga].every(v=>Number.isInteger(v)&&v>=0&&v<=20)).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,10);
  const h=valid(fixture.history?.home), a=valid(fixture.history?.away);
  const reasons=[];
  if(fixture.status!=='NS') reasons.push('Match commencé ou terminé : aucune recommandation pré-match.');
  if(!Number.isFinite(cutoff)) reasons.push('Date du match invalide.');
  if(!Number.isFinite(Date.parse(updatedAt)) || now-Date.parse(updatedAt)>48*3600000 || Date.parse(updatedAt)>now+300000) reasons.push('Collecte absente ou vieille de plus de 48 h.');
  if(!fixture.simulated && cutoff<=now) reasons.push('Le coup d’envoi est passé.');
  if(Array.isArray(fixture.dataIssues)) reasons.push(...fixture.dataIssues.filter(r=>typeof r==='string'));
  if(h.length<6 || a.length<6) reasons.push('Il faut au moins 6 matchs antérieurs valides par équipe.');
  if(reasons.length) return {blocked:true,reasons,counts:[h.length,a.length],rows:[]};
  // Moyennes GF/GA, 10 derniers matchs du même championnat ; pas de faux coefficient xG.
  const home=Math.max(.2,Math.min(5,(avg(h.map(r=>r.gf))+avg(a.map(r=>r.ga)))/2));
  const away=Math.max(.2,Math.min(5,(avg(a.map(r=>r.gf))+avg(h.map(r=>r.ga)))/2));
  const rows=distribution(home,away);
  // DNB exclus du classement par probabilité brute (possibilité de remboursement).
  const best=rows.filter(r=>!r.push).sort((a,b)=>b.win-a.win)[0];
  return {blocked:false,home,away,rows,best,counts:[h.length,a.length],reasons:[]};
}
