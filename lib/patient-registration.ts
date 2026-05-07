import { z } from "zod";

export const usStates = [
  "AL",
  "AK",
  "AZ",
  "AR",
  "CA",
  "CO",
  "CT",
  "DE",
  "FL",
  "GA",
  "HI",
  "ID",
  "IL",
  "IN",
  "IA",
  "KS",
  "KY",
  "LA",
  "ME",
  "MD",
  "MA",
  "MI",
  "MN",
  "MS",
  "MO",
  "MT",
  "NE",
  "NV",
  "NH",
  "NJ",
  "NM",
  "NY",
  "NC",
  "ND",
  "OH",
  "OK",
  "OR",
  "PA",
  "RI",
  "SC",
  "SD",
  "TN",
  "TX",
  "UT",
  "VT",
  "VA",
  "WA",
  "WV",
  "WI",
  "WY",
  "DC",
] as const;

const phoneRegex =
  /^(\+1[\s.-]?)?(\([2-9]\d{2}\)|[2-9]\d{2})[\s.-]?[2-9]\d{2}[\s.-]?\d{4}$/;
const postalCodeRegex = /^\d{5}(-\d{4})?$/;

function isValidDateOfBirth(dateOfBirth: string) {
  const dob = new Date(`${dateOfBirth}T00:00:00`);

  if (Number.isNaN(dob.getTime()) || dob > new Date()) {
    return false;
  }

  return true;
}

export const patientRegistrationSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required.").max(80),
  lastName: z.string().trim().min(1, "Last name is required.").max(80),
  preferredName: z.string().trim().max(80).optional().or(z.literal("")),
  dateOfBirth: z
    .string()
    .min(1, "Date of birth is required.")
    .refine(isValidDateOfBirth, "Enter a valid date of birth."),
  email: z.email("Enter a real email address.").max(160),
  phone: z.string().trim().regex(phoneRegex, "Enter a valid US phone number."),
  addressLine1: z.string().trim().min(1, "Address is required.").max(140),
  addressLine2: z.string().trim().max(140).optional().or(z.literal("")),
  city: z.string().trim().min(1, "City is required.").max(100),
  stateOfResidence: z.enum(usStates, {
    error: "Choose your state of residence.",
  }),
  postalCode: z
    .string()
    .trim()
    .regex(postalCodeRegex, "Enter a valid ZIP code."),
  // Sliding scale (optional; stored separately and used only for self-pay/sliding-scale paths).
  householdSize: z.optional(z.number().int().min(1).max(12)),
  annualIncomeDollars: z.optional(z.number().int().min(0).max(5_000_000)),
  isMinor: z.optional(z.boolean()),
  guardianConsentState: z.optional(z.string().trim().max(120)),
});

export const patientRegistrationSaveSchema = z.object({
  data: patientRegistrationSchema.partial(),
  registrationStep: z.number().int().min(0).max(5),
  completed: z.boolean(),
  savedForLater: z.boolean(),
  incomeDocStorageIds: z.array(z.string()).max(5).default([]),
});

export type PatientRegistration = z.infer<typeof patientRegistrationSchema>;
export type PatientRegistrationDraft = Partial<PatientRegistration>;

export function emptyPatientRegistration(): PatientRegistrationDraft {
  return {
    stateOfResidence: undefined,
    firstName: "",
    lastName: "",
    preferredName: "",
    dateOfBirth: "",
    email: "",
    phone: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    postalCode: "",
    householdSize: undefined,
    annualIncomeDollars: undefined,
  };
}
