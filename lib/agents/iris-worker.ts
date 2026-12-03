import type { Id } from "../../convex/_generated/dataModel";

export type IntakeChannel = "voice" | "sms" | "web" | "staff";
export type IntakeRiskLevel = "green" | "yellow" | "red";

export type StartIntakeSessionInput = {
  leadId?: Id<"leads">;
  patientId?: Id<"patients">;
  channel: IntakeChannel;
};

export type SubmitIntakeStepInput = {
  sessionId: Id<"intakeSessions">;
  stepKey: string;
  answerJson: string;
  callerClerkUserId?: string;
};

export type CompleteIntakeSessionInput = {
  sessionId: Id<"intakeSessions">;
};

export function intakeRiskFromText(text: string): {
  riskLevel: IntakeRiskLevel;
  riskSignals: string[];
} {
  const normalized = text.toLowerCase();
  const redTerms = ["suicide", "kill myself", "end my life", "overdose"];
  const red = redTerms.filter((term) => normalized.includes(term));
  if (red.length) return { riskLevel: "red", riskSignals: red };

  const yellowTerms = ["self harm", "unsafe", "crisis", "hopeless"];
  const yellow = yellowTerms.filter((term) => normalized.includes(term));
  if (yellow.length) return { riskLevel: "yellow", riskSignals: yellow };

  return { riskLevel: "green", riskSignals: [] };
}
