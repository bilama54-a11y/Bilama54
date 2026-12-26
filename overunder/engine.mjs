// Moteur du modèle Over/Under NBA & Euroligue (pur JS, sans dépendance).
//
// Notation (par équipe, à domicile / extérieur) :
//   Am = points marqués moyens de l'équipe A (à domicile)
//   Ae = points encaissés moyens de l'équipe A
//   Bm = points marqués moyens de l'équipe B
//   Be = points encaissés moyens de l'équipe B
//   X+ / X- = rang de l'équipe A au classement des points marqués / encaissés (1 = meilleur rang)
//   Y+ / Y- = idem pour l'équipe B
//   C  = moyenne de points par match du championnat
//
// Règle (seuil S = 24 par défaut) :
//   Estimation du total = (Am + Ae + Bm + Be) / 2
//   OVER  : total > C  ET  (X+ + Y+) < S  ET  (X- + Y-) > S
//   UNDER : total < C  ET  (X+ + Y+) > S  ET  (X- + Y-) < S   (l'inverse)
//   Sinon : aucun signal.

export const LEAGUES = {
  NBA: { id: 'NBA', name: 'NBA', teams: 30 },
  EUROLEAGUE: { id: 'EUROLEAGUE', name: 'Euroligue', teams: 20 },
};

export const DEFAULT_THRESHOLD = 24;

const FIELDS = ['am', 'ae', 'bm', 'be', 'xp', 'xm', 'yp', 'ym', 'c'];
const LABELS = {
  am: 'Am (pts marqués domicile, A)',
  ae: 'Ae (pts encaissés, A)',
  bm: 'Bm (pts marqués, B)',
  be: 'Be (pts encaissés, B)',
  xp: 'X+ (rang attaque A)',
  xm: 'X- (rang défense A)',
  yp: 'Y+ (rang attaque B)',
  ym: 'Y- (rang défense B)',
  c: 'C (moyenne du championnat)',
};

/**
 * Valide les entrées. Retourne { ok, errors[] }.
 * `teams` = nombre d'équipes du championnat (les rangs vont de 1 à teams).
 */
export function validateInput(input, teams) {
  const errors = [];
  for (const f of FIELDS) {
    const v = input[f];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      errors.push(`${LABELS[f]} : valeur numérique requise.`);
    }
  }
  if (errors.length) return { ok: false, errors };
  for (const f of ['am', 'ae', 'bm', 'be']) {
    if (input[f] < 0) errors.push(`${LABELS[f]} : doit être positif.`);
  }
  if (input.c <= 0) errors.push(`${LABELS.c} : doit être > 0.`);
  for (const f of ['xp', 'xm', 'yp', 'ym']) {
    const v = input[f];
    if (!Number.isInteger(v) || v < 1 || v > teams) {
      errors.push(`${LABELS[f]} : entier entre 1 et ${teams}.`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Évalue le modèle. Retourne le verdict et le détail de chaque condition.
 */
export function evaluateMatch(input, { teams = 30, threshold = DEFAULT_THRESHOLD } = {}) {
  const v = validateInput(input, teams);
  if (!v.ok) return { ok: false, errors: v.errors };

  const total = (input.am + input.ae + input.bm + input.be) / 2;
  const attackSum = input.xp + input.yp;
  const defenseSum = input.xm + input.ym;

  const conditions = {
    totalAbove: total > input.c,
    totalBelow: total < input.c,
    attackStrong: attackSum < threshold,
    attackWeak: attackSum > threshold,
    defenseWeak: defenseSum > threshold,
    defenseStrong: defenseSum < threshold,
  };

  let verdict = 'AUCUN';
  if (conditions.totalAbove && conditions.attackStrong && conditions.defenseWeak) {
    verdict = 'OVER';
  } else if (conditions.totalBelow && conditions.attackWeak && conditions.defenseStrong) {
    verdict = 'UNDER';
  }

  return {
    ok: true,
    verdict,
    total,
    line: input.c,
    gap: total - input.c,
    attackSum,
    defenseSum,
    threshold,
    conditions,
  };
}

export const FIELD_LABELS = LABELS;
