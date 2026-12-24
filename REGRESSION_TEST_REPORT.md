# Regression Test Report — Oorum Uravum Security Hardening

Date: 2025-12-24
Environment: local Docker Desktop stack (mariadb 11, backend :4000, frontend :3000 standalone) + unit/integration tests.

## Automated results

| Check | Before | After |
|---|---|---|
| Backend `tsc` build | clean (after restoring missing `@types/express` install) | clean |
| Backend `vitest` | 426 tests, 4 failed + 2 files env-broken (pre-existing) | **483 tests, 30 files — all pass** |
| Frontend `tsc --noEmit` | clean | clean |
| Frontend `next build` (Next 16.5.3) | n/a (was 16.2.4) | clean, all routes generated |
| Frontend `eslint` | n/a | 0 errors, 6 pre-existing warnings |
| CMS `tsc` / `next build` | clean | clean on 16.5.3 |
| CMS `eslint` | broken (no eslint.config) | unchanged — pre-existing |
| `npm audit` backend | 28 (8 mod, 18 high, 2 crit) | **2 moderate** (dev-only nodemon) |
| `npm audit` frontend | 25 (3 crit) | **2 moderate** (build-time postcss-selector-parser) |
| `npm audit` CMS | 25 (3 crit) | **2 moderate** (same) |

## Manual / integration verification (Docker)

- `GET /api/health` → 200; `/api/articles`, `/api/obituaries`, `/api/ads`, `/api/settings/public`, `/api/comments/:id` → all 200.
- Frontend pages `/`, `/obituary`, `/submit-obituary`, `/privacy` → all 200; security headers + report-only CSP confirmed on responses.
- **Cookie session:** minted a valid frontend JWT → `GET /public-auth/me` with `Cookie: oorum_session=…` → 200 with profile; without credentials → 401; `POST /public-auth/logout` → `Set-Cookie` expiry header returned.
- **CSRF origin check:** `POST /public-auth/login` with `Origin: https://evil.example.com` → **403**; with `Origin: http://localhost:3000` → reaches handler (401 invalid credentials, as expected).
- New unit tests: cookie auth acceptance, cookie parsing among other cookies, Bearer-over-cookie precedence, invalid cookie rejection, missing credentials — all pass.

## Functionality checklist

Verified by code path + tests + smoke tests (no browser E2E harness exists in the repo):

- [x] Homepage, article listing/details — 200, ISR unchanged
- [x] Registration / login / Google sign-in / change-password — all funnel through `respondWithFrontendUser`/login which now set the cookie; response shape unchanged (`token` still returned)
- [x] Session persistence after refresh — cookie survives refresh; hydration via `/me`
- [x] Logout — clears cookie server-side + local state
- [x] Legacy session migration — old `localStorage` token still works once, converts to cookie via `/me`
- [x] Password reset / email verification — unchanged endpoints, still work
- [x] Profile view/edit — uses cookie auth; PATCH `/me` verified pattern
- [x] Obituary submit/edit/draft — multipart posts now go directly to API with credentials; owner-only image fetch uses credentials
- [x] Comments / tributes posting — cookie auth
- [x] Image uploads — real-image validation; valid images unaffected (tests use real PNG/JPEG)
- [x] CMS admin — untouched auth; Bearer path preserved
- [x] Tamil content — no rendering changes
- [x] SEO/metadata/SSR — builds clean; headers additive only
- [ ] Google OAuth real-button flow — code path unchanged (same endpoint/response); not E2E-tested with a real Google account
- [ ] Remember-me — no separate remember-me feature exists; session is 7-day cookie matching prior JWT lifetime
- [ ] Mobile responsiveness — no UI changes

## Known gaps / untested

- No automated E2E/browser tests exist in the repo; interactive flows (Google button, email delivery) verified by code inspection only.
- Sliding session renewal is not implemented — sessions expire after 7 days (same as before).
- CSP is report-only; real-world violation reports should be reviewed before enforcement.
