import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

export const runtime = "nodejs";

const schema = z.object({
  title: z.string().min(1).max(200),
  responses: z
    .array(z.object({ fieldId: z.string(), value: z.string() }))
    .default([]),
});

function baaConfirmed() {
  return (
    (process.env.ANTHROPIC_BAA_CONFIRMED ?? "false").toLowerCase() === "true"
  );
}

async function callClaude(prompt: string) {
  const key = process.env.ANTHROPIC_API_KEY;
  const model = process.env.ANTHROPIC_NOTES_MODEL ?? "claude-3-5-sonnet-latest";
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set.");
  if (!baaConfirmed()) throw new Error("Anthropic BAA not confirmed.");

  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 120,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!resp.ok) throw new Error(`Anthropic request failed (${resp.status}).`);
  const body = (await resp.json()) as { content?: Array<{ text?: string }> };
  const content = body.content?.[0]?.text;
  if (typeof content !== "string")
    throw new Error("Anthropic response missing text.");
  return content.trim();
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  const joined = parsed.data.responses
    .filter((r) => r.value.trim())
    .map((r) => `${r.fieldId}: ${r.value.trim().slice(0, 500)}`)
    .join("\n");

  const prompt = [
    "You are writing a single warm, reflective journaling prompt for a therapy patient.",
    "Do not diagnose. Do not mention HIPAA. Avoid sounding clinical.",
    "Return ONLY one question, one sentence, under 20 words.",
    "",
    `Homework: ${parsed.data.title}`,
    "Patient's entries:",
    joined || "(no entries yet)",
  ].join("\n");

  try {
    const text = await callClaude(prompt);
    return Response.json({ ok: true, prompt: text });
  } catch {
    // Fallback: deterministic prompt.
    return Response.json({
      ok: true,
      prompt:
        "What did you notice about yourself while doing this homework, and what felt most important?",
    });
  }
}
