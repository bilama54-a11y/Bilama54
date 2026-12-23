import { LEAGUES, prepare, matchVerdict, kellyQuarter } from './engine.mjs';
import { FALLBACK_DATA } from './fallback.js';

'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf3 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
// Préfixe gd_ : GoalDuel partage le même origine que GoalRadar — stockage distinct.
const LS = { cache: 'gd_data_v1', journal: 'gd_journal_v1', prefs: 'gd_prefs_v1' };

const DATA_URLS = [
  './data/goalradar-europe.json',
  '../data/goalradar-europe.json',
  'https://raw.githubusercontent.com/bilama54-a11y/Bilama54/main/data/goalradar-europe.json'
];

const TABS = ['analyse', 'signaux', 'matchs', 'ligues', 'journal', 'install'];

const state = {
  raw: null, prep: null, tab: 'analyse',
  anLeague: '', anHome: '', anAway: '', anLast: null,
  signalFilter: 'signals', signalLeague: '', signalStrongOnly: false,
  fixtureLeague: '', fixtureWindow: 14,
  journal: [], canInstall: false, origin: 'fallback'
};
let deferredPrompt = null;

/* ----------------------- utilitaires ----------------------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>\"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const fmt2 = v => (v == null || !isFinite(v)) ? '—' : nf2.format(v);
const fmt3 = v => (v == null || !isFinite(v)) ? '—' : nf3.format(v);
const fmtPct = v => (v == null || !isFinite(v)) ? '—' : nf1.format(v * 100) + ' %';

const verdictChip = v => v === 'OVER15' ? '<span class="chip o">OVER 1,5</span>'
  : v === 'UNDER15' ? '<span class="chip u">UNDER 1,5</span>'
    : '<span class="chip n">NO BET</span>';
const fmtDate = iso => {
  const d = new Date(iso + (iso.length === 10 ? 'T12:00:00' : ''));
  return isNaN(d) ? esc(iso) : d.toLocaleDateString('fr-FR',
    { weekday: 'short', day: '2-digit', month: 'short' });
};
const todayIso = () => new Date().toISOString().slice(0, 10);

let toastTimer = 0;
function toast(msg, isErr) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, 2800);
}
function showTab(tab) {
  state.tab = tab;
  TABS.forEach(t => {
    const el = $('#tab-' + t);
    if (el) el.classList.toggle('active', t === tab);
  });
  $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  savePrefs();
}
function savePrefs() {
  const { signalFilter, signalLeague, signalStrongOnly, fixtureLeague, fixtureWindow,
    anLeague, anHome, anAway, tab } = state;
  try {
    localStorage.setItem(LS.prefs, JSON.stringify({ signalFilter, signalLeague,
      signalStrongOnly, fixtureLeague, fixtureWindow, anLeague, anHome, anAway, tab }));
  } catch { }
}
function loadPrefs() {
  try { Object.assign(state, JSON.parse(localStorage.getItem(LS.prefs) || '{}')); } catch { }
  if (!['signals', 'OVER15', 'UNDER15', 'all'].includes(state.signalFilter)) state.signalFilter = 'signals';
  if (![7, 14].includes(Number(state.fixtureWindow))) state.fixtureWindow = 14;
  if (!TABS.includes(state.tab)) state.tab = 'analyse';
}
function saveJournal() {
  try { localStorage.setItem(LS.journal, JSON.stringify(state.journal)); } catch { }
}
function loadJournal() {
  try {
    const v = JSON.parse(localStorage.getItem(LS.journal) || '[]');
    if (Array.isArray(v)) state.journal = v;
  } catch { }
}

/* ----------------------- données ----------------------- */
function validData(j) {
  return !!(j && Array.isArray(j.teams) && j.teams.length && j.leagues && Object.keys(j.leagues).length);
}
async function loadData(force) {
  $('#dataStatus').textContent = 'Synchronisation…';
  for (const url of DATA_URLS) {
    try {
      const r = await fetch(url, { cache: force ? 'no-store' : 'default' });
      if (!r.ok) continue;
      const j = await r.json();
      if (!validData(j)) continue;
      state.raw = j;
      state.origin = 'online';
      try { localStorage.setItem(LS.cache, JSON.stringify(j)); } catch { }
      renderAll();
      const age = j.updatedAt ? Date.now() - Date.parse(j.updatedAt) : 0;
      if (isFinite(age) && age > 48 * 3600000) toast('Données de plus de 48 h — vérifie la connexion', true);
      else if (force) toast('Données à jour');
      return;
    } catch { /* url suivante */ }
  }
  try {
    const cached = JSON.parse(localStorage.getItem(LS.cache) || 'null');
    if (validData(cached)) {
      state.raw = cached;
      state.origin = 'cache';
      renderAll();
      toast('Hors ligne — instantané en cache', true);
      return;
    }
  } catch { }
  state.raw = FALLBACK_DATA;
  state.origin = 'fallback';
  renderAll();
  toast('Hors ligne — instantané embarqué', true);
}

/* ----------------------- analyseur manuel (duel A vs B) ----------------------- */
function leagueTeams(slug) {
  return Object.values(state.prep.teamsById)
    .filter(t => t.league === slug)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}
function renderAnalyser() {
  const le = $('#anLeague');
  if (!state.prep) return;
  const opts = LEAGUES.filter(l => state.prep.leagues[l.slug])
    .map(l => `<option value="${l.slug}">${esc(l.name)}</option>`).join('');
  le.innerHTML = '<option value="">— choisir —</option>' + opts;
  if (state.anLeague && state.prep.leagues[state.anLeague]) le.value = state.anLeague;
  else state.anLeague = '';
  populateTeamSelects();
}
function populateTeamSelects() {
  const he = $('#anHome'), ae = $('#anAway');
  const slug = state.anLeague;
  const ready = !!(slug && state.prep && state.prep.leagues[slug]);
  he.disabled = !ready;
  ae.disabled = !ready;
  if (!ready) {
    he.innerHTML = '<option value="">— championnat —</option>';
    ae.innerHTML = '<option value="">— championnat —</option>';
    state.anHome = '';
    state.anAway = '';
    $('#anBtn').disabled = true;
    return;
  }
  const teams = leagueTeams(slug);
  const opts = t => teams.map(x =>
    `<option value="${esc(x.id)}"${x.id === t ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
  // conserver la sélection si elle appartient encore au championnat
  if (!teams.some(t => t.id === state.anHome)) state.anHome = teams[0] ? teams[0].id : '';
  if (!teams.some(t => t.id === state.anAway) || state.anAway === state.anHome) {
    state.anAway = (teams.find(t => t.id !== state.anHome) || {}).id || '';
  }
  he.innerHTML = opts(state.anHome);
  ae.innerHTML = opts(state.anAway);
  he.value = state.anHome;
  ae.value = state.anAway;
  $('#anBtn').disabled = !(state.anHome && state.anAway);
}
function clearAnResult() {
  state.anLast = null;
  $('#anResult').innerHTML = '';
}
function analyzeNow() {
  const slug = state.anLeague;
  const lg = state.prep && state.prep.leagues[slug];
  const home = (state.raw.teams || []).find(t => t.id === state.anHome);
  const away = (state.raw.teams || []).find(t => t.id === state.anAway);
  if (!lg || !home || !away) return toast('Choisis un championnat et deux équipes', true);
  if (home.id === away.id) return toast('Choisis deux équipes différentes', true);
  const v = matchVerdict(home, away, lg);
  if (!v) return toast('Analyse impossible pour cette paire', true);
  state.anLast = { homeId: home.id, awayId: away.id, ts: Date.now() };
  renderAnResult(v, home, away, lg);
}
function renderAnResult(v, home, away, lg) {
  const prob = v.prob, fair = v.fair;
  const inJournal = state.journal.some(j =>
    j.date === todayIso() && j.home === home.name && j.away === away.name && j.verdict === v.verdict);
  const lamTxt = `λ attendu <b>${fmt2(v.lambda)}</b> buts (A ${fmt2(v.lamHome)} – B ${fmt2(v.lamAway)})`;
  const probTxt = prob != null
    ? `P(${v.verdict === 'OVER15' ? 'Over' : 'Under'} 1,5) ≈ <b>${fmtPct(prob)}</b> · cote juste ≈ <b>${fmt2(fair)}</b>`
    : '';
  const kelly = prob != null ? kellyQuarter(prob, 1.90) : null;
  $('#anResult').innerHTML = `
  <article class="card signal ${v.verdict === 'OVER15' ? 'sig-over' : v.verdict === 'UNDER15' ? 'sig-under' : ''}">
    <div class="sig-head">
      ${verdictChip(v.verdict)}
      <span class="sig-when">Duel manuel · ${esc(lg.name)}</span>
      ${v.lowSample ? '<span class="chip warn">échantillon &lt; 8</span>' : ''}
    </div>
    <h3>${esc(home.name)} <span class="vs">–</span> ${esc(away.name)}</h3>
    <p class="sig-league">${esc(lg.country)} · ${esc(lg.tier)} · μ = <b>${fmt3(lg.mu)}</b> · A reçoit, B visite</p>
    <ul class="conds">${conditionsHtml(v)}</ul>
    <p class="prob">${probTxt}<br/><span class="muted">${lamTxt} — indicatif, le verdict vient des règles.</span></p>
    ${v.verdict !== 'NOBET' ? `<div class="sig-actions">
      <button class="ghost-btn ${inJournal ? 'done' : ''}" id="anJournalBtn" ${inJournal ? 'disabled' : ''}>
        ${inJournal ? '✓ Dans le journal' : '＋ Journal'}
      </button>
      ${kelly != null ? `<span class="muted">Kelly quart ≈ ${fmtPct(kelly)} à 1,90</span>` : ''}
    </div>` : ''}
  </article>`;
  const jb = $('#anJournalBtn');
  if (jb && !inJournal) {
    jb.onclick = () => {
      addJournal({
        date: todayIso(), time: '', home: home.name, away: away.name,
        leagueName: lg.name, homeId: home.id, awayId: away.id
      }, v);
      renderAnResult(v, home, away, lg); // rafraîchit l'état du bouton
    };
  }
}

/* ----------------------- rendu : signaux ----------------------- */
function computeSignals() {
  const { prep } = state;
  if (!prep) return [];
  return prep.fixtures
    .map(f => ({ f, v: matchVerdict(state.raw.teams.find(t => t.id === f.homeId),
      state.raw.teams.find(t => t.id === f.awayId), f.lg) }))
    .filter(x => x.v)
    .sort((a, b) => (a.f.date + a.f.time).localeCompare(b.f.date + b.f.time));
}
function conditionsHtml(v) {
  const { home, away, lg } = v;
  const bits = [];
  if (v.verdict === 'OVER15') {
    bits.push(`A marque <b>${fmt2(home.gf / home.mp)}</b> ${v.aboveA ? '&gt;' : '&le;'} μ <b>${fmt3(lg.mu)}</b> ${ok(v.aboveA)}`);
    bits.push(`B marque <b>${fmt2(away.gf / away.mp)}</b> ${v.aboveB ? '&gt;' : '&le;'} μ <b>${fmt3(lg.mu)}</b> ${ok(v.aboveB)}`);
    const leakySide = v.leakyA ? 'A' : 'B';
    const otherSide = v.leakyA ? 'B' : 'A';
    const leakyVal = v.leakyA ? home.ga / home.mp : away.ga / away.mp;
    const otherVal = v.leakyA ? away.ga / away.mp : home.ga / home.mp;
    bits.push(`Encaissés : <b>${leakySide}</b> <b>${fmt2(leakyVal)}</b> ≥ 1,6 ${ok(true)} · <b>${otherSide}</b> <b>${fmt2(otherVal)}</b> ≤ 1,3 ${ok(true)}`);
  } else if (v.verdict === 'UNDER15') {
    bits.push(`A encaisse <b>${fmt2(home.ga / home.mp)}</b> &lt; 1,3 ${ok(v.tightA)}`);
    bits.push(`B encaisse <b>${fmt2(away.ga / away.mp)}</b> &lt; 1,3 ${ok(v.tightB)}`);
    bits.push(`Marque &lt; 1 : ${[v.sterileA ? 'A' : '', v.sterileB ? 'B' : ''].filter(Boolean).join(', ') || 'aucune'} ${ok(v.sterileA || v.sterileB)}`);
  } else {
    bits.push(`A marque <b>${fmt2(home.gf / home.mp)}</b> / encaisse <b>${fmt2(home.ga / home.mp)}</b>`);
    bits.push(`B marque <b>${fmt2(away.gf / away.mp)}</b> / encaisse <b>${fmt2(away.ga / away.mp)}</b>`);
    bits.push(`μ du championnat <b>${fmt3(lg.mu)}</b> — aucune règle remplie`);
  }
  return bits.map(b => `<li>${b}</li>`).join('');
}
const ok = c => c ? '<span class="ok">✓</span>' : '<span class="no">✕</span>';

function signalCard(f, v) {
  const prob = v.prob, fair = v.fair;
  const inJournal = state.journal.some(j => j.date === f.date && j.home === f.home && j.away === f.away && j.verdict === v.verdict);
  const lamTxt = `λ attendu <b>${fmt2(v.lambda)}</b> buts (A ${fmt2(v.lamHome)} – B ${fmt2(v.lamAway)})`;
  const probTxt = prob != null
    ? `P(${v.verdict === 'OVER15' ? 'Over' : 'Under'} 1,5) ≈ <b>${fmtPct(prob)}</b> · cote juste ≈ <b>${fmt2(fair)}</b>`
    : '';
  const kelly = prob != null ? kellyQuarter(prob, 1.90) : null;
  return `
  <article class="card signal ${v.verdict === 'OVER15' ? 'sig-over' : 'sig-under'}">
    <div class="sig-head">
      ${verdictChip(v.verdict)}
      <span class="sig-when">${fmtDate(f.date)}${f.time ? ' · ' + esc(f.time) : ''}${f.round ? ' · ' + esc(f.round) : ''}</span>
      ${v.lowSample ? '<span class="chip warn">échantillon &lt; 8</span>' : ''}
    </div>
    <h3>${esc(f.home)} <span class="vs">–</span> ${esc(f.away)}</h3>
    <p class="sig-league">${esc(f.leagueName)}</p>
    <ul class="conds">${conditionsHtml(v)}</ul>
    <p class="prob">${probTxt}<br/><span class="muted">${lamTxt} — indicatif, le verdict vient des règles.</span></p>
    ${v.verdict !== 'NOBET' ? `<div class="sig-actions">
      <button class="ghost-btn ${inJournal ? 'done' : ''}" data-journal="${esc(f.homeId)}|${esc(f.awayId)}|${esc(f.date)}|${v.verdict}" ${inJournal ? 'disabled' : ''}>
        ${inJournal ? '✓ Dans le journal' : '＋ Journal'}
      </button>
      ${kelly != null ? `<span class="muted">Kelly quart ≈ ${fmtPct(kelly)} à 1,90</span>` : ''}
    </div>` : ''}
  </article>`;
}

function renderSignals() {
  const all = computeSignals();
  const lf = state.signalLeague;
  const list = all.filter(({ f, v }) =>
    (state.signalFilter === 'all'
      || (state.signalFilter === 'signals' ? v.verdict !== 'NOBET' : v.verdict === state.signalFilter)) &&
    (!lf || f.league === lf) &&
    (!state.signalStrongOnly || !v.lowSample));
  const over = all.filter(x => x.v.verdict === 'OVER15').length;
  const under = all.filter(x => x.v.verdict === 'UNDER15').length;
  $('#signalsSummary').innerHTML = `<span class="pill over">OVER ${over}</span>
    <span class="pill under">UNDER ${under}</span>
    <span class="muted">${all.length} affiche(s) examinée(s) sur 14 jours · ${list.length} affichée(s)</span>`;
  $('#signalsList').innerHTML = list.length
    ? list.map(({ f, v }) => signalCard(f, v)).join('')
    : '<p class="empty">Aucun signal ne correspond à ce filtre — NO BET par défaut.</p>';
  bindJournalButtons();
}

function bindJournalButtons() {
  $$('#signalsList [data-journal]').forEach(btn => {
    btn.onclick = () => {
      const [homeId, awayId, date, verdict] = btn.dataset.journal.split('|');
      const f = state.prep.fixtures.find(x => x.homeId === homeId && x.awayId === awayId && x.date === date);
      if (!f) return;
      const v = matchVerdict(state.raw.teams.find(t => t.id === f.homeId),
        state.raw.teams.find(t => t.id === f.awayId), f.lg);
      if (!v) return;
      addJournal(f, v);
    };
  });
}

/* ----------------------- rendu : matchs (affiches) ----------------------- */
function renderFixtures() {
  const { prep } = state;
  if (!prep) return;
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const limit = new Date(now.getTime() + state.fixtureWindow * 86400000);
  limit.setHours(23, 59, 59, 999);
  const rows = prep.fixtures
    .filter(f => !state.fixtureLeague || f.league === state.fixtureLeague)
    .map(f => {
      const d = new Date(f.date + 'T12:00:00');
      const inWindow = d >= now && d <= limit;
      const home = state.raw.teams.find(t => t.id === f.homeId);
      const away = state.raw.teams.find(t => t.id === f.awayId);
      const v = matchVerdict(home, away, f.lg);
      return { f, v, inWindow };
    })
    .filter(x => x.inWindow)
    .sort((a, b) => (a.f.date + a.f.time).localeCompare(b.f.date + b.f.time));
  const over = rows.filter(x => x.v && x.v.verdict === 'OVER15').length;
  const under = rows.filter(x => x.v && x.v.verdict === 'UNDER15').length;
  $('#fixturesSummary').innerHTML = `<span class="pill over">OVER ${over}</span>
    <span class="pill under">UNDER ${under}</span>
    <span class="muted">${rows.length} match(s) dans les ${state.fixtureWindow} jours</span>`;
  $('#fixturesList').innerHTML = rows.length ? rows.map(({ f, v }) => `
    <article class="card fixture">
      <div class="sig-head">
        ${v ? verdictChip(v.verdict) : '<span class="chip n">NO BET</span>'}
        <span class="sig-when">${fmtDate(f.date)}${f.time ? ' · ' + esc(f.time) : ''}${f.round ? ' · ' + esc(f.round) : ''}</span>
      </div>
      <h3>${esc(f.home)} <span class="vs">–</span> ${esc(f.away)}</h3>
      <p class="sig-league">${esc(f.leagueName)} · μ = <b>${fmt3(f.lg.mu)}</b></p>
      ${v ? `<ul class="conds">${conditionsHtml(v)}</ul>` : ''}
    </article>`).join('')
    : '<p class="empty">Aucun match programmé dans cette fenêtre pour ce filtre.</p>';
}

/* ----------------------- rendu : ligues ----------------------- */
function renderLeagues() {
  const { prep } = state;
  if (!prep) return;
  const ordered = LEAGUES.filter(l => prep.leagues[l.slug]).map(l => prep.leagues[l.slug]);
  $('#leaguesList').innerHTML = ordered.map(lg => {
    const teams = Object.values(prep.teamsById).filter(t => t.league === lg.slug);
    const top = [...teams].sort((a, b) => (b.gf / b.mp) - (a.gf / a.mp)).slice(0, 3);
    return `
    <article class="card">
      <div class="sig-head">
        <span class="chip ${lg.tier === 'D2' ? 'd2' : 'd1'}">${lg.tier}</span>
        <h3>${esc(lg.name)}</h3>
        <span class="muted">${esc(lg.country)}</span>
      </div>
      <div class="stats">
        <div><span class="stat-v">${fmt3(lg.mu)}</span><span class="stat-l">μ buts/équipe/match</span></div>
        <div><span class="stat-v">${fmt2(lg.avgGoalsPerMatch)}</span><span class="stat-l">buts/match (2μ)</span></div>
        <div><span class="stat-v">${lg.teamsCount}</span><span class="stat-l">clubs</span></div>
        <div><span class="stat-v">${lg.matchesPlayed}</span><span class="stat-l">matchs joués</span></div>
      </div>
      <p class="muted">Meilleures attaques : ${top.map(t => `${esc(t.name)} (${fmt2(t.gf / t.mp)})`).join(' · ')}</p>
      <p class="muted">Source : ${esc(lg.source)} · MAJ ${state.raw.updatedAt ? new Date(state.raw.updatedAt).toLocaleString('fr-FR') : '—'}</p>
    </article>`;
  }).join('');
}

/* ----------------------- rendu : journal ----------------------- */
function addJournal(f, v) {
  const entry = {
    ts: new Date().toISOString(),
    date: f.date, time: f.time || '', home: f.home, away: f.away,
    league: f.leagueName, verdict: v.verdict,
    prob: v.prob, fair: v.fair, lambda: v.lambda,
    lamHome: v.lamHome, lamAway: v.lamAway, lowSample: v.lowSample,
    mu: v.lg.mu
  };
  if (!state.journal.some(j => j.date === entry.date && j.home === entry.home && j.away === entry.away && j.verdict === entry.verdict)) {
    state.journal.unshift(entry);
    saveJournal();
    toast('Ajouté au journal');
    renderJournal();
    renderSignals();
  }
}
function renderJournal() {
  const el = $('#journalList');
  if (!state.journal.length) {
    el.innerHTML = '<p class="empty">Journal vide. Ajoute des signaux depuis l\'onglet Signaux ou une analyse depuis l\'onglet Analyse (stocké sur l\'appareil).</p>';
    return;
  }
  el.innerHTML = state.journal.map((j, i) => `
    <article class="card">
      <div class="sig-head">
        ${verdictChip(j.verdict)}
        <span class="sig-when">${fmtDate(j.date)}${j.time ? ' · ' + esc(j.time) : ''}</span>
        <button class="ghost-btn danger" data-del="${i}" title="Retirer">✕</button>
      </div>
      <h3>${esc(j.home)} <span class="vs">–</span> ${esc(j.away)}</h3>
      <p class="sig-league">${esc(j.league)} · μ = ${fmt3(j.mu)}</p>
      <p class="prob">P ≈ ${fmtPct(j.prob)} · cote juste ≈ ${fmt2(j.fair)} · λ ${fmt2(j.lambda)}</p>
      <p class="muted">Noté le ${new Date(j.ts).toLocaleString('fr-FR')}</p>
    </article>`).join('');
  $$('#journalList [data-del]').forEach(b => {
    b.onclick = () => {
      state.journal.splice(Number(b.dataset.del), 1);
      saveJournal(); renderJournal(); renderSignals();
    };
  });
}
function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function exportJson() {
  download(`goalduel-journal-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify({ exportedAt: new Date().toISOString(), entries: state.journal }, null, 2),
    'application/json');
}
function exportCsv() {
  const cols = ['date', 'time', 'home', 'away', 'league', 'verdict', 'prob', 'fair', 'lambda', 'mu', 'lowSample'];
  const q = s => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
  const rows = [cols.join(';'), ...state.journal.map(j => cols.map(c => q(j[c])).join(';'))];
  download(`goalduel-journal-${new Date().toISOString().slice(0, 10)}.csv`,
    '\ufeff' + rows.join('\n'), 'text/csv;charset=utf-8');
}

/* ----------------------- rendu global ----------------------- */
function renderAll() {
  state.prep = prepare(state.raw);
  const le = $('#signalLeague'), fe = $('#fixtureLeague');
  const opts = LEAGUES.filter(l => state.prep.leagues[l.slug])
    .map(l => `<option value="${l.slug}">${esc(l.name)}</option>`).join('');
  le.innerHTML = '<option value="">Tous</option>' + opts;
  fe.innerHTML = '<option value="">Tous</option>' + opts;
  le.value = state.signalLeague;
  fe.value = state.fixtureLeague;
  const nLeagues = Object.keys(state.prep.leagues).length;
  const nTeams = Object.values(state.prep.teamsById).length;
  const originTxt = state.origin === 'online' ? 'en ligne' : state.origin === 'cache' ? 'cache local' : 'embarqué';
  $('#dataStatus').textContent = `${nLeagues} championnats · ${nTeams} clubs · MAJ ${state.raw.updatedAt ? new Date(state.raw.updatedAt).toLocaleString('fr-FR') : '—'} (${originTxt})`;
  $('#footStatus').textContent = `GoalDuel ${state.raw.season || ''} — modèle descriptif, aucune garantie de gain. Jouez responsable.`;
  renderAnalyser();
  renderSignals();
  renderFixtures();
  renderLeagues();
  renderJournal();
}

/* ----------------------- install PWA ----------------------- */
function initInstall() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    state.canInstall = true;
    $('#installBtn').hidden = false;
  });
  $('#installBtn').onclick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    toast(outcome === 'accepted' ? 'Installation lancée' : 'Installation annulée');
    deferredPrompt = null;
    $('#installBtn').hidden = true;
  };
  window.addEventListener('appinstalled', () => toast('GoalDuel installée ✓'));
}

/* ----------------------- démarrage ----------------------- */
function init() {
  loadPrefs();
  loadJournal();
  showTab(state.tab || 'analyse');
  $$('.tab').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  $('#signalFilter').value = state.signalFilter;
  $('#signalLeague').value = state.signalLeague;
  $('#signalStrongOnly').checked = state.signalStrongOnly;
  $('#fixtureLeague').value = state.fixtureLeague;
  $('#fixtureWindow').value = String(state.fixtureWindow);
  $('#signalFilter').onchange = e => { state.signalFilter = e.target.value; savePrefs(); renderSignals(); };
  $('#signalLeague').onchange = e => { state.signalLeague = e.target.value; savePrefs(); renderSignals(); };
  $('#signalStrongOnly').onchange = e => { state.signalStrongOnly = e.target.checked; savePrefs(); renderSignals(); };
  $('#fixtureLeague').onchange = e => { state.fixtureLeague = e.target.value; savePrefs(); renderFixtures(); };
  $('#fixtureWindow').onchange = e => { state.fixtureWindow = Number(e.target.value); savePrefs(); renderFixtures(); };
  // Analyseur manuel
  $('#anLeague').onchange = e => {
    state.anLeague = e.target.value;
    populateTeamSelects();
    clearAnResult();
    savePrefs();
  };
  $('#anHome').onchange = e => { state.anHome = e.target.value; clearAnResult(); savePrefs(); };
  $('#anAway').onchange = e => { state.anAway = e.target.value; clearAnResult(); savePrefs(); };
  $('#anBtn').onclick = analyzeNow;
  $('#refreshBtn').onclick = () => loadData(true);
  $('#journalExportJson').onclick = exportJson;
  $('#journalExportCsv').onclick = exportCsv;
  $('#journalClear').onclick = () => {
    if (state.journal.length && confirm('Vider tout le journal ?')) {
      state.journal = []; saveJournal(); renderJournal(); renderSignals();
    }
  };
  initInstall();
  loadData(false);
}

init();
