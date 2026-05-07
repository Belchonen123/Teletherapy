# Breach Response Runbook

This is a placeholder runbook for legal and compliance review. It is designed to
make responsibilities explicit before PHI is stored.

## Contacts

- Incident commander: TBD
- Privacy Officer: TBD
- Security Officer: TBD
- Legal counsel: TBD
- Clinic customer owner: TBD
- Vendor escalation owner: TBD

## Severity Levels

| Severity | Definition                                                                                  | Initial response target |
| -------- | ------------------------------------------------------------------------------------------- | ----------------------- |
| SEV-1    | Confirmed or likely unauthorized PHI access, disclosure, loss, or destructive data event    | Immediate triage        |
| SEV-2    | Suspected PHI exposure, compromised credential, or material outage affecting care workflows | Same business day       |
| SEV-3    | Security weakness with no evidence of PHI access or patient impact                          | Two business days       |

## Response Steps

1. Detect and record the alert, report, user complaint, vendor notice, or audit
   finding.
2. Preserve evidence: logs, audit events, deployment hashes, vendor event IDs,
   screenshots, and affected record identifiers.
3. Contain the event by revoking credentials, disabling integrations, freezing
   writes, removing exposed data, or blocking affected routes.
4. Assess whether PHI was created, received, maintained, transmitted, accessed,
   used, disclosed, altered, destroyed, or made unavailable.
5. Identify affected patients, clinics, records, vendors, users, systems, and
   time windows.
6. Engage legal/compliance to determine notification obligations.
7. Notify vendors under the applicable BAA and support escalation process.
8. Notify affected customers, patients, regulators, or media only through the
   approved legal/compliance process.
9. Remediate root cause and verify controls.
10. Complete a post-incident review with action items, owners, and dates.

## Evidence Checklist

- Timeline of discovery, containment, investigation, and resolution.
- List of affected systems, accounts, deployments, tables, files, and vendors.
- Audit log exports and query evidence.
- Credential rotation record.
- Patient/customer notification decision.
- Corrective action plan.
- Final incident report.
