import { prepare, evaluatePair, fmt1, JOURNAL_TTL_DAYS } from './engine.mjs';
import { parseSofascoreText, verdictFromCapture } from './capture.mjs';
import { FALLBACK_DATA } from './fallback.js';
import {
  makeEntry, upsertJournal, purgeJournal, journalStats, toCsv, TTL_MS
} from './journal.mjs';

const LS = { cache: 'hn_data_v1', journal: 'hn_journal_v1', prefs: 'hn_prefs_v1' };
const DATA_URLS = [
  // Le workflow publie aussi l'instantané à la racine ; ce chemin fonctionne
  // donc à la fois en local et sur GitHub Pages sans requête 404 initiale.
  '../data/nba-hoopnet.json',
  './data/nba-hoopnet.json',
  'https://raw.githubusercontent.com/bilama54-a11y/Bilama54/main/data/nba-hoopnet.json'
];
const REFRESH_MS = 10 * 60 * 1000;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const state = {
  raw: FALLBACK_DATA,
  prep: null,
  origin: 'fallback',
  tab: 'verdicts',
  verdictFilter: 'all',
  fixtureWindow: 14,
  rankSort: 'pe',
  duelHome: '',
  duelAway: '',
  duelResult: null,
  journal: [],
  capture: {
    file: null, text: '', entries: [], warnings: [], rawLines: [],
    current: null, busy: false
  },
  archiveRegistry: new Map(),
  loading: false,
  lastLoad: 0
};

/* ----------------------------- utilitaires ----------------------------- */
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function toast(message, isError = false) {
  let node = $('#toast');
  if (!node) {
    node = document.createElement('div');
    node.id = 'toast';
    node.setAttribute('role', 'status');
    document.body.appendChild(node);
  }
  node.textContent = message;
  node.className = `toast show${isError ? ' err' : ''}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.className = 'toast'; }, 3200);
}

function dateMs(fixture) {
  if (!fixture) return NaN;
  if (fixture.kickoffUtc) {
    const parsed = Date.parse(fixture.kickoffUtc);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (!fixture.date) return NaN;
  return Date.parse(`${fixture.date}T${fixture.time || '00:00'}:00Z`);
}

function formatDate(value, withTime = false) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('fr-FR', {
    timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {})
  }) + (withTime ? ' UTC' : '');
}

function fixtureWhen(fixture) {
  const ms = dateMs(fixture);
  return Number.isFinite(ms) ? formatDate(new Date(ms).toISOString(), true)
    : [fixture.date, fixture.time ? `${fixture.time} UTC` : ''].filter(Boolean).join(' · ');
}

function matchKey(fixture) {
  return String(fixture.id || `${fixture.date || ''}|${fixture.homeId}|${fixture.awayId}`);
}

function teamName(fixture, side) {
  return fixture?.[`${side}Name`] || fixture?.[side]?.name || fixture?.[side] || '—';
}

function decimalValue(value) {
  if (value == null || String(value).trim() === '') return null;
  const number = Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ------------------------------- preferences ---------------------------- */
function loadPrefs() {
  try {
    const prefs = JSON.parse(localStorage.getItem(LS.prefs) || '{}');
    if (['verdicts', 'capture', 'duel', 'classements', 'journal', 'info'].includes(prefs.tab)) state.tab = prefs.tab;
    if (['all', 'GREEN', 'RED'].includes(prefs.verdictFilter)) state.verdictFilter = prefs.verdictFilter;
    if ([7, 14].includes(Number(prefs.fixtureWindow))) state.fixtureWindow = Number(prefs.fixtureWindow);
    if (['pe', 'total', 'p', 'name'].includes(prefs.rankSort)) state.rankSort = prefs.rankSort;
    if (typeof prefs.duelHome === 'string') state.duelHome = prefs.duelHome;
    if (typeof prefs.duelAway === 'string') state.duelAway = prefs.duelAway;
  } catch { /* stockage indisponible */ }
}

function savePrefs() {
  try {
    localStorage.setItem(LS.prefs, JSON.stringify({
      tab: state.tab, verdictFilter: state.verdictFilter, fixtureWindow: state.fixtureWindow,
      rankSort: state.rankSort, duelHome: state.duelHome, duelAway: state.duelAway
    }));
  } catch { /* stockage plein ou privé */ }
}

/* -------------------------------- journal ------------------------------- */
function saveJournal() {
  try { localStorage.setItem(LS.journal, JSON.stringify(state.journal)); } catch { /* stockage plein */ }
}

function loadJournal() {
  let entries = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(LS.journal) || '[]');
    if (Array.isArray(parsed)) entries = parsed;
  } catch { /* journal illisible : on repart vide */ }
  const purged = purgeJournal(entries);
  state.journal = purged.entries;
  if (purged.removed) saveJournal();
}

function resultFor(fixture) {
  if (fixture.homeScore == null || fixture.awayScore == null) return null;
  const winnerId = fixture.winnerId || (
    fixture.homeScore === fixture.awayScore ? null
      : fixture.homeScore > fixture.awayScore ? fixture.homeId : fixture.awayId
  );
  const winner = winnerId === fixture.homeId ? teamName(fixture, 'home')
    : winnerId === fixture.awayId ? teamName(fixture, 'away') : null;
  return {
    homeScore: fixture.homeScore, awayScore: fixture.awayScore,
    winnerId: winnerId || null, winner
  };
}

function statsFor(fixture) {
  const stat = team => team ? { p: team.p, pe: team.pe, total: team.total, gp: team.gp ?? null } : null;
  return { a: stat(fixture.home), b: stat(fixture.away) };
}

function entryForFixture(fixture, kind = 'espn', key = null) {
  if (!fixture?.verdict) return null;
  const verdict = fixture.verdict;
  const match = matchKey(fixture);
  return makeEntry({
    key: key || `${kind}:${match}`,
    kind,
    home: teamName(fixture, 'home'), away: teamName(fixture, 'away'),
    verdict: verdict.verdict, winner: verdict.winner?.name || null, label: verdict.label,
    matchDate: fixture.kickoffUtc || (fixture.date ? `${fixture.date}T${fixture.time || '00:00'}:00Z` : null),
    matchKey: match,
    result: resultFor(fixture),
    stats: statsFor(fixture)
  });
}

/** Les données ESPN mettent à jour les entrées déjà archivées, sans les réarchiver. */
function syncJournalResults() {
  if (!state.prep) return;
  let entries = [...state.journal];
  for (const fixture of [...state.prep.fixtures, ...state.prep.results]) {
    const key = `espn:${matchKey(fixture)}`;
    const existing = entries.find(entry => entry.key === key);
    /* Ne jamais réarchiver un match que l'utilisateur a retiré du journal. */
    if (!existing) continue;
    const fresh = entryForFixture(fixture);
    if (!fresh) continue;
    const entry = {
      ...fresh,
      result: fresh.result || existing.result,
      archivedAt: existing.archivedAt,
      note: existing.note || fresh.note
    };
    entries = upsertJournal(entries, entry).entries;
  }
  const purged = purgeJournal(entries);
  state.journal = purged.entries;
  saveJournal();
}

function archiveEntry(key) {
  const entry = state.archiveRegistry.get(key);
  if (!entry) return;
  const result = upsertJournal(state.journal, entry);
  state.journal = result.entries;
  saveJournal();
  toast(result.added ? 'Rencontre archivée dans le journal' : 'Journal mis à jour');
  renderAll();
}

function renderJournal() {
  const stats = journalStats(state.journal);
  $('#journalSummary').innerHTML = `
    <span class="stat"><b>${stats.total}</b>rencontre(s)</span>
    <span class="stat green"><b>${stats.green}</b>vert(s)</span>
    <span class="stat red"><b>${stats.red}</b>rouge(s)</span>
    <span class="stat"><b>${stats.withResult}</b>résultat(s)</span>
    <span class="stat">Conservation : <b>${JOURNAL_TTL_DAYS} jours</b>puis purge automatique</span>`;
  if (!state.journal.length) {
    $('#journalList').innerHTML = '<p class="empty">Journal vide. Archivez une affiche, un duel ou un verdict de capture ; les résultats ESPN sont ensuite complétés automatiquement.</p>';
    return;
  }
  $('#journalList').innerHTML = state.journal.map((entry, index) => {
    const green = entry.verdict === 'GREEN';
    const archivedMs = Date.parse(entry.archivedAt);
    const expiry = Number.isFinite(archivedMs) ? new Date(archivedMs + TTL_MS).toISOString() : null;
    return `<article class="card ${green ? 'green' : 'red'}">
      <div class="card-head">
        <div><div class="match-title">${esc(entry.home)} – ${esc(entry.away)}</div>
        <div class="match-when">${entry.matchDate ? esc(formatDate(entry.matchDate, true)) : 'Analyse manuelle'}</div></div>
        <span class="verdict ${green ? 'green' : 'red'}">${green ? '🟢 VERT' : '🔴 ROUGE'}</span>
      </div>
      <p class="winner-line ${green ? 'green' : 'red'}">${esc(entry.label)}</p>
      ${entry.result ? `<p class="result-badge">Résultat ESPN : <b>${esc(entry.result.homeScore)} – ${esc(entry.result.awayScore)}</b>${entry.result.winner ? ` · vainqueur : ${esc(entry.result.winner)}` : ''}</p>` : '<p class="tiny muted">Résultat pas encore disponible.</p>'}
      <p class="journal-meta">Archivé le ${esc(formatDate(entry.archivedAt, true))}${expiry ? ` · purge prévue le ${esc(formatDate(expiry, true))}` : ''}</p>
      <div class="card-actions"><button class="ghost-btn danger" type="button" data-delete="${index}">Retirer</button></div>
    </article>`;
  }).join('');
}

function purgeAndRender() {
  const purged = purgeJournal(state.journal);
  state.journal = purged.entries;
  if (purged.removed) {
    saveJournal();
    renderJournal();
    toast(`${purged.removed} entrée(s) de plus de ${JOURNAL_TTL_DAYS} jours supprimée(s)`);
  }
}

/* ------------------------------- chargement ----------------------------- */
function validData(data) {
  return !!(data && Array.isArray(data.teams) && data.teams.length >= 2
    && (Array.isArray(data.fixtures) || Array.isArray(data.results)));
}

function setData(data, origin) {
  state.raw = data;
  state.origin = origin;
  state.prep = prepare(data);
  state.lastLoad = Date.now();
  syncJournalResults();
  renderAll();
}

async function loadData(force = false) {
  if (state.loading) return;
  state.loading = true;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  $('#dataStatus').textContent = offline ? 'Lecture hors ligne…' : 'Synchronisation ESPN…';
  try {
    for (const url of DATA_URLS) {
      try {
        const response = await fetch(url, { cache: force ? 'no-store' : 'default' });
        if (!response.ok) continue;
        const data = await response.json();
        if (!validData(data)) continue;
        state.raw = data;
        try { localStorage.setItem(LS.cache, JSON.stringify(data)); } catch { /* cache facultatif */ }
        setData(data, offline ? 'cache' : 'online');
        if (offline) toast('Hors ligne — instantané en cache', true);
        else if (force) toast('Données ESPN à jour');
        return;
      } catch { /* essai de l'URL suivante */ }
    }
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(LS.cache) || 'null'); } catch { /* cache illisible */ }
    if (validData(cached)) {
      setData(cached, 'cache');
      toast('Hors ligne — instantané en cache', true);
    } else {
      setData(FALLBACK_DATA, 'fallback');
      toast('Hors ligne — instantané embarqué', true);
    }
  } finally {
    state.loading = false;
  }
}

/* ------------------------------- rendu commun --------------------------- */
function teamStat(team, role = '') {
  if (!team) return '<div class="team-stat"><b>—</b></div>';
  return `<div class="team-stat ${role}"><b>${esc(team.name)}</b>
    <span class="nums">P ${fmt1(team.p)} · PE ${fmt1(team.pe)} · T ${fmt1(team.total)}${team.gp ? ` · ${team.gp} MJ` : ''}</span></div>`;
}

function checksList(checks) {
  return `<ul class="checks">${checks.map(check => `<li>${check.ok ? '<span class="ok">✓</span>' : '<span class="no">✕</span>'} ${esc(check.label)} <b>${esc(check.value)}</b> <span class="muted">(${esc(check.threshold)})</span></li>`).join('')}</ul>`;
}

function verdictCard(fixture, entry = null, { showArchive = true } = {}) {
  const verdict = fixture.verdict;
  if (!verdict) return '<article class="card red"><p>Données insuffisantes pour ce duel.</p></article>';
  const green = verdict.verdict === 'GREEN';
  const greenCandidate = verdict.candidates.find(candidate => candidate.ok);
  const homeRole = greenCandidate?.side === 'a' ? 'candidate' : greenCandidate?.side === 'b' ? 'opponent' : '';
  const awayRole = greenCandidate?.side === 'b' ? 'candidate' : greenCandidate?.side === 'a' ? 'opponent' : '';
  const key = entry?.key || (entryForFixture(fixture)?.key);
  const archived = key && state.journal.some(item => item.key === key);
  if (entry && key) state.archiveRegistry.set(key, entry);
  return `<article class="card ${green ? 'green' : 'red'}">
    <div class="card-head">
      <div><div class="match-title">${esc(teamName(fixture, 'home'))} – ${esc(teamName(fixture, 'away'))}</div>
      <div class="match-when">${fixture.date || fixture.kickoffUtc ? esc(fixtureWhen(fixture)) : 'Analyse manuelle'}</div></div>
      <span class="verdict ${green ? 'green' : 'red'}">${green ? '🟢 VERT' : '🔴 ROUGE'}</span>
    </div>
    <p class="winner-line ${green ? 'green' : 'red'}">${green ? `Vainqueur Net : <b>${esc(verdict.winner.name)}</b>` : 'Pas de vainqueur Net'}</p>
    <div class="teams-stats">${teamStat(fixture.home, homeRole)}${teamStat(fixture.away, awayRole)}</div>
    ${fixture.homeScore != null ? `<p class="result-badge">Résultat ESPN : <b>${esc(fixture.homeScore)} – ${esc(fixture.awayScore)}</b></p>` : ''}
    <details><summary>Détail des 6 conditions (les deux sens sont testés)</summary>
      ${verdict.candidates.map(candidate => `<div class="candidate-detail"><h3>${esc(candidate.winner.name)} comme candidat · ${candidate.passed}/6</h3>${checksList(candidate.checks)}</div>`).join('')}
    </details>
    ${showArchive && key ? `<div class="card-actions"><button class="ghost-btn ${archived ? 'done' : ''}" type="button" data-archive="${esc(key)}" ${archived ? 'disabled' : ''}>${archived ? '✓ Dans le journal' : '＋ Archiver la rencontre'}</button></div>` : ''}
  </article>`;
}

function upcomingFixtures() {
  if (!state.prep) return [];
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const end = start.getTime() + state.fixtureWindow * 86400000;
  return state.prep.fixtures.filter(fixture => {
    const ms = dateMs(fixture);
    return Number.isFinite(ms) && ms >= start.getTime() && ms < end;
  });
}

function renderVerdicts() {
  const all = upcomingFixtures();
  const filtered = all.filter(fixture => state.verdictFilter === 'all' || fixture.verdict?.verdict === state.verdictFilter);
  const green = all.filter(fixture => fixture.verdict?.verdict === 'GREEN').length;
  $('#verdictSummary').innerHTML = `
    <span class="stat green"><b>${green}</b>vert(s)</span>
    <span class="stat red"><b>${all.length - green}</b>rouge(s)</span>
    <span class="stat">${all.length} affiche(s) sur ${state.fixtureWindow} jours · heures UTC</span>`;
  const cards = filtered.map(fixture => verdictCard(fixture, entryForFixture(fixture))).join('');
  const recent = state.prep?.results.filter(result => state.verdictFilter === 'all' || result.verdict?.verdict === state.verdictFilter).slice(-12).reverse() || [];
  $('#verdictList').innerHTML = `${cards || '<p class="empty">Aucune affiche dans cette fenêtre ou avec ce filtre.</p>'}
    ${recent.length ? `<h2>Résultats ESPN récents</h2>${recent.map(result => verdictCard(result, entryForFixture(result))).join('')}` : ''}`;
}

function renderRankings() {
  if (!state.prep) return;
  const key = state.rankSort;
  const teams = [...state.prep.teams].sort((a, b) => {
    if (key === 'name') return a.name.localeCompare(b.name, 'fr');
    if (key === 'p') return b.p - a.p || a.name.localeCompare(b.name, 'fr');
    if (key === 'total') return a.total - b.total || a.name.localeCompare(b.name, 'fr');
    return a.pe - b.pe || a.name.localeCompare(b.name, 'fr');
  });
  const profile = team => {
    const low = 2 * team.totalNum < 456 * team.den && 2 * team.peNum <= 223 * team.den;
    const high = 2 * team.totalNum > 456 * team.den && 2 * team.peNum >= 229 * team.den;
    return low ? '<span class="profile-badge low">profil bas</span>' : high ? '<span class="profile-badge high">profil haut</span>' : '<span class="muted">—</span>';
  };
  $('#rankingsCard').innerHTML = `<div class="table-wrap" tabindex="0" role="region" aria-label="Classement NBA"><table class="rank-table">
    <thead><tr><th>Équipe</th><th>MJ</th><th>Bilan</th><th>P</th><th>PE</th><th>T = P + PE</th><th>Profil</th></tr></thead>
    <tbody>${teams.map(team => `<tr><td>${esc(team.name)}</td><td>${team.gp}</td><td>${team.w ?? '—'}–${team.l ?? '—'}</td><td>${fmt1(team.p)}</td><td>${fmt1(team.pe)}</td><td><b>${fmt1(team.total)}</b></td><td>${profile(team)}</td></tr>`).join('')}</tbody>
    </table></div><p class="tiny muted">Source : ${esc(state.raw.source || 'ESPN')} · P et PE sont des moyennes par match de saison.</p>`;
}

/* --------------------------------- duel --------------------------------- */
function teamOptions(selected = '') {
  const teams = [...(state.prep?.teams || [])].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return `<option value="">— choisir une équipe —</option>${teams.map(team => `<option value="${esc(team.id)}" ${team.id === selected ? 'selected' : ''}>${esc(team.name)} (${esc(team.abbr)})</option>`).join('')}`;
}

function fillTeamSelects() {
  if (!state.prep) return;
  const teams = state.prep.teams;
  if (!state.duelHome && teams[0]) state.duelHome = teams[0].id;
  if (!state.duelAway && teams[1]) state.duelAway = teams[1].id;
  for (const [selector, selected] of [['#duelHome', state.duelHome], ['#duelAway', state.duelAway], ['#capAName', $('#capAName')?.value || ''], ['#capBName', $('#capBName')?.value || '']]) {
    const element = $(selector);
    if (element) element.innerHTML = teamOptions(selected);
  }
  $('#duelBtn').disabled = !state.duelHome || !state.duelAway || state.duelHome === state.duelAway;
}

function renderDuel() {
  if (!state.duelResult) {
    $('#duelResult').innerHTML = '';
    return;
  }
  const { home, away, verdict } = state.duelResult;
  const fixture = { home, away, homeName: home.name, awayName: away.name, verdict };
  const entry = makeEntry({
    key: `duel:${home.id}|${away.id}`, kind: 'duel', home: home.name, away: away.name,
    verdict: verdict.verdict, winner: verdict.winner?.name || null, label: verdict.label,
    matchKey: `duel:${home.id}|${away.id}`, stats: statsFor(fixture)
  });
  $('#duelResult').innerHTML = verdictCard(fixture, entry);
}

function analyseDuel() {
  const home = state.prep?.teamsById[state.duelHome];
  const away = state.prep?.teamsById[state.duelAway];
  if (!home || !away || home.id === away.id) {
    toast('Choisissez deux équipes différentes', true);
    return;
  }
  const verdict = evaluatePair(home, away);
  state.duelResult = verdict ? { home, away, verdict } : null;
  renderDuel();
}

/* -------------------------------- capture ------------------------------- */
function updateCaptureTotals() {
  for (const side of ['A', 'B']) {
    const p = decimalValue($(`#cap${side}P`)?.value);
    const pe = decimalValue($(`#cap${side}PE`)?.value);
    $(`#cap${side}Total`).textContent = p != null && pe != null ? fmt1(p + pe) : '—';
  }
}

function invalidateCaptureVerdict() {
  state.capture.current = null;
  $('#captureVerdictBox').innerHTML = '';
  $('#captureJournalBtn').disabled = true;
  updateCaptureTotals();
}

function fillCaptureEntries(entries) {
  const fill = (side, entry) => {
    const select = $(`#cap${side}Name`);
    if (!entry) {
      select.value = '';
      $(`#cap${side}P`).value = '';
      $(`#cap${side}PE`).value = '';
      return;
    }
    if (entry.teamId && state.prep.teamsById[entry.teamId]) select.value = entry.teamId;
    $(`#cap${side}P`).value = entry.p ?? '';
    $(`#cap${side}PE`).value = entry.pe ?? '';
  };
  fill('A', entries[0]);
  fill('B', entries[1]);
  updateCaptureTotals();
}

function captureWarnings() {
  const warnings = state.capture.warnings || [];
  $('#captureWarnings').innerHTML = warnings.length ? `<ul>${warnings.map(warning => `<li>${esc(warning)}</li>`).join('')}</ul>` : '';
  $('#ocrRawBox').hidden = !state.capture.text;
  $('#ocrRawText').textContent = state.capture.text || '';
}

function renderCaptureVerdict() {
  const current = state.capture.current;
  if (!current) {
    $('#captureVerdictBox').innerHTML = '';
    $('#captureJournalBtn').disabled = true;
    return;
  }
  const { fixture, entry } = current;
  $('#captureVerdictBox').innerHTML = verdictCard(fixture, entry);
  const archived = state.journal.some(item => item.key === entry.key);
  $('#captureJournalBtn').disabled = archived;
  $('#captureJournalBtn').textContent = archived ? '✓ Dans le journal' : '＋ Archiver';
  state.archiveRegistry.set(entry.key, entry);
}

function calculateCaptureVerdict() {
  if (!state.prep) return;
  const a = state.prep.teamsById[$('#capAName').value];
  const b = state.prep.teamsById[$('#capBName').value];
  const ap = decimalValue($('#capAP').value), ae = decimalValue($('#capAPE').value);
  const bp = decimalValue($('#capBP').value), be = decimalValue($('#capBPE').value);
  if (!a || !b || a.id === b.id || [ap, ae, bp, be].some(value => value == null)) {
    toast('Sélectionnez deux équipes différentes et renseignez les quatre moyennes', true);
    return;
  }
  if ([ap, ae, bp, be].some(value => value < 0 || value > 300)) {
    toast('Les moyennes doivent être des valeurs plausibles (0 à 300)', true);
    return;
  }
  const entries = [
    { teamId: a.id, name: a.name, abbr: a.abbr, p: ap, pe: ae },
    { teamId: b.id, name: b.name, abbr: b.abbr, p: bp, pe: be }
  ];
  const verdict = verdictFromCapture(entries);
  if (verdict.error) {
    toast(verdict.error, true);
    return;
  }
  /* Les profils du verdict sont ceux des valeurs corrigées, pas ceux d'ESPN. */
  const fixture = { home: verdict.a, away: verdict.b, homeName: a.name, awayName: b.name, verdict };
  const entry = makeEntry({
    key: `capture:${a.id}|${b.id}|${new Date().toISOString().slice(0, 10)}`, kind: 'capture',
    home: a.name, away: b.name, verdict: verdict.verdict, winner: verdict.winner?.name || null,
    label: verdict.label, matchKey: `capture:${a.id}|${b.id}`, stats: statsFor(fixture),
    note: 'Verdict calculé à partir des moyennes corrigées de la capture Sofascore'
  });
  state.capture.current = { fixture, entry };
  renderCaptureVerdict();
}

function captureProgress(progress) {
  const box = $('#ocrProgress');
  box.hidden = false;
  const ratio = Math.max(0, Math.min(1, Number(progress.ratio || 0)));
  box.innerHTML = `<div>${esc(progress.phase || 'Lecture…')} · ${Math.round(ratio * 100)} %</div><div class="progress-bar"><span style="width:${ratio * 100}%"></span></div>`;
}

async function readCapture() {
  if (state.capture.busy) return;
  if (!state.capture.file && typeof window.__hoopnetOcr !== 'string') {
    toast('Choisissez d’abord une capture Sofascore', true);
    return;
  }
  state.capture.busy = true;
  $('#captureReadBtn').disabled = true;
  try {
    const { readImage } = await import('./ocr.mjs');
    const { text } = await readImage(state.capture.file, { onProgress: captureProgress });
    state.capture.text = text;
    const parsed = parseSofascoreText(text, state.prep?.teams || []);
    state.capture.entries = parsed.entries;
    state.capture.warnings = parsed.warnings;
    state.capture.rawLines = parsed.rawLines;
    fillCaptureEntries(parsed.entries);
    captureWarnings();
    invalidateCaptureVerdict();
    toast('Capture lue : vérifiez ou corrigez le tableau puis livrez le verdict');
  } catch (error) {
    toast(`Lecture impossible : ${error.message || error}`, true);
  } finally {
    state.capture.busy = false;
    $('#captureReadBtn').disabled = false;
    $('#ocrProgress').hidden = true;
  }
}

function handleCaptureFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    toast('Choisissez une image PNG, JPG ou WEBP', true);
    return;
  }
  state.capture.file = file;
  invalidateCaptureVerdict();
  $('#captureReadBtn').disabled = false;
  readCapture();
}

/* -------------------------------- rendu global -------------------------- */
function renderAll() {
  state.prep = prepare(state.raw);
  state.archiveRegistry = new Map();
  const origin = state.origin === 'online' ? 'en ligne' : state.origin === 'cache' ? 'cache local' : 'embarqué';
  const updated = state.raw.updatedAt ? formatDate(state.raw.updatedAt, true) : '—';
  $('#dataStatus').textContent = `NBA ${state.raw.season || ''} · ${state.prep.teams.length} équipes · MAJ ${updated} (${origin})`;
  $('#footStatus').textContent = `HoopNet ${state.raw.season || ''} — modèle descriptif, aucune garantie de gain. Jouez responsable.`;
  $('#infoSource').textContent = state.raw.source || state.raw.provider || '';
  $('#verdictFilter').value = state.verdictFilter;
  $('#fixtureWindow').value = String(state.fixtureWindow);
  $('#rankSort').value = state.rankSort;
  fillTeamSelects();
  renderVerdicts();
  renderRankings();
  renderDuel();
  renderJournal();
  renderCaptureVerdict();
  updateCaptureTotals();
}

function showTab(tab) {
  state.tab = tab;
  $$('.panel').forEach(panel => panel.classList.toggle('active', panel.id === `tab-${tab}`));
  $$('.tab').forEach(button => {
    const active = button.dataset.tab === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  savePrefs();
}

/* -------------------------------- événements ---------------------------- */
function bindEvents() {
  $$('.tab').forEach(button => { button.onclick = () => showTab(button.dataset.tab); });
  $('#refreshBtn').onclick = () => loadData(true);
  $('#verdictFilter').onchange = event => { state.verdictFilter = event.target.value; savePrefs(); renderVerdicts(); };
  $('#fixtureWindow').onchange = event => { state.fixtureWindow = Number(event.target.value); savePrefs(); renderVerdicts(); };
  $('#rankSort').onchange = event => { state.rankSort = event.target.value; savePrefs(); renderRankings(); };
  $('#duelHome').onchange = event => { state.duelHome = event.target.value; state.duelResult = null; savePrefs(); renderDuel(); fillTeamSelects(); };
  $('#duelAway').onchange = event => { state.duelAway = event.target.value; state.duelResult = null; savePrefs(); renderDuel(); fillTeamSelects(); };
  $('#duelBtn').onclick = analyseDuel;

  $('#captureInput').onchange = event => handleCaptureFile(event.target.files?.[0]);
  $('#captureReadBtn').onclick = readCapture;
  $('#captureManualBtn').onclick = () => { $('#capAName').focus(); };
  $('#captureVerdictBtn').onclick = calculateCaptureVerdict;
  $('#captureJournalBtn').onclick = () => {
    if (state.capture.current) archiveEntry(state.capture.current.entry.key);
  };
  for (const selector of ['#capAP', '#capAPE', '#capBP', '#capBPE']) {
    $(selector).addEventListener('input', event => {
      const side = selector.includes('capA') ? 'A' : 'B';
      const field = selector.endsWith('PE') ? 'pe' : 'p';
      const teamId = $(`#cap${side}Name`).value;
      let entry = state.capture.entries.find(item => item.teamId === teamId);
      if (!entry && teamId) {
        const team = state.prep?.teamsById[teamId];
        if (team) {
          entry = { teamId, id: teamId, name: team.name, abbr: team.abbr, p: null, pe: null };
          state.capture.entries.push(entry);
        }
      }
      if (entry) entry[field] = decimalValue(event.target.value);
      invalidateCaptureVerdict();
    });
  }
  for (const [selector, side] of [['#capAName', 'A'], ['#capBName', 'B']]) {
    $(selector).addEventListener('change', () => {
      const entry = state.capture.entries.find(item => item.teamId === $(selector).value);
      if (entry) {
        $(`#cap${side}P`).value = entry.p ?? '';
        $(`#cap${side}PE`).value = entry.pe ?? '';
      } else {
        $(`#cap${side}P`).value = '';
        $(`#cap${side}PE`).value = '';
      }
      invalidateCaptureVerdict();
    });
  }
  const dropzone = $('#dropzone');
  dropzone.addEventListener('dragover', event => { event.preventDefault(); dropzone.classList.add('drag'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
  dropzone.addEventListener('drop', event => {
    event.preventDefault();
    dropzone.classList.remove('drag');
    handleCaptureFile(event.dataTransfer?.files?.[0]);
  });
  document.addEventListener('paste', event => {
    if (state.tab !== 'capture') return;
    const file = [...(event.clipboardData?.files || [])].find(item => item.type.startsWith('image/'));
    if (file) { event.preventDefault(); handleCaptureFile(file); }
  });

  document.addEventListener('click', event => {
    const archive = event.target.closest('[data-archive]');
    if (archive) archiveEntry(archive.dataset.archive);
    const remove = event.target.closest('[data-delete]');
    if (remove) {
      state.journal.splice(Number(remove.dataset.delete), 1);
      saveJournal();
      renderJournal();
    }
  });
  $('#journalExportJson').onclick = () => download(`hoopnet-journal-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), retentionDays: JOURNAL_TTL_DAYS, entries: state.journal }, null, 2), 'application/json');
  $('#journalExportCsv').onclick = () => download(`hoopnet-journal-${new Date().toISOString().slice(0, 10)}.csv`, `\ufeff${toCsv(state.journal)}`, 'text/csv;charset=utf-8');
  $('#journalClear').onclick = () => {
    if (confirm('Vider le journal local ?')) { state.journal = []; saveJournal(); renderJournal(); }
  };

  window.addEventListener('online', () => loadData(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    purgeAndRender();
    loadData(true);
  });
  setInterval(() => { if (document.visibilityState === 'visible') loadData(true); }, REFRESH_MS);
  setInterval(purgeAndRender, 60 * 60 * 1000);
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register('./sw.js');
    registration.update().catch(() => undefined);
  } catch { /* l'application reste utilisable sans service worker */ }
}

/* -------------------------------- démarrage ----------------------------- */
loadPrefs();
loadJournal();
state.prep = prepare(state.raw);
bindEvents();
showTab(state.tab);
renderAll();
loadData(true);
registerServiceWorker();
