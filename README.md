# Pin2Action

Pin a civic problem in Bengaluru (pothole, garbage, broken streetlight…), add a photo, and Pin2Action posts it on X, tagging the right ward and corporation handles. Duplicate reports are merged into one post. When enough people confirm a problem, the post escalates to senior officials.

**Stack:** Next.js 16 (App Router, Cache Components), Tailwind v4 + shadcn/ui, MongoDB, Cloudinary, Clerk, Claude (Haiku for gatekeeping and dedup, Sonnet for writing posts), X API v2, MapLibre + OpenFreeMap tiles, Google geocoding.

## How a report flows

1. **Location:** the user drops a pin, searches an address, or pastes a Google Maps link. The point must be inside Bengaluru; the GBA ward is found with `$geoIntersects`.
2. **Media:** 1–3 photos or a video go straight to Cloudinary (signed upload). The server re-checks every asset with the Admin API.
3. **Gatekeeper (Haiku):** checks the report is real and civic, classifies the issue and severity, and flags privacy concerns (readable faces, plates). Flagged media is shown and posted with faces pixelated. Spam and selfies are rejected with a friendly message.
4. **Dedup:** finds open reports of the same type nearby (per-category radius and window); Haiku decides borderline cases. A duplicate adds media and a confirmation to the existing report. 5 and 10 confirmations queue an escalation reply.
5. **Routing:** picks 2–4 handles (ward, then corporation, then city; Tier 3 when severity is 4 or more). Handles not yet verified are flagged in the admin console.
6. **Publish queue:** a MongoDB job is processed by the cron. It respects quiet hours (23:00–07:00 IST), adds jitter, enforces the daily cap, has Sonnet write the post, checks it, and posts with media.

## Setup

Requirements: a current Node LTS, pnpm 12, a MongoDB 7+ database (Atlas works).

```bash
pnpm install
cp .env.example .env        # then fill it in, see below
pnpm db:seed                # wards, authorities, settings and indexes (safe to re-run)
pnpm dev
```

### Environment variables

| Variable                                                | What it is for                                                                                                       |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                                     | Claude API key from the Anthropic Console (`sk-ant-…`). For local work, `ant auth login` also works.                 |
| `CLAUDE_MODEL` / `CLAUDE_WRITER_MODEL`                  | Fast model (default `claude-haiku-5-5`) and writer model (default `claude-sonnet-5-5`)                               |
| `MONGODB_URI`, `MONGODB_DB`                             | Database                                                                                                             |
| `CLOUDINARY_*`                                          | Media uploads, face and plate pixelation, purging rejected media                                                     |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Sign-in (optional for reporters; required for "My reports" and admin)                                                |
| `ADMIN_ROUTE_SLUG`                                      | The secret path of the admin console (`/<slug>`). Use something long and random.                                     |
| `ADMIN_ALLOWED_EMAILS`                                  | Comma-separated admin emails. The email must be verified in Clerk.                                                   |
| `X_API_KEY`, `X_API_SECRET`                             | X app consumer key and secret (`X_CONSUMER_KEY` / `X_CONSUMER_KEY_SECRET` also accepted)                             |
| `X_ACCESS_TOKEN`, `X_ACCESS_TOKEN_SECRET`               | Tokens of the posting account. The app needs **Read and Write** permission; regenerate the tokens after changing it. |
| `X_PUBLISH_MODE`                                        | `dry-run` (default) writes posts but never sends them; `live` posts for real                                         |
| `GOOGLE_MAPS_API_KEY`                                   | Server-side geocoding and place search                                                                               |
| `CRON_SECRET`                                           | Bearer token the cron sends to `/api/jobs/process`                                                                   |
| `FINGERPRINT_SALT`                                      | Salt for hashing anonymous reporter fingerprints                                                                     |
| `NEXT_PUBLIC_SITE_URL`                                  | Optional; canonical URL for the sitemap (defaults to the Vercel production URL)                                      |

Secrets are only read on the server. `pnpm check:bundle` fails the build if any secret value or the admin slug ends up in client JavaScript.

## Cron and the publish queue

`vercel.json` calls `GET /api/jobs/process` every 5 minutes with `Authorization: Bearer $CRON_SECRET`. Each run processes due jobs (publish, escalation replies) and purges Cloudinary media of rejected reports older than 7 days.

> Vercel **Hobby** plans only allow daily crons. On Hobby, either upgrade to Pro or use an external scheduler (cron-job.org, GitHub Actions, Upstash QStash) to call the endpoint:
>
> ```bash
> curl -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/jobs/process
> ```

Failed jobs retry with backoff and move to `dead` after the maximum number of attempts. You can retry or cancel them in the admin console.

## Going live on X (ramp plan)

1. Start in `X_PUBLISH_MODE=dry-run`. Posts are written and stored (visible under **Publish queue → Recent posts** in the admin console) but not sent. Dry-run posts count toward the daily cap, so pacing matches live.
2. Review 20–30 dry-run posts: tone, handles, Kannada and English place names.
3. Verify the flagged authority handles in **Authorities**.
4. Add the access token and secret, set `X_PUBLISH_MODE=live`, and keep the daily cap at **5**.
5. Raise the cap in **Settings** step by step (for example 5 → 10 → 20 per week) while watching for X rate limits or account flags.

Every post is checked before it is sent: no URLs or template prefixes, within X's length limit, and not too similar to recent posts. Handles are always chosen by the server, never by the model.

## Admin console

Open `/<ADMIN_ROUTE_SLUG>` and sign in with an allowlisted, verified email. Anyone else gets a normal 404, and `/x-admin` itself is never reachable directly. The tabs are: publish queue, auto-rejected (override and requeue), duplicate merges, reports (resolve, take down), authorities, settings and audit log. Every change is written to `audit_log`.

## Testing

```bash
pnpm test               # unit + component + integration (in-memory MongoDB; mocked Claude/X/Cloudinary)
pnpm test:e2e           # Playwright on desktop and Pixel 7, including axe accessibility checks
pnpm test:live          # real Claude, Cloudinary and Mongo calls, using .env (skips any service without a key)
pnpm verify             # lint, typecheck, format, tests, build, bundle secret check, e2e
```

E2E runs against a separate `pin2action_e2e` database with `P2A_FAKE_AI=1`. The AI fakes refuse to run in production.

Other scripts:

- `pnpm geo:check <lng> <lat>` prints the ward and corporation for a point.
- `pnpm db:seed` re-applies the seed data and indexes.

## Soft-launch checklist (week 4)

- [ ] `pnpm test:live` passes against the production Claude key, Cloudinary and Mongo
- [ ] 20–30 real reports across East (Whitefield, KR Puram), Central (MG Road, Shivajinagar) and South (Jayanagar, BTM): check the ward and handles for each in a routing-accuracy sheet
- [ ] Fix any wrong ward names or handles in **Authorities**; clear every "unverified" flag
- [ ] Read the dry-run posts and tune the writer prompt if needed (prompt version is stored on each post)
- [ ] Check gatekeeper rejections in **Auto-rejected** for false positives; adjust `min_confidence` in **Settings**
- [ ] Swap Clerk to production keys and set a long random `ADMIN_ROUTE_SLUG`
- [ ] Set `X_PUBLISH_MODE=live` with the daily cap at 5, then ramp up
