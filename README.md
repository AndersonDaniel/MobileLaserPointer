# Phone Laser Pointer

A tiny static WebRTC toy: open the host page on a computer, scan the QR code with
your phone, calibrate the phone against five markers on a 3D screen, then use the
phone as a laser pointer. A virtual clone of the phone on the host mirrors the
phone's orientation throughout.

All paths are relative. Third-party libraries are vendored in `vendor/`, so the
site needs no build step and no backend other than PeerJS's public signaling
server.

## Files

- `index.html` — host page: QR code, 3D clone, laser screen, and calibration UI.
- `phone.html` — page to open on the phone.
- `host.js`, `phone.js` — connection, orientation, and calibration logic.
- `host.css`, `phone.css` — styling.
- `vendor/` — three.js, PeerJS, qrcode.js, NoSleep.js.

## Use

1. Serve this directory over HTTPS (or `localhost`) — both WebRTC and the Device
   Orientation API require a secure context on a phone.
2. Open `index.html` on the computer.
3. Scan the QR code with the phone and tap **Connect**.
4. Calibration starts automatically. The host shows a marker at each of the four
   corners, then the centre. During calibration a raw beam shows where the phone
   is currently pointing; aim its spot at the marker, then tap **Mark point**.
5. After five marks the host fits the mapping and shows the fit error. The phone
   switches to **Hold for laser** and **Recalibrate**.
6. Hold the big button to show the laser spot; release to hide it. Use
   **Recalibrate** any time the screen or phone setup changes.

There is no reset button. Absolute orientation matching isn't used — the
calibration itself defines the mapping from phone orientation to screen position.

## Laser screen

- The screen is fixed in world space, centered on the clone's neutral pose
  (the world origin). The six sliders set its position `X/Y/Z` and rotation
  `X/Y/Z` in degrees. Defaults: position `(0, 3, 0)`, rotation `(-90°, 0, 0)`,
  which puts a horizontal screen just above an upright phone.
- Each connected phone gets its own beam and spot, colored with that phone's
  randomly generated color.
- During calibration, the beam is the original raw ray: it starts at the
  top-centre of the clone and travels along the clone's local `+Y` axis, using
  `THREE.Ray.intersectPlane()` against the screen plane. This gives live aiming
  feedback and also validates that a mark is on-screen. A small ghost dot shows
  what was captured at each mark.
- After calibration, the clone's quaternion is projected around the mean
  calibration direction and a least-squares homography maps that 2D projection
  to screen-local `(u, v)`. The spot is placed by converting `(u, v)` back to a
  world point on the screen. The beam is still drawn from the emitter to the
  spot. The spot is hidden if the mapped point falls outside the rectangle.

## Calibration details

- Five points are used: four inset corners plus the centre. Four would exactly
  determine a homography; the fifth gives a least-squares fit and an error
  estimate.
- The homography has 8 unknowns and is solved from the 10 linear equations
  produced by the five correspondences. Input projections are normalized for
  stability.
- No smoothing, averaging, or stability gating is applied. Each mark uses the
  single clone quaternion already computed for the most recent orientation
  packet. Data-channel ordering guarantees that this is the orientation the user
  saw when pressing the button.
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
  `setRotationFromMatrix`.
- The phone sends `dt_ms = t2 - t1` with a **fixed** `t1`, exactly as in the
  reference client.
- Color assignment, `new Peer()` / `peer.connect(id)`, the Connect button, and
  NoSleep behavior follow the reference client.
- The reference `reset_mirror` message is still handled by the host for
  compatibility, but the phone UI no longer exposes a reset button.

The original game logic (mirrors, laser reflections, levels) is not used. The
calibrated laser screen is layered on top of the same orientation pipeline, and
the clone is phone-shaped rather than the game's mirror cube.
