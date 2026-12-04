import test from 'node:test';
import assert from 'node:assert/strict';
import {reference,criteria,leagues,compare,scan} from '../matchlab/similarity.mjs';
const now=Date.parse('2026-12-04T23:30:00Z');
const fixture=()=>({home:'A',away:'B',leagueId:'fra.1',kickoff:'2026-12-06T18:00:00Z',collectedAt:'2026-12-04T23:00:00Z',source:'Test uniquement',status:'NS',comparableBasisConfirmed:true,stats:structuredClone(reference.stats),form:structuredClone(reference.form),h2h:[12,6,13]});
test('transcription, poids et dix ligues',()=>{
 assert.deepEqual(reference.stats.goalsAgainst,[1.5,2.1]);
 assert.equal(reference.h2h.reduce((a,b)=>a+b),reference.h2hTotal);
 assert.equal(Object.keys(leagues).length,10);
 assert.equal(criteria.reduce((s,c)=>s+c.weight,0),100);
 assert.equal(reference.matchDate,null);
});
test('copie exacte = 100, résultat final jamais utilisé',()=>{
 const f=fixture();assert.equal(compare(f,now).score,100);assert.equal(compare(f,now).matched,true);
 f.outcome={score:[0,0]};assert.equal(compare(f,now).score,100);
});
test('orientation inversée et normalisation H2H',()=>{
 const f=fixture();Object.values(f.stats).forEach(a=>a.reverse());f.form.reverse();f.h2h=[26,12,24];
 const r=compare(f,now);assert.equal(r.score,100);assert.equal(r.reversed,true);assert.equal(r.matched,true);
});
test('seuil inclusif, sans arrondi trompeur',()=>{
 const f=fixture();f.stats.rating=[7.89,7.88];f.stats.possession=[59.2,62.2];
 assert.equal(compare(f,now).score,85);assert.equal(compare(f,now).matched,true);
 f.stats.possession=[59.201,62.201];assert.ok(compare(f,now).score<85);assert.equal(compare(f,now).matched,false);
});
test('aucune renormalisation ni admission avec indicateur absent ou invalide',()=>{
 for(const bad of [undefined,null,[],[null,2],[NaN,2],['1.5',2],[-1,2],[Infinity,2],[1,2,3]]){
  const f=fixture();f.stats.goalsFor=bad;const r=compare(f,now);assert.equal(r.matched,false);assert.equal(r.coverage,75);assert.ok(r.score<=75);
 }
 for(const key of ['rating','possession','cleanSheets']){const f=fixture();delete f.stats[key];assert.equal(compare(f,now).matched,false);}
 const f=fixture();f.stats.cleanSheets=[1.5,2];assert.equal(compare(f,now).eligible,false);
});
test('formes et H2H invalides restent manquants',()=>{
 for(const h2h of [[0,0,0],[-1,6,13],[1.2,6,13],null]){const f=fixture();f.h2h=h2h;assert.equal(compare(f,now).eligible,false);}
 for(const form of [null,[['W'],['D']],['LWDWL','DLDLL'],[['X','W','D','W','L'],['D','L','D','L','L']]]){const f=fixture();f.form=form;assert.equal(compare(f,now).eligible,false);}
});
test('statut futur, fraîcheur, source et comparabilité obligatoires',()=>{
 for(const patch of [{status:'FT'},{kickoff:'2026-12-04T20:00:00Z'},{kickoff:'invalide'},{collectedAt:null},{collectedAt:'2026-12-01T18:00:00Z'},{collectedAt:'2026-12-05T00:00:00Z'},{source:''},{comparableBasisConfirmed:false},{leagueId:'2'},{home:'B'}])assert.equal(compare({...fixture(),...patch},now).eligible,false);
});
test('lot robuste aux entrées non objets, tri et limites',()=>{
 const rows=scan([null,{},fixture()],now);assert.equal(rows[0].result.matched,true);
 assert.equal(rows[1].result.eligible,false);
 assert.throws(()=>scan({},now));assert.throws(()=>scan(Array(2001),now));
 assert.deepEqual(scan([],now),[]);
});
