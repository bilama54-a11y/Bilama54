/* Vérifications de bout en bout. Aucun appel réel au fournisseur. */
const {chromium} = require('playwright');
const {AxeBuilder} = require('@axe-core/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const root = path.resolve(__dirname, '../..');

async function main() {
  let server, browser;
  const base = process.env.MATCHLAB_URL || 'http://127.0.0.1:8001';
  try {
    if (!process.env.MATCHLAB_URL) {
      server = spawn('python3', ['scripts/serve_matchlab.py', '--port', '8001'], {cwd:root});
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Démarrage serveur trop long')), 10000);
        server.stdout.on('data', data => {
          if (data.toString().includes('disponible')) {clearTimeout(timer);resolve();}
        });
        server.once('error', reject);
        server.once('exit', code => {clearTimeout(timer);reject(new Error(`Serveur arrêté : ${code}`));});
      });
    }
    const portable = process.env.MATCHLAB_PORTABLE_CHROMIUM === '1' ? await require('./portable.cjs')() : {};
    browser = await chromium.launch({headless:true, ...portable,
      ...(process.env.CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,
        args:JSON.parse(process.env.CHROMIUM_ARGS || '["--no-sandbox"]')} : {})});
    const context = await browser.newContext({viewport:{width:1440,height:1100}});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const unavailable={schemaVersion:1,mode:'free',status:'unavailable',fixtures:[],leagues:[],message:'Collecte indisponible (test navigateur).'};
    await page.route('**/data/free.json',r=>r.fulfill({json:unavailable}));
    await page.goto(base);
    await page.locator('#empty-state').waitFor();
    await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
    assert.equal(await page.locator('#mode').inputValue(),'free');
    assert.equal(await page.locator('#match-content').isVisible(),false);
    assert.equal(await page.locator('#demo-notice').isVisible(),false);
    const freeAxe = await new AxeBuilder({page}).analyze();
    assert.deepEqual(freeAxe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})), []);
    await page.locator('#mode').selectOption('demo');
    await page.locator('.prob-row').first().waitFor();
    const axe = await new AxeBuilder({page}).analyze();
    assert.deepEqual(axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})), []);
    for (const width of [320,390,768,1024,1440]) {
      await page.setViewportSize({width,height:900});
      for (const view of ['analysis','stats','journal','method','sources']) {
        await page.locator(`[data-view="${view}"]`).click();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false,`Débordement ${width}px : ${view}`);
      }
    }
    await page.locator('[data-view="analysis"]').click();
    await page.locator('[data-tab="markets"]').click();
    assert.equal(await page.locator('#markets-body tr').count(),12);
    await page.locator('[data-market="dnb2"]').click();
    assert.equal(await page.locator('#market-select').inputValue(),'dnb2');
    await page.locator('#odds').fill('2.00');
    await page.locator('#save-pick').click();
    await page.locator('[data-view="journal"]').click();
    assert.equal(await page.locator('.journal-item').count(),1);
    await page.reload();
    await page.locator('#empty-state').waitFor();
    await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
    await page.locator('#mode').selectOption('demo');
    await page.locator('.prob-row').first().waitFor();
    assert.equal(await page.locator('#journal-count').innerText(),'1');
    await page.locator('#capture-button').click();
    assert.equal(await page.locator('#score-label').innerText(),'3 – 2');
    assert.equal(await page.locator('#save-pick').isDisabled(),true);
    await page.locator('[data-category="2"]').click();
    assert.match(await page.locator('#stats-rows').innerText(),/2,38/);
    const fixture = JSON.parse(fs.readFileSync(path.join(root,'matchlab/data/demo.json'))).fixtures[0];
    fixture.id='12345';fixture.simulated=false;
    fixture.date=new Date(Date.now()+86400000).toISOString();
    fixture.stats={possession:[50,50]};
    const data={schemaVersion:1,mode:'live',source:'TEST MOCK',updatedAt:new Date().toISOString(),fixtures:[fixture]};
    await page.route('**/api/fixtures?**',r=>r.fulfill({json:data}));
    await page.route('**/api/analysis?**',r=>r.fulfill({json:data}));
    await page.locator('[data-tab="overview"]').click();
    await page.locator('#mode').selectOption('live');
    await page.waitForFunction(()=>document.querySelector('#source-pill').innerText.includes('API-Football'));
    await page.locator('.prob-row').first().waitFor();
    assert.equal(await page.locator('#hero-status').innerText(),'AVANT-MATCH');
    assert.equal(await page.locator('#demo-notice').isVisible(),false);
    fixture.status='FT';fixture.score=[3,2];
    await page.locator('#refresh').click();
    await page.locator('#recommendation h2').filter({hasText:'Pas de pari.'}).waitFor();
    await page.locator('#mode').selectOption('demo');
    await page.locator('.prob-row').first().waitFor();
    // L'erreur réseau ne doit jamais convertir une simulation en données réelles.
    await page.route('**/api/fixtures?**',r=>r.fulfill({status:503,json:{error:'Source non configurée (test).'}}));
    await page.locator('#mode').selectOption('live');
    await page.waitForFunction(()=>document.querySelector('#mode').value==='demo');
    assert.match(await page.locator('#source-pill').innerText(),/démonstration/);
    // Le mode gratuit lit un seul fichier statique, pas les routes API-Football.
    let apiCalls=0;
    page.on('request',r=>{if(r.url().includes('/api/'))apiCalls++;});
    const tomorrow=new Date(Date.now()+86400000).toISOString();
    const nextDay=new Date(Date.now()+2*86400000).toISOString();
    const freeFixture={...fixture,id:'oldb-9876',status:'NS',score:[null,null],leagueId:'78',league:'Bundesliga',
      sourceId:'openligadb',source:'OpenLigaDB',date:tomorrow,collectedAt:new Date().toISOString(),stats:{},dataIssues:[]};
    const free={schemaVersion:1,mode:'free',status:'ready',fixtures:[freeFixture,{...freeFixture,id:'oldb-9877',date:nextDay}],
      leagues:[{id:'78',name:'Bundesliga',sourceId:'openligadb',collectedAt:freeFixture.collectedAt,status:'ready'}]};
    await page.route('**/data/free.json',r=>r.fulfill({json:free}));
    await page.locator('#league').selectOption('all');
    await page.locator('#mode').selectOption('free');
    await page.waitForFunction(()=>document.querySelector('#source-pill').innerText.includes('réelles gratuites')&&!document.querySelector('#refresh').disabled);
    await page.locator('.prob-row').first().waitFor();
    assert.equal(await page.locator('#date').inputValue(),tomorrow.slice(0,10));
    assert.equal(await page.locator('.fixture-card').count(),1);
    assert.equal(await page.locator('#demo-notice').isVisible(),false);
    assert.match(await page.locator('#hero-quality').innerText(),/OpenLigaDB/);
    await page.locator('[data-tab="stats"]').click();
    assert.match(await page.locator('#stats-rows').innerText(),/N\/D/);
    await page.locator('[data-tab="overview"]').click();
    for(const width of [320,390,768,1024,1440]){
      await page.setViewportSize({width,height:900});
      for(const view of ['analysis','sources']){
        await page.locator(`[data-view="${view}"]`).click();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`Gratuit : débordement ${width}px : ${view}`);
      }
    }
    await page.locator('[data-view="analysis"]').click();
    const realAxe=await new AxeBuilder({page}).analyze();
    assert.deepEqual(realAxe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),[]);
    await page.locator('#date').fill(nextDay.slice(0,10));
    await page.locator('.fixture-card[data-fixture="oldb-9877"]').waitFor();
    await page.locator('#league').selectOption('61');
    await page.locator('#empty-state').waitFor();
    await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
    assert.equal(await page.locator('#match-content').isVisible(),false);
    await page.locator('#league').selectOption('all');
    await page.locator('.prob-row').first().waitFor();
    free.fixtures.forEach(f=>f.collectedAt=new Date(Date.now()-49*3600000).toISOString());
    free.leagues[0].collectedAt=free.fixtures[0].collectedAt;
    await page.locator('#refresh').click();
    await page.locator('#recommendation h2').filter({hasText:'Pas de pari.'}).waitFor();
    assert.match(await page.locator('#free-status-title').innerText(),/périmées/);
    assert.equal(await page.locator('#save-pick').isDisabled(),true);
    await page.route('**/data/free.json',r=>r.fulfill({status:503,json:{error:'Panne test'}}));
    await page.locator('#refresh').click();
    await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
    assert.equal(await page.locator('#mode').inputValue(),'free');
    assert.equal(await page.locator('#demo-notice').isVisible(),false);
    assert.equal(apiCalls,0);
    // Import personnel : fichiers synthétiques, aucune publication ni requête réseau.
    await page.locator('#import-shortcut').click();
    await page.locator('#local-import-panel').waitFor();
    await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
    const localRequests=[];
    const record=r=>localRequests.push(r.url());
    page.on('request',record);
    const csvHeader='Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,FTR,HxG,AxG,HS,AS,HST,AST,HC,AC,HF,AF,HY,AY,HR,AR';
    const localCSV=div=>csvHeader+'\n'+Array.from({length:8},(_,i)=>{
      const date=new Date(Date.now()-(i+1)*86400000).toISOString().slice(0,10).split('-').reverse().join('/');
      return `${div},${date},Test A,Test B,2,1,H,1.8,0.9,12,8,5,3,6,2,10,11,1,2,0,0`;
    }).join('\n');
    const localDivisions={F1:'61',E0:'39',SP1:'140',I1:'135',D1:'78',P1:'94',N1:'88'};
    await page.locator('#local-files').setInputFiles(Object.keys(localDivisions).map(div=>({name:div+'.csv',mimeType:'text/csv',buffer:Buffer.from(localCSV(div))})));
    await page.waitForFunction(()=>document.querySelector('#local-status').innerText.includes('56 matchs distincts'));
    await page.locator('#local-fixture-form').waitFor();
    assert.equal(await page.locator('#local-league option').count(),7);
    assert.equal(await page.locator('#hero-status').innerText(),'MATCH TERMINÉ');
    assert.equal(await page.locator('#save-pick').isDisabled(),true);
    await page.locator('#local-fixture-form button[type="submit"]').click();
    await page.locator('#recommendation h2').filter({hasText:'Pas de pari.'}).waitFor();
    assert.match(await page.locator('#recommendation').innerText(),/Confirmez/);
    await page.locator('#local-complete').check();
    await page.locator('#local-fixture-form button[type="submit"]').click();
    await page.locator('.prob-row').first().waitFor();
    assert.match(await page.locator('#hero-quality').innerText(),/CSV personnel/);
    await page.locator('[data-tab="stats"]').click();
    await page.locator('[data-category="2"]').click();
    assert.match(await page.locator('#stats-rows').innerText(),/1,8/);
    assert.match(await page.locator('#stats-rows').innerText(),/n = 8/);
    for(const width of [320,390,768,1024,1440]){
      await page.setViewportSize({width,height:900});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`CSV : débordement ${width}px`);
    }
    const localAxe=await new AxeBuilder({page}).analyze();
    assert.deepEqual(localAxe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),[]);
    for(const leagueId of Object.values(localDivisions)){
      await page.locator('#local-league').selectOption(leagueId);
      assert.equal(await page.locator('#local-complete').isChecked(),false);
      assert.equal(await page.locator('#local-home option').count(),2);
      await page.locator('#local-complete').check();
      await page.locator('#local-fixture-form button[type="submit"]').click();
      await page.locator('.prob-row').first().waitFor();
      assert.equal(await page.locator('#league').inputValue(),leagueId);
      assert.equal(await page.locator('.fixture-card').count(),1);
      await page.locator('[data-tab="markets"]').click();
      assert.equal(await page.locator('#markets-body tr').count(),12);
    }
    // Le huitième fichier est refusé sans supprimer les sept imports valides.
    await page.locator('#local-files').setInputFiles(Array.from({length:8},(_,i)=>({name:`extra-${i}.csv`,mimeType:'text/csv',buffer:Buffer.from(localCSV('F1'))})));
    await page.waitForFunction(()=>document.querySelector('#local-status').innerText.includes('Import refusé'));
    assert.equal(await page.locator('#local-league option').count(),7);
    // Un échec d’import est atomique et conserve l’ancien jeu de données.
    await page.locator('#local-files').setInputFiles({name:'invalid.csv',mimeType:'text/csv',buffer:Buffer.from('invalid')});
    await page.waitForFunction(()=>document.querySelector('#local-status').innerText.includes('Import refusé'));
    assert.equal(await page.locator('#mode').inputValue(),'local');
    await page.locator('#clear-local').click();
    await page.waitForFunction(()=>document.querySelector('#local-status').innerText.includes('retirés'));
    assert.equal(await page.locator('#match-content').isVisible(),false);
    assert.equal(await page.locator('#local-fixture-form').isVisible(),false);
    page.off('request',record);
    assert.deepEqual(localRequests,[]);
    // Les ligues CSV seules ne sont pas proposées comme sources automatiques.
    await page.locator('#mode').selectOption('local');
    await page.locator('#league').selectOption('94');
    await page.route('**/data/free.json',r=>r.fulfill({json:unavailable}));
    await page.locator('#mode').selectOption('free');
    await page.waitForFunction(()=>document.querySelector('#source-pill').innerText.includes('réelles gratuites')&&!document.querySelector('#refresh').disabled);
    assert.equal(await page.locator('#league').inputValue(),'all');
    assert.equal(await page.locator('#league option[value="94"]').isDisabled(),true);
    assert.equal(await page.locator('#league option[value="88"]').isDisabled(),true);
    await page.reload();
    await page.locator('#empty-state').waitFor();
    assert.equal(await page.locator('#mode').inputValue(),'free');
    assert.match(await page.locator('#local-status').innerText(),/Aucun fichier/);
    assert.deepEqual(errors,[]);
    console.log('OK : accessibilité initiale, 5 formats, navigation, 12 marchés, journal persistant, captures, API simulée, données gratuites statiques, filtres, N/D, panne, abstention et import CSV privé sans réseau.');
  } finally {
    if (browser) await browser.close();
    if (server) server.kill();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
