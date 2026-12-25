import { ATTACK_RANK_LIMIT, MIXED_RANK_LIMIT, vocationRank, prepare, matchVerdict } from './engine.mjs';
import { FALLBACK_DATA } from './fallback.js';

'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const LS = { cache: 'hr2_data_v1', journal: 'hr2_journal_v1', prefs: 'hr2_prefs_v1' };

const DATA_URLS = [
  './data/nba-hoopradar.json',
  '../data/nba-hoopradar.json',
  'https://raw.githubusercontent.com/bilama54-a11y/Bilama54/main/data/nba-hoopradar.json'
];

const state = {
  raw: null, prep: null, tab: 'signaux',
  signalFilter: 'signals', signalStrongOnly: false,
  fixtureWindow: 14, rankSort: 'att',
  duelHome: '', duelAway: '',
  journal: [], canInstall: false, origin: 'fallback', lastLoad: 0
};
let deferredPrompt = null;

/* ----------------------- utilitaires ----------------------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }));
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

function verdictChip(v) {
  if (v.verdict === 'OVER') return '<span class="chip o">OVER · jouable</span>';
  if (v.verdict === 'WIN') return `<span class="chip w">VICTOIRE · ${esc(v.winner ? v.winner.abbr : '')}</span>`;
  return '<span class="chip n">NON JOUABLE</span>';
}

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
const TABS = ['signaux', 'matchs', 'classements', 'duel', 'journal', 'install'];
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
  const { signalFilter, signalStrongOnly, fixtureWindow, rankSort, duelHome, duelAway, tab } = state;
  try { localStorage.setItem(LS.prefs, JSON.stringify({ signalFilter, signalStrongOnly, fixtureWindow, rankSort, duelHome, duelAway, tab })); } catch { }
}
function loadPrefs() {
  try { Object.assign(state, JSON.parse(localStorage.getItem(LS.prefs) || '{}')); } catch { }
  if (!['signals', 'OVER', 'WIN', 'all'].includes(state.signalFilter)) state.signalFilter = 'signals';
  if (![7, 14].includes(Number(state.fixtureWindow))) state.fixtureWindow = 14;
  if (!['att', 'def', 'tot', 'name'].includes(state.rankSort)) state.rankSort = 'att';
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

/* ----------------------- rendu commun des verdicts ----------------------- */
function teamLine(t, lg) {
  const vr = vocationRank(t);
  const rangTxt = vr != null ? `(${vr}${t.aboveMu ? '+' : '-'})` : '(—)';
  return `<b>${esc(t.name)}</b> — P <b>${fmt1(t.p)}</b> (${t.rankAtt}+) · PE <b>${fmt1(t.pe)}</b> (${t.rankDef}-) · T <b>${fmt1(t.total)}</b> ${rangTxt} · ${esc(t.vocation)} ${t.aboveMu ? '&gt;' : t.belowMu ? '&lt;' : '='} moyenne ${ok(t.aboveMu || t.belowMu)}`;
}
function conditionsHtml(v) {
  const { home, away, lg } = v;
  const bits = [teamLine(home, lg), teamLine(away, lg),
    `Moyenne NBA des totaux (P+PE) : <b>${fmt1(lg.muTotal)}</b>`];
  if (v.verdict === 'OVER') {
    bits.push(`Totaux &gt; moyenne : ${ok(home.aboveMu && away.aboveMu)} · Rangs d'attaque &lt; ${ATTACK_RANK_LIMIT} : ${esc(home.name)} <b>${home.rankAtt}</b> ${ok(home.rankAtt < ATTACK_RANK_LIMIT)} · ${esc(away.name)} <b>${away.rankAtt}</b> ${ok(away.rankAtt < ATTACK_RANK_LIMIT)}`);
    bits.push(`<b>À jouer : OVER</b> par rapport à la ligne du bookmaker (total projeté indicatif ≈ <b>${fmt1(v.projectedTotal)}</b>).`);
  } else if (v.verdict === 'WIN' && v.winReason === 'largest') {
    const other = v.winner === home ? away : home;
    bits.push(`Cas mixte : une offensive contre une défensive ${ok(v.mixedOk)}`);
    bits.push(`Plus grand total : <b>${esc(v.winner.name)}</b> (<b>${fmt1(v.winner.total)}</b>) contre ${esc(other.name)} (${fmt1(other.total)}) — rang de vocation de ${esc(v.winner.name)} : <b>${v.largestRank}</b> ≤ ${MIXED_RANK_LIMIT} ${ok(v.largestRank <= MIXED_RANK_LIMIT)}`);
    bits.push(`<b>À jouer : victoire de ${esc(v.winner.name)}</b> — plus grand total (cas mixte, niveau 3).`);
  } else if (v.verdict === 'WIN') {
    const other = v.winner === home ? away : home;
    bits.push(`Totaux &lt; moyenne (vocation défensive des deux) : ${ok(home.belowMu && away.belowMu)}`);
    bits.push(`Plus petit total <b>${esc(v.winner.name)}</b> (${fmt1(v.winner.total)}) et plus petit rang de défense <b>${esc(v.winner.name)}</b> (${v.winner.rankDef}-) contre ${esc(other.name)} (${fmt1(other.total)}, ${other.rankDef}-) : concordants ${ok(v.defConcordant)}`);
    bits.push(`<b>À jouer : victoire de ${esc(v.winner.name)}</b> — plus petit total et plus petit rang.`);
  } else {
    if (v.mixedOk && v.largest) {
      bits.push(`Cas mixte : plus grand total = <b>${esc(v.largest.name)}</b> (${fmt1(v.largest.total)}), rang de vocation <b>${v.largestRank}</b> &gt; ${MIXED_RANK_LIMIT} — au-delà de 12, match non jouable ${ok(false)}`);
    } else if (home.aboveMu !== away.aboveMu) {
      bits.push(`Totaux de part et d'autre de la moyenne — configuration non respectée ${ok(false)}`);
    } else if (home.aboveMu && away.aboveMu) {
      bits.push(`Les deux totaux dépassent la moyenne, mais au moins un rang d'attaque est ≥ ${ATTACK_RANK_LIMIT} ${ok(false)}`);
    } else if (home.belowMu && away.belowMu) {
      if (!v.totalWinner) {
        bits.push(`Les deux totaux sont égaux : aucun vainqueur au plus petit total ${ok(false)}`);
      } else {
        bits.push(`Tous deux sous la moyenne, mais plus petit total = <b>${esc(v.totalWinner.name)}</b> alors que plus petit rang (défense) = <b>${esc(v.rangWinner ? v.rangWinner.name : '—')}</b> : pas de concordance, match non jouable (V2) ${ok(false)}`);
      }
    } else {
      bits.push(`Au moins un total est égal à la moyenne NBA — configuration non respectée ${ok(false)}`);
    }
  }
  return bits.map(b => `<li>${b}</li>`).join('');
}

function verdictCard(f, v, manual) {
  const jouable = v.verdict !== 'NONE';
  const key = manual ? 'manuel' : `${f.homeId}|${f.awayId}|${f.date}`;
  const inJournal = state.journal.some(j => j.key === key && j.verdict === v.verdict);
  return `
  <article class="card signal ${v.verdict === 'OVER' ? 'sig-over' : v.verdict === 'WIN' ? 'sig-win' : ''}">
    <div class="sig-head">
      ${verdictChip(v)}
      <span class="sig-when">${manual ? 'Duel manuel' : esc(fixtureWhen(f))}</span>
      ${v.lowSample ? '<span class="chip warn">échantillon &lt; 8</span>' : ''}
    </div>
    <h3>${esc(f.home)} <span class="vs">–</span> ${esc(f.away)}</h3>
    <p class="sig-league">NBA ${esc(state.raw.season || '')} · moyenne des totaux <b>${fmt1(v.lg.muTotal)}</b></p>
    <ul class="conds">${conditionsHtml(v)}</ul>
    ${jouable ? `<div class="sig-actions">
      <button class="ghost-btn ${inJournal ? 'done' : ''}" data-journal="${esc(key)}|${v.verdict}" ${inJournal ? 'disabled' : ''}>
        ${inJournal ? '✓ Dans le journal' : '＋ Journal'}
      </button>
      ${v.verdict === 'OVER' ? `<span class="muted">Total projeté ≈ ${fmt1(v.projectedTotal)} — compare à la ligne bookmaker</span>` : ''}
    </div>` : '<p class="muted">Match non jouable : il ne respecte pas la configuration.</p>'}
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
    .map(x => ({ f: x.f, v: matchVerdict(state.prep.teamsById[x.f.homeId], state.prep.teamsById[x.f.awayId], x.f.lg || state.prep.lg) }))
    .filter(x => x.v)
    .sort((a, b) => (a.f.date + a.f.time).localeCompare(b.f.date + b.f.time));
}
function renderSignals() {
  const all = upcomingFixtures();
  const list = all.filter(({ v }) =>
    state.signalFilter === 'all'
      || (state.signalFilter === 'signals' ? v.verdict !== 'NONE' : v.verdict === state.signalFilter));
  const over = all.filter(x => x.v.verdict === 'OVER').length;
  const win = all.filter(x => x.v.verdict === 'WIN').length;
  const none = all.length - over - win;
  $('#signalsSummary').innerHTML = `<span class="pill over">OVER ${over}</span>
    <span class="pill win">VICTOIRE ${win}</span>
    <span class="muted">${none} non jouable(s) · ${all.length} match(s) examiné(s) sur ${state.fixtureWindow} jours · ${list.length} affiché(s)</span>`;
  $('#signalsList').innerHTML = list.length
    ? list.map(({ f, v }) => verdictCard(f, v, false)).join('')
    : '<p class="empty">Aucun match « jouable » sur cette fenêtre pour ce filtre — c\'est la configuration qui décide : hors critères, on ne joue pas.</p>';
  bindJournalButtons('#signalsList');
}
function renderFixtures() {
  const rows = upcomingFixtures();
  const over = rows.filter(x => x.v.verdict === 'OVER').length;
  const win = rows.filter(x => x.v.verdict === 'WIN').length;
  $('#fixturesSummary').innerHTML = `<span class="pill over">OVER ${over}</span>
    <span class="pill win">VICTOIRE ${win}</span>
    <span class="muted">${rows.length} match(s) dans les ${state.fixtureWindow} prochains jours (heures UTC)</span>`;
  $('#fixturesList').innerHTML = rows.length
    ? rows.map(({ f, v }) => verdictCard(f, v, false)).join('')
    : '<p class="empty">Aucun match programmé dans cette fenêtre.</p>';
  bindJournalButtons('#fixturesList');
}

/* ----------------------- rendu : classements ----------------------- */
function renderRankings() {
  const { prep } = state;
  const el = $('#rankingsCard');
  if (!prep || !prep.lg) { el.innerHTML = '<p class="empty">Données indisponibles.</p>'; return; }
  const key = state.rankSort;
  const sorted = [...prep.teams].sort((a, b) =>
    key === 'att' ? a.rankAtt - b.rankAtt || b.p - a.p
      : key === 'def' ? a.rankDef - b.rankDef || a.pe - b.pe
        : key === 'tot' ? a.rankTot - b.rankTot || a.total - b.total
          : a.name.localeCompare(b.name));
  const vocChip = t => t.vocation === 'offensive' ? `<span class="chip off">offensive (${t.rankAtt}+)</span>`
    : t.vocation === 'défensive' ? `<span class="chip def">défensive (${t.rankDef}-)</span>` : '<span class="chip n">neutre</span>';
  el.innerHTML = `
    <div class="sig-head">
      <h3>NBA — moyenne des totaux ${fmt1(prep.lg.muTotal)}</h3>
      <span class="sig-when">${prep.teamsCount ?? sorted.length} équipes</span>
    </div>
    <table class="rank">
      <thead><tr><th>Équipe</th><th>MJ</th><th>P</th><th>Att.</th><th>PE</th><th>Déf.</th><th>T=P+PE</th><th>Rang*</th><th>Vocation</th></tr></thead>
      <tbody>${sorted.map(t => `<tr>
        <td class="team">${esc(t.name)}</td><td>${t.gp}</td>
        <td>${fmt1(t.p)}</td><td class="rk-plus">(${t.rankAtt}+)</td>
        <td>${fmt1(t.pe)}</td><td class="rk-minus">(${t.rankDef}-)</td>
        <td>${fmt1(t.total)}</td><td>${t.rankVocation != null ? `(${t.rankVocation}${t.aboveMu ? '+' : '-'})` : '—'}</td>
        <td>${vocChip(t)}</td>
      </tr>`).join('')}</tbody>
    </table>
    <p class="muted">P = points marqués/match · PE = points encaissés/match · MJ = matchs joués. * Rang de l'équipe (définition des captures) : attaque (x+) si offensive, défense (x-) si défensive. Source : ${esc(prep.source || '')}</p>`;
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
  const v = matchVerdict(home, away, state.prep.lg);
  if (!v) { box.innerHTML = '<p class="empty">Données insuffisantes pour ce duel.</p>'; return; }
  box.innerHTML = verdictCard({ home: home.name, away: away.name }, v, true);
  bindJournalButtons('#duelResult');
}

/* ----------------------- journal ----------------------- */
function addJournal(f, v, manual) {
  const entry = {
    ts: new Date().toISOString(),
    key: manual ? 'manuel' : `${f.homeId}|${f.awayId}|${f.date}`,
    date: manual ? '' : f.date, time: manual ? '' : f.time,
    home: f.home, away: f.away,
    verdict: v.verdict,
    winner: v.winner ? v.winner.name : '',
    winReason: v.winReason || '',
    largestRank: v.largestRank ?? '',
    muTotal: v.lg.muTotal,
    homeTotal: v.home.total, awayTotal: v.away.total,
    homeRankAtt: v.home.rankAtt, awayRankAtt: v.away.rankAtt,
    projectedTotal: v.projectedTotal,
    lowSample: v.lowSample
  };
  if (!state.journal.some(j => j.key === entry.key && j.verdict === entry.verdict)) {
    state.journal.unshift(entry);
    saveJournal();
    toast('Ajouté au journal');
    renderJournal();
    renderSignals();
    renderFixtures();
    renderDuel();
  }
}
function bindJournalButtons(scope) {
  $$(`${scope} [data-journal]`).forEach(btn => {
    btn.onclick = () => {
      const [key, verdict] = btn.dataset.journal.split('|');
      let f, v, manual = false;
      if (key === 'manuel') {
        manual = true;
        const home = state.prep.teamsById[state.duelHome];
        const away = state.prep.teamsById[state.duelAway];
        if (!home || !away) return;
        v = matchVerdict(home, away, state.prep.lg);
        f = { home: home.name, away: away.name };
      } else {
        const [homeId, awayId, date] = key.split('|');
        f = state.prep.fixtures.find(x => x.homeId === homeId && x.awayId === awayId && x.date === date);
        if (!f) return;
        v = matchVerdict(state.prep.teamsById[f.homeId], state.prep.teamsById[f.awayId], state.prep.lg);
      }
      if (!v || v.verdict !== verdict || v.verdict === 'NONE') return;
      addJournal(f, v, manual);
    };
  });
}
const journalChip = j => j.verdict === 'OVER' ? '<span class="chip o">OVER · jouable</span>'
  : j.verdict === 'WIN' ? `<span class="chip w">VICTOIRE · ${esc(j.winner || '')}</span>`
    : '<span class="chip n">NON JOUABLE</span>';
function renderJournal() {
  const el = $('#journalList');
  if (!state.journal.length) {
    el.innerHTML = '<p class="empty">Journal vide. Ajoute des matchs jouables depuis les onglets Signaux, Matchs ou Duel (stocké sur l\'appareil).</p>';
    return;
  }
  el.innerHTML = state.journal.map((j, i) => `
    <article class="card">
      <div class="sig-head">
        ${journalChip(j)}
        <span class="sig-when">${j.date ? fmtDate(j.date) + (j.time ? ' · ' + esc(j.time) + ' UTC' : '') : 'Duel manuel'}</span>
        <button class="ghost-btn danger" data-del="${i}" title="Retirer">✕</button>
      </div>
      <h3>${esc(j.home)} <span class="vs">–</span> ${esc(j.away)}</h3>
      <p class="sig-league">Moyenne NBA des totaux : ${fmt1(j.muTotal)} · T domicile ${fmt1(j.homeTotal)} · T visiteur ${fmt1(j.awayTotal)}</p>
      <p class="prob">${j.verdict === 'OVER' ? `Over vs ligne bookmaker (total projeté ≈ ${fmt1(j.projectedTotal)})` : `Victoire : ${esc(j.winner)} — ${j.winReason === 'largest' ? `plus grand total (cas mixte, rang ≤ 12)` : 'plus petit total et plus petit rang (concordants)'}`}</p>
      <p class="muted">Noté le ${new Date(j.ts).toLocaleString('fr-FR')}</p>
    </article>`).join('');
  $$('#journalList [data-del]').forEach(b => {
    b.onclick = () => {
      state.journal.splice(Number(b.dataset.del), 1);
      saveJournal(); renderJournal(); renderSignals(); renderFixtures();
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
  download(`hoopradar2-journal-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify({ exportedAt: new Date().toISOString(), entries: state.journal }, null, 2),
    'application/json');
}
function exportCsv() {
  const cols = ['date', 'time', 'home', 'away', 'verdict', 'winner', 'winReason', 'largestRank', 'muTotal', 'homeTotal', 'awayTotal', 'projectedTotal', 'lowSample'];
  const q = s => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
  const rows = [cols.join(';'), ...state.journal.map(j => cols.map(c => q(j[c])).join(';'))];
  download(`hoopradar2-journal-${new Date().toISOString().slice(0, 10)}.csv`,
    '\ufeff' + rows.join('\n'), 'text/csv;charset=utf-8');
}

/* ----------------------- rendu global ----------------------- */
function renderAll() {
  state.prep = prepare(state.raw);
  const nTeams = state.prep.teams.length;
  const nFix = state.prep.fixtures.length;
  const originTxt = state.origin === 'online' ? 'en ligne' : state.origin === 'cache' ? 'cache local' : 'embarqué';
  $('#dataStatus').textContent = `NBA ${state.raw.season || ''} · ${nTeams} équipes · ${nFix} affiches · MAJ ${state.raw.updatedAt ? new Date(state.raw.updatedAt).toLocaleString('fr-FR') : '—'} (${originTxt})`;
  $('#footStatus').textContent = `HoopRadar 2 ${state.raw.season || ''} — modèle descriptif, aucune garantie de gain. Jouez responsable.`;
  $('#installSource').textContent = state.raw.source || '';
  fillDuelSelects();
  renderSignals();
  renderFixtures();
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
  window.addEventListener('appinstalled', () => toast('HoopRadar 2 installée ✓'));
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
      state.journal = []; saveJournal(); renderJournal(); renderSignals(); renderFixtures();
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
