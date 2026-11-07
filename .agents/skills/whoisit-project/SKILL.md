---
name: whoisit-project
description: Project knowledge and cross-platform workflow for Whoisit. Use whenever inspecting, diagnosing, changing, building, testing, deploying, preparing store review, or explaining the Whoisit backend, web/PWA, iOS, or Android applications, especially calls, WebRTC/Socket.IO signaling, push notifications, authentication, friends, moderation, admin, Prisma, App Store, Google Play, or production deployment.
---

# Work on Whoisit

Treat Whoisit as one product split across three Git repositories. Resolve paths from the current machine map in [references/project-map.md](references/project-map.md).

## Start every task

1. Read [references/architecture.md](references/architecture.md) for the affected subsystem.
2. Read [references/workflows.md](references/workflows.md) before editing, building, deploying, or committing.
3. Read [references/native-ui-location.md](references/native-ui-location.md) for native UI, maps, location sharing, proximity notifications, camera/PiP, or orientation work.
4. Read [references/store-review.md](references/store-review.md) for App Store, Google Play, release, privacy, reviewer-data, or native product-scope work.
5. Inspect the current implementation and `git status` in every affected repository. Documentation describes intent but code remains authoritative.
6. Preserve unrelated user changes. Never assume all three repositories are clean or synchronized.

## Maintain cross-platform behavior

- Treat NestJS REST and Socket.IO behavior as the shared contract.
- For user-facing features, explicitly check web/PWA, iOS, and Android parity. Do not silently implement one client unless the request scopes it.
- Keep socket payloads backward-tolerant where feasible. Mobile binaries may lag behind production backend deployments.
- For call changes, test incoming/outgoing, accept, decline, cancel-before-answer, busy/unavailable, timeout/missed, hangup, stale events, reconnect, foreground, background, and terminated-app paths.
- For push changes, implement both delivery and cancellation/removal. Check foreground UI, notification tray, deep links, token registration/removal, and invalid-token cleanup.
- Do not weaken privacy: blocks must affect friendship/contact visibility and direct calling. Do not expose reports outside web admin.
- Keep native store builds friend/direct-call only. Do not expose or auto-start roulette, random matching, or anonymous communication in iOS/Android.

## Protect secrets and production

- Never write actual credentials, tokens, private keys, cookies, phone hashes, or `.env` contents into tracked files, skills, logs, commits, or chat unless explicitly required.
- Refer to secrets only by environment-variable or GitHub Secret name. Local `.env` files are ignored; production values are injected by the deploy workflow.
- Do not run migrations, deploy, change GitHub Secrets, or mutate production merely because a task asks for analysis or documentation.
- Production is `https://whoisit.site`; web admin is `/admin`. Authentication details belong in secrets, not this skill.

## Finish changes

- Run the smallest relevant checks listed in [references/workflows.md](references/workflows.md), expanding them when shared contracts changed.
- Re-read diffs for secrets and accidental generated artifacts.
- Report repositories changed, checks run, and plausible regressions. Commit and push only when explicitly requested.

## Gate native store releases

- Never describe, upload, submit, stage for production, or roll out an iOS/Android build as store-ready merely because the code compiles or the implementation is complete.
- Treat a native release as ready only after every applicable gate in [references/store-review.md](references/store-review.md) is evidenced as complete: signed release artifact, store validation, physical-device matrix, production push/calling, reviewer identities, legal URLs, privacy declarations, moderation operations, listing assets, console questionnaires/declarations, and current policy verification.
- Classify every release item as `verified`, `blocked`, or `not verified`; an unchecked or unknown item is a blocker, not an implicit pass.
- Do not upload or submit to App Store Connect or Google Play Console until no hard blockers remain and the owner explicitly requests the external action. Uploading a build, submitting it for review, and starting a staged/production rollout are separate actions requiring explicit authorization.
- After approval, do not start public rollout until production backend compatibility, migrations, APNs/FCM/TURN, support/admin moderation, and rollback/monitoring are confirmed for the submitted binary.

## Communicate with the owner

- Reply in Russian, directly and informally.
- Always name what could realistically go wrong after the change or action.
- End the final handoff by enthusiastically appreciating the result, with profanity used naturally in the sentence.
