# PHI Vendor Inventory

This inventory tracks every known vendor that may touch PHI or operational data
close enough to PHI to require explicit review. BAA status is intentionally
conservative: unless the signed agreement and covered-product scope are archived,
the vendor is not approved for PHI.

## Known Vendors

| Vendor            | Planned use                                                                             | Expected PHI exposure                                                                      | BAA status                                                                      | Required action before PHI                                                                                             | Environment variables                                                                                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Convex            | Database, real-time layer, functions, file metadata/storage                             | Patient records, appointments, sessions, notes, audit logs, file metadata, files if stored | Required; not archived in repo                                                  | Confirm HIPAA-eligible account status, execute BAA, enable production backups, test restore                            | `CONVEX_DEPLOY_KEY`, `CONVEX_PROD_DEPLOY_KEY`, `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL`                                                                        |
| Clerk             | Authentication, identity, MFA, account recovery, webhooks                               | User identity, email, phone, role linkage, auth events                                     | Required if identity data is PHI or tied to care delivery; not archived in repo | Confirm Clerk BAA availability and covered products, enforce MFA for staff, configure webhook retention                | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`                                                                                       |
| Daily.co          | Video visits, telehealth rooms, recordings, text chat, possible clinical notes workflow | Session participation, audio/video in transit, chat, recordings if enabled                 | Required; not archived in repo                                                  | Enable Healthcare add-on, execute BAA, use HIPAA mode restrictions, avoid Daily cloud recording storage unless covered | `DAILY_API_KEY`, `DAILY_BAA_CONFIRMED`                                                                                                                                        |
| Twilio            | SMS, phone, reminders, possible voice workflows                                         | Contact info, appointment reminders, message/call content                                  | Required; not archived in repo                                                  | Use only HIPAA-eligible Twilio services, execute BAA, avoid PHI in message bodies unless approved                      | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`, `TWILIO_PHONE_NUMBER`, `TWILIO_BAA_CONFIRMED`                                                      |
| AssemblyAI        | Medical transcription, session recordings, speech-to-text                               | Audio recordings, transcripts, clinical terms                                              | Required; not archived in repo                                                  | Execute BAA, confirm retention/deletion settings, use medical mode where appropriate                                   | `ASSEMBLYAI_API_KEY`, `ASSEMBLYAI_BAA_CONFIRMED`                                                                                                                              |
| Anthropic         | AI-assisted notes, summaries, admin automation                                          | Prompt content, notes, transcripts, clinical summaries if enabled                          | Required; not archived in repo                                                  | Execute BAA for HIPAA-eligible API usage, confirm zero-retention/covered configuration, prohibit unsupported features  | `ANTHROPIC_API_KEY`, `ANTHROPIC_BAA_CONFIRMED`                                                                                                                                |
| OpenAI            | Existing placeholder for possible AI workflows                                          | No PHI permitted unless a covered agreement and approved configuration are in place        | Not approved for PHI in this repo                                               | Prefer Anthropic per current AI plan; remove the key or complete vendor review before any PHI use                      | `OPENAI_API_KEY`, `OPENAI_BAA_CONFIRMED`                                                                                                                                      |
| Stripe            | Payments, billing, invoices, subscription/payment workflows                             | Payer identity, payment metadata, possible invoice descriptions                            | Required if PHI is included; not archived in repo                               | Keep PHI out of payment descriptions where possible, confirm BAA/DPA and covered services before PHI                   | `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_BAA_CONFIRMED`                                                                    |
| Resend            | Transactional email for demos, operational notifications                                | Demo request contact data; should not receive patient PHI by default                       | Not approved for PHI until BAA confirmed                                        | Keep PHI out of email subject/body, execute BAA or replace with HIPAA-covered email vendor before patient emails       | `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `RESEND_BAA_CONFIRMED`                                                                                                             |
| Clearinghouse TBD | Claims, eligibility, ERA/EOB, Medicaid billing                                          | Patient demographics, payer IDs, diagnosis/procedure codes, claims data                    | Required; vendor not selected                                                   | Select clearinghouse, execute BAA, validate EDI/security controls, document payer requirements                         | `CLEARINGHOUSE_VENDOR_NAME`, `CLEARINGHOUSE_API_KEY`, `CLEARINGHOUSE_CLIENT_ID`, `CLEARINGHOUSE_CLIENT_SECRET`, `CLEARINGHOUSE_WEBHOOK_SECRET`, `CLEARINGHOUSE_BAA_CONFIRMED` |
| PostHog           | Funnel analytics and product events                                                     | No PHI permitted                                                                           | Must be configured as no-PHI only unless BAA/covered mode is confirmed          | Scrub event properties, disable session recording on PHI pages, do not send user-entered clinical text                 | `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`, `POSTHOG_PROJECT_ID`, `POSTHOG_PHI_DISABLED`                                                                           |
| Sentry            | Error monitoring                                                                        | No PHI permitted                                                                           | Must be configured as no-PHI only unless BAA/covered mode is confirmed          | Scrub request bodies, headers, query params, user text, breadcrumbs, and screenshots                                   | `SENTRY_AUTH_TOKEN`, `SENTRY_PHI_DISABLED`                                                                                                                                    |

## Vendor Evidence Links

- Convex security states that businesses subject to HIPAA may process PHI on
  Convex after signing Convex's BAA:
  <https://www.convex.dev/security>
- Convex backup and restore is configured from the dashboard; periodic backups
  can include file storage:
  <https://docs.convex.dev/database/backup-restore>
- Daily HIPAA mode requires the Healthcare add-on and includes BAA support:
  <https://docs.daily.co/guides/privacy-and-security/hipaa>
- Twilio requires a BAA for HIPAA workflows and only covered eligible services
  should be used:
  <https://www.twilio.com/en-us/hipaa>
- AssemblyAI documents BAA availability for customers processing PHI:
  <https://www.assemblyai.com/docs/streaming/medical-mode>
- Anthropic may provide a BAA for HIPAA-eligible commercial services, subject to
  review and configuration limits:
  <https://support.anthropic.com/en/articles/8114513-business-associate-agreements-baa-for-commercial-customers>
- Stripe security documentation covers access controls, audit logs, TLS, and PCI
  posture; PHI use still requires legal/vendor review:
  <https://docs.stripe.com/security/stripe>
- Resend security documentation covers encryption, SOC 2, and backup posture;
  PHI use still requires BAA confirmation:
  <https://resend.com/security>
- HHS states cloud service providers handling ePHI require a HIPAA-compliant BAA:
  <https://www.hhs.gov/hipaa/for-professionals/faq/2075/may-a-hipaa-covered-entity-or-business-associate-use-cloud-service-to-store-or-process-ephi/index.html>

## Operating Rule

No vendor may receive PHI until its BAA status, covered product scope,
subprocessors, retention, deletion, audit logging, encryption, incident notice,
and access controls are reviewed and documented.
