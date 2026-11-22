# Phone Laser Pointer

A tiny static WebRTC toy: open the host page on a computer, scan the QR code with
your phone, calibrate the phone against five markers on the browser page, then use
the phone as a laser pointer on that page.

All paths are relative. Third-party libraries are vendored in `vendor/`, so the
site needs no build step and no backend other than PeerJS's public signaling
server.

## Files

- `index.html` — host page: QR code, calibration markers, and laser spot.
- `phone.html` — page to open on the phone.
- `host.js`, `phone.js` — connection, orientation, and calibration logic.
- `host.css`, `phone.css` — styling.
- `vendor/` — three.js, PeerJS, qrcode.js, NoSleep.js.

## Use

1. Serve this directory over HTTPS (or `localhost`) — both WebRTC and the Device
   Orientation API require a secure context on a phone.
2. Open `index.html` on the computer.
3. Scan the QR code with the phone and tap **Connect**.
4. Calibration starts automatically. The host highlights a marker at each of the
   four page corners, then the centre. Point the phone at the highlighted marker
   and tap **Mark point**. A small teal dot marks each accepted point.
5. After five marks the host fits the mapping and shows the fit error. The phone
   switches to **Hold for laser** and **Recalibrate**.
6. Hold the big button to show the laser spot; release to hide it. Use
   **Recalibrate** any time the phone setup changes.

There is no reset button. Absolute orientation matching isn't used — the
calibration itself defines the mapping from phone orientation to page position.

## Browser screen target

- There is no WebGL scene and no movable 3D screen. The browser viewport itself
  is the projection surface.
- three.js is still loaded, but only for the quaternion/matrix orientation math.
- The four corner markers are inset by 7% of the viewport width/height so their
  rings stay fully visible. The fifth marker is at the centre.
- Calibration targets and mapped laser positions are stored as normalized
  coordinates: `(0,0)` is top-left and `(1,1)` is bottom-right. DOM elements are
  positioned with percentage-based CSS, so the calibration remains valid when
  the window is resized.
- Each connected phone gets its own spot, colored with that phone's randomly
  generated color. The spot is a pure DOM overlay with `pointer-events: none`.
- No pre-calibration aiming spot is shown. The raw orientation beam from the
  earlier 3D version is gone.

## Calibration details

- Five points are used: four inset corners plus the centre. Four would exactly
  determine a homography; the fifth gives a least-squares fit and an error
  estimate.
- The homography has 8 unknowns and is solved from the 10 linear equations
  produced by the five correspondences. The input direction projection is
  normalized for stability.
- No smoothing, averaging, or stability gating is applied. Each mark uses the
  single clone quaternion already computed for the most recent orientation
  packet. Data-channel ordering guarantees that this is the orientation the user
  saw when pressing the button.
- The fit error is reported as a percentage of the viewport.
- The hold-to-laser button sends `laser_on` heartbeats while held. The host
  stops the laser if heartbeats stop arriving, which covers tab sleep, app
  switching, and connection loss.

## Reference fidelity

The original orientation math and connection protocol are untouched:

- `euler2quaternion(alpha, beta, gamma)` maps `beta → x`, `gamma → y`,
  `alpha → z` and builds the quaternion exactly as in the host reference.
- Calibration uses `CALIBRATION_TIME_MS = 200` and per-connection
  `initial_matrices`. The first sample with `dt_ms > 200` becomes the baseline;
  later samples are premultiplied by the inverse baseline and applied with
  `setRotationFromMatrix` to a lightweight `THREE.Object3D` container.
- The phone sends `dt_ms = t2 - t1` with a **fixed** `t1`, exactly as in the
  reference client.
- Color assignment, `new Peer()` / `peer.connect(id)`, the Connect button, and
  NoSleep behavior follow the reference client.
- The reference `reset_mirror` message is still handled by the host for
  compatibility, but the phone UI no longer exposes a reset button.

The original game logic (mirrors, laser reflections, levels) is not used. The
calibration maps orientation directly to page coordinates rather than to a 3D
surface.
