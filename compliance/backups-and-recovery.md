# Backups And Recovery

Convex backup configuration is an operational control managed in the Convex
dashboard, not a setting committed to this repository. Before production PHI,
the production deployment must have automatic backups enabled and a restore test
must be completed.

## Current Status

- Production deployment: `gallant-cuttlefish-665`
- Production URL: `https://gallant-cuttlefish-665.convex.cloud`
- Backup owner: TBD
- Restore owner: TBD
- Automatic backups: Not verified in repo
- Point-in-time recovery: Not verified in repo
- File storage included in backups: Must be enabled once PHI-bearing files are
  stored in Convex file storage

## Required Convex Setup

1. Open the Convex dashboard for the production deployment.
2. Go to the backup and restore area.
3. Enable automatic backups.
4. Choose a schedule that satisfies the active RPO target.
5. Include file storage in backups if insurance cards, signed consents,
   recordings, or other PHI-bearing files are stored.
6. Record the schedule, retention, owner, and restore test date in this file.
7. Download or restore a backup only into an approved environment with the same
   PHI safeguards as production.

## RTO And RPO Targets

| Target               | Initial value                                                                      | Notes                                                                                                                      |
| -------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| RPO                  | 24 hours or better                                                                 | Tighten after the production backup schedule and any vendor point-in-time recovery capability are contractually confirmed. |
| RTO                  | 4 business hours for restore decision; 1 business day for full service restoration | Tighten after a tested restore runbook and support plan are in place.                                                      |
| Restore test cadence | Quarterly                                                                          | Also test after schema changes affecting PHI tables or file storage.                                                       |

## Restore Runbook

1. Declare incident severity and assign an incident commander.
2. Freeze writes if continued use could worsen data loss or corruption.
3. Preserve logs, failed webhook payload IDs, deployment versions, and audit
   evidence.
4. Take a fresh backup before any destructive restore.
5. Identify the last known-good backup and document expected data loss.
6. Restore in a non-production environment first when time permits.
7. Validate critical tables: patients, therapists, appointments, sessions,
   notes, file assets, audit events, and demo requests.
8. Restore production only after approval from the incident commander,
   compliance owner, and engineering owner.
9. Notify affected clinics and vendors according to the breach response runbook
   if PHI confidentiality, integrity, or availability was affected.

## Open Questions

- Is dedicated Convex hardware or a higher support plan required to meet clinic
  contract RTO/RPO targets?
- Is point-in-time recovery available under the selected Convex plan and BAA?
- Which backup exports may leave Convex, and where can encrypted copies be
  stored?
- What state Medicaid or clinic contracts impose stricter recovery targets?
