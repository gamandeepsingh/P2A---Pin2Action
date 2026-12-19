# Pin2Action — Build Plan

> Source of truth: `PRD.txt` (v2, Bengaluru MVP). This plan is followed **phase by phase, in order**.
> Each phase ends with: tests written and green → typecheck and lint clean → short demo or check → tick the box → next phase.
> Nothing moves to the next phase with failing tests.

---

## Agreed decisions (19 Dec 2026)

1. **Auth:** citizens can sign in with Clerk; signed-in reporters see **My Reports**. Admin needs Clerk plus `ADMIN_ALLOWED_EMAILS`, otherwise 404.
2. **Ward data:** sourced by us (maarg.me approach studied, plus open data), stored in `bengaluru_wards`.
3. **Maps:** Google Places autocomplete and Geocoding (server-side, key never sent to the browser) for search and address lookup; MapLibre with free OpenFreeMap tiles for display.
4. **Queue:** MongoDB `jobs` collection plus Vercel Cron; hosting on Vercel.
5. **Authority handles:** researched; doubtful ones seeded with `verified:false` for admin review.
6. **Logo:** SVG.
7. **Models:** `CLAUDE_MODEL` (Haiku, gatekeeper and dedup) plus `CLAUDE_WRITER_MODEL` (Sonnet, tweet writer).
8. **Resolution:** admin **and** citizens can mark resolved ("It's fixed"), with fingerprint protection against repeat votes.
9. **Git:** small commits, pushed to `origin/main` feature by feature.

## 0. Ground rules

| Area         | Decision                                                                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Framework    | Next.js (latest stable, App Router, TypeScript strict), **pnpm**                                                                                                                                                         |
| UI           | Tailwind v4 + shadcn/ui, using the **Twitter theme** you supplied (light and dark), Open Sans                                                                                                                            |
| DB           | MongoDB Atlas via the official `mongodb` driver (no Mongoose: keeps the geo queries explicit), schemas validated with **Zod**                                                                                            |
| Media        | Cloudinary signed direct uploads                                                                                                                                                                                         |
| Auth         | Clerk (optional for citizens, required and allowlisted for admin)                                                                                                                                                        |
| AI           | `@anthropic-ai/sdk`, structured JSON output, model from `CLAUDE_MODEL`                                                                                                                                                   |
| Maps         | MapLibre GL JS (display) + geocoding (see Question 3)                                                                                                                                                                    |
| Queue / cron | See Question 4 (default: a MongoDB-backed job queue plus Vercel Cron, with no extra service)                                                                                                                             |
| Publishing   | X API v2 (OAuth 1.0a user context), chunked media upload. **Dry-run mode** until X keys are added                                                                                                                        |
| Testing      | **Vitest** (unit and integration), **React Testing Library** (components), **mongodb-memory-server** (real 2dsphere queries in tests), **MSW** (mocks Claude, Cloudinary, X, geocoder HTTP), **Playwright** (end-to-end) |
| Quality      | ESLint, Prettier, `tsc --noEmit`, one `pnpm verify` script that runs everything                                                                                                                                          |

**Testing principle:** every external service (Claude, Cloudinary, X, geocoder, Clerk) sits behind a small interface in `src/server/services/*`. Unit tests use fakes, integration tests use MSW at the HTTP layer, and an opt-in `pnpm test:live` suite hits the real APIs with your keys (not run by default, so it costs nothing).

---

## Target folder structure

```
src/
  app/
    (public)/            page.tsx (report flow), map/, my-reports/, report/[id]/
    [adminSlug]/         hidden admin console (returns 404 unless the slug matches and the user is allowlisted)
    api/
      upload-signature/  location/resolve/  location/search/  reports/  reports/[id]/confirm/
      jobs/process/      (cron-triggered publisher)   admin/*
  components/            ui/ (shadcn), report/, map/, admin/
  lib/                   env.ts (Zod-validated), geo/, validation/, utils
  server/
    db/                  client.ts, collections.ts, indexes.ts, seed/
    services/            claude/, cloudinary/, x/, geocoder/, ratelimit/
    pipeline/            gatekeeper.ts, dedup.ts, routing.ts, tweet-writer.ts, publisher.ts
tests/
  unit/  integration/  e2e/  fixtures/ (images, map links, ward polygons)
```

---

## Phase 1: Scaffold and foundations ✅

- [x] `git init`, `.gitignore` (covers `.env*`), `.env.example` with every key and no values
- [x] Next.js 16 + TypeScript strict + pnpm + ESLint/Prettier
- [x] Tailwind v4 + shadcn/ui init; paste the Twitter theme into `globals.css`; dark-mode toggle (`next-themes`)
- [x] Logo: redrawn as SVG (`public/logo.svg`, `src/app/icon.svg`); OG image in Phase 11
- [x] `lib/env.ts`: Zod-validated env (fails fast on startup; X keys optional means dry-run)
- [x] Test harness: Vitest (unit / components / integration / live projects), RTL, MSW, mongodb-memory-server, Playwright (desktop + mobile); `pnpm verify`
- [x] App shell: header (logo, Report, Map, My Reports, theme toggle). **No admin link anywhere**

**Tests:** env schema (missing or invalid keys), a smoke render of the shell, a Playwright check that the home page loads.

## Phase 2: Database layer and Bengaluru data ✅

- [x] Mongo client singleton (safe under hot reload), typed collections: `bengaluru_wards`, `bengaluru_corporations`, `authorities`, `reports`, `confirmations`, `jobs`, `rate_limits`, `settings`, `audit_log`
- [x] Indexes: 2dsphere on wards, corporations and `reports.location`; dedup compound index; unique vote per reporter; unique job dedupe key; TTL on `rate_limits`
- [x] **Seed wards**: 369 wards of the 2025 GBA delimitation from OpenStreetMap (`data/geo/`), with 25 self-crossing rings repaired for MongoDB
- [x] **Seed authorities**: 37 researched handles (20 active). Doubtful ones are `verified:false`; `@BECCUPDATES` (East) is active but flagged for review. Re-seeding never overwrites admin edits
- [x] Bengaluru bounding box and point-in-GBA check, with a 750 m snap to the nearest ward for points on the boundary
- [x] Seeded to Atlas (`pnpm db:seed`); `pnpm geo:check <lng> <lat>` for spot checks

**Tests (real in-memory Mongo):** ward lookups for 8 landmarks across all 5 corporations; Mysuru, the airport and Electronic City return none; boundary snapping; seed is idempotent and keeps admin edits; authority seed sanity (every corporation has a Tier 1 handle, legacy BBMP handles never active).

## Phase 3: Location input and normalization (FR-1) ✅

- [x] `parseMapLink()`: `!3d!4d` place pins, `@lat,lng`, `?q=` / `query=` / `ll=` / `destination=`, `/search/`, DMS, consent-page unwrap, and a place-name fallback (geocoded)
- [x] `resolveMapLink()`: expands `maps.app.goo.gl` / `goo.gl/maps` with manual redirects, an https-only Google hostname allowlist on every hop, 5 hops max, 5 s per hop, bodies never read (SSRF)
- [x] Google geocoder (server-side key): legacy Places Autocomplete and Details (session tokens), Geocoding (reverse and text), all limited to Bengaluru; reverse results cached on an ~11 m grid
- [x] Reporter fingerprint (salted hash of IP plus device cookie) and a MongoDB fixed-window rate limiter keyed on IP hash
- [x] `/api/location/{reverse,resolve,search,place}`: point → ward, corporation and address, or _"Pin2Action is currently live only for Bengaluru"_
- [x] UI: GPS / Map link / Search tabs, MapLibre map (OpenFreeMap positron/dark) with a draggable pin and tap-to-move, ward and corporation card

**Tests:** 30 link formats, SSRF cases (metadata IP, localhost, http downgrade, look-alike hosts, redirect loops), geocoder through MSW, rate limiter (limits, windows, concurrency), location routes against in-memory Mongo, picker component tests, and Playwright against the live backend (desktop and mobile, with no console or map-worker errors).

> Note: Places API (New) is not enabled on the Google key, so the legacy Places endpoints are used. Enabling the new API later only needs a change to `services/geocoder/google.ts`.

## Phase 4: Media upload via Cloudinary (FR-2) ✅

- [x] `/api/upload-signature`: validates declared type, size and duration **before** signing; the server picks the folder (`p2a/reports/YYYY-MM`) and a random `public_id`, locks `allowed_formats`, and sets `overwrite=false`; rate-limited to 20/hour/IP
- [x] Client: checks video length (≤30 s) in the browser before asking for a signature; direct XHR upload with progress, retry and remove; up to 3 files; "Take photo" (rear camera) and "Gallery"
- [x] `verifyAsset()` re-checks the real asset through the Admin API (type, format, bytes, duration, folder ownership)
- [x] Delivery URLs: `f_auto,q_auto` display, thumbnails, a 1568 px JPEG for Claude Vision (videos use the `so_auto` keyframe), a face-pixelated variant, and X-friendly transcodes
- [x] `destroy()` for the 7-day purge of rejected media (scheduled in Phase 10)
- [x] Description field (EN / ಕನ್ನಡ / हिंदी / Hinglish / Kanglish), 10–1000 characters

**Tests:** media rules table, the signature matches Cloudinary's documented example, ticket contents, `verifyAsset` rejections through MSW, the signing route (422s and rate limit), uploader component (CORS preflight, client-side refusals, retry, 3-file cap), Playwright with Cloudinary intercepted, and a **live** round trip (`pnpm test:live`: upload → verify → JPEG transform → tampered signature returns 401 → delete).

## Phase 5: Claude pipeline (Section 4, Steps 1–3) ✅

- [x] `services/claude`: Anthropic SDK singleton (60 s timeout, SDK retries on 429/529), `CLAUDE_MODEL` (fast, `claude-haiku-5-5`) and `CLAUDE_WRITER_MODEL` (`claude-sonnet-5-5`), token usage logging. Structured output through `messages.parse` + Zod (`output_config.format`)
- [x] **Gatekeeper** (vision): up to 3 image or keyframe URLs plus scrubbed description, returning the PRD JSON plus a `reject_code`. Auto-rejects on spam/NSFW, defamation, not-civic, or confidence below the admin setting (default 0.70); severity and confidence are clamped; a model refusal is a safe reject. API failure or malformed output raises `ClaudeUnavailableError`, so the report is retried later and never auto-rejected by an outage
- [x] **Dedup tie-breaker** (text, low effort): new summary vs ≤5 candidates; a `matched_report_id` that isn't a candidate is discarded
- [x] **Tweet writer** (Sonnet with server-side refusal fallback `fallbacks: "default"`): code-level guards strip URLs, mentions, extra hashtags/emojis and PII, flag template prefixes, and fit the 280 limit using X's character weighting after the handles are appended. A draft is regenerated (up to 3 tries) on a template prefix, near-duplicate of a recent post, or a body that is too short; after that a fact-only fallback sentence is used
- [x] Prompts are versioned (`gate-v1`, `dedup-v1`, `writer-v1`) in `src/server/pipeline/prompts/`; citizen text is wrapped in tags and the prompts tell the model never to follow instructions found inside it

**Tests:** `decide()` reject table, PII scrubber (Indian phone formats, email, Aadhaar, keeps road names and pincodes), tweet guards (URL shapes, mentions, hashtag/emoji caps, banned prefixes, weighted length, handle-preserving trim, similarity), and the real SDK through MSW: request shape (model, effort, structured format, image blocks, scrubbed text, fallback beta header), refusals, 529 and malformed JSON, writer regenerate and fallback, dedup candidate cap. `test:live` sends 6 real images and one tweet through the real models (skipped unless `ANTHROPIC_API_KEY` is an Anthropic Console key).

## Phase 6: Routing and deduplication (FR-3, FR-4) ✅

- [x] `routing.ts`: ward and corporation → active authorities for the issue type. Tier 1 (local body, plus a second local department such as zonal traffic police), Tier 2 (city body, same department preferred), Tier 3 added when severity ≥ 4. Always **2–4 unique handles**, ordered local → city → escalation; falls back to general civic handles when a category has only one owner. Returns the escalation handles for later replies and any unverified handles used
- [x] `dedup.ts` Stage 1: `$geoNear` with the category radius and window (admin-overridable through `settings.dedup_rules`), open statuses only, nearest 5
- [x] Stage 2: Claude tie-breaker only when candidates exist
- [x] Merge: one confirmation per fingerprint (unique index; the original reporter can't count twice), atomic `$inc`, media appended (gallery capped at 20), and at exactly **5 and 10** an `escalation_reply` job with a unique dedupe key

**Tests:** radius boundaries (39/41 m, 49/51 m, 98/102 m, 495/505 m), time window, status and category filters, the 5-candidate cap, settings overrides, the judge never called with no candidates, repeat and original-reporter confirmations, no merging into resolved reports, gallery cap, **18 concurrent confirmations (13 unique) → exactly one escalation at 5 and one at 10**, and the routing table across every category × corporation × severity against the real seed handles.

## Phase 7: Submission API and citizen flow ✅

- [x] `POST /api/reports`: validate → rate limit (5/hour per IP) → server-side locate (ward, corporation, address) → verify every asset with the Cloudinary Admin API → gatekeeper → dedup (merge) or route → insert `queued` → enqueue a publish job with 3–25 min jitter. **Change from the original plan:** the tweet is written by the publish job (Phase 8), not during the request, so the near-duplicate check sees what was actually posted recently and the citizen doesn't wait on the writer
- [x] Claude unavailable → `503` with `Retry-After`; nothing is stored, and the client retries with the same key
- [x] Idempotency key per attempt (unique on reports and on duplicate confirmations): double taps, retries and concurrent replays return the first result
- [x] Rejections are stored as `rejected` (reason shown in My Reports; media purged in Phase 10). Phone numbers, emails and Aadhaar-like numbers are scrubbed before storage
- [x] Citizen UI: vertical stepper (Location → Evidence → Describe → Submit) with live step ticks and hints, result screens _Queued_ (handles shown), _Already reported nearby_ (count), _Couldn't verify_ (friendly reason, edit and retry)
- [x] `/report/[id]` public status page: no fingerprints, user ids or raw text; faces pixelated when the AI flagged privacy; rejected reports 404; **"It's fixed"** votes (one per fingerprint, resolved at 3)
- [x] Clerk: optional sign-in in the header (`proxy.ts` + `ClerkProvider`), reports linked to the user, **My Reports** (including rejections and their reasons)

**Tests:** pipeline integration across every branch (new, each reject code, out of bounds, unverifiable media, AI down, duplicate, AI says different, repeat reporter, idempotent replay including concurrent), route tests (400/422/503, 6th submission → 429, user id and device cookie), read model (no PII, privacy pixelation), fixed votes (repeat, concurrent, rejected), stepper component (gating, body, 503 retry keeps the key, rejection retry gets a new key, reset), and Playwright on desktop + mobile with deterministic AI (`P2A_FAKE_AI=1`, ignored in production) against a separate `pin2action_e2e` database: queued → status page, duplicate boosting the count, rejection and edit, unknown id, My Reports signed out.

## Phase 8: X publishing queue (FR-5) ✅

- [x] `services/x`: OAuth 1.0a signing (verified against X's documented example), v2 chunked media upload (`/2/media/upload/initialize` → `append` × 4 MB segments → `finalize` → `STATUS` polling for video), `POST /2/tweets` with media and `reply.in_reply_to_tweet_id`. 429/5xx are retryable (honouring `x-rate-limit-reset`); other 4xx dead-letter
- [x] Job runner: atomic claim with a 5-minute lease (expired leases are reclaimable; a late worker can't settle a job it lost), exponential backoff with jitter (1 min → 1 h), dead-letter after `max_attempts`; deferrals (quiet hours, cap) don't use up attempts
- [x] `publish_report`: the tweet is written at publish time with the last 20 posts for the near-duplicate check; the report is claimed before posting (no double posts) and released if posting fails; media goes out as X-friendly Cloudinary renditions (faces pixelated when flagged; 1 video or up to 4 images)
- [x] `escalation_reply`: waits for the original post, then replies on the thread tagging Tier 3 + the local body with short varied text; replies are recorded on the report
- [x] Guardrails: **daily cap** (settings, default 5; dry-run posts count too), quiet hours 23:00–07:00 IST plus jitter, a final URL check before anything reaches X. Ramp-up is done by raising the cap in the admin console
- [x] `/api/jobs/process` (GET/POST) protected by `Authorization: Bearer $CRON_SECRET` (constant-time compare), drains up to 5 jobs in a 45 s budget; `vercel.json` cron every 5 minutes
- [x] **Dry-run** unless all four OAuth keys are set **and** `X_PUBLISH_MODE=live`: posts are stored with `x_dry_run: true` and a `dryrun-…` id

**Tests:** OAuth base string and signature vector, percent-encoding, chunked upload sequence (image, 3-segment video with processing polls, failed processing) via MSW, post body, 429/403 classification, publishers (URL refusal, video-alone and 4-image rules), IST quiet hours/day boundaries, backoff curve, 8 workers racing for 1 job, lease expiry, dead-lettering, deferral accounting, publish (dry-run, recent posts, quiet hours, daily cap incl. yesterday, AI down, X 403, URL never posted, privacy media), escalation (waits, live reply with Tier 3, dry-run, resolved), and cron auth.

## Phase 9: Public map and leaderboard (FR-6) ✅

- [x] `/map`: MapLibre with client-side clustering; pins coloured by status (open = queued/published, escalated, resolved) and sized by report count; clusters zoom in on click; popups load `GET /api/reports/:id` and are built with DOM APIs (no HTML injection); X link only for real posts
- [x] Filters: issue type, corporation, status toggles (at least one stays on); `GET /api/map/reports?bbox=…` with `$geoWithin`, `_id` cursor pagination (500 per page, up to 4 pages), short public CDN cache, 120/min rate limit; refetches on pan/zoom (debounced)
- [x] Leaderboard by corporation and ward: open, resolved, resolution rate (server-rendered)
- [x] Fixed a theme-toggle hydration mismatch found while checking dark mode screenshots

**Tests:** bbox inclusion/exclusion, rejected never shown, type/status/corporation filters, cursor paging without repeats, leaderboard aggregation, API validation (6 bad queries) and caching, public report endpoint, filter component (never zero statuses), leaderboard table, Playwright map load (pins, canvas, leaderboard, no console errors) and status filtering.

## Phase 10: Hidden admin console ✅

- [x] `proxy.ts` rewrites `/${ADMIN_ROUTE_SLUG}` to the internal `/x-admin` route (with `X-Robots-Tag: noindex`) and answers a hard 404 to anyone requesting `/x-admin` directly; unknown URLs stay real 404s. The page **and every server action** call `requireAdmin()`: Clerk user with a **verified** email in `ADMIN_ALLOWED_EMAILS`, otherwise `notFound()`. Not in nav, sitemap or robots
- [x] Tabs: **Publish queue** (status, errors, run now, cancel, recent posts incl. dry-run text and escalation replies), **Auto-rejected** (code, confidence, text, media, override → routed and queued), **Duplicate merges**, **Reports** (resolve, take down — also cancels a pending post), **Authorities** (inline edit/add; unverified listed first and flagged), **Settings** (cap, confidence, quiet hours, jitter, escalation counts, fixed votes, per-category dedup radius/window), **Audit log**
- [x] Every mutation is validated (zod) and written to `audit_log` (actor, action, target, changed fields)
- [x] Each cron run purges Cloudinary media of rejected reports older than 7 days (batches of 20; a report is marked purged only when every asset is gone)

**Tests:** proxy routing table, verified/allowlisted email rules, server actions return 404 for non-admins and change nothing, requeue/retry/cancel/moderation, authority create/update diff and validation, settings round-trip and validation, purge (7-day boundary, accepted media untouched, Cloudinary failure retried), and Playwright: `/x-admin` and unknown paths are 404, the slug shows anonymous visitors "not found" with `noindex`, and the slug never appears in public pages. _Not covered automatically:_ the signed-in admin UI itself (needs a real Clerk admin session).

## Phase 11: Hardening and launch prep ✅

- [x] Security headers (nosniff, frame DENY, referrer, permissions, HSTS in prod) and a CSP set through Clerk's middleware; JSON bodies capped at 16 KB; a build-time check that no secret value or the admin slug ends up in `.next/static`; logs carry error messages and token counts only, never report text or user data
- [x] Error boundaries (`error.tsx`, `global-error.tsx`), a not-found page, and an axe pass on mobile and desktop in light and dark themes
- [x] `sitemap.ts` / `robots.ts` (public routes only; the admin path is never mentioned)
- [x] README: setup, env vars, seeding, cron (including the Vercel Hobby limit), X ramp plan, testing and `test:live`
- [x] Week 4 soft-launch checklist written in the README. Running it needs real reports in the field.

**Tests:** `readJson` size limits (unit); Playwright axe checks on `/`, `/map`, `/my-reports` and an unknown report (desktop and Pixel 7, plus dark mode), security headers and CSP, robots and sitemap; `pnpm check:bundle`. _Known exception:_ white text on the brand blue (#1D9BF0) is about 3.0:1, below AA for normal text, so `.bg-primary` is excluded from the contrast rule until the brand colour is decided.

---

## Definition of done (whole app)

- All PRD FRs (1–6), Section 4 pipeline, Section 6 schema, and Section 7 guardrails implemented
- `pnpm verify` (lint, typecheck, unit, integration, e2e) green
- `pnpm test:live` run once successfully against your real Claude, Cloudinary, and Mongo
- X publishing proven in dry-run; switches to live the moment X keys are added
