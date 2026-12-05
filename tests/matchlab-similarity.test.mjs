import test from 'node:test';
import assert from 'node:assert/strict';
import {reference,leagues,evaluateRates,tableMetrics,evaluateFixture,validateSnapshot,scan} from '../matchlab/similarity.mjs';
const now=Date.parse('2026-12-04T12:00:00Z');
const make=()=>{
 const league={id:'fra.1',season:'2026-2027',sourceId:'openligadb',collectedAt:'2026-12-04T11:00:00Z',status:'ready',complete:true,basis:'season-total',issues:[],
 standings:[{id:'a',name:'A',played:10,gf:15,ga:15},{id:'b',name:'B',played:10,gf:20,ga:21},{id:'c',name:'C',played:10,gf:10,ga:9},{id:'d',name:'D',played:10,gf:11,ga:11}],
 fixtures:[{id:'f',homeId:'a',awayId:'b',kickoff:'2026-12-05T18:00:00Z',status:'NS'}]};
 return {schemaVersion:2,model:'attack-defense',leagues:[league]};
};
test('trois conditions uniquement, référence et dix ligues',()=>{
 assert.equal(Object.keys(leagues).length,10);
 const r=evaluateRates({goalsFor:reference.goalsFor,goalsAgainst:reference.goalsAgainst,mu:1.4});
 assert.equal(r.verdict,'conform');assert.equal(r.conditions.length,3);
 assert.equal(evaluateRates({goalsFor:[1.5,2],goalsAgainst:[1.5,2.1],mu:1.5}).verdict,'nonconform');
});
test('seuils stricts et couverture inclusive, aucune marge inventée',()=>{
 assert.equal(evaluateRates({goalsFor:[1.4,1.5],goalsAgainst:[1.5,2.1],mu:1.3}).verdict,'conform');
 for(const [gf,ga,mu] of [[[1.3,2],[1.5,2],1.3],[[1.5,1.5],[1.6,2],1.3],[[1.5,1.59],[1.6,2],1.3],[[1.5,2],[1.3,2],1.3]])assert.equal(evaluateRates({goalsFor:gf,goalsAgainst:ga,mu}).verdict,'nonconform');
 assert.equal(evaluateRates({goalsFor:[1.30001,2],goalsAgainst:[1.30001,2.1],mu:1.3}).verdict,'conform');
});
test('orientation par défense et égalités : tester les deux minima',()=>{
 const r=evaluateRates({goalsFor:[2,1.5],goalsAgainst:[2.1,1.5],mu:1.4});assert.equal(r.verdict,'conform');assert.equal(r.a,1);
 const tied=evaluateRates({goalsFor:[2,1.5],goalsAgainst:[1.5,1.5],mu:1.4});assert.equal(tied.verdict,'conform');assert.equal(tied.a,1);
});
test('μ pondérée par les matchs joués, pas moyenne des moyennes',()=>{
 const r=tableMetrics([{id:'a',name:'A',played:2,gf:4,ga:2},{id:'b',name:'B',played:4,gf:2,ga:4}]);
 assert.equal(r.mu,1);assert.equal(r.matchesPlayed,3);assert.notEqual(r.mu,(2+.5)/2);
});
test('classements invalides, absence, doublons et vrais zéros',()=>{
 for(const rows of [null,[],[{id:'x',name:'X',played:0,gf:0,ga:0}],make().leagues[0].standings.map(t=>({...t,ga:0})),[{id:'a',name:'A',played:1,gf:1,ga:0},{id:'a',name:'B',played:1,gf:0,ga:1}]])assert.throws(()=>tableMetrics(rows));
 for(const v of [null,'10',-1,NaN,Infinity,1.5]){const data=make();data.leagues[0].standings[0].played=v;assert.throws(()=>tableMetrics(data.leagues[0].standings));}
 const data=make();data.leagues[0].standings.push({id:'z',name:'Z',played:0,gf:0,ga:0});assert.equal(tableMetrics(data.leagues[0].standings).mu,1.4);
});
test('scanner conforme sur compteurs, sans les anciens critères',()=>{
 const data=make(),league=data.leagues[0];
 const r=scan(data,now)[0].result;assert.equal(r.verdict,'conform');assert.equal(r.mu,1.4);assert.equal(r.a,0);
 league.rating=null;league.form='LLLLL';league.score=[0,0];assert.deepEqual(scan(data,now)[0].result,r);
 [league.fixtures[0].homeId,league.fixtures[0].awayId]=['b','a'];assert.equal(scan(data,now)[0].result.a,1);
});
test('fractions exactes : défense égale à μ doit échouer',()=>{
 const data=make(),l=data.leagues[0];l.standings=[{id:'a',name:'A',played:3,gf:2,ga:1},{id:'b',name:'B',played:3,gf:1,ga:2},{id:'c',name:'C',played:3,gf:1,ga:1},{id:'d',name:'D',played:3,gf:0,ga:0}];
 const r=scan(data,now)[0].result;assert.equal(r.conditions[0].passed,false);assert.equal(r.verdict,'nonconform');
});
test('sécurité temporelle : dates, collecte, statut, saison et cache',()=>{
 for(const patch of [{collectedAt:null},{collectedAt:'2026-12-01T11:00:00Z'},{collectedAt:'2026-12-05T11:00:00Z'},{season:'2025-2026'},{complete:false},{basis:'home-only'},{status:'cached'},{issues:['Résultat manquant.']},{id:'fra.2'},{sourceId:'unknown'}]){
  const l={...make().leagues[0],...patch};assert.equal(evaluateFixture(l,l.fixtures[0],now).verdict,'insufficient');
 }
 for(const patch of [{kickoff:null},{kickoff:'2026-12-03T11:00:00Z'},{kickoff:'2026-12-05T18:00:00'},{status:'LIVE'},{homeId:'missing'},{homeId:'b'}]){
  const l=make().leagues[0];Object.assign(l.fixtures[0],patch);assert.equal(evaluateFixture(l,l.fixtures[0],now).verdict,'insufficient');
 }
});
test('un match intermédiaire commencé bloque toute la ligue car μ peut changer',()=>{
 const l=make().leagues[0];l.fixtures.push({id:'g',homeId:'c',awayId:'d',kickoff:'2026-12-04T11:30:00Z',status:'NS'});
 assert.equal(evaluateFixture(l,l.fixtures[0],now).verdict,'insufficient');
 l.fixtures[1].status='FT';assert.equal(evaluateFixture(l,l.fixtures[0],now).verdict,'conform');
});
test('MJ zéro ne devient jamais une moyenne nulle',()=>{
 const l=make().leagues[0];l.standings.push({id:'z',name:'Z',played:0,gf:0,ga:0});l.fixtures[0].homeId='z';
 assert.equal(evaluateFixture(l,l.fixtures[0],now).verdict,'insufficient');
 assert.equal(evaluateRates({goalsFor:[null,2],goalsAgainst:[1.5,2.1],mu:1.4}).verdict,'insufficient');
});
test('format v2 seulement, limites et import mal formé',()=>{
 assert.throws(()=>validateSnapshot({schemaVersion:1,fixtures:[]}));
 assert.throws(()=>validateSnapshot({...make(),leagues:Array(11).fill(make().leagues[0])}));
 const d=make();d.leagues[0].fixtures.push(d.leagues[0].fixtures[0]);assert.throws(()=>validateSnapshot(d));
 const e=make();e.leagues[0].issues={};assert.throws(()=>validateSnapshot(e));
 assert.deepEqual(scan({schemaVersion:2,model:'attack-defense',leagues:[]},now),[]);
});
