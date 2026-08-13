# Development workflows

## Backend and web

From `/Users/freefaint/dev/whoisit`:

```sh
docker compose up -d
pnpm install
pnpm --filter backend prisma:gen
pnpm dev
```

Default development URLs are frontend `http://localhost:5173` and backend `http://localhost:3000`. Copy `apps/backend/.env.example` to ignored `apps/backend/.env` when local configuration is absent; never commit it.

Validation:

```sh
pnpm --filter backend build
pnpm --filter frontend build
```

For Prisma changes, add a migration under `apps/backend/prisma/migrations`, regenerate the client, build the backend, and inspect SQL for destructive operations.

## Android

From `/Users/freefaint/AndroidStudioProjects/whoisit`:

```sh
./gradlew assembleDebug
```

Use the appropriate test task when tests cover the change. Release signing depends on ignored `keystore.properties`; do not manufacture or commit signing material. `google-services.json` and Firebase configuration require special care: inspect tracking and secret policy before modifying them.

## iOS

From `/Users/freefaint/dev/ios/whoisit/whoisit`, discover the current scheme before building:

```sh
xcodebuild -project whoisit.xcodeproj -list
xcodebuild -project whoisit.xcodeproj -scheme whoisit -sdk iphonesimulator -configuration Debug build CODE_SIGNING_ALLOWED=NO
```

Adjust destination/scheme to the project output. CallKit, PushKit, APNs entitlements, background execution, microphone/camera permissions, and real-device behavior cannot be fully proven by a simulator build.

For Yandex MapKit, verify the key is present in the signed app's expanded `Info.plist`, call `onStart`/`onStop` with the application lifecycle, and capture a physical-device console when tiles are blank. `Forbidden: Invalid api key` is an authorization failure, not a rendering problem. For development-signed iOS builds, allow the full `application-identifier` entitlement (`TEAMID.bundle.id`) in the Yandex key restrictions as well as the bundle ID used by release builds. Keep the actual key only in ignored configuration.

For PiP changes, install a signed build on two physical iPhones and test foreground local-only PiP, background composite PiP, return to foreground, camera/self-preview hiding, remote hangup while backgrounded, and minimizing the app after a completed call. A successful simulator build does not prove system PiP lifecycle behavior.

## Cross-platform change checklist

1. Update backend contract first when required.
2. Update web, iOS, and Android consumers or document why a client is intentionally unaffected.
3. Search event names, REST paths, DTO fields, push types, and deep links across all repositories.
4. Build every touched repository.
5. Manually reason through old-client compatibility and duplicate/stale delivery.
6. Check `git diff --check`, `git status --short`, and diffs for credentials.

For native release/store work, also follow [store-review.md](store-review.md) and the platform review packets.

## Git and deployment

- Each root has independent history. Commit only files belonging to that repository.
- Never commit or push unless explicitly requested.
- When asked to commit/push a cross-platform feature, validate and push each affected repository, then report each commit hash.
- A backend/web push to `main` can deploy production automatically. Before pushing, verify migrations, environment-variable names, backward compatibility, and health-impacting changes.
- After a requested deployment, inspect the workflow result and perform narrow read-only production checks. Do not print secrets or authenticated cookies.

## Known failure modes

- The current production workflow stops the single backend container before migration. Any backend/web push therefore interrupts Socket.IO signaling; do not describe it as zero-downtime or trigger it during active calls until the deployment is changed to a draining/blue-green design. Android and iOS repository pushes do not run this workflow.
- Duplicate system and custom incoming-call UI in foreground.
- Incoming call remains visible after caller cancels before connection.
- Late `peer:ended` or cancellation tears down a subsequent call.
- Both peers drop immediately after answer because call identifiers/state diverge or stale teardown wins.
- iOS idle timer remains disabled after an exceptional teardown.
- Call history receives a late synthetic call instead of the original CallKit lifecycle.
- Push notification is delivered but its cancellation counterpart is missing.
- Web appears unchanged because the PWA service worker cached an older bundle.
- Backend deploy breaks older mobile builds after an incompatible socket/push payload change.
- Friendship/block changes update one directional row but leave the reciprocal relation or pending request behind.
- Local builds pass while APNs/FCM, entitlements, TURN, migrations, or production secrets are misconfigured.
