# Architecture and product behavior

## Core call model

Whoisit supports random roulette calls and authenticated direct friend calls. Media is WebRTC; orchestration is Socket.IO. TURN configuration is provided by production environment values.

The web/backend retain legacy roulette support, but native iOS and Android store builds must not expose or automatically enter random/anonymous matching. Their store-safe product scope is authenticated friend/direct calls only.

Important socket events include:

- Roulette: `match:waiting`, `match:found`, `peer:ended`.
- Direct: `direct:call`, `direct:outgoing`, `direct:incoming`, `direct:accept`, `direct:accepted`, `direct:decline`, `direct:declined`, `direct:cancel`, `direct:cancelled`, `direct:unavailable`, `direct:missed`.

The backend owns call identity, participant authorization, busy state, outcome persistence, and push delivery. Direct calls require friendship and must honor blocks. `peer:ended` can arrive late; clients must not let a stale peer/call event tear down a newer call. Payload changes must be compatible with older installed clients.

`CallLog` is stored per participant with direction and outcomes such as ringing, answered, missed, declined, cancelled, unanswered, and busy. Do not add a completed call to system history by synthesizing a late incoming call after it ended.

## Native incoming-call behavior

### iOS

- PushKit VoIP push wakes the app for incoming calls; CallKit owns the system incoming-call UI and system call history.
- A foreground incoming call is also registered with CallKit immediately.
- While the app is open, retain the animated/colored in-app call background but hide the duplicate custom answer/decline card; system CallKit supplies call controls.
- Disable the idle timer only while a call is active and restore it on every teardown path.
- Cancellation before answer must end the matching CallKit call and clear pending in-app state.

### Android

- Firebase/FCM is required for Android pushes, including incoming calls and social notifications. The Firebase project is not merely a Chrome web-push profile.
- Incoming/cancellation handling lives in `WhoisitFirebaseMessagingService.kt`; foreground/socket behavior also lives in `MainActivity.kt`.
- Cancellation must remove the matching notification and must not terminate a newer call.

### Web/PWA

- The web version keeps its own incoming caller card with answer/decline controls.
- PWA/service-worker caches can make a recently deployed UI appear stale. Check a hard reload or private window before diagnosing production as unchanged.

## Identity and social graph

- Authentication supports provider accounts, mobile session exchange, and optional phone verification/contact lookup. Sber login exists historically but is currently disabled; inspect code and current requirements before re-enabling.
- Public profiles use stable `shareId` links: `/u/:shareId`.
- Friendship requests support send, accept, reject, and sender cancellation. Accepted friendship is stored in both directions as two `Friendship` rows.
- Removing a friend deletes both directions.
- Cancelling a request must send a cancellation push so the receiver removes the original request notification.
- Rejecting sends a rejection push; accepting sends an acceptance push.
- Blocking removes friendship/pending requests, prevents relevant interaction, and is reversible through the blocked-users list.
- Users can report another user. Reports are visible only in web admin.

## Notifications

- APNs service handles iOS alert pushes and VoIP pushes; FCM service handles Android.
- Store tokens per user, distinguish normal iOS and VoIP tokens, and remove invalid tokens on provider errors where supported.
- Push payload `type` values are client contracts. Search all three clients before renaming or adding one.
- For an actionable notification, define its inverse: cancellation/removal, stale-event guard, and deep-link behavior.

## Admin and production

- Admin is web-only at `/admin`; backend endpoints are under `/api/admin`.
- Admin login uses a signed HttpOnly, Secure, SameSite=Strict session cookie. Credentials and signing secret come from `ADMIN_LOGIN`, `ADMIN_PASSWORD`, and `ADMIN_SESSION_SECRET`.
- Reports have open/reviewed/dismissed states. Keep admin data and controls out of native apps and public APIs.
- A push to backend/web `main` triggers `.github/workflows/deploy.yml`: build/push backend and frontend images, upload deployment files, write server environment from GitHub Secrets/Variables, run migrations, and restart services. Inspect the current workflow before relying on this summary.

## Database

Prisma models include users, OAuth accounts, socket sessions, phone verification, iOS/VoIP/Android push tokens, friend requests, bidirectional friendships, call logs, blocks, and reports. Add schema changes through a checked-in migration; production deploy uses `prisma migrate deploy`. Avoid `prisma db push` for production evolution.
