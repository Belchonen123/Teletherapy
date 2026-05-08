import { z } from "zod";

export const phq9AnswerChoices = [
  { value: 0, label: "Not at all" },
  { value: 1, label: "Several days" },
  { value: 2, label: "More than half the days" },
  { value: 3, label: "Nearly every day" },
] as const;

export const phq9Questions = [
  {
    id: "interest",
    prompt: "Little interest or pleasure in doing things",
  },
  {
    id: "down",
    prompt: "Feeling down, depressed, or hopeless",
  },
  {
    id: "sleep",
    prompt: "Trouble falling or staying asleep, or sleeping too much",
  },
  {
    id: "energy",
    prompt: "Feeling tired or having little energy",
  },
  {
    id: "appetite",
    prompt: "Poor appetite or overeating",
  },
  {
    id: "selfWorth",
    prompt:
      "Feeling bad about yourself, or that you are a failure or have let yourself or your family down",
  },
  {
    id: "concentration",
    prompt:
      "Trouble concentrating on things, such as reading or watching television",
  },
  {
    id: "movement",
    prompt:
      "Moving or speaking so slowly that other people could have noticed, or being so fidgety or restless that you have moved around a lot more than usual",
  },
  {
    id: "selfHarm",
    prompt:
      "Thoughts that you would be better off dead, or of hurting yourself in some way",
  },
] as const;

export type Phq9QuestionId = (typeof phq9Questions)[number]["id"];
export type Phq9Severity =
  | "minimal"
  | "mild"
  | "moderate"
  | "moderately_severe"
  | "severe";

export const phq9ResponsesSchema = z
  .array(
    z.object({
      questionId: z.enum(phq9Questions.map((question) => question.id)),
      score: z.number().int().min(0).max(3),
    }),
  )
  .min(1)
  .max(9);

export const phq9SubmitSchema = z.object({
  responses: phq9ResponsesSchema.length(9),
  assignmentId: z.string().optional(),
});

export const phq9AlertSchema = z.object({
  responses: phq9ResponsesSchema,
  assignmentId: z.string().optional(),
});

export function scorePhq9(
  responses: Array<{ questionId: Phq9QuestionId; score: number }>,
) {
  return responses.reduce((total, response) => total + response.score, 0);
}

export function getPhq9Interpretation(score: number) {
  if (score >= 20) {
    return {
      severity: "severe" as const,
      label: "severe symptoms",
      priority: "urgent" as const,
      text: "Your responses suggest severe symptoms. A clinician should review this quickly and talk with you about support options.",
    };
  }

  if (score >= 15) {
    return {
      severity: "moderately_severe" as const,
      label: "moderately severe symptoms",
      priority: "high" as const,
      text: "Your responses suggest moderately severe symptoms. Your care team should prioritize follow-up and support.",
    };
  }

  if (score >= 10) {
    return {
      severity: "moderate" as const,
      label: "moderate symptoms",
      priority: "routine" as const,
      text: "Your responses suggest moderate symptoms. This is useful information for your care team to review with you.",
    };
  }

  if (score >= 5) {
    return {
      severity: "mild" as const,
      label: "mild symptoms",
      priority: "routine" as const,
      text: "Your responses suggest mild symptoms. Your care team can use this to understand what the last two weeks have felt like.",
    };
  }

  return {
    severity: "minimal" as const,
    label: "minimal symptoms",
    priority: "routine" as const,
    text: "Your responses suggest minimal symptoms right now. Your care team can compare this with future check-ins over time.",
  };
}

export function getQuestionNineScore(
  responses: Array<{ questionId: Phq9QuestionId; score: number }>,
) {
  return (
    responses.find((response) => response.questionId === "selfHarm")?.score ?? 0
  );
}
