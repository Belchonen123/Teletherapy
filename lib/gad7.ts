import { z } from "zod";

export const gad7AnswerChoices = [
  { value: 0, label: "Not at all" },
  { value: 1, label: "Several days" },
  { value: 2, label: "More than half the days" },
  { value: 3, label: "Nearly every day" },
] as const;

export const gad7Questions = [
  {
    id: "nervous",
    prompt: "Feeling nervous, anxious, or on edge",
  },
  {
    id: "worryControl",
    prompt: "Not being able to stop or control worrying",
  },
  {
    id: "worryManyThings",
    prompt: "Worrying too much about different things",
  },
  {
    id: "relaxing",
    prompt: "Trouble relaxing",
  },
  {
    id: "restless",
    prompt: "Being so restless that it is hard to sit still",
  },
  {
    id: "irritable",
    prompt: "Becoming easily annoyed or irritable",
  },
  {
    id: "afraid",
    prompt: "Feeling afraid as if something awful might happen",
  },
] as const;

export type Gad7QuestionId = (typeof gad7Questions)[number]["id"];
export type Gad7Severity = "minimal" | "mild" | "moderate" | "severe";

export const gad7ResponsesSchema = z
  .array(
    z.object({
      questionId: z.enum(gad7Questions.map((question) => question.id)),
      score: z.number().int().min(0).max(3),
    }),
  )
  .length(7);

export const gad7SubmitSchema = z.object({
  responses: gad7ResponsesSchema,
  durationMs: z
    .number()
    .int()
    .min(0)
    .max(60 * 60 * 1000)
    .optional(),
  assignmentId: z.string().optional(),
});

export function scoreGad7(
  responses: Array<{ questionId: Gad7QuestionId; score: number }>,
) {
  return responses.reduce((total, response) => total + response.score, 0);
}

export function getGad7Interpretation(score: number) {
  if (score >= 15) {
    return {
      severity: "severe" as const,
      label: "severe anxiety symptoms",
      priority: "high" as const,
      text: "Your responses suggest severe anxiety symptoms. Your care team should review this soon and talk with you about support options.",
    };
  }

  if (score >= 10) {
    return {
      severity: "moderate" as const,
      label: "moderate anxiety symptoms",
      priority: "elevated" as const,
      text: "Your responses suggest moderate anxiety symptoms. This gives your care team a clearer picture of what the last two weeks have felt like.",
    };
  }

  if (score >= 5) {
    return {
      severity: "mild" as const,
      label: "mild anxiety symptoms",
      priority: "routine" as const,
      text: "Your responses suggest mild anxiety symptoms. Your care team can use this as a baseline and compare it with future check-ins.",
    };
  }

  return {
    severity: "minimal" as const,
    label: "minimal anxiety symptoms",
    priority: "routine" as const,
    text: "Your responses suggest minimal anxiety symptoms right now. Your care team can track this over time.",
  };
}
