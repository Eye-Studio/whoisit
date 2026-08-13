# Native store review

## Non-negotiable product scope

- Present iOS and Android as one-to-one audio/video calling between authenticated, mutually accepted friends.
- Keep anonymous/random/Chatroulette-style matching unreachable and never mention it in native store metadata. Apple Guideline 1.2 says apps used primarily for random or anonymous chat do not belong on the App Store.
- Require acceptance of current Terms before social features or calls. Current version is `2026-08-05`; backend stores `termsAcceptedAt` and `termsVersion`. Native clients enforce immediately. Backend rejects direct calls unless both users accepted only when `ENFORCE_CURRENT_TERMS=true`; keep it false during old-client rollout, then enable deliberately.
- Keep distinct Report and Block actions, an unblock list, working admin moderation, and published developer contact/support.
- Target adults only (18+ product policy). Never select Families/children. Answer age/content questionnaires honestly for live user-to-user video, chat/communication, and UGC.

Official policy sources:

- Apple Review Guidelines: https://developer.apple.com/app-store/review/guidelines/
- Apple account deletion: https://developer.apple.com/support/offering-account-deletion-in-your-app/
- Apple age rating: https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating/
- Apple privacy manifests: https://developer.apple.com/documentation/bundleresources/privacy-manifest-files
- Google UGC: https://support.google.com/googleplay/android-developer/answer/9876937
- Google account deletion: https://support.google.com/googleplay/android-developer/answer/13327111
- Google Data Safety: https://support.google.com/googleplay/android-developer/answer/10787469
- Google app access: https://support.google.com/googleplay/android-developer/answer/9859455
- Google target API: https://support.google.com/googleplay/android-developer/answer/11926878

Re-check official sources on every submission because store rules change.

## Public URLs

Deploy and verify without login, geo restriction, or PDF download:

- Privacy: `https://whoisit.site/privacy`
- Terms: `https://whoisit.site/terms`
- Support/contact form: `https://whoisit.site/support`
- External deletion request: `https://whoisit.site/account-deletion`

The in-app account deletion remains the primary immediate path. The external deletion form exists for Google Play and users without an installed/accessibile app. Support requests are visible in web admin.

## Reviewer identities

- Backend endpoint: `POST /api/review-session` with `{login,password}`; it returns `{sid,cookieName}` for native session storage.
- Credentials exist only when all four server variables are configured: `REVIEW_ACCOUNT_A_LOGIN`, `REVIEW_ACCOUNT_A_PASSWORD`, `REVIEW_ACCOUNT_B_LOGIN`, `REVIEW_ACCOUNT_B_PASSWORD`.
- Successful review login lazily creates/recreates two synthetic users, accepts current Terms for them, and makes them mutual friends. Never hardcode credentials in clients or tracked docs.
- GitHub Secrets hold production values. Local recoverable copies are in macOS Keychain services `whoisit-store-review-a` and `whoisit-store-review-b`.
- Put account A in the store credential fields and account B plus two-device steps in Review Notes. Keep both usable without OTP, CAPTCHA, VPN, personal Telegram, or manual approval.
- The current iOS and Android signed-in entry screens visibly expose “Вход для проверки магазина” to every signed-out user; it is not reviewer-detected or reviewer-only UI. Only possession of the server-side credentials restricts use. Reassess this UX before submission, but never replace it with an undiscoverable gesture unless Review Notes give exact, reliable steps.

## Release decision rule

`Code complete`, `build succeeds`, `artifact uploaded`, `approved`, and `safe to roll out` are different states. Never collapse them into “ready”.

A native submission is allowed only when all applicable items below are verified with current evidence:

- the exact version/build is signed, archived/bundled, installable from TestFlight or a Play testing track, and has not already been uploaded under the same build identifier;
- the full two-physical-device call matrix passes against production, including foreground, background, terminated/locked state, cancellation before answer, decline, missed call, hangup, reconnect, audio routes, camera/microphone permissions, and stale/duplicate events;
- APNs alert, PushKit/CallKit, FCM, TURN, deep links, OAuth/Sign in with Apple, phone login where applicable, and both review accounts work without owner intervention;
- friend request/accept/reject/cancel, notification cancellation, remove friend, report, block/unblock, account deletion, support intake, and web-admin moderation work end to end;
- public privacy, terms, support, and deletion pages contain the intended documents rather than a generic SPA fallback;
- store metadata, screenshots, support contacts, age/content rating, privacy/data-safety answers, export compliance, UGC/moderation declarations, full-screen/foreground-service declarations, and reviewer notes are complete and match shipped behavior;
- current Apple and Google rules have been re-checked for the submission date, including current target SDK and testing-access requirements;
- production backend is backward-compatible with the submitted clients, migrations are safe, required secrets are present, monitoring/support coverage exists, and a rollback path is understood.

Any item that is unknown, only simulator/emulator-tested, dependent on unentered console data, or waiting for manual verification is a hard blocker. Do not upload or submit while blockers remain. After store approval, require a separate explicit owner decision before staged or production rollout, then monitor authentication, sessions, crashes, push delivery, and call success.

## Privacy declarations

Reconcile App Store Privacy Labels, iOS `PrivacyInfo.xcprivacy`, Google Data Safety, public privacy policy, backend behavior, and third-party SDKs. Inventory at least:

- name, email, provider/user IDs, avatar/profile;
- optional phone verification and contact numbers uploaded for matching;
- friendship graph, requests, blocks, reports, call metadata/history;
- APNs, PushKit, and FCM device tokens;
- live camera and microphone transmitted by encrypted WebRTC, potentially relayed by TURN, not intentionally recorded by the service;
- IP/diagnostics generated by infrastructure;
- support email/message.

Do not claim zero collection merely because data is not sold. Do not declare tracking unless code/SDK behavior actually tracks across companies' apps/sites.

## Calling and permission rules

### iOS

- Use PushKit VoIP only for a genuine new incoming call and immediately report it to CallKit.
- Send missed-call alerts through normal APNs, not VoIP.
- Send pre-answer cancellation through normal APNs background plus socket; end only the matching CallKit `callId`.
- Keep precise camera, microphone, and contacts purpose strings. Request permissions at the relevant action and handle denial.
- Validate production entitlements/provisioning for Push Notifications, VoIP, Sign in with Apple, and Associated Domains on physical devices/TestFlight.
- On Apple-authenticated account deletion, revoke the encrypted Apple refresh token before deleting local identity data. `OAUTH_TOKEN_ENCRYPTION_KEY` is a durable production secret; its local recovery copy is in macOS Keychain service `whoisit-oauth-token-encryption`. Never rotate or lose it without a token-migration plan.

### Android

- Request camera/microphone only at call time, contacts only from contact discovery, and notifications with context.
- Keep cloud backup disabled for session protection.
- Use full-screen intent only for a real incoming call and complete Play Console's declaration. Handle `incoming_call_cancelled` by matching `callId` before removing UI/notification.
- Target SDK 36 for submissions from 31 August 2026 unless Google's current official deadline says otherwise.

## Submission packets and gates

- Android tracked packet: `/Users/freefaint/AndroidStudioProjects/whoisit/docs/google-play/`.
- iOS tracked packet: `/Users/freefaint/dev/ios/whoisit/whoisit/APP_STORE_REVIEW.md` and `APP_STORE_METADATA_RU.md`.
- Run platform release builds, then test on two physical devices/account identities. Simulator/emulator builds do not prove CallKit/PushKit/FCM/TURN, locked-screen calls, audio routes, or store signing.
- In consoles complete screenshots/listing, support contact, privacy URLs, reviewer access, age/content rating, privacy disclosures, export compliance, permissions/FGS/full-screen declarations, signing and testing-track requirements.
- Verify every version/build number has not already been uploaded.
