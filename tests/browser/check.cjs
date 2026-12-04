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
    await page.goto(base);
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
    assert.deepEqual(errors,[]);
    console.log('OK : accessibilité initiale, 5 formats, navigation, 12 marchés, journal persistant, captures, API simulée et abstention.');
  } finally {
    if (browser) await browser.close();
    if (server) server.kill();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
