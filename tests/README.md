# Verification

Run from the repository root:

```
node --check app/src/main/assets/userscript.js
node --test tests/engine-search.test.cjs
```

The tests extract the production search/message-handler functions and supply a
mock UCI worker. They cover request serialization, ordered MultiPV results,
PV1 messages without a multipv token, and variant cleanup between requests.
They are not device benchmarks or end-to-end chess-site tests.

## Device checks still required

Build with Java 17 and the Android SDK (`./gradlew assembleDebug`), then verify:

- Picker cards open both sites; desktop preference survives relaunch.
- Picker remains scrollable with large fonts and landscape orientation.
- Panel expansion, dragging, tabs, all themes, and switches work.
- Bullet arrows update after moves on both sites, without stale-position arrows.
- Turbo plus Bullet works during rapid moves, rematches, and navigation.
- Background/restore and engine retry recover correctly.
- System animation scale zero and reduced-motion browser settings suppress motion.

Bullet now uses an 80ms requested search budget and MultiPV 2. This is not an
80ms end-to-end guarantee: the old asm.js engine can overshoot its budget,
especially on mobile. Bullet prioritizes the top engine line and bypasses Elo
humanization; normal mode retains it. A future modern engine migration needs
separate Android WebView compatibility and licensing verification.

## License-session checks

```
node --test tests/license-session.test.cjs
```

The license controller is tested with a fake clock and mocked requests: startup
must validate online; deletion is detected on a 60-second heartbeat; sessions
expire after at most 75 seconds without renewal and never past `expires_at`.
Network failures lock access and retry after 15 seconds. Expired or malformed
responses, stale callbacks, and legacy migration failures never unlock access.
Expiry is checked at use time too, so throttled browser timers cannot authorize
new rendering after a deadline. Persistent `orsted_valid_until` is ignored and
cleared. Missing/deleted keys must produce a 401 response from the backend.

On-device/server tests still needed: delete or deactivate a test license while
open, shorten its expiry, disconnect/reconnect the network, and background/restore
the app. Test both userscript and APK installations. Older installed builds keep
their old behavior until updated. Client-side checks in a distributed userscript
are not tamper-proof DRM; protecting against modified clients requires trusted
server-side execution, not just local flags.


## Fast home-screen entrance

The native home screen uses a one-shot viewport-aware entrance: each visible
card shell, text block, icon text, knight and control settles with a 360ms
transform/fade. Elements are staggered 26ms apart with a 208ms maximum delay
per reveal batch (568ms total at default system animation scale). Lower sections
reveal on first scroll into view rather than finishing unseen during startup.

Device checks: cold-launch, scroll rapidly to the footer and back, tap a platform
card during the entrance, open/dismiss themes immediately, rotate the phone,
and background/restore before the entrance finishes. No element should remain
transparent or replay its entrance on scrolling back. System animation scale
zero and TalkBack touch exploration should skip the entrance. Pacing and frame
rate on the Oppo A5s have not been benchmarked by the static tests.
