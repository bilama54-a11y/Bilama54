/* Vérifications navigateur de DominaRadar (/domination/) :
   - filtre par championnat dans « Ma confrontation » ;
   - onglet Capture : OCR réel sur une capture sombre type FotMob, correction
     possible, verdict calculé ;
   - aucune erreur JavaScript.

   L'image de test est fabriquée par le navigateur lui-même (page HTML rendue
   puis capturée) : aucun fichier binaire n'est versionné. */
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const {spawn} = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const PORT = Number(process.env.DOMINATION_PORT || 8127);
const BASE = `http://127.0.0.1:${PORT}/domination/index.html`;

/* Reproduction fidèle d'une liste de confrontations FotMob en thème sombre :
   dates, intitulés de compétition, logos et notes de match. */
const CAPTURE_HTML = `<html><body style="margin:0;font-family:-apple-system,Roboto,Arial;background:#0f1115;color:#f2f4f8">
  <div style="padding:18px 14px">
    <div style="font-size:22px;font-weight:700;margin-bottom:14px">Équipe vs équipe</div>
    <div style="font-size:15px;color:#8b93a1;margin-bottom:10px">Matchs précédents (11)</div>
    ${[
      ['sam. 22 nov. 2025', 'NATIONAL LEAGUE', 'AFC Fylde', '3 - 0', 'Gateshead FC'],
      ['sam. 15 févr. 2025', 'NATIONAL LEAGUE NORTH', 'Gateshead FC', '0 - 2', 'AFC Fylde'],
      ['sam. 5 oct. 2024', 'NATIONAL LEAGUE', 'AFC Fylde', '1 - 1', 'Gateshead FC'],
      ['mar. 20 août 2024', 'NATIONAL LEAGUE', 'Gateshead FC', '0 - 4', 'AFC Fylde'],
      ['sam. 12 mars 2022', 'NATIONAL LEAGUE NORTH', 'Gateshead FC', '0 - 3', 'AFC Fylde']
    ].map(([date, competition, home, score, away]) => `
      <div style="padding:10px 0;border-bottom:1px solid #232833">
        <div style="font-size:13px;color:#98a0ae">${date}</div>
        <div style="font-size:11px;color:#7c8598;letter-spacing:.5px;margin:2px 0 4px">${competition}</div>
        <div style="display:flex;align-items:center;gap:8px;font-size:16px">
          <span style="width:22px;height:22px;border-radius:50%;background:#2a3242"></span>
          <span style="flex:1">${home}</span>
          <span style="font-weight:700">${score}</span>
          <span style="flex:1;text-align:right">${away}</span>
          <span style="width:22px;height:22px;border-radius:50%;background:#2a3242"></span>
        </div>
      </div>`).join('')}
  </div></body></html>`;

async function main() {
  let server, browser;
  try {
    server = spawn('python3', ['-u', '-m', 'http.server', String(PORT), '--bind', '127.0.0.1'],
      {cwd: root, stdio: ['ignore', 'pipe', 'pipe']});
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('démarrage serveur trop long')), 15000);
      server.stdout.on('data', chunk => {
        if (chunk.toString().includes('Serving')) { clearTimeout(timer); resolve(); }
      });
      server.once('error', reject);
      server.once('exit', code => { clearTimeout(timer); reject(new Error(`serveur arrêté : ${code}`)); });
    });

    const portable = process.env.DOMINATION_PORTABLE_CHROMIUM === '1' ? await require('./portable.cjs')() : {};
    browser = await chromium.launch({headless: true, ...portable});
    const context = await browser.newContext({viewport: {width: 420, height: 900}});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(BASE);
    await page.locator('.tab[data-tab="duel"]').click();

    /* 1. « Ma confrontation » : le championnat filtre les équipes. */
    assert.equal(await page.locator('#duelHome').count(), 0, 'sélecteurs masqués avant le championnat');
    await page.selectOption('#duelLeague', 'eng.5');
    const teams = await page.$$eval('#duelHome option', nodes => nodes.map(node => node.textContent.trim()).filter(Boolean));
    assert.ok(teams.length > 10, `équipes proposées : ${teams.length}`);
    assert.ok(teams.some(name => /Fylde/i.test(name)), 'Fylde proposé');
    assert.ok(!teams.some(name => /Real Madrid/i.test(name)), 'aucune équipe d’un autre championnat');
    await page.selectOption('#duelHome', 'eng.5|fylde');
    await page.selectOption('#duelAway', 'eng.5|gateshead');
    await page.locator('[data-act="duel-run"]').click();
    const duelText = (await page.locator('#view').innerText()).replace(/\s+/g, ' ');
    assert.match(duelText, /(conforme|partiel|conflit|données insuffisantes)/i, 'verdict de confrontation');

    /* 2. Onglet Capture : image fabriquée ici, OCR réel. */
    const shot = path.join(os.tmpdir(), 'domination-capture-test.png');
    const maker = await context.newPage();
    await maker.setViewportSize({width: 412, height: 780});
    await maker.setContent(CAPTURE_HTML);
    await maker.screenshot({path: shot, fullPage: true});
    await maker.close();

    await page.locator('.tab[data-tab="capture"]').click();
    await page.setInputFiles('#captureFile', shot);
    await page.waitForFunction(
      () => /Texte lu sur l’image|Aucun score|Lecture impossible/.test(document.querySelector('#view').textContent),
      {timeout: 180000}
    );
    const rows = await page.locator('[data-cap="row"][data-field="homeName"]').count();
    assert.ok(rows >= 4, `lignes lues : ${rows}`);
    const home = await page.locator('#cap-home').inputValue();
    const away = await page.locator('#cap-away').inputValue();
    assert.match(home, /Fylde|Gateshead/i, `équipe à domicile : ${home}`);
    assert.match(away, /Fylde|Gateshead/i, `équipe à l’extérieur : ${away}`);
    assert.match(await page.locator('[data-cap="pts-home"]').inputValue(), /^\d+$/, 'points repris de l’instantané');

    await page.locator('[data-act="capture-run"]').click();
    const verdict = (await page.locator('#captureResult').innerText()).replace(/\s+/g, ' ');
    assert.match(verdict, /(conforme|partiel|conflit|données insuffisantes)/i, 'verdict de capture');
    assert.match(verdict, /face-à-face/i, 'détail du face-à-face');

    /* 3. Saisie manuelle : l'onglet reste utilisable sans OCR. */
    await page.locator('[data-act="capture-reset"]').click();
    await page.locator('[data-act="capture-manual"]').click();
    assert.equal(await page.locator('[data-cap="row"][data-field="homeName"]').count(), 1, 'ligne manuelle');
    assert.equal(await page.locator('.rawtext').count(), 0, 'texte brut effacé');

    assert.deepEqual(errors, [], 'aucune erreur JavaScript');
    console.log('OK : DominaRadar — filtre par championnat, OCR réel sur capture sombre, '
      + 'correction, saisie manuelle et verdict, sans erreur JS.');
  } finally {
    if (browser) await browser.close();
    if (server) server.kill();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
