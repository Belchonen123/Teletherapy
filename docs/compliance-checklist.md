# Compliance Checklist

This checklist gates production use of Teletherapy with PHI. Do not store real
patient data until every launch-blocking item is complete.

## Convex

- [x] Development Convex deployment configured:
      `https://diligent-heron-331.convex.cloud`
- [x] Production Convex deployment created:
      `https://gallant-cuttlefish-665.convex.cloud`
- [x] Production deploy key created and stored locally in `.env.production.local`
      only.
- [x] File storage support prepared with upload URL generation and `fileAssets`
      metadata.
- [ ] Confirm account-level HIPAA-eligible offering is enabled for the production
      Convex deployment before PHI is stored.
- [ ] Execute and archive the Convex Business Associate Agreement before PHI is
      stored.

## Application Controls

- [ ] Enforce authentication and authorization before any patient, session, note,
      or file data is readable.
- [ ] Keep PHI out of client logs, server logs, analytics, support tooling, and
      unencrypted exports.
- [ ] Restrict insurance card, signed consent, and session recording uploads to
      authenticated, authorized users.
- [ ] Document retention, deletion, export, and audit-log policies.
- [ ] Review every third-party processor for BAA coverage before integration.
