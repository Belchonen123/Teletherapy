# Authentication Checklist

Clerk stores several authentication-method switches in the Clerk dashboard, not
in this repository. Complete this checklist before production auth testing.

## Clerk Dashboard Configuration

- [ ] Enable email sign-in and sign-up.
- [ ] Enable Google OAuth.
- [ ] Enable passkeys.
- [ ] Enable password reset.
- [ ] Require email verification for new accounts.
- [ ] Enable account recovery methods appropriate for HIPAA-covered workflows.
- [ ] Create a webhook endpoint for `/api/clerk/webhook`.
- [ ] Store the webhook signing secret as `CLERK_WEBHOOK_SIGNING_SECRET`.

## Role Model

App roles are stored in Convex on the `appUsers` table and tied to Clerk user
IDs. Clerk public metadata may seed new users or webhook updates:

```json
{
  "role": "patient"
}
```

Supported roles are `patient`, `therapist`, `supervisor`, and `admin`.
Therapist, supervisor, and admin roles are treated as staff roles.

Role changes made through `/admin/users` are audited in Convex `auditEvents`.
Development role switching uses a local cookie override and does not change
stored roles. Use `/dev/roles` locally to set the override before testing
protected routes.

## MFA Policy

- [ ] Patients may opt into MFA from `/account`.
- [ ] Therapist, supervisor, and admin roles are blocked from `/staff` until MFA
      is enabled.
- [ ] Staff users should verify MFA from `/mfa-required` or `/account`.

## Manual End-to-End Test

- [ ] Fresh browser patient sign-up through `/sign-up`.
- [ ] Email verification completes.
- [ ] Patient lands on `/account`.
- [ ] Convex `appUsers` row is created or updated with the Clerk user ID.
- [ ] Password reset works from the patient sign-in flow.
- [ ] Google sign-in works from the patient sign-in flow.
- [ ] Passkey sign-in works when enabled in Clerk.
- [ ] Staff sign-in through `/staff/sign-in`.
- [ ] Staff without MFA is redirected to `/mfa-required`.
- [ ] Staff with MFA reaches `/staff`.
- [ ] Sign-out through `/sign-out` clears local Teletherapy session state.
- [ ] Clerk `user.created`, `user.updated`, and `user.deleted` webhooks update
      Convex.
