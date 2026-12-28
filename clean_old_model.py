from pathlib import Path

p = Path('top10-classic-equilibre/index.html')
s = p.read_text(encoding='utf-8')

def rep(old, new, want=1):
    global s
    c = s.count(old)
    assert c == want, (repr(old[:120]), c, want)
    s = s.replace(old, new)

def between(start_marker, end_marker, replacement):
    global s
    a = s.index(start_marker)
    b = s.index(end_marker, a)
    s = s[:a] + replacement + s[b:]

# 1. Head / titre
rep('<title>Top 10 Cages Ancien + Équilibre — Règles CS & Forme (comparaison)</title>',
    '<title>Top 10 Europe — Règles CS & Forme (R1–R4)</title>')
rep("Version comparative « Cages Ancien + Equilibre » : regle d'avant audit + nouvelles regles CS/projection (Under 3.5 / Over 1.5) et forme/CS (1X / X2). Memes donnees que l'app corrigee.",
    "Top 10 Europe : 4 regles simples sur cleansheets, projection de buts et forme -> Under 3.5 / Over 1.5 et 1X / X2. Sans modeles anciens.")

# 2. CSS : retirer les styles de l'ancien modele
between('  /* identité « modèle ancien » : bordeaux/or + bandeau de comparaison */\n',
        '  *{box-sizing:border-box;margin:0;padding:0}',
        '  /* identité bordeaux/or — règles R1–R4 uniquement */\n'
        '  .chip.alt{background:#3a2410;border-color:#b45309;color:#fde68a}\n'
        '  .v-blue{background:#3a2410;border-color:#b45309;color:#fde68a}\n'
        '  .v-red{background:#2a0f14;border-color:#9f1239;color:#fecdd3}\n')
for block in [
    '  .seg{display:flex;background:#0b1a2c;border:1px solid var(--line);border-radius:11px;padding:3px;gap:3px;margin-top:10px}\n',
    '  .seg button{flex:1;padding:7px 4px;border-radius:8px;font-weight:700;font-size:12.5px;color:var(--mut)}\n',
    '  .seg button.on{background:#173e63;color:#e0f2fe}\n',
    '  .avgrow{display:flex;align-items:center;justify-content:space-between;padding:8px 4px;border-bottom:1px solid #1b2d44;gap:8px}\n',
    '  .avgrow:last-child{border-bottom:none}\n',
    '  .avgrow .nm{font-weight:700;font-size:13.5px;display:flex;gap:6px;align-items:center}\n',
    '  .avgrow .dt{color:var(--mut);font-size:11.5px}\n',
    '  .avgrow .val{font-weight:900;font-size:15px;color:#bfe4f5;white-space:nowrap;font-variant-numeric:tabular-nums}\n',
    '  .gauge{margin-top:14px}\n',
    '  .gauge-bar{position:relative;height:12px;background:#0b1a2c;border:1px solid var(--line);border-radius:999px}\n',
    '  .gauge-bar i{position:absolute;top:-5px;width:4px;height:22px;background:#fbbf24;border-radius:2px;left:50%;transition:left .3s}\n',
    '  .gauge-scale{display:flex;justify-content:space-between;color:var(--mut);font-size:10.5px;margin-top:4px}\n',
    '  .warnbox{background:#3a2c10;border:1px solid #92700c;color:#fde68a;border-radius:11px;padding:9px 12px;font-size:12.5px;margin-top:10px;display:none}\n',
    '  .warnbox.show{display:block}\n',
]:
    rep(block, '')

# 3. Header + bandeau + intro
between('  <header class="top">\n', '  <!-- ================= CLUBS ================= -->',
'''  <header class="top">
    <span class="pill">⚡ R1–R4</span>
    <h1>Règles CS &amp; Forme <small>Top 10 Europe · 4 signaux</small></h1>
    <button class="btn" id="syncBtn" style="padding:6px 10px">Sync</button>
    <span class="net" id="netUi"><i></i><b id="netTxt">—</b></span>
  </header>

  <p class="sub" style="padding:4px 4px 2px">
  <b>🥅 R1 / R2</b> : CS bruts + projection → Under 3.5 / Over 1.5 ·
  <b>⚡ R3 / R4</b> : forme &amp; écart CS → 1X / X2 · sinon <b>NO BET</b></p>

''')

# 4. Onglet Clubs : tableau épuré + règles seules
between('  <!-- ================= CLUBS ================= -->\n', '  <!-- ================= MATCHS ================= -->',
'''  <!-- ================= CLUBS ================= -->
  <section id="tab-clubs">
    <div class="card">
      <h2><span class="step">⭐</span>Top 10 UEFA — données utiles</h2>
      <p class="sub">CS (R1/R2/R4) · BM/m (R4) · Forme des 5 derniers matchs (R3)</p>
      <div class="field"><label>Championnat</label><select id="clubLeague"></select></div>
      <div class="tblwrap">
        <table>
          <thead>
            <tr><th>#</th><th>Club</th><th>J</th><th>CS</th><th>BM/m</th><th>Forme</th></tr>
          </thead>
          <tbody id="clubsBody"></tbody>
        </table>
      </div>
      <div class="legend">
        <span>Le rang = classement des coefficients UEFA (26/11/2026)</span>
      </div>
    </div>

    <details class="note">
      <summary>Les 4 règles (✦ = signal déclenché)</summary>
      <p><b>R1</b> : somme des cleansheets <b>bruts</b> de la saison <code>&gt; 12</code> et projection de buts <code>≤ 2,5</code> → <b>Under 3.5</b>.</p>
      <p><b>R2</b> : somme des cleansheets <b>bruts</b> <code>&lt; 7</code> et projection <code>≥ 3</code> → <b>Over 1.5</b>.</p>
      <p><b>R3</b> : une équipe a <code>2 défaites</code> de suite (<code>LL</code>) et l'adversaire <code>2 victoires</code> de suite (<code>WW</code>) → <b>1X / X2</b> pour l'équipe en victoires.</p>
      <p><b>R4</b> : écart de cleansheets <b>≥ 4</b> et l'équipe avec le plus de CS a un <b>BM/m &gt; de 0,5</b> à l'autre → <b>1X / X2</b> pour cette équipe.</p>
      <p>Aucune autre règle : si aucune condition n'est remplie, l'app affiche <b>NO BET</b>. R3 est prioritaire sur R4 si les deux se déclenchent. Modèles descriptifs, cotes saisies manuellement, aucune garantie de gain.</p>
    </details>
  </section>

''')

# 5. Onglet Matchs
between('  <!-- ================= MATCHS ================= -->\n', '  <!-- ================= ANALYSE ================= -->',
'''  <!-- ================= MATCHS ================= -->
  <section id="tab-fixtures" class="hidden">
    <div class="card">
      <h2><span class="step">📅</span>Prochains matchs — signaux R1–R4</h2>
      <p class="sub">✦ = règle déclenchée · seuls les signaux R1–R4 s'affichent · 16 championnats, 14 jours · 1 tap = analyse</p>
      <div class="field"><label>Championnat</label><select id="fxLeague"></select></div>
      <div id="fixturesList"></div>
    </div>
  </section>

''')

# 6. Onglet Analyse
between('  <!-- ================= ANALYSE ================= -->\n', '  <!-- ================= JOURNAL ================= -->',
'''  <!-- ================= ANALYSE ================= -->
  <section id="tab-analyse" class="hidden">
    <div class="card">
      <h2><span class="step">🥅⚡</span>Analyseur — règles R1–R4</h2>
      <p class="sub">Uniquement CS bruts, projection de buts, BM/m et forme</p>
      <div class="grid2" style="margin-top:10px">
        <div class="field"><label>Domicile (recevant)</label><select id="selDom"></select></div>
        <div class="field"><label>Extérieur (visiteur)</label><select id="selExt"></select></div>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn" id="swapBtn" style="flex:0 0 auto">⇄ Inverser</button>
        <button class="btn" id="resetBet" style="flex:0 0 auto">Réinitialiser</button>
      </div>
      <div class="cboxgrid" id="compBox"></div>
      <div class="verdict v-yellow" id="verdictBox">
        <div class="vlabel" id="verdictLabel">—</div>
        <div class="vadvice" id="verdictAdvice">—</div>
        <div class="vscore" id="verdictScore">—</div>
      </div>
      <div style="margin-top:12px" id="projBox"></div>

      <div class="verdict v-green" id="balBox" style="margin-top:12px">
        <div class="vlabel" id="balLabel">⚡ Forme / CS —</div>
        <div class="vadvice" id="balAdvice">—</div>
        <div class="vscore" id="balScore">—</div>
      </div>
      <div style="margin-top:10px" id="balMetrics"></div>

      <div class="betrow">
        <h3><span>🥅 Pari cages (R1 / R2)</span><span class="chip alt" id="cagesPick">—</span></h3>
        <div class="inline">
          <div class="field"><label>Cote</label><input id="inOdds" type="number" step="0.05" value="1.90" /></div>
          <div class="field"><label>Mise (€)</label><input id="inStake" type="number" step="1" value="10" /></div>
          <button class="btn primary" id="saveBet">＋</button>
        </div>
        <div class="metrics" id="betMetrics"></div>
      </div>
      <div class="betrow">
        <h3><span>⚡ Pari 1X / X2 (R3 / R4)</span><span class="chip eq" id="balPick">—</span></h3>
        <div class="inline">
          <div class="field"><label>Cote</label><input id="inDcOdds" type="number" step="0.05" value="1.45" /></div>
          <div class="field"><label>Mise (€)</label><input id="inDcStake" type="number" step="1" value="10" /></div>
          <button class="btn primary" id="saveDcBet">＋</button>
        </div>
        <div class="metrics" id="dcMetrics"></div>
      </div>
    </div>
  </section>

''')

# 7. Moteur : retirer les fonctions de l'ancien modèle et de μ
between('function leagueAvg(t) {\n', '/* Appariement recevant + visiteur',
'''function lineOf(t, mode) {
  if (!t) return null;
  const s = mode === 'home' ? t.home : mode === 'away' ? t.away : t;
  return (s && s.mp) ? s : null;
}

''')

between('/* Appariement recevant + visiteur', '/* Projection de buts',
'''/* Appariement recevant + visiteur (R1–R4 uniquement : aucun libellé d'ancien modèle). */
function pairInfo(domId, extId) {
  if (!hasData()) return null;
  const H = teamById(domId), A = teamById(extId);
  if (!H || !A || H.id === A.id) return null;
  const proj = goalsProjection(H, A);
  const csSum = (isFinite(Number(H.cs)) && isFinite(Number(A.cs))) ? Number(H.cs) + Number(A.cs) : null;
  const verdict = newCagesVerdict(H, A, proj);
  const formSignal = formCsSignal(H, A);
  const lam = proj != null && proj > 0 ? proj / 2 : null;
  const p = lam != null ? oneXtwo(lam, lam) : null;
  return { H, A, csSum, proj, verdict, formSignal, p };
}

''')

between('/* ----------------------- module ⚖️ Équilibre (issu d\'Orientation Europe) ----------------------- */',
        'function poissonPmf(lambda, max) {',
'''/* ----------------------- probabilités 1X / X2 (Poisson sur la projection) ----------------------- */
''')

between('function balanceInfo(H, A) {', '/* ----------------------- nouvelles règles', '')

between('/* ----------------------- nouvelles règles (CS totaux + forme) ----------------------- */',
        'function formTail(t) {',
'''/* ----------------------- les 4 règles (CS bruts + projection + forme) ----------------------- */
''')

rep("advice: `NOUVELLE RÈGLE R1 — somme CS ${csH}+${csA} = ${csSum} > 12 et projection ${fmt2(proj)} ≤ 2,5 → UNDER 3.5`",
    "advice: `R1 — somme CS ${csH}+${csA} = ${csSum} > 12 et projection ${fmt2(proj)} ≤ 2,5 → UNDER 3.5`")
rep("advice: `NOUVELLE RÈGLE R2 — somme CS ${csH}+${csA} = ${csSum} < 7 et projection ${fmt2(proj)} ≥ 3 → OVER 1.5`",
    "advice: `R2 — somme CS ${csH}+${csA} = ${csSum} < 7 et projection ${fmt2(proj)} ≥ 3 → OVER 1.5`")

# 8. Rendu : clubs, league card, fixtures, analyse, balance, metrics
between('/* ----------------------- rendu : moyennes championnats ----------------------- */',
        '/* ----------------------- verdict d\'une affiche ----------------------- */',
'''/* ----------------------- rendu : clubs ----------------------- */
function renderClubsTable() {
  const body = $('#clubsBody');
  if (!hasData()) { body.innerHTML = '<tr><td colspan="6" class="empty">Chargement… — touchez « Sync »</td></tr>'; return; }
  const rowHtml = t => '<tr>' +
    '<td><span class="pos">' + (t.rank != null ? t.rank : '·') + '</span></td>' +
    '<td><div class="club">' + (t.rank != null ? '<span class="star">⭐</span>' : '') + esc(t.name) +
      ' <span class="lgchip">' + esc((leagueOf(t) || {}).name || t.league) + '</span></div></td>' +
    '<td>' + t.mp + '</td>' +
    '<td><b>' + (t.cs == null ? '—' : t.cs) + '</b></td>' +
    '<td><b>' + (t.mp ? fmt2(t.gf / t.mp) : '—') + '</b></td>' +
    '<td>' + esc(t.form || '—') + '</td>' +
    '</tr>';
  if (state.clubLeague && (state.data.leagues || {})[state.clubLeague]) {
    const rows = state.data.teams.filter(t => t.league === state.clubLeague)
      .sort((a, b) => (b.cs / Math.max(1, b.mp)) - (a.cs / Math.max(1, a.mp)) || a.name.localeCompare(b.name, 'fr'));
    body.innerHTML = rows.length ? rows.map(rowHtml).join('')
      : '<tr><td colspan="6" class="empty">Aucune équipe pour ce championnat.</td></tr>';
    return;
  }
  const clubs = state.data.teams.filter(t => t.rank != null).sort((a, b) => a.rank - b.rank);
  body.innerHTML = clubs.length ? clubs.map(rowHtml).join('')
    : '<tr><td colspan="6" class="empty">Aucun club du top 10 dans cet instantané — synchronisez.</td></tr>';
}

''')

between('      const badge = !p ?', '      return \'<div class="fx" data-h="',
'''      const badge = !p || !p.verdict ? '<span class="chip mut">—</span>'
        : '<button class="chip alt" title="' + esc(p.verdict.advice) +
          '" data-h="' + esc(f.homeId) + '" data-a="' + esc(f.awayId) + '">' +
          (p.verdict.key === 'under' ? 'U3.5' : 'O1.5') + ' ✦</button>';
      const sig = (p && p.formSignal) ? p.formSignal : null;
      const balBadge = !sig ? '' :
        '<span class="chip eq" title="' + esc(sig.reason) + '">' + sig.pick + ' ✦</span>';
''')

between('function renderAnalysis() {', 'function clearBalance() {',
'''function renderAnalysis() {
  const p = pairInfo(state.dom, state.ext);
  if (!p) {
    $('#compBox').innerHTML = '<div class="cbox" style="grid-column:1/-1"><div class="lbl">En attente</div>' +
      '<div class="meta">Choisissez un recevant et un visiteur différents.</div></div>';
    $('#verdictBox').className = 'verdict v-yellow';
    $('#verdictLabel').textContent = 'NO BET';
    $('#verdictAdvice').textContent = 'Sélection incomplète';
    $('#verdictScore').textContent = '—';
    $('#projBox').innerHTML = '';
    $('#betMetrics').innerHTML = '';
    clearBalance();
    return;
  }
  const H = p.H, A = p.A;
  const bmH = H.mp ? H.gf / H.mp : null, bmA = A.mp ? A.gf / A.mp : null;
  $('#compBox').innerHTML =
    cboxHtml('CS · ' + esc(H.name), H.cs, 'cleansheets saison') +
    cboxHtml('CS · ' + esc(A.name), A.cs, 'cleansheets saison') +
    cboxHtml('Somme CS', p.csSum == null ? '—' : p.csSum, 'R1 > 12 · R2 < 7') +
    cboxHtml('Projection buts', fmt2(p.proj), 'R1 ≤ 2,5 · R2 ≥ 3');

  $('#verdictBox').className = 'verdict ' + (p.verdict ? p.verdict.cls : 'v-yellow');
  $('#verdictLabel').textContent = p.verdict ? p.verdict.label : 'NO BET — R1 / R2';
  $('#verdictAdvice').textContent = p.verdict ? p.verdict.advice
    : 'Aucune condition R1 (CS > 12 & projection ≤ 2,5) ni R2 (CS < 7 & projection ≥ 3) remplie.';
  $('#verdictScore').textContent = p.csSum == null ? '—' : String(p.csSum);

  $('#projBox').innerHTML =
    '<div class="kv"><span>Somme CS (brut)</span><b>' + (p.csSum == null ? '—' : p.csSum) + '</b></div>' +
    '<div class="kv"><span>Projection de buts</span><b>' + fmt2(p.proj) + '</b></div>' +
    '<div class="kv"><span>BM/m ' + esc(H.name) + ' · ' + esc(A.name) + '</span><b>' +
      fmt2(bmH) + ' · ' + fmt2(bmA) + '</b></div>' +
    '<div class="kv"><span>Forme (5 derniers)</span><b>' + esc(H.form || '—') + ' · ' + esc(A.form || '—') + '</b></div>' +
    (p.formSignal ? '<div class="kv"><span>Signal 1X / X2</span><b style="color:#fde68a">' +
      p.formSignal.rule + ' → ' + esc(p.formSignal.team.name) + ' ' + p.formSignal.pick + '</b></div>' : '');

  $('#cagesPick').textContent = p.verdict ? (p.verdict.key === 'under' ? 'U3.5' : 'O1.5') : 'NO BET';
  renderBetMetrics(p);
  renderBalanceSection(p);
}

''')

between('function clearBalance() {', 'function renderBetMetrics(p) {',
'''function clearBalance() {
  $('#balBox').className = 'verdict v-yellow';
  $('#balLabel').textContent = '⚡ Forme / CS —';
  $('#balAdvice').textContent = 'Sélection incomplète';
  $('#balScore').textContent = '—';
  $('#balMetrics').innerHTML = '';
  $('#dcMetrics').innerHTML = '';
  $('#balPick').textContent = '—';
}

function renderBalanceSection(p) {
  if (!p) { clearBalance(); return; }
  const H = p.H, A = p.A, sig = p.formSignal;
  const pick = sig ? sig.pick : null;
  const pPick = pick && p.p ? (pick === '1X' ? p.p.p1x : p.p.px2) : null;
  const fair = pPick ? 1 / pPick : null;

  $('#balBox').className = 'verdict ' + (pick ? 'v-green' : 'v-yellow');
  $('#balLabel').textContent = pick ? `⚡ ${sig.rule} · ${sig.team.name} — ${pick}` : '⚡ Forme / CS — NO BET';
  $('#balAdvice').textContent = pick
    ? `${sig.reason} · P(${pick}) ${fmtPct(pPick)} · cote juste ${fmt2(fair)}`
    : 'Aucun signal R3 (LL vs WW) ni R4 (écart CS ≥ 4 et BM/m > +0,5)';
  $('#balScore').textContent = pPick != null ? fmtPct(pPick) : '—';
  $('#balPick').textContent = pick || 'NO BET';

  $('#balMetrics').innerHTML =
    '<div class="kv"><span>CS ' + esc(H.name) + ' vs ' + esc(A.name) + '</span><b>' + H.cs + ' · ' + A.cs + '</b></div>' +
    '<div class="kv"><span>BM/m ' + esc(H.name) + ' vs ' + esc(A.name) + '</span><b>' +
      fmt2(H.mp ? H.gf / H.mp : null) + ' · ' + fmt2(A.mp ? A.gf / A.mp : null) + '</b></div>' +
    '<div class="kv"><span>Forme (5 derniers)</span><b>' + esc(H.form || '—') + ' · ' + esc(A.form || '—') + '</b></div>' +
    (sig ? '<div class="kv"><span>Signal déclenché</span><b style="color:#fde68a">' + sig.rule + ' · ' + esc(sig.reason) + '</b></div>' : '') +
    (p.p ? '<div class="kv"><span>1X · X2 (Poisson projection)</span><b>' +
      fmtPct(p.p.p1x) + ' · ' + fmtPct(p.p.px2) + '</b></div>' : '');

  const odds = state.dcOdds;
  const implied = odds > 0 ? 1 / odds : null;
  const edge = (pPick != null && odds > 1) ? pPick * odds - 1 : null;
  const k = kelly(pPick, odds, 0.25);
  $('#dcMetrics').innerHTML = pick ?
    '<div class="metric"><div class="k">P(' + pick + ') modèle / cote juste</div><div class="v">' +
      fmtPct(pPick) + ' <span class="fine">' + fmt2(fair) + '</span></div></div>' +
    '<div class="metric"><div class="k">P implicite (' + fmt2(odds) + ')</div><div class="v">' + fmtPct(implied) + '</div></div>' +
    '<div class="metric"><div class="k">Valeur (edge)</div><div class="v" style="color:' +
      (edge != null && edge > 0 ? '#7fe0a2' : '#ffb4b4') + '">' + fmtPct(edge) + '</div></div>' +
    '<div class="metric"><div class="k">Mise conseillée (Kelly ¼)</div><div class="v">' +
      (k != null ? nf2.format(k * state.dcStake) + ' € sur ' + fmt2(state.dcStake) + ' €' : '—') + '</div></div>'
    : '<div class="metric" style="grid-column:1/-1"><div class="k">Lecture</div><div class="v" style="font-size:12px">' +
      'Aucun signal 1X / X2 : ni R3 (2 défaites vs 2 victoires), ni R4 (écart CS ≥ 4 avec +0,5 BM/m).</div></div>';
}

''')

between('function renderBetMetrics(p) {', '/* ----------------------- journal ----------------------- */',
'''function renderBetMetrics(p) {
  const box = $('#betMetrics');
  if (!p || !p.verdict) {
    box.innerHTML = '<div class="metric" style="grid-column:1/-1"><div class="k">Lecture</div>' +
      '<div class="v" style="font-size:12px">Aucune règle R1 / R2 déclenchée : ' +
      'R1 = somme CS &gt; 12 &amp; projection ≤ 2,5 · R2 = somme CS &lt; 7 &amp; projection ≥ 3.</div></div>';
    return;
  }
  const line = p.verdict.key === 'over' ? 1.5 : 3.5;
  const over = p.verdict.key === 'over';
  const pOver = poissonOver(p.proj, line);
  const pSide = over ? pOver : (pOver != null ? 1 - pOver : null);
  const implied = state.odds > 0 ? 1 / state.odds : null;
  const edge = (pSide != null && state.odds > 1) ? (pSide * state.odds - 1) : null;
  const k = kelly(pSide, state.odds, 0.25);
  const diff = p.proj != null ? p.proj - line : null;

  box.innerHTML =
    '<div class="metric"><div class="k">Écart vs ligne ' + fmt2(line) + '</div><div class="v" style="color:' +
      (diff != null && diff >= 0 ? '#7fe0a2' : '#9cc4ff') + '">' + (diff != null ? (diff >= 0 ? '+' : '') + fmt2(diff) : '—') + '</div></div>' +
    '<div class="metric"><div class="k">P(' + (over ? 'OVER' : 'UNDER') + ' ' + fmt2(line) + ') modèle</div><div class="v">' +
      (pSide != null ? nf1.format(pSide * 100) + ' %' : '—') + '</div></div>' +
    '<div class="metric"><div class="k">P implicite (' + fmt2(state.odds) + ')</div><div class="v">' + fmtPct(implied) + '</div></div>' +
    '<div class="metric"><div class="k">Valeur (edge)</div><div class="v" style="color:' +
      (edge != null && edge > 0 ? '#7fe0a2' : '#ffb4b4') + '">' + fmtPct(edge) + '</div></div>' +
    '<div class="metric" style="grid-column:1/-1"><div class="k">Mise conseillée (Kelly ¼)</div><div class="v">' +
      (k != null ? nf2.format(k * state.stake) + ' € sur ' + fmt2(state.stake) + ' €' : '—') + '</div></div>' +
    '<div class="metric" style="grid-column:1/-1"><div class="k">Lecture</div><div style="font-size:12px;color:#b8c6d6;margin-top:2px">' +
      betReading(p, line) + '</div></div>';
}

function betReading(p, line) {
  const pOver = poissonOver(p.proj, line);
  const probs = pOver == null ? '' :
    ' Poisson : ' + nf1.format(pOver * 100) + ' % OVER / ' + nf1.format((1 - pOver) * 100) + ' % UNDER.';
  return p.verdict.rule + ' — somme CS ' + p.csSum + ', projection ' + fmt2(p.proj) + '.' + probs;
}

''')

# 9. Journal : detail épuré
between('    const isBal = b.strategie === \'Équilibre\';', '    return \'<div class="jb">\'',
'''    const isFs = b.strategie === 'Forme/CS';
    const detail = isFs
      ? '<span>P <b>' + fmtPct(b.prob) + '</b></span>'
      : '<span>CS <b>' + (b.csSum == null ? '—' : b.csSum) + '</b></span>' +
        '<span>Proj. <b>' + fmt2(b.projection) + '</b></span>';
''')
rep("(isBal ? '⚖️ Équilibre' : '🥅 Cages')", "(isFs ? '⚡ Forme/CS' : '🥅 Cages')")

# 10. saveBet / saveDcBet / export
between('function saveBet() {', '/* ----------------------- export ----------------------- */',
'''function saveBet() {
  const p = pairInfo(state.dom, state.ext);
  if (!p) { toast('Sélectionnez deux équipes différentes', true); return; }
  if (!p.verdict) { toast('NO BET — aucune règle R1 / R2 déclenchée', true); return; }
  const under = p.verdict.key === 'under';
  state.journal.push({
    id: 'b' + Date.now() + Math.random().toString(36).slice(2, 6),
    date: new Date().toISOString(),
    dom: p.H.name, ext: p.A.name,
    league: p.H.league, leagueName: (leagueOf(p.H) || {}).name || '',
    strategie: 'Cages',
    pick: under ? 'UNDER 3.5' : 'OVER 1.5',
    line: under ? 3.5 : 1.5,
    verdict: p.verdict.label + ' · ' + p.verdict.rule,
    csSum: p.csSum, projection: p.proj,
    odds: Number(state.odds), stake: Number(state.stake),
    result: 'pending'
  });
  saveJournal();
  renderJournal();
  toast('Pari 🥅 Cages enregistré ✓');
}

function saveDcBet() {
  const p = pairInfo(state.dom, state.ext);
  if (!p) { toast('Sélectionnez deux équipes différentes', true); return; }
  const sig = p.formSignal;
  if (!sig) { toast('NO BET — aucune règle R3 / R4 déclenchée', true); return; }
  const pPick = p.p ? (sig.pick === '1X' ? p.p.p1x : p.p.px2) : null;
  state.journal.push({
    id: 'b' + Date.now() + Math.random().toString(36).slice(2, 6),
    date: new Date().toISOString(),
    dom: p.H.name, ext: p.A.name,
    league: p.H.league, leagueName: (leagueOf(p.H) || {}).name || '',
    strategie: 'Forme/CS',
    pick: sig.pick,
    verdict: sig.team.name + ' — ' + sig.pick + ' · ' + sig.rule,
    prob: pPick,
    odds: Number(state.dcOdds), stake: Number(state.dcStake),
    result: 'pending'
  });
  saveJournal();
  renderJournal();
  toast('Pari ⚡ Forme/CS enregistré dans le Journal ✓');
}

''')

between('function exportCsv() {', 'function exportJson() {',
'''function exportCsv() {
  if (!state.journal.length) { toast('Journal vide', true); return; }
  const head = ['Date', 'Strategie', 'Domicile', 'Exterieur', 'Championnat', 'Pari', 'Ligne',
    'SommeCS', 'Projection', 'Prob', 'Cote', 'Mise', 'Resultat', 'Profit'];
  const resTxt = { g: 'Gagne', p: 'Perdu', x: 'Nul', pending: 'En cours' };
  const n = v => String(v == null ? '' : v).replace('.', ',');
  const rows = state.journal.map(b => [
    (b.date || '').slice(0, 19).replace('T', ' '), b.strategie || 'Cages', b.dom, b.ext, b.leagueName,
    b.pick, n(b.line), n(b.csSum), n(b.projection), n(b.prob), n(b.odds), n(b.stake),
    resTxt[b.result] || '', n(b.result === 'pending' ? '' : betProfit(b))
  ]);
  const csv = [head, ...rows]
    .map(r => r.map(c => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(';'))
    .join('\\r\\n');
  download('journal_paris_top10_cs_forme_2026-27.csv', '\\uFEFF' + csv, 'text/csv;charset=utf-8');
  toast('CSV exporté');
}
''')
rep("download('journal_paris_top10_classic_equilibre_2026-27.json'",
    "download('journal_paris_top10_cs_forme_2026-27.json'")

# 11. prefs / meta / setData / boot
rep("      cagesMode: state.cagesMode, tab: state.tab,\n", "      tab: state.tab,\n")
rep("  if (p.cagesMode === 'total' || p.cagesMode === 'home' || p.cagesMode === 'away') state.cagesMode = p.cagesMode;\n", "")
rep("  cagesMode: 'total',   // mode du tableau clubs : total | home | away\n", "")
rep("'Top 10 Europe · Cages Ancien + Équilibre · '", "'Top 10 Europe · Règles CS & Forme · '")
rep("  renderLeaguesCard();\n  renderClubsTable();\n  renderFixtures();\n  renderAnalysis();\n  refreshMeta(origin);",
    "  renderClubsTable();\n  renderFixtures();\n  renderAnalysis();\n  refreshMeta(origin);")
rep("  $$('#cagesMode button').forEach(b => b.classList.toggle('on', b.dataset.m === state.cagesMode));\n", "")
rep("  renderLeaguesCard();\n  renderClubsTable();\n  renderFixtures();\n  fillSelects();",
    "  renderClubsTable();\n  renderFixtures();\n  fillSelects();")
between("  $$('#cagesMode button').forEach(b => b.addEventListener('click', () => {\n",
        "  $('#selDom').addEventListener('change'", '')

p.write_text(s, encoding='utf-8')
print('clean_old_model.py OK —', len(s), 'chars')
