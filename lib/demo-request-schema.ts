import { z } from "zod";

export const demoRequestSchema = z.object({
  clinicName: z
    .string()
    .trim()
    .min(2, "Clinic name is required.")
    .max(120, "Clinic name is too long."),
  contactName: z
    .string()
    .trim()
    .min(2, "Contact name is required.")
    .max(120, "Contact name is too long."),
  email: z.string().trim().email("Enter a valid email address."),
  phone: z
    .string()
    .trim()
    .min(7, "Enter a phone number.")
    .max(30, "Phone number is too long."),
  numberOfTherapists: z.coerce
    .number()
    .int("Use a whole number.")
    .min(1, "Enter at least 1 therapist.")
    .max(10000, "That number looks too high."),
  currentEhr: z
    .string()
    .trim()
    .min(2, "Current EHR is required.")
    .max(120, "Current EHR is too long."),
  biggestPainPoint: z
    .string()
    .trim()
    .min(10, "Share a little more detail.")
    .max(1000, "Please keep this under 1000 characters."),
  website: z.string().optional(),
});

export type DemoRequestFormValues = z.infer<typeof demoRequestSchema>;
export type DemoRequestFormInput = z.input<typeof demoRequestSchema>;
