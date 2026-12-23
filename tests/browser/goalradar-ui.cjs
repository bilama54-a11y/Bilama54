/* Smoke test navigateur de la PWA /goalradar/ (sans fournisseur externe).
   Lance un serveur statique local, ouvre Chromium portable et vérifie que
   l'interface s'initialise : signaux OVER/UNDER, onglets, filtres, journal,
   ligues et affiches — sans erreur JS. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const PORT = 8123;
const BASE = `http://127.0.0.1:${PORT}/goalradar/index.html`;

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
      // les 404 des URL de repli sont attendus (chaîne DATA_URLS + favicon)
      if (m.type() === 'error' && !m.text().includes('Failed to load resource')) {
        errors.push('console: ' + m.text());
      }
    });
    page.on('response', r => { if (r.status() === 404) notFound.push(new URL(r.url()).pathname); });

    await page.goto(BASE, { waitUntil: 'networkidle' });

    // --- données chargées (JSON réel via ../data/) ---
    await page.waitForFunction(
      () => (document.querySelector('#dataStatus')?.textContent || '').includes('championnats'),
      null, { timeout: 15000 });
    const status = await page.locator('#dataStatus').textContent();
    assert.match(status, /20 championnats/);
    assert.match(status, /\d{3} clubs/);

    // --- onglet Signaux : cartes avec verdicts ---
    await page.waitForSelector('#signalsList .card.signal');
    const nSignals = await page.locator('#signalsList .card.signal').count();
    assert.ok(nSignals >= 1, `signaux affichés : ${nSignals}`);
    const summary = await page.locator('#signalsSummary').textContent();
    assert.match(summary, /OVER \d+/);
    assert.match(summary, /UNDER \d+/);

    // filtre OVER uniquement → uniquement des chips OVER
    await page.selectOption('#signalFilter', 'OVER15');
    const chips = await page.locator('#signalsList .chip').allTextContents();
    assert.ok(chips.length >= 0);
    for (const c of chips) assert.match(c, /OVER 1,5/);
    await page.selectOption('#signalFilter', 'all');

    // --- journal : ajout puis suppression ---
    const before = await page.locator('#signalsList [data-journal]').first().getAttribute('data-journal');
    await page.locator('#signalsList [data-journal]').first().click();
    await page.click('.tab[data-tab="journal"]');
    await page.waitForSelector('#journalList .card');
    assert.equal(await page.locator('#journalList .card').count(), 1);
    await page.locator('#journalList [data-del]').first().click();
    assert.equal(await page.locator('#journalList .card').count(), 0);

    // --- onglet Matchs ---
    await page.click('.tab[data-tab="matchs"]');
    await page.waitForSelector('#fixturesList .card.fixture');
    const nFix = await page.locator('#fixturesList .card.fixture').count();
    assert.ok(nFix >= 1, `affiches affichées : ${nFix}`);

    // --- onglet Ligues : 20 cartes ---
    await page.click('.tab[data-tab="ligues"]');
    await page.waitForSelector('#leaguesList .card');
    assert.equal(await page.locator('#leaguesList .card').count(), 20);

    // --- onglet Install : règles visibles ---
    await page.click('.tab[data-tab="install"]');
    const rules = await page.locator('#tab-install .rules').textContent();
    assert.match(rules, /OVER 1,5/);
    assert.match(rules, /UNDER 1,5/);
    assert.match(rules, /1,6/);
    assert.match(rules, /1,3/);

    // --- aucun débordement horizontal sur mobile ---
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(overflow, false, 'débordement horizontal');

    // seuls les 404 attendus : 1re URL de données (repli ../data/) et favicon
    for (const p of notFound) {
      assert.ok(p === '/goalradar/data/goalradar-europe.json' || p === '/favicon.ico',
        `404 inattendu : ${p}`);
    }
    assert.deepEqual(errors, [], `erreurs JS : ${errors.join(' | ')}`);
    console.log(`OK — GoalRadar UI : ${nSignals} signaux, ${nFix} affiches, 20 ligues, 0 erreur JS`);
    console.log(`   (journal testé avec l'affiche : ${before})`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.kill('SIGTERM');
  }
}

main().then(() => process.exit(0)).catch(e => { console.error('ÉCHEC :', e); process.exit(1); });
