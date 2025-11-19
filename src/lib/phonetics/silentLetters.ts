/**
 * Silent letter detection for French words.
 *
 * Goal
 * - Work offline without a pronunciation DB using orthographic heuristics
 * - Upgrade gracefully to IPA-aware alignment when IPA is available
 *
 * Contract
 * - Input: word (string), optional ipa (string), optional nextWord (for liaison context)
 * - Output: indices of silent letters, boolean mask, and rule rationales
 */

export type SilentRuleId =
  | "final-e-muet" /* retained for legacy references, no longer applied */
  | "final-s-like-plural"
  | "final-x-like-plural"
  | "final-t-usually-silent"
  | "final-d-usually-silent"
  | "final-p-usually-silent"
  | "verb-ent-silent"
  | "h-muet"
  | "u-silent-in-que-gue-gui"
  | "orthographic-reduction"
  | "ipa-alignment"
  | "none";

export interface SilentLetterRationale {
  index: number;
  letter: string;
  rule: SilentRuleId;
  note?: string;
}

export interface SilentLetterResult {
  indices: number[]; // positions in the original word (0-based)
  mask: boolean[]; // true if letter at position i is silent
  rationale: SilentLetterRationale[];
}

// IPA alignment disabled: COMMON_GRAPHEMES table removed.

/** Letters typically pronounced word-final (counter-examples to the generic rule). */
const OFTEN_PRONOUNCED_FINAL = new Set(["c", "r", "f", "l"]); // mnemonic: CaReFuL

// Final 'e' silencing removed globally; no exception list needed.

// Note: IPA sanity checks removed on request; detection will ignore IPA entirely below.

/**
 * Heuristic-only detection (no IPA). Conservative defaults with common French rules.
 * Options:
 * - liaisonPolicy:
 *   - 'ignore' (default): ignore liaison context; e.g., final -s/-x marked silent regardless of next word
 *   - 'consider': if next word starts with vowel/h muet, do NOT mark -s/-x silent here (liaison layer can still override)
 */
type HeuristicConfig = {
  liaisonPolicy?: 'ignore' | 'consider';
  enableVerbEntRule?: boolean; // if true, allow -ent heuristic for verbs
};

function detectHeuristics(
  word: string,
  nextWord?: string,
  config?: HeuristicConfig
): SilentLetterResult {
  const w = word.normalize("NFC");
  const letters = [...w];
  const mask = new Array<boolean>(letters.length).fill(false);
  const rationale: SilentLetterRationale[] = [];
  const liaisonPolicy: 'ignore' | 'consider' = config?.liaisonPolicy ?? 'ignore';

  // Letters we never grey here; later grapheme-cluster logic will handle them (e.g., nasal vowels, 'ng').
  const NEVER_SILENT_IN_THIS_LAYER = new Set(["n", "m", "g"]);

  const pushSilent = (i: number, rule: SilentRuleId, note?: string, force = false) => {
    if (i >= 0 && i < letters.length && !mask[i]) {
      const ch = letters[i].toLowerCase();
      if (!force && NEVER_SILENT_IN_THIS_LAYER.has(ch)) return; // defer to grapheme-cluster feature
      mask[i] = true;
      rationale.push({ index: i, letter: letters[i], rule, note });
    }
  };

  if (letters.length === 0) {
    return { indices: [], mask, rationale };
  }

  const last = letters.length - 1;
  const lower = w.toLowerCase();

  // 1) Final -e muet rule removed (choice of pronunciation / stylistic).

  // 2) Final plural markers -s, -x typically silent unless liaison context
  const nextStartsWithVowel =
    !!nextWord && /^[aeiouyhâàäéèêëîïôöùûüœæ]/i.test(nextWord.normalize("NFC"));
  if (letters[last].toLowerCase() === "s") {
    if (liaisonPolicy === 'consider') {
      if (!nextStartsWithVowel) pushSilent(last, "final-s-like-plural", "silent unless liaison");
    } else {
      // ignore liaison context here
      pushSilent(last, "final-s-like-plural", "liaison handled in separate feature");
    }
  }
  if (letters[last].toLowerCase() === "x") {
    if (liaisonPolicy === 'consider') {
      if (!nextStartsWithVowel) pushSilent(last, "final-x-like-plural", "silent unless liaison");
    } else {
      pushSilent(last, "final-x-like-plural", "liaison handled in separate feature");
    }
  }

  // 3) Final consonants usually silent: t, d, p (many exceptions exist)
  const lastChar = letters[last].toLowerCase();
  if (["t", "d", "p"].includes(lastChar)) {
    // If not in often-pronounced set, mark as silent by default
    if (!OFTEN_PRONOUNCED_FINAL.has(lastChar)) {
      const rule: SilentRuleId =
        lastChar === "t"
          ? "final-t-usually-silent"
          : lastChar === "d"
          ? "final-d-usually-silent"
          : "final-p-usually-silent";
      pushSilent(last, rule);
    }
  }

  // 3b) Verb ending -ent (conservative, optional):
  // Enable only when requested. Avoid singular -ient and adverb -ment endings.
  if (config?.enableVerbEntRule) {
    if (letters.length > 3 && lower.endsWith("ent")) {
      const endsIent = lower.endsWith("ient");
      const endsMent = lower.endsWith("ment");
      if (!endsIent && !endsMent) {
        const base = letters.length - 3;
        pushSilent(base, "verb-ent-silent", undefined, true); // 'e'
        pushSilent(base + 1, "verb-ent-silent", undefined, true); // 'n'
        pushSilent(base + 2, "verb-ent-silent", undefined, true); // 't'
      }
    }
  }

  // 5) h muet (never pronounced by itself)
  for (let i = 0; i < letters.length; i++) {
    if (letters[i].toLowerCase() === "h") {
      pushSilent(i, "h-muet");
    }
  }

  // 6) Silent 'u' in qu/gu: handled by grapheme-cluster feature; do nothing here.

  // 6b) Orthographic reduction: final 'l' in -eil / -eils (e.g., "conseil", "conseils")
  if (lower.endsWith("eil")) {
    pushSilent(letters.length - 1, "orthographic-reduction", "l in -eil");
  } else if (lower.endsWith("eils")) {
    if (letters.length >= 2) pushSilent(letters.length - 2, "orthographic-reduction", "l in -eils");
  }

  // Trim over-marking when final letter is CaReFuL (c/r/f/l)
  if (letters.length > 0) {
    const lc = letters[last].toLowerCase();
    if (OFTEN_PRONOUNCED_FINAL.has(lc)) {
      mask[last] = false;
      // remove any rationale associated with the last index
      for (let r = rationale.length - 1; r >= 0; r--) {
        if (rationale[r].index === last) rationale.splice(r, 1);
      }
    }
  }

  const indices = mask.reduce<number[]>((acc, m, i) => (m ? acc.concat(i) : acc), []);
  return { indices, mask, rationale };
}

/**
 * Very rough grapheme-IPA alignment.
 * Strategy:
 *  - Collapse known orthographic graphemes first to avoid double-counting
 *  - If resulting orthographic length exceeds IPA symbols significantly, mark residual letters as silent
 *  - Keep simple and conservative; this is a stopgap until a robust aligner is added
 */
// IPA-based alignment removed; future implementation can be reintroduced here.

/** Main entry */
export function detectSilentLetters(
  word: string,
  opts?: { ipa?: string | null; nextWord?: string | null; enableVerbEntRule?: boolean }
): SilentLetterResult {
  const nextWord = opts?.nextWord ?? undefined;
  return detectHeuristics(word, nextWord ?? undefined, {
    liaisonPolicy: 'ignore',
    enableVerbEntRule: opts?.enableVerbEntRule ?? false,
  });
}

// Lightweight examples for quick manual testing (remove or gate in production)
// Example usage:
//   detectSilentLetters("chat")  -> marks final 't'
//   detectSilentLetters("joie")  -> marks final 'e'
//   detectSilentLetters("chevaux", { nextWord: null }) -> marks 'x'
//   detectSilentLetters("mangent", { ipa: "mɑ̃ʒ" }) -> marks 'ent'
