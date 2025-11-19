"use client";

import React, { useMemo, useState } from "react";
import { detectSilentLetters } from "../../lib/phonetics/silentLetters";
import { detectLiaison } from "../../lib/phonetics/liaison";
import { clusterGraphemes, type GraphemeCluster } from "../../lib/phonetics/graphemeClusters";

type Token = { raw: string; isWord: boolean };

function splitTokens(text: string): Token[] {
  const parts = text.split(/(\s+)/);
  return parts
    .filter((p) => p.length > 0)
    .map((p) => ({ raw: p, isWord: /\p{L}/u.test(p) }));
}

function nextWordAfter(tokens: Token[], fromIndex: number): string | undefined {
  for (let j = fromIndex + 1; j < tokens.length; j++) {
    if (tokens[j].isWord) return tokens[j].raw;
  }
  return undefined;
}

function renderWord(
  word: string,
  opts: {
    enableSilent: boolean;
    enableLiaison: boolean;
    enableClusters: boolean;
    nextWord?: string;
  }
) {
  const letters = [...word.normalize("NFC")];

  // 1) silent detection (mask)
  let silentMask = new Array<boolean>(letters.length).fill(false);
  if (opts.enableSilent) {
    const res = detectSilentLetters(word, { nextWord: opts.nextWord ?? null, enableVerbEntRule: true });
    silentMask = res.mask.slice();
  }

  // 2) liaison highlighting (optional visual cue and interaction with silentMask)
  let liaisonBadge: string | null = null;
  if (opts.enableLiaison && opts.nextWord) {
    const l = detectLiaison(word, opts.nextWord, { mode: "with-sound", enableOptional: true, inversion: /-$/.test(word) || /^-/.test(opts.nextWord) });
    if (l.active) {
      liaisonBadge = l.consonant || "•";
      // Un-grey surfaced consonant
      if (l.prevRange) {
        const [s, e] = l.prevRange;
        for (let i = s; i < e && i < silentMask.length; i++) silentMask[i] = false;
      }
    }
  }

  // 3) grapheme clusters (spans)
  let clusters: GraphemeCluster[] = [];
  if (opts.enableClusters) {
    clusters = clusterGraphemes(word).clusters;
    // Heuristic suppressions used in playgrounds
    const lower = word.toLowerCase();
    if (lower.endsWith("ent")) {
      const L = word.length;
      clusters = clusters.filter(
        (c) => !(c.key === "nasal-digraph" && c.text.toLowerCase() === "en" && c.start === L - 3 && c.end === L - 1)
      );
    }
    if (opts.enableLiaison && opts.nextWord) {
      const l = detectLiaison(word, opts.nextWord, { mode: "highlight-only", enableOptional: true });
      if (l.active && lower === "un") {
        clusters = clusters.filter((c) => c.key !== "nasal-digraph");
      }
    }
  }

  // Compose rendering: prefer cluster spans first, then overlay greying from silentMask.
  const pieces: React.ReactNode[] = [];
  let cursor = 0;
  const pushPlain = (start: number, end: number) => {
    if (end <= start) return;
    for (let i = start; i < end; i++) {
      const ch = letters[i];
      pieces.push(
        <span key={`p-${i}`} style={{ opacity: opts.enableSilent && silentMask[i] ? 0.35 : 1 }}>{ch}</span>
      );
    }
  };

  const ordered = [...clusters].sort((a, b) => a.start - b.start || a.end - b.end);
  for (const c of ordered) {
    if (c.start > cursor) pushPlain(cursor, c.start);
    const text = word.slice(c.start, c.end);
    pieces.push(
      <span
        key={`c-${c.start}-${c.end}`}
        className="cluster-highlight"
        data-cluster-key={c.key}
        title={c.key}
        style={{ opacity: opts.enableSilent ? (silentMask.slice(c.start, c.end).some(Boolean) ? 0.35 : 1) : 1 }}
      >
        {text}
      </span>
    );
    cursor = c.end;
  }
  if (cursor < letters.length) pushPlain(cursor, letters.length);

  return (
    <span className="inline-flex items-baseline gap-1">
      <span>{pieces}</span>
      {opts.enableLiaison && liaisonBadge && (
        <sup className="align-sub text-xs px-1 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-200">
          {liaisonBadge}
        </sup>
      )}
    </span>
  );
}

export default function ReaderPage() {
  const [text, setText] = useState("Les enfants jouent au soleil sur la plage avec un chien et un oiseau.");
  const [useSilent, setUseSilent] = useState(true);
  const [useLiaison, setUseLiaison] = useState(true);
  const [useClusters, setUseClusters] = useState(true);

  const tokens = useMemo(() => splitTokens(text), [text]);

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <h1 className="text-2xl font-semibold">Combined Reader</h1>
        <div className="text-sm flex gap-3">
          <a href="/silent" className="underline decoration-dotted">Silent →</a>
          <a href="/liaison" className="underline decoration-dotted">Liaison →</a>
          <a href="/graphemes" className="underline decoration-dotted">Graphemes →</a>
        </div>
      </div>

      <div className="space-y-2">
        <label htmlFor="reader-input" className="block text-sm font-medium">Paste French text</label>
        <textarea
          id="reader-input"
          className="w-full h-32 p-3 rounded-md border border-black/10 dark:border-white/15 bg-white dark:bg-black/20"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>

      <fieldset className="border rounded-md p-3 border-black/10 dark:border-white/10">
        <legend className="px-2 text-sm">Features</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={useSilent} onChange={(e) => setUseSilent(e.target.checked)} /> Silent letters
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={useLiaison} onChange={(e) => setUseLiaison(e.target.checked)} /> Liaison
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={useClusters} onChange={(e) => setUseClusters(e.target.checked)} /> Grapheme clusters
          </label>
        </div>
      </fieldset>

      <div className="rounded-md border border-black/10 dark:border-white/10 p-4 text-lg leading-8 bg-black/2 dark:bg-white/5">
        {tokens.map((t, i) => {
          if (!t.isWord) return <span key={i}>{t.raw}</span>;
          const nextW = nextWordAfter(tokens, i);
          return (
            <span key={i} className="mr-2 inline-block">
              {renderWord(t.raw, {
                enableSilent: useSilent,
                enableLiaison: useLiaison,
                enableClusters: useClusters,
                nextWord: nextW,
              })}
            </span>
          );
        })}
      </div>

      <p className="text-xs text-black/50 dark:text-white/50">Toggle features independently; turning all off returns the original text.</p>
    </div>
  );
}
