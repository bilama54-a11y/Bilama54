import {
  LEAGUES, leagueMeta, prepare, evaluateByIds, evaluateMatch, purgeJournal,
} from './engine.mjs';
import { parseCapture, similarity, stripAccents } from './capture.mjs';
import { FALLBACK_DATA } from './fallback.js';

'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const LS = { cache: 'vn_data_v1', journal: 'vn_journal_v1', prefs: 'vn_prefs_v1' };
const ESPN_BASE = 'https://site.web.api.espn.com/apis';

const DATA_URLS = [
  '../data/vainqueurnet-europe.json',
  './data.json',
  './data/vainqueurnet-europe.json',
  'https://raw.githubusercontent.com/bilama54-a11y/Bilama54/main/data/vainqueurnet-europe.json',
];

const state = {
  raw: null, prep: null, tab: 'verdicts', journal: [],
  fixtureLeague: '', fixtureWindow: 14, onlyWinners: false,
  duelLeague: '', duelHome: '', duelAway: '',
  capLeague: '', capHome: '', capAway: '',
  canInstall: false, origin: 'fallback', espnDirect: new Set(),
  lastDuel: null,
  purgedOnLoad: 0,
};
let deferredPrompt = null;

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt2 = v => (v == null || !isFinite(v)) ? '—' : nf2.format(v);
const fmtDate = iso => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return isNaN(d) ? esc(iso) : d.toLocaleDateString('fr-FR',
    { weekday: 'short', day: '2-digit', month: 'short' });
};
const todayStr = () => new Date().toISOString().slice(0, 10);
const addDaysStr = (base, days) => {
  const d = new Date(base + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const okMark = c => c ? '<span class="ok">✓</span>' : '<span class="no">✕</span>';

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
  toastTimer = setTimeout(() => { t.className = 'toast'; }, 3200);
}

/* ------------------------------- onglets ------------------------------- */
function showTab(tab) {
  state.tab = tab;
  ['verdicts', 'duel', 'capture', 'journal', 'ligues', 'install'].forEach(t => {
    const el = $('#tab-' + t);
    if (el) el.classList.toggle('active', t === tab);
  });
  $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  savePrefs();
}
$$('.tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

function savePrefs() {
  const { fixtureLeague, fixtureWindow, onlyWinners, tab } = state;
  try { localStorage.setItem(LS.prefs, JSON.stringify({ fixtureLeague, fixtureWindow, onlyWinners, tab })); } catch { }
}
function loadPrefs() {
  try { Object.assign(state, JSON.parse(localStorage.getItem(LS.prefs) || '{}')); } catch { }
  if (![7, 14].includes(Number(state.fixtureWindow))) state.fixtureWindow = 14;
}

/* ------------------------------- journal ------------------------------- */
function saveJournal() {
  try { localStorage.setItem(LS.journal, JSON.stringify(state.journal)); } catch { }
}
function loadJournal() {
  let raw = [];
  try {
    const v = JSON.parse(localStorage.getItem(LS.journal) || '[]');
    if (Array.isArray(v)) raw = v;
  } catch { }
  /* Purge automatique : rien n'est conservé au-delà de 7 jours. */
  const { entries, removed } = purgeJournal(raw, new Date());
  state.journal = entries;
  state.purgedOnLoad = removed;
  if (removed) saveJournal();
}
function journalPurgeNow() {
  const { entries, removed } = purgeJournal(state.journal, new Date());
  if (removed) {
    state.journal = entries;
    saveJournal();
    toast(`${removed} entrée(s) de plus de 7 jours supprimée(s) automatiquement`);
  }
  return removed;
}
function addToJournal(entry) {
  journalPurgeNow();
  const dup = state.journal.some(j =>
    j.league === entry.league && j.home === entry.home && j.away === entry.away
    && j.verdict === entry.verdict && (j.winnerName || '') === (entry.winnerName || ''));
  if (dup) { toast('Rencontre déjà au journal'); return false; }
  state.journal.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    finalHomeGoals: null, finalAwayGoals: null, outcome: '',
    ...entry,
  });
  saveJournal();
  renderJournal();
  toast('Ajouté au journal (conservé 7 jours)');
  return true;
}
function makeEntry({ leagueSlug, home, away, result, source, matchDate }) {
  const meta = leagueMeta(leagueSlug);
  return {
    date: matchDate || todayStr(),
    league: leagueSlug,
    leagueName: meta ? `${meta.name} (${meta.country})` : leagueSlug,
    home, away,
    verdict: result.status === 'winner' ? 'winner' : 'no-winner',
    winnerName: result.winner ? result.winner.name : null,
    winnerSide: result.winner ? result.winner.side : null,
    market: result.winner ? result.winner.market : null,
    passedCount: result.winner ? 6 : (result.bestCandidate ? result.bestCandidate.passedCount : 0),
    source,
  };
}
function outcomeFor(entry, hg, ag) {
  if (!entry.winnerSide) return '';
  const winnerGoals = entry.winnerSide === 'home' ? hg : ag;
  const oppGoals = entry.winnerSide === 'home' ? ag : hg;
  /* 1X / X2 : victoire ou match nul du vainqueur net = pari gagné. */
  return winnerGoals >= oppGoals ? 'gagné' : 'perdu';
}
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 800);
}

/* ------------------------------- données ------------------------------- */
function validData(j) {
  return !!(j && Array.isArray(j.teams) && j.teams.length >= 300
    && j.leagues && Object.keys(j.leagues).length >= 20);
}
function applyData(j, origin) {
  state.raw = j;
  state.origin = origin;
  state.prep = prepare(j);
  const lgCount = Object.keys(state.prep.leagues).length;
  $('#dataStatus').textContent =
    `ESPN · ${lgCount} championnats · ${j.teams.length} clubs · MAJ ${fmtDate(j.updatedAt || '')}`
    + (origin === 'cache' ? ' (cache hors-ligne)' : origin === 'fallback' ? ' (instantané embarqué)' : '');
  $('#footStatus').textContent =
    `${j.source || ''} — ${j.fixtures?.length || 0} affiches. Aucune garantie de gain, 18+.`;
  const srcEl = $('#installSource');
  if (srcEl) srcEl.textContent = j.source || '';
}
async function loadData(force) {
  $('#dataStatus').textContent = 'Synchronisation ESPN…';
  for (const url of DATA_URLS) {
    try {
      const r = await fetch(url, { cache: force ? 'no-store' : 'default' });
      if (!r.ok) continue;
      const j = await r.json();
      if (!validData(j)) continue;
      applyData(j, 'online');
      try { localStorage.setItem(LS.cache, JSON.stringify(j)); } catch { }
      renderAll();
      if (force) toast('Données ESPN à jour');
      return;
    } catch { /* URL suivante */ }
  }
  try {
    const cached = JSON.parse(localStorage.getItem(LS.cache) || 'null');
    if (validData(cached)) {
      applyData(cached, 'cache');
      renderAll();
      toast('Hors ligne — instantané en cache', true);
      return;
    }
  } catch { }
  applyData(FALLBACK_DATA, 'fallback');
  renderAll();
  toast('Hors ligne — instantané embarqué', true);
}

/* ------------------------------- verdicts ------------------------------- */
function condValueText(c) {
  switch (c.key) {
    case 'totalLower': return `T ${fmt2(c.wValue)} < T ${fmt2(c.oValue)}`;
    case 'totalBelowMean': return `T ${fmt2(c.wValue)} < 2μ ${fmt2(c.meanValue)}`;
    case 'bestDefense': return `BE ${fmt2(c.wValue)} < BE ${fmt2(c.oValue)}`;
    case 'winnerConcededMax': return `BE ${fmt2(c.wValue)} ≤ 1,2`;
    case 'opponentTotalAboveMean': return `T ${fmt2(c.oValue)} > 2μ ${fmt2(c.meanValue)}`;
    case 'opponentConcededMin': return `BE ${fmt2(c.oValue)} ≥ 1,7`;
    default: return '';
  }
}
function conditionsHtml(candidate) {
  if (!candidate) return '';
  return `<ol class="conds">${candidate.conditions.map(c =>
    `<li>${okMark(c.pass)} ${esc(c.label)} <span class="muted">(${esc(condValueText(c))})</span></li>`).join('')}</ol>`;
}
function profilesHtml(result) {
  const { homeProfile: h, awayProfile: a, lg } = result;
  if (!h || !a || !lg) return result.reason ? `<p class="muted">${esc(result.reason)}</p>` : '';
  const cell = (label, v, win) =>
    `<div><span class="stat-v${win ? ' win' : ''}">${fmt2(v)}</span><span class="stat-l">${label}</span></div>`;
  const sideWin = result.winner?.side;
  const rawLine = `<p class="muted">${esc(h.name)} : ${h.gf} but(s) marqué(s), ${h.ga} encaissé(s) en ${h.mp} match(s) · `
    + `${esc(a.name)} : ${a.gf} but(s) marqué(s), ${a.ga} encaissé(s) en ${a.mp} match(s). `
    + `Moyennes exactes (sans arrondi) — FotMob affiche les siennes à 1 décimale.</p>`;
  return `${rawLine}<div class="stats">
    ${cell(`BM/m ${esc(h.name)}`, h.bm, sideWin === 'home')}
    ${cell(`BE/m ${esc(h.name)}`, h.be, sideWin === 'home')}
    ${cell(`T ${esc(h.name)}`, h.total, sideWin === 'home')}
    ${cell(`BM/m ${esc(a.name)}`, a.bm, sideWin === 'away')}
    ${cell(`BE/m ${esc(a.name)}`, a.be, sideWin === 'away')}
    ${cell(`T ${esc(a.name)}`, a.total, sideWin === 'away')}
    ${cell('Moyenne ligue 2μ', lg.meanT, false)}
  </div>`;
}
function bannerHtml(result) {
  if (result.status === 'winner') {
    return `<div class="verdict-banner green">
      <div class="vb-title">✓ Vainqueur Net : ${esc(result.winner.name)}</div>
      <div class="vb-sub">On joue la victoire ou le match nul de ${esc(result.winner.name)} (${esc(result.winner.market)}) — les 6 conditions sont réunies.</div>
    </div>`;
  }
  const sub = result.status === 'insufficient'
    ? `${esc(result.reason)}`
    : 'Aucune équipe ne réunit les 6 conditions face à son adversaire.';
  return `<div class="verdict-banner red">
    <div class="vb-title">✕ Pas de vainqueur Net</div>
    <div class="vb-sub">${sub}</div>
  </div>`;
}
function badgeHtml(result) {
  if (result.status === 'winner') {
    return `<span class="verdict-badge green">✓ Vainqueur Net : ${esc(result.winner.name)} (${esc(result.winner.market)})</span>`;
  }
  return '<span class="verdict-badge red">✕ Pas de vainqueur Net</span>';
}
function inJournal(fx, result) {
  return state.journal.some(j => j.league === fx.league && j.home === fx.home && j.away === fx.away
    && j.verdict === (result.status === 'winner' ? 'winner' : 'no-winner'));
}

function renderFixtures() {
  const list = $('#fixturesList');
  const prep = state.prep;
  if (!prep) return;
  const start = todayStr();
  const end = addDaysStr(start, Number(state.fixtureWindow));
  let fixtures = (prep.fixtures || [])
    .filter(f => f.date >= start && f.date <= end)
    .filter(f => !state.fixtureLeague || f.league === state.fixtureLeague)
    .sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
  const evaluated = fixtures.map(f => ({ f, result: evaluateByIds(prep, f.league, f.homeId, f.awayId) }));
  const winners = evaluated.filter(x => x.result.status === 'winner').length;
  const shown = state.onlyWinners ? evaluated.filter(x => x.result.status === 'winner') : evaluated;
  $('#fixturesSummary').innerHTML =
    `<span class="pill">${evaluated.length} affiche(s) évaluée(s)</span>`
    + `<span class="pill win">${winners} vainqueur(s) net(s)</span>`
    + `<span class="pill lose">${evaluated.length - winners} sans vainqueur net</span>`;
  if (!shown.length) {
    list.innerHTML = `<div class="empty">${evaluated.length
      ? 'Aucun vainqueur net sur la fenêtre.'
      : 'Aucune affiche sur la fenêtre — les données ESPN publiées sont peut-être expirées, réessaie ⟳.'}</div>`;
    return;
  }
  list.innerHTML = shown.map(({ f, result }) => {
    const meta = leagueMeta(f.league);
    const cand = result.status === 'winner'
      ? result.candidates[result.winner.side]
      : result.bestCandidate;
    const already = inJournal(f, result);
    return `<article class="card ${result.status === 'winner' ? 'v-win' : 'v-lose'}">
      <div class="match-head">${badgeHtml(result)}
        <span class="match-when">${esc(fmtDate(f.date))} ${esc(f.time || '')}</span></div>
      <h3>${esc(f.home)} <span class="vs">–</span> ${esc(f.away)}</h3>
      <p class="match-league">${esc(meta ? `${meta.name} · ${meta.country}` : f.league)}${f.round ? ` · ${esc(f.round)}` : ''}</p>
      ${profilesHtml(result)}
      <details>
        <summary>${result.status === 'winner'
          ? `Les 6 conditions de ${esc(result.winner.name)}`
          : cand ? `Le plus proche : ${esc(cand.team.name)} (${cand.passedCount}/6 conditions)` : 'Détail'}</summary>
        ${conditionsHtml(cand)}
        ${result.status !== 'winner' && cand ? `<p class="muted">${esc(cand.team.name)} échoue à ${6 - cand.passedCount} condition(s) — pas de pari.</p>` : ''}
      </details>
      <button class="ghost-btn ${already ? 'done' : ''} js-add-journal" type="button"
        data-league="${esc(f.league)}" data-home="${esc(f.home)}" data-away="${esc(f.away)}"
        data-homeid="${esc(f.homeId)}" data-awayid="${esc(f.awayId)}" data-date="${esc(f.date)}" ${already ? 'disabled' : ''}>
        ${already ? '✓ Au journal' : '＋ Ajouter au journal'}
      </button>
    </article>`;
  }).join('');
}

/* ------------------------------- sélections ------------------------------- */
function fillLeagueSelect(select, selected) {
  if (!select) return;
  const available = LEAGUES.filter(l => state.prep?.leagues?.[l.slug] || state.prep?.teamsByLeague?.get(l.slug)?.length);
  select.innerHTML = available.map(l =>
    `<option value="${esc(l.slug)}">${esc(l.name)} — ${esc(l.country)}</option>`).join('');
  if (selected && available.some(l => l.slug === selected)) select.value = selected;
}
function fillTeamSelect(select, league, selectedId) {
  if (!select) return;
  const teams = state.prep?.teamsByLeague?.get(league) || [];
  select.innerHTML = teams.map(t =>
    `<option value="${esc(t.id)}">${esc(t.name)} (${t.mp} MJ)</option>`).join('');
  if (selectedId && teams.some(t => t.id === selectedId)) select.value = selectedId;
}
function syncDuelSelects(keep = true) {
  const lg = keep ? ($('#duelLeague').value || state.duelLeague) : '';
  fillLeagueSelect($('#duelLeague'), lg || state.duelLeague || 'eng.1');
  const slug = $('#duelLeague').value;
  state.duelLeague = slug;
  const teams = state.prep?.teamsByLeague?.get(slug) || [];
  fillTeamSelect($('#duelHome'), slug, keep ? state.duelHome : '');
  fillTeamSelect($('#duelAway'), slug, keep ? state.duelAway : '');
  if (!keep || !teams.some(t => t.id === $('#duelHome').value)) {
    $('#duelHome').value = teams[0]?.id || '';
  }
  if (!keep || !teams.some(t => t.id === $('#duelAway').value) || $('#duelAway').value === $('#duelHome').value) {
    $('#duelAway').value = (teams.find(t => t.id !== $('#duelHome').value)?.id) || '';
  }
  state.duelHome = $('#duelHome').value;
  state.duelAway = $('#duelAway').value;
}
function syncCapSelects() {
  fillLeagueSelect($('#capLeague'), state.capLeague || '');
  const slug = $('#capLeague').value;
  state.capLeague = slug;
  fillTeamSelect($('#capHome'), slug, state.capHome);
  fillTeamSelect($('#capAway'), slug, state.capAway);
  state.capHome = $('#capHome').value;
  state.capAway = $('#capAway').value;
}

function evaluateAndShow({ league, homeId, awayId, bannerEl, detailEl, source, autoJournal = false }) {
  const result = evaluateByIds(state.prep, league, homeId, awayId);
  const homeTeam = state.prep.teamsByKey.get(`${league}:${homeId}`);
  const awayTeam = state.prep.teamsByKey.get(`${league}:${awayId}`);
  $(bannerEl).innerHTML = bannerHtml(result);
  const cand = result.status === 'winner' ? result.candidates[result.winner.side] : result.bestCandidate;
  $(detailEl).innerHTML = `<article class="card">
    ${profilesHtml(result)}
    ${cand ? `<h3>Conditions ${result.status === 'winner' ? 'de' : 'les plus proches pour'} ${esc(cand.team.name)} (${cand.passedCount}/6)</h3>${conditionsHtml(cand)}` : ''}
    ${homeTeam && awayTeam ? `<button class="ghost-btn js-add-journal" type="button" data-source="${esc(source)}"
      data-league="${esc(league)}" data-home="${esc(homeTeam.name)}" data-away="${esc(awayTeam.name)}"
      data-homeid="${esc(homeId)}" data-awayid="${esc(awayId)}">＋ Ajouter au journal</button>` : ''}
  </article>`;
  if (autoJournal && homeTeam && awayTeam) {
    addToJournal(makeEntry({ leagueSlug: league, home: homeTeam.name, away: awayTeam.name, result, source }));
  }
  return result;
}

/* ------------------------------- ESPN direct ------------------------------- */
function espnStat(stats, names) {
  const byName = new Map();
  for (const s of stats || []) {
    const key = stripAccents(s.name || s.displayName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (key) byName.set(key, s.value);
  }
  for (const n of names) {
    const v = byName.get(stripAccents(n).toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (v != null) return Math.round(Number(v)) || 0;
  }
  return 0;
}
const slugifyName = name => stripAccents(name || '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

async function fetchEspnLeague(slug) {
  const res = await fetch(`${ESPN_BASE}/v2/sports/soccer/${slug}/standings`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const payload = await res.json();
  const entries = payload?.children?.[0]?.standings?.entries || payload?.standings?.entries || [];
  if (!Array.isArray(entries) || entries.length < 10) throw new Error('classement incomplet');
  const used = new Set((state.raw.teams || []).filter(t => t.league !== slug).map(t => t.id));
  const teams = entries.map(e => {
    const tm = e.team || {};
    const st = e.stats || [];
    let id = slugifyName(tm.displayName || tm.name || '?');
    const base = id; let i = 2;
    while (used.has(id)) { id = `${base}-${i}`; i += 1; }
    used.add(id);
    return {
      id, league: slug, espnId: String(tm.id || ''),
      name: tm.displayName || tm.name || '?',
      short: String(tm.abbreviation || '').slice(0, 4).toUpperCase(),
      rank: null,
      mp: espnStat(st, ['gamesPlayed', 'played', 'games']),
      w: espnStat(st, ['wins']),
      d: espnStat(st, ['ties', 'draws']),
      l: espnStat(st, ['losses']),
      gf: espnStat(st, ['pointsFor', 'goalsFor', 'goalsScored']),
      ga: espnStat(st, ['pointsAgainst', 'goalsAgainst', 'goalsConceded']),
      pts: espnStat(st, ['points']),
      cs: 0, home: null, away: null, form: '',
    };
  }).filter(t => t.mp > 0);
  if (!teams.length) throw new Error('aucune équipe avec matchs joués');
  /* Remplace la ligue dans l'instantané et recolle les affiches par le nom. */
  state.raw.teams = (state.raw.teams || []).filter(t => t.league !== slug).concat(teams);
  const byNorm = new Map(teams.map(t => [stripAccents(t.name).toLowerCase(), t]));
  const bestByName = name => {
    const key = stripAccents(name || '').toLowerCase();
    if (byNorm.has(key)) return byNorm.get(key);
    let best = null; let score = 0.8;
    for (const t of teams) {
      const s = similarity(name, t.name);
      if (s > score) { score = s; best = t; }
    }
    return best;
  };
  state.raw.fixtures = (state.raw.fixtures || []).map(f => {
    if (f.league !== slug) return f;
    const h = bestByName(f.home); const a = bestByName(f.away);
    return h && a ? { ...f, home: h.name, away: a.name, homeId: h.id, awayId: a.id } : f;
  });
  const old = state.raw.teams;
  state.prep = prepare(state.raw);
  state.raw.teams = old;
  state.espnDirect.add(slug);
  const nowTime = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('#dataStatus').textContent =
    `ESPN · ${Object.keys(state.prep.leagues).length} championnats · ${state.raw.teams.length} clubs`
    + ` · ${leagueMeta(slug)?.name || slug} rechargée en direct à ${nowTime}`;
}

/* ------------------------------- journal (rendu) ------------------------------- */
function renderJournal() {
  const badge = $('#journalBadge');
  badge.hidden = !state.journal.length;
  badge.textContent = state.journal.length;
  const list = $('#journalList');
  const greens = state.journal.filter(j => j.verdict === 'winner');
  const scored = state.journal.filter(j => j.outcome);
  const won = scored.filter(j => j.outcome === 'gagné').length;
  const lost = scored.filter(j => j.outcome === 'perdu').length;
  $('#journalSummary').innerHTML =
    `<span class="pill">${state.journal.length} entrée(s) — purge auto après 7 jours</span>`
    + `<span class="pill win">${greens.length} verdict(s) vert(s)</span>`
    + `<span class="pill">${scored.length} résultat(s) saisi(s)</span>`
    + (scored.length ? `<span class="pill win">${won} gagné(s)</span><span class="pill lose">${lost} perdu(s)</span>` : '');
  if (!state.journal.length) {
    list.innerHTML = '<div class="empty">Journal vide. Ajoute une rencontre depuis « Verdicts », « Mon duel » ou « Capture FotMob ».</div>';
    return;
  }
  const sorted = [...state.journal].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  list.innerHTML = sorted.map(j => {
    const isWin = j.verdict === 'winner';
    const del = new Date(new Date(j.createdAt).getTime() + 7 * 24 * 3600 * 1000);
    return `<article class="card ${isWin ? 'v-win' : 'v-lose'}">
      <div class="match-head">
        ${isWin
          ? `<span class="verdict-badge green">✓ ${esc(j.winnerName)} (${esc(j.market || '')})</span>`
          : '<span class="verdict-badge red">✕ Pas de vainqueur Net</span>'}
        <span class="match-when">archivé le ${esc(fmtDate(j.createdAt))}</span>
      </div>
      <h3>${esc(j.home)} <span class="vs">–</span> ${esc(j.away)}</h3>
      <p class="match-league">${esc(j.leagueName || j.league)} · par ${esc(j.source || '')}
        · ${j.passedCount != null ? `${j.passedCount}/6 conditions` : ''}</p>
      <div class="journal-score">
        <label>Score final
          <input type="number" min="0" max="20" class="js-fhg" data-id="${esc(j.id)}" value="${j.finalHomeGoals ?? ''}" aria-label="Buts domicile" />
        </label> –
        <input type="number" min="0" max="20" class="js-fag" data-id="${esc(j.id)}" value="${j.finalAwayGoals ?? ''}" aria-label="Buts extérieur" />
        <button class="ghost-btn js-save-score" type="button" data-id="${esc(j.id)}">Enregistrer le résultat</button>
        ${j.outcome ? `<span class="journal-outcome ${esc(j.outcome)}">${esc(j.outcome)}</span>` : ''}
        <button class="ghost-btn danger js-del-entry" type="button" data-id="${esc(j.id)}">Supprimer</button>
      </div>
      <p class="muted">Suppression automatique le ${esc(fmtDate(del.toISOString()))} (7 jours après archivage).</p>
    </article>`;
  }).join('');
}

/* ------------------------------- ligues ------------------------------- */
function renderLeagues() {
  const el = $('#leaguesList');
  if (!state.prep) return;
  el.innerHTML = LEAGUES.map(l => {
    const lg = state.prep.leagues[l.slug];
    if (!lg) {
      return `<article class="card"><h3>${esc(l.name)}</h3>
        <p class="match-league">${esc(l.country)} · ${esc(l.tier)}</p>
        <p class="muted">Données en attente de la prochaine collecte ESPN.</p></article>`;
    }
    const direct = state.espnDirect.has(l.slug) ? ' · rechargée en direct depuis ESPN' : '';
    return `<article class="card ${state.espnDirect.has(l.slug) ? 'v-win' : ''}">
      <h3>${esc(lg.name)}</h3>
      <p class="match-league">${esc(lg.country)} · ${esc(lg.tier)} · source : ${esc(lg.source || state.raw.source || 'ESPN')}${direct}</p>
      <div class="stats">
        <div><span class="stat-v">${fmt2(lg.meanT)}</span><span class="stat-l">Moyenne T = 2μ</span></div>
        <div><span class="stat-v">${fmt2(lg.mu)}</span><span class="stat-l">μ buts/équipe/match</span></div>
        <div><span class="stat-v">${lg.teamsCount}</span><span class="stat-l">clubs</span></div>
        <div><span class="stat-v">${lg.matchesPlayed}</span><span class="stat-l">matchs joués</span></div>
      </div>
    </article>`;
  }).join('');
}

function renderAll() {
  if (!state.prep) return;
  fillLeagueSelect($('#fixtureLeague'), '');
  if (state.fixtureLeague) $('#fixtureLeague').value = state.fixtureLeague;
  $('#fixtureWindow').value = String(state.fixtureWindow);
  $('#onlyWinners').checked = !!state.onlyWinners;
  syncDuelSelects(true);
  syncCapSelects();
  renderFixtures();
  renderJournal();
  renderLeagues();
}

/* ------------------------------- événements ------------------------------- */
$('#refreshBtn').addEventListener('click', () => loadData(true));
$('#fixtureLeague').addEventListener('change', e => {
  state.fixtureLeague = e.target.value; renderFixtures(); savePrefs();
});
$('#fixtureWindow').addEventListener('change', e => {
  state.fixtureWindow = Number(e.target.value); renderFixtures(); savePrefs();
});
$('#onlyWinners').addEventListener('change', e => {
  state.onlyWinners = e.target.checked; renderFixtures(); savePrefs();
});

$('#duelLeague').addEventListener('change', () => { state.duelHome = ''; state.duelAway = ''; syncDuelSelects(false); });
$('#duelHome').addEventListener('change', e => { state.duelHome = e.target.value; });
$('#duelAway').addEventListener('change', e => { state.duelAway = e.target.value; });
$('#duelSwap').addEventListener('click', () => {
  const h = $('#duelHome').value;
  $('#duelHome').value = $('#duelAway').value;
  $('#duelAway').value = h;
  state.duelHome = $('#duelHome').value;
  state.duelAway = $('#duelAway').value;
});
$('#duelRun').addEventListener('click', () => {
  if (!state.prep) return toast('Données pas encore chargées', true);
  state.lastDuel = evaluateAndShow({
    league: $('#duelLeague').value, homeId: $('#duelHome').value, awayId: $('#duelAway').value,
    bannerEl: '#duelVerdict', detailEl: '#duelDetail', source: 'duel manuel',
  });
});
$('#duelEspn').addEventListener('click', async () => {
  const slug = $('#duelLeague').value;
  const btn = $('#duelEspn');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Connexion ESPN…';
  try {
    const keepHome = state.prep.teamsByKey.get(`${slug}:${$('#duelHome').value}`)?.name;
    const keepAway = state.prep.teamsByKey.get(`${slug}:${$('#duelAway').value}`)?.name;
    await fetchEspnLeague(slug);
    const findByName = name => (state.prep.teamsByLeague.get(slug) || [])
      .find(t => stripAccents(t.name).toLowerCase() === stripAccents(name || '').toLowerCase());
    state.duelHome = findByName(keepHome)?.id || '';
    state.duelAway = findByName(keepAway)?.id || '';
    syncDuelSelects(true);
    renderFixtures();
    renderLeagues();
    toast(`Ligue rechargée depuis ESPN (${leagueMeta(slug)?.name || slug})`);
  } catch (err) {
    toast(`ESPN direct indisponible (${err.message}) — instantané publié conservé`, true);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
});

/* Journal : boutons d'ajout (délégation, toutes les vues) */
document.addEventListener('click', e => {
  const addBtn = e.target.closest('.js-add-journal');
  if (addBtn && state.prep) {
    const { league, home, away, homeid, awayid, date, source } = addBtn.dataset;
    const result = evaluateByIds(state.prep, league, homeid, awayid);
    addToJournal(makeEntry({
      leagueSlug: league, home, away, result,
      source: source || 'affiches', matchDate: date || undefined,
    }));
    if (addBtn.closest('#fixturesList')) renderFixtures();
    return;
  }
  const saveBtn = e.target.closest('.js-save-score');
  if (saveBtn) {
    const id = saveBtn.dataset.id;
    const entry = state.journal.find(j => j.id === id);
    if (!entry) return;
    const hg = Number($(`.js-fhg[data-id="${CSS.escape(id)}"]`)?.value);
    const ag = Number($(`.js-fag[data-id="${CSS.escape(id)}"]`)?.value);
    if (!Number.isFinite(hg) || !Number.isFinite(ag) || hg < 0 || ag < 0) {
      toast('Saisis un score final valide', true);
      return;
    }
    entry.finalHomeGoals = hg;
    entry.finalAwayGoals = ag;
    entry.outcome = outcomeFor(entry, hg, ag);
    saveJournal();
    renderJournal();
    toast(entry.outcome ? `Résultat enregistré : ${entry.outcome}` : 'Résultat enregistré');
    return;
  }
  const delBtn = e.target.closest('.js-del-entry');
  if (delBtn) {
    state.journal = state.journal.filter(j => j.id !== delBtn.dataset.id);
    saveJournal();
    renderJournal();
    renderFixtures();
  }
});

$('#journalExportJson').addEventListener('click', () => {
  download(`vainqueur-net-journal-${todayStr()}.json`,
    JSON.stringify(state.journal, null, 2), 'application/json');
});
$('#journalExportCsv').addEventListener('click', () => {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Date archivage', 'Date match', 'Ligue', 'Domicile', 'Extérieur',
    'Verdict', 'Vainqueur net', 'Marché', 'Conditions', 'Score final', 'Résultat', 'Source'].join(';')];
  for (const j of state.journal) {
    rows.push([j.createdAt, j.date, j.leagueName || j.league, j.home, j.away,
      j.verdict === 'winner' ? 'Vainqueur Net' : 'Pas de vainqueur Net',
      j.winnerName || '', j.market || '', `${j.passedCount ?? ''}/6`,
      j.finalHomeGoals == null ? '' : `${j.finalHomeGoals} - ${j.finalAwayGoals}`,
      j.outcome || '', j.source || ''].map(q).join(';'));
  }
  download(`vainqueur-net-journal-${todayStr()}.csv`, '\ufeff' + rows.join('\n'), 'text/csv;charset=utf-8');
});
$('#journalClear').addEventListener('click', () => {
  if (!state.journal.length) return toast('Journal déjà vide');
  if (!window.confirm('Vider tout le journal ? Cette action est immédiate.')) return;
  state.journal = [];
  saveJournal();
  renderJournal();
  renderFixtures();
});

/* ------------------------------- capture ------------------------------- */
async function handleCaptureFile(file) {
  if (!file) return;
  if (!String(file.type || '').startsWith('image/')) {
    toast('Choisis une image de capture d’écran', true);
    return;
  }
  if (!state.prep) { toast('Données pas encore chargées', true); return; }
  const progress = $('#captureProgress');
  const bar = $('#captureBar');
  bar.hidden = false;
  progress.textContent = 'Préparation de la lecture…';
  try {
    const { readImage } = await import('./ocr.mjs');
    const { text, stub } = await readImage(file, {
      onProgress: ({ phase, ratio }) => {
        if (ratio != null) bar.value = ratio;
        progress.textContent = `${phase || 'Lecture'}… ${ratio != null ? Math.round(ratio * 100) + ' %' : ''}`;
      },
    });
    $('#capRaw').textContent = text || '(aucun texte lu)';
    $('#capRawWrap').hidden = false;
    progress.textContent = stub ? 'Lecture (mode test).' : 'Lecture terminée.';
    const parsed = parseCapture(text, state.raw.teams, LEAGUES);
    const league = parsed.leagueSlug
      || parsed.home?.team?.league || parsed.away?.team?.league || '';
    if (league) {
      state.capLeague = league;
      $('#capLeague').value = league;
      syncCapSelects();
    }
    if (parsed.home?.team) state.capHome = parsed.home.team.id;
    if (parsed.away?.team) state.capAway = parsed.away.team.id;
    syncCapSelects();
    const found = [];
    if (parsed.home?.team) found.push(`domicile : ${parsed.home.team.name}`);
    if (parsed.away?.team) found.push(`extérieur : ${parsed.away.team.name}`);
    progress.textContent = found.length
      ? `Trouvé — ${found.join(' · ')}. Vérifie puis « Analyser la capture ».`
      : 'Aucune équipe retrouvée dans la capture : saisis les équipes à la main ci-dessous.';
  } catch (err) {
    progress.textContent = '';
    toast(`Lecture OCR impossible (${err.message}) — saisis les équipes à la main`, true);
  } finally {
    bar.hidden = true;
    bar.value = 0;
  }
}
const dropZone = $('#dropZone');
$('#captureFile').addEventListener('change', e => handleCaptureFile(e.target.files?.[0]));
['dragenter', 'dragover'].forEach(ev => dropZone.addEventListener(ev, e => {
  e.preventDefault(); dropZone.classList.add('over');
}));
['dragleave', 'drop'].forEach(ev => dropZone.addEventListener(ev, e => {
  e.preventDefault(); dropZone.classList.remove('over');
}));
dropZone.addEventListener('drop', e => handleCaptureFile(e.dataTransfer?.files?.[0]));
dropZone.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#captureFile').click(); }
});
$('#capLeague').addEventListener('change', () => {
  state.capLeague = $('#capLeague').value;
  state.capHome = ''; state.capAway = '';
  syncCapSelects();
});
$('#capRun').addEventListener('click', () => {
  if (!state.prep) return toast('Données pas encore chargées', true);
  if ($('#capHome').value === $('#capAway').value) return toast('Choisis deux équipes différentes', true);
  evaluateAndShow({
    league: $('#capLeague').value, homeId: $('#capHome').value, awayId: $('#capAway').value,
    bannerEl: '#capVerdict', detailEl: '#capDetail', source: 'capture FotMob', autoJournal: true,
  });
});

/* ------------------------------- installation PWA ------------------------------- */
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  $('#installBtn').hidden = false;
});
$('#installBtn').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('#installBtn').hidden = true;
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => { });
}

/* ------------------------------- démarrage ------------------------------- */
loadPrefs();
loadJournal();
if (state.purgedOnLoad) {
  setTimeout(() => toast(`${state.purgedOnLoad} entrée(s) de plus de 7 jours supprimée(s) automatiquement`), 600);
}
showTab(['verdicts', 'duel', 'capture', 'journal', 'ligues', 'install'].includes(state.tab) ? state.tab : 'verdicts');
loadData(false);
