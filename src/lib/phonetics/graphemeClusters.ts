/**
 * Grapheme cluster detection for French (heuristics-first, IPA-agnostic).
 *
 * Purpose
 * - Provide visual clusters for color-coding in the reader.
 * - No phonetic mapping required; we only return spans and labels.
 * - Parent/teacher can choose which cluster types to highlight via options.
 *
 * Philosophy
 * - Keep this independent from the silent-letters layer, except that
 *   UI may decide to un-grey any letters covered by clusters.
 * - Pure heuristics + small exceptions; no DB or IPA required.
 */

export type ClusterKey =
  | "il-final-after-e"      // soleil → highlight 'il' at word end when preceded by 'e'
  | "ll-in-ille"            // -ille- → highlight 'll' (e.g., fille, mille, ville, tranquille)
  | "qu"                    // always a cluster
  | "gu-before-ei"          // gu + next in {e, i, é, è, ê, ë, ï, î}
  | "gn"                    // gn cluster (ɲ in native words; exceptions are possible)
  | "ch"                    // ch cluster (usually ʃ)
  | "ph"                    // ph cluster (f)
  | "oi"                    // oi cluster (wa)
  | "au"                    // au cluster (pronounced /o/ or /ɔ/)
  | "eau"                   // eau cluster (maps to /o/)
  | "ou"                    // ou cluster (u)
  | "nasal-digraph"         // an/en/in/on/un and am/em/im/om when followed by non-vowel or word end
  | "nasal-trigraph"        // ain/ein when followed by non-vowel or word end
  ;

export interface GraphemeCluster {
  start: number;   // inclusive index in the original word
  end: number;     // exclusive index
  text: string;    // the exact substring
  key: ClusterKey; // which rule triggered
}

export interface GraphemeClusterResult {
  clusters: GraphemeCluster[];
  coverageMask: boolean[]; // true for indices covered by any cluster
}

export interface ClusterOptions {
  enabledKeys?: ClusterKey[]; // if provided, only these rule keys are emitted
}

const DEFAULT_KEYS: ClusterKey[] = [
  "il-final-after-e",
  "ll-in-ille",
  "qu",
  "gu-before-ei",
  "gn",
  "ch",
  "ph",
  "oi",
  "au",
  "eau",
  "ou",
  "nasal-digraph",
  "nasal-trigraph",
];

/** Utility: create mask from clusters */
function buildCoverageMask(len: number, clusters: GraphemeCluster[]): boolean[] {
  const mask = new Array<boolean>(len).fill(false);
  for (const c of clusters) {
    for (let i = c.start; i < c.end; i++) mask[i] = true;
  }
  return mask;
}

/**
 * Detect French grapheme clusters in a word.
 * Heuristics only. No phonetic labels or IPA needed/used.
 */
export function clusterGraphemes(word: string, opts?: ClusterOptions): GraphemeClusterResult {
  const w = word.normalize("NFC");
  const lower = w.toLowerCase();
  const enabled = new Set((opts?.enabledKeys ?? DEFAULT_KEYS));

  const clusters: GraphemeCluster[] = [];
  const occupied = new Array<boolean>(w.length).fill(false);
  const canPlace = (start: number, end: number) => {
    for (let i = start; i < end; i++) if (occupied[i]) return false;
    return true;
  };
  const mark = (start: number, end: number) => {
    for (let i = start; i < end; i++) occupied[i] = true;
  };
  const push = (start: number, end: number, key: ClusterKey) => {
    if (!enabled.has(key)) return;
    if (start < 0 || end > w.length || start >= end) return;
    if (!canPlace(start, end)) return;
    clusters.push({ start, end, text: w.slice(start, end), key });
    mark(start, end);
  };

  const L = lower.length;

  // 1) 'il-final-after-e': match ...eil$ and highlight only 'il'
  if (enabled.has("il-final-after-e")) {
    if (L >= 3 && lower.endsWith("eil")) {
      const i = L - 2; // position of 'i' in 'eil'
      push(i, i + 2, "il-final-after-e");
    }
  }

  // 2) 'll-in-ille': find occurrences of 'ille' and highlight 'll'
  //    This covers both cases where -ille- yields /j/ and the exceptions mille/ville/tranquille where it's /l/.
  if (enabled.has("ll-in-ille")) {
    let idx = 0;
    while (true) {
      const hit = lower.indexOf("ille", idx);
      if (hit === -1) break;
      // highlight only the 'll' in the middle
      push(hit + 1, hit + 3, "ll-in-ille");
      idx = hit + 1;
    }
  }

  // 3) 'qu': always a cluster
  if (enabled.has("qu")) {
    let i = 0;
    while (i < L - 1) {
      if (lower[i] === "q" && lower[i + 1] === "u") {
        push(i, i + 2, "qu");
        i += 2;
      } else {
        i += 1;
      }
    }
  }

  // 4) 'gu-before-ei': cluster 'gu' only when followed by e/i (including common diacritics)
  if (enabled.has("gu-before-ei")) {
    const vowelSet = new Set(["e", "i", "é", "è", "ê", "ë", "ï", "î"]);
    let i = 0;
    while (i < L - 2) {
      if (lower[i] === "g" && lower[i + 1] === "u" && vowelSet.has(lower[i + 2])) {
        push(i, i + 2, "gu-before-ei");
        i += 2;
      } else {
        i += 1;
      }
    }
  }

  // 5) 'gn' cluster (native French → ɲ) — highlight 'gn' pairs
  if (enabled.has("gn")) {
    let i = 0;
    while (i < L - 1) {
      if (lower[i] === "g" && lower[i + 1] === "n") {
        push(i, i + 2, "gn");
        i += 2;
      } else {
        i += 1;
      }
    }
  }

  // 6) 'ch' cluster
  if (enabled.has("ch")) {
    let i = 0;
    while (i < L - 1) {
      if (lower[i] === "c" && lower[i + 1] === "h") {
        push(i, i + 2, "ch");
        i += 2;
      } else {
        i += 1;
      }
    }
  }

  // 7) 'ph' cluster
  if (enabled.has("ph")) {
    let i = 0;
    while (i < L - 1) {
      if (lower[i] === "p" && lower[i + 1] === "h") {
        push(i, i + 2, "ph");
        i += 2;
      } else {
        i += 1;
      }
    }
  }

  // 8) 'oi' cluster
  if (enabled.has("oi")) {
    let i = 0;
    while (i < L - 1) {
      if (lower[i] === "o" && lower[i + 1] === "i") {
        push(i, i + 2, "oi");
        i += 2;
      } else {
        i += 1;
      }
    }
  }

  // 8b) 'eau' cluster — run BEFORE 'au' to ensure longest match wins
  if (enabled.has("eau")) {
    let i = 0;
    while (i < L - 2) {
      if (lower.slice(i, i + 3) === "eau") {
        push(i, i + 3, "eau");
        i += 3;
      } else {
        i += 1;
      }
    }
  }

  // 8c) 'au' cluster — processed after 'eau' so 'au' inside 'eau' won't be highlighted
  if (enabled.has("au")) {
    let i = 0;
    while (i < L - 1) {
      if (lower[i] === "a" && lower[i + 1] === "u") {
        push(i, i + 2, "au");
        i += 2;
      } else {
        i += 1;
      }
    }
  }

  // 9) 'ou' cluster
  if (enabled.has("ou")) {
    let i = 0;
    while (i < L - 1) {
      if (lower[i] === "o" && lower[i + 1] === "u") {
        push(i, i + 2, "ou");
        i += 2;
      } else {
        i += 1;
      }
    }
  }

  // 10) Nasal groups
  const isVowel = (ch: string) => /[aeiouyàâäéèêëîïôöùûüÿœæ]/i.test(ch);

  // 10a) Nasal trigraphs: 'ain', 'ein' (cluster unless followed by vowel)
  if (enabled.has("nasal-trigraph")) {
    let i = 0;
    while (i < L - 2) {
      const tri = lower.slice(i, i + 3);
      if (tri === "ain" || tri === "ein") {
        const next = lower[i + 3] ?? "";
        if (!next || !isVowel(next)) {
          push(i, i + 3, "nasal-trigraph");
          i += 3;
          continue;
        }
      }
      i += 1;
    }
  }

  // 10b) Nasal digraphs: 'an','en','in','on','un' and 'am','em','im','om'
  if (enabled.has("nasal-digraph")) {
    const pairs = new Set([
      "an", "en", "in", "on", "un",
      "am", "em", "im", "om",
    ]);
    let i = 0;
    while (i < L - 1) {
      const di = lower.slice(i, i + 2);
      if (pairs.has(di)) {
        const next = lower[i + 2] ?? "";
        if (!next || !isVowel(next)) {
          push(i, i + 2, "nasal-digraph");
          i += 2;
          continue;
        }
      }
      i += 1;
    }
  }

  // Sort clusters by start to keep output stable and easy to render
  clusters.sort((a, b) => a.start - b.start || a.end - b.end);

  // Build a simple coverage mask
  const coverageMask = buildCoverageMask(w.length, clusters);
  return { clusters, coverageMask };
}
