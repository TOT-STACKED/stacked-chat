# CLAUDE.md

Guidance for Claude Code in this repository. The full design is in `ARCHITECTURE.md`; billing setup is in `docs/BILLING.md`.

## What this is

Stacked Chat: AI knowledge, checklists, updates and training for UK hospitality operators, sold per venue (£45, £39 each from 5 venues, £79 for large venues). Live at https://stackedchat.io.

- `/start/`: owner self-serve sign-up (30-day trial, no card)
- `/chat/`: the staff app. Answers come only from the company's own knowledge.
- `/manage/`: the customer admin. Home, Knowledge, People, Insights, Operations, Communicate, Training and Settings (including Billing).
- `/console/`: Stacked staff only (`STACKED_STAFF_EMAILS`)
- `/api/v1/*`: the API (OpenAPI at `/api/v1/openapi.json`)

## Layout

- `server.js` (~90 lines): the front door. It hands the routes above to the TypeScript app.
  - **It passes an explicit allow-list of env vars.** A new setting in `src/config.ts` is silently dropped unless it is also listed there; `tests/server-config.test.ts` catches this.
  - The old widget and admin were retired. They are at git tag `legacy-chat-widget`.
- `src/`: Fastify + zod. `app.ts` wires the modules, `config.ts` holds the env schema, `lib/` has infrastructure, and each feature lives in `modules/<feature>/` (routes, service, store).
- `web/`: plain HTML/CSS/JS for chat, manage, console and start. There is no bundler; Manage helpers in `web/manage/*.js` are shared by the other apps.
- `supabase/migrations/`: numbered SQL. **Chris applies them in the Supabase SQL editor.** Never ask him to run the Supabase CLI. Commit, push, and tell him which file to run.
- `tests/`: Vitest.
  - Postgres-level tests use PGlite (`tests/db/`).
  - API tests use Fastify inject with in-memory fakes (`src/testing/`).

## Commands

```bash
npm install                 # also compiles src/ to dist/ (postinstall)
npm test                    # vitest
npm run typecheck
npm run build && node dist/dev-server.js   # local preview on :4300 with sample data; sign in as any role, texts at /__dev/last-sms
```

## Rules of the road

- **Deploys:** pushing `main` deploys Render (stackedchat.io). Railway (stacked-chat-production.up.railway.app) is staging and shares the same database. Env vars for the live site go on **Render**.
- **Database access:** the server reaches Supabase only with the service-role key. The public (anon) key must not be able to read or write tenant tables; migrations 002 and 019 enforce this.
- **Mobile first:** most users are on phones.
  - Check screens at 375px.
  - Form controls need to be 16px or larger, or iPhone zooms in.
  - Tap targets should be about 44px.
  - Icon-only buttons need a label.
- **Sensitive topics** (`src/modules/sensitive/topics.ts`) are plain English keyword rules. Other languages go through `src/modules/chat/understand.ts`; run `npm run check:reader` (needs `ANTHROPIC_API_KEY`) after changing it. When adding a pattern, add the phrase to `tests/sensitive.test.ts`, plus an everyday question it must not catch.
- **Copy:** plain British English. Reviews of a venue's tech stack are called "Intelligence" in anything customers see.
