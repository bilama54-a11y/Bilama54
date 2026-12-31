/* Smoke test navigateur de la PWA /goalduel/ (analyseur manuel A vs B).
   Serveur statique local + Chromium portable : vérifie l'onglet Analyse
   (championnat → équipes → bouton Analyser → verdict), les autres onglets
   et l'absence d'erreur JS. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const PORT = 8124;
const BASE = `http://127.0.0.1:${PORT}/goalduel/index.html`;

async function main() {
  let server, browser;
  try {
    server = spawn('python3', ['-u', '-m', 'http.server', String(PORT), '--bind', '127.0.0.1'],
      { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('démarrage serveur trop long')), 10000);
      server.stdout.on('data', d => { if (d.toString().includes('Serving')) { clearTimeout(timer); resolve(); } });
      server.once('error', reject);
      server.once('exit', c => { clearTimeout(timer); reject(new Error(`serveur arrêté : ${c}`)); });
    });

    const portable = require('./portable.cjs');
    browser = await chromium.launch({ headless: true, ...(await portable()) });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    const notFound = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => {
      if (m.type() === 'error' && !m.text().includes('Failed to load resource')) {
        errors.push('console: ' + m.text());
      }
    });
    page.on('response', r => { if (r.status() === 404) notFound.push(new URL(r.url()).pathname); });

    await page.goto(BASE, { waitUntil: 'networkidle' });

    // --- données chargées + onglet Analyse par défaut ---
    await page.waitForFunction(
      () => (document.querySelector('#dataStatus')?.textContent || '').includes('championnats'),
      null, { timeout: 15000 });
    assert.match(await page.locator('#dataStatus').textContent(), /20 championnats/);
    assert.equal(await page.locator('#tab-analyse').isVisible(), true, 'onglet Analyse actif par défaut');
    assert.equal(await page.locator('#anBtn').isDisabled(), true, 'bouton désavanté avant choix');

    // --- analyseur : championnat → équipes → Analyser ---
    await page.selectOption('#anLeague', 'por.1');
    await page.waitForFunction(() => !document.querySelector('#anBtn').disabled);
    const homeOpts = await page.locator('#anHome option').count();
    const awayOpts = await page.locator('#anAway option').count();
    assert.ok(homeOpts >= 10 && awayOpts >= 10, `équipes du championnat : ${homeOpts}/${awayOpts}`);
    await page.click('#anBtn');
    await page.waitForSelector('#anResult .card.signal');
    const chip1 = await page.locator('#anResult .chip').first().textContent();
    assert.match(chip1, /OVER 1,5|UNDER 1,5|NO BET/);
    const conds = await page.locator('#anResult .conds').textContent();
    assert.match(conds, /marque|encaisse/);

    // changer d'équipe → résultat recalculé au prochain clic
    const awayValues = await page.locator('#anAway option').evaluateAll(opts => opts.map(o => o.value));
    await page.selectOption('#anAway', awayValues[awayValues.length - 1]);
    assert.equal(await page.locator('#anResult .card').count(), 0, 'résultat vidé au changement');
    await page.click('#anBtn');
    await page.waitForSelector('#anResult .card.signal');

    // --- autres onglets ---
    await page.click('.tab[data-tab="signaux"]');
    await page.waitForSelector('#signalsList .card.signal');
    assert.ok(await page.locator('#signalsList .card.signal').count() >= 1);
    await page.click('.tab[data-tab="matchs"]');
    await page.waitForSelector('#fixturesList .card.fixture');
    assert.ok(await page.locator('#fixturesList .card.fixture').count() >= 1);
    await page.click('.tab[data-tab="ligues"]');
    await page.waitForSelector('#leaguesList .card');
    assert.equal(await page.locator('#leaguesList .card').count(), 20);
    await page.click('.tab[data-tab="install"]');
    const rules = await page.locator('#tab-install .rules').textContent();
    assert.match(rules, /OVER 1,5/);
    assert.match(rules, /≤ 1,3/);

    // --- pas de débordement horizontal ---
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(overflow, false, 'débordement horizontal');

    for (const p of notFound) {
      assert.ok(p === '/goalduel/data/goalradar-europe.json' || p === '/favicon.ico',
        `404 inattendu : ${p}`);
    }
    assert.deepEqual(errors, [], `erreurs JS : ${errors.join(' | ')}`);
    console.log('OK — GoalDuel UI : analyseur A/B fonctionnel, 20 ligues, 0 erreur JS');
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.kill('SIGTERM');
  }
}

main().then(() => process.exit(0)).catch(e => { console.error('ÉCHEC :', e); process.exit(1); });
