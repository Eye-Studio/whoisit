# Native UI, maps, location, and media

## Platform-native presentation

- Prefer platform components over imitations. On iOS use native sheets, materials, swipe actions, CallKit, and system PiP where their lifecycle fits. On Android use current Material components, bottom sheets, ripple/pressed states, predictive back, platform PiP, notifications, and system permission flows.
- Do not reproduce iOS glass literally on Android. Use the newest stable system/Material surface available to the project; use translucency and blur only when the OS/API and performance make it reliable. Provide an opaque Material fallback.
- Use platform icon libraries first: SF Symbols on iOS and Material Symbols/vector drawables on Android. Avoid improvised glyphs, emoji, rasterized text, and mismatched icon families.
- Keep controls stationary through device rotation when the platform relayout already moves them. Rotate only icon content when required; never rotate the AR/3D world merely to follow interface orientation.
- During an active video call, tapping the background may hide call chrome and the status bar. Outside a video call, background taps must not hide normal app controls.

## Friend maps and avatar markers

- Cache avatars by stable user ID and URL. Keep the previous image visible while refreshing; never flash an empty placeholder on every location poll.
- Reuse annotation/placemark objects and update coordinates in place. Do not rebuild every marker when the map refreshes.
- Resolve overlapping people deterministically at initial layout, after annotation views appear, and after camera changes. Do not wait for the first manual zoom.
- A compact overlap group uses smaller markers and a correspondingly smaller radial spacing. Animate both offset and scale from the current presentation state.
- The visual center of a group must point at its real geographic centroid. Do not carry a standalone marker's vertical center offset into the group layout.
- Tapping an overlap group must smoothly zoom until the closest distinct coordinates exceed the clustering threshold, with extra margin. Use an explicit frame-by-frame camera interpolation when the map SDK's fixed animation cannot provide the requested duration/easing. Identical coordinates cannot be geographically separated; keep a deterministic radial layout for them.
- A proximity deep link focuses all named people plus the recipient and chooses a region that contains them. Highlighted markers may be larger, but must still participate predictably in overlap resolution.

## Location-sharing modes

- `locationSharingEnabled` controls whether the server stores/shows a position. `locationVisibility` and selected recipient IDs control which accepted friends may see it.
- `locationPrecisionEnabled` is the opt-in "taxi" mode. Persist it on the user account. On iOS it uses continuous background updates, navigation-grade accuracy, a short distance filter, and disables automatic pausing. Explain battery use and the possible system location indicator.
- The ordinary mode must remain energy efficient: request an initial fix, monitor significant changes and visits, and allow Always-authorized relaunch. Restart monitoring on app/background location launch paths.
- Do not expire a stationary friend's last known coordinate merely because its timestamp is old. Compare a fresh arriving user's position with allowed friends' retained last-known positions; show the age in UI and use accuracy to communicate uncertainty.
- iOS cannot guarantee updates after force-quit, power-off, revoked Always/Precise permission, or loss of network. Never describe background tracking as unconditional.
- Android continuous sharing requires a user-visible foreground location service and notification, appropriate runtime/background permissions, and restart handling allowed by the OS version. Prefer fused location APIs when available; obey modern background-start restrictions.

## Proximity notifications

- Trigger once when mutually visible friends come within 1 km. Reset eligibility only after they separate beyond 3 km. Coalesce a simultaneous group into one notification.
- A notification opens the friends map focused on the involved users. Store per-recipient delivery state so a failed push can retry and a successful delivery does not duplicate.
- Presence of an old coordinate is useful but uncertain. Avoid claiming a person is definitely present when the device has not reported recently; phrase UI/push copy accordingly if freshness is low.

## Video, call chrome, and lifecycle

- Pause the AR/dot motion only while remote video frames are actually being rendered. Ringing, connecting, a colored call background, or a local preview is not remote video.
- When remote video is disabled, stalled, or unavailable because the peer locks/backgrounds the phone, show the peer avatar rather than black. Transition logo/avatar with coordinated opacity, scale, and translation.
- Disabling local video must only change the local sender/capture path; it must not freeze local preview state or remove the remote receiver track.
- Foreground self-preview must be draggable, corner-snapping, smoothly resizable, deliberately dismissible offscreen, and restored via an accessible edge handle. Only its hit region handles its gestures.
- iOS system PiP exists only for an active call and must be destroyed on teardown to prevent a late black PiP. Android platform PiP should use supported actions and lifecycle callbacks; do not emulate system PiP inside the app when native PiP is appropriate.
- Call status presentation is one morphing surface where possible: incoming/outgoing state, connected controls, and final result. Animate content/state transitions and keep termination controls semantically separate.
