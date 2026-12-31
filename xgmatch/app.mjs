import { LEAGUES, leagueStats, teamsOf, teamProfile, matchVerdict, detectMatches } from './engine.mjs';
import { FALLBACK_DATA } from './fallback.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f2 = (x) => Number(x).toFixed(2).replace('.', ',');
const toast = (msg, err = false) => {
  const t = $('toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = 'toast'), 2600);
};

let DATA = FALLBACK_DATA;
let SOURCE = 'instantané embarqué';
let deferredPrompt = null;

/* ---------- chargement des données : réseau → instantané embarqué ---------- */
async function loadData() {
  try {
    const r = await fetch('./data.json', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const json = await r.json();
    if (!json.leagues || !json.teams) throw new Error('format');
    DATA = json; SOURCE = 'données en ligne';
  } catch (e) {
    DATA = FALLBACK_DATA; SOURCE = 'instantané hors-ligne';
  }
  const upd = DATA.updatedAt ? new Date(DATA.updatedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Ouagadougou' }) : 'inconnue';
  $('footStatus').textContent = `Source : ${SOURCE} · mise à jour ${upd} · ${DATA.leagues ? Object.keys(DATA.leagues).length : 0} championnats`;
  renderAll();
}

/* ---------- onglets ---------- */
function showTab(name) {
  document.querySelectorAll('.tab').forEach(b => {
    const on = b.dataset.tab === name;
    b.classList.toggle('active', on); b.setAttribute('aria-selected', on);
  });
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
}

/* ---------- libellés ---------- */
function leagueOptions(includeAll) {
  const list = LEAGUES.filter(l => DATA.leagues?.[l.slug]);
  const head = includeAll ? '<option value="">Tous les championnats</option>' : '<option value="">— Choisir un championnat —</option>';
  return head + list.map(l => `<option value="${l.slug}">${esc(l.name)} (${esc(l.country)}, ${l.tier})</option>`).join('');
}

function verdictChip(v) {
  if (v.market === 'over') return '<span class="chip o">OVER 1,5</span>';
  if (v.market === 'under') return '<span class="chip u">UNDER 3,5</span>';
  return '<span class="chip n">AUCUN PARI</span>';
}

function condHtml(v) {
  const row = (c) => `<li><span class="${c.ok ? 'ok' : 'no'}">${c.ok ? '✔' : '✘'}</span> ${esc(c.label)} <span class="muted">(${f2(c.left)} vs ${f2(c.right)})</span></li>`;
  return `<div class="conds"><strong>OVER 1,5</strong><ul>${v.conditions.over.map(row).join('')}</ul>
          <strong>UNDER 3,5</strong><ul>${v.conditions.under.map(row).join('')}</ul></div>`;
}

function matchCard(m) {
  const f = m.fixture;
  const cls = m.market === 'over' ? 'sig-over' : m.market === 'under' ? 'sig-under' : '';
  return `<article class="card signal ${cls}">
    <div class="sig-head">${verdictChip(m)}
      <span class="chip ${m.league.tier === 'D1' ? 'd1' : 'd2'}">${m.league.tier}</span>
      <span class="sig-when">${esc(f.date)} · ${esc(f.time)}${f.round ? ' · ' + esc(f.round) : ''}</span></div>
    <h3>${esc(f.home)} <span class="vs">vs</span> ${esc(f.away)}</h3>
    <div class="sig-league">${esc(f.leagueName || m.league.name)} · ${esc(m.league.country)}</div>
    <div class="stats">
      <div><span class="stat-v">${f2(m.C)}</span><span class="stat-l">C buts attendus du match</span></div>
      <div><span class="stat-v">${f2(m.D)}</span><span class="stat-l">D buts/match championnat</span></div>
      <div><span class="stat-v">${f2(m.sumBM)}</span><span class="stat-l">MA+MB</span></div>
      <div><span class="stat-v">${f2(m.sumBE)}</span><span class="stat-l">EA+EB</span></div>
    </div>
    ${condHtml(m)}
  </article>`;
}

/* ---------- 1. Signaux automatiques ---------- */
function renderSignals() {
  const league = $('sigLeague').value;
  const all = detectMatches(DATA, { league });
  const over = all.filter(m => m.market === 'over').length;
  const under = all.filter(m => m.market === 'under').length;
  const scanned = (DATA.fixtures || []).filter(f => !league || f.league === league).length;
  $('sigSummary').innerHTML = `<span class="pill over">${over} OVER 1,5</span>
    <span class="pill under">${under} UNDER 3,5</span>
    <span class="muted">${scanned} affiches analysées · ${all.length} signal(aux)</span>`;
  $('sigList').innerHTML = all.length
    ? all.map(matchCard).join('')
    : '<p class="empty">Aucune affiche à venir ne respecte les conditions dans cette sélection.</p>';
}

/* ---------- 2. Sélection manuelle ---------- */
function fillTeams(selectId, slug, placeholder) {
  const sel = $(selectId);
  const teams = slug ? teamsOf(DATA, slug) : [];
  sel.innerHTML = `<option value="">${placeholder}</option>` +
    teams.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  sel.disabled = !slug;
}

function renderManualVerdict() {
  const slug = $('manLeague').value;
  const a = $('manA').value, b = $('manB').value;
  const out = $('manResult');
  if (!slug || !a || !b) { out.innerHTML = '<p class="empty">Choisissez le championnat, l’équipe A et l’équipe B.</p>'; return; }
  if (a === b) { out.innerHTML = '<p class="empty">Choisissez deux équipes différentes.</p>'; return; }
  const lg = leagueStats(DATA, slug);
  const teamsById = Object.fromEntries((DATA.teams || []).map(t => [t.id, t]));
  const pa = teamProfile(teamsById[a]), pb = teamProfile(teamsById[b]);
  const v = matchVerdict(pa, pb, lg);
  if (!v) { out.innerHTML = '<p class="empty">Données insuffisantes pour ces équipes.</p>'; return; }
  const msg = v.market === 'over'
    ? 'Toutes les conditions OVER 1,5 (V2) sont réunies : on joue <strong>OVER 1,5</strong>.'
    : v.market === 'under' ? 'Toutes les conditions UNDER 3,5 (V2) sont réunies : on joue <strong>UNDER 3,5</strong>.'
    : 'Aucune condition réunie : <strong>aucun pari</strong>.';
  out.innerHTML = `<article class="card verdict-card ${v.market === 'over' ? 'sig-over' : v.market === 'under' ? 'sig-under' : 'signal'}">
    <div class="sig-head">${verdictChip(v)}<span class="sig-when">${esc(lg.name)} · ${esc(lg.country)}</span></div>
    <h3>${esc(pa.name)} <span class="vs">vs</span> ${esc(pb.name)}</h3>
    <p class="prob">${msg}</p>
    <div class="stats">
      <div><span class="stat-v">${f2(v.C)}</span><span class="stat-l">C buts attendus du match</span></div>
      <div><span class="stat-v">${f2(v.D)}</span><span class="stat-l">D buts/match championnat</span></div>
      <div><span class="stat-v">${f2(pa.bm)} / ${f2(pa.be)}</span><span class="stat-l">${esc(pa.name)} BM / BE</span></div>
      <div><span class="stat-v">${f2(pb.bm)} / ${f2(pb.be)}</span><span class="stat-l">${esc(pb.name)} BM / BE</span></div>
    </div>
    ${condHtml(v)}
    <p class="muted">C = (MA + EB)/2 + (MB + EA)/2 · D = buts par match du championnat · MA/MB = buts marqués, EA/EB = buts encaissés, par match.</p>
  </article>`;
}

/* ---------- 3. Championnats ---------- */
function renderLeagues() {
  const cards = LEAGUES.map(l => {
    const s = leagueStats(DATA, l.slug);
    if (!s) return '';
    return `<article class="card">
      <div class="sig-head"><h3>${esc(l.name)}</h3><span class="chip ${l.tier === 'D1' ? 'd1' : 'd2'}">${l.tier}</span></div>
      <div class="sig-league">${esc(l.country)} · ${s.teams} équipes</div>
      <div class="stats">
        <div><span class="stat-v">${f2(s.goalsPerMatch)}</span><span class="stat-l">D buts / match</span></div>
        <div><span class="stat-v">${s.matches}</span><span class="stat-l">matchs joués</span></div>
        <div><span class="stat-v">${s.totalGF}</span><span class="stat-l">buts marqués</span></div>
      </div></article>`;
  }).join('');
  $('leaguesList').innerHTML = cards;
}

function renderAll() {
  $('sigLeague').innerHTML = leagueOptions(true);
  $('manLeague').innerHTML = leagueOptions(false);
  fillTeams('manA', '', '— Équipe A (domicile) —');
  fillTeams('manB', '', '— Équipe B (extérieur) —');
  renderSignals();
  renderLeagues();
  renderManualVerdict();
}

/* ---------- événements ---------- */
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('sigLeague').addEventListener('change', renderSignals);
$('manLeague').addEventListener('change', () => {
  fillTeams('manA', $('manLeague').value, '— Équipe A (domicile) —');
  fillTeams('manB', $('manLeague').value, '— Équipe B (extérieur) —');
  renderManualVerdict();
});
$('manA').addEventListener('change', () => { fillTeamsExcept(); renderManualVerdict(); });
$('manB').addEventListener('change', () => { fillTeamsExcept(); renderManualVerdict(); });
$('manReset').addEventListener('click', () => {
  $('manLeague').value = ''; fillTeams('manA', '', '— Équipe A (domicile) —'); fillTeams('manB', '', '— Équipe B (extérieur) —');
  renderManualVerdict();
});

function fillTeamsExcept() {
  // Empêche de choisir la même équipe des deux côtés.
  const slug = $('manLeague').value;
  const a = $('manA').value, b = $('manB').value;
  const teams = slug ? teamsOf(DATA, slug) : [];
  const opts = (excl, selected) => `<option value="">${excl === 'A' ? '— Équipe A (domicile) —' : '— Équipe B (extérieur) —'}</option>` +
    teams.filter(t => t.id !== excl).map(t => `<option value="${esc(t.id)}" ${t.id === selected ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  $('manA').innerHTML = opts(b, a);
  $('manB').innerHTML = opts(a, b);
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); deferredPrompt = e; $('installBtn').hidden = false;
});
$('installBtn').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null; $('installBtn').hidden = true;
});

/* Mise à jour automatique : le service worker vérifie une nouvelle version à chaque
 * ouverture et à chaque retour au premier plan. Quand une nouvelle version prend le
 * contrôle, la page se recharge une seule fois pour afficher les nouvelles règles. */
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;   // première installation : pas de rechargement
    reloading = true;
    window.location.reload();
  });
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'xgmatch-updated') toast('Application mise à jour');
  });
  navigator.serviceWorker.register('./sw.js').then(reg => {
    reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});
}

renderAll();
loadData();
