export const consentFormTypes = [
  "hipaa_acknowledgment",
  "telehealth_informed_consent",
  "release_of_information",
  "financial_responsibility",
] as const;

export type ConsentFormType = (typeof consentFormTypes)[number];

export type ConsentFormDefinition = {
  type: ConsentFormType;
  version: string;
  title: string;
  shortTitle: string;
  stateSpecific?: boolean;
  body: string[];
};

export function getConsentForms(stateOfResidence = "your state") {
  const state = stateOfResidence || "your state";

  return [
    {
      type: "hipaa_acknowledgment",
      version: "2026-05-hipaa-v1",
      title: "HIPAA Notice of Privacy Practices Acknowledgment",
      shortTitle: "HIPAA acknowledgment",
      body: [
        "I acknowledge that I have been offered access to the clinic's Notice of Privacy Practices and understand that it explains how my protected health information may be used and disclosed for treatment, payment, healthcare operations, and as otherwise permitted or required by law.",
        "I understand that I may request a copy of the Notice of Privacy Practices, ask questions about privacy practices, and exercise rights described in the notice, including access, amendment, restrictions, confidential communications, accounting of disclosures, and complaint rights.",
        "I understand that signing this acknowledgment does not waive any privacy rights and does not authorize uses or disclosures beyond those described in the notice or allowed by law.",
      ],
    },
    {
      type: "telehealth_informed_consent",
      version: `2026-05-telehealth-${state.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-v1`,
      title: `Telehealth Informed Consent (${state})`,
      shortTitle: "Telehealth consent",
      stateSpecific: true,
      body: [
        `I consent to receive behavioral health services through telehealth while I am located in ${state}. I understand that my location matters because clinician licensure, emergency response, Medicaid coverage, and telehealth rules may vary by state.`,
        "I understand that telehealth may include secure video, audio, messaging, electronic forms, and related digital tools. Potential benefits include easier access to care and fewer travel barriers. Potential risks include technology failure, privacy risks, interruptions, and clinical limitations compared with in-person care.",
        "I agree to be in a private, safe location for sessions when possible and to tell my clinician my current physical location at the start of telehealth visits when requested.",
        "I understand that telehealth is not always appropriate for every clinical situation and that the clinic may recommend in-person care, emergency services, or a higher level of care when clinically necessary.",
      ],
    },
    {
      type: "release_of_information",
      version: "2026-05-roi-v1",
      title: "Release of Information",
      shortTitle: "Release of information",
      body: [
        "I understand that the clinic may ask me to authorize sharing information with specific people or organizations, such as primary care providers, schools, case managers, payers, guardians, or other care partners.",
        "I understand that a release of information should identify what may be shared, with whom, for what purpose, and when the authorization expires or may be revoked.",
        "I understand that this general acknowledgment does not force me to authorize broad disclosure. Specific releases may be collected separately when needed for coordinated care, billing, legal, or safety reasons.",
      ],
    },
    {
      type: "financial_responsibility",
      version: "2026-05-financial-v1",
      title: "Financial Responsibility Agreement",
      shortTitle: "Financial responsibility",
      body: [
        "I understand that I am responsible for providing accurate insurance, Medicaid, contact, and billing information and for notifying the clinic if that information changes.",
        "I understand that benefits and eligibility checks are not a guarantee of payment. I may be responsible for copays, deductibles, coinsurance, non-covered services, missed appointment fees where allowed, or self-pay balances according to clinic policy and applicable law.",
        "I understand that the clinic may submit claims, communicate with payers, and use my information for payment and healthcare operations as permitted by HIPAA and other applicable rules.",
        "If I am uninsured or seeking sliding-scale services, I understand that the clinic may request additional information to determine available options.",
      ],
    },
  ] satisfies ConsentFormDefinition[];
}

export function findConsentForm(type: ConsentFormType, state?: string) {
  return getConsentForms(state).find((form) => form.type === type);
}
