# Native iOS VK authentication

`POST /api/vk/ios-session` exchanges a VK SDK authorization code for a Whoisit session.
The iOS client is fixed to `54626428`; `VK_CLIENT_ID`/`VK_CLIENT_SECRET` remain unchanged
for existing browser/Android clients. `VK_IOS_CLIENT_SECRET` comes from GitHub secret
`OAUTH_VK_IOS_KEY`. Never put the actual value in tracked files.

Input: `code`, `state`, `codeVerifier`, `deviceId`, `redirectUri`, optional `linkCode`.
Only the SDK's `vk54626428://vk.ru/blank.html` redirect (including its original query)
is accepted. VK code exchange verifies the client and PKCE; response state and user ID
are checked. The profile is fetched server-side using the same iOS client. Existing
VK account persistence is shared with browser login; no migration or new user-ID
namespace is introduced. A link code must be authenticated, unexpired and one-use.

Checks:

```sh
pnpm --filter backend build
node --test apps/backend/scripts/test-vk-native-auth.cjs apps/backend/scripts/test-ios-oauth-routing.cjs apps/backend/scripts/test-apns-bundle.cjs apps/frontend/scripts/test-universal-links.cjs
```

## Emergency deployment 2026-09-08 11:04 UTC

Production backend image `whoisit-backend:vk-ios-20260908` was built on the previous
production image with only compiled auth modules replaced. No DB schema, call code,
frontend source or unrelated local edits were deployed. Redis active/pending call
counts were both zero before replacement. Health and malformed-input rejection passed.
Full native VK login remains unverified pending a connected physical iPhone.

Production `/var/www/whoisit/vk-native.override.yml` selects this image and reads the
separate mode-0600 `vk-native.env` using Compose's second `--env-file`. Both are local
deployment artifacts, not secrets committed to Git. Source changes must be committed
and included in the next normal release to avoid reverting this hotfix. GitHub's new
secret is already configured, and tracked workflow/Compose changes inject it.

Rollback: use the previous image and the original `.env`/Compose configuration without
the override; this disables the new native endpoint but retains legacy auth. Avoid
replacing the backend during active calls. Do not remove the override before a normal
image containing these source changes is deployed.
# App Review follow-up — 2026-09-08

iOS 1.2 (18) was submitted at 14:33 Moscow, submission
`ab24eca1-9d01-45f9-b691-3507c8727269` (Waiting for Review). Owner waived the unavailable
physical-device verification; native VK success is still not proven on a phone.

RU/EN `LegalPages.tsx` now discloses VK ID device identifiers and login analytics.
App Store Product Interaction purposes include Analytics + App Functionality.
The published privacy page was isolated from stale PWA navigation fallback using
`/privacy/index.html` and `/assets/privacy-vkid-20260908.js`; files and previous/new
service workers are in `/var/www/whoisit/hotfix-backups/20260908-vk-privacy/`.
`vite.config.ts` excludes legal URLs from SW navigation fallback for future builds.
Browser verification passed for RU/EN policy including the VK ID paragraph.

These are targeted live-container patches, not a normal CI release. Before the next
normal deployment, include the native auth source, deployment secret wiring, legal
text, and service-worker change; otherwise the next image may revert this hotfix.
Do not deploy unrelated dirty frontend changes as part of this release.
