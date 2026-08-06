# Repository map

## Local roots

| Area | Repository root | Main code |
| --- | --- | --- |
| Backend + web/PWA + deploy | `/Users/freefaint/dev/whoisit` | `apps/backend`, `apps/frontend`, `deploy`, `.github/workflows` |
| iOS | `/Users/freefaint/dev/ios/whoisit/whoisit` | `whoisit/*.swift`, `whoisit.xcodeproj` |
| Android | `/Users/freefaint/AndroidStudioProjects/whoisit` | `app/src/main`, `app/build.gradle.kts` |

These are separate Git repositories. A cross-platform change may require separate commits and pushes.

## Product and runtime

- Production origin: `https://whoisit.site`.
- Bundle/application id: `ru.net.whoisit` on Android; verify the current Xcode project for iOS identifiers and signing.
- Backend: Node 20+, NestJS, Socket.IO, Prisma/PostgreSQL, Redis, APNs, Firebase Admin/FCM.
- Web: React 18, TypeScript, Vite, Socket.IO client, PWA.
- iOS: SwiftUI, WebRTC, Socket.IO, PushKit/APNs, CallKit, universal links.
- Android: Kotlin, view binding, WebRTC, Socket.IO, Firebase Messaging, app links; min SDK 26 and target SDK 36 at the time this reference was written.

## High-value entry points

- Backend composition: `apps/backend/src/app.module.ts`
- Socket and call state machine: `apps/backend/src/signaling/signaling.gateway.ts`
- Call history/outcomes: `apps/backend/src/calls/`
- Auth/session/providers: `apps/backend/src/auth/`
- Friends, blocks, reports: `apps/backend/src/friends/`
- APNs/VoIP pushes: `apps/backend/src/notifications/apns.service.ts`
- Android FCM pushes: `apps/backend/src/notifications/fcm.service.ts`
- Data model/migrations: `apps/backend/prisma/`
- Web app and admin UI: `apps/frontend/src/App.tsx`
- Web WebRTC: `apps/frontend/src/webrtc.ts`
- iOS app/PushKit/CallKit: `whoisit/whoisitApp.swift`
- iOS call state: `whoisit/RouletteViewModel.swift`
- iOS socket contract: `whoisit/SocketSignaling.swift`
- iOS WebRTC: `whoisit/RTCClient.swift`
- Android UI/call state/socket: `app/src/main/java/ru/net/whoisit/MainActivity.kt`
- Android API/session: `app/src/main/java/ru/net/whoisit/WhoisitApi.kt`
- Android notifications: `app/src/main/java/ru/net/whoisit/WhoisitFirebaseMessagingService.kt`
