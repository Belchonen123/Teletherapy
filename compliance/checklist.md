# HIPAA Readiness Checklist

This checklist gates any production use of Teletherapy with protected health
information (PHI). Do not store, transmit, log, analyze, email, transcribe,
record, or bill against real PHI until every launch-blocking item is complete
and evidence is archived.

## Launch Blockers

- [ ] Name an internal Security Officer and Privacy Officer.
- [ ] Complete a HIPAA Security Rule risk analysis covering the application,
      Convex, Clerk, Daily.co, Twilio, AssemblyAI, Anthropic, Stripe, Resend,
      analytics, monitoring, and the future clearinghouse.
- [ ] Execute and archive BAAs for every vendor that creates, receives,
      maintains, or transmits PHI.
- [ ] Confirm Convex HIPAA-eligible account status and signed BAA before PHI is
      stored in the production deployment.
- [ ] Confirm Daily Healthcare add-on and signed BAA before any patient video
      sessions, chat, recordings, or clinical notes use Daily.
- [ ] Disable PHI capture in analytics, error monitoring, logs, demos, and
      support tooling.
- [ ] Complete a legal review of the Data Processing Agreement template and all
      vendor DPAs/BAAs.

## BAAs And Vendor Governance

- [ ] Maintain the vendor inventory in `compliance/vendors.md`.
- [ ] Record BAA owner, execution date, renewal date, covered products, and
      excluded products for each vendor.
- [ ] Confirm subprocessors for every vendor before go-live.
- [ ] Require procurement/compliance approval before adding any new vendor that
      may touch PHI.
- [ ] Document minimum-necessary data flows for AI, billing, communications,
      email, video, file storage, and clearinghouse integrations.

## Encryption

- [ ] Require TLS for every browser, API, webhook, and server-to-server request.
- [ ] Confirm vendor encryption-at-rest controls and archive security evidence.
- [ ] Store all secrets only in local/deployment secret stores, never in Git.
- [ ] Rotate API keys after employee offboarding, suspected exposure, vendor
      change, or at least annually.
- [ ] Define encryption expectations for exported files and downloaded backups.

## Access Controls

- [ ] Enforce Clerk authentication for all patient, therapist, supervisor, and
      admin workflows.
- [ ] Enforce role checks server-side for every Convex function that reads or
      mutates patient, appointment, session, note, file, or billing data.
- [ ] Require MFA for therapist, supervisor, and admin roles.
- [ ] Use least-privilege vendor dashboard permissions.
- [ ] Review production access at least quarterly.
- [ ] Disable development role switching outside local development.

## Audit Logs

- [ ] Record role changes, user lifecycle events, patient record access,
      appointment changes, note changes, file uploads/downloads, billing events,
      webhook failures, and admin exports.
- [ ] Protect audit logs from user deletion or ordinary application edits.
- [ ] Keep PHI out of audit log messages unless legally and operationally
      required.
- [ ] Review audit log coverage during each release touching PHI workflows.

## Breach Response

- [ ] Adopt the breach response runbook in `compliance/breach-response.md`.
- [ ] Define incident severity levels and escalation contacts.
- [ ] Define notification decision owners for patients, clinics, HHS/OCR,
      state regulators, and vendors.
- [ ] Run a tabletop incident exercise before production PHI.
- [ ] Record evidence preservation steps for logs, backups, vendor exports, and
      access reviews.

## Retention And Deletion

- [ ] Adopt the retention policy in `compliance/retention-policy.md`.
- [ ] Confirm therapy record retention rules by state, payer, contract, and
      Medicaid program before finalizing deletion schedules.
- [ ] Define deletion, legal hold, export, and patient access workflows.
- [ ] Define retention for notes, appointments, recordings, consents, insurance
      cards, billing records, audit logs, and demo requests.
- [ ] Review retention settings with counsel before go-live.

## Backups And Recovery

- [ ] Enable Convex automatic backups for production from the Convex dashboard.
- [ ] Include Convex file storage in backups when PHI-bearing files are stored.
- [ ] Document the configured schedule, retention, and owner in
      `compliance/backups-and-recovery.md`.
- [ ] Complete a restore test before production PHI.
- [ ] Maintain target RPO of 24 hours or better until point-in-time recovery is
      contractually confirmed.
- [ ] Maintain target RTO of 4 business hours for critical production restore
      decisions.
- [ ] Review whether a stricter RPO/RTO is required by contracts or clinical
      operations before launch.

## Contributor Requirements

- [ ] Require contributors with PHI or production access to sign the required
      confidentiality agreement, BAA, or workforce agreement before access.
- [ ] Keep local development seeded with synthetic data only.
- [ ] Prohibit PHI in GitHub issues, pull requests, screenshots, commits,
      support tickets, analytics events, terminal logs, and AI prompts unless a
      covered workflow and BAA are explicitly approved.
