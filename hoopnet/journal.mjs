/* HoopNet — journal local des rencontres et résultats (conservation 7 jours).
 * Module pur : testable hors navigateur, persistance assurée par app.mjs.
 *
 * Une entrée est purgée dès que son archivage (ou, pour une ancienne entrée
 * sans date d'archivage, son match) a plus de 7 jours. Les mises à jour d'un
 * résultat ne prolongent pas artificiellement la durée de conservation. */

import { JOURNAL_TTL_DAYS } from './engine.mjs';

export const TTL_MS = JOURNAL_TTL_DAYS * 24 * 60 * 60 * 1000;

export function parseTime(value) {
  if (value == null || value === '') return null;
  const ms = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function isExpired(entry, nowMs = Date.now(), ttlMs = TTL_MS) {
  const archived = parseTime(entry?.archivedAt);
  if (archived != null) return nowMs - archived > ttlMs;
  const match = parseTime(entry?.matchDate);
  if (match != null) return nowMs - match > ttlMs;
  const created = parseTime(entry?.createdAt);
  if (created != null) return nowMs - created > ttlMs;
  /* Une entrée sans aucune date ne peut pas prouver qu'elle est récente :
     on la purge plutôt que de conserver une information indéfiniment. */
  return true;
}

export function purgeJournal(entries, nowMs = Date.now(), ttlMs = TTL_MS) {
  const list = Array.isArray(entries) ? entries : [];
  const kept = list.filter(e => e && !isExpired(e, nowMs, ttlMs));
  return { entries: kept, removed: list.length - kept.length };
}

export function makeEntry({
  key, kind = 'espn', home, away, verdict, winner, label,
  matchDate = null, matchKey = null, result = null, stats = null, note = '', archivedAt = null
}) {
  return {
    key: String(key || `${home}|${away}|${matchDate || ''}`),
    kind,
    home: String(home || ''),
    away: String(away || ''),
    verdict: verdict === 'GREEN' ? 'GREEN' : 'RED',
    winner: winner || null,
    label: label || (verdict === 'GREEN' ? `Vainqueur Net : ${winner}` : 'Pas de vainqueur Net'),
    matchDate,
    matchKey: matchKey || String(key || `${home}|${away}|${matchDate || ''}`),
    result,
    stats,
    note,
    archivedAt: archivedAt || new Date().toISOString()
  };
}

/** Ajoute ou met à jour une entrée (même clé → pas de doublon). */
export function upsertJournal(entries, entry, nowMs = Date.now()) {
  const current = purgeJournal(entries, nowMs).entries;
  const index = current.findIndex(e => e.key === entry.key);
  if (index < 0) {
    return { entries: [entry, ...current], added: 1, updated: 0 };
  }
  const previous = current[index];
  const changed = previous.verdict !== entry.verdict ||
    previous.winner !== entry.winner || previous.label !== entry.label ||
    previous.home !== entry.home || previous.away !== entry.away ||
    previous.matchDate !== entry.matchDate ||
    JSON.stringify(previous.result || null) !== JSON.stringify(entry.result || null) ||
    JSON.stringify(previous.stats || null) !== JSON.stringify(entry.stats || null) ||
    previous.note !== entry.note;
  if (!changed) return { entries: current, added: 0, updated: 0 };
  current[index] = { ...entry, archivedAt: previous.archivedAt || entry.archivedAt };
  return { entries: current, added: 0, updated: 1 };
}

export function journalStats(entries) {
  const list = Array.isArray(entries) ? entries : [];
  return {
    total: list.length,
    green: list.filter(e => e.verdict === 'GREEN').length,
    red: list.filter(e => e.verdict === 'RED').length,
    withResult: list.filter(e => e.result).length
  };
}

export function toCsv(entries) {
  const cols = ['archivedAt', 'kind', 'matchDate', 'home', 'away', 'verdict', 'winner', 'label', 'result', 'note'];
  const quote = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [cols.join(';'), ...entries.map(e => cols.map(c => quote(
    c === 'result' && e.result ? `${e.result.homeScore}–${e.result.awayScore} (${e.result.winner || e.result.winnerId || ''})` : e[c]
  )).join(';'))].join('\r\n');
}
