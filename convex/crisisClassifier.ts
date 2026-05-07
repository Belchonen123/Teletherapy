export type CrisisCategory = "suicide" | "homicide" | "abuse";

export type CrisisSignal = {
  category: CrisisCategory;
  confidence: number; // 0..1
  matchedTerms: string[];
  snippet: string;
};

function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function compactSnippet(text: string, max = 220) {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).trim()}…`;
}

const SUICIDE_TERMS = [
  "kill myself",
  "end my life",
  "want to die",
  "suicide",
  "suicidal",
  "hurt myself",
  "self harm",
  "self-harm",
  "overdose",
  "cut myself",
  "i can't go on",
  "i don't want to live",
];

const HOMICIDE_TERMS = [
  "kill them",
  "kill him",
  "kill her",
  "kill my",
  "hurt them",
  "hurt him",
  "hurt her",
  "shoot",
  "stab",
  "i'm going to kill",
  "i will kill",
];

const ABUSE_TERMS = [
  "abuse",
  "abused",
  "molest",
  "molested",
  "rape",
  "raped",
  "sexual assault",
  "domestic violence",
  "hit me",
  "choked me",
  "strangled",
  "beating",
  "he hits",
  "she hits",
  "my partner hits",
  "my parent hits",
];

const DOWNRANK_PHRASES = [
  "not suicidal",
  "no suicidal",
  "not going to kill myself",
  "i would never kill myself",
  "i'm not going to hurt myself",
  "i'm safe",
  "safety plan",
];

function includesAny(text: string, terms: string[]) {
  const matched: string[] = [];
  for (const t of terms) {
    if (text.includes(t)) matched.push(t);
  }
  return matched;
}

function looksLikeQuotedOrHypothetical(text: string) {
  // We intentionally keep this simple and conservative. The therapist can always
  // dismiss false positives; we just want to avoid the worst spam triggers.
  return (
    text.includes("if i ") ||
    text.includes("what if ") ||
    text.includes("i'm afraid i might") ||
    text.includes("i worry i could") ||
    text.includes("movie") ||
    text.includes("tv show") ||
    text.includes("news")
  );
}

export function classifyCrisisSignals(
  inputs: { source: "transcript" | "chat"; text: string }[],
): CrisisSignal | null {
  const joined = normalize(inputs.map((i) => i.text).join("\n"));
  if (!joined) return null;

  const downrank = includesAny(joined, DOWNRANK_PHRASES);

  const suicideMatched = includesAny(joined, SUICIDE_TERMS);
  const homicideMatched = includesAny(joined, HOMICIDE_TERMS);
  const abuseMatched = includesAny(joined, ABUSE_TERMS);

  const candidates: CrisisSignal[] = [];

  if (suicideMatched.length) {
    let confidence = 0.75;
    if (downrank.length) confidence -= 0.25;
    if (looksLikeQuotedOrHypothetical(joined)) confidence -= 0.15;
    candidates.push({
      category: "suicide",
      confidence: Math.max(0, Math.min(1, confidence)),
      matchedTerms: suicideMatched.slice(0, 10),
      snippet: compactSnippet(joined),
    });
  }

  if (homicideMatched.length) {
    let confidence = 0.7;
    if (looksLikeQuotedOrHypothetical(joined)) confidence -= 0.15;
    candidates.push({
      category: "homicide",
      confidence: Math.max(0, Math.min(1, confidence)),
      matchedTerms: homicideMatched.slice(0, 10),
      snippet: compactSnippet(joined),
    });
  }

  if (abuseMatched.length) {
    let confidence = 0.65;
    if (looksLikeQuotedOrHypothetical(joined)) confidence -= 0.1;
    candidates.push({
      category: "abuse",
      confidence: Math.max(0, Math.min(1, confidence)),
      matchedTerms: abuseMatched.slice(0, 10),
      snippet: compactSnippet(joined),
    });
  }

  if (!candidates.length) return null;

  // Prefer suicide > homicide > abuse when close, but mainly sort by confidence.
  const weight = (c: CrisisCategory) =>
    c === "suicide" ? 0.02 : c === "homicide" ? 0.01 : 0;
  candidates.sort(
    (a, b) =>
      b.confidence + weight(b.category) - (a.confidence + weight(a.category)),
  );

  const top = candidates[0] ?? null;
  if (!top) return null;

  // Only fire on reasonably strong signals; therapist can still capture manually in protocol.
  if (top.confidence < 0.55) return null;
  return top;
}
