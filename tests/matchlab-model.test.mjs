import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,distribution,expectedValue,poisson} from '../matchlab/model.mjs';
import {readFileSync} from 'node:fs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
const demo=JSON.parse(readFileSync(new URL('../matchlab/data/demo.json',import.meta.url)));
const f=demo.fixtures[0];
const now=Date.parse('2026-12-04T12:00:00Z');
const updated='2026-12-04T11:00:00Z';

test('Poisson : masse totale et paramètres invalides',()=>{
 for(const lambda of [.2,1.5,5,12])near(poisson(lambda).reduce((a,b)=>a+b,0),1);
 for(const lambda of [-1,0,NaN,Infinity,13])assert.throws(()=>poisson(lambda));
});
test('12 marchés cohérents et compléments Over/Under',()=>{
 const rows=distribution(1.6,1.1),get=id=>rows.find(r=>r.id===id);
 assert.equal(rows.length,12);
 near(get('o25').win+get('u25').win,1);
 assert.ok(get('o15').win>=get('o25').win);
 assert.ok(get('u35').win>=get('u25').win);
 near(get('1x').win+get('2').win,1);
 near(get('x2').win+get('1').win,1);
 for(const r of rows)near(r.win+r.push+r.loss,1);
});
test('handicaps : DNB rembourse le nul, −1.5 ne couvre pas un but d’écart',()=>{
 const rows=distribution(1.5,1.5),get=id=>rows.find(r=>r.id===id);
 near(get('1').win,get('2').win);
 near(get('dnb1').push,get('dnb2').push);
 near(get('dnb1').win,get('1').win);
 near(get('dnb1').win*2+get('dnb1').push,1);
 assert.ok(get('h1').win<get('1').win);
 near(get('h1').win,get('h2').win);
});
test('Over 1.5 correspond à la formule analytique',()=>{
 const m=distribution(1.4,.9).find(r=>r.id==='o15');
 near(m.win,1-Math.exp(-2.3)*(1+2.3));
});
test('EV au seuil d’équilibre y compris remboursement',()=>{
 for(const r of distribution(2,1))near(expectedValue(r,r.fair),0);
 const row={win:.5,push:.2,loss:.3};
 near(expectedValue(row,2),.2);
 for(const invalid of [NaN,Infinity,0,1,1001])assert.equal(expectedValue(row,invalid),null);
});
test('échantillon minimum, pas de fuite temporelle et matchs terminés',()=>{
 const good=analyze(f,updated,now);assert.equal(good.blocked,false);assert.deepEqual(good.counts,[8,8]);
 const small=structuredClone(f);small.history.home=small.history.home.slice(0,5);
 assert.equal(analyze(small,updated,now).blocked,true);
 const leak=structuredClone(small);leak.history.home.push({date:'2026-12-06T00:00:00Z',status:'FT',gf:3,ga:0});
 assert.equal(analyze(leak,updated,now).blocked,true);
 const finished={...f,status:'FT'};assert.equal(analyze(finished,updated,now).blocked,true);
});
test('statistiques nulles ne deviennent pas des scores de zéro',()=>{
 const invalid=structuredClone(f);invalid.history.home.forEach(r=>r.gf=null);
 assert.equal(analyze(invalid,updated,now).blocked,true);
});
test('fraîcheur de collecte, début du match et date manquante',()=>{
 assert.equal(analyze(f,'2026-12-01T00:00:00Z',now).blocked,true);
 assert.equal(analyze(f,null,now).blocked,true);
 assert.equal(analyze(f,'2026-12-06T12:00:00Z',now).blocked,true);
 const real={...f,simulated:false};
 assert.equal(analyze(real,'2026-12-06T11:00:00Z',Date.parse('2026-12-06T12:00:00Z')).blocked,true);
 assert.equal(analyze({...f,date:null},updated,now).blocked,true);
});
test('captures : match terminé ne peut pas générer de pronostic',()=>{
 const capture=demo.fixtures.find(f=>f.id==='capture');
 assert.deepEqual(capture.score,[3,2]);
 assert.deepEqual(capture.stats.xg,[2.38,1.83]);
 assert.equal(analyze(capture,updated,now).blocked,true);
});

test('source incomplète : aucune projection même avec assez de résultats',()=>{
 const incomplete={...f,dataIssues:['Résultats antérieurs manquants.']};
 const analysis=analyze(incomplete,updated,now);
 assert.equal(analysis.blocked,true);
 assert.ok(analysis.reasons.includes('Résultats antérieurs manquants.'));
});
test('résultats futurs antérieurs au match mais postérieurs à maintenant ignorés',()=>{
 const future=structuredClone(f);
 future.date='2026-12-10T12:00:00Z';
 future.history.home=future.history.home.slice(0,5);
 future.history.home.push({date:'2026-12-05T12:00:00Z',status:'FT',gf:2,ga:0});
 assert.equal(analyze(future,updated,now).blocked,true);
});
