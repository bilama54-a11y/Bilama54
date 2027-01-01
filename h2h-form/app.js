(() => {
  'use strict';

  const DATA_URL = '../data/h2h-form.json';
  const STORAGE_CACHE = 'h2h_form_cached_data_v1';
  const STORAGE_JOURNAL = 'h2h_form_journal_v1';
  const STORAGE_WEIGHT = 'h2h_form_weight_v1';
  const AUTO_SYNC_MS = 15 * 60 * 1000; // 15 minutes

  let appData = null;
  let wH2h = loadWeight();
  let teamMap = new Map();
  let selectedLeague = '';
  let selectedHome = '';
  let selectedAway = '';

  const el = (id) => document.getElementById(id);

  function normTeam(name) {
    return String(name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  }

  const H2H_ALIASES = {
    athleticclub: 'athbilbao',
    atleticomadrid: 'athmadrid',
    realmadrid: 'realmadrid',
    realbetis: 'betis',
    realsociedad: 'sociedad',
    rcdespanyol: 'espanol',
    rayovallecano: 'vallecano',
    celtavigo: 'celta',
    deportivoalaves: 'alaves',
    valenciacf: 'valencia',
    getafecf: 'getafe',
    elchecf: 'elche',
    caosasuna: 'osasuna',
    manchestercity: 'mancity',
    manchesterunited: 'manunited',
    nottinghamforest: 'nottmforest',
    tottenhamhotspur: 'tottenham',
    wolverhamptonwanderers: 'wolves',
    westhamunited: 'westham',
    newcastleunited: 'newcastle',
    brightonhovealbion: 'brighton',
    borussiadortmund: 'dortmund',
    borussiamonchengladbach: 'mgladbach',
    eintrachtfrankfurt: 'einfrankfurt',
    bayerleverkusen: 'leverkusen',
    rbleipzig: 'rbleipzig',
    bayernmunich: 'bayernmunich',
    parissaintgermain: 'parissg',
    asmonaco: 'monaco',
    losclille: 'lille',
    olympiquelyonnais: 'lyon',
    olympiquedemarseille: 'marseille',
    havreathleticclub: 'lehavre',
    staderennais: 'rennes',
    ogcnice: 'nice',
    rcstrasbourgalsace: 'strasbourg',
    fclorient: 'lorient',
    angerssco: 'angers',
    ajauxerre: 'auxerre',
    // Équipes D2/D3 (noms complets ↔ noms CSV football-data.co.uk)
    doncasterrovers: 'doncaster',
    doncaster: 'doncaster',
    afcwimbledon: 'afcwimbledon',
    wimbledon: 'afcwimbledon',
    nottscounty: 'nottscounty',
    birminghamcity: 'birmingham',
    blackburnrovers: 'blackburn',
    boltonwanderers: 'bolton',
    cardiffcity: 'cardiff',
    charltonathletic: 'charlton',
    coventrycity: 'coventry',
    derbycounty: 'derby',
    huddersfieldtown: 'huddersfield',
    hullsity: 'hull',
    ipswichtown: 'ipswich',
    leedsunited: 'leeds',
    leicestercity: 'leicester',
    lincolncity: 'lincoln',
    lutontown: 'luton',
    norwichcity: 'norwich',
    oxfordunited: 'oxford',
    plymouthargyle: 'plymouth',
    prestonnorthend: 'preston',
    qpr: 'qpr',
    queensparkrangers: 'qpr',
    rotherhamunited: 'rotherham',
    sheffieldwednesday: 'sheffieldweds',
    stokecity: 'stoke',
    swanseacity: 'swansea',
    westbromwichalbion: 'westbrom',
    westhamunited: 'westham',
    wolverhamptonwanderers: 'wolves',
    bradfordcity: 'bradford',
    bristolrovers: 'bristolrvs',
    burtonalbion: 'burton',
    cambridgeunited: 'cambridge',
    carlisleunited: 'carlisle',
    cheltenhamtown: 'cheltenham',
    exetercity: 'exeter',
    leytonorient: 'leytonorient',
    mansfieldtown: 'mansfield',
    northamptontown: 'northampton',
    portvale: 'portvale',
    shrewsburytown: 'shrewsbury',
    stevenage: 'stevenage',
    stockportcounty: 'stockport',
    wiganathletic: 'wigan',
    wycombewanderers: 'wycombe',
    accringtonstanley: 'accrington',
    barnet: 'barnet',
    barrow: 'barrow',
    chesterfield: 'chesterfield',
    colchesterunited: 'colchester',
    crewealexandra: 'crewe',
    forestgreenrovers: 'forestgreen',
    gillingham: 'gillingham',
    grimsbytown: 'grimsby',
    harrogatetown: 'harrogate',
    morecambe: 'morecambe',
    newportcounty: 'newportcounty',
    oldhamathletic: 'oldham',
    rochdale: 'rochdale',
    salfordcity: 'salford',
    suttonunited: 'sutton',
    swindontown: 'swindon',
    tranmererovers: 'tranmere',
    walsall: 'walsall',
    yorkcity: 'york',
  };

  function matchIndexKey(keyPart, teamName) {
    const clean = normTeam(teamName);
    if (!keyPart || !clean) return false;
    if (keyPart === clean) return true;
    if (H2H_ALIASES[clean] && H2H_ALIASES[clean] === keyPart) return true;
    const stripped = String(teamName || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\b(fc|cf|ca|cd|ud|rc|rcd|sc|sco|ac|as|aj|losc|osc|estac|fsv|sv|vfl|vfb|tsg|rb|bsc|1\.|deportivo|borussia|olympique|stade|de|la|el|le|les|sporting|united|city|hotspur)\b/g, ' ')
      .replace(/[^a-z0-9]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    for (const w of stripped) {
      if (keyPart === w || keyPart.includes(w) || (keyPart.length >= 4 && w.includes(keyPart))) {
        return true;
      }
    }
    return false;
  }

  function lookupH2HFromIndex(slug, homeName, awayName, homeCsv = '', awayCsv = '') {
    const idx = appData && appData.h2hIndex;
    if (!idx || !slug) return null;
    const hCandidates = Array.from(new Set([normTeam(homeCsv), normTeam(homeName)].filter(Boolean)));
    const aCandidates = Array.from(new Set([normTeam(awayCsv), normTeam(awayName)].filter(Boolean)));
    // 1. Correspondance exacte rapide
    for (const na of hCandidates) {
      for (const nb of aCandidates) {
        if (na === nb) continue;
        const [first, second, swapped] = na < nb ? [na, nb, false] : [nb, na, true];
        const row = idx[`${slug}|${first}|${second}`];
        if (row && Array.isArray(row) && row.length >= 5 && row[4]) {
          const [wA, draws, wB, totalGoals, matches] = row;
          return {
            total: matches,
            homeWins: swapped ? wB : wA,
            draws,
            awayWins: swapped ? wA : wB,
            avgGoals: matches ? totalGoals / matches : 2.55,
          };
        }
      }
    }
    // 2. Correspondance souple (accents + préfixes FC/CF/AS/etc. retirés)
    const prefix = `${slug}|`;
    for (const k of Object.keys(idx)) {
      if (!k.startsWith(prefix)) continue;
      const parts = k.split('|');
      if (parts.length !== 3) continue;
      const [, ka, kb] = parts;
      const row = idx[k];
      if (!row || !row[4]) continue;
      const hMatchesA = matchIndexKey(ka, homeCsv) || matchIndexKey(ka, homeName);
      const aMatchesB = matchIndexKey(kb, awayCsv) || matchIndexKey(kb, awayName);
      if (hMatchesA && aMatchesB) {
        return { total: row[4], homeWins: row[0], draws: row[1], awayWins: row[2], avgGoals: row[3] / row[4] };
      }
      const hMatchesB = matchIndexKey(kb, homeCsv) || matchIndexKey(kb, homeName);
      const aMatchesA = matchIndexKey(ka, awayCsv) || matchIndexKey(ka, awayName);
      if (hMatchesB && aMatchesA) {
        return { total: row[4], homeWins: row[2], draws: row[1], awayWins: row[0], avgGoals: row[3] / row[4] };
      }
    }
    return null;
  }

  function buildSelectors() {
    if (!appData) return;
    teamMap = new Map();
    const leagueList = [];
    const seenLeague = new Set();

    // Source prioritaire : catalogue complet appData.teams (264+ équipes sur 15+ championnats)
    if (Array.isArray(appData.teams) && appData.teams.length) {
      appData.teams.forEach((t) => {
        const lName = t.leagueName || t.league;
        if (lName && !seenLeague.has(lName)) {
          seenLeague.add(lName);
          leagueList.push({
            name: lName,
            division: t.division || 'D1',
          });
        }
        if (t.name) {
          teamMap.set(t.name, {
            league: lName,
            leagueSlug: t.league || '',
            csvName: t.csvName || t.name,
            division: t.division || 'D1',
            form: {
              mp: t.mp || 0,
              form: t.form || [],
              ppg: t.ppg || 0,
              gfAvg: t.gfAvg || 0,
              gaAvg: t.gaAvg || 0,
            },
          });
        }
      });
    } else if (Array.isArray(appData.matches)) {
      appData.matches.forEach((m) => {
        if (m.league && !seenLeague.has(m.league)) {
          seenLeague.add(m.league);
          leagueList.push({ name: m.league, division: m.division || 'D1' });
        }
        if (m.home && m.homeForm) teamMap.set(m.home, { league: m.league, division: m.division || 'D1', form: m.homeForm });
        if (m.away && m.awayForm) teamMap.set(m.away, { league: m.league, division: m.division || 'D1', form: m.awayForm });
      });
    }

    leagueList.sort((a, b) => a.division.localeCompare(b.division) || a.name.localeCompare(b.name));

    const leagueEl = el('leagueFilter');
    const prevLeague = leagueEl.value || selectedLeague;
    leagueEl.innerHTML = `<option value="">Tous (${leagueList.length} ch. · ${teamMap.size} éq.)</option>` +
      leagueList.map((l) => `<option value="${l.name}">[${l.division}] ${l.name}</option>`).join('');
    leagueEl.value = seenLeague.has(prevLeague) ? prevLeague : '';
    selectedLeague = leagueEl.value;

    const teams = Array.from(teamMap.keys())
      .filter((t) => !selectedLeague || teamMap.get(t).league === selectedLeague)
      .sort((a, b) => a.localeCompare(b));

    const homeEl = el('teamHomeSelect');
    const awayEl = el('teamAwaySelect');
    const opts = '<option value="">— Choisir une équipe —</option>' +
      teams.map((t) => `<option value="${t}">${t}</option>`).join('');
    homeEl.innerHTML = opts;
    awayEl.innerHTML = opts;
    if (teams.includes(selectedHome)) homeEl.value = selectedHome;
    if (teams.includes(selectedAway)) awayEl.value = selectedAway;
  }

  function renderCustomCompare() {
    const out = el('customCompareResult');
    if (!out) return;
    if (!selectedHome || !selectedAway) {
      out.innerHTML = '';
      return;
    }
    if (selectedHome === selectedAway) {
      out.innerHTML = '<div class="empty-state">Choisissez deux équipes différentes.</div>';
      return;
    }

    const homeEntry = teamMap.get(selectedHome);
    const awayEntry = teamMap.get(selectedAway);
    if (!homeEntry || !awayEntry) {
      out.innerHTML = '';
      return;
    }

    // Cherche un H2H direct dans les données chargées
    const direct = (appData.matches || []).find(
      (m) => (m.home === selectedHome && m.away === selectedAway) ||
             (m.home === selectedAway && m.away === selectedHome)
    );

    let h2h;
    let h2hNote;
    let odds = null;
    const indexed = lookupH2HFromIndex(homeEntry.leagueSlug, selectedHome, selectedAway, homeEntry.csvName, awayEntry.csvName);
    if (indexed) {
      h2h = indexed;
      if (direct && direct.odds) odds = direct.odds;
      h2hNote = `H2H réel football-data.co.uk (${h2h.total} matchs : ${h2h.homeWins}V / ${h2h.draws}N / ${h2h.awayWins}D)`;
    } else if (direct && direct.home === selectedHome && direct.h2h && direct.h2h.total > 0) {
      h2h = direct.h2h;
      odds = direct.odds || null;
      h2hNote = `H2H direct chargé (${h2h.total} matchs)`;
    } else if (direct && direct.home === selectedAway && direct.h2h && direct.h2h.total > 0) {
      h2h = {
        total: direct.h2h.total,
        homeWins: direct.h2h.awayWins,
        draws: direct.h2h.draws,
        awayWins: direct.h2h.homeWins,
        avgGoals: direct.h2h.avgGoals,
      };
      h2hNote = `H2H direct inversé (${h2h.total} matchs)`;
    } else {
      h2h = { total: 0, homeWins: 0, draws: 0, awayWins: 0, avgGoals: 2.55 };
      h2hNote = 'Pas de H2H direct dans la base — lissage neutre (33/33/33) appliqué';
    }

    const res = computeWeightedModel(h2h, homeEntry.form, awayEntry.form, odds, wH2h);
    const wPct = Math.round(wH2h * 100);
    const fPct = 100 - wPct;
    out.innerHTML = `
      <div class="signal-box" style="flex-direction:column; align-items:stretch; gap:8px;">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <strong>${selectedHome} vs ${selectedAway}</strong>
          <span class="c-muted" style="font-size:0.76rem;">${h2hNote}</span>
        </div>
        <div class="form-badges">
          <div class="seq" title="Forme ${selectedHome}">${renderFormBadges(homeEntry.form.form)}</div>
          <div class="seq" title="Forme ${selectedAway}">${renderFormBadges(awayEntry.form.form)}</div>
        </div>
        <table class="prob-table">
          <thead><tr><th>Composante</th><th>1 (${selectedHome})</th><th>X (Nul)</th><th>2 (${selectedAway})</th></tr></thead>
          <tbody>
            <tr><td class="c-h2h">H2H (${wPct}%)</td><td>${pct(res.pH2h.home)}</td><td>${pct(res.pH2h.draw)}</td><td>${pct(res.pH2h.away)}</td></tr>
            <tr><td class="c-form">Forme (${fPct}%)</td><td>${pct(res.pForm.home)}</td><td>${pct(res.pForm.draw)}</td><td>${pct(res.pForm.away)}</td></tr>
            <tr class="final-row"><td>Pondéré</td><td>${pct(res.pFinal.home)}</td><td>${pct(res.pFinal.draw)}</td><td>${pct(res.pFinal.away)}</td></tr>
          </tbody>
        </table>
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; font-size:0.82rem; align-items:center;">
          <span>Buts proj. <strong>${res.projGoals.toFixed(2)}</strong> · ${res.ouBest.label} (${pct(res.ouBest.prob)})</span>
          <span class="signal-tag tag-info">Issue H2H pondérée : ${res.pick} (${pct(res.pickProb)})</span>
        </div>
        <div style="display:flex; justify-content:flex-end;">
          <span class="signal-tag tag-value">★ Issue dominante : ${res.dominantOutcome.label} (${pct(res.dominantOutcome.prob)})</span>
        </div>
      </div>
    `;
  }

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

  function form5Ppg(teamForm) {
    const seq = Array.isArray(teamForm && teamForm.form) ? teamForm.form.slice(-5) : [];
    if (seq.length) {
      const pts = seq.reduce((acc, s) => acc + (s === 'W' ? 3 : s === 'D' ? 1 : 0), 0);
      return pts / seq.length;
    }
    return Number(teamForm && teamForm.ppg) || 0;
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

    // 2. Performance récente (STRICTEMENT sur les 5 derniers matchs : V=3, N=1, D=0)
    const hPpg = form5Ppg(homeForm);
    const aPpg = form5Ppg(awayForm);
    const hScore = Math.max(0.20, hPpg + 0.15); // léger bonus domicile
    const aScore = Math.max(0.20, aPpg);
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

    const ouBest = (() => {
      const l = Math.max(0.1, Number(projGoals) || 2.5);
      const pUnder = Math.exp(-l) * (1 + l + (l * l) / 2);
      const pOver = Math.max(0, 1 - pUnder);
      return pOver >= pUnder
        ? { label: 'Over 2.5', prob: pOver, pOver, pUnder }
        : { label: 'Under 2.5', prob: pUnder, pOver, pUnder };
    })();
    // Comparaison équilibrée 2-way (O/U 2.5, neutre 50%) vs 3-way (1X2, neutre 33.3%)
    const ouEdge = ouBest.prob - 0.50;
    const h2hEdge = pickProb - (1 / 3);
    const dominantOutcome = ouEdge > h2hEdge && ouBest.prob >= 0.58
      ? { label: ouBest.label, prob: ouBest.prob, kind: 'goals', edge: ouEdge }
      : { label: `Issue H2H ${pick}`, prob: pickProb, kind: 'h2h', edge: h2hEdge };

    const confidence = n >= 8 ? 'Élevée' : n >= 5 ? 'Moyenne' : 'Faible';

    return { pH2h, pForm, pFinal, projGoals, ouSignal, ouBest, dominantOutcome, pick, pickProb, valueInfo, confidence };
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

    const filtered = appData.matches.filter((m) => !selectedLeague || m.league === selectedLeague);
    if (!filtered.length) {
      grid.innerHTML = '<div class="empty-state">Aucun match pour ce championnat.</div>';
      return;
    }

    grid.innerHTML = filtered.map((m) => {
      let h2h = m.h2h || { total: 0, homeWins: 0, draws: 0, awayWins: 0, avgGoals: 2.55 };
      if (!h2h.total && m.leagueSlug) {
        const indexed = lookupH2HFromIndex(m.leagueSlug, m.home, m.away);
        if (indexed) h2h = indexed;
      }
      const res = computeWeightedModel(h2h, m.homeForm, m.awayForm, m.odds, wH2h);
      const valTag = res.valueInfo
        ? `<span class="signal-tag tag-value">Value ${res.valueInfo.label} @${res.valueInfo.odd.toFixed(2)} (+${(res.valueInfo.edge * 100).toFixed(1)} pts)</span>`
        : `<span class="signal-tag tag-info">Issue H2H pondérée : ${res.pick} (${pct(res.pickProb)})</span>`;

      return `
        <article class="match-card">
          <div class="match-head">
            <span class="badge-league">${m.league}</span>
            <span>${formatDate(m.kickoff)} · H2H: ${h2h.total} m. (${res.confidence})</span>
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
          <div class="signal-box" style="flex-direction:column; align-items:stretch; gap:6px;">
            <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; align-items:center;">
              <span>Buts proj. <strong>${res.projGoals.toFixed(2)}</strong> · ${res.ouBest.label} (${pct(res.ouBest.prob)})</span>
              ${valTag}
            </div>
            <div style="display:flex; justify-content:flex-end;">
              <span class="signal-tag tag-value">★ Issue dominante : ${res.dominantOutcome.label} (${pct(res.dominantOutcome.prob)})</span>
            </div>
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
      <div class="signal-box" style="margin-top:12px; flex-wrap:wrap;">
        <span>Buts projetés : <strong>${res.projGoals.toFixed(2)}</strong> · ${res.ouBest.label} (${pct(res.ouBest.prob)})</span>
        ${res.valueInfo
          ? `<span class="signal-tag tag-value">Value ${res.valueInfo.label} (+${(res.valueInfo.edge * 100).toFixed(1)} pts) · Kelly ¼: ${(res.valueInfo.kelly * 100).toFixed(1)}%</span>`
          : `<span class="signal-tag tag-info">Issue H2H pondérée : ${res.pick} (${pct(res.pickProb)})</span>`}
      </div>
      <div style="margin-top:8px; display:flex; justify-content:flex-end;">
        <span class="signal-tag tag-value">★ Issue dominante : ${res.dominantOutcome.label} (${pct(res.dominantOutcome.prob)})</span>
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
      buildSelectors();
      renderMatches();
      renderCustomCompare();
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
      renderCustomCompare();
      runManualCalc();
    });

    el('leagueFilter').addEventListener('change', (e) => {
      selectedLeague = e.target.value;
      buildSelectors();
      renderMatches();
      renderCustomCompare();
    });
    el('teamHomeSelect').addEventListener('change', (e) => {
      selectedHome = e.target.value;
      renderCustomCompare();
    });
    el('teamAwaySelect').addEventListener('change', (e) => {
      selectedAway = e.target.value;
      renderCustomCompare();
    });
    el('compareTeamsBtn').addEventListener('click', renderCustomCompare);
    el('resetFilterBtn').addEventListener('click', () => {
      selectedLeague = '';
      selectedHome = '';
      selectedAway = '';
      el('leagueFilter').value = '';
      buildSelectors();
      renderMatches();
      renderCustomCompare();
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
        buildSelectors();
        renderMatches();
        renderCustomCompare();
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
