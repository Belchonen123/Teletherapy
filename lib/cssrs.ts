import { z } from "zod";

export const cssrsQuestions = [
  {
    id: "wishDead",
    title: "Wishing you could go to sleep and not wake up",
    prompt:
      "In the past month, have you wished you were dead or wished you could go to sleep and not wake up?",
    highRisk: false,
  },
  {
    id: "activeIdeation",
    title: "Thoughts of killing yourself",
    prompt:
      "In the past month, have you had any actual thoughts about killing yourself?",
    highRisk: true,
  },
  {
    id: "method",
    title: "Thinking about how",
    prompt:
      "Have you thought about how you might kill yourself, even if you did not intend to act on those thoughts?",
    highRisk: false,
    requires: "activeIdeation",
  },
  {
    id: "intent",
    title: "Intent to act",
    prompt:
      "Have you had any intention of acting on thoughts of killing yourself?",
    highRisk: true,
    requires: "activeIdeation",
  },
  {
    id: "plan",
    title: "Plan and intent",
    prompt:
      "Have you started to work out, or worked out, the details of how you would kill yourself, and did you intend to carry out that plan?",
    highRisk: true,
    requires: "activeIdeation",
  },
  {
    id: "recentBehavior",
    title: "Recent attempt or preparation",
    prompt:
      "In the past 3 months, have you done anything, started to do anything, or prepared to do anything to end your life?",
    highRisk: true,
  },
] as const;

export type CssrsQuestionId = (typeof cssrsQuestions)[number]["id"];
export type CssrsRiskLevel = "low" | "high" | "imminent";

export const cssrsResponseSchema = z.object({
  questionId: z.enum(cssrsQuestions.map((question) => question.id)),
  answer: z.boolean(),
});

export const cssrsSubmitSchema = z.object({
  responses: z.array(cssrsResponseSchema).min(1).max(cssrsQuestions.length),
  durationMs: z
    .number()
    .int()
    .min(0)
    .max(60 * 60 * 1000)
    .optional(),
  patientAcknowledgedResources: z.boolean().optional(),
});

export function toScreeningResponses(
  responses: Array<{ questionId: CssrsQuestionId; answer: boolean }>,
) {
  return responses.map((response) => ({
    questionId: response.questionId,
    score: response.answer ? 1 : 0,
  }));
}

export function getCssrsOutcome(
  responses: Array<{ questionId: CssrsQuestionId; answer: boolean }>,
) {
  const yes = new Set(
    responses
      .filter((response) => response.answer)
      .map((response) => response.questionId),
  );
  const highRiskQuestionIds = [
    "activeIdeation",
    "intent",
    "plan",
    "recentBehavior",
  ];
  const highRiskReasons = highRiskQuestionIds.filter((id) =>
    yes.has(id as CssrsQuestionId),
  );
  const imminent = yes.has("plan") || yes.has("recentBehavior");
  const highRisk = highRiskReasons.length > 0;
  const passiveOnly = yes.has("wishDead") && !highRisk;

  if (imminent) {
    return {
      riskLevel: "imminent" as const,
      highRisk: true,
      score: 3,
      label: "immediate safety concern",
      interpretation:
        "Your responses show an immediate safety concern. Stay on this page, use the crisis resources here, and wait for clinical follow-up.",
      highRiskReasons,
    };
  }

  if (highRisk) {
    return {
      riskLevel: "high" as const,
      highRisk: true,
      score: 2,
      label: "high safety concern",
      interpretation:
        "Your responses show a high safety concern. Your clinical team has been alerted so they can respond quickly.",
      highRiskReasons,
    };
  }

  if (passiveOnly) {
    return {
      riskLevel: "low" as const,
      highRisk: false,
      score: 1,
      label: "passive thoughts reported",
      interpretation:
        "You shared passive thoughts about death or not waking up. Your care team can review this with you and help you plan support.",
      highRiskReasons,
    };
  }

  return {
    riskLevel: "low" as const,
    highRisk: false,
    score: 0,
    label: "no current suicidal ideation reported",
    interpretation:
      "Your responses do not indicate current suicidal ideation on this screener. Your care team can still review this with you.",
    highRiskReasons,
  };
}

export function nextCssrsQuestionIndex(
  currentIndex: number,
  responses: Record<string, boolean>,
) {
  const currentQuestion = cssrsQuestions[currentIndex];

  if (
    currentQuestion.id === "activeIdeation" &&
    responses.activeIdeation === false
  ) {
    return cssrsQuestions.findIndex(
      (question) => question.id === "recentBehavior",
    );
  }

  for (
    let index = currentIndex + 1;
    index < cssrsQuestions.length;
    index += 1
  ) {
    const candidate = cssrsQuestions[index];

    const requires = "requires" in candidate ? candidate.requires : undefined;

    if (!requires || responses[requires] === true) {
      return index;
    }
  }

  return -1;
}
