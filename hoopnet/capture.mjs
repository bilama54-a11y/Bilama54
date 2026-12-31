/* HoopNet — lecture d'une capture Sofascore (module pur, sans DOM ni réseau).
 *
 * Le texte reconnu par l'OCR n'est jamais pris pour argent comptant : on en
 * extrait des candidats (nom de franchise + P = points marqués/match +
 * PE = points encaissés/match) que l'utilisateur peut corriger avant verdict.
 *
 * Formats couverts (Sofascore, anglais ou français) :
 *   - fiche d'équipe : nom + « Points per game » / « Points conceded » (ou PPG / OPPG)
 *   - comparaison de deux équipes : deux noms + deux lignes de moyennes
 *   - lignes inline : « Boston Celtics 114.8 104.2 »
 *   - décimales à virgule ou à point, une ou deux décimales.
 */

import { evaluatePair, profileFromAverages } from './engine.mjs';

const MIN_STAT = 80;   // borne de plausibilité NBA pour P et PE par match
const MAX_STAT = 145;

export function stripAccents(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeName(value) {
  return stripAccents(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function tokenSimilarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  if (a.startsWith(b) || b.startsWith(a)) return Math.min(a.length, b.length) >= 4 ? 0.82 : 0.55;
  const distance = levenshtein(a, b);
  if (distance <= 1 && Math.min(a.length, b.length) >= 4) return 0.78;
  if (distance === 2 && Math.min(a.length, b.length) >= 7) return 0.58;
  return 0;
}

/** Similarité 0 → 1 tolérante aux fautes d'OCR sur les noms d'équipes. */
export function similarity(a, b) {
  const left = normalizeName(a).split(' ').filter(Boolean);
  const right = normalizeName(b).split(' ').filter(Boolean);
  if (!left.length || !right.length) return 0;
  const leftNorm = left.join(' ');
  const rightNorm = right.join(' ');
  if (leftNorm === rightNorm) return 1;
  const best = token => Math.max(0, ...right.map(other => tokenSimilarity(token, other)));
  const leftScore = left.reduce((sum, token) => sum + best(token), 0) / left.length;
  const rightBest = token => Math.max(0, ...left.map(other => tokenSimilarity(token, other)));
  const rightScore = right.reduce((sum, token) => sum + rightBest(token), 0) / right.length;
  const coverage = Math.min(leftScore, rightScore);
  const containment = leftNorm.includes(rightNorm) || rightNorm.includes(leftNorm) ? 0.12 : 0;
  return Math.min(1, coverage * 0.88 + containment);
}

/** Variantes de noms acceptées pour une franchise NBA. */
export function aliasesFor(team) {
  const name = String(team?.name || '');
  const city = String(team?.city || '');
  const nickname = city && name.startsWith(city)
    ? name.slice(city.length).trim()
    : name.split(' ').slice(-1).join(' ');
  const out = new Set([name, city, nickname, team?.abbr, team?.id, team?.teamId].filter(Boolean));
  const alternate = {
    PHX: ['PHO'], BKN: ['BRK'], CHA: ['CHO'], WAS: ['WSH'], GSW: ['GS', 'Warriors'],
    NOP: ['NO'], NYK: ['NY'], SAS: ['SA'], UTA: ['UTAH'], PHI: ['76ers'],
    LAC: ['Clippers', 'LA'], LAL: ['Lakers']
  };
  for (const alias of alternate[team?.abbr] || []) out.add(alias);
  return [...out].filter(v => normalizeName(v).length >= 2);
}

/** Meilleure franchise NBA pour un fragment de texte lu par l'OCR. */
export function matchTeam(raw, teams = [], threshold = 0.68) {
  const fragment = String(raw ?? '').trim();
  if (!fragment) return null;
  const norm = normalizeName(fragment);
  let best = null, bestScore = 0;
  for (const team of teams) {
    for (const alias of aliasesFor(team)) {
      const na = normalizeName(alias);
      if (!na) continue;
      let score = 0;
      if (norm === na || norm === na.replace(/\s/g, '')) score = 1;
      else if (new RegExp(`(?:^|\\s)${na.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`).test(norm)) score = 0.95;
      else score = similarity(fragment, alias);
      if (score > bestScore) { best = team; bestScore = score; }
    }
  }
  return bestScore >= threshold ? { team: best, score: bestScore } : null;
}

const teamKey = team => String(team?.id || team?.teamId || team?.abbr || team?.name || '');

/** Cherche toutes les franchises présentes dans une ligne, dans l'ordre. */
function findTeamsInLine(line, teams) {
  const text = normalizeName(line);
  if (!text) return [];
  const candidates = [];
  const owners = new Map();
  for (const team of teams) {
    for (const alias of aliasesFor(team)) {
      const na = normalizeName(alias);
      if (na.length < 3) continue;
      if (!owners.has(na)) owners.set(na, new Set());
      owners.get(na).add(teamKey(team));
    }
  }
  for (const team of teams) {
    for (const alias of aliasesFor(team)) {
      const na = normalizeName(alias);
      if (na.length < 3 || (owners.get(na)?.size || 0) > 1) continue; // ville commune : ambiguë
      const escaped = na.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^| )${escaped}(?= |$)`, 'g');
      let m;
      while ((m = re.exec(text)) !== null) {
        const start = m.index + m[1].length;
        candidates.push({ team, start, end: start + na.length, length: na.length });
      }
    }
  }
  candidates.sort((a, b) => a.start - b.start || b.length - a.length);
  const taken = [];
  const found = [];
  for (const hit of candidates) {
    const overlaps = taken.some(([s, e]) => hit.start < e && hit.end > s);
    if (overlaps) continue;
    taken.push([hit.start, hit.end]);
    if (!found.some(item => teamKey(item.team) === teamKey(hit.team))) found.push(hit);
  }
  if (found.length) return found.sort((a, b) => a.start - b.start);

  /* Repli : une ligne entière qui ressemble à un nom (fautes d'OCR). */
  const cleaned = line.replace(/[|¦]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || /\d{2,3}[.,]\d/.test(cleaned)) return [];
  const fuzzy = matchTeam(cleaned, teams, 0.72);
  return fuzzy ? [{ team: fuzzy.team, start: 0 }] : [];
}

/** Extrait les nombres plausibles (80–145) d'une ligne, en conservant l'ordre. */
export function extractNumbers(line) {
  const cleaned = String(line ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/(\d)[lI](?=\d)/g, (_, digit) => `${digit}1`)
    .replace(/[lI](?=\d)/g, '1')
    .replace(/(\d)[oO](?=\d)/g, (_, digit) => `${digit}0`)
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2');
  const values = [];
  const re = /(?:^|[^\d.])(\d{2,3}(?:\.\d{1,2})?)(?=$|[^\d.])/g;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    const value = Number(m[1]);
    if (Number.isFinite(value) && value >= MIN_STAT && value <= MAX_STAT) {
      values.push({ value, raw: m[1], index: m.index + m[0].indexOf(m[1]) });
    }
  }
  return values;
}

const PE_LABEL = /(?:\boppg\b|opp\.?\s*(?:pts?|points)|points?\s+(?:conceded|allowed|against)|conceded|allowed|against|encaiss\w*|adversaire|\bpe\b|defensive|defense|d[ée]fense)/i;
const P_LABEL = /(?:\bppg\b|points?\s+(?:per\s*game|scored|marqu\w*|moyenn\w*)|\bpts?\b|\bp\b|offensive|attaque|marqu\w*)/i;

function labelOf(line) {
  const pe = PE_LABEL.test(line);
  const p = P_LABEL.test(line);
  if (pe && !p) return 'pe';
  if (p && !pe) return 'p';
  if (pe && p) {
    /* « Points per game » et « Points conceded » sur la même ligne :
       on distingue par la position des mots-clés. */
    const peIdx = line.search(PE_LABEL);
    const pIdx = line.search(P_LABEL);
    return peIdx < pIdx ? 'pe' : 'p';
  }
  return null;
}

const otherLabel = label => label === 'p' ? 'pe' : 'p';
const hasBothLabels = line => line.search(P_LABEL) >= 0 && line.search(PE_LABEL) >= 0;

function labelInfo(line) {
  const positions = [
    ...Array.from(line.matchAll(new RegExp(P_LABEL.source, 'gi'))),
    ...Array.from(line.matchAll(new RegExp(PE_LABEL.source, 'gi')))
  ].map(match => match.index).sort((a, b) => a - b);
  return { count: positions.length, first: positions[0] ?? -1 };
}

const cleanLine = line => String(line ?? '')
  .replace(/\u00a0/g, ' ')
  .replace(/[|¦]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

function isNoise(line) {
  return /^(?:\d{1,2}[:.]\d{2}|nba|season|saison|stats?|statistiques?|averages?|moyennes?|regular\s*season|202\d[-/]2\d|points?\s*(?:per\s*game|conceded|scored)?|ppg|oppg|vs\.?|v|-|—|•|·)$/i.test(line);
}

function setStat(entry, field, value) {
  if (!entry || !field || value == null || entry[field] != null) return false;
  entry[field] = value;
  return true;
}

function setLabeledPair(entry, numbers, firstLabel) {
  setStat(entry, firstLabel, numbers[0]?.value);
  setStat(entry, otherLabel(firstLabel), numbers[1]?.value);
}

function setLabeledColumns(targets, numbers, firstLabel) {
  const secondLabel = otherLabel(firstLabel);
  targets.forEach((entry, i) => {
    setStat(entry, firstLabel, numbers[i]?.value);
    setStat(entry, secondLabel, numbers[i + targets.length]?.value);
  });
}

function nextField(entry, label = null) {
  if (label === 'p' || label === 'pe') return label;
  if (entry.p == null) return 'p';
  if (entry.pe == null) return 'pe';
  return null;
}

/**
 * Transforme le texte OCR en entrées modifiables (une par équipe reconnue).
 * Retourne `{ entries, warnings, rawLines }`.
 */
export function parseSofascoreText(text, teams = []) {
  const rawLines = String(text ?? '').split(/\r?\n/).map(cleanLine).filter(Boolean);
  const warnings = [];
  const entries = [];
  const byId = new Map();

  const ensure = team => {
    const id = teamKey(team);
    if (!byId.has(id)) {
      const entry = {
        key: id, id, name: team.name, teamId: id, abbr: team.abbr || id,
        p: null, pe: null, matched: true, confidence: 1
      };
      byId.set(id, entry);
      entries.push(entry);
    }
    return byId.get(id);
  };

  const lines = rawLines.filter(line => !isNoise(line));
  const annotated = lines.map(line => ({
    line,
    found: findTeamsInLine(line, teams),
    numbers: extractNumbers(line),
    label: labelOf(line)
  }));

  /* Deux noms sur une même ligne, ou deux lignes de noms consécutives avant
   * les valeurs, indiquent un tableau en colonnes. Dans un bloc vertical,
   * en revanche, les valeurs suivant un nom appartiennent à cette équipe. */
  const comparisonLayout = annotated.some((item, index) => {
    if (item.found.length >= 2) return true;
    const previous = annotated[index - 1];
    return item.found.length === 1 && previous?.found.length === 1
      && previous.numbers.length === 0 && item.numbers.length === 0;
  });

  /* Passe 1 : noms d'équipes repérés, dans l'ordre du document. */
  for (const item of annotated) {
    for (const hit of item.found) ensure(hit.team);
  }

  /* Passe 2 : attribution des moyennes, en privilégiant les lignes explicites. */
  let active = entries[0] || null;
  let unassigned = 0;
  for (const item of annotated) {
    if (item.found.length) active = ensure(item.found[item.found.length - 1].team);
    const { numbers, label } = item;
    if (!numbers.length) continue;
    const foundEntries = item.found.map(h => ensure(h.team));

    /* Deux blocs complets sur une seule ligne : les étiquettes se répètent
       et le second nom apparaît après le premier bloc. On lit alors deux
       paires séquentielles, et non deux colonnes PPG/OPPG. */
    const labels = labelInfo(item.line);
    const sequentialBlocks = foundEntries.length === 2 && labels.count > 2
      && item.found[1].start > labels.first && numbers.length >= 4;
    if (sequentialBlocks) {
      foundEntries.forEach((entry, i) => {
        setStat(entry, 'p', numbers[i * 2]?.value);
        setStat(entry, 'pe', numbers[i * 2 + 1]?.value);
      });
      if (numbers.length > 4) unassigned += numbers.length - 4;
      continue;
    }

    /* Deux noms + PPG/OPPG sur la même ligne : les deux premières valeurs
       appartiennent à la première étiquette, les deux suivantes à l’autre. */
    if (foundEntries.length === 2 && numbers.length === 4 && hasBothLabels(item.line)) {
      setLabeledColumns(foundEntries, numbers, label || 'p');
      continue;
    }

    /* Deux noms + quatre moyennes : deux paires P/PE dans l'ordre d'affichage. */
    if (foundEntries.length >= 2 && numbers.length >= 4 && !label) {
      foundEntries.forEach((entry, i) => {
        setStat(entry, 'p', numbers[i * 2]?.value);
        setStat(entry, 'pe', numbers[i * 2 + 1]?.value);
      });
      continue;
    }

    /* Ligne de comparaison à deux colonnes : « PPG 114.8 117.0 » / « OPPG ... ». */
    if (foundEntries.length >= 2 && numbers.length >= 2) {
      const field = label || (foundEntries.every(e => e.p == null) ? 'p' : 'pe');
      foundEntries.forEach((entry, i) => setStat(entry, field, numbers[i]?.value));
      continue;
    }

    /* Valeurs sans nom répété : en tableau, une colonne par équipe ; dans un
       bloc vertical, une paire P/PE pour l'équipe active. */
    if (!foundEntries.length && entries.length >= 2 && numbers.length >= 2) {
      const targets = comparisonLayout || !active ? entries.slice(0, 2) : [active];
      if (targets.length === 1) {
        const entry = targets[0];
        if (label && hasBothLabels(item.line) && numbers.length >= 2) {
          setLabeledPair(entry, numbers, label);
        } else if (label) {
          setStat(entry, label, numbers[0]?.value);
          if (numbers.length > 1) unassigned += numbers.length - 1;
        } else {
          const pair = numbers.length > 2 ? numbers.slice(-2) : numbers;
          setStat(entry, 'p', pair[0]?.value);
          setStat(entry, 'pe', pair[1]?.value);
        }
      } else if (numbers.length === 4 && hasBothLabels(item.line)) {
        setLabeledColumns(targets, numbers, label || 'p');
      } else if (numbers.length >= 4 && !label) {
        targets.forEach((entry, i) => {
          setStat(entry, 'p', numbers[i * 2]?.value);
          setStat(entry, 'pe', numbers[i * 2 + 1]?.value);
        });
      } else {
        const field = label || (targets.every(e => e.p == null) ? 'p' : 'pe');
        targets.forEach((entry, i) => setStat(entry, field, numbers[i]?.value));
      }
      continue;
    }

    /* Ligne inline : « Boston Celtics 114.8 104.2 ». Si OCR ajoute une
       colonne avant P/PE (rang, MJ, etc.), les deux dernières valeurs sont
       les moyennes ; avec une étiquette explicite, une seule vaut pour cette
       équipe et l'autre peut appartenir à l'adversaire. */
    if (foundEntries.length === 1 && numbers.length >= 2) {
      const entry = foundEntries[0];
      if (label && hasBothLabels(item.line) && numbers.length >= 2) {
        setLabeledPair(entry, numbers, label);
        if (numbers.length > 2) unassigned += numbers.length - 2;
      } else if (label) {
        setStat(entry, label, numbers[0]?.value);
        if (numbers.length > 1) unassigned += numbers.length - 1;
      } else {
        const pair = numbers.length > 2 ? numbers.slice(-2) : numbers;
        setStat(entry, 'p', pair[0]?.value);
        setStat(entry, 'pe', pair[1]?.value);
      }
      continue;
    }

    /* Bloc vertical : nom puis une moyenne étiquetée à la fois. */
    const target = foundEntries[0] || active || entries[0];
    if (target && numbers.length === 1) {
      const field = nextField(target, label);
      if (field) setStat(target, field, numbers[0].value);
      else unassigned += 1;
      continue;
    }
    unassigned += numbers.length;
  }

  /* Passe 3 : si une seule ligne « label + nombre » précède le nom, on la rattrape. */
  if (entries.length === 1) {
    const entry = entries[0];
    for (const item of annotated) {
      if (!item.numbers.length || !item.label) continue;
      setStat(entry, item.label, item.numbers[0]?.value);
    }
  }

  if (!entries.length) {
    warnings.push('Aucune équipe NBA reconnue : vérifie la capture ou saisis les deux équipes à la main.');
  }
  if (entries.length > 2) {
    warnings.push(`${entries.length} équipes détectées : choisis les deux équipes du match ci-dessous.`);
  }
  const incomplete = entries.filter(e => e.p == null || e.pe == null);
  if (incomplete.length && entries.length) {
    warnings.push(`${incomplete.length} équipe(s) incomplète(s) (P ou PE manquant) : complète les champs avant le verdict.`);
  }
  if (unassigned) warnings.push(`${unassigned} valeur(s) numérique(s) ambigüe(s) : vérifie le tableau corrigé.`);
  return { entries, warnings, rawLines };
}

/** Calcule le verdict à partir de deux entrées corrigées (moyennes décimales). */
export function verdictFromCapture(entries) {
  const pair = (entries || []).filter(e => e && e.p != null && e.pe != null).slice(0, 2);
  if (pair.length !== 2) {
    return { verdict: 'RED', winner: null, label: 'Pas de vainqueur Net', error: 'Deux équipes avec P et PE sont nécessaires.' };
  }
  const a = profileFromAverages({
    id: pair[0].teamId || pair[0].id || pair[0].key,
    name: pair[0].name, abbr: pair[0].abbr, p: pair[0].p, pe: pair[0].pe
  });
  const b = profileFromAverages({
    id: pair[1].teamId || pair[1].id || pair[1].key,
    name: pair[1].name, abbr: pair[1].abbr, p: pair[1].p, pe: pair[1].pe
  });
  const result = evaluatePair(a, b);
  if (!result) return { verdict: 'RED', winner: null, label: 'Pas de vainqueur Net', error: 'Équipes invalides ou identiques.' };
  return { ...result, error: null };
}
