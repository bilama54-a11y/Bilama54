import { T_HOME_LIMIT, T_AWAY_LIMIT, DEF_RANK_LIMIT, MIN_RANK_GAP, prepare, domSignal } from './engine.mjs';
import { FALLBACK_DATA } from './fallback.js';

'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const LS = { cache: 'hd_data_v1', journal: 'hd_journal_v1', prefs: 'hd_prefs_v1' };

const DATA_URLS = [
  './data/nba-hoopdom.json',
  '../data/nba-hoopdom.json',
  'https://raw.githubusercontent.com/bilama54-a11y/Bilama54/main/data/nba-hoopdom.json'
];

const state = {
  raw: null, prep: null, tab: 'signaux',
  signalFilter: 'signals', signalStrongOnly: false,
  fixtureWindow: 14, rankSort: 'def', proximityFilter: 'all',
  duelHome: '', duelAway: '',
  journal: [], canInstall: false, origin: 'fallback', lastLoad: 0
};
let deferredPrompt = null;

/* ----------------------- utilitaires ----------------------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const fmt1 = v => (v == null || !isFinite(v)) ? '—' : nf1.format(v);
const ok = c => c ? '<span class="ok">✓</span>' : '<span class="no">✕</span>';
const fmtDate = iso => {
  const d = new Date(iso + 'T12:00:00Z');
  return isNaN(d) ? esc(iso) : d.toLocaleDateString('fr-FR',
    { weekday: 'short', day: '2-digit', month: 'short' });
};
const fixtureWhen = f => [f.date ? fmtDate(f.date) : '', f.time ? f.time + ' UTC' : '']
  .filter(Boolean).join(' · ');

function signalChip(s) {
  if (s.signal) return '<span class="chip sig">SIGNAL · domicile favori</span>';
  return `<span class="chip n">AUCUN SIGNAL · ${s.passed}/4</span>`;
}

/* Condition manquante (pour le mode proximité : matchs à 3/4). */
const FAIL_LABEL = {
  tHome: `T domicile ≥ ${T_HOME_LIMIT}`,
  tAway: 'profil visiteur non rempli',
  rankHome: `rang déf. domicile ≥ ${DEF_RANK_LIMIT}`,
  gap: `écart de rang < ${MIN_RANK_GAP}`,
};
const failingOf = s => s.conditions.find(c => !c.ok) || null;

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
const TABS = ['signaux', 'matchs', 'proximite', 'classements', 'duel', 'journal', 'install'];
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
  const { signalFilter, signalStrongOnly, fixtureWindow, rankSort, proximityFilter, duelHome, duelAway, tab } = state;
  try { localStorage.setItem(LS.prefs, JSON.stringify({ signalFilter, signalStrongOnly, fixtureWindow, rankSort, proximityFilter, duelHome, duelAway, tab })); } catch { }
}
function loadPrefs() {
  try { Object.assign(state, JSON.parse(localStorage.getItem(LS.prefs) || '{}')); } catch { }
  if (!['signals', 'all'].includes(state.signalFilter)) state.signalFilter = 'signals';
  if (![7, 14].includes(Number(state.fixtureWindow))) state.fixtureWindow = 14;
  if (!['def', 'att', 'tot', 'name'].includes(state.rankSort)) state.rankSort = 'def';
  if (!['all', 'tHome', 'tAway', 'rankHome', 'gap'].includes(state.proximityFilter)) state.proximityFilter = 'all';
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
  return !!(j && Array.isArray(j.teams) && j.teams.length >= 2 && Array.isArray(j.fixtures));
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
      state.lastLoad = Date.now();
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

/* ----------------------- rendu commun des signaux ----------------------- */
function teamLine(t) {
  return `<b>${esc(t.name)}</b> — P <b>${fmt1(t.p)}</b> · PE <b>${fmt1(t.pe)}</b> · T <b>${fmt1(t.total)}</b> · rang déf. <b>${t.rankDef}-</b>`;
}
function conditionsHtml(s) {
  const { home, away } = s;
  const bits = [teamLine(home), teamLine(away),
    `Moyenne NBA des totaux (P+PE) : <b>${fmt1(s.lg.muTotal)}</b>`];
  for (const c of s.conditions) {
    let val;
    if (c.id === 'gap') val = c.value > 0 ? '+' + c.value : c.value;
    else if (c.id === 'tAway') {
      const prof = s.awayProfile === 'low' ? ' (profil bas)' : s.awayProfile === 'high-bad' ? ' (profil haut + mauvaise déf.)' : '';
      val = `${fmt1(c.value)} · rang déf. ${s.rankDefAway}${prof}`;
    } else val = fmt1(c.value);
    bits.push(`${esc(c.label)} : ${ok(c.ok)} <b>${val}</b>`);
  }
  if (s.signal) {
    bits.push(`<b>Équipe la mieux placée pour gagner : ${esc(s.pick.name)}</b> (domicile) — signal vrai, les 4 conditions sont réunies.`);
  } else {
    bits.push(`<b>Aucun signal</b> — ${s.passed}/4 conditions remplies. Pas de pick : le match ne respecte pas la configuration.`);
  }
  return bits.map(b => `<li>${b}</li>`).join('');
}

function signalCard(f, s, manual) {
  const key = manual ? 'manuel' : `${f.homeId}|${f.awayId}|${f.date}`;
  const inJournal = state.journal.some(j => j.key === key && j.signal);
  return `
  <article class="card signal ${s.signal ? 'sig-on' : ''}">
    <div class="sig-head">
      ${signalChip(s)}
      <span class="sig-when">${manual ? 'Duel manuel' : esc(fixtureWhen(f))}</span>
      ${s.lowSample ? '<span class="chip warn">échantillon &lt; 8</span>' : ''}
    </div>
    <h3>${esc(f.home)} <span class="vs">–</span> ${esc(f.away)}</h3>
    ${s.signal ? `<p class="pick">🏠 Pick : <b>${esc(s.pick.name)}</b> (domicile)</p>` : ''}
    <p class="sig-league">NBA ${esc(state.raw.season || '')} · moyenne des totaux <b>${fmt1(s.lg.muTotal)}</b></p>
    <ul class="conds">${conditionsHtml(s)}</ul>
    ${s.signal ? `<div class="sig-actions">
      <button class="ghost-btn ${inJournal ? 'done' : ''}" data-journal="${esc(key)}" ${inJournal ? 'disabled' : ''}>
        ${inJournal ? '✓ Dans le journal' : '＋ Journal'}
      </button>
    </div>` : '<p class="muted">Match sans signal : il ne respecte pas la configuration.</p>'}
  </article>`;
}

/* ----------------------- rendu : signaux ----------------------- */
function upcomingFixtures() {
  const { prep } = state;
  if (!prep) return [];
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const limit = today.getTime() + state.fixtureWindow * 86400000;
  return prep.fixtures
    .map(f => {
      const dt = new Date(`${f.date}T${f.time || '00:00'}:00Z`).getTime();
      return { f, dt, inWindow: dt >= today.getTime() && dt < limit };
    })
    .filter(x => x.inWindow)
    .map(x => ({ f: x.f, s: domSignal(state.prep.teamsById[x.f.homeId], state.prep.teamsById[x.f.awayId], x.f.lg || state.prep.lg) }))
    .filter(x => x.s)
    .sort((a, b) => (a.f.date + a.f.time).localeCompare(b.f.date + b.f.time));
}
function renderSignals() {
  const all = upcomingFixtures();
  const list = all.filter(({ s }) =>
    state.signalFilter === 'all' || s.signal);
  const withSignal = all.filter(x => x.s.signal).length;
  $('#signalsSummary').innerHTML = `<span class="pill sig">SIGNAL ${withSignal}</span>
    <span class="muted">${all.length - withSignal} sans signal · ${all.length} match(s) examiné(s) sur ${state.fixtureWindow} jours · ${list.length} affiché(s)</span>`;
  $('#signalsList').innerHTML = list.length
    ? list.map(({ f, s }) => signalCard(f, s, false)).join('')
    : '<p class="empty">Aucun match avec signal sur cette fenêtre — c\'est la configuration qui décide : hors critères, pas de pick.</p>';
  bindJournalButtons('#signalsList');
}
function renderFixtures() {
  const rows = upcomingFixtures();
  const withSignal = rows.filter(x => x.s.signal).length;
  $('#fixturesSummary').innerHTML = `<span class="pill sig">SIGNAL ${withSignal}</span>
    <span class="muted">${rows.length} match(s) dans les ${state.fixtureWindow} prochains jours (heures UTC)</span>`;
  $('#fixturesList').innerHTML = rows.length
    ? rows.map(({ f, s }) => signalCard(f, s, false)).join('')
    : '<p class="empty">Aucun match programmé dans cette fenêtre.</p>';
  bindJournalButtons('#fixturesList');
}

/* ----------------------- rendu : proximité (matchs à 3/4) ----------------------- */
function proximityCard(f, s, manual) {
  const key = manual ? 'manuel' : `${f.homeId}|${f.awayId}|${f.date}`;
  const fail = failingOf(s);
  const inJournal = state.journal.some(j => j.key === key);
  return `
  <article class="card signal sig-prox">
    <div class="sig-head">
      <span class="chip prox">PROXIMITÉ · 3/4</span>
      <span class="sig-when">${manual ? 'Duel manuel' : esc(fixtureWhen(f))}</span>
      ${s.lowSample ? '<span class="chip warn">échantillon &lt; 8</span>' : ''}
    </div>
    <h3>${esc(f.home)} <span class="vs">–</span> ${esc(f.away)}</h3>
    <p class="pick prox-pick">Manque : <b>${esc(FAIL_LABEL[fail.id])}</b> — si remplie, pick = <b>${esc(f.home)}</b> (domicile)</p>
    <p class="sig-league">NBA ${esc(state.raw.season || '')} · moyenne des totaux <b>${fmt1(s.lg.muTotal)}</b></p>
    <ul class="conds">${conditionsHtml(s)}</ul>
    <div class="sig-actions">
      <button class="ghost-btn ${inJournal ? 'done' : ''}" data-prox="${esc(key)}" ${inJournal ? 'disabled' : ''}>
        ${inJournal ? '✓ Dans le journal' : '＋ Journal'}
      </button>
    </div>
  </article>`;
}
function renderProximity() {
  const all = upcomingFixtures();
  const prox = all.filter(({ s }) => !s.signal && s.passed === 3);
  const byFail = {};
  for (const { s } of prox) {
    const id = failingOf(s).id;
    byFail[id] = (byFail[id] || 0) + 1;
  }
  const filter = state.proximityFilter;
  const list = filter === 'all' ? prox : prox.filter(({ s }) => failingOf(s).id === filter);
  const pills = Object.entries(byFail).map(([id, n]) =>
    `<button class="pill prox ${filter === id ? 'on' : ''}" data-prox-filter="${id}">${esc(FAIL_LABEL[id])} · ${n}</button>`).join('');
  $('#proximitySummary').innerHTML = `<button class="pill prox ${filter === 'all' ? 'on' : ''}" data-prox-filter="all">PROXIMITÉ 3/4 · ${prox.length}</button>${pills}
    <span class="muted">${list.length} affiché(s) sur ${all.length} match(s) examinés — touche un pastille pour filtrer par condition manquante</span>`;
  $('#proximityList').innerHTML = list.length
    ? list.map(({ f, s }) => proximityCard(f, s, false)).join('')
    : '<p class="empty">Aucun match à 3/4 conditions sur cette fenêtre.</p>';
  bindProxButtons('#proximityList');
  $$('#proximitySummary [data-prox-filter]').forEach(b => {
    b.onclick = () => { state.proximityFilter = b.dataset.proxFilter; savePrefs(); renderProximity(); };
  });
}
function bindProxButtons(scope) {
  $$(`${scope} [data-prox]`).forEach(btn => {
    btn.onclick = () => {
      const key = btn.dataset.prox;
      const [homeId, awayId, date] = key.split('|');
      const f = state.prep.fixtures.find(x => x.homeId === homeId && x.awayId === awayId && x.date === date);
      if (!f) return;
      const s = domSignal(state.prep.teamsById[f.homeId], state.prep.teamsById[f.awayId], state.prep.lg);
      if (!s || s.signal || s.passed !== 3) return;
      addJournal(f, s, false);
    };
  });
}

/* ----------------------- rendu : classements ----------------------- */
function renderRankings() {
  const { prep } = state;
  const el = $('#rankingsCard');
  if (!prep || !prep.lg) { el.innerHTML = '<p class="empty">Données indisponibles.</p>'; return; }
  const key = state.rankSort;
  const sorted = [...prep.teams].sort((a, b) =>
    key === 'def' ? a.rankDef - b.rankDef || a.pe - b.pe
      : key === 'att' ? a.rankAtt - b.rankAtt || b.p - a.p
        : key === 'tot' ? a.rankTot - b.rankTot || a.total - b.total
          : a.name.localeCompare(b.name));
  const vocChip = t => t.vocation === 'offensive' ? `<span class="chip off">offensive</span>`
    : t.vocation === 'défensive' ? `<span class="chip def">défensive</span>` : '<span class="chip n">neutre</span>';
  el.innerHTML = `
    <div class="sig-head">
      <h3>NBA — moyenne des totaux ${fmt1(prep.lg.muTotal)}</h3>
      <span class="sig-when">${sorted.length} équipes</span>
    </div>
    <table class="rank">
      <thead><tr><th>Équipe</th><th>MJ</th><th>P</th><th>Att.</th><th>PE</th><th>Déf.</th><th>T=P+PE</th><th>Tot.</th><th>Vocation</th></tr></thead>
      <tbody>${sorted.map(t => `<tr>
        <td class="team">${esc(t.name)}</td><td>${t.gp}</td>
        <td>${fmt1(t.p)}</td><td class="rk-plus">(${t.rankAtt}+)</td>
        <td>${fmt1(t.pe)}</td><td class="rk-minus">(${t.rankDef}-)</td>
        <td>${fmt1(t.total)}</td><td>(${t.rankTot}-)</td>
        <td>${vocChip(t)}</td>
      </tr>`).join('')}</tbody>
    </table>
    <p class="muted">P = points marqués/match · PE = points encaissés/match · MJ = matchs joués. Source : ${esc(prep.source || '')}</p>`;
}

/* ----------------------- rendu : duel manuel ----------------------- */
function fillDuelSelects() {
  if (!state.prep) return;
  const opts = [...state.prep.teams].sort((a, b) => a.name.localeCompare(b.name))
    .map(t => `<option value="${esc(t.id)}">${esc(t.name)} (${esc(t.abbr)})</option>`).join('');
  const h = $('#duelHome'), a = $('#duelAway');
  h.innerHTML = '<option value="">— domicile —</option>' + opts;
  a.innerHTML = '<option value="">— visiteur —</option>' + opts;
  if (state.prep.teamsById[state.duelHome]) h.value = state.duelHome;
  if (state.prep.teamsById[state.duelAway]) a.value = state.duelAway;
  syncDuelButton();
}
function syncDuelButton() {
  const okSel = state.duelHome && state.duelAway && state.duelHome !== state.duelAway;
  $('#duelBtn').disabled = !okSel;
}
function renderDuel() {
  const box = $('#duelResult');
  if (!state.prep || !state.duelHome || !state.duelAway || state.duelHome === state.duelAway) {
    box.innerHTML = '';
    return;
  }
  const home = state.prep.teamsById[state.duelHome];
  const away = state.prep.teamsById[state.duelAway];
  const s = domSignal(home, away, state.prep.lg);
  if (!s) { box.innerHTML = '<p class="empty">Données insuffisantes pour ce duel.</p>'; return; }
  box.innerHTML = signalCard({ home: home.name, away: away.name }, s, true);
  bindJournalButtons('#duelResult');
}

/* ----------------------- journal ----------------------- */
function addJournal(f, s, manual) {
  const fail = failingOf(s);
  const entry = {
    ts: new Date().toISOString(),
    key: manual ? 'manuel' : `${f.homeId}|${f.awayId}|${f.date}`,
    date: manual ? '' : f.date, time: manual ? '' : f.time,
    home: f.home, away: f.away,
    signal: s.signal,
    pick: s.pick ? s.pick.name : '',
    passed: s.passed,
    failing: fail ? fail.id : '',
    tHome: s.tHome, tAway: s.tAway,
    rankDefHome: s.rankDefHome, rankDefAway: s.rankDefAway, gap: s.gap,
    muTotal: s.lg.muTotal,
    lowSample: s.lowSample
  };
  if (!state.journal.some(j => j.key === entry.key)) {
    state.journal.unshift(entry);
    saveJournal();
    toast(s.signal ? 'Ajouté au journal' : 'Proximité ajoutée au journal');
    renderJournal();
    renderSignals();
    renderFixtures();
    renderProximity();
    renderDuel();
  }
}
function bindJournalButtons(scope) {
  $$(`${scope} [data-journal]`).forEach(btn => {
    btn.onclick = () => {
      const key = btn.dataset.journal;
      let f, s, manual = false;
      if (key === 'manuel') {
        manual = true;
        const home = state.prep.teamsById[state.duelHome];
        const away = state.prep.teamsById[state.duelAway];
        if (!home || !away) return;
        s = domSignal(home, away, state.prep.lg);
        f = { home: home.name, away: away.name };
      } else {
        const [homeId, awayId, date] = key.split('|');
        f = state.prep.fixtures.find(x => x.homeId === homeId && x.awayId === awayId && x.date === date);
        if (!f) return;
        s = domSignal(state.prep.teamsById[f.homeId], state.prep.teamsById[f.awayId], state.prep.lg);
      }
      if (!s || !s.signal) return;
      addJournal(f, s, manual);
    };
  });
}
function renderJournal() {
  const el = $('#journalList');
  if (!state.journal.length) {
    el.innerHTML = '<p class="empty">Journal vide. Ajoute des matchs avec signal (onglets Signaux, Matchs, Duel) ou à 3/4 conditions (onglet Proximité) — stocké sur l\'appareil.</p>';
    return;
  }
  el.innerHTML = state.journal.map((j, i) => {
    const isProx = !j.signal;
    const chip = isProx
      ? `<span class="chip prox">PROXIMITÉ · ${j.passed}/4</span>`
      : `<span class="chip sig">SIGNAL · ${esc(j.pick || '')}</span>`;
    const detail = isProx
      ? `Manque : <b>${esc(FAIL_LABEL[j.failing] || j.failing || '—')}</b>`
      : `Victoire : <b>${esc(j.pick)}</b> (domicile)`;
    return `
    <article class="card ${isProx ? 'sig-prox' : ''}">
      <div class="sig-head">
        ${chip}
        <span class="sig-when">${j.date ? fmtDate(j.date) + (j.time ? ' · ' + esc(j.time) + ' UTC' : '') : 'Duel manuel'}</span>
        <button class="ghost-btn danger" data-del="${i}" title="Retirer">✕</button>
      </div>
      <h3>${esc(j.home)} <span class="vs">–</span> ${esc(j.away)}</h3>
      <p class="sig-league">Moyenne NBA des totaux : ${fmt1(j.muTotal)} · T domicile ${fmt1(j.tHome)} · T visiteur ${fmt1(j.tAway)}</p>
      <p class="prob">${detail} · rang déf. domicile <b>${j.rankDefHome}</b> · visiteur <b>${j.rankDefAway}</b> · écart <b>+${j.gap}</b></p>
      <p class="muted">Noté le ${new Date(j.ts).toLocaleString('fr-FR')}</p>
    </article>`;
  }).join('');
  $$('#journalList [data-del]').forEach(b => {
    b.onclick = () => {
      state.journal.splice(Number(b.dataset.del), 1);
      saveJournal(); renderJournal(); renderSignals(); renderFixtures(); renderProximity();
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
  download(`hoopdom-journal-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify({ exportedAt: new Date().toISOString(), entries: state.journal }, null, 2),
    'application/json');
}
function exportCsv() {
  const cols = ['date', 'time', 'home', 'away', 'pick', 'passed', 'tHome', 'tAway', 'rankDefHome', 'rankDefAway', 'gap', 'muTotal', 'lowSample'];
  const q = s => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
  const rows = [cols.join(';'), ...state.journal.map(j => cols.map(c => q(j[c])).join(';'))];
  download(`hoopdom-journal-${new Date().toISOString().slice(0, 10)}.csv`,
    '\ufeff' + rows.join('\n'), 'text/csv;charset=utf-8');
}

/* ----------------------- rendu global ----------------------- */
function renderAll() {
  state.prep = prepare(state.raw);
  const nTeams = state.prep.teams.length;
  const nFix = state.prep.fixtures.length;
  const originTxt = state.origin === 'online' ? 'en ligne' : state.origin === 'cache' ? 'cache local' : 'embarqué';
  $('#dataStatus').textContent = `NBA ${state.raw.season || ''} · ${nTeams} équipes · ${nFix} affiches · MAJ ${state.raw.updatedAt ? new Date(state.raw.updatedAt).toLocaleString('fr-FR') : '—'} (${originTxt})`;
  $('#footStatus').textContent = `HoopDom ${state.raw.season || ''} — signal descriptif, aucune garantie de gain. Jouez responsable.`;
  $('#installSource').textContent = state.raw.source || '';
  fillDuelSelects();
  renderSignals();
  renderFixtures();
  renderProximity();
  renderRankings();
  renderDuel();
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
  window.addEventListener('appinstalled', () => toast('HoopDom installée ✓'));
}

/* ----------------------- démarrage ----------------------- */
function init() {
  loadPrefs();
  loadJournal();
  showTab(TABS.includes(state.tab) ? state.tab : 'signaux');
  $$('.tab').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  $('#signalFilter').value = state.signalFilter;
  $('#signalStrongOnly').checked = state.signalStrongOnly;
  $('#fixtureWindow').value = String(state.fixtureWindow);
  $('#rankSort').value = state.rankSort;
  $('#signalFilter').onchange = e => { state.signalFilter = e.target.value; savePrefs(); renderSignals(); };
  $('#signalStrongOnly').onchange = e => { state.signalStrongOnly = e.target.checked; savePrefs(); renderSignals(); };
  $('#fixtureWindow').onchange = e => { state.fixtureWindow = Number(e.target.value); savePrefs(); renderSignals(); renderFixtures(); };
  $('#rankSort').onchange = e => { state.rankSort = e.target.value; savePrefs(); renderRankings(); };
  $('#duelHome').onchange = e => { state.duelHome = e.target.value; savePrefs(); syncDuelButton(); };
  $('#duelAway').onchange = e => { state.duelAway = e.target.value; savePrefs(); syncDuelButton(); };
  $('#duelBtn').onclick = renderDuel;
  $('#refreshBtn').onclick = () => loadData(true);
  $('#journalExportJson').onclick = exportJson;
  $('#journalExportCsv').onclick = exportCsv;
  $('#journalClear').onclick = () => {
    if (state.journal.length && confirm('Vider tout le journal ?')) {
      state.journal = []; saveJournal(); renderJournal(); renderSignals(); renderFixtures(); renderProximity();
    }
  };
  initInstall();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => { });
  }
  loadData(false);
  // Rafraîchissement auto dès qu'on rouvre l'app connectée (données régénérées toutes les 6 h)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - state.lastLoad > 10 * 60000) loadData(false);
  });
  setInterval(() => { if (!document.hidden) loadData(false); }, 30 * 60000);
}

init();
