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


## Spatial motion and expressive typography

The scattered-grapheme/cursor implementation has been removed. `KineticTypeView`
uses the real TextView layout: each line receives a clipped skew/stretch reveal,
with a displaced outline leading into a solid fill. It does not replace text,
change accessibility labels, or instantiate per-character views. Native text
rendering returns at the end of the 1700ms timeline (plus up to 510ms stagger).

`SpatialEntranceAnimator` reveals panels in perspective and section headlines on
first visibility. It cleans up property animations and pre-draw/scroll listeners
when leaving the screen or changing themes. System animation scale zero and
TalkBack touch exploration skip this entrance.

The knight now uses a real OpenGL ES 2.0 renderer: solid triangulated front/back
faces, beveled side rings, the original two-tier rectangular plinth, geometric eyes and lit
metal shading. One-finger movement rotates the model about fixed camera-space
axes; translation, scale and camera distance never change. The viewport does not
move with the gesture and has no scroll-parallax or pan. Slow idle yaw resumes 2.5 seconds after
interaction ends (and stops with system motion disabled). Drag outside
the viewport to scroll the page. Multi-touch does not pan or zoom. Accessibility
scroll actions rotate left/right.

Rendering uses a transparent RGBA GL surface over the restored glow/grid/orbit
backdrop; it does not clear to an opaque black rectangle. Slow idle rotation
requests frames at at most 30fps while visible and active, not a permanent 60fps
loop. The GL surface pauses with the activity. Unsupported GLES devices show a
text fallback. No visible swipe instruction is present. No camera/sensor/headset permissions are needed. Overlay
changes are limited to slowing the presentation timeline.

Device checks still needed: cold launch, all seven themes, large fonts, long
wrapped headlines, rotate/background during a reveal, rapid footer scrolling,
and opening the theme sheet before animations finish. Verify controls remain
readable and clickable. Check system animation scale zero and browser reduced
motion. Static tests do not verify animation appearance or mobile frame rate.


## Theme transitions and UI feedback

Native theme changes crossfade a bounded (maximum one million pixel) viewport
snapshot over 520ms, plus a background drawable transition. The transparent GL
mesh and backdrop interpolate palette colors on the same duration. All snapshots
and animations are removed/completed when interrupted, paused or destroyed;
reduced motion applies changes immediately. Overlay theme variables interpolate
using requestAnimationFrame over 520ms, with interruption and reduced-motion paths.

Native tap, platform-selection and theme cues are short generated PCM samples,
preloaded through SoundPool. They respect Android silent/vibrate, system volume
and the system sound-effects preference. The overlay uses short Web Audio cues
only after interaction and honors its existing Lite/Smooth sound suppression.
No continuous music or network audio downloads. Check visual blending on the
actual device (transparent SurfaceView compositing is device-dependent), especially
scrolling the model under toolbars and opening the theme sheet while it spins.
Verify rapid theme changes, all seven palettes, native controls during crossfade,
muted/silent audio, and navigation while a selection sound is playing.

Knight flick inertia uses Android VelocityTracker release velocity in dp/second,
including direction, with exponential friction (about 0.46s velocity half-life).
Integration is refresh-rate independent and frames follow vsync. Touch-down,
cancel, lifecycle pause, loss of visibility, and reduced motion stop momentum.
Idle rotation resumes only after the coast settles and the idle delay elapses.

Tap/hold now applies stronger exponential drag (6/s), without zeroing the release
velocity; a deliberate new drag takes direct control. A tap's brake persists on
release. Idle yaw also brakes to rest on contact. Original procedural seamless
hammer-whirl Foley follows measured rotation speed, with smoothed bounded gain
and speed-linked pitch. Idle yaw is silent; mute/system effects settings suppress
playback, and pause/invisibility/detach stop audio. No film audio is included.

Rotation audio fix: the continuous whirl now uses Android game/media audio, not
the system touch-effects stream. Disabling touch sounds no longer mutes rotation.
Home volume buttons adjust media volume. Media mute still silences the whirl;
Android may play media even in silent/vibrate mode. Sample peak normalized and
speed/gain response raised for audible ordinary drags. On device verify media
volume on, touch sounds off, slow/fast drags, braking, background and media mute.

Offscreen knight: scrolling no longer clears velocity or mutes the whirl. Physics
and speed-linked audio continue while home is active; invisible GL frames are
skipped. App pause/detach and reduced motion still stop physics/audio.
Headline: 17 total phrases (16 alternatives), seven-second cadence, 320ms exit
and 1700ms kinetic reveal. Tallest phrase reserves height at current width/font
scale. Offscreen and touch-exploration users are not cycled; reduced motion uses
an immediate text swap. Timers/animations are cleaned up on pause/destroy.
