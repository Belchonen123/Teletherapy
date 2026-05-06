# Teletherapy

Teletherapy is a HIPAA-compliant telehealth therapy platform foundation for
secure virtual behavioral health care. This scaffold is intentionally lean: it
sets up the application shell, shared UI system, backend folder, and repository
hygiene needed before building patient, provider, scheduling, documentation, and
session workflows.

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

This scaffold is built for privacy-first development. Future features should
keep PHI out of logs, enforce authorization in server-side code, document data
retention decisions, and use environment variables for every secret.
