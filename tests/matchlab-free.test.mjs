import test from 'node:test';
import assert from 'node:assert/strict';
import {validateFreeSnapshot,unavailableSnapshot,snapshotHealth,initialFreeDate} from '../matchlab/free-data.mjs';
const now=Date.parse('2026-12-04T12:00:00Z');
const fixture={id:'oldb-123',simulated:false,sourceId:'openligadb',leagueId:'78',date:'2026-12-05T12:00:00Z',collectedAt:'2026-12-04T12:00:00Z',home:'Test A',away:'Test B',league:'Bundesliga',status:'NS',history:{home:[],away:[]}};
const snapshot=()=>({...unavailableSnapshot('Test'),fixtures:[structuredClone(fixture)],leagues:[{id:'78',collectedAt:fixture.collectedAt,status:'ready'}]});
test('contrat gratuit : source identifiée et aucune simulation',()=>{
 assert.equal(validateFreeSnapshot(snapshot()).fixtures.length,1);
 for(const patch of [{simulated:true},{sourceId:'unknown'},{id:'demo-1'},{date:null},{collectedAt:null},{leagueId:'999'}]){
  const s=snapshot();Object.assign(s.fixtures[0],patch);assert.throws(()=>validateFreeSnapshot(s));
 }
 const s=snapshot();s.fixtures.push(s.fixtures[0]);assert.throws(()=>validateFreeSnapshot(s));
});
test('santé : âge original des ligues, jamais updatedAt du fichier',()=>{
 const s=snapshot();s.updatedAt='2030-01-01T00:00:00Z';
 assert.equal(snapshotHealth(s,now).level,'ready');
 assert.equal(snapshotHealth(s,now+49*3600000).level,'warning');
 assert.match(snapshotHealth(unavailableSnapshot('Test'),now).title,/Aucune/);
 s.leagues[0].collectedAt='2030-01-01T00:00:00Z';
 assert.equal(snapshotHealth(s,now).level,'warning');
});
test('premier chargement : date suivante disponible sans changer un filtre existant',()=>{
 assert.equal(initialFreeDate([fixture],'2026-12-04',now),'2026-12-05');
 assert.equal(initialFreeDate([fixture],'2026-12-05',now),'2026-12-05');
 assert.equal(initialFreeDate([],'2026-12-04',now),'2026-12-04');
});
