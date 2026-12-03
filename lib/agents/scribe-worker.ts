import type { Id } from "../../convex/_generated/dataModel";
import { sectionKeys, type NoteTemplate } from "../anthropic/notes/structured-note-draft";

export type TranscriptSegmentInput = {
  speakerRole?: "patient" | "therapist" | "unknown";
  text: string;
  confidence?: number;
};

export function transcriptConfidence(
  segments: TranscriptSegmentInput[],
): "high" | "medium" | "low" | "missing" {
  if (!segments.length) return "missing";
  const confidences = segments
    .map((segment) => segment.confidence)
    .filter((value): value is number => typeof value === "number");
  if (!confidences.length) return "medium";
  const avg =
    confidences.reduce((sum, value) => sum + value, 0) / confidences.length;
  if (avg >= 0.85) return "high";
  if (avg >= 0.65) return "medium";
  return "low";
}

export function buildSandboxDraft(args: {
  template: NoteTemplate;
  transcript: string;
}) {
  const excerpt = args.transcript.trim().slice(0, 900);
  const fields: Record<string, string> = {};
  const snippets: Record<string, string[]> = {};

  for (const key of sectionKeys(args.template)) {
    if (key === "plan") {
      fields[key] =
        "Clinician must review the transcript and confirm next steps before signing.";
    } else {
      fields[key] = excerpt
        ? `Draft from transcript excerpt: ${excerpt}`
        : "";
    }
    snippets[key] = excerpt ? [excerpt.slice(0, 280)] : [];
  }

  return { fields, snippets };
}

export function sandboxNoteSourceRef(noteId: Id<"notes">) {
  return `notes:${String(noteId)}`;
}
