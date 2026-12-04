// Lancer d’abord serve_matchlab.py ; utilise Chromium portable disponible via npm ci.
const {chromium}=require('playwright');
const {AxeBuilder}=require('@axe-core/playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,...await require('./portable.cjs')()});
 try{
  const context=await browser.newContext({viewport:{width:393,height:852}});
  const page=await context.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto((process.env.MATCHLAB_URL||'http://127.0.0.1:8000')+'/similarity.html');
  await page.locator('#goalsFor-0').waitFor();
  assert.equal(await page.locator('#candidate-league option').count(),10);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const candidate={home:'Test A',away:'Test B',leagueId:'fra.1',kickoff:new Date(Date.now()+86400000).toISOString(),collectedAt:new Date().toISOString(),source:'Test technique',status:'NS',comparableBasisConfirmed:true,stats:{rating:[6.89,6.88],goalsFor:[1.5,2],goalsAgainst:[1.5,2.1],possession:[49.2,52.2],cleanSheets:[2,2]},form:[['L','W','D','W','L'],['D','L','D','L','L']],h2h:[12,6,13]};
  async function upload(value){await page.locator('#batch').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});}
  await upload([candidate]);await page.getByText('Retenu · 100.00 %',{exact:true}).waitFor();
  await upload([{...candidate,stats:{}}]);await page.getByText('Non classable · couverture 20 %',{exact:true}).waitFor();
  await page.locator('#home').fill('Saisie A');await page.locator('#away').fill('Saisie B');
  await page.locator('#kickoff').fill(candidate.kickoff.slice(0,16));
  await page.locator('#collected').fill(candidate.collectedAt.slice(0,16));await page.locator('#source').fill('Test');
  for(const [key,values] of Object.entries(candidate.stats))for(let i=0;i<2;i++)await page.locator(`#${key}-${i}`).fill(String(values[i]));
  await page.locator('#form-home').fill('LWDWL');await page.locator('#form-away').fill('DLDLL');
  for(const [id,value] of [['h2h-home','12'],['h2h-draw','6'],['h2h-away','13']])await page.locator('#'+id).fill(value);
  await page.locator('#basis').check();await page.getByRole('button',{name:'Comparer au seuil de 85 %'}).click();
  await page.getByText('Retenu · 100.00 %',{exact:true}).waitFor();
  await upload([{...candidate,home:'<img src=x onerror=alert(1)>'}]);
  await page.getByRole('heading',{name:'<img src=x onerror=alert(1)> – Test B',exact:true}).waitFor();
  assert.equal(await page.locator('#results img').count(),0);
  const audit=await new AxeBuilder({page}).analyze();
  assert.deepEqual(audit.violations.map(v=>({id:v.id,nodes:v.nodes.length})),[]);assert.deepEqual(errors,[]);
  await page.setViewportSize({width:1440,height:1000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log('OK similarité : saisie, import local, critères absents, 10 ligues, mobile/desktop, échappement HTML, axe et JavaScript.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
