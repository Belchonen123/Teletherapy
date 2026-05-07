# Teletherapy

Teletherapy is a HIPAA-compliant telehealth therapy platform foundation for
secure virtual behavioral health care. This scaffold is intentionally lean: it
sets up the application shell, shared UI system, backend folder, and repository
hygiene needed before building patient, provider, scheduling, documentation, and
session workflows.

## PHI And HIPAA Notice

This codebase is intended for workflows that may handle protected health
information (PHI). Do not use it with real patient data until the HIPAA launch
blockers in `compliance/checklist.md` are complete, including signed BAAs,
vendor scope review, production backup verification, access controls, audit log
coverage, and breach response procedures.

Contributors with access to PHI, production systems, production backups, or
customer clinical environments must complete the required confidentiality,
workforce, or BAA process before access. Keep PHI out of commits, issues, pull
requests, local seeds, logs, analytics, support tickets, screenshots, and AI
prompts unless a covered workflow is explicitly approved.

## Stack

- Next.js 15 with the App Router
- TypeScript
- Tailwind CSS 4
- shadcn/ui components
- lucide-react icons
- Convex backend folder
- ESLint and Prettier

## Getting Started

```bash
npm install
npm run dev
```

Open `http://localhost:3000` to view the placeholder homepage.

## Environment

Copy `.env.example` to `.env.local` and fill in local secrets. Do not commit real
credentials, PHI, access tokens, webhook secrets, or signing keys.

## Project Structure

```text
app/         App Router routes, layouts, and global styles
components/  Shared UI components
convex/      Backend schema and functions
lib/         Shared utilities
public/      Static assets
```

## Compliance Baseline

This scaffold is built for privacy-first development. Compliance is tracked as a
first-class repo area in `compliance/`, including:

- HIPAA readiness checklist: `compliance/checklist.md`
- Vendor inventory and BAA status: `compliance/vendors.md`
- Backups, point-in-time recovery planning, RTO, and RPO:
  `compliance/backups-and-recovery.md`
- Breach response runbook: `compliance/breach-response.md`
- Retention policy placeholder: `compliance/retention-policy.md`
- Data Processing Agreement template: `compliance/dpa-template.md`

Future features should keep PHI out of logs, enforce authorization in
server-side code, document retention decisions, and use environment variables
for every secret.

## Convex

This project is linked to Convex project `teletherapy-aae4d`.

- Development deployment: `dev:diligent-heron-331`
- Development URL: `https://diligent-heron-331.convex.cloud`
- Development HTTP actions URL: `https://diligent-heron-331.convex.site`
- Production deployment: `gallant-cuttlefish-665`
- Production URL: `https://gallant-cuttlefish-665.convex.cloud`
- Production HTTP actions URL: `https://gallant-cuttlefish-665.convex.site`

Run the local Convex sync once with:

```bash
npx convex dev --once --typecheck disable
```

Run the hello-world checks with:

```bash
npx convex run hello:status
npx convex run hello:recordCheck
npx convex run hello:status --env-file .env.production.local
```

File storage is prepared through `convex/files.ts`, including upload URL
generation and a `fileAssets` table for insurance cards, signed consents, session
recordings, and other clinical documents.

## Compliance Checklist

See `compliance/checklist.md`. The older `docs/compliance-checklist.md` now
points to the compliance folder.

## Authentication

Patient sign-in starts at `/sign-in`; staff sign-in starts at
`/staff/sign-in`. Clerk dashboard setup and manual auth testing steps live in
`docs/auth-checklist.md`.

Role-based access control is enforced in middleware and server helpers. Admins
can review users and change roles at `/admin/users`; local development can use
the role switcher on `/account` or `/admin/users`.

## Video Platform

Daily.co is the default video platform for teletherapy sessions. Store its API
key as `DAILY_API_KEY` in local or deployment secrets; never commit the key.
