import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseCSV,importLocalFiles,buildLocalFixture,localTeams,localLeagues} from '../matchlab/local-data.mjs';
import {analyze} from '../matchlab/model.mjs';
const now=Date.parse('2026-12-04T21:00:00Z');
const headers='Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,FTR,HxG,AxG,HS,AS,HST,AST,HC,AC,HF,AF,HY,AY,HR,AR';
const csv=(div='F1')=>headers+'\n'+Array.from({length:8},(_,i)=>`${div},${String(i+20).padStart(2,'0')}/11/2026,Test A,Test B,2,1,H,1.8,0.9,12,8,5,3,6,2,10,11,1,2,0,0`).join('\n');
const imported=()=>importLocalFiles([{name:'F1.csv',text:csv()}],now);
const options={leagueId:'61',home:'Test A',away:'Test B',date:'2026-12-05T18:00',confirmed:true};
test('CSV : BOM, CRLF, point-virgule, cellules citées et guillemets échappés',()=>{
 const text='\uFEFFDiv;Date;HomeTeam;AwayTeam;FTHG;FTAG\r\nF1;20/11/2026;"Test; A";"Test ""B""";2;1\r\n';
 const rows=parseCSV(text);assert.equal(rows[0].HomeTeam,'Test; A');assert.equal(rows[0].AwayTeam,'Test "B"');
 for(const bad of ['a,b\n1,2','Div,Div\nF1,F1',headers+'\n"incomplet',headers+'\nx,y'])assert.throws(()=>parseCSV(bad));
});
test('import : résultats distincts, dates journée, cotes exclues, pas de fraîcheur fabriquée',()=>{
 const data=imported();assert.equal(data.games.length,8);assert.equal(data.fixtures[0].status,'FT');
 assert.equal(data.fixtures[0].datePrecision,'day');assert.equal(data.fixtures[0].collectedAt,null);
 assert.deepEqual(localTeams(data,'61'),['Test A','Test B']);
 assert.equal(analyze(data.fixtures[0],data.importedAt,now).blocked,true);
 assert.equal(data.importedAt,new Date(now).toISOString());
});
test('dates, division, score final et résultat incohérents refusés',()=>{
 for(const text of [csv('Z9'),csv().replace('20/11/2026','31/11/2026'),csv().replace('20/11/2026','20/12/2026'),csv().replace(',2,1,H,',',,1,H,'),csv().replace(',2,1,H,',',2,1,A,')]){
  assert.throws(()=>importLocalFiles([{text}],now));
 }
});
test('doublons identiques ignorés, conflits et mélange de saisons refusés',()=>{
 const data=importLocalFiles([{text:csv()},{text:csv()}],now);
 assert.equal(data.games.length,8);assert.equal(data.duplicates,8);
 assert.throws(()=>importLocalFiles([{text:csv()},{text:csv().replace(',2,1,H,',',3,1,H,')}],now));
 assert.throws(()=>importLocalFiles([{text:csv()},{text:csv('E0').replaceAll('/2026','/2025')}],now));
});
test('moyennes orientées équipe et n par indicateur, données absentes jamais zéro',()=>{
 const data=importLocalFiles([{text:csv().replaceAll(',1.8,0.9,',',,0.9,')}],now);
 const f=buildLocalFixture(data,options,now);
 assert.equal(f.stats.xg[0],null);assert.ok(Math.abs(f.stats.xg[1]-.9)<1e-12);assert.deepEqual(f.coverage.map(c=>c.xg),[0,8]);
 assert.deepEqual(f.stats.shots,[12,8]);assert.deepEqual(f.stats.redCards,[0,0]);
 assert.equal(f.history.home[0].gf,2);assert.equal(f.history.away[0].gf,1);
 const analysis=analyze(f,f.collectedAt,now);assert.equal(analysis.blocked,false);assert.equal(analysis.rows.length,12);
 const different=structuredClone(f);different.stats.xg=[10,10];
 assert.deepEqual(analyze(different,f.collectedAt,now),analysis);
});
test('confirmation, ancienneté du dernier résultat, effectifs et fraîcheur import bloquent',()=>{
 const data=imported();
 assert.equal(analyze(buildLocalFixture(data,{...options,confirmed:false},now),data.importedAt,now).blocked,true);
 const stale=importLocalFiles([{text:csv().replaceAll('/11/2026','/10/2026')}],now);
 assert.equal(analyze(buildLocalFixture(stale,options,now),stale.importedAt,now).blocked,true);
 const f=buildLocalFixture(data,options,now);
 assert.equal(analyze(f,f.collectedAt,now+49*3600000).blocked,true);
 const short=importLocalFiles([{text:csv().split('\n').slice(0,6).join('\n')}],now);
 assert.equal(analyze(buildLocalFixture(short,options,now),short.importedAt,now).blocked,true);
});
test('future affiche : équipes distinctes, heure UTC valide, horizon et saison',()=>{
 for(const patch of [{away:'Test A'},{home:'Absent'},{date:'2026-12-04T10:00'},{date:'2026-12-30T10:00'},{date:'2026-13-05T18:00'},{date:'2026-12-05'}])assert.throws(()=>buildLocalFixture(imported(),{...options,...patch},now));
});
test('aucune fuite temporelle depuis un résultat daté d’aujourd’hui',()=>{
 const data=importLocalFiles([{text:csv()+'\nF1,04/12/2026,Test A,Test B,1,0,H,1,0,8,3,2,1,3,2,8,9,1,1,0,0'}],now);
 const f=buildLocalFixture(data,options,now);
 assert.equal(f.history.home.length,8);assert.ok(f.dataIssues.some(i=>i.includes('aujourd’hui')));
 assert.equal(analyze(f,f.collectedAt,now).blocked,true);
});
test('limites de taille et nombre, aucune dépendance réseau ou stockage',()=>{
 assert.throws(()=>importLocalFiles([],now));assert.throws(()=>importLocalFiles(Array(8).fill({text:csv()}),now));
 assert.throws(()=>parseCSV('x'.repeat(2*1024*1024+1)));
 const source=readFileSync(new URL('../matchlab/local-data.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(source,/\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB/);
});

test('sept championnats : identifiants distincts, noms et calculs isolés malgré les mêmes équipes',()=>{
 const files=Object.keys(localLeagues).map((div,i)=>({name:div+'.csv',text:csv(div).replaceAll(',2,1,H,',`,${i+2},1,H,`)}));
 const data=importLocalFiles(files,now);
 assert.equal(data.games.length,56);assert.equal(data.reports.length,7);assert.equal(data.duplicates,0);
 assert.equal(new Set(data.games.map(g=>g.leagueId)).size,7);
 for(const [i,league] of Object.values(localLeagues).entries()){
  const f=buildLocalFixture(data,{...options,leagueId:league.id},now);
  assert.equal(f.league,league.name);assert.equal(f.history.home.length,8);
  assert.ok(f.history.home.every(r=>r.gf===i+2));
  assert.equal(analyze(f,f.collectedAt,now).blocked,false);
 }
});
test('nouveaux championnats seuls et N/D quand les xG ne sont pas fournis',()=>{
 for(const div of ['SP1','I1','D1','P1','N1']){
  const data=importLocalFiles([{text:csv(div).replaceAll(',1.8,0.9,',',,,')}],now);
  const f=buildLocalFixture(data,{...options,leagueId:localLeagues[div].id},now);
  assert.deepEqual(f.stats.xg,[null,null]);assert.equal(f.coverage[0].xg,0);
  assert.equal(analyze(f,f.collectedAt,now).blocked,false);
 }
});
