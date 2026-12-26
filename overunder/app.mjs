import { LEAGUES, DEFAULT_THRESHOLD, evaluateMatch } from './engine.mjs';
import { SOURCES, loadLeague, buildMatchup } from './data.mjs';

const $ = (id) => document.getElementById(id);
const form = $('form');
const out = $('result');
const statusEl = $('status');
const leagueSel = $('league');
const teamsInput = $('teams');
const thresholdInput = $('threshold');
const teamA = $('teamA');
const teamB = $('teamB');
const splitA = $('splitA');
const splitB = $('splitB');
const notesEl = $('notes');

const REFRESH_MS = 30 * 60 * 1000;
const CACHE_KEY = (id) => `overunder:data:${id}`;
let data = null;
let refreshing = false;

for (const l of Object.values(LEAGUES)) {
  const o = document.createElement('option');
  o.value = l.id;
  o.textContent = l.name;
  leagueSel.appendChild(o);
}
leagueSel.value = 'NBA';
teamsInput.value = LEAGUES.NBA.teams;
thresholdInput.value = DEFAULT_THRESHOLD;

const fmtDate = (iso) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n == null ? '—' : Number(n).toFixed(1));

function setStatus(text, kind = '') {
  statusEl.textContent = text;
  statusEl.className = `status ${kind}`;
}

function saveCache(d) {
  try { localStorage.setItem(CACHE_KEY(d.league), JSON.stringify(d)); } catch { /* quota / privé : pas de cache */ }
}
function loadCache(id) {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY(id)) || 'null'); } catch { return null; }
}

function fillTeams() {
  const prevA = teamA.value;
  const prevB = teamB.value;
  const sorted = [...data.teams].sort((x, y) => x.name.localeCompare(y.name, 'fr'));
  for (const sel of [teamA, teamB]) {
    sel.innerHTML = '<option value="">— choisir —</option>';
    for (const t of sorted) {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.name;
      sel.appendChild(o);
    }
  }
  if (data.teams.some((t) => t.id === prevA)) teamA.value = prevA;
  if (data.teams.some((t) => t.id === prevB)) teamB.value = prevB;
  teamsInput.value = data.teams.length;
  $('c').value = data.c != null ? data.c.toFixed(1) : '';
}

function applyData(d) {
  data = d;
  saveCache(d);
  fillTeams();
  const extra = d.league === 'EUROLEAGUE' ? ` · journée ${d.round}` : ` · domicile/extérieur : ${d.splitsAvailable}/${d.teams.length} équipes`;
  setStatus(`Données à jour · ${fmtDate(d.fetchedAt)} · ${d.source}${extra}`, 'ok');
  applyMatchup();
}

async function refresh() {
  if (refreshing) return;
  if (!navigator.onLine) {
    setStatus(data ? `Hors ligne · cache du ${fmtDate(data.fetchedAt)}` : 'Hors ligne · aucune donnée en cache', 'warn');
    return;
  }
  refreshing = true;
  setStatus('Mise à jour des données…');
  try {
    const cached = loadCache(leagueSel.value);
    const d = await loadLeague(leagueSel.value, (...a) => fetch(...a), { cachedRound: cached?.round });
    applyData(d);
  } catch (e) {
    const cached = loadCache(leagueSel.value);
    if (cached) {
      data = cached;
      fillTeams();
      setStatus(`Mise à jour impossible (${e.message}). Cache du ${fmtDate(cached.fetchedAt)}.`, 'warn');
      applyMatchup();
    } else {
      setStatus(`Mise à jour impossible (${e.message}). Vérifiez la connexion, ou saisissez les valeurs à la main.`, 'err');
    }
  } finally {
    refreshing = false;
  }
}

function applyMatchup() {
  notesEl.textContent = '';
  if (!data || !teamA.value || !teamB.value) return;
  try {
    const m = buildMatchup(data, teamA.value, teamB.value, { splitA: splitA.value, splitB: splitB.value });
    $('Am').value = fmt(m.Am);
    $('Ae').value = fmt(m.Ae);
    $('Bm').value = fmt(m.Bm);
    $('Be').value = fmt(m.Be);
    $('xp').value = m.xp ?? '';
    $('xm').value = m.xm ?? '';
    $('yp').value = m.yp ?? '';
    $('ym').value = m.ym ?? '';
    $('c').value = m.c != null ? m.c.toFixed(1) : '';
    const warn = [];
    if (m.xp == null || m.xm == null || m.yp == null || m.ym == null) warn.push('Rang indisponible pour une équipe : saisissez-le à la main.');
    notesEl.innerHTML = [
      `<p><strong>A</strong> : ${esc(m.labels.A)} · <strong>B</strong> : ${esc(m.labels.B)}</p>`,
      ...m.notes.map((n) => `<p class="warn">${esc(n)}</p>`),
      ...warn.map((n) => `<p class="warn">${esc(n)}</p>`),
    ].join('');
  } catch (e) {
    notesEl.innerHTML = `<p class="warn">${esc(e.message)}</p>`;
  }
}

const num = (name) => Number(form.elements[name].value.replace(',', '.'));

function readInput() {
  return {
    am: num('am'), ae: num('ae'), bm: num('bm'), be: num('be'),
    xp: num('xp'), xm: num('xm'), yp: num('yp'), ym: num('ym'),
    c: num('c'),
  };
}

const yn = (b) => (b ? '✅' : '❌');

function render(res) {
  if (!res.ok) {
    out.innerHTML = `<div class="verdict err"><strong>Saisie invalide</strong><ul>${res.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
    return;
  }
  const c = res.conditions;
  const label = { OVER: 'OVER', UNDER: 'UNDER', AUCUN: 'AUCUN SIGNAL' }[res.verdict];
  const cls = { OVER: 'over', UNDER: 'under', AUCUN: 'none' }[res.verdict];
  const explain = res.verdict === 'AUCUN'
    ? 'Les conditions Over ou Under ne sont pas réunies : ne pas jouer ce modèle sur ce match.'
    : `On joue ${label} par rapport à la moyenne du championnat (${fmt(res.line)} pts).`;
  out.innerHTML = `
    <div class="verdict ${cls}">
      <div class="big">${label}</div>
      <p>${esc(explain)}</p>
    </div>
    <table class="detail">
      <tr><th>Total estimé (Am+Ae+Bm+Be)/2</th><td>${fmt(res.total)}</td></tr>
      <tr><th>Moyenne championnat (C)</th><td>${fmt(res.line)}</td></tr>
      <tr><th>Écart</th><td>${res.gap >= 0 ? '+' : ''}${fmt(res.gap)}</td></tr>
      <tr><th>X+ + Y+ (attaques) · seuil ${res.threshold}</th><td>${res.attackSum}</td></tr>
      <tr><th>X- + Y- (défenses) · seuil ${res.threshold}</th><td>${res.defenseSum}</td></tr>
    </table>
    <h3>Conditions</h3>
    <ul class="checks">
      <li>${yn(c.totalAbove)} Total estimé &gt; C <em>(Over)</em></li>
      <li>${yn(c.attackStrong)} X+ + Y+ &lt; ${res.threshold} <em>(Over)</em></li>
      <li>${yn(c.defenseWeak)} X- + Y- &gt; ${res.threshold} <em>(Over)</em></li>
      <li>${yn(c.totalBelow)} Total estimé &lt; C <em>(Under)</em></li>
      <li>${yn(c.attackWeak)} X+ + Y+ &gt; ${res.threshold} <em>(Under)</em></li>
      <li>${yn(c.defenseStrong)} X- + Y- &lt; ${res.threshold} <em>(Under)</em></li>
    </ul>`;
}

leagueSel.addEventListener('change', () => {
  const l = LEAGUES[leagueSel.value];
  teamsInput.value = l.teams;
  data = null;
  teamA.innerHTML = teamB.innerHTML = '<option value="">— choisir —</option>';
  const cached = loadCache(leagueSel.value);
  if (cached) { data = cached; fillTeams(); }
  refresh();
});
for (const el of [teamA, teamB, splitA, splitB]) el.addEventListener('change', applyMatchup);
$('refresh').addEventListener('click', refresh);

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const res = evaluateMatch(readInput(), {
    teams: Number(teamsInput.value),
    threshold: Number(thresholdInput.value),
  });
  render(res);
});

// Mise à jour automatique : au démarrage, au retour de la connexion, puis périodiquement.
window.addEventListener('online', refresh);
window.addEventListener('offline', () => setStatus('Hors ligne · dernières données conservées', 'warn'));
setInterval(() => { if (navigator.onLine) refresh(); }, REFRESH_MS);

const cachedStart = loadCache(leagueSel.value);
if (cachedStart) { data = cachedStart; fillTeams(); setStatus(`Cache du ${fmtDate(cachedStart.fetchedAt)} · mise à jour…`, 'warn'); }
refresh();
