# DEVLOG — laser3

Context for future agents. Read this before changing anything.

## What this is

A phone-as-laser-pointer toy. The phone streams device orientation to a host; the
host maps that orientation onto a browser page and draws a glowing spot. The host
can run in a browser tab or as a transparent always-on-top macOS overlay so the
spot appears over other apps (e.g. presentations).

It is a **static app**: relative paths, user self-hosts, no build step. All
third-party code is vendored in `vendor/` (three.js, PeerJS, qrcode.js, NoSleep.js).

## Files

| File | Role |
| --- | --- |
| `host.js`, `host.css` | All orientation math, calibration, homography, DOM markers/spot, PeerJS receive side |
| `index.html` | Normal browser host page |
| `host-overlay.html` | Overlay host page (`body.overlay`): transparent, compact panel, big QR |
| `phone.html`, `phone.js`, `phone.css` | Phone controller (OrientationEvents, calibration UI, hue wheel) |
| `laser_overlay.py` | macOS launcher: local HTTP server + pywebview + Cocoa overlay flags |
| `desktop-config.example.json`, `requirements-desktop.txt` | Desktop config/dependency |
| `README.md` | User-facing instructions |

## Architecture / data flow

- Phone connects to host over **PeerJS public signaling** with `new Peer()`.
  Host QR encodes `<PHONE_URL>#hid=<peerId>`.
- Phone URL is configurable: `?phone=…` on host, `window.PHONE_URL`, `--phone-url`,
  `PHONE_URL` env var, or `phone_url` in `desktop-config.json`. Defaults to relative
  `phone.html`. Must be **HTTPS** (iOS `DeviceOrientationEvent.requestPermission()`).
- **All logic lives in the WebView host.** Python only serves files and manages the
  window. Three.js is used purely for quaternion/vector math — **no WebGL rendering**.
- Messages (JSON strings):
  - phone → host: `{color}`, orientation `{alpha,beta,gamma,dt_ms}`,
    `{type:'calibration_mark'}`, `{type:'recalibrate'}`, `{type:'set_color',color}`,
    `{type:'laser_on'}` (200 ms heartbeat), `{type:'laser_off'}`,
    `{type:'reset_mirror'}` (compat only, no UI).
  - host → phone: `{type:'calibration_point',index}`, `{type:'calibration_done',rms}`.

## Orientation math — DO NOT CHANGE

Kept reference-faithful intentionally (from the original lasers-in-space toy):

- `euler2quaternion(alpha,beta,gamma)` with `beta→x`, `gamma→y`, `alpha→z`.
- `CALIBRATION_TIME_MS = 200`.
- Per-connection `initial_matrices`: first packet with `dt_ms > 200` establishes the
  baseline; later packets do `rotMatrix.premultiply(initial.clone().invert())` and
  `group.setRotationFromMatrix(rotMatrix)`.
- Phone holds `t1` fixed; `dt_ms = t2 - t1`.
- Laser direction = local `+Y` (`upLocal`) rotated by the clone quaternion.

`../laser2` has a stale-recenter baseline problem; it was studied but left untouched.

## Calibration

- Five targets: four inset corners + centre. `CALIBRATION_INSET = 0.07`,
  normalized `(u,v)` with `(0,0)` top-left — survives resizes.
- `fitCalibration()` fits an 8-unknown homography from projected direction `(s,t)`
  to page `(u,v)`: mean/std normalize, solve with normal equations + Gaussian
  elimination, reject degenerate pointing (`d·k <= 0.01`), report `rms`.
- `mapDirectionToPage()` applies the fit each frame; out-of-range spots are hidden.

**Deliberately absent:** smoothing, averaging, stability gating, reset button,
pre-calibration aiming spot. The user likes the current jitter behaviour — do not
"fix" it.

## UI behaviour

- Phone buttons: Connect, Change laser color, Mark point 1/5, Hold for laser,
  Recalibrate. Hue wheel is a custom canvas picker (fixed saturation 90%, lightness
  55%); native/color-list pickers were rejected.
- Before a phone connects: large centered QR card (`awaiting-connection`,
  `min(58vmin, 520px)`). After connect: compact panel.
- After calibration: panel, markers and ghosts fade/hide; only the laser spot remains.
  Recalibrating brings them back.
- Spot colour is applied by setting `background` and `boxShadow` **directly in JS**.
  WebKit does not reliably re-evaluate CSS variables inside gradients — do not revert
  to `--spot-color`.

## Recalibration robustness (recent fix)

Symptoms that were fixed: phone showed "Mark point 1/5" but host targets stayed
hidden and Mark taps did nothing. Causes/handling:

- Overlay CSS hides targets with `!important` while `body.calibrated` is set.
  `startCalibration()` now removes that class explicitly and calls
  `updateCalibrationVisuals()` synchronously.
- If the `recalibrate` message was lost, the host stayed `ready` and ignored Marks.
  `recalibrate` is now first in the host dispatch; `handleMark()` self-heals by
  starting calibration on an orphan Mark; the phone resends `recalibrate` every
  600 ms until the host replies with `calibration_point`.

## Desktop overlay (`laser_overlay.py`)

- Serves the app directory on `127.0.0.1` with a stdlib threading HTTP server.
  Uses a local `ThreadingHTTPServer` mixin class — `socketserver` has no such class
  on older Python.
- pywebview window: `frameless`, `transparent`, `on_top`, `focus=False`, `shadow=False`.
- Cocoa tweaks: opaque false, clear background, `NSStatusWindowLevel` (or
  `NSScreenSaverWindowLevel` via `--screensaver-level`), `setIgnoresMouseEvents_(True)`,
  `CanJoinAllSpaces | Stationary | IgnoresCycle`, frame to selected display,
  `orderFrontRegardless()` (does not steal focus).
- Fullscreen-app coverage is limited and accepted for now.

Run:

```sh
python3 -m pip install -r requirements-desktop.txt
python3 laser_overlay.py --phone-url https://your-project.firebaseapp.com/laser3/phone.html
```

## Operational notes

- After changing phone files, **redeploy** `phone.html`, `phone.js`, `phone.css` to
  Firebase; the host can be cached, so **restart the overlay launcher** after
  `host.js`/`host.css` changes.
- Verification used so far: `node --check` on JS, DOM-id cross-checks, homography
  reproduction, static-server HTTP 200 smoke tests, Python `py_compile`, CLI
  validation, and a stubbed host state-machine harness covering connect →
  calibrate → recalibrate → lost-message recovery.
- No credentials are stored here; the phone client's Firebase URL is supplied at
  runtime.
