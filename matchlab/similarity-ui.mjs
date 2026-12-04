import {reference,criteria,leagues,scan} from './similarity.mjs';
const $=id=>document.getElementById(id);
const text=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el;};
const numeric=criteria.filter(c=>c.tolerance);
for(const c of numeric){
 const row=document.createElement('tr');row.append(text('th',c.label));
 reference.stats[c.key].forEach(v=>row.append(text('td',v.toLocaleString('fr-FR'))));
 $('reference-values').append(row);
 const inputs=document.createElement('tr');inputs.append(text('th',c.label));
 for(let i=0;i<2;i++){
  const td=document.createElement('td'), input=document.createElement('input');
  Object.assign(input,{id:`${c.key}-${i}`,type:'number',min:String(c.min),max:String(c.max),step:c.integer?'1':'any',required:true});
  input.setAttribute('aria-label',`${c.label} · ${i?'extérieur':'domicile'}`);td.append(input);inputs.append(td);
 }
 $('candidate-values').append(inputs);
}
for(const [id,label] of Object.entries(leagues)){
 const option=text('option',label);option.value=id;$('candidate-league').append(option);
}
$('league-list').textContent=Object.values(leagues).join(' · ');
for(const c of criteria)$('weights').append(text('li',`${c.label} : poids ${c.weight} %${c.tolerance?`, tolérance ${c.tolerance} ${c.key==='possession'?'points de %':'unité(s)'}`:''}.`));
function render(candidates){
 const rows=scan(candidates);$('results').replaceChildren();
 $('summary').textContent=`${rows.length} affiche(s) analysée(s) · ${rows.filter(r=>r.result.matched).length} retenue(s) à ≥ 85 % · ${rows.filter(r=>!r.result.eligible).length} non classable(s).`;
 // Limite d’affichage seulement ; le résumé tient compte du lot entier.
 for(const {candidate:c,result:r} of rows.slice(0,100)){
  const card=document.createElement('article');card.className=r.matched?'match':'no-match';
  card.append(text('h3',`${typeof c?.home==='string'?c.home:'?'} – ${typeof c?.away==='string'?c.away:'?'}`));
  card.append(text('p',`${leagues[c?.leagueId]||'Ligue non reconnue'} · ${typeof c?.kickoff==='string'?c.kickoff:'Date absente'}`));
  card.append(text('strong',r.eligible?`${r.matched?'Retenu':'Sous le seuil'} · ${r.score.toFixed(2)} %`:`Non classable · couverture ${r.coverage} %`));
  card.append(text('p',`Orientation ${r.reversed?'inversée':'directe'} par rapport aux colonnes de la capture.`));
  if(r.reasons.length){const ul=document.createElement('ul');r.reasons.forEach(reason=>ul.append(text('li',reason)));card.append(ul);}
  const detail=document.createElement('details');detail.append(text('summary','Détail des critères'));
  for(const d of r.details)detail.append(text('p',`${d.label} : ${d.similarity===null?'N/D':(d.similarity*100).toFixed(1)+' %'} · ${d.points.toFixed(2)} / ${d.weight} points`));
  card.append(detail);$('results').append(card);
 }
 if(rows.length>100)$('results').append(text('p','Affichage limité aux 100 premières affiches triées ; résumé calculé sur tout le lot.'));
}
$('candidate-form').onsubmit=event=>{
 event.preventDefault();
 const candidate={leagueId:$('candidate-league').value,home:$('home').value.trim(),away:$('away').value.trim(),kickoff:$('kickoff').value+':00Z',collectedAt:$('collected').value+':00Z',source:$('source').value.trim(),status:'NS',comparableBasisConfirmed:$('basis').checked,
 stats:Object.fromEntries(numeric.map(c=>[c.key,[0,1].map(i=>$(c.key+'-'+i).value===''?null:Number($(c.key+'-'+i).value))])),
 form:[$('form-home').value.toUpperCase().split(''),$('form-away').value.toUpperCase().split('')],
 h2h:['h2h-home','h2h-draw','h2h-away'].map(id=>$(id).value===''?null:Number($(id).value))};
 render([candidate]);$('message').textContent='Comparaison de la saisie personnelle, non vérifiée par un fournisseur.';
};
let generation=0;
$('batch').onchange=async()=>{
 const token=++generation,file=$('batch').files[0];if(!file)return;
 try{
  if(file.size>2*1024*1024)throw new Error('Fichier trop volumineux (maximum 2 Mo).');
  const data=JSON.parse(await file.text());if(token!==generation)return;
  render(data);$('message').textContent='Lot lu localement. Les déclarations de source et de comparabilité restent sous votre responsabilité.';
 }catch(error){if(token!==generation)return;$('results').replaceChildren();$('summary').textContent='Import refusé : aucun résultat pour ce lot.';$('message').textContent=error.message;}
 $('batch').value='';
};
$('template').onclick=()=>{
 const sample=[{leagueId:'fra.1',home:'',away:'',kickoff:'',collectedAt:'',status:'NS',source:'',comparableBasisConfirmed:false,
 stats:Object.fromEntries(numeric.map(c=>[c.key,[null,null]])),form:[[],[]],h2h:[null,null,null]}];
 const url=URL.createObjectURL(new Blob([JSON.stringify(sample,null,2)],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download='modele-releves-prematch.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
