# Security Policy

Teletherapy is intended for workflows that may handle protected health
information (PHI). Please do not include PHI, secrets, access tokens, patient
identifiers, clinical details, screenshots with patient data, or live credentials
in vulnerability reports, GitHub issues, pull requests, chat messages, or email.

## Reporting A Vulnerability

Report suspected vulnerabilities to:

- Security contact: `security@teletherapy.example`
- Backup contact: `compliance@teletherapy.example`

These placeholder addresses must be replaced before public launch.

Please include:

- A concise description of the issue.
- Affected route, function, dependency, or vendor.
- Reproduction steps using synthetic data.
- Impact assessment.
- Suggested remediation, if known.

## Response Targets

| Severity | Example                                                         | Initial response target |
| -------- | --------------------------------------------------------------- | ----------------------- |
| Critical | Unauthorized PHI access, auth bypass, exposed production secret | 1 business day          |
| High     | Privilege escalation, sensitive data leak without confirmed PHI | 2 business days         |
| Medium   | Security misconfiguration or limited data exposure              | 5 business days         |
| Low      | Hardening suggestion or defense-in-depth improvement            | 10 business days        |

## Scope

In scope:

- Application code in this repository.
- Convex functions and schema in this repository.
- Next.js routes, middleware, and server actions.
- Authentication, authorization, audit logging, and PHI handling controls.

Out of scope:

- Vendor platforms unless the issue is caused by this integration.
- Denial-of-service testing without written permission.
- Social engineering or physical security testing.
- Reports containing real PHI.

## Contributor Security Requirements

Contributors with access to PHI, production systems, or production backups must
complete the required confidentiality, workforce, or BAA process before access.
Use synthetic data in local development and tests.
