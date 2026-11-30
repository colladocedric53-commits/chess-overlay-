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


## Letter-by-letter home-screen assembly

The native home screen uses a one-shot viewport-aware entrance. Card shells,
knight and controls settle with a 360ms transform/fade. Each text label has a
temporary drawing layer that scatters, rotates and settles its individual Unicode
grapheme clusters at measured native layout coordinates. Letters stagger by 9ms
(capped at 180ms) and settle over 420ms. Elements stagger by 26ms (capped at 208ms).
Each visible batch, including its decorative guide cursor, finishes within 928ms
at default system animation scale. Lower sections reveal on first scroll into
view rather than finishing unseen during startup.

One timeline drives all letter drawing layers in a batch, not an Animator or View
per character. Original text, layout, and accessibility labels remain unchanged.
Text colors and native rendering are restored at completion or interruption.
Ellipsized and bidirectional labels use the ordinary element entrance to preserve
native shaping. A drawable-only cursor follows the reveal in a touch-transparent
overlay, fades away, and is removed when the sequence is finished/interrupted.
Opening the theme picker finishes the sequence before colors can change.

Device checks: cold-launch, scroll rapidly to the footer and back, tap a platform
card during the entrance, open/dismiss themes immediately, rotate the phone,
and background/restore before the entrance finishes. Check all seven themes,
large fonts, long labels, wrapped last letters, and multi-window coordinates.
Verify that real taps work under the decorative cursor. No element should remain
transparent or replay its entrance on scrolling back. System animation scale
zero and TalkBack touch exploration should skip the entrance. Pacing and frame
rate on the Oppo A5s have not been benchmarked by the static tests.
