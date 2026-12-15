import { recordSavings } from "./tokens";

/*
 * Caveman — token-slimming prompt compressor ("why use many token when few token do trick").
 * Rewrites reference text into terse telegraphic English that models still read perfectly:
 * drops articles, fillers and politeness, shortens stock phrases, strips markdown decoration
 * and collapses whitespace. It never touches what carries meaning for rules: numbers, units,
 * times, negations ("not", "never", "only", "until"), quoted text or Bangla lines.
 * Applied to retrieved context and the cached knowledge prefix, not to the user's own words.
 *
 *   PROMPT_COMPRESSION=off   disables Caveman (and Graphify) everywhere
 */

const PHRASES: [RegExp, string][] = [
  [/\bin order to\b/gi, "to"],
  [/\bas soon as possible\b/gi, "ASAP"],
  [/\bfor example\b/gi, "e.g."],
  [/\bsuch as\b/gi, "e.g."],
  [/\bthat is\b/gi, "i.e."],
  [/\bat least\b/gi, "≥"],
  [/\bat most\b|\bup to\b/gi, "≤"],
  [/\bminutes\b/gi, "min"],
  [/\bhours\b/gi, "h"],
  [/\bkilograms?\b/gi, "kg"],
  [/\binformation\b/gi, "info"],
  [/\bnotifications\b/gi, "notifs"],
  [/\bnotification\b/gi, "notif"],
  [/\bapproximately\b|\baround\b/gi, "~"],
  [/\band then\b/gi, "then"],
  [/\bis able to\b|\bare able to\b/gi, "can"],
  [/\bwhich means\b/gi, "→"],
];

/** Words that add no information for a model reading reference material. */
const DROP = new Set(
  "a an the please kindly just really very simply basically actually quite rather that's so also there".split(" "),
);
/** Never dropped, even when short. */
const KEEP = /^(no|not|never|only|until|before|after|unless|cannot|can't|don't|won't|isn't|aren't|must|all|any|none|each|one)$/i;

function compressLine(line: string) {
  if (/[ঀ-৿]/.test(line)) return line.trim(); // leave Bangla untouched
  let out = line.replace(/\*\*|__|`/g, "");
  for (const [re, rep] of PHRASES) out = out.replace(re, rep);
  // Keep quoted strings intact; compress the rest word by word.
  return out
    .split(/(“[^”]*”|"[^"]*")/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .split(/\s+/)
            .filter((w) => w && (KEEP.test(w) || !DROP.has(w.toLowerCase())))
            .join(" "),
    )
    .join("")
    .replace(/\s+([,.;:])/g, "$1")
    .trim();
}

export function compressionEnabled() {
  return process.env.PROMPT_COMPRESSION !== "off";
}

/** Caveman-compresses reference text. Returns the input unchanged when compression is off. */
export function caveman(text: string, technique = "caveman") {
  if (!compressionEnabled()) return text;
  const out = text
    .split("\n")
    .map(compressLine)
    .filter(Boolean)
    .join("\n");
  recordSavings(technique, text, out);
  return out;
}
