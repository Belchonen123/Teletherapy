# Data Retention Policy

This placeholder policy must be reviewed by counsel and clinic compliance owners
before production use. Retention requirements for therapy records can vary by
state, payer, Medicaid program, professional licensing rule, and customer
contract.

## Default Principle

Keep PHI only as long as needed for care delivery, billing, audit, legal, and
contractual obligations. When retention is no longer required, delete or
de-identify data through a documented workflow.

## Draft Retention Matrix

| Data class         | Examples                                            | Draft retention                                                  | Notes                                                              |
| ------------------ | --------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------ |
| Patient profile    | Name, DOB, contact info, Medicaid identifiers       | TBD by legal and customer contract                               | Must support patient access/export and correction workflows.       |
| Appointments       | Scheduled visits, attendance, cancellations         | TBD                                                              | Needed for clinical history, billing, and audit.                   |
| Session notes      | Progress notes, AI-assisted drafts, finalized notes | TBD                                                              | Final notes may have stricter clinical record retention.           |
| Session recordings | Audio/video recordings, raw tracks                  | Default off; retain only with explicit clinic policy and consent | Prefer not to record unless clinically and contractually required. |
| Signed consents    | Consent forms, releases, privacy acknowledgements   | TBD                                                              | Retain with patient record and audit history.                      |
| Insurance cards    | Uploaded insurance or Medicaid cards                | TBD                                                              | Delete when no longer necessary or after replacement if allowed.   |
| Billing records    | Claims, eligibility checks, remittance records      | TBD                                                              | Coordinate with clearinghouse, Stripe, and payer requirements.     |
| Audit logs         | Access logs, role changes, admin actions            | TBD                                                              | Protect from ordinary user deletion.                               |
| Demo requests      | Clinic lead data, sales contact info                | 24 months draft                                                  | Should not contain patient PHI.                                    |

## Deletion And Legal Hold

- Deletion workflows must check active legal holds, payer audits, clinical
  retention requirements, and customer contracts.
- Legal holds override ordinary deletion schedules.
- Deletion requests must be logged with requester, approver, scope, and date.
- Backups may retain deleted data until backup expiration; disclose this in
  policy and contracts.

## Open Decisions

- State-by-state minimum retention periods for therapy records.
- Medicaid payer retention and audit requirements.
- Whether session recordings are permitted at all.
- Patient export format and verification process.
- De-identification standard for analytics and product research.
