# Deployment Guide — Security Hardening Release

## What changed operationally

1. **API now sets an `HttpOnly` session cookie** (`oorum_session`) on login/register/Google/change-password. Frontend calls already send `credentials: 'include'`.
2. **Cookie domain:** set by `api.oorumuravum.com` (host-only). Works because frontend and API are same-site (`SameSite=Lax` allows same-site subdomain requests).
3. **CORS/CSRF:** unchanged CORS allowlist; new Origin check rejects cross-origin mutations.
4. **No database migrations.** No env vars required. `FRONTEND_JWT_SECRET` remains optional.
5. Frontend + CMS bumped to Next.js 16.5.3 — rebuild both.

## Deploy order (backend first, then frontend)

Backend must go live **before or with** the frontend: the new frontend relies on the cookie being set/accepted, while the new backend still accepts legacy Bearer tokens — either order is safe, but backend-first avoids a window where cookie sessions can't authenticate.

### 1. Backend

```bash
npm ci --omit=dev   # or full npm ci for build
npm run build
# package + deploy via scripts/package-apps.sh backend  (existing zip-swap flow)
```

Verify:

```bash
curl -s -o /dev/null -w '%{http_code}' https://api.oorumuravum.com/api/health   # 200
curl -s -D- -o /dev/null -X POST https://api.oorumuravum.com/api/public-auth/login \
  -H 'Content-Type: application/json' -H 'Origin: https://oorumuravum.com' \
  -d '{"email":"<test>","password":"<test>"}' | grep -i set-cookie               # oorum_session=…; HttpOnly; Secure; SameSite=Lax
```

### 2. Frontend + CMS

Package/deploy `frontend` and `publisher-dashboard` with the existing `scripts/package-apps.sh` flow (run sequentially — they share `.clouddeploy-artifact`).

Verify:

- Homepage, `/obituary`, `/submit-obituary`, `/profile`, `/privacy` return 200.
- Response headers include `Content-Security-Policy-Report-Only`, `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`.
- Sign in → browser DevTools → Application → Cookies shows `oorum_session` on `api.oorumuravum.com` marked HttpOnly; `localStorage` has **no** `user_token`.
- Refresh page → still signed in. Sign out → cookie cleared, signed out.

## Session migration strategy

- Existing users with a valid `localStorage` token: on next page load the frontend calls `/me` with the Bearer token; the backend validates it and re-issues it as the HttpOnly cookie. The stored token is then deleted. No user action needed; sessions survive the deploy.
- Expired/invalid stored tokens are cleared automatically; user simply logs in again.
- Old API clients that only send Bearer keep working (server accepts both).

## Environment configuration

No new required variables. Optional:

- `FRONTEND_JWT_SECRET` — dedicated signing secret for user sessions (see `backend/.env.example`).
- `NODE_ENV=production` must be set for `Secure` cookies (already the case).

## Rollback

1. Redeploy the previous backend zip (rollback dirs `api_prev_*` already exist on the server from prior deploys; keep the current one as `api_prev_security`).
2. Redeploy the previous frontend zip.
3. Cookie sessions issued during the window remain valid JWTs — the old backend ignores cookies and old frontend uses Bearer again; users may need to log in once if localStorage was cleared.

## Post-deployment checklist

- [ ] Login (password) sets `oorum_session` cookie and signs in
- [ ] Google sign-in works and sets the cookie
- [ ] Registration + email verification flow completes
- [ ] Password reset request + confirm-link flow works
- [ ] Profile page loads and saves edits
- [ ] Obituary submit (new + edit + draft) works, including photo upload
- [ ] Comments and obituary tributes post while signed in
- [ ] Logout signs out and clears the cookie
- [ ] CMS login/dashboard unaffected
- [ ] Review browser console for CSP report-only violations after a day of traffic; tune the policy before enforcing
