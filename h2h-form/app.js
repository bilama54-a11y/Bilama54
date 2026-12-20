(() => {
  'use strict';

  const DATA_URL = '../data/h2h-form.json';
  const STORAGE_CACHE = 'h2h_form_cached_data_v1';
  const STORAGE_JOURNAL = 'h2h_form_journal_v1';
  const STORAGE_WEIGHT = 'h2h_form_weight_v1';
  const AUTO_SYNC_MS = 15 * 60 * 1000; // 15 minutes

  let appData = null;
  let wH2h = loadWeight();

  const el = (id) => document.getElementById(id);

  function loadWeight() {
    const saved = parseFloat(localStorage.getItem(STORAGE_WEIGHT));
    if (!Number.isNaN(saved) && saved >= 0.5 && saved <= 0.85) return saved;
    return 0.65;
  }

  function saveWeight(v) {
    wH2h = v;
    localStorage.setItem(STORAGE_WEIGHT, String(v));
  }

  function updateNetworkPill() {
    const pill = el('netPill');
    const txt = el('netText');
    if (navigator.onLine) {
      pill.classList.add('online');
      pill.classList.remove('offline');
      txt.textContent = 'En ligne · Synchro auto';
    } else {
      pill.classList.add('offline');
      pill.classList.remove('online');
      txt.textContent = 'Hors ligne · Cache local';
    }
  }

  function computeWeightedModel(h2h, homeForm, awayForm, odds = null, weightH2h = wH2h) {
    const wForm = 1 - weightH2h;
    const alpha = 0.5;

    // 1. Base H2H (lissage de Laplace pour éviter les 0% ou 100% extrêmes)
    const n = Math.max(0, Number(h2h.total) || 0);
    const hw = Math.max(0, Number(h2h.homeWins) || 0);
    const d = Math.max(0, Number(h2h.draws) || 0);
    const aw = Math.max(0, Number(h2h.awayWins) || 0);
    const denom = n + 3 * alpha;
    const pH2h = {
      home: (hw + alpha) / denom,
      draw: (d + alpha) / denom,
      away: (aw + alpha) / denom,
    };

    // 2. Performance récente (forme 5 derniers matchs + léger avantage domicile)
    const hPpg = Number(homeForm.ppg) || 0;
    const aPpg = Number(awayForm.ppg) || 0;
    const hScore = Math.max(0.25, hPpg + 0.35); // bonus domicile
    const aScore = Math.max(0.25, aPpg);
    const balance = 1 - Math.min(1, Math.abs(hScore - aScore) / 3.0);
    const pDrawForm = 0.18 + 0.14 * balance;
    const rem = 1 - pDrawForm;
    const pForm = {
      home: rem * (hScore / (hScore + aScore)),
      draw: pDrawForm,
      away: rem * (aScore / (hScore + aScore)),
    };

    // 3. Pondération finale : H2H est la donnée de base
    const pFinal = {
      home: weightH2h * pH2h.home + wForm * pForm.home,
      draw: weightH2h * pH2h.draw + wForm * pForm.draw,
      away: weightH2h * pH2h.away + wForm * pForm.away,
    };
    const sumP = pFinal.home + pFinal.draw + pFinal.away;
    pFinal.home /= sumP;
    pFinal.draw /= sumP;
    pFinal.away /= sumP;

    // 4. Projection buts pondérée (H2H + Forme récente)
    const h2hGoals = Number(h2h.avgGoals) || 2.6;
    const formGoals =
      ((Number(homeForm.gfAvg) || 1.3) + (Number(awayForm.gaAvg) || 1.3) +
       (Number(awayForm.gfAvg) || 1.2) + (Number(homeForm.gaAvg) || 1.2)) / 2;
    const projGoals = weightH2h * h2hGoals + wForm * formGoals;
    const ouSignal = projGoals >= 2.65 ? 'Over 2.5' : projGoals <= 2.35 ? 'Under 2.5' : 'Neutre';

    // 5. Meilleure issue + Value éventuelle
    let pick = '1';
    let pickProb = pFinal.home;
    if (pFinal.draw > pickProb) { pick = 'X'; pickProb = pFinal.draw; }
    if (pFinal.away > pickProb) { pick = '2'; pickProb = pFinal.away; }

    let valueInfo = null;
    if (odds && odds.home && odds.draw && odds.away) {
      const candidates = [
        { label: '1', prob: pFinal.home, odd: Number(odds.home) },
        { label: 'X', prob: pFinal.draw, odd: Number(odds.draw) },
        { label: '2', prob: pFinal.away, odd: Number(odds.away) },
      ];
      candidates.forEach((c) => {
        c.edge = c.prob - 1 / c.odd;
        const b = c.odd - 1;
        c.kelly = b > 0 ? Math.max(0, (b * c.prob - (1 - c.prob)) / b) * 0.25 : 0;
      });
      candidates.sort((a, b) => b.edge - a.edge);
      if (candidates[0].edge > 0.03) valueInfo = candidates[0];
    }

    const confidence = n >= 8 ? 'Élevée' : n >= 5 ? 'Moyenne' : 'Faible';

    return { pH2h, pForm, pFinal, projGoals, ouSignal, pick, pickProb, valueInfo, confidence };
  }

  function pct(x) {
    return `${(x * 100).toFixed(1)}%`;
  }

  function renderFormBadges(seq) {
    return (seq || [])
      .map((s) => `<span class="f-badge f-${s}">${s === 'W' ? 'V' : s === 'D' ? 'N' : 'D'}</span>`)
      .join('');
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function renderMatches() {
    const grid = el('matchGrid');
    if (!appData || !appData.matches || !appData.matches.length) {
      grid.innerHTML = '<div class="empty-state">Aucun match disponible. Cliquez sur « Actualiser ».</div>';
      return;
    }

    const wPct = Math.round(wH2h * 100);
    const fPct = 100 - wPct;
    el('lastUpdate').textContent = `Dernière MAJ : ${formatDate(appData.updatedAt)}`;
    el('dataSource').textContent = `Source : ${appData.source || 'locale'}`;

    grid.innerHTML = appData.matches.map((m) => {
      const res = computeWeightedModel(m.h2h, m.homeForm, m.awayForm, m.odds, wH2h);
      const valTag = res.valueInfo
        ? `<span class="signal-tag tag-value">Value ${res.valueInfo.label} @${res.valueInfo.odd.toFixed(2)} (+${(res.valueInfo.edge * 100).toFixed(1)} pts)</span>`
        : `<span class="signal-tag tag-info">Base ${res.pick} (${pct(res.pickProb)})</span>`;

      return `
        <article class="match-card">
          <div class="match-head">
            <span class="badge-league">${m.league}</span>
            <span>${formatDate(m.kickoff)} · H2H: ${m.h2h.total} m. (${res.confidence})</span>
          </div>
          <div class="teams">
            <span>${m.home}</span>
            <span class="vs">vs</span>
            <span>${m.away}</span>
          </div>
          <div class="form-badges">
            <div class="seq" title="Forme ${m.home}">${renderFormBadges(m.homeForm.form)}</div>
            <div class="seq" title="Forme ${m.away}">${renderFormBadges(m.awayForm.form)}</div>
          </div>
          <table class="prob-table">
            <thead>
              <tr><th>Composante</th><th>1 (Dom)</th><th>X (Nul)</th><th>2 (Ext)</th></tr>
            </thead>
            <tbody>
              <tr>
                <td class="c-h2h">H2H (${wPct}%)</td>
                <td>${pct(res.pH2h.home)}</td>
                <td>${pct(res.pH2h.draw)}</td>
                <td>${pct(res.pH2h.away)}</td>
              </tr>
              <tr>
                <td class="c-form">Forme (${fPct}%)</td>
                <td>${pct(res.pForm.home)}</td>
                <td>${pct(res.pForm.draw)}</td>
                <td>${pct(res.pForm.away)}</td>
              </tr>
              <tr class="final-row">
                <td>Pondéré</td>
                <td>${pct(res.pFinal.home)}</td>
                <td>${pct(res.pFinal.draw)}</td>
                <td>${pct(res.pFinal.away)}</td>
              </tr>
            </tbody>
          </table>
          <div class="prob-bar-wrap" aria-label="Répartition des probabilités">
            <div class="pb-1" style="width:${(res.pFinal.home * 100).toFixed(1)}%"></div>
            <div class="pb-x" style="width:${(res.pFinal.draw * 100).toFixed(1)}%"></div>
            <div class="pb-2" style="width:${(res.pFinal.away * 100).toFixed(1)}%"></div>
          </div>
          <div class="signal-box">
            <span>Buts proj. <strong>${res.projGoals.toFixed(2)}</strong> · ${res.ouSignal}</span>
            ${valTag}
          </div>
          <button class="btn" data-save="${m.id}">+ Enregistrer au journal</button>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('[data-save]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const match = appData.matches.find((x) => x.id === btn.dataset.save);
        if (match) saveToJournal(match);
      });
    });
  }

  function renderWeightUI() {
    const wPct = Math.round(wH2h * 100);
    const fPct = 100 - wPct;
    el('weightSlider').value = String(wPct);
    el('wH2hLabel').textContent = `H2H (base) : ${wPct}%`;
    el('wFormLabel').textContent = `Forme récente : ${fPct}%`;
    el('barH2h').style.width = `${wPct}%`;
    el('barForm').style.width = `${fPct}%`;
  }

  function loadJournal() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_JOURNAL) || '[]');
    } catch {
      return [];
    }
  }

  function saveToJournal(match) {
    const res = computeWeightedModel(match.h2h, match.homeForm, match.awayForm, match.odds, wH2h);
    const entries = loadJournal();
    entries.unshift({
      date: new Date().toISOString().slice(0, 16).replace('T', ' '),
      match: `${match.home} vs ${match.away}`,
      league: match.league,
      weights: `${Math.round(wH2h * 100)}/${100 - Math.round(wH2h * 100)}`,
      pick: res.valueInfo ? `${res.valueInfo.label} @${res.valueInfo.odd.toFixed(2)}` : res.pick,
      prob: pct(res.valueInfo ? res.valueInfo.prob : res.pickProb),
      goals: res.projGoals.toFixed(2),
    });
    localStorage.setItem(STORAGE_JOURNAL, JSON.stringify(entries.slice(0, 100)));
    renderJournal();
    alert(`Ajouté au journal : ${match.home} vs ${match.away}`);
  }

  function renderJournal() {
    const tbody = el('journalBody');
    const entries = loadJournal();
    if (!entries.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Journal vide. Enregistrez un match depuis l’onglet Analyse.</td></tr>';
      return;
    }
    tbody.innerHTML = entries.map((e) => `
      <tr>
        <td>${e.date}</td>
        <td><strong>${e.match}</strong><br><span class="c-muted">${e.league}</span></td>
        <td>${e.weights}</td>
        <td>${e.pick}</td>
        <td>${e.prob}</td>
        <td>${e.goals}</td>
      </tr>
    `).join('');
  }

  function exportJournalCSV() {
    const entries = loadJournal();
    if (!entries.length) return;
    const header = 'date,match,league,weights,pick,prob,goals\n';
    const rows = entries.map((e) =>
      [e.date, `"${e.match}"`, `"${e.league}"`, e.weights, e.pick, e.prob, e.goals].join(',')
    ).join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'journal-h2h-form.csv';
    a.click();
  }

  function runManualCalc() {
    const hw = Number(el('mHw').value) || 0;
    const d = Number(el('mD').value) || 0;
    const aw = Number(el('mAw').value) || 0;
    const h2hGoals = Number(el('mGoals').value) || 2.5;
    const hPpg = Number(el('mHppg').value) || 1.5;
    const aPpg = Number(el('mAppg').value) || 1.2;
    const odd1 = Number(el('mOdd1').value) || null;
    const oddX = Number(el('mOddX').value) || null;
    const odd2 = Number(el('mOdd2').value) || null;

    const h2h = { total: hw + d + aw, homeWins: hw, draws: d, awayWins: aw, avgGoals: h2hGoals };
    const hf = { ppg: hPpg, gfAvg: 1.5, gaAvg: 1.1 };
    const af = { ppg: aPpg, gfAvg: 1.2, gaAvg: 1.3 };
    const odds = odd1 && oddX && odd2 ? { home: odd1, draw: oddX, away: odd2 } : null;

    const res = computeWeightedModel(h2h, hf, af, odds, wH2h);
    el('manualOut').innerHTML = `
      <table class="prob-table">
        <thead><tr><th>Composante</th><th>1 (Dom)</th><th>X (Nul)</th><th>2 (Ext)</th></tr></thead>
        <tbody>
          <tr><td class="c-h2h">H2H (${Math.round(wH2h * 100)}%)</td><td>${pct(res.pH2h.home)}</td><td>${pct(res.pH2h.draw)}</td><td>${pct(res.pH2h.away)}</td></tr>
          <tr><td class="c-form">Forme (${100 - Math.round(wH2h * 100)}%)</td><td>${pct(res.pForm.home)}</td><td>${pct(res.pForm.draw)}</td><td>${pct(res.pForm.away)}</td></tr>
          <tr class="final-row"><td>Final pondéré</td><td>${pct(res.pFinal.home)}</td><td>${pct(res.pFinal.draw)}</td><td>${pct(res.pFinal.away)}</td></tr>
        </tbody>
      </table>
      <div class="signal-box" style="margin-top:12px;">
        <span>Buts projetés : <strong>${res.projGoals.toFixed(2)}</strong> (${res.ouSignal})</span>
        ${res.valueInfo
          ? `<span class="signal-tag tag-value">Value ${res.valueInfo.label} (+${(res.valueInfo.edge * 100).toFixed(1)} pts) · Kelly ¼: ${(res.valueInfo.kelly * 100).toFixed(1)}%</span>`
          : `<span class="signal-tag tag-info">Issue dominante : ${res.pick} (${pct(res.pickProb)})</span>`}
      </div>
    `;
  }

  async function fetchLatestData(showAlert = false) {
    const btn = el('refreshBtn');
    btn.disabled = true;
    btn.textContent = 'Synchro…';
    try {
      const resp = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      if (!json || !Array.isArray(json.matches)) throw new Error('Format JSON invalide');
      appData = json;
      localStorage.setItem(STORAGE_CACHE, JSON.stringify(json));
      renderMatches();
      if (showAlert) alert('Données mises à jour avec succès.');
    } catch {
      const cached = localStorage.getItem(STORAGE_CACHE);
      if (cached) {
        try {
          appData = JSON.parse(cached);
          renderMatches();
        } catch {
          // ignore
        }
      }
      if (showAlert) alert('Impossible de joindre la source. Données en cache conservées.');
    } finally {
      btn.disabled = false;
      btn.textContent = '↻ Actualiser';
    }
  }

  function setupTabs() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const target = btn.dataset.tab;
        document.querySelectorAll('[data-panel]').forEach((p) => {
          p.classList.toggle('hidden', p.dataset.panel !== target);
        });
      });
    });
  }

  function init() {
    updateNetworkPill();
    window.addEventListener('online', () => {
      updateNetworkPill();
      fetchLatestData(false); // mise à jour automatique au retour de la connexion
    });
    window.addEventListener('offline', updateNetworkPill);

    renderWeightUI();
    el('weightSlider').addEventListener('input', (e) => {
      saveWeight(Number(e.target.value) / 100);
      renderWeightUI();
      renderMatches();
      runManualCalc();
    });

    el('refreshBtn').addEventListener('click', () => fetchLatestData(true));
    el('manualBtn').addEventListener('click', runManualCalc);
    el('exportCsvBtn').addEventListener('click', exportJournalCSV);
    el('clearJournalBtn').addEventListener('click', () => {
      if (confirm('Vider tout le journal local ?')) {
        localStorage.removeItem(STORAGE_JOURNAL);
        renderJournal();
      }
    });

    setupTabs();
    renderJournal();
    runManualCalc();

    const cached = localStorage.getItem(STORAGE_CACHE);
    if (cached) {
      try {
        appData = JSON.parse(cached);
        renderMatches();
      } catch {
        // ignore
      }
    }
    fetchLatestData(false);
    setInterval(() => {
      if (navigator.onLine) fetchLatestData(false);
    }, AUTO_SYNC_MS);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
