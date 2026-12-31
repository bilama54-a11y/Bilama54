/* DominaRadar — interface. Le moteur (engine.mjs) décide, l'interface affiche. */
import {
  CRITERIA_DEFAULT, CRITERIA_BOUNDS, normalizeCriteria, dayKeyOf,
  matchesForDay, availableDays, evaluateMatch, selectDay, eligibleByDay,
  doubleChanceModel, toCsv, JOURNAL_COLUMNS, manualScenario, squadPairMatch
} from './engine.mjs';
import {
  parseCaptureText, captureOutcomes, buildCaptureMatch, findCaptureContext, guessCaptureTeams,
  CAPTURE_SAMPLE
} from './capture.mjs';

const APP_VERSION = 'v7';
const APP_BUILD = '2026-12-28 · 17:50 UTC';
const STORE_CRITERIA = 'dr_criteria_v1';
const STORE_RELOAD = 'dr_reload_version';
const STORE_JOURNAL = 'dr_journal_v1';
const nf = new Intl.NumberFormat('fr-FR');
const nf2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const STATUS = {
  signal: { label: 'Conforme', cls: 'ok' },
  conflit: { label: 'Conflit', cls: 'conflict' },
  partial: { label: 'Partiel', cls: 'short' },
  insufficient: { label: 'Données insuffisantes', cls: 'bad' }
};

const CONF_ORDER = ['UEFA', 'AFC', 'CAF', 'CONMEBOL', 'CONCACAF', 'OFC'];

const MANUAL_DEFAULT = {
  homeName: 'Équipe A',
  awayName: 'Équipe B',
  winsHome: 6,
  winsAway: 1,
  recentHome: 3,
  recentAway: 1,
  pointsHome: 46,
  playedHome: 22,
  pointsAway: 28,
  playedAway: 22
};

const state = {
  data: null,
  source: '',
  tab: 'signals',
  day: null,
  criteria: loadCriteria(),
  journal: loadJournal(),
  filters: { q: '', league: 'all', status: 'all' },
  expanded: new Set(),
  manual: { ...MANUAL_DEFAULT },
  manualOpen: false,
  duel: { league: '', home: '', away: '', done: false },
  capture: {
    home: '', away: '',
    rows: [],
    standings: { home: { points: '', played: '' }, away: { points: '', played: '' } },
    context: null,
    warnings: [],
    text: '',
    error: '',
    busy: false,
    done: false,
    progress: ''
  }
};

const $ = (selector, root = document) => root.querySelector(selector);
const el = id => document.getElementById(id);

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function tzOffset() {
  return -new Date().getTimezoneOffset();
}

function todayKey() {
  return new Date(Date.now() + tzOffset() * 60000).toISOString().slice(0, 10);
}

function loadCriteria() {
  try {
    return normalizeCriteria(JSON.parse(localStorage.getItem(STORE_CRITERIA) || '{}'));
  } catch {
    return { ...CRITERIA_DEFAULT };
  }
}

function saveCriteria() {
  try { localStorage.setItem(STORE_CRITERIA, JSON.stringify(state.criteria)); } catch { /* stockage plein */ }
}

function loadJournal() {
  try {
    const rows = JSON.parse(localStorage.getItem(STORE_JOURNAL) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function saveJournal() {
  try { localStorage.setItem(STORE_JOURNAL, JSON.stringify(state.journal)); } catch { /* stockage plein */ }
}

function toast(message) {
  const node = el('toast');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.hidden = true; }, 2600);
}

/* ---------------- dates ---------------- */

function dayLabel(key, long = true) {
  const date = new Date(`${key}T12:00:00`);
  if (Number.isNaN(date.getTime())) return key;
  return long
    ? date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : date.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' });
}

function timeLabel(iso, timeKnown = true) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const text = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return timeKnown === false ? `${text}*` : text;
}

/* ---------------- data ---------------- */

async function loadData() {
  for (const url of ['../data/domination.json', './data/domination.json']) {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) continue;
      const payload = await response.json();
      if (payload && Array.isArray(payload.matches)) return { data: payload, source: url };
    } catch { /* fichier absent */ }
  }
  const { FALLBACK_DATA } = await import('./fallback.js');
  return { data: FALLBACK_DATA, source: 'fallback' };
}

function dataDays() {
  return availableDays(state.data?.matches || [], tzOffset());
}

function matchesOfDay(day) {
  return matchesForDay(state.data?.matches || [], day, tzOffset());
}

/* ---------------- fragments ---------------- */

function chip(text, cls = '') {
  return `<span class="chip ${cls}">${esc(text)}</span>`;
}

function leagueLine(match) {
  const league = match.league || {};
  return `<div class="league">
    ${chip(league.confederation || '—', 'conf')}
    ${chip(league.tier || 'D?', 'tier')}
    <span class="lg">${esc(league.name || 'Championnat')}</span>
    <span>· ${esc(league.country || '')}</span>
    ${match.simulated ? chip('Simulé', 'demo') : ''}
  </div>`;
}

function teamMeta(side) {
  if (!side) return '<span class="meta">classement indisponible</span>';
  const rank = side.rank ? `${side.rank}<sup>e</sup>` : '—';
  return `<span class="meta">${rank} · <b>${nf.format(side.points ?? 0)} pts</b> · ${nf.format(side.played ?? 0)} m</span>`;
}

function meetingsList(match) {
  const meetings = (match.h2h?.meetings || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!meetings.length) return '<p class="muted tiny">Aucune confrontation directe disponible.</p>';
  const nameOf = id => (id === match.home.id ? match.home.name : id === match.away.id ? match.away.name : id);
  return `<ul class="meetings">${meetings.map(meeting => `
    <li>
      <span>${esc(nameOf(meeting.homeId))} – ${esc(nameOf(meeting.awayId))}</span>
      <span class="score">${Number(meeting.homeGoals)}–${Number(meeting.awayGoals)}
        <span class="muted tiny">${esc(String(meeting.date).slice(0, 10).split('-').reverse().join('/'))}</span>
      </span>
    </li>`).join('')}</ul>`;
}

function h2hSentence(verdict) {
  const h = verdict.h2h;
  const dominantWins = h.dominantSide === 'home' ? h.winsHome : h.winsAway;
  const otherWins = h.dominantSide === 'home' ? h.winsAway : h.winsHome;
  return `${dominantWins}–${otherWins} en ${h.total} confrontations · écart ${h.gap} ≥ ${state.criteria.h2hGapMin}
    · ${h.recent.winsDominant} des ${h.recent.played} dernières ≥ ${state.criteria.recentWinsMin}`;
}

function rankingSentence(verdict) {
  const r = verdict.ranking;
  const dominant = r.betterSide;
  const rank = dominant === 'home' ? r.rankHome : r.rankAway;
  const otherRank = dominant === 'home' ? r.rankAway : r.rankHome;
  const pts = dominant === 'home' ? r.pointsHome : r.pointsAway;
  const otherPts = dominant === 'home' ? r.pointsAway : r.pointsHome;
  const rankTxt = rank ? `${rank}<sup>e</sup>` : '—';
  const otherTxt = otherRank ? `${otherRank}<sup>e</sup>` : '—';
  return `${rankTxt} ${nf.format(pts ?? 0)} pts vs ${otherTxt} ${nf.format(otherPts ?? 0)} pts
    · écart ${r.gap} ≥ ${state.criteria.pointsGapMin}`;
}

function signalCard(row) {
  const { match, verdict } = row;
  const model = doubleChanceModel(match);
  const fair = model ? (verdict.pick === '1X' ? model.fair1x : model.fairx2) : null;
  const diff = verdict.h2h.dominantSide === 'home';
  const open = state.expanded.has(match.id);
  const dominantName = diff ? match.home.name : match.away.name;
  const pickLabel = verdict.pick === '1X' ? '1X' : 'X2';
  const inJournal = state.journal.some(entry => entry.matchId === match.id);

  return `<article class="card signal" data-id="${esc(match.id)}">
    <div class="card-top">
      ${leagueLine(match)}
      <span class="kick">${match.manual ? 'analyse à la demande' : esc(timeLabel(match.kickoff, match.timeKnown))}</span>
    </div>
    <div class="teams">
      <div class="team home">
        <span class="name">${esc(match.home.name)}</span>
        ${teamMeta(match.standings?.home)}
      </div>
      <div class="vs">reçoit</div>
      <div class="team away">
        <span class="name">${esc(match.away.name)}</span>
        ${teamMeta(match.standings?.away)}
      </div>
    </div>
    <div class="pick">
      <span class="badge">${pickLabel}</span>
      <span class="pick-txt"><b>${esc(dominantName)}</b> victoire ou match nul${diff ? ' (à domicile)' : ' (à l’extérieur)'}</span>
      <span class="idx">${verdict.score}<small>/100</small></span>
    </div>
    <ul class="checks">
      <li><b>Face-à-face</b>${esc(h2hSentence(verdict))}</li>
      <li><b>Classement</b><span>${rankingSentence(verdict)}</span></li>
    </ul>
    <div class="card-foot">
      <span class="fair">${fair ? `Cote juste ${pickLabel} ≈ <b>${nf2.format(fair)}</b> <span class="tiny">(indicatif)</span>` : 'Cote juste non calculable'}</span>
      <span class="actions">
        <button class="btn small" type="button" data-act="journal" data-id="${esc(match.id)}">${inJournal ? 'Dans le journal' : '+ Journal'}</button>
        <button class="btn small ghost" type="button" data-act="detail" data-id="${esc(match.id)}">${open ? 'Masquer' : 'Détail'}</button>
      </span>
    </div>
    ${open ? `<div class="detail">
      <h4>Confrontations directes (${verdict.h2h.total})</h4>
      ${match.manual ? (duelSeries(match) || '<p class="muted tiny">Aucune confrontation directe disponible.</p>') : meetingsList(match)}
      <p class="verdict-note">
        Indice de domination ${verdict.score}/100 — il sert uniquement à trier les signaux, jamais à déclarer un match conforme.
        Probabilités descriptives${model ? ` : λ ${nf2.format(model.lambdaHome)} – ${nf2.format(model.lambdaAway)},
        1X ${(model.p1x * 100).toFixed(1)} %, X2 ${(model.px2 * 100).toFixed(1)} %` : ' non calculables (historique trop court)'}.
        Aucune garantie de gain.
      </p>
    </div>` : ''}
  </article>`;
}

function nearRow(row) {
  const { match, verdict } = row;
  const status = STATUS[verdict.status] || STATUS.partial;
  const reasons = verdict.reasons.length ? verdict.reasons.join(' ') : 'Conditions non réunies.';
  return `<div class="row">
    <div class="left">
      <div class="title">${esc(match.home.name)} – ${esc(match.away.name)}</div>
      <div class="sub">${esc(match.league?.name || '')} · ${esc(match.league?.country || '')} · ${esc(timeLabel(match.kickoff, match.timeKnown))}</div>
      <div class="sub">${esc(reasons)}</div>
    </div>
    <div class="right">
      ${chip(status.label, status.cls)}
      <div class="sub">indice ${verdict.score}</div>
    </div>
  </div>`;
}

/* ---------------- vues ---------------- */

function dayBar(days) {
  const index = days.indexOf(state.day);
  const prev = index > 0 ? days[index - 1] : (index === -1 && days.length ? days[days.length - 1] : null);
  const next = index >= 0 && index < days.length - 1 ? days[index + 1] : (index === -1 && days.length ? days[0] : null);
  return `<div class="daybar">
    <button class="arrow" type="button" data-act="prevday" ${days.length < 2 ? 'disabled' : ''} aria-label="Jour précédent">‹</button>
    <div class="daylabel">
      <div class="d1">${esc(dayLabel(state.day))}</div>
      <div class="d2">${state.day === todayKey() ? 'aujourd’hui' : 'journée sélectionnée'} · ${matchesOfDay(state.day).length} affiche(s)</div>
    </div>
    <button class="arrow" type="button" data-act="nextday" ${days.length < 2 ? 'disabled' : ''} aria-label="Jour suivant">›</button>
  </div>
  <div class="daysrow">
    ${days.map(day => `<button class="daychip ${day === state.day ? 'is-active' : ''}" type="button" data-act="day" data-day="${day}">
      ${esc(dayLabel(day, false))}${day === todayKey() ? ' · auj.' : ''}
    </button>`).join('')}
  </div>`;
}

function windowStrip(days) {
  if (days.length < 2) return '';
  const counts = days.map(day => {
    const result = selectDay(matchesOfDay(day), state.criteria, { nearLimit: 0 });
    return { day, signals: result.signals.length, analysed: result.analysed };
  });
  const best = counts.reduce((acc, row) => (row.signals > acc.signals ? row : acc), counts[0]);
  const total = counts.reduce((sum, row) => sum + row.signals, 0);
  return `<div class="window">
    <div class="window-head">
      <span>Fenêtre de ${days.length} jour(s) · <b>${total}</b> match(s) éligible(s)</span>
      ${best.signals > 0 && best.day !== state.day
        ? `<button class="btn small" type="button" data-act="day" data-day="${best.day}">Meilleur jour : ${esc(dayLabel(best.day, false))}</button>`
        : ''}
    </div>
    <div class="windowbar">
      ${counts.map(row => `<button class="wday ${row.day === state.day ? 'is-active' : ''} ${row.signals ? 'has' : ''}"
          type="button" data-act="day" data-day="${row.day}" title="${row.analysed} affiche(s) analysée(s), ${row.signals} éligible(s)">
        <span class="wd">${esc(dayLabel(row.day, false))}</span>
        <b>${row.signals}</b>
        <small>éligible${row.signals > 1 ? 's' : ''}</small>
      </button>`).join('')}
    </div>
  </div>`;
}

function viewSignals() {
  const days = dataDays();
  const all = state.data?.matches || [];
  if (!all.length) {
    return `<div class="card empty"><div class="big">◌</div>
      <p><b>Aucune affiche dans l’instantané.</b></p>
      <p class="tiny">Le collecteur n’a rien publié pour cette fenêtre. Vérifiez la couverture ou lancez
      <span class="kbd">python3 scripts/update_domination_data.py</span>.</p>
    </div>`;
  }
  const dayMatches = matchesOfDay(state.day);
  const result = selectDay(dayMatches, state.criteria, { nearLimit: 10 });
  const groups = eligibleByDay(all, state.criteria, tzOffset());
  const totalEligible = groups.reduce((sum, group) => sum + group.matches.length, 0);
  const c = state.criteria;
  const bestOther = groups.find(group => group.day !== state.day);

  const headline = `<section class="eligible ${result.signals.length ? 'has' : 'none'}">
    <div class="elig-line">
      <span class="big">${result.signals.length}</span>
      <span>${result.signals.length > 1 ? 'matchs éligibles' : 'match éligible'} ce jour</span>
      <span class="tiny muted">sur ${result.analysed} affiche(s) analysée(s)</span>
    </div>
    <p class="note tiny muted">
      Éligible = <b>les deux</b> conditions validées : face-à-face (écart ≥ ${c.h2hGapMin} victoires, dont
      ≥ ${c.recentWinsMin} sur les ${c.recentWindow} dernières) <b>et</b> classement (écart ≥ ${c.pointsGapMin} points).
      Aucun quota : la liste n’est jamais complétée par un match non conforme.
    </p>
  </section>`;

  const signals = result.signals.map(signalCard).join('');

  const windowList = groups.length
    ? `<section class="card windowlist">
        <h3>Matchs éligibles sur la fenêtre (${totalEligible})</h3>
        ${groups.map(group => `<div class="wgroup">
          <button class="wgroup-head" type="button" data-act="day" data-day="${group.day}">
            <b>${esc(dayLabel(group.day))}</b>
            <span class="tiny muted">${group.matches.length} éligible(s)</span>
          </button>
          ${group.matches.map(({ match, verdict }) => `<button class="wrow" type="button" data-act="day" data-day="${group.day}">
            <span class="wtime">${esc(timeLabel(match.kickoff, match.timeKnown))}</span>
            <span class="wteams">${esc(match.home.name)} – ${esc(match.away.name)}</span>
            <span class="wpick">${esc(verdict.pick)}</span>
            <span class="wscore">${verdict.score}</span>
          </button>`).join('')}
        </div>`).join('')}
      </section>`
    : '';

  const emptyState = result.signals.length === 0
    ? `<div class="card empty"><div class="big">◇</div>
        <p><b>Aucun match éligible ce jour.</b></p>
        <p class="tiny">Les ${result.analysed} affiche(s) analysée(s) ne valident pas les deux conditions : aucun pari
        n’est proposé. Les écarts restent visibles plus bas, jamais présentés comme conformes.</p>
        ${bestOther ? `<div class="btn-row" style="margin-top:8px">
          <button class="btn small" type="button" data-act="day" data-day="${bestOther.day}">Voir ${esc(dayLabel(bestOther.day, false))} (${bestOther.matches.length})</button>
          <button class="btn small ghost" type="button" data-act="tab" data-tab="scanner">Analyser la journée</button>
        </div>` : `<div class="btn-row" style="margin-top:8px">
          <button class="btn small ghost" type="button" data-act="tab" data-tab="scanner">Analyser la journée</button>
        </div>`}
      </div>`
    : '';

  const near = result.near.length
    ? `<details class="block"><summary><span>Écarts du jour — non éligibles (${result.near.length})</span><span class="tiny">voir</span></summary>
        <div>${result.near.map(nearRow).join('')}</div></details>`
    : '';

  return `${dayBar(days)}${windowStrip(days)}${headline}${emptyState}${signals}${windowList}${near}`;
}

function viewScanner() {
  const days = dataDays();
  const dayMatches = matchesOfDay(state.day);
  const leagues = [...new Map(dayMatches.map(m => [m.league?.id, m.league])).values()];
  const query = state.filters.q.trim().toLowerCase();

  const rows = dayMatches
    .map(match => ({ match, verdict: evaluateMatch(match, state.criteria) }))
    .filter(({ match, verdict }) => {
      if (state.filters.league !== 'all' && match.league?.id !== state.filters.league) return false;
      if (state.filters.status !== 'all' && verdict.status !== state.filters.status) return false;
      if (!query) return true;
      return [match.home?.name, match.away?.name, match.league?.name, match.league?.country]
        .some(value => String(value || '').toLowerCase().includes(query));
    })
    .sort((a, b) => (a.verdict.status === 'signal' ? -1 : 0) - (b.verdict.status === 'signal' ? -1 : 0) ||
      b.verdict.score - a.verdict.score);

  const counts = { signal: 0, conflit: 0, partial: 0, insufficient: 0 };
  for (const match of dayMatches) counts[evaluateMatch(match, state.criteria).status] += 1;

  const list = rows.length ? rows.map(({ match, verdict }) => {
    const status = STATUS[verdict.status];
    return `<div class="row">
      <div class="left">
        <div class="title">${esc(match.home.name)} – ${esc(match.away.name)} ${match.simulated ? chip('Simulé', 'demo') : ''}</div>
        <div class="sub">${esc(match.league?.name || '')} · ${esc(match.league?.country || '')} · ${esc(timeLabel(match.kickoff, match.timeKnown))}
          ${verdict.pick ? ` · pari <b>${verdict.pick}</b>` : ''}</div>
        <div class="sub">${esc(verdict.reasons.join(' ') || (verdict.status === 'signal' ? `H2H ${verdict.h2h.winsHome}–${verdict.h2h.winsAway}, écart ${verdict.ranking.gap} pts.` : ''))}</div>
      </div>
      <div class="right">${chip(status.label, status.cls)}<div class="sub">indice ${verdict.score}</div></div>
    </div>`;
  }).join('') : '<div class="empty">Aucune affiche ne correspond aux filtres.</div>';

  return `${dayBar(days)}
  <div class="card">
    <h3>Toutes les affiches — ${esc(dayLabel(state.day))}</h3>
    <p class="muted tiny">${dayMatches.length} affiche(s) · conformes ${counts.signal} · conflits ${counts.conflit}
      · partielles ${counts.partial} · données insuffisantes ${counts.insufficient}</p>
    <div class="filters">
      <input type="search" id="fq" placeholder="Rechercher une équipe ou un championnat" value="${esc(state.filters.q)}" aria-label="Recherche">
      <select id="fleague" aria-label="Championnat">
        <option value="all">Tous les championnats</option>
        ${leagues.map(league => `<option value="${esc(league.id)}" ${state.filters.league === league.id ? 'selected' : ''}>
          ${esc(league.name)} (${esc(league.country)})</option>`).join('')}
      </select>
      <select id="fstatus" aria-label="Verdict">
        <option value="all">Tous les verdicts</option>
        ${Object.entries(STATUS).map(([key, value]) => `<option value="${key}" ${state.filters.status === key ? 'selected' : ''}>${value.label}</option>`).join('')}
      </select>
    </div>
    ${list}
  </div>
  ${manualCalculator()}`;
}

function manualCalculator() {
  return `<details class="block" ${state.manualOpen ? 'open' : ''} id="manualBlock">
    <summary><span>Calculateur manuel — tester vos propres chiffres</span><span class="tiny">ouvrir</span></summary>
    <div style="padding:12px 0 14px">
      <p class="tiny muted">Saisissez le face-à-face et le classement d’une affiche : les mêmes seuils sont appliqués,
        sans aucun envoi de données (calcul local).</p>
      <div class="grid2">
        <label class="field">Équipe A<input type="text" id="m-home" value="${esc(state.manual.homeName)}" maxlength="40"></label>
        <label class="field">Équipe B<input type="text" id="m-away" value="${esc(state.manual.awayName)}" maxlength="40"></label>
      </div>
      <div class="form-block">
        <h4>Face-à-face</h4>
        <div class="grid3">
          <label class="field">Victoires A<input type="number" min="0" max="40" id="m-winsA" value="${Number(state.manual.winsHome)}"></label>
          <label class="field">Victoires B<input type="number" min="0" max="40" id="m-winsB" value="${Number(state.manual.winsAway)}"></label>
          <label class="field">Victoires A (5 dernières)<input type="number" min="0" max="12" id="m-recentA" value="${Number(state.manual.recentHome)}"></label>
          <label class="field">Victoires B (5 dernières)<input type="number" min="0" max="12" id="m-recentB" value="${Number(state.manual.recentAway)}"></label>
        </div>
      </div>
      <div class="form-block">
        <h4>Classement</h4>
        <div class="grid3">
          <label class="field">Points A<input type="number" min="0" max="200" id="m-ptsA" value="${Number(state.manual.pointsHome)}"></label>
          <label class="field">Matchs joués A<input type="number" min="0" max="60" id="m-playedA" value="${Number(state.manual.playedHome)}"></label>
          <label class="field">Points B<input type="number" min="0" max="200" id="m-ptsB" value="${Number(state.manual.pointsAway)}"></label>
          <label class="field">Matchs joués B<input type="number" min="0" max="60" id="m-playedB" value="${Number(state.manual.playedAway)}"></label>
        </div>
      </div>
      <div class="manual-result" id="manualResult"></div>
    </div>
  </details>`;
}

function manualResultHtml() {
  const scenario = manualScenario(state.manual, state.criteria);
  const verdict = scenario.verdict;
  const status = STATUS[verdict.status];
  const pick = verdict.pick;
  return `<div class="card" style="margin:0">
    <div class="card-top">
      <h3>Verdict du calculateur</h3>
      ${chip(status.label, status.cls)}
    </div>
    <div class="pick" style="margin-top:10px">
      <span class="badge">${pick || '—'}</span>
      <span class="pick-txt">${pick
        ? `<b>${esc(verdict.dominantName)}</b> victoire ou match nul`
        : verdict.status === 'conflit'
          ? 'Aucun pari : le face-à-face et le classement désignent deux équipes différentes.'
          : verdict.status === 'partial'
            ? 'Aucun pari : au moins une des deux conditions n’est pas remplie.'
            : 'Aucun pari : données insuffisantes pour valider les deux conditions.'}</span>
      <span class="idx">${verdict.score}<small>/100</small></span>
    </div>
    <ul class="checks">
      <li class="${verdict.h2h.ok ? '' : 'no'}"><b>Face-à-face</b>${esc(h2hSentence(verdict))}</li>
      <li class="${verdict.ranking.ok ? '' : 'no'}"><b>Classement</b><span>${rankingSentence(verdict)}</span></li>
    </ul>
  </div>`;
}

function duelLeagues() {
  return (state.data?.leagues || [])
    .filter(league => Array.isArray(league?.squad?.teams) && league.squad.teams.length > 1);
}

function duelKeyOf(league, team) {
  return `${league.id}|${team.id}`;
}

function duelResolve(value, leagues) {
  const [leagueId, teamId] = String(value || '').split('|');
  const league = leagues.find(entry => entry.id === leagueId);
  if (!league) return null;
  const team = (league.squad?.teams || []).find(entry => entry.id === teamId);
  return team ? { league, team } : null;
}

function duelLeagueOptions(leagues, selected) {
  const groups = new Map();
  for (const league of leagues) {
    const key = league.confederation || 'AUTRE';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(league);
  }
  const order = [...CONF_ORDER.filter(conf => groups.has(conf)), ...[...groups.keys()].filter(conf => !CONF_ORDER.includes(conf))];
  return order.map(conf => `<optgroup label="${esc(conf)}">${groups.get(conf)
    .sort((a, b) => `${a.country}${a.name}`.localeCompare(`${b.country}${b.name}`, 'fr'))
    .map(league => `<option value="${esc(league.id)}"${selected === league.id ? ' selected' : ''}>${esc(`${league.country} · ${league.name} · ${league.tier} (${(league.squad?.teams || []).length} équipes)`)}</option>`)
    .join('')}</optgroup>`).join('');
}

function duelSelect(id, label, selected, leagues) {
  const chosen = state.duel.league;
  const visible = chosen ? leagues.filter(league => league.id === chosen) : leagues;
  const groups = visible.map(league => {
    const teams = [...(league.squad?.teams || [])]
      .sort((a, b) => (Number(a.rank) || 99) - (Number(b.rank) || 99));
    return `<optgroup label="${esc(`${league.country} · ${league.name} · ${league.tier}`)}">${teams.map(team =>
      `<option value="${esc(duelKeyOf(league, team))}"${selected === duelKeyOf(league, team) ? ' selected' : ''}>${esc(team.name)}</option>`
    ).join('')}</optgroup>`;
  }).join('');
  const empty = chosen && !visible.length ? '<option value="">— aucun championnat —</option>' : '';
  return `<label class="field">${esc(label)}
    <select id="${id}"${chosen ? '' : ' disabled'}><option value="">— choisir une équipe —</option>${empty}${groups}</select>
  </label>`;
}

function duelSeries(match) {
  const recent = Array.isArray(match?.h2hSummary?.recent) ? match.h2hSummary.recent : [];
  if (!recent.length) return '';
  const label = letter => (letter === 'H' ? match.home.name : letter === 'A' ? match.away.name : 'nul');
  return `<div class="series"><span class="tiny muted">Dernières confrontations :</span>
    ${recent.map(letter => `<span class="chip ${letter === 'D' ? 'short' : 'ok'}" title="${esc(label(letter))}">${letter === 'D' ? 'N' : (letter === 'H' ? 'V' : 'D')}</span>`).join('')}
    ${match.h2hSummary.lastDate ? `<span class="tiny muted">dernière le ${esc(String(match.h2hSummary.lastDate).split('-').reverse().join('/'))}</span>` : ''}
  </div>`;
}

function duelResultHtml(home, away) {
  const built = squadPairMatch(home.league.squad, home.team.id, away.team.id, { league: home.league });
  if (built.error) {
    return `<div class="card empty"><p><b>Confrontation non analysable.</b></p>
      <p class="tiny">${built.error === 'same-team' ? 'Les deux équipes sont identiques.' : 'Équipe introuvable dans la classe publiée.'}</p></div>`;
  }
  const match = built.match;
  const verdict = evaluateMatch(match, state.criteria);
  const status = STATUS[verdict.status] || STATUS.partial;
  if (verdict.status === 'signal') {
    return `<div class="callout ok"><b>Éligible.</b> Les deux conditions désignent la même équipe :
      pari <b>${esc(verdict.pick)}</b> sur ${esc(verdict.h2h.dominantSide === 'home' ? match.home.name : match.away.name)}.</div>
      ${signalCard({ match, verdict })}
      ${duelSeries(match) ? `<div class="card">${duelSeries(match)}</div>` : ''}`;
  }
  const reasons = verdict.reasons.length ? verdict.reasons : ['Conditions non réunies.'];
  return `<div class="card">
    <div class="card-top">
      <span class="chip ${status.cls}">${esc(status.label)}</span>
      <span class="tiny muted">${esc(home.league.country)} · ${esc(home.league.name)}</span>
    </div>
    <div class="teams">
      <div class="team home"><span class="name">${esc(match.home.name)}</span>${teamMeta(captureSide(match.standings.home))}</div>
      <div class="vs">reçoit</div>
      <div class="team away"><span class="name">${esc(match.away.name)}</span>${teamMeta(captureSide(match.standings.away))}</div>
    </div>
    <p class="verdict-note"><b>Aucun pari proposé</b> : les deux conditions ne sont pas validées par la même équipe.</p>
    <ul class="checks">
      <li><b>Face-à-face</b><span>${esc(h2hSentence(verdict))}</span></li>
      <li><b>Classement</b><span>${rankingSentence(verdict)}</span></li>
    </ul>
    <ul class="reasons">${reasons.map(reason => `<li>${esc(reason)}</li>`).join('')}</ul>
    ${duelSeries(match)}
  </div>`;
}

function viewDuel() {
  const c = state.criteria;
  const leagues = duelLeagues();
  const intro = `<div class="card">
    <h3>Étudier une confrontation</h3>
    <p class="tiny muted">Choisis les deux équipes : l’application applique <b>exactement</b> les mêmes conditions que
      pour le reste — face-à-face avec un écart ≥ ${c.h2hGapMin} victoires dont ≥ ${c.recentWinsMin} sur les
      ${c.recentWindow} dernières, et écart de classement ≥ ${c.pointsGapMin} points, les deux désignant
      <b>la même équipe</b>. La confrontation n’a pas besoin de figurer au calendrier : elle est étudiée à la demande.</p>
    <p class="tiny muted">Données employées : classement actuel du championnat et confrontations réellement jouées
      (3 saisons pour les championnats européens, saison en cours pour les autres). Rien n’est inventé : sans
      confrontation connue, la condition face-à-face est jugée <b>non évaluable</b>.</p>
  </div>`;

  if (!leagues.length) {
    return `${intro}<div class="card empty"><div class="big">◌</div>
      <p><b>Classes indisponibles dans cet instantané.</b></p>
      <p class="tiny">L’étude manuelle s’appuie sur les classements et l’historique publiés. En mode démonstration,
      ou avec un instantané antérieur, ces données ne sont pas présentes. Utilise le calculateur de chiffres
      (onglet Scanner) en attendant la prochaine collecte.</p>
    </div>`;
  }

  const leagueSelect = `<label class="field">Choisir le championnat
      <select id="duelLeague"><option value="">— choisir un championnat —</option>${duelLeagueOptions(leagues, state.duel.league)}</select>
    </label>`;
  const form = `<div class="card">
    <h4 class="sub">1. Le championnat</h4>
    ${leagueSelect}
    <h4 class="sub">2. Les deux équipes de ce championnat</h4>
    ${state.duel.league
      ? `<div class="grid2">
          ${duelSelect('duelHome', 'Reçoit (domicile)', state.duel.home, leagues)}
          ${duelSelect('duelAway', 'Se déplace (extérieur)', state.duel.away, leagues)}
        </div>`
      : `<p class="tiny muted">Choisis d’abord un championnat : les listes d’équipes sont ensuite limitées à cette division,
         ce qui évite de chercher un club parmi des centaines.</p>`}
    <div class="btn-row" style="margin-top:10px">
      <button class="btn" type="button" data-act="duel-run"${state.duel.home && state.duel.away ? '' : ' disabled'}>Étudier cette confrontation</button>
      <button class="btn small ghost" type="button" data-act="duel-reset">Effacer</button>
    </div>
  </div>`;

  let result = '';
  const home = duelResolve(state.duel.home, leagues);
  const away = duelResolve(state.duel.away, leagues);
  if (state.duel.done) {
    if (!home || !away) {
      result = `<div class="card empty"><p><b>Choisis deux équipes.</b></p></div>`;
    } else if (home.league.id !== away.league.id) {
      result = `<div class="callout"><b>Championnats différents.</b>
        ${esc(home.team.name)} (${esc(home.league.name)}) et ${esc(away.team.name)} (${esc(away.league.name)})
        n’évoluent pas dans la même division : l’écart de points n’aurait aucun sens. Choisis deux équipes du même championnat.</div>`;
    } else {
      result = duelResultHtml(home, away);
    }
  }
  return `${intro}${form}${result}`;
}

function viewCoverage() {
  const leagues = (state.data?.leagues || []).slice();
  const groups = new Map();
  for (const league of leagues) {
    const key = league.confederation || 'AUTRE';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(league);
  }
  const order = [...CONF_ORDER.filter(conf => groups.has(conf)), ...[...groups.keys()].filter(conf => !CONF_ORDER.includes(conf))];
  const active = leagues.filter(l => l.status === 'ok').length;
  const noKey = leagues.filter(l => l.status === 'missing-key').length;
  const errors = leagues.filter(l => l.status === 'error').length;
  const analysed = state.data?.matches?.length || 0;

  const statusChip = league => {
    if (league.status === 'ok') return chip(league.statusLabel || 'collecté', 'ok');
    if (league.status === 'missing-key') return chip('clé absente', 'short');
    if (league.status === 'error') return chip('indisponible', 'bad');
    return chip(league.statusLabel || league.status, 'short');
  };

  const body = order.map(conf => `<section class="conf-group">
    <h3>${esc(conf)}</h3>
    ${groups.get(conf).map(league => `<div class="row">
      <div class="left">
        <div class="title">${esc(league.name)} ${chip(league.tier || 'D?', 'tier')}</div>
        <div class="sub">${esc(league.country || '')} · ${esc(league.provider || '')}${league.detail ? ` · ${esc(league.detail)}` : ''}</div>
      </div>
      <div class="right">${statusChip(league)}<div class="sub">${nf.format(league.matches || 0)} affiche(s)</div></div>
    </div>`).join('')}
  </section>`).join('');

  return `
  <div class="cov-summary">
    <div class="stat"><div class="n">${leagues.length}</div><div class="l">championnats suivis</div></div>
    <div class="stat"><div class="n">${active}</div><div class="l">avec affiches / données</div></div>
    <div class="stat"><div class="n">${noKey}</div><div class="l">clé API absente</div></div>
    <div class="stat"><div class="n">${analysed}</div><div class="l">affiches analysables</div></div>
  </div>
  ${errors ? `<div class="callout danger">${errors} championnat(s) en erreur de collecte — voir le détail ci-dessous.</div>` : ''}
  ${state.data?.warnings?.length ? `<div class="callout">${state.data.warnings.map(w => esc(w)).join('<br>')}</div>` : ''}
  ${body || '<div class="empty">Aucune couverture publiée.</div>'}
  <div class="card">
    <h3>Sources &amp; import</h3>
    <p class="tiny muted">Calendriers : <b>open-matchday</b> (dépôt GitHub gratuit) pour les 27 championnats,
      complété par le <b>fixtures.csv</b> de football-data.co.uk.
      Résultats, classements et face-à-face : football-data.co.uk (gratuit) pour les divisions anglaises D1→D5, écossaises D1→D4,
      les D1/D2 d’Allemagne, Italie, Espagne, France, et les D1 d’Argentine, Brésil, Mexique, Japon, Chine.
      API-Football (clé <span class="kbd">API_FOOTBALL_KEY</span>) ajoute l’Afrique (Égypte, Maroc, Tunisie,
      Afrique du Sud, Algérie, Nigéria, Côte d’Ivoire) et l’Asie (Arabie saoudite, Corée, Qatar, Émirats, Iran, Inde).</p>
    <p class="tiny muted">Un instantané JSON collecté ailleurs peut être chargé ici : il reste dans votre navigateur,
      il n’est jamais envoyé.</p>
    <div class="btn-row" style="margin-top:8px">
      <label class="btn small">Charger un JSON<input type="file" id="importJson" accept="application/json,.json" hidden></label>
      ${state.data?.mode === 'demo' ? '<button class="btn small ghost" type="button" data-act="reload">Revenir à l’instantané par défaut</button>' : ''}
    </div>
    ${state.data?.diagnostics?.calendar ? `<p class="tiny muted">Calendrier reçu : <b>${nf.format(state.data.diagnostics.calendar.total)}</b>
      affiche(s) sur ${Object.keys(state.data.diagnostics.calendar.divisions || {}).length} division(s)
      (${esc(Object.entries(state.data.diagnostics.calendar.divisions || {}).map(([div, n]) => `${div} ${n}`).join(' · '))}).</p>` : ''}
    <p class="tiny muted" style="margin-top:8px">Instantané : <b>${esc(state.source)}</b>
      · mis à jour ${esc(state.data?.updatedAt || 'inconnu')} · mode <b>${esc(state.data?.mode || '?')}</b>.</p>
  </div>`;
}

function criteriaForm() {
  const fields = [
    ['h2hGapMin', 'Écart de victoires H2H minimum'],
    ['recentWinsMin', 'Victoires récentes minimum'],
    ['recentWindow', 'Fenêtre « dernières confrontations »'],
    ['minMeetings', 'Confrontations minimum pour juger'],
    ['pointsGapMin', 'Écart de points minimum'],
    ['minPlayed', 'Matchs joués minimum par équipe']
  ];
  return `<div class="form-block">
    <h4>Seuils appliqués (modifiables)</h4>
    <div class="grid3">
      ${fields.map(([key, label]) => `<label class="field">${esc(label)}
        <input type="number" inputmode="numeric" data-crit="${key}" value="${state.criteria[key]}"
          min="${CRITERIA_BOUNDS[key].min}" max="${CRITERIA_BOUNDS[key].max}">
      </label>`).join('')}
    </div>
    <div class="btn-row" style="margin-top:10px">
      <button class="btn small ghost" type="button" data-act="reset-criteria">Rétablir les seuils par défaut</button>
    </div>
    <p class="tiny muted" style="margin-top:8px">Les seuils par défaut reproduisent votre règle : au moins 4 victoires
      d’écart en face-à-face, dont 2 sur les dernières confrontations, et au moins 10 points d’écart au classement.</p>
  </div>`;
}

function viewMethod() {
  const c = state.criteria;
  return `<div class="method">
    <h2>La règle, sans boîte noire</h2>
    <div class="callout">
      <b>Signal = victoire ou match nul (1X / X2)</b> de l’équipe qui valide <b>les deux</b> conditions ci-dessous.
      Si le face-à-face et le classement désignent deux équipes différentes, le match est un <b>conflit</b> : aucun pari.
    </div>
    <ol>
      <li><b>Face-à-face dominant.</b> Écart de victoires ≥ <b>${c.h2hGapMin}</b> sur l’ensemble des confrontations directes,
        et l’équipe qui domine compte ≥ <b>${c.recentWinsMin}</b> victoires dans les <b>${c.recentWindow}</b> dernières
        confrontations. Il faut au moins <b>${c.minMeetings}</b> confrontations connues, sinon la condition est jugée
        non évaluable (et non « validée »).</li>
      <li><b>Classement.</b> Écart de points ≥ <b>${c.pointsGapMin}</b> entre les deux équipes du même championnat,
        chacune ayant joué au moins <b>${c.minPlayed}</b> matchs (pour éviter les classements de début de saison).</li>
      <li><b>Même équipe.</b> Le dominateur du face-à-face doit être celle qui est mieux classée. Le pari est alors
        <b>1X</b> s’il reçoit, <b>X2</b> s’il se déplace.</li>
    </ol>
    <h2>Aucun quota de matchs</h2>
    <p>L’application affiche <b>tous les matchs éligibles</b>, et seulement eux : ceux qui valident les deux
      conditions ci-dessus. S’il n’y en a aucun un jour donné, elle l’écrit et n’ajoute <b>jamais</b> un match
      non conforme pour atteindre un nombre. Le nombre de matchs affichés dépend donc des championnats qui jouent,
      pas d’un objectif à remplir.</p>
    <h2>Indice de domination</h2>
    <p>Score 0–100 purement descriptif : 40 % écart de victoires H2H (plafonné à 8), 20 % victoires récentes
      (plafonné à 3), 32 % écart de points (plafonné à 20), 8 % profondeur d’échantillon. Il trie les signaux ;
      il ne rend jamais un match conforme.</p>
    <h2>Cote juste</h2>
    <p>Deux lois de Poisson indépendantes avec λ = moyenne(attaque de l’équipe, défense de l’adversaire) sur la saison,
      puis P(1X) et P(X2). Estimation descriptive, <b>sans avantage du terrain ni calibration</b> : la cote affichée
      n’est pas un conseil de mise.</p>
    ${criteriaForm()}
    <h2>Limites assumées</h2>
    <ul>
      <li>Les classements sont reconstruits à partir des résultats collectés : forfaits, pénalités et play-offs
        peuvent différer du classement officiel.</li>
      <li>Un écart de 10 points en divisions inférieures reflète aussi un calendrier déséquilibré ; la condition
        « matchs joués ≥ ${c.minPlayed} » limite ce biais, elle ne l’annule pas.</li>
      <li>Les confrontations directes mélangent parfois plusieurs saisons et des effectifs différents.</li>
      <li>Sans clé API-Football, l’Afrique et une partie de l’Asie ne sont pas couvertes : l’application le dit
        au lieu de deviner.</li>
      <li>Une cote juste n’est pas une probabilité calibrée ; aucun modèle ne garantit un gain.</li>
    </ul>
    <div class="callout danger"><b>Jeu responsable.</b> 18+. Les paris peuvent créer une dépendance.
      Ne jouez jamais ce que vous ne pouvez pas perdre, et fixez-vous une limite avant de parier.</div>
  </div>`;
}

function viewJournal() {
  const rows = state.journal.slice().reverse();
  const won = state.journal.filter(r => r.result === 'won').length;
  const lost = state.journal.filter(r => r.result === 'lost').length;
  const pending = state.journal.filter(r => r.result === 'pending').length;
  const list = rows.length ? rows.map(entry => `<div class="journal-item" data-id="${esc(entry.id)}">
    <div class="top">
      <div>
        <div class="title"><b>${esc(entry.match)}</b></div>
        <div class="sub muted tiny">${esc(entry.league)} · ${esc(entry.kickoffLabel)}</div>
      </div>
      <div>${chip(entry.pick, 'ok')} ${chip(`indice ${entry.score}`, 'tier')}</div>
    </div>
    <div class="sub muted tiny">H2H ${esc(entry.h2h)} · ${esc(entry.ranking)}${entry.fair ? ` · cote juste ${esc(entry.fair)}` : ''}</div>
    <div class="result-btns">
      ${[['pending', 'En attente'], ['won', 'Gagné'], ['lost', 'Perdu'], ['void', 'Annulé']]
        .map(([value, label]) => `<button class="btn small ${entry.result === value ? 'is-on' : ''}" type="button"
          data-act="result" data-id="${esc(entry.id)}" data-result="${value}">${label}</button>`).join('')}
      <button class="btn small ghost" type="button" data-act="remove" data-id="${esc(entry.id)}">Supprimer</button>
    </div>
  </div>`).join('') : `<div class="empty"><div class="big">▤</div>
    <p><b>Journal vide.</b></p><p class="tiny">Ajoutez un signal depuis l’onglet Signaux : il reste sur cet appareil.</p></div>`;

  return `<div class="card">
    <div class="card-top"><h3>Journal local</h3>
      <div class="btn-row">
        <button class="btn small" type="button" data-act="export" ${state.journal.length ? '' : 'disabled'}>Export CSV</button>
        <button class="btn small ghost" type="button" data-act="clear" ${state.journal.length ? '' : 'disabled'}>Vider</button>
      </div>
    </div>
    <p class="muted tiny">${state.journal.length} entrée(s) · gagnées ${won} · perdues ${lost} · en attente ${pending}.
      Stockage local au navigateur, rien n’est envoyé.</p>
    ${list}
  </div>`;
}

/* ---------------- rendu ---------------- */


/* ---------------- capture d'écran ---------------- */

function captureLeagues() {
  return (state.data?.leagues || [])
    .filter(league => Array.isArray(league?.squad?.teams) && league.squad.teams.length > 1);
}

function captureTeamNames() {
  const names = new Set();
  for (const league of captureLeagues()) {
    for (const team of league.squad.teams) if (team?.name) names.add(team.name);
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'fr'));
}

function captureNumber(value) {
  if (value === '' || value === null || value === undefined) return Number.NaN;
  return Number(value);
}

function captureStandings() {
  const c = state.capture;
  return {
    home: { points: captureNumber(c.standings.home.points), played: captureNumber(c.standings.home.played) },
    away: { points: captureNumber(c.standings.away.points), played: captureNumber(c.standings.away.played) }
  };
}

function captureSide(side) {
  return side && Number.isFinite(side.points) && Number.isFinite(side.played) ? side : null;
}

function captureVerdict() {
  const c = state.capture;
  if (!c.home || !c.away || !c.rows.length) return null;
  const league = c.context?.league
    ? { id: c.context.league.id, name: c.context.league.name, country: c.context.league.country, tier: c.context.league.tier, confederation: c.context.league.confederation }
    : undefined;
  const built = buildCaptureMatch({
    homeName: c.home,
    awayName: c.away,
    rows: c.rows,
    standings: captureStandings(),
    league
  });
  if (built.resolved.total === 0) return { ...built, verdict: null };
  return { ...built, verdict: evaluateMatch(built.match, state.criteria) };
}

function captureAttention(list) {
  if (!list.length) return '';
  return `<ul class="reasons">${list.map(item => `<li>${esc(item)}</li>`).join('')}</ul>`;
}

function captureResultHtml() {
  const c = state.capture;
  if (c.error) return `<div class="callout danger">${esc(c.error)}</div>`;
  if (!c.done) return '';
  const built = captureVerdict();
  if (!built) {
    return `<div class="card empty"><p><b>Complète les deux équipes et au moins une confrontation.</b></p></div>`;
  }
  if (!built.verdict) {
    return `<div class="card empty"><p><b>Aucune confrontation exploitable.</b></p>
      ${captureAttention(built.resolved.warnings)}
      <p class="tiny">Vérifie les noms et les scores : chaque ligne doit opposer les deux équipes étudiées.</p></div>`;
  }
  const { match, resolved, verdict } = built;
  const status = STATUS[verdict.status] || STATUS.partial;
  const model = doubleChanceModel(match);
  const fair = model && verdict.pick ? (verdict.pick === '1X' ? model.fair1x : model.fairx2) : null;
  const signal = verdict.status === 'signal';
  const leagueLineText = [match.league?.country, match.league?.name, match.league?.tier]
    .filter(value => value && value !== '—').join(' · ');
  const head = signal
    ? `<div class="callout ok"><b>Éligible.</b> Les deux conditions désignent la même équipe :
        pari <b>${esc(verdict.pick)}</b> sur ${esc(verdict.dominantName)}.</div>`
    : `<p class="verdict-note"><b>Aucun pari proposé</b> : les deux conditions ne sont pas validées par la même équipe.</p>`;
  const reasons = verdict.reasons.length ? `<ul class="reasons">${verdict.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : '';
  return `<div class="card">
    <div class="card-top">
      <span class="chip ${status.cls}">${esc(status.label)}</span>
      <span class="tiny muted">${esc(leagueLineText || 'Capture')} · ${nf.format(resolved.total)} confrontation(s)</span>
    </div>
    <div class="teams">
      <div class="team home"><span class="name">${esc(match.home.name)}</span>${teamMeta(captureSide(match.standings.home))}</div>
      <div class="vs">reçoit</div>
      <div class="team away"><span class="name">${esc(match.away.name)}</span>${teamMeta(captureSide(match.standings.away))}</div>
    </div>
    ${signal ? head : ''}
    <ul class="checks">
      <li class="${verdict.h2h.ok ? '' : 'no'}"><b>Face-à-face</b><span>${esc(h2hSentence(verdict))}</span></li>
      <li class="${verdict.ranking.ok ? '' : 'no'}"><b>Classement</b><span>${rankingSentence(verdict)}</span></li>
    </ul>
    ${signal ? '' : head}
    ${reasons}
    ${fair ? `<p class="fair">Cote juste ${esc(verdict.pick)} ≈ <b>${nf2.format(fair)}</b></p>` : ''}
    ${duelSeries(match)}
    <p class="tiny muted">Données lues sur une capture puis corrigées à la main : elles ne proviennent pas de la
      collecte automatique et ne sont pas vérifiées par l’application.</p>
    ${captureAttention([...(c.warnings || []), ...resolved.warnings])}
  </div>`;
}

function captureRowTable() {
  const c = state.capture;
  if (!c.rows.length) {
    return `<p class="tiny muted">Aucune confrontation pour l’instant : ajoute une ligne ou choisis une capture.</p>`;
  }
  const rows = c.rows.map((row, index) => `<tr>
      <td><input type="date" data-cap="row" data-index="${index}" data-field="date" value="${esc(row.date || '')}" aria-label="Date ${index + 1}"></td>
      <td><input data-cap="row" data-index="${index}" data-field="homeName" value="${esc(row.homeName || '')}" aria-label="Équipe recevante ${index + 1}" placeholder="équipe"></td>
      <td class="score">
        <input type="number" min="0" max="20" inputmode="numeric" data-cap="row" data-index="${index}" data-field="homeGoals" value="${esc(row.homeGoals ?? '')}" aria-label="Buts recevant ${index + 1}">
        <span aria-hidden="true">–</span>
        <input type="number" min="0" max="20" inputmode="numeric" data-cap="row" data-index="${index}" data-field="awayGoals" value="${esc(row.awayGoals ?? '')}" aria-label="Buts visiteur ${index + 1}">
      </td>
      <td><input data-cap="row" data-index="${index}" data-field="awayName" value="${esc(row.awayName || '')}" aria-label="Équipe visiteuse ${index + 1}" placeholder="équipe"></td>
      <td><button class="btn small ghost" type="button" data-act="capture-del" data-index="${index}" aria-label="Supprimer la ligne ${index + 1}">✕</button></td>
    </tr>`).join('');
  return `<div class="review-wrap"><table class="review">
      <thead><tr><th>Date</th><th>Reçoit</th><th class="score">Score</th><th>Se déplace</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
}

function viewCapture() {
  const c = state.capture;
  const teams = captureTeamNames();

  const intro = `<div class="card">
    <h3>Lire une capture</h3>
    <p class="tiny muted">Choisis une capture d’écran (FotMob, FlashScore, autre) : l’image est lue
      <b>sur ton appareil</b>, rien n’est envoyé à un serveur et aucune clé n’est demandée.
      L’application affiche ensuite ce qu’elle a compris — tu corriges, puis elle applique
      exactement les mêmes conditions que partout ailleurs.</p>
    <p class="tiny muted">Première utilisation : le moteur de lecture (≈ 4,7 Mo) est téléchargé une seule fois,
      puis conservé en cache. Les captures suivantes sont immédiates.</p>
  </div>`;

  const picker = `<div class="card">
    <label class="dropzone" id="captureDrop" for="captureFile">
      <b>Choisir une capture</b>
      <span class="tiny muted">PNG ou JPG · appareil photo accepté · glisse l’image ici · ou colle-la (Ctrl+V)</span>
      <input id="captureFile" class="dropzone-input" type="file" accept="image/*" multiple>
    </label>
    <div class="btn-row" style="margin-top:10px">
      <button class="btn small" type="button" data-act="capture-pick">Parcourir mes fichiers</button>
      <button class="btn small ghost" type="button" data-act="capture-manual">Saisir à la main</button>
      <button class="btn small ghost" type="button" data-act="capture-sample">Essayer avec un exemple</button>
      <button class="btn small ghost" type="button" data-act="capture-reset">Tout effacer</button>
    </div>
    ${c.busy ? `<div class="progress" role="status" aria-live="polite"><div id="captureProgress" class="tiny">${esc(c.progress || 'Lecture…')}</div></div>` : ''}
    <p class="tiny muted" style="margin-top:8px">Si la lecture échoue, tu n’es pas bloqué : « Saisir à la main » ouvre
      le tableau vide et tout se calcule de la même façon.</p>
  </div>`;

  const review = `<div class="card">
    <h3>Ce que l’application a compris</h3>
    <p class="tiny muted">Corrige ce qui est faux : l’OCR se trompe parfois sur les noms ou les scores.
      Les points du classement sont repris de l’instantané publié quand les deux clubs y figurent.</p>
    <div class="grid2">
      <label class="field">Reçoit (domicile)
        <input id="cap-home" data-cap="home" list="captureTeams" value="${esc(c.home)}" placeholder="équipe à domicile">
      </label>
      <label class="field">Se déplace (extérieur)
        <input id="cap-away" data-cap="away" list="captureTeams" value="${esc(c.away)}" placeholder="équipe à l’extérieur">
      </label>
    </div>
    <div class="grid3" style="margin-top:10px">
      <label class="field">Points ${esc(c.home || 'A')}
        <input type="number" min="0" max="200" inputmode="numeric" data-cap="pts-home" value="${esc(c.standings.home.points)}">
      </label>
      <label class="field">Joués ${esc(c.home || 'A')}
        <input type="number" min="0" max="60" inputmode="numeric" data-cap="played-home" value="${esc(c.standings.home.played)}">
      </label>
      <label class="field">Points ${esc(c.away || 'B')}
        <input type="number" min="0" max="200" inputmode="numeric" data-cap="pts-away" value="${esc(c.standings.away.points)}">
      </label>
      <label class="field">Joués ${esc(c.away || 'B')}
        <input type="number" min="0" max="60" inputmode="numeric" data-cap="played-away" value="${esc(c.standings.away.played)}">
      </label>
    </div>
    <p class="tiny muted">${c.context
      ? `Points et matchs joués repris de <b>${esc(c.context.league.name)}</b> (instantané publié) — modifiables à la main.`
      : 'Ces deux clubs ne figurent pas dans l’instantané publié : saisis leurs points et leurs matchs joués.'}</p>
    <datalist id="captureTeams">${teams.map(name => `<option value="${esc(name)}"></option>`).join('')}</datalist>
    <h4 class="sub">Confrontations (${c.rows.length})</h4>
    ${captureRowTable()}
    <div class="btn-row" style="margin-top:10px">
      <button class="btn small ghost" type="button" data-act="capture-add">Ajouter une ligne</button>
      <button class="btn primary" type="button" data-act="capture-run">Calculer le verdict</button>
    </div>
    ${captureAttention(c.warnings || [])}
    ${c.text ? `<details class="rawtext"><summary>Texte lu sur l’image (${nf.format(c.text.length)} caractères)</summary>
      <pre>${esc(c.text)}</pre></details>` : ''}
  </div>
  <div id="captureResult" class="manual-result">${captureResultHtml()}</div>`;

  return `${intro}${picker}${review}`;
}

function syncCaptureFromDom() {
  const c = state.capture;
  const read = selector => {
    const node = $(selector);
    return node ? node.value : null;
  };
  const home = read('[data-cap="home"]');
  const away = read('[data-cap="away"]');
  if (home !== null) c.home = home.trim();
  if (away !== null) c.away = away.trim();
  const pointsHome = read('[data-cap="pts-home"]');
  if (pointsHome !== null) c.standings.home.points = pointsHome;
  const pointsAway = read('[data-cap="pts-away"]');
  if (pointsAway !== null) c.standings.away.points = pointsAway;
  const playedHome = read('[data-cap="played-home"]');
  if (playedHome !== null) c.standings.home.played = playedHome;
  const playedAway = read('[data-cap="played-away"]');
  if (playedAway !== null) c.standings.away.played = playedAway;
  document.querySelectorAll('[data-cap="row"]').forEach(node => {
    const index = Number(node.dataset.index);
    const field = node.dataset.field;
    if (!c.rows[index] || !field) return;
    c.rows[index][field] = node.value;
  });
}

function captureAutofill() {
  const c = state.capture;
  if (!c.home || !c.away) return false;
  const context = findCaptureContext(captureLeagues(), c.home, c.away);
  c.context = context;
  if (!context) return false;
  c.standings = {
    home: { points: context.standings.home.points, played: context.standings.home.played },
    away: { points: context.standings.away.points, played: context.standings.away.played }
  };
  const setValue = (selector, value) => {
    const node = $(selector);
    if (node) node.value = value ?? '';
  };
  setValue('[data-cap="pts-home"]', c.standings.home.points);
  setValue('[data-cap="played-home"]', c.standings.home.played);
  setValue('[data-cap="pts-away"]', c.standings.away.points);
  setValue('[data-cap="played-away"]', c.standings.away.played);
  return true;
}

function refreshCaptureResult() {
  const box = el('captureResult');
  if (box) box.innerHTML = captureResultHtml();
}

function captureLoadRows(rows, warnings) {
  const c = state.capture;
  c.rows = rows;
  c.warnings = warnings || [];
  c.done = false;
  c.error = '';
  const guessed = guessCaptureTeams(rows);
  if (guessed) {
    c.home = guessed.home;
    c.away = guessed.away;
  }
}

async function handleCaptureFiles(files) {
  const c = state.capture;
  const list = [...(files || [])];
  if (!list.length) return;
  c.busy = true;
  c.progress = 'Préparation…';
  c.error = '';
  render();
  const texts = [];
  try {
    const { readImage } = await import('./ocr.mjs');
    const read = async (psm, passLabel) => {
      const found = [];
      for (const [index, file] of list.entries()) {
        const { text } = await readImage(file, {
          psm,
          onProgress: value => {
            const label = `${passLabel} · ${value.phase || 'lecture'} · ${Math.round((value.ratio || 0) * 100)} %`
              + (list.length > 1 ? ` · capture ${index + 1}/${list.length}` : '');
            c.progress = label;
            const node = el('captureProgress');
            if (node) node.textContent = label;
          }
        });
        found.push(text);
      }
      return found;
    };

    /* Une seule lecture ne suffit pas : le mode « bloc » lit mieux les noms,
       le mode « texte épars » rattrape les lignes avec logos. On garde la
       lecture qui permet de rattacher le plus de lignes aux deux équipes. */
    const quality = rows => {
      const guessed = guessCaptureTeams(rows);
      if (!guessed) return 0;
      return captureOutcomes(rows, guessed.home, guessed.away).total;
    };

    texts.push(...await read('6', 'lecture'));
    let parsed = parseCaptureText(texts.join('\n'));
    let score = quality(parsed.rows);
    if (score < 3) {
      const second = await read('11', 'seconde lecture');
      const merged = parseCaptureText([...texts, ...second].join('\n'));
      const mergedScore = quality(merged.rows);
      if (mergedScore > score) {
        texts.push(...second);
        parsed = merged;
        score = mergedScore;
      }
    }
    state.capture.text = texts.join('\n');
    captureLoadRows(parsed.rows, parsed.warnings);
    if (parsed.rows.length) {
      captureAutofill();
      toast(`${parsed.rows.length} confrontation(s) lue(s) — vérifie avant de calculer`);
    } else {
      c.error = 'Aucun score reconnu sur cette capture. Essaie une image plus nette, ou saisis les lignes à la main.';
    }
  } catch (error) {
    c.error = `Lecture impossible : ${error?.message || error}. Tu peux saisir les lignes à la main.`;
  } finally {
    c.busy = false;
    c.progress = '';
    render();
  }
}

function renderBanner() {
  const banner = el('banner');
  const data = state.data;
  if (!data) { banner.hidden = true; return; }
  const demo = data.mode === 'demo';
  banner.hidden = false;
  banner.className = `banner ${demo ? 'demo' : 'live'}`;
  const updated = data.updatedAt ? new Date(data.updatedAt).toLocaleString('fr-FR') : 'inconnu';
  const message = demo
    ? `<strong>Mode démonstration.</strong> Classements, confrontations et affiches sont <strong>générés</strong>
       pour montrer le fonctionnement. Aucun de ces signaux n’est réel et aucun ne doit être joué.
       Lancez le collecteur pour des données réelles.`
    : `<strong>Données réelles.</strong> Instantané du ${esc(updated)} ·
       ${nf.format(data.matches?.length || 0)} affiche(s) · ${nf.format(data.leagues?.length || 0)} championnat(s).`;
  banner.innerHTML = `<span class="dot" aria-hidden="true"></span>
    <span>${message}</span>
    <span class="tiny muted">${esc(updated)}</span>`;
}

function render() {
  const view = el('view');
  if (!state.data) {
    view.innerHTML = '<div class="card empty">Chargement des données…</div>';
    return;
  }
  const renderers = {
    signals: viewSignals,
    scanner: viewScanner,
    duel: viewDuel,
    capture: viewCapture,
    coverage: viewCoverage,
    method: viewMethod,
    journal: viewJournal
  };
  view.innerHTML = (renderers[state.tab] || viewSignals)();
  document.querySelectorAll('.tab').forEach(tab => {
    const active = tab.dataset.tab === state.tab;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  const manual = el('manualResult');
  if (manual) manual.innerHTML = manualResultHtml();
  renderBanner();
  const version = el('foot-version');
  if (version) {
    version.textContent = `Version ${APP_VERSION} · ${APP_BUILD} · données et interface vérifiées à chaque chargement`;
  }
  const source = el('foot-source');
  if (source) {
    const data = state.data;
    source.textContent = `Source : ${state.source} · mode ${data.mode} · MAJ ${data.updatedAt || 'inconnue'}`;
  }
}

/* ---------------- actions ---------------- */

function goDay(delta) {
  const days = dataDays();
  if (!days.length) return;
  const index = days.indexOf(state.day);
  if (index === -1) { state.day = days[0]; render(); return; }
  const next = Math.min(days.length - 1, Math.max(0, index + delta));
  state.day = days[next];
  render();
}

function readManualInputs() {
  const read = id => {
    const node = el(id);
    return node ? node.value : '';
  };
  state.manual = {
    homeName: read('m-home') || 'Équipe A',
    awayName: read('m-away') || 'Équipe B',
    winsHome: Number(read('m-winsA')),
    winsAway: Number(read('m-winsB')),
    recentHome: Number(read('m-recentA')),
    recentAway: Number(read('m-recentB')),
    pointsHome: Number(read('m-ptsA')),
    pointsAway: Number(read('m-ptsB')),
    playedHome: Number(read('m-playedA')),
    playedAway: Number(read('m-playedB'))
  };
}

function addToJournal(matchId) {
  const match = (state.data?.matches || []).find(item => item.id === matchId);
  if (!match) return;
  if (state.journal.some(entry => entry.matchId === matchId)) { toast('Déjà dans le journal'); return; }
  const verdict = evaluateMatch(match, state.criteria);
  if (verdict.status !== 'signal') { toast('Match non conforme : non ajouté'); return; }
  const model = doubleChanceModel(match);
  const fair = model ? (verdict.pick === '1X' ? model.fair1x : model.fairx2) : null;
  state.journal.push({
    id: `${matchId}-${Date.now()}`,
    matchId,
    addedAt: new Date().toISOString(),
    kickoff: match.kickoff,
    kickoffLabel: `${dayLabel(dayKeyOf(match.kickoff, tzOffset()), false)} ${timeLabel(match.kickoff, match.timeKnown)}`,
    league: `${match.league?.name || ''} · ${match.league?.country || ''}`,
    match: `${match.home.name} – ${match.away.name}`,
    pick: verdict.pick,
    score: verdict.score,
    h2h: `${verdict.h2h.winsHome}–${verdict.h2h.winsAway} (écart ${verdict.h2h.gap})`,
    ranking: `écart ${verdict.ranking.gap} pts`,
    odds: fair ? nf2.format(fair) : '',
    fair: fair ? nf2.format(fair) : '',
    result: 'pending'
  });
  saveJournal();
  render();
  toast('Ajouté au journal');
}

function exportJournal() {
  if (!state.journal.length) return;
  const rows = state.journal.map(entry => ({
    ...entry,
    result: ({ pending: 'En attente', won: 'Gagné', lost: 'Perdu', void: 'Annulé' })[entry.result] || entry.result
  }));
  const columns = JOURNAL_COLUMNS.map(column => ({
    label: column.label,
    value: row => (column.key === 'odds' ? row.fair : column.value(row))
  }));
  const csv = toCsv(rows, columns);
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `dominaradar-journal-${todayKey()}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  toast('Export CSV prêt');
}

async function importSnapshot(file) {
  try {
    const text = await file.text();
    const payload = JSON.parse(text);
    if (!payload || !Array.isArray(payload.matches)) throw new Error('format');
    state.data = payload;
    state.source = `import local (${file.name})`;
    state.day = dataDays()[0] || todayKey();
    render();
    toast('Instantané importé');
  } catch {
    toast('JSON illisible : attendu un instantané DominaRadar');
  }
}

/* ---------------- écouteurs ---------------- */

document.addEventListener('click', event => {
  const target = event.target.closest('[data-act], [data-tab]');
  if (!target) return;
  const action = target.dataset.act;
  const tab = target.dataset.tab;

  if (tab && !action) {
    state.tab = tab;
    render();
    return;
  }
  switch (action) {
    case 'tab':
      state.tab = target.dataset.tab;
      render();
      break;
    case 'day':
      state.day = target.dataset.day;
      render();
      break;
    case 'prevday':
      goDay(-1);
      break;
    case 'nextday':
      goDay(1);
      break;
    case 'detail': {
      const id = target.dataset.id;
      if (state.expanded.has(id)) state.expanded.delete(id); else state.expanded.add(id);
      render();
      break;
    }
    case 'journal':
      addToJournal(target.dataset.id);
      break;
    case 'duel-run':
      state.duel = { ...state.duel, done: true };
      state.tab = 'duel';
      render();
      break;
    case 'duel-reset':
      state.duel = { league: '', home: '', away: '', done: false };
      render();
      break;
    case 'capture-run':
      syncCaptureFromDom();
      captureAutofill();
      state.capture.done = true;
      state.tab = 'capture';
      render();
      break;
    case 'capture-add':
      syncCaptureFromDom();
      state.capture.rows = [...state.capture.rows, { date: '', homeName: '', awayName: '', homeGoals: '', awayGoals: '' }];
      state.capture.done = false;
      render();
      break;
    case 'capture-del': {
      syncCaptureFromDom();
      const index = Number(target.dataset.index);
      state.capture.rows = state.capture.rows.filter((_, position) => position !== index);
      state.capture.done = false;
      render();
      break;
    }
    case 'capture-pick': {
      const input = el('captureFile');
      if (input) input.click();
      break;
    }
    case 'capture-manual':
      state.capture.rows = [...state.capture.rows, { date: '', homeName: '', awayName: '', homeGoals: '', awayGoals: '' }];
      state.capture.done = false;
      state.tab = 'capture';
      render();
      toast('Ligne ajoutée : saisis les deux équipes et le score');
      break;
    case 'capture-sample': {
      const parsed = parseCaptureText(CAPTURE_SAMPLE);
      captureLoadRows(parsed.rows, parsed.warnings);
      captureAutofill();
      render();
      toast('Exemple chargé : corrige les noms puis calcule');
      break;
    }
    case 'capture-reset':
      state.capture = {
        home: '', away: '', rows: [], context: null, warnings: [], text: '', error: '',
        busy: false, done: false, progress: '',
        standings: { home: { points: '', played: '' }, away: { points: '', played: '' } }
      };
      render();
      break;
    case 'result':
      state.journal = state.journal.map(entry => entry.id === target.dataset.id
        ? { ...entry, result: target.dataset.result } : entry);
      saveJournal();
      render();
      break;
    case 'remove':
      state.journal = state.journal.filter(entry => entry.id !== target.dataset.id);
      saveJournal();
      render();
      break;
    case 'export':
      exportJournal();
      break;
    case 'clear':
      if (confirm('Vider le journal local ?')) {
        state.journal = [];
        saveJournal();
        render();
      }
      break;
    case 'reset-criteria':
      state.criteria = { ...CRITERIA_DEFAULT };
      saveCriteria();
      render();
      toast('Seuils par défaut rétablis');
      break;
    case 'reload':
      loadData().then(({ data, source }) => {
        state.data = data;
        state.source = source;
        state.day = dataDays()[0] || todayKey();
        render();
      });
      break;
    default:
      break;
  }
});

document.addEventListener('input', event => {
  const target = event.target;
  if (target.id === 'fq') {
    state.filters.q = target.value;
    clearTimeout(document.fqTimer);
    document.fqTimer = setTimeout(() => {
      const selection = target.selectionStart;
      render();
      const next = el('fq');
      if (next) { next.focus(); next.setSelectionRange(selection, selection); }
    }, 220);
  }
  if (target.dataset && target.dataset.crit) {
    // pas de re-rendu pendant la frappe : on enregistre, le « change » applique les bornes
    state.criteria = normalizeCriteria({ ...state.criteria, [target.dataset.crit]: target.value });
    saveCriteria();
  }
  if (target.dataset && target.dataset.cap) {
    syncCaptureFromDom();
    if (target.dataset.cap === 'home' || target.dataset.cap === 'away') captureAutofill();
    refreshCaptureResult();
    return;
  }
  if (target.closest('#manualBlock')) {
    readManualInputs();
    const box = el('manualResult');
    if (box) box.innerHTML = manualResultHtml();
  }
});

document.addEventListener('change', event => {
  const target = event.target;
  if (target.id === 'fleague') { state.filters.league = target.value; render(); }
  if (target.id === 'duelLeague') {
    state.duel = { league: target.value, home: '', away: '', done: false };
    render();
  }
  if (target.id === 'duelHome') { state.duel = { ...state.duel, home: target.value, done: false }; render(); }
  if (target.id === 'duelAway') { state.duel = { ...state.duel, away: target.value, done: false }; render(); }
  if (target.id === 'fstatus') { state.filters.status = target.value; render(); }
  if (target.id === 'importJson' && target.files?.[0]) importSnapshot(target.files[0]);
  if (target.id === 'captureFile' && target.files?.length) handleCaptureFiles(target.files);
  if (target.dataset && target.dataset.crit) {
    state.criteria = normalizeCriteria({ ...state.criteria, [target.dataset.crit]: target.value });
    saveCriteria();
    render();
  }
});

document.addEventListener('dragover', event => {
  if (!event.target.closest || !event.target.closest('#captureDrop')) return;
  event.preventDefault();
  event.target.closest('#captureDrop').classList.add('is-over');
});

document.addEventListener('dragleave', event => {
  const zone = event.target.closest && event.target.closest('#captureDrop');
  if (zone) zone.classList.remove('is-over');
});

document.addEventListener('drop', event => {
  const zone = event.target.closest && event.target.closest('#captureDrop');
  if (!zone) return;
  event.preventDefault();
  zone.classList.remove('is-over');
  const files = [...(event.dataTransfer?.files || [])].filter(file => file.type.startsWith('image/'));
  if (files.length) handleCaptureFiles(files);
  else toast('Dépose une image (PNG ou JPG)');
});

document.addEventListener('paste', event => {
  if (state.tab !== 'capture') return;
  const files = [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith('image/'));
  if (!files.length) return;
  event.preventDefault();
  handleCaptureFiles(files);
});

document.addEventListener('toggle', event => {
  if (event.target.id === 'manualBlock') {
    state.manualOpen = event.target.open;
    readManualInputs();
    const box = el('manualResult');
    if (box) box.innerHTML = manualResultHtml();
  }
}, true);

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  const button = el('install');
  button.hidden = false;
  button.addEventListener('click', () => {
    button.hidden = true;
    event.prompt();
  }, { once: true });
});

/* Vide caches et service workers, puis recharge avec un paramètre unique :
   la sortie de secours si une ancienne version s'accroche. */
async function forceUpdate() {
  toast('Mise à jour forcée — rechargement…');
  try {
    const registrations = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
    await Promise.all(registrations.map(registration => registration.unregister()));
  } catch { /* rien à désinscrire */ }
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map(key => caches.delete(key)));
  } catch { /* pas de cache accessible */ }
  const url = new URL(location.href);
  url.searchParams.set('maj', String(Date.now()));
  location.replace(url.href);
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js');
      registration.update().catch(() => undefined);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update().catch(() => undefined);
      });
      /* Une nouvelle version prend la main → un seul rechargement, une seule fois. */
      const hadController = Boolean(navigator.serviceWorker.controller);
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloading) return;
        if (sessionStorage.getItem(STORE_RELOAD) === APP_VERSION) return;
        reloading = true;
        sessionStorage.setItem(STORE_RELOAD, APP_VERSION);
        toast(`Nouvelle version ${APP_VERSION} — rechargement`);
        setTimeout(() => location.reload(), 500);
      });
    } catch { /* hors ligne : l'application fonctionne sans service worker */ }
  });
}

const updateButton = el('forceUpdate');
if (updateButton) updateButton.addEventListener('click', forceUpdate);

/* ---------------- démarrage ---------------- */

(async function init() {
  render();
  const { data, source } = await loadData();
  state.data = data;
  state.source = source;
  const days = dataDays();
  state.day = days.includes(todayKey()) ? todayKey() : (days[0] || todayKey());
  render();
})();
