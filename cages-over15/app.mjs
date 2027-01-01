import {
  LEAGUES, leagueMeta, prepare, evaluateByIds, evaluateMatch, purgeJournal, SEUIL_BM,
} from './engine.mjs';
import { parseCapture } from './capture.mjs';
import { FALLBACK_DATA } from './fallback.js';

'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf3 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const LS = { cache: 'co15_data_v1', journal: 'co15_journal_v1', prefs: 'co15_prefs_v1' };
const MARKET = 'Over 1.5 but';

const DATA_URLS = [
  '../data/cages-over15-europe.json',
  './data.json',
  './data/cages-over15-europe.json',
  'https://raw.githubusercontent.com/bilama54-a11y/Bilama54/main/data/cages-over15-europe.json',
];

const state = {
  raw: null, prep: null, tab: 'verdicts', journal: [],
  fixtureLeague: '', fixtureWindow: 14, onlyBets: false,
  duelLeague: '', duelHome: '', duelAway: '',
  capLeague: '', capHome: '', capAway: '',
  origin: 'fallback',
  lastDuel: null,
  purgedOnLoad: 0,
};
let deferredPrompt = null;

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt2 = v => (v == null || !isFinite(v)) ? '—' : nf2.format(v);
const fmt3 = v => (v == null || !isFinite(v)) ? '—' : nf3.format(v);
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
const TABS = ['verdicts', 'duel', 'capture', 'journal', 'ligues', 'install'];
function showTab(tab) {
  state.tab = tab;
  TABS.forEach(t => {
    const el = $('#tab-' + t);
    if (el) el.classList.toggle('active', t === tab);
  });
  $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  savePrefs();
}
$$('.tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

function savePrefs() {
  const { fixtureLeague, fixtureWindow, onlyBets, tab } = state;
  try { localStorage.setItem(LS.prefs, JSON.stringify({ fixtureLeague, fixtureWindow, onlyBets, tab })); } catch { }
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
    && j.verdict === entry.verdict);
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
  const bet = result.status === 'bet';
  return {
    date: matchDate || todayStr(),
    league: leagueSlug,
    leagueName: meta ? `${meta.name} (${meta.country})` : leagueSlug,
    home, away,
    verdict: bet ? 'bet' : 'no-bet',
    market: bet ? MARKET : null,
    passedCount: result.conditions.filter(c => c.pass).length,
    conditionsCount: result.conditions.length,
    source,
  };
}
/* Over 1.5 but : gagné si le total de buts du match est strictement supérieur à 1,5. */
function outcomeFor(entry, hg, ag) {
  if (entry.verdict !== 'bet') return '';
  return (hg + ag) > 1.5 ? 'gagné' : 'perdu';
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
    `open-matchday · ${lgCount} championnats · ${j.teams.length} clubs · MAJ ${fmtDate(j.updatedAt || '')}`
    + (origin === 'cache' ? ' (cache hors-ligne)' : origin === 'fallback' ? ' (instantané embarqué)' : '');
  $('#footStatus').textContent =
    `${j.source || ''} — ${j.fixtures?.length || 0} affiches. Aucune garantie de gain, 18+.`;
  const srcEl = $('#installSource');
  if (srcEl) srcEl.textContent = j.source || '';
}
async function loadData(force) {
  $('#dataStatus').textContent = 'Synchronisation des données…';
  for (const url of DATA_URLS) {
    try {
      const r = await fetch(url, { cache: force ? 'no-store' : 'default' });
      if (!r.ok) continue;
      const j = await r.json();
      if (!validData(j)) continue;
      applyData(j, 'online');
      try { localStorage.setItem(LS.cache, JSON.stringify(j)); } catch { }
      renderAll();
      if (force) toast('Données à jour');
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

/* ------------------------------- affichage des verdicts ------------------------------- */
function condValueText(c) {
  const v = c.values || {};
  switch (c.key) {
    case 'bmHome': return `BM/m ${fmt2(v.value)}`;
    case 'bmAway': return `BM/m ${fmt2(v.value)}`;
    case 'csSum': return `X ${fmt3(v.X)} + Y ${fmt3(v.Y)} = ${fmt3(v.sum)} < Z ${fmt3(v.Z)}`;
    default: return '';
  }
}
function conditionsHtml(result) {
  if (!result.conditions?.length) return '';
  return `<ol class="conds">${result.conditions.map(c =>
    `<li>${okMark(c.pass)} ${esc(c.label)} <span class="muted">(${esc(condValueText(c))})</span></li>`).join('')}</ol>`;
}
function profilesHtml(result) {
  const { homeProfile: h, awayProfile: a, lg } = result;
  if (!h || !a || !lg) return result.reason ? `<p class="muted">${esc(result.reason)}</p>` : '';
  const cell = (label, v, ok) =>
    `<div><span class="stat-v${ok ? ' win' : ''}">${label.fmt(v)}</span><span class="stat-l">${label.text}</span></div>`;
  const rawLine = `<p class="muted">${esc(h.name)} : ${h.gf} but(s) marqué(s), ${h.cs} cage(s) inviolée(s) en ${h.mp} match(s) · `
    + `${esc(a.name)} : ${a.gf} but(s) marqué(s), ${a.cs} cage(s) inviolée(s) en ${a.mp} match(s). `
    + `Moyennes exactes (sans arrondi).</p>`;
  return `${rawLine}<div class="stats">
    ${cell({ text: `BM/m ${esc(h.name)}`, fmt: fmt2 }, h.bm, h.bm > SEUIL_BM)}
    ${cell({ text: `X = CS/m ${esc(h.name)}`, fmt: fmt3 }, h.csPerMatch, false)}
    ${cell({ text: `BM/m ${esc(a.name)}`, fmt: fmt2 }, a.bm, a.bm > SEUIL_BM)}
    ${cell({ text: `Y = CS/m ${esc(a.name)}`, fmt: fmt3 }, a.csPerMatch, false)}
    ${cell({ text: 'Z = CS/m du championnat', fmt: fmt3 }, lg.csPerMatch, false)}
    ${cell({ text: 'X + Y', fmt: fmt3 }, result.sumCS, result.sumCS != null && result.sumCS < lg.csPerMatch)}
  </div>`;
}
function bannerHtml(result) {
  if (result.status === 'bet') {
    return `<div class="verdict-banner green">
      <div class="vb-title">✓ ${MARKET}</div>
      <div class="vb-sub">Les deux équipes marquent plus de 1,4 but/match et X + Y &lt; Z : on joue Over 1.5 but dans ce match.</div>
    </div>`;
  }
  const sub = result.status === 'insufficient'
    ? esc(result.reason)
    : 'Au moins une des trois conditions n’est pas réunie.';
  return `<div class="verdict-banner red">
    <div class="vb-title">✕ Pas de pari</div>
    <div class="vb-sub">${sub}</div>
  </div>`;
}
function badgeHtml(result) {
  if (result.status === 'bet') return `<span class="verdict-badge green">✓ ${MARKET}</span>`;
  return '<span class="verdict-badge red">✕ Pas de pari</span>';
}
function inJournal(fx, result) {
  return state.journal.some(j => j.league === fx.league && j.home === fx.home && j.away === fx.away
    && j.verdict === (result.status === 'bet' ? 'bet' : 'no-bet'));
}

function renderFixtures() {
  const list = $('#fixturesList');
  const prep = state.prep;
  if (!prep) return;
  const start = todayStr();
  const end = addDaysStr(start, Number(state.fixtureWindow));
  const fixtures = (prep.fixtures || [])
    .filter(f => f.date >= start && f.date <= end)
    .filter(f => !state.fixtureLeague || f.league === state.fixtureLeague)
    .sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
  const evaluated = fixtures.map(f => ({ f, result: evaluateByIds(prep, f.league, f.homeId, f.awayId) }));
  const bets = evaluated.filter(x => x.result.status === 'bet').length;
  const shown = state.onlyBets ? evaluated.filter(x => x.result.status === 'bet') : evaluated;
  $('#fixturesSummary').innerHTML =
    `<span class="pill">${evaluated.length} affiche(s) évaluée(s)</span>`
    + `<span class="pill win">${bets} × ${MARKET}</span>`
    + `<span class="pill lose">${evaluated.length - bets} pas de pari</span>`;
  if (!shown.length) {
    list.innerHTML = `<div class="empty">${evaluated.length
      ? 'Aucun « Over 1.5 but » sur la fenêtre.'
      : 'Aucune affiche sur la fenêtre — les données publiées sont peut-être expirées, réessaie ⟳.'}</div>`;
    return;
  }
  list.innerHTML = shown.map(({ f, result }) => {
    const meta = leagueMeta(f.league);
    const already = inJournal(f, result);
    return `<article class="card ${result.status === 'bet' ? 'v-win' : 'v-lose'}">
      <div class="match-head">${badgeHtml(result)}
        <span class="match-when">${esc(fmtDate(f.date))} ${esc(f.time || '')}</span></div>
      <h3>${esc(f.home)} <span class="vs">–</span> ${esc(f.away)}</h3>
      <p class="match-league">${esc(meta ? `${meta.name} · ${meta.country}` : f.league)}${f.gw ? ` · journée ${esc(f.gw)}` : ''}</p>
      ${profilesHtml(result)}
      <details>
        <summary>Les 3 conditions (${result.conditions.filter(c => c.pass).length}/${result.conditions.length || 3})</summary>
        ${conditionsHtml(result)}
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
  $(detailEl).innerHTML = `<article class="card">
    ${profilesHtml(result)}
    <h3>Les 3 conditions</h3>${conditionsHtml(result)}
    ${homeTeam && awayTeam ? `<button class="ghost-btn js-add-journal" type="button" data-source="${esc(source)}"
      data-league="${esc(league)}" data-home="${esc(homeTeam.name)}" data-away="${esc(awayTeam.name)}"
      data-homeid="${esc(homeId)}" data-awayid="${esc(awayId)}">＋ Ajouter au journal</button>` : ''}
  </article>`;
  if (autoJournal && homeTeam && awayTeam) {
    addToJournal(makeEntry({ leagueSlug: league, home: homeTeam.name, away: awayTeam.name, result, source }));
  }
  return result;
}

/* ------------------------------- journal (rendu) ------------------------------- */
function renderJournal() {
  const badge = $('#journalBadge');
  badge.hidden = !state.journal.length;
  badge.textContent = state.journal.length;
  const list = $('#journalList');
  const bets = state.journal.filter(j => j.verdict === 'bet');
  const scored = state.journal.filter(j => j.outcome);
  const won = scored.filter(j => j.outcome === 'gagné').length;
  const lost = scored.filter(j => j.outcome === 'perdu').length;
  $('#journalSummary').innerHTML =
    `<span class="pill">${state.journal.length} entrée(s) — purge auto après 7 jours</span>`
    + `<span class="pill win">${bets.length} × ${MARKET}</span>`
    + `<span class="pill">${scored.length} résultat(s) saisi(s)</span>`
    + (scored.length ? `<span class="pill win">${won} gagné(s)</span><span class="pill lose">${lost} perdu(s)</span>` : '');
  if (!state.journal.length) {
    list.innerHTML = '<div class="empty">Journal vide. Ajoute une rencontre depuis « Verdicts », « Mon duel » ou « Capture FotMob ».</div>';
    return;
  }
  const sorted = [...state.journal].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  list.innerHTML = sorted.map(j => {
    const isBet = j.verdict === 'bet';
    const del = new Date(new Date(j.createdAt).getTime() + 7 * 24 * 3600 * 1000);
    return `<article class="card ${isBet ? 'v-win' : 'v-lose'}">
      <div class="match-head">
        ${isBet
          ? `<span class="verdict-badge green">✓ ${MARKET}</span>`
          : '<span class="verdict-badge red">✕ Pas de pari</span>'}
        <span class="match-when">archivé le ${esc(fmtDate(j.createdAt))}</span>
      </div>
      <h3>${esc(j.home)} <span class="vs">–</span> ${esc(j.away)}</h3>
      <p class="match-league">${esc(j.leagueName || j.league)} · par ${esc(j.source || '')}
        · ${j.passedCount != null ? `${j.passedCount}/${j.conditionsCount || 3} conditions` : ''}</p>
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
        <p class="muted">Données en attente de la prochaine collecte.</p></article>`;
    }
    return `<article class="card">
      <h3>${esc(lg.name)}</h3>
      <p class="match-league">${esc(lg.country)} · ${esc(lg.tier)} · source : ${esc(lg.source || state.raw.source || 'open-matchday')}</p>
      <div class="stats">
        <div><span class="stat-v">${fmt3(lg.csPerMatch)}</span><span class="stat-l">Z : CS/match</span></div>
        <div><span class="stat-v">${lg.totalCS}</span><span class="stat-l">cages inviolées</span></div>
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
  $('#onlyBets').checked = !!state.onlyBets;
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
$('#onlyBets').addEventListener('change', e => {
  state.onlyBets = e.target.checked; renderFixtures(); savePrefs();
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
  if ($('#duelHome').value === $('#duelAway').value) return toast('Choisis deux équipes différentes', true);
  state.lastDuel = evaluateAndShow({
    league: $('#duelLeague').value, homeId: $('#duelHome').value, awayId: $('#duelAway').value,
    bannerEl: '#duelVerdict', detailEl: '#duelDetail', source: 'duel manuel',
  });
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
  download(`cages-over15-journal-${todayStr()}.json`,
    JSON.stringify(state.journal, null, 2), 'application/json');
});
$('#journalExportCsv').addEventListener('click', () => {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Date archivage', 'Date match', 'Ligue', 'Domicile', 'Extérieur',
    'Verdict', 'Marché', 'Conditions', 'Score final', 'Résultat', 'Source'].join(';')];
  for (const j of state.journal) {
    rows.push([j.createdAt, j.date, j.leagueName || j.league, j.home, j.away,
      j.verdict === 'bet' ? 'Over 1.5 but' : 'Pas de pari',
      j.market || '', `${j.passedCount ?? ''}/${j.conditionsCount || 3}`,
      j.finalHomeGoals == null ? '' : `${j.finalHomeGoals} - ${j.finalAwayGoals}`,
      j.outcome || '', j.source || ''].map(q).join(';'));
  }
  download(`cages-over15-journal-${todayStr()}.csv`, '\ufeff' + rows.join('\n'), 'text/csv;charset=utf-8');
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
showTab(TABS.includes(state.tab) ? state.tab : 'verdicts');
loadData(false);
