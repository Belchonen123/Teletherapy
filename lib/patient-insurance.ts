import { z } from "zod";

export const coverageStatuses = [
  "insured",
  "self_pay",
  "sliding_scale",
  "no_insurance",
] as const;

export const insuranceCardSchema = z.object({
  coverageOrder: z.enum(["primary", "secondary"]),
  memberId: z.string().trim().max(120).optional().or(z.literal("")),
  groupNumber: z.string().trim().max(120).optional().or(z.literal("")),
  planName: z.string().trim().max(160).optional().or(z.literal("")),
  payer: z.string().trim().max(160).optional().or(z.literal("")),
  frontStorageId: z.string().optional(),
  backStorageId: z.string().optional(),
  ocrTextPreview: z.string().max(1200).optional(),
});

export const patientInsuranceSaveSchema = z.object({
  coverageStatus: z.enum(coverageStatuses),
  confirmed: z.boolean(),
  cards: z.array(insuranceCardSchema).max(2),
});

export type CoverageStatus = (typeof coverageStatuses)[number];
export type InsuranceCardDraft = z.infer<typeof insuranceCardSchema> & {
  frontPreviewUrl?: string;
  backPreviewUrl?: string;
  frontUploading?: boolean;
  backUploading?: boolean;
  frontError?: string;
  backError?: string;
};

export type PatientInsuranceDraft = {
  coverageStatus: CoverageStatus;
  includeSecondary: boolean;
  cards: InsuranceCardDraft[];
};

export function defaultInsuranceDraft(): PatientInsuranceDraft {
  return {
    coverageStatus: "insured",
    includeSecondary: false,
    cards: [
      {
        coverageOrder: "primary",
        memberId: "",
        groupNumber: "",
        planName: "",
        payer: "",
      },
    ],
  };
}
