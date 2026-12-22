import { TOP15, prepare, matchAnalysis, kellyQuarter } from './engine.mjs';
import { FALLBACK_DATA } from './fallback.js';

'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf3 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const LS = { cache: 'ori_data_v1', journal: 'ori_journal_v1', prefs: 'ori_prefs_v1' };

const DATA_URLS = [
  './data/top10-europe.json',
  '../data/top10-europe.json',
  'https://raw.githubusercontent.com/bilama54-a11y/Bilama54/main/data/top10-europe.json'
];

const state = {
  raw: null, prep: null, tab: 'clubs',
  clubLeague: 'por.1', clubMode: 'total',
  fxLeague: '', fxOrientation: '',
  mode: 'global',
  dom: 'sc-braga', ext: 'academico',
  oriOdds: 1.90, oriStake: 10,
  dcOdds: 1.45, dcStake: 10,
  journal: [], canInstall: false
};
let deferredPrompt = null;

/* ----------------------- utilitaires ----------------------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const fmt2 = v => (v == null || !isFinite(v)) ? '—' : nf2.format(v);
const fmt3 = v => (v == null || !isFinite(v)) ? '—' : nf3.format(v);
const fmtPct = v => (v == null || !isFinite(v)) ? '—' : nf1.format(v * 100) + ' %';
const sign = (v, digits = 3) => (v > 0 ? '+' : '') + (digits === 2 ? fmt2(v) : fmt3(v));
const cmpBadge = c => c > 0 ? '<span class="tbadge t-up">▲</span>'
  : c < 0 ? '<span class="tbadge t-dn">▼</span>' : '<span class="tbadge t-eq">=</span>';
const profileBadge = p => ({
  OUVERTE: '<span class="tbadge t-ouv">OUVERTE</span>',
  FERMÉE: '<span class="tbadge t-fer">FERMÉE</span>',
  DOMINANTE: '<span class="tbadge t-dom">DOMINANTE</span>',
  SUBIE: '<span class="tbadge t-sub">SUBIE</span>',
  NEUTRE: '<span class="tbadge t-eq">NEUTRE</span>'
}[p] || '—');
const oriChip = o => o === 'OVER25'
  ? '<span class="chip o">OVER 2,5</span>'
  : o === 'UNDER35' ? '<span class="chip u">UNDER 3,5</span>'
  : '<span class="chip n">NEUTRE</span>';

let toastTimer = 0;
function toast(msg, isErr) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast' + (isErr ? ' err' : ''); }, 2800);
}
function setNet(mode, label) {
  const el = $('#netUi'), txt = $('#netTxt');
  el.className = 'net ' + mode;
  txt.textContent = label;
}
function showTab(tab) {
  state.tab = tab;
  ['clubs', 'fixtures', 'analyse', 'journal', 'install'].forEach(t => {
    const el = $('#tab-' + t);
    if (el) el.classList.toggle('hidden', t !== tab);
  });
  $$('.tabbar button[data-tab]').forEach(b => {
    b.classList.toggle('on', b.dataset.tab === tab);
    if (b.dataset.tab === 'install') b.classList.toggle('hidden', !state.canInstall);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
  savePrefs();
}
function savePrefs() {
  const { clubLeague, clubMode, fxLeague, fxOrientation, mode, dom, ext,
    oriOdds, oriStake, dcOdds, dcStake, tab } = state;
  try { localStorage.setItem(LS.prefs, JSON.stringify({ clubLeague, clubMode, fxLeague,
    fxOrientation, mode, dom, ext, oriOdds, oriStake, dcOdds, dcStake, tab })); } catch {}
}
function loadPrefs() {
  try {
    Object.assign(state, JSON.parse(localStorage.getItem(LS.prefs) || '{}'));
  } catch {}
}
function saveJournal() {
  try { localStorage.setItem(LS.journal, JSON.stringify(state.journal)); } catch {}
}
function loadJournal() {
  try {
    const v = JSON.parse(localStorage.getItem(LS.journal) || '[]');
    if (Array.isArray(v)) state.journal = v;
  } catch {}
}

/* ----------------------- données ----------------------- */
async function loadData(force) {
  setNet('load', 'Sync…');
  for (const url of DATA_URLS) {
    try {
      const r = await fetch(url, { cache: force ? 'no-store' : 'default' });
      if (!r.ok) continue;
      const j = await r.json();
      if (!j || !Array.isArray(j.teams) || !j.teams.length) continue;
      state.raw = j;
      try { localStorage.setItem(LS.cache, JSON.stringify(j)); } catch {}
      setNet('ok', 'En ligne');
      renderAll();
      const age = j.updatedAt ? Date.now() - Date.parse(j.updatedAt) : 0;
      if (isFinite(age) && age > 48 * 3600000) toast('Données de plus de 48 h — vérifie la connexion', true);
      else if (force) toast('Données à jour');
      return;
    } catch {}
  }
  try {
    const cached = JSON.parse(localStorage.getItem(LS.cache) || 'null');
    if (cached && Array.isArray(cached.teams) && cached.teams.length) {
      state.raw = cached;
      setNet('err', 'Hors-ligne (cache)');
      renderAll();
      toast('Hors-ligne : dernier instantané local', true);
      return;
    }
  } catch {}
  state.raw = FALLBACK_DATA;
  setNet('err', 'Hors-ligne (instantané)');
  renderAll();
  toast('Hors-ligne : instantané embarqué', true);
}

/* ----------------------- rendu ----------------------- */
function renderAll() {
  state.prep = prepare(state.raw);
  const { leagues, teamsById, fixtures } = state.prep;
  if (!leagues[state.clubLeague]) state.clubLeague = TOP15[0].slug;
  if (!teamsById[state.dom] || teamsById[state.dom].league !== teamsById[state.ext]?.league) {
    state.dom = 'sc-braga'; state.ext = 'academico';
  }
  fillSelects();
  renderLeagueAverages();
  renderClubs();
  renderFixtures();
  renderAnalyse();
  renderJournal();
  $('#buildTag').textContent = `Orientation Europe · ${Object.keys(leagues).length} D1 · ` +
    `${Object.keys(teamsById).length} équipes · ${fixtures.length} affiches · ` +
    (state.raw.updatedAt ? `MAJ ${state.raw.updatedAt.slice(0, 16).replace('T', ' ')} UTC` : '');
}

function leagueOptions(sel, selected, includeAll) {
  const leagues = Object.values(state.prep.leagues);
  sel.innerHTML = (includeAll ? '<option value="">Tous les championnats</option>' : '') +
    leagues.map(l => `<option value="${esc(l.slug)}"${l.slug === selected ? ' selected' : ''}>` +
      `${esc(l.name)} (${l.country})</option>`).join('');
}
function fillSelects() {
  leagueOptions($('#clubLeague'), state.clubLeague, false);
  leagueOptions($('#fxLeague'), state.fxLeague, true);
  $('#fxOrientation').value = state.fxOrientation || '';
  const opts = Object.values(state.prep.leagues).map(lg => {
    const teams = Object.values(state.prep.teamsById).filter(t => t.league === lg.slug)
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    return `<optgroup label="${esc(lg.name)}">` + teams.map(t =>
      `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('') + '</optgroup>';
  }).join('');
  $('#selDom').innerHTML = opts;
  $('#selExt').innerHTML = opts;
  $('#selDom').value = state.dom;
  $('#selExt').value = state.ext;
  $('#inOriOdds').value = state.oriOdds;
  $('#inOriStake').value = state.oriStake;
  $('#inDcOdds').value = state.dcOdds;
  $('#inDcStake').value = state.dcStake;
}

function renderLeagueAverages() {
  $('#leaguesBox').innerHTML = Object.values(state.prep.leagues).map(lg =>
    `<div class="avgrow"><div><div class="nm"><span class="lgchip">${esc(lg.slug.split('.')[0].toUpperCase())}</span>${esc(lg.name)}</div>` +
    `<div class="dt">${lg.matchesPlayed} matchs · ${lg.teamsCount} clubs · μ ${fmt3(lg.mu)} · CS/m ${fmt3(lg.csPerMatch)}</div></div>` +
    `<div class="val">${fmt2(lg.avgGoalsPerMatch)} <span class="fine">buts/m</span></div></div>`).join('');
}

function renderClubs() {
  const lg = state.prep.leagues[state.clubLeague];
  const sel = state.clubMode === 'home' ? 'home' : state.clubMode === 'away' ? 'away' : null;
  const arr = Object.values(state.prep.teamsById).filter(t => t.league === state.clubLeague);
  const rows = arr.map(t => {
    const bm = sel ? (t[sel]?.bm ?? null) : t.bm;
    const be = sel ? (t[sel]?.be ?? null) : t.be;
    const rAtt = bm == null ? null : (bm - lg.mu) / lg.mu;
    const rDef = be == null ? null : (lg.mu - be) / lg.mu;
    const bal = (rAtt == null || rDef == null) ? null : Math.min(rAtt, rDef);
    const attCmp = bm == null ? 0 : (bm > lg.mu ? 1 : bm < lg.mu ? -1 : 0);
    const defCmp = be == null ? 0 : (be > lg.mu ? 1 : be < lg.mu ? -1 : 0);
    let profile = 'NEUTRE';
    if (attCmp > 0 && defCmp < 0) profile = 'DOMINANTE';
    else if (attCmp > 0 && defCmp > 0) profile = 'OUVERTE';
    else if (attCmp < 0 && defCmp < 0) profile = 'FERMÉE';
    else if (attCmp < 0 && defCmp > 0) profile = 'SUBIE';
    return { t, bm, be, bal, attCmp, defCmp, profile };
  }).sort((a, b) => (b.bal ?? -9) - (a.bal ?? -9));

  $('#clubsBody').innerHTML = rows.length ? rows.map((r, i) =>
    `<tr><td><span class="pos">${i + 1}</span></td>` +
    `<td class="club">${esc(r.t.name)}</td>` +
    `<td>${sel ? (r.t[sel]?.mp ?? '—') : r.t.mp}</td>` +
    `<td>${fmt2(r.bm)} ${cmpBadge(r.attCmp)}</td>` +
    `<td>${fmt2(r.be)} ${cmpBadge(r.defCmp)}</td>` +
    `<td>${sign(r.bm - r.be, 2)}</td>` +
    `<td><span class="tbadge ${r.bal >= 0.1 ? 't-good' : r.bal < -0.1 ? 't-weak' : 't-eq'}">${sign(r.bal, 2)}</span></td>` +
    `<td>${profileBadge(r.profile)}</td></tr>`).join('')
    : '<tr><td colspan="8" class="empty">Aucune équipe</td></tr>';
}

function renderFixtures() {
  const list = state.prep.fixtures.filter(f =>
    (!state.fxLeague || f.league === state.fxLeague) &&
    (!state.fxOrientation || matchAnalysis(state.prep.teamsById[f.homeId],
      state.prep.teamsById[f.awayId], state.prep.leagues[f.league])?.orientation === state.fxOrientation))
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  let lastDate = '', html = '';
  for (const f of list) {
    const m = matchAnalysis(state.prep.teamsById[f.homeId], state.prep.teamsById[f.awayId],
      state.prep.leagues[f.league]);
    if (!m) continue;
    if (f.date !== lastDate) {
      lastDate = f.date;
      html += `<div class="datehdr">${esc(f.date)}</div>`;
    }
    html += `<button class="fx" data-home="${esc(f.homeId)}" data-away="${esc(f.awayId)}">` +
      `<div class="when"><span class="lg">${esc(f.round || '')}</span>${esc((f.time || '').slice(0, 5))}</div>` +
      `<div class="who">${esc(f.home)} <span>vs</span> ${esc(f.away)}` +
      `<div class="fine">λ ${fmt2(m.lambda)} · moy. ligue ${fmt2(m.twoMu)} · ${esc(m.lg.name)}</div></div>` +
      `<div class="badges">${oriChip(m.orientation)}${m.doubleChance ? `<span class="chip dc">${m.doubleChance}</span>` : ''}</div></button>`;
  }
  $('#fixturesList').innerHTML = html || '<p class="empty">Aucune affiche pour ce filtre</p>';
  $$('#fixturesList .fx').forEach(b => b.addEventListener('click', () => {
    state.dom = b.dataset.home; state.ext = b.dataset.away;
    $('#selDom').value = state.dom; $('#selExt').value = state.ext;
    savePrefs(); renderAnalyse(); showTab('analyse');
  }));
}

function currentMatch() {
  return matchAnalysis(state.prep.teamsById[state.dom], state.prep.teamsById[state.ext],
    state.prep.leagues[state.prep.teamsById[state.dom]?.league]);
}

function renderAnalyse() {
  const m = currentMatch();
  $('#mixWarn').classList.toggle('show', !m);
  $('#sampleWarn').classList.toggle('show', !!m && m.lowSample);
  if (!m) {
    $('#compBox').innerHTML = '<p class="empty">Sélectionne deux équipes du même championnat</p>';
    $('#verdictLabel').textContent = 'NON ÉVALUABLE';
    $('#verdictAdvice').textContent = 'Une seule moyenne μ ne peut servir qu’à un championnat.';
    $('#verdictScore').textContent = '—';
    $('#projBox').innerHTML = ''; $('#balBox').className = 'verdict v-yellow';
    $('#balLabel').textContent = '—'; $('#balAdvice').textContent = '—'; $('#balScore').textContent = '—';
    $('#balMetrics').innerHTML = ''; $('#oriMetrics').innerHTML = ''; $('#dcMetrics').innerHTML = '';
    $('#oriPick').textContent = '—'; $('#dcPick').textContent = '—';
    return;
  }
  const lg = m.lg;
  const splitMode = state.mode === 'split' && m.split;
  const proj = splitMode ? m.split : m.global;
  const lamH = splitMode ? m.split.lamHome : m.lamHome;
  const lamA = splitMode ? m.split.lamAway : m.lamAway;
  const deltaGoals = splitMode ? m.split.deltaGoals : m.deltaGoals;

  $('#compBox').innerHTML = [
    { lbl: `${m.home.name} · BM/m`, val: m.home.bm, cmp: m.home.attCmp },
    { lbl: `${m.home.name} · BE/m`, val: m.home.be, cmp: m.home.defCmp },
    { lbl: `${m.away.name} · BM/m`, val: m.away.bm, cmp: m.away.attCmp },
    { lbl: `${m.away.name} · BE/m`, val: m.away.be, cmp: m.away.defCmp },
  ].map(b => `<div class="cbox"><div class="lbl">${esc(b.lbl)}</div>` +
    `<div class="val">${fmt2(b.val)} ${cmpBadge(b.cmp)}</div>` +
    `<div class="meta">${sign(b.val - lg.mu)} vs μ ${fmt3(lg.mu)}</div></div>`).join('');

  const pct = Math.max(0, Math.min(100, proj.lambda / 5 * 100));
  const mark = Math.max(0, Math.min(100, lg.avgGoalsPerMatch / 5 * 100));
  $('#needle').style.left = `calc(${pct}% - 2px)`;
  $('#needle').style.background = '#fbbf24';
  $('#gaugeScale').innerHTML = `<span>0</span><span style="color:#fbbf24">moy. ligue ${fmt2(lg.avgGoalsPerMatch)}</span><span>5</span>`;
  // repère de la moyenne de la ligue
  let markEl = $('#gaugeMark');
  if (!markEl) {
    markEl = document.createElement('span');
    markEl.id = 'gaugeMark';
    markEl.style.cssText = 'position:absolute;top:0;bottom:0;width:1px;background:#fbbf24;opacity:.65';
    $('.gauge-bar').appendChild(markEl);
  }
  markEl.style.left = mark + '%';

  const o = m.orientation;
  const pOri = o === 'OVER25' ? proj.o25 : o === 'UNDER35' ? proj.u35 : null;
  $('#verdictBox').className = 'verdict ' + (o === 'OVER25' ? 'v-red' : o === 'UNDER35' ? 'v-blue' : 'v-yellow');
  $('#verdictLabel').textContent = o === 'OVER25' ? '🔴 OVER 2,5 — match ouvert'
    : o === 'UNDER35' ? '🔵 UNDER 3,5 — match fermé' : '🟡 NEUTRE — No Bet';
  $('#verdictAdvice').textContent = (o === 'NEUTRE'
    ? 'Signal mixte ou projection à la moyenne de la ligue'
    : `Signal ${m.strength} · ${m.overFaces} face(s) ▲ / ${m.underFaces} face(s) ▼ vs μ`) +
    ` · P = ${pOri != null ? fmtPct(pOri) + ' · cote juste ' + fmt2(1 / pOri) : '—'}` +
    `${splitMode ? ' (projection split Dom/Ext)' : ' (référence globale)'}`;
  $('#verdictScore').textContent = `${fmt2(proj.lambda)} / ${fmt2(lg.avgGoalsPerMatch)}`;

  $('#projBox').innerHTML =
    `<div class="kv"><span>Projection Poisson λ (${splitMode ? 'split' : 'global'})</span><b>${fmt3(proj.lambda)} buts</b></div>` +
    `<div class="kv"><span>Moyenne de la ligue (2μ)</span><b>${fmt3(lg.avgGoalsPerMatch)} buts</b></div>` +
    `<div class="kv"><span>Écart à la moyenne</span><b>${sign(deltaGoals)}</b></div>` +
    `<div class="kv"><span>P(Over 2,5) · P(Under 3,5)</span><b>${fmtPct(proj.o25)} · ${fmtPct(proj.u35)}</b></div>` +
    `<div class="kv"><span>Contrôle split λ / moy.</span><b>${m.split ? fmt2(m.split.lambda) + ' / ' + fmt2(lg.avgGoalsPerMatch) : '—'}</b></div>` +
    `<div class="kv"><span>Contrôle cages (dom + ext)</span><b>${m.cages ? fmt3(m.cages.sum) + ' vs ' + fmt3(m.cages.avg) + ' → ' + m.cages.verdict : '—'}</b></div>`;

  const dc = m.doubleChance;
  $('#balBox').className = 'verdict ' + (dc ? 'v-green' : 'v-yellow');
  $('#balLabel').textContent = dc ? `⚖️ ${m.best.name} — ${dc}` : '⚖️ Équilibre comparable — pas de dégagement';
  $('#balAdvice').textContent = dc
    ? `Équilibre ${fmt3(m.best.balance)} vs ${fmt3((m.best === m.home ? m.away : m.home).balance)} · ` +
      `P(${dc}) ${fmtPct(m.doubleChanceP)} · cote juste ${fmt2(m.doubleChanceFair)}`
    : `Écarts d'équilibre : ${fmt3(m.home.balance)} vs ${fmt3(m.away.balance)} (seuil ${fmt2(0.03)})`;
  $('#balScore').textContent = dc ? fmtPct(m.doubleChanceP) : '—';

  $('#balMetrics').innerHTML =
    `<div class="metrics"><div class="metric"><div class="k">Équilibre ${esc(m.home.name)}</div><div class="v">${sign(m.home.balance)} <span class="fine">${profileBadge(m.home.profile)}</span></div></div>` +
    `<div class="metric"><div class="k">Équilibre ${esc(m.away.name)}</div><div class="v">${sign(m.away.balance)} <span class="fine">${profileBadge(m.away.profile)}</span></div></div></div>` +
    `<div class="kv"><span>1 · Nul · 2 (Poisson)</span><b>${fmtPct(proj.p1)} · ${fmtPct(proj.px)} · ${fmtPct(proj.p2)}</b></div>` +
    `<div class="kv"><span>1X · X2</span><b>${fmtPct(proj.p1x)} · ${fmtPct(proj.px2)}</b></div>`;

  // Paris
  $('#oriPick').textContent = o === 'NEUTRE' ? 'NO BET' : (o === 'OVER25' ? 'OVER 2,5' : 'UNDER 3,5');
  $('#dcPick').textContent = dc || 'NO BET';
  const oriFair = pOri ? 1 / pOri : null;
  const oriEv = (pOri != null && state.oriOdds > 1) ? pOri * state.oriOdds - 1 : null;
  const oriK = (pOri != null && state.oriOdds > 1) ? kellyQuarter(pOri, state.oriOdds) : null;
  $('#oriMetrics').innerHTML =
    `<div class="metric"><div class="k">Cote juste</div><div class="v">${oriFair ? fmt2(oriFair) : '—'}</div></div>` +
    `<div class="metric"><div class="k">Edge / Kelly ¼</div><div class="v">${oriEv != null ? sign(oriEv * 100, 1) + ' %' : '—'} <span class="fine">${oriK != null ? fmtPct(oriK) : '—'}</span></div></div>`;
  const dcFair = m.doubleChanceFair;
  const dcEv = (m.doubleChanceP != null && state.dcOdds > 1) ? m.doubleChanceP * state.dcOdds - 1 : null;
  const dcK = (m.doubleChanceP != null && state.dcOdds > 1) ? kellyQuarter(m.doubleChanceP, state.dcOdds) : null;
  $('#dcMetrics').innerHTML =
    `<div class="metric"><div class="k">Cote juste ${dc || ''}</div><div class="v">${dcFair ? fmt2(dcFair) : '—'}</div></div>` +
    `<div class="metric"><div class="k">Edge / Kelly ¼</div><div class="v">${dcEv != null ? sign(dcEv * 100, 1) + ' %' : '—'} <span class="fine">${dcK != null ? fmtPct(dcK) : '—'}</span></div></div>`;
}

/* ----------------------- journal ----------------------- */
function addBet(kind) {
  const m = currentMatch();
  if (!m) { toast('Sélectionne deux équipes du même championnat', true); return; }
  const isOri = kind === 'ori';
  const pick = isOri ? m.orientation : m.doubleChance;
  if (!pick || pick === 'NEUTRE') { toast('Aucun signal : pari non enregistré', true); return; }
  const p = isOri ? (m.orientation === 'OVER25' ? m.global.o25 : m.global.u35) : m.doubleChanceP;
  const odds = Number(isOri ? state.oriOdds : state.dcOdds);
  const stake = Number(isOri ? state.oriStake : state.dcStake);
  if (!(odds > 1) || !(stake > 0)) { toast('Cote > 1 et mise > 0 requis', true); return; }
  state.journal.unshift({
    id: 'b' + Date.now(), date: new Date().toISOString().slice(0, 16),
    league: m.lg.name, home: m.home.name, away: m.away.name,
    kind: isOri ? 'Orientation' : 'Équilibre', pick, odds, stake,
    prob: p, lambda: m.lambda, mu: m.lg.mu, res: null
  });
  saveJournal(); renderJournal();
  toast('Pari enregistré');
}
function renderJournal() {
  const bets = state.journal;
  const settled = bets.filter(b => b.res === 'g' || b.res === 'p');
  const wins = settled.filter(b => b.res === 'g');
  const profit = settled.reduce((s, b) => s + (b.res === 'g' ? b.stake * (b.odds - 1) : -b.stake), 0);
  const staked = settled.reduce((s, b) => s + b.stake, 0);
  $('#journalCount').textContent = `${bets.length} pari(s) · ${settled.length} réglé(s)`;
  $('#journalStats').innerHTML =
    `<div class="metric"><div class="k">Winrate</div><div class="v">${settled.length ? fmtPct(wins.length / settled.length) : '—'}</div></div>` +
    `<div class="metric"><div class="k">Profit / ROI</div><div class="v">${settled.length ? sign(profit, 2) + ' €' : '—'} <span class="fine">${staked ? sign(profit / staked * 100, 1) + ' %' : ''}</span></div></div>`;
  $('#journalList').innerHTML = bets.length ? bets.map(b =>
    `<div class="jb"><div class="l1">${esc(b.home)} – ${esc(b.away)}` +
    `<div class="l2"><span class="jbadge">${esc(b.kind)}</span><span>${esc(b.pick)} @ ${fmt2(b.odds)}</span>` +
    `<span>${esc(b.league)}</span><span>${fmt2(b.stake)} €</span><span>P ${fmtPct(b.prob)}</span></div></div>` +
    `<div class="st">` + (b.res ? `<span class="result-${b.res === 'g' ? 'g' : b.res === 'p' ? 'p' : 'x'}">` +
      (b.res === 'g' ? 'Gagné' : b.res === 'p' ? 'Perdu' : 'Annulé') + '</span>'
      : `<button class="btn" style="padding:4px 7px;font-size:11px" data-settle="${esc(b.id)}" data-r="g">G</button> ` +
        `<button class="btn" style="padding:4px 7px;font-size:11px" data-settle="${esc(b.id)}" data-r="p">P</button> ` +
        `<button class="btn" style="padding:4px 7px;font-size:11px" data-settle="${esc(b.id)}" data-r="x">N</button>`) +
    '</div></div>').join('') : '<p class="empty">Aucun pari enregistré</p>';
  $$('#journalList [data-settle]').forEach(btn => btn.addEventListener('click', () => {
    const b = state.journal.find(x => x.id === btn.dataset.settle);
    if (b) { b.res = btn.dataset.r; saveJournal(); renderJournal(); }
  }));
}
function download(name, text, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function exportCsv() {
  const head = ['Date', 'Championnat', 'Domicile', 'Exterieur', 'Type', 'Pari', 'Cote', 'Mise',
    'Prob', 'Lambda', 'Mu', 'Resultat', 'Profit'];
  const rows = state.journal.map(b => [b.date, b.league, b.home, b.away, b.kind, b.pick,
    b.odds, b.stake, b.prob, b.lambda, b.mu, b.res || '',
    b.res === 'g' ? b.stake * (b.odds - 1) : b.res === 'p' ? -b.stake : 0]
    .map(v => typeof v === 'number' ? String(v).replace('.', ',') : `"${String(v).replace(/"/g, '""')}"`).join(';'));
  download('orientation-journal.csv', [head.join(';'), ...rows].join('\n'), 'text/csv;charset=utf-8');
}

/* ----------------------- événements ----------------------- */
function bind() {
  $$('.tabbar button[data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('#syncBtn').addEventListener('click', () => loadData(true));
  $('#clubLeague').addEventListener('change', e => { state.clubLeague = e.target.value; savePrefs(); renderClubs(); });
  $$('#clubMode button').forEach(b => b.addEventListener('click', () => {
    state.clubMode = b.dataset.m;
    $$('#clubMode button').forEach(x => x.classList.toggle('on', x === b));
    savePrefs(); renderClubs();
  }));
  $$('#analyseMode button').forEach(b => b.addEventListener('click', () => {
    state.mode = b.dataset.m;
    $$('#analyseMode button').forEach(x => x.classList.toggle('on', x === b));
    savePrefs(); renderAnalyse();
  }));
  $('#fxLeague').addEventListener('change', e => { state.fxLeague = e.target.value; savePrefs(); renderFixtures(); });
  $('#fxOrientation').addEventListener('change', e => { state.fxOrientation = e.target.value; savePrefs(); renderFixtures(); });
  $('#selDom').addEventListener('change', e => { state.dom = e.target.value; savePrefs(); renderAnalyse(); });
  $('#selExt').addEventListener('change', e => { state.ext = e.target.value; savePrefs(); renderAnalyse(); });
  $('#swapBtn').addEventListener('click', () => {
    [state.dom, state.ext] = [state.ext, state.dom];
    $('#selDom').value = state.dom; $('#selExt').value = state.ext;
    savePrefs(); renderAnalyse();
  });
  $('#resetBet').addEventListener('click', () => {
    state.oriOdds = 1.90; state.oriStake = 10; state.dcOdds = 1.45; state.dcStake = 10;
    savePrefs(); fillSelects(); renderAnalyse();
  });
  [['#inOriOdds', 'oriOdds'], ['#inOriStake', 'oriStake'],
   ['#inDcOdds', 'dcOdds'], ['#inDcStake', 'dcStake']].forEach(([sel, key]) =>
    $(sel).addEventListener('input', e => { state[key] = Number(e.target.value) || 0; savePrefs(); renderAnalyse(); }));
  $('#saveOriBet').addEventListener('click', () => addBet('ori'));
  $('#saveDcBet').addEventListener('click', () => addBet('dc'));
  $('#expCsv').addEventListener('click', exportCsv);
  $('#expJson').addEventListener('click', () =>
    download('orientation-journal.json', JSON.stringify(state.journal, null, 2), 'application/json'));
  $('#clearJournal').addEventListener('click', () => {
    if (state.journal.length && !confirm('Vider le journal des paris ?')) return;
    state.journal = []; saveJournal(); renderJournal();
  });
  window.addEventListener('online', () => loadData(true));
  window.addEventListener('offline', () => setNet('err', 'Hors-ligne'));
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); deferredPrompt = e; state.canInstall = true;
    const btn = $('.tabbar button[data-tab="install"]');
    if (btn) btn.classList.remove('hidden');
    $('#doInstall').classList.remove('hidden');
    $('#installTxt').textContent = 'Appuie sur « Installer » ci-dessous pour ajouter l’application à ton écran d’accueil.';
  });
  $('#doInstall').addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null; $('#doInstall').classList.add('hidden');
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

loadPrefs(); loadJournal(); bind(); showTab(state.tab || 'clubs'); loadData(false);
