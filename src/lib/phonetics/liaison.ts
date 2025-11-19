/**
 * French liaison detection (heuristics-first, IPA-free).
 *
 * Goal
 * - Tell the renderer when to show liaison between two words and what letter to surface.
 * - Works in two modes:
 *   - highlight-only: just mark the span to un-grey/highlight, without surfacing a sound
 *   - with-sound: also return the conventional consonant value (z/t/n/v/p)
 * - Designed to compose with silent-letter and grapheme-cluster layers.
 */

export type LiaisonConsonant = 'z' | 't' | 'n' | 'v' | 'p';
export type LiaisonCategory = 'obligatory' | 'optional';

export interface LiaisonOptions {
  mode?: 'highlight-only' | 'with-sound';
  enableOptional?: boolean; // default true
  inversion?: boolean; // set true for verb–pronoun inversion contexts (e.g., "parlent-ils")
}

export interface LiaisonResult {
  active: boolean;
  prevRange?: [number, number]; // inclusive, exclusive indices within prevWord
  consonant?: LiaisonConsonant; // only when mode === 'with-sound'
  category?: LiaisonCategory;
  ruleId?: string; // e.g., 'det+noun', 'pronoun+verb', 'number+noun', 'optional:adverb', 'adjective+noun'
  reason?: string;
}

// --- Utilities ---

const VOWELS = new Set(
  [...'aeiou', 'à','â','ä','é','è','ê','ë','î','ï','ô','ö','ù','û','ü','œ','æ']
);

// Minimal h-aspiré list (extend as needed)
const H_ASPIRE = new Set([
  'haricot','héros','hibou','haut','haine','honte','hasard','hibernation','hérisson','hache',
]);

function normalizeLowerNFC(s: string) {
  return s.normalize('NFC').toLowerCase();
}

function startsWithVowelOrHMuet(word: string): boolean {
  // Ignore leading non-letters like hyphens or apostrophes when checking start
  const w = normalizeLowerNFC(word).replace(/^[^\p{L}]+/u, '');
  const first = w[0];
  if (!first) return false;
  if (first === 'h') {
    // If not in h-aspiré list, treat as h muet
    return !H_ASPIRE.has(w);
  }
  return VOWELS.has(first);
}

function lastLetterIndex(raw: string): number | null {
  for (let i = raw.length - 1; i >= 0; i--) {
    const ch = raw[i];
    if (/\p{L}$/u.test(ch)) return i; // last Unicode letter
  }
  return null;
}

// --- Heuristic lexicons ---

// Determiners/pronouns strongly favoring liaison (obligatory group)
const OBLIG_DETS_OR_PRONOUNS_Z = new Set([
  // s/x → z
  'les','des','aux','nos','vos','leurs',
]);

const OBLIG_PRONOUNS_GENERAL = new Set([
  'ils','elles','nous','vous','on',
]);

// Requested: include “un/mon/ton/son” set with n mapping
const OBLIG_N_WORDS = new Set(['un','mon','ton','son']);

// Numbers commonly liaisant (z)
const OBLIG_NUMBERS_Z = new Set(['deux','trois','six','dix']);

// Special: 'neuf' → v before vowel/h muet
const OBLIG_NEUF = 'neuf';

// Adjectives allow-list for liaison before noun
const ALLOW_ADJ_T = new Set(['petit']); // ends with 't' → t
const ALLOW_ADJ_DT = new Set(['grand']); // ends with 'd' → t

// Optional adverbs etc.
const OPTIONAL_ADVERBS = new Set(['très','tres','trop']);

// Special-case word mapping when final letter not in the common map
const SPECIAL_WORD_LIAISON: Record<string, LiaisonConsonant> = {
  'trop': 'p',
};

// Map final letter to liaison consonant (default mapping)
// NOTE: if needed later, a general final-letter mapper can be added here.

// --- Main API ---

// Generic optional fallback will be applied later when no rule matched.

export function detectLiaison(prevWord: string, nextWord: string, opts?: LiaisonOptions): LiaisonResult {
  const mode = opts?.mode ?? 'with-sound';
  const enableOptional = opts?.enableOptional ?? true;

  const prevNorm = normalizeLowerNFC(prevWord);
  const prevCore = prevNorm.replace(/-+$/g, ''); // strip trailing hyphens for morphology checks
  const nextNorm = normalizeLowerNFC(nextWord);

  // Prohibited anchors
  if (prevNorm === 'et') {
    return { active: false };
  }
  // Never liaise before the coordinating conjunction 'et'
  if (nextNorm === 'et') {
    return { active: false };
  }
  // Must have vowel/h-muet start to proceed
  if (!startsWithVowelOrHMuet(nextWord)) {
    return { active: false };
  }

  // Category and mapping
  let category: LiaisonCategory | null = null;
  let consonant: LiaisonConsonant | null = null;
  let ruleId = '';
  let reason = '';

  // 1) Obligatory: determiners/pronouns (z), numbers (z), 'neuf' (v), n-words (n)
  if (OBLIG_DETS_OR_PRONOUNS_Z.has(prevNorm) || OBLIG_PRONOUNS_GENERAL.has(prevNorm) || OBLIG_NUMBERS_Z.has(prevNorm)) {
    category = 'obligatory';
    ruleId = OBLIG_NUMBERS_Z.has(prevNorm) ? 'number+noun' : (OBLIG_PRONOUNS_GENERAL.has(prevNorm) ? 'pronoun+verb' : 'det+noun');
    consonant = 'z';
    reason = `${prevNorm} + vowel`; 
  }

  if (!category && prevNorm === OBLIG_NEUF) {
    category = 'obligatory';
    ruleId = 'number+noun';
    consonant = 'v';
    reason = 'neuf + vowel';
  }

  if (!category && OBLIG_N_WORDS.has(prevNorm)) {
    category = 'obligatory';
    ruleId = 'det/pronoun+noun';
    consonant = 'n';
    reason = `${prevNorm} + vowel`;
  }

  // Adjectives 'grand'/'petit' before vowel-start noun (t)
  if (!category && (ALLOW_ADJ_T.has(prevNorm) || ALLOW_ADJ_DT.has(prevNorm))) {
    category = 'obligatory';
    ruleId = 'adjective+noun';
    consonant = ALLOW_ADJ_T.has(prevNorm) ? 't' : 't';
    reason = `${prevNorm} + vowel`;
  }

  // 2) Optional: 'très', 'trop'
  if (!category && enableOptional && OPTIONAL_ADVERBS.has(prevNorm)) {
    category = 'optional';
    ruleId = 'optional:adverb';
    const special = SPECIAL_WORD_LIAISON[prevNorm];
    if (special) {
      consonant = special; // 'trop' -> 'p'
    } else {
      consonant = 'z'; // très -> z
    }
    reason = `${prevNorm} + vowel`;
  }

  // 2b) Verb -ent: only in inversion with hyphen-bound pronouns (e.g., "parlent-ils", "finissent-elles").
  // We trigger when:
  //  - prev ends with 'ent'
  //  - next is a clitic subject pronoun starting with vowel: il, ils, elle, elles, on
  //  - and caller marks inversion=true OR hyphen clue is present in raw inputs (prev endsWith '-' or next startsWith '-')
  const isVerbEnt = prevCore.length > 3 && prevCore.endsWith('ent');
  if (!category && isVerbEnt) {
    const PRONOUNS_INV = new Set(['il','ils','elle','elles','on']);
    const hasHyphenClue = prevWord.endsWith('-') || nextWord.startsWith('-');
    const inversion = !!opts?.inversion || hasHyphenClue;
    if (inversion && PRONOUNS_INV.has(normalizeLowerNFC(nextWord).replace(/^-/, ''))) {
      category = 'obligatory';
      ruleId = 'verb-3pl-inversion';
      consonant = 't';
      reason = `-ent verb (inversion) + ${normalizeLowerNFC(nextWord)}`;
    }
  }

  // 3) Fallback (heuristic): if still no category, surface optional liaison
  // when previous word ends with a latent consonant and is not blacklisted.
  if (!category) {
    if (enableOptional) {
      const lower = prevNorm;
      const EXCLUDE_WORDS = new Set(['début','debut','jamais']);
      const EXCLUDE_SUFFIXES = ['ment'];
      const endsWithExcluded = EXCLUDE_SUFFIXES.some(sfx => lower.endsWith(sfx));
      // Do not produce liaison after silent verbal -ent unless inversion case already handled above
      if (isVerbEnt) {
        return { active: false };
      }
      const lastChar = lower[lower.length - 1];
      const FALLBACK_MAP: Record<string, LiaisonConsonant> = { 's': 'z', 'x': 'z', 't': 't', 'd': 't', 'n': 'n', 'p': 'p' };
      if (!EXCLUDE_WORDS.has(lower) && !endsWithExcluded && FALLBACK_MAP[lastChar]) {
        category = 'optional';
        ruleId = 'optional:fallback-final';
        consonant = FALLBACK_MAP[lastChar];
        reason = `${prevNorm} (fallback final ${lastChar} liaison)`;
      }
    }
    if (!category) return { active: false };
  }

  // Build range on the original prevWord: highlight last letter only
  const idx = lastLetterIndex(prevWord);
  if (idx == null) return { active: false };

  const res: LiaisonResult = {
    active: true,
    prevRange: [idx, idx + 1],
    category,
    ruleId,
    reason,
  };
  if (mode === 'with-sound' && consonant) {
    res.consonant = consonant;
  }
  return res;
}

/**
 * Optional helper: clear greying for indices that liaison will surface.
 */
export function applyLiaisonToSilentMask(silentMask: boolean[], liaison: LiaisonResult): boolean[] {
  if (!liaison.active || !liaison.prevRange) return silentMask;
  const [s, e] = liaison.prevRange;
  const next = silentMask.slice();
  for (let i = s; i < e && i < next.length; i++) next[i] = false;
  return next;
}
