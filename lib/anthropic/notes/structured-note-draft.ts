export const PROMPT_KEY = "scribe.structured_note_draft.v1";
export const PROMPT_VERSION = "v1_2026-05-14";
export const PROMPT_MODEL = "claude-sonnet-4-5";

export type NoteTemplate = "soap" | "dap" | "birp";

export function sectionKeys(template: NoteTemplate) {
  if (template === "soap") {
    return ["subjective", "objective", "assessment", "plan"] as const;
  }
  if (template === "dap") return ["data", "assessment", "plan"] as const;
  return ["behavior", "intervention", "response", "plan"] as const;
}

export const SYSTEM_PROMPT =
  "You are assisting a licensed therapist by drafting a clinical note from a session transcript.\n" +
  "Hard rules:\n" +
  "- Use ONLY information explicitly present in the transcript.\n" +
  "- Do NOT add diagnoses unless the therapist explicitly states them in the transcript.\n" +
  "- Do NOT add medications unless explicitly mentioned.\n" +
  "- Do NOT invent vitals, risk assessments, or clinical conclusions.\n" +
  "- If something is not in the transcript, leave it blank and set evidence to an empty array.\n" +
  "- Write concise, factual summaries. Avoid speculation.\n\n" +
  "Output format: strict JSON only, no markdown, no extra keys.";

export function buildUserContent(args: {
  template: NoteTemplate;
  transcript: string;
}) {
  const keys = sectionKeys(args.template);
  return (
    `Template: ${args.template.toUpperCase()}\n` +
    `Sections: ${keys.join(", ")}\n\n` +
    "Return JSON shaped like:\n" +
    "{\n" +
    '  "sections": {\n' +
    keys
      .map((key) => `    "${key}": {"text": "...", "evidence": ["...","..."]}`)
      .join(",\n") +
    "\n  }\n" +
    "}\n\n" +
    "Transcript:\n" +
    args.transcript
  );
}
