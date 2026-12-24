# Security Audit — Oorum Uravum

Date: 2025-12-24
Scope: `frontend` (Next.js public site), `publisher-dashboard` (Next.js CMS), `backend` (Express + Prisma + MariaDB). Production: cPanel zip-swap deployment at oorumuravum.com.

## Confirmed findings

### SEC-1 — Session JWT stored in `localStorage` (HIGH — fixed)

- **Component:** `frontend/src/contexts/UserAuthContext.tsx`
- **Root cause:** Login, registration, Google sign-in and password change stored the session JWT in `localStorage` keys `user_token` / `user_data` and sent it as `Authorization: Bearer` on every authenticated call. Any XSS payload could exfiltrate a 7-day token; tokens were also readable by any script on the page.
- **Correction:** Sessions now use an `HttpOnly`, `Secure` (production), `SameSite=Lax` cookie named `oorum_session` set by the API on `api.oorumuravum.com`. `localStorage` no longer stores the token (only non-sensitive `user_data` for UI). Bearer auth remains accepted server-side for backward compatibility and is used once per session to migrate pre-existing logins (`GET /public-auth/me` re-issues the cookie). All client calls use `credentials: 'include'`. New `POST /public-auth/logout` clears the cookie.

### SEC-2 — No CSRF layer for cookie-authenticated mutations (MEDIUM — fixed)

- **Component:** `backend/src/index.ts`
- **Root cause:** Once cookie auth exists, cross-site POSTs could carry the session cookie. `SameSite=Lax` already blocks cross-site sends; added a second layer: non-GET `/api/*` requests with an `Origin` header that is not an approved first-party origin are rejected with 403. Requests without `Origin` (non-browser clients) are unaffected.

### SEC-3 — Upload MIME type trusted without content verification (MEDIUM — fixed)

- **Components:** `backend/src/routes/obituaries.ts`, `backend/src/routes/media.ts`
- **Root cause:** Multer `fileFilter` only checked the client-supplied `Content-Type`. A renamed non-image file could be stored/encrypted as an "image".
- **Correction:** New `src/lib/imageUpload.ts` verifies actual bytes with `sharp` (`isValidImageUpload` / `validateUploadedImages` middleware): format must match the claimed MIME, dimensions capped (12 000 px, 64 MP input limit). Applied to all obituary upload paths (`photo`, `image`, `poster`, `posterPhoto`) and the media library upload. Category icons were already validated + re-encoded to PNG via `categoryIconUpload.ts`.

### SEC-4 — Outdated dependencies with known CVEs (MEDIUM — partially fixed)

- **Components:** all three apps.
- **Before:** backend 28 audit findings (incl. critical dev-server `vite` issues), frontend/CMS 25 each (incl. critical `next` advisories, `sharp` libvips/libheif CVEs).
- **Correction:** `npm audit fix` (semver-safe) + deliberate upgrades: `next`/`eslint-config-next` 16.2.4 → 16.5.3 (frontend, CMS), `sharp` 0.34 → 0.35.6 (backend), `mariadb` pinned to ^3.5.6 via npm `overrides` (clears the nested 3.4.5 copy under `@prisma/adapter-mariadb`).
- **After:** backend 2 moderate (dev-only `nodemon`/`minimatch`), frontend/CMS 2 moderate each (`postcss-selector-parser` via `@tailwindcss/typography`, build-time CSS parsing only).

## Existing controls verified (no change needed)

- Helmet CSP, CORP, HSTS on the API; CORS restricted to first-party origins with `credentials: true`.
- Public rate limiter (100/min) on `/api`, stricter auth/upload limiters, per-endpoint auth limiter (10/15 min).
- bcrypt cost 12, 5-attempt lockout (30 min), email verification, password-reset tokens, `passwordChangedAt` JWT invalidation.
- Zod validation + `sanitizeText`/`sanitizeHtml` (DOMPurify) on user content; audit logging of auth events (no secrets logged).
- CMS auth uses a separate JWT secret domain; frontend tokens cannot be used as CMS tokens (and vice versa).
- Category icon uploads sanitized (DOMPurify) and re-encoded to PNG; media variants generated via sharp; filenames are `crypto.randomUUID()`.
- Error responses use a consistent `{ error: { code, message } }` shape; no stack traces in production.

## Remaining concerns

- `next` 16.5.3 still reports 2 moderate findings via `@tailwindcss/typography` → `postcss-selector-parser` (build-time only; fix requires a breaking typography plugin bump — deferred).
- `nodemon`/`minimatch` moderate findings are dev-only.
- JWT sessions are stateless: no server-side revocation list. Logout clears the cookie; a stolen token remains valid until expiry (max 7 days) or `passwordChangedAt` invalidation. A token denylist would be a future improvement.
- Password-reset links carry a token in the URL query (`/reset-password?token=`) — standard for emailed links; tokens are single-use and expire.
- CMS (`publisher-dashboard`) has no ESLint config — `npm run lint` fails there (pre-existing).
- CSP is report-only on the frontend; enforcement should follow after reviewing violation reports.
