# AgentLedger

![AgentLedger](public/brand/logo-horizontal.svg)

AgentLedger is an agent economics control plane. It shows what LLM calls already cost, forecasts the burn from a sample of traces, and turns a plain-language activity into a workflow, a platform choice, a token plan, and an ROI.

The home screen follows a mobile feed layout (app bar, wordmark row, hero, stat card, feed cards, five-tab bar) with a blue accent (`#1E5BD8`) instead of orange. Prices live in an editable table dated **28 Nov 2026**. Cost math reads that table. It does not hardcode dollar rates.

## Run locally

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:4317](http://127.0.0.1:4317). Without Supabase settings the app runs as a single local workspace with no sign-in (SQLite file `data/agentledger-v2.db`); the first request seeds a price table, three activity plans, and a month of demo calls so every screen has something to show.

## Accounts and privacy

With `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` set, AgentLedger requires an account (Supabase Auth, email + password, cookie sessions through `@supabase/ssr`).

- `src/proxy.ts` refreshes the session cookie and sends signed-out visitors to `/signin` (API routes answer 401). Public: `/signin`, `/privacy`, `/account-deletion`, the manifest, icons, and `/api/ingest` (which checks its own key).
- Every query in `src/lib/store.ts` is scoped by `user_id`, taken from the verified session (`requireUserId()` in `src/lib/auth.ts`), never from client input. Each user gets their own copy of the default price table on first use; new accounts start with no plans or ledger.
- Sign-up runs server-side through `agentledger_private.create_user` (a private Postgres function), so new accounts are confirmed at once and need no confirmation email. Password reset, magic links, and Google sign-in need a custom SMTP server or Google OAuth client and are not enabled.
- `/account` shows the signed-in email, sign out, the ingest key, and in-app account deletion (cascades every row the user owns). The shared demo account cannot be deleted.
- On Supabase, all app tables have RLS on with no policies, and `anon`/`authenticated` have no grants, so the PostgREST API exposes nothing. The server connects as the table owner, and app-level scoping is the access control.

```bash
npm test
```

Tests cover the worked cost model from the research report ($2,560 → $1,574 → $744 → $395), the p50/p90 forecaster, and the LiteLLM export.

## What the screens do

| Tab | What you get |
| --- | --- |
| Planner | Describe an activity. The app returns the n8n workflow, what to build, the token plan (p50/p90, savings vs an all-mid baseline), and ROI. |
| Dashboard | This month's spend by workflow and model. |
| Ledger | Cost per workflow, step, and model, plus CSV/JSON upload. |
| Router | Author a route, preview cost at volume, download a LiteLLM proxy config. |
| Budgets | Budgets per workflow or team, burn-rate projection, alerts at 50/80/100%, auto-degrade. |

Also linked from the dashboard: forecaster, context linter, opportunity assessor, and the price table.

Plans export as Markdown, PDF, route YAML, and a LiteLLM config. From a plan you can create a budget for that workflow or copy the route into the router.

## Decomposing an activity

With no key, a heuristic splits the description into steps. Costs, model tiers, cache assumptions, and the platform choice are always computed locally from the price table and the report's rules.

To use a model for the step split, point at any OpenAI-compatible endpoint, including LiteLLM:

```bash
export LLM_API_KEY=sk-...
export LLM_BASE_URL=http://localhost:4000/v1   # optional, default https://api.openai.com/v1
export LLM_MODEL=gpt-4o-mini                    # optional
export LLM_PROVIDER=openai                      # or anthropic for the native Messages API
```

`LLM_PROVIDER=anthropic` calls `/v1/messages` on `LLM_BASE_URL` (default `https://api.anthropic.com`).

## Send data in

`POST /api/ingest` needs an owner: either your session cookie (the ledger page upload) or your ingest key, created on the Account page and sent as `Authorization: Bearer al_live_…` (or `x-agentledger-key`). Calls land in that user's ledger only. Only a SHA-256 hash of the key is stored.

It accepts a JSON object, a JSON array, a LiteLLM spend log, an OpenTelemetry `resourceSpans` payload, or a CSV upload.

Canonical call:

```bash
curl -X POST http://127.0.0.1:4317/api/ingest \
  -H "Authorization: Bearer $AGENTLEDGER_INGEST_KEY" \
  -H 'content-type: application/json' \
  -d '{
    "workflow_id": "wf_policy_extract",
    "task_id": "task-42",
    "step": "extract",
    "team": "Policy",
    "model": "claude-haiku-5.5",
    "input_tokens": 8000,
    "cached_tokens": 6000,
    "output_tokens": 400,
    "timestamp": "2026-11-20T15:04:00Z"
  }'
```

LiteLLM spend logs (`prompt_tokens`, `completion_tokens`, `cache_read_input_tokens`, `metadata.workflow_id`) and OTEL spans (`gen_ai.request.model`, `gen_ai.usage.input_tokens`, `workflow_id`) are accepted. Examples live in `examples/`.

CSV columns: `workflow_id, task_id, step, model, input_tokens, cached_tokens, output_tokens, timestamp, team`. Upload the file from the ledger page or:

```bash
curl -X POST http://127.0.0.1:4317/api/ingest \
  -H "Authorization: Bearer $AGENTLEDGER_INGEST_KEY" \
  -F file=@examples/calls.csv
```

Duplicate `request_id` values are skipped. Cost is recomputed from the current price table, so editing a price changes the ledger.

## Budgets and alerts

Alerts are recorded in the app at 50%, 80%, and 100% of a budget. If a webhook URL is set, the same JSON payload is POSTed. An email address is stored as an outbox entry with that payload. This app does not send SMTP. Point the webhook at Slack, or at your own mailer.

Auto-degrade is a setting on the budget: lower reasoning effort at 50%, a lower model tier at 80%, the batch lane at 100%. If the month-end projection is more than 10% over budget and the budget is already spent, the ladder moves to pause.

## Mobile

The Capacitor project wraps this web app. Set `CAPACITOR_SERVER_URL` to the deployed site before syncing. Leave `LLM_API_KEY` unset unless you want a model to split activity descriptions. App id defaults to `app.agentledger`.

```bash
export CAPACITOR_SERVER_URL=https://your-deployed-agentledger.example
npx cap sync
```

Android signing is `mobile/android-signing.md`. iOS must be archived on a Mac; the steps are `mobile/IOS.md`. Store copy and the privacy summary are `mobile/store/LISTING.md`. Nothing is submitted to a store from this repo.

## Deploy

### Vercel

The app is a Next.js project. Connect the repo in Vercel and set:

| Variable | Required | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | Yes on Vercel | Supabase project URL, for Auth. |
| `SUPABASE_PUBLISHABLE_KEY` | Yes on Vercel | Supabase publishable (or anon) key. Public value; used server-side only. |
| `DATABASE_URL` | Yes on Vercel | Postgres connection string. Also reads `POSTGRES_URL` or `POSTGRES_PRISMA_URL` (Vercel Postgres). Use the pooled host (Neon `-pooler`, Supabase pooler, or Vercel’s pooled URL). |
| `LLM_API_KEY` | No | Leave unset and plans are decomposed by the heuristic. Set it, with optional `LLM_BASE_URL`, `LLM_MODEL`, and `LLM_PROVIDER` (`openai` or `anthropic`), to use a model for the step split. |
| `TOKEN_OPTIMIZER_DB` | No | Local SQLite path. Ignored when a Postgres URL is set. Do not use a file path on Vercel. |

Local SQLite is not persistent on serverless. The first request creates the tables and seeds demo plans and calls. `LLM_API_KEY` stays optional in every environment.

Copy `.env.example` for the full list.

### A long-lived Node process

Without `DATABASE_URL`, the ledger is `data/token-optimizer.db`.

```bash
npm run build
npm start
```

Docker, with a volume for that file:

```bash
docker build -t agentledger .
docker run -p 4317:4317 -v agentledger-data:/app/data agentledger
```

Or pass `DATABASE_URL` into the container instead of mounting a volume.
