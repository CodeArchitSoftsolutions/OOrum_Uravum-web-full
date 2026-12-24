# Security Changes — Oorum Uravum

All changes preserve existing UI/UX, URLs, API contracts and business logic. The session token is still returned in login/register/Google responses (`token` field) for backward compatibility, but the web client no longer stores or needs it.

## Authentication migration (localStorage → HttpOnly cookie)

### Backend

- `backend/src/lib/frontendUserAuth.ts`
  - New `oorum_session` cookie helpers: `setFrontendSessionCookie`, `clearFrontendSessionCookie`, `getFrontendSessionToken`.
  - Cookie flags: `HttpOnly`, `Secure` (production only, so `http://localhost` dev keeps working), `SameSite=Lax`, `Path=/`, `Max-Age=7d` (matches JWT `expiresIn: '7d'`).
  - `resolveFrontendUser` now accepts the cookie **or** the legacy `Authorization: Bearer` header (Bearer checked first).
- `backend/src/routes/frontendAuth.ts`
  - `respondWithFrontendUser` (register verify, Google sign-in, change-password) and `/login` now also set the session cookie.
  - New `POST /public-auth/logout` — clears the cookie; idempotent, no auth required.
  - `GET /public-auth/me` re-issues the cookie when a legacy Bearer token is presented → transparent migration of existing sessions.
- `backend/src/index.ts`
  - CSRF defense-in-depth: non-GET `/api/*` requests with a disallowed `Origin` header → 403 (same allowlist as CORS). Missing `Origin` allowed for non-browser clients.

### Frontend

- `frontend/src/contexts/UserAuthContext.tsx` — rewritten:
  - All auth calls use `credentials: 'include'`; `user_token` is never written to storage.
  - On load: tries cookie session via `GET /public-auth/me`; falls back to a legacy `localStorage` Bearer token once (which the backend converts to a cookie), then clears stale keys.
  - `logout()` calls `POST /public-auth/logout` and clears local state.
  - `user_data` (non-sensitive profile) is still cached in `localStorage` for UI display.
- `frontend/src/app/profile/page.tsx`, `submit-obituary/page.tsx`, `components/article/CommentsSection.tsx`, `components/obituary/TributesSection.tsx`
  - Auth gating switched from `token` → `user`; requests send `credentials: 'include'` plus a Bearer header only while a legacy token exists.
  - Obituary submission now posts directly to `${API_URL}/obituaries/submit` (the `/api/obituaries/submit` Next proxy could not carry the api-domain cookie).
- `frontend/src/app/privacy/page.tsx` — privacy policy updated: session now described as a secure HttpOnly cookie; localStorage only for non-sensitive preferences.

## Upload content validation

- New `backend/src/lib/imageUpload.ts`: `isValidImageUpload()` (sharp-based magic/format verification + dimension caps) and `validateUploadedImages()` middleware.
- `backend/src/routes/obituaries.ts`: validation applied after multer on all four upload paths (`photo`, `image`, `poster`, `posterPhoto`).
- `backend/src/routes/media.ts`: buffer validated before anything is written to disk.

## HTTP security headers (frontend)

- `frontend/next.config.ts`: all routes now send `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `X-Frame-Options: SAMEORIGIN`, and `Content-Security-Policy-Report-Only` covering self, the API domain, Google sign-in/Analytics, YouTube/Vimeo/Dailymotion embeds, fonts, and `blob:`/`data:` images.

## Dependencies

- `npm audit fix` applied in all three apps.
- `frontend`, `publisher-dashboard`: `next` + `eslint-config-next` `16.2.4` → `16.5.3` (exact pins kept).
- `backend`: `sharp` `^0.34.5` → `^0.35.6`; `prisma`/`@prisma/client` pinned `6.19.3`; npm `overrides.mariadb = ^3.5.6` (fixes nested vulnerable 3.4.5 under `@prisma/adapter-mariadb`).
- `backend/.env.example`: documented optional `FRONTEND_JWT_SECRET`.

## Lint fixes (new react-hooks rules from eslint-config-next 16.5)

- `profile/page.tsx`, `submit-obituary/page.tsx`, `TributesSection.tsx`: deferred effect-time `setState` calls by one tick; moved `applyObituaryToForm` above the effect that uses it.

## Tests

- `backend/src/lib/frontendUserAuth.test.ts`: +5 tests covering cookie auth, mixed cookie headers, Bearer precedence, invalid cookie, no credentials.
- `backend/src/routes/obituaries.test.ts`: upload fixtures changed from fake buffers to real PNG/JPEG generated via sharp (required by content validation).
- `backend/src/routes/media.test.ts`: sharp mock extended with `metadata()`.
- `backend/vitest.config.ts`: `MEDIA_UPLOAD_PATH` provided via `test.env` (fixes two pre-existing env-dependent file failures).
