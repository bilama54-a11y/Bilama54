import { LEAGUES, DEFAULT_THRESHOLD, evaluateMatch } from './engine.mjs';

const $ = (id) => document.getElementById(id);
const form = $('form');
const out = $('result');
const leagueSel = $('league');
const teamsInput = $('teams');
const thresholdInput = $('threshold');

for (const l of Object.values(LEAGUES)) {
  const o = document.createElement('option');
  o.value = l.id;
  o.textContent = l.name;
  leagueSel.appendChild(o);
}
leagueSel.value = 'NBA';
teamsInput.value = LEAGUES.NBA.teams;
thresholdInput.value = DEFAULT_THRESHOLD;

leagueSel.addEventListener('change', () => {
  const l = LEAGUES[leagueSel.value];
  teamsInput.value = l.teams;
});

const num = (name) => Number(form.elements[name].value.replace(',', '.'));

function readInput() {
  return {
    am: num('am'), ae: num('ae'), bm: num('bm'), be: num('be'),
    xp: num('xp'), xm: num('xm'), yp: num('yp'), ym: num('ym'),
    c: num('c'),
  };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => n.toFixed(1);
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

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const res = evaluateMatch(readInput(), {
    teams: Number(teamsInput.value),
    threshold: Number(thresholdInput.value),
  });
  render(res);
});
