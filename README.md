# Phone Orientation Clone

A tiny static WebRTC toy: open the host page on a computer, scan the QR code with
your phone, and a 3D virtual clone of the phone on the host follows the phone's
orientation. The phone's **Reset orientation** button snaps the clone upright.
The clone also fires a laser from the center of its top edge; move the phone to
sweep the spot across a rectangular screen in the 3D scene.

All paths are relative. Third-party libraries are vendored in `vendor/`, so the
site needs no build step and no backend other than PeerJS's public signaling
server.

## Files

- `index.html` — host page: QR code, WebRTC connection, and the 3D clone.
- `phone.html` — page to open on the phone: Connect and Reset buttons.
- `host.js`, `phone.js` — connection and orientation logic.
- `host.css`, `phone.css` — styling.
- `vendor/` — three.js, PeerJS, qrcode.js, NoSleep.js.

## Use

1. Serve this directory over HTTPS (or `localhost`) — both WebRTC and the Device
   Orientation API require a secure context on a phone.
2. Open `index.html` on the computer.
3. Scan the QR code with the phone and tap **Connect**.
4. Hold the phone in whatever physical pose you want to call "upright" and tap
   **Reset orientation**. The clone snaps upright, then mirrors every tilt.
5. Use the **Laser screen** sliders on the host to move/rotate the rectangular
   screen. The beam leaves the top-center of the clone along the phone's local
   `+Y` axis; the spot appears only while the ray hits inside the rectangle.

## Laser screen

- The screen is fixed in world space, centered on the clone's neutral pose
  (the world origin). The six sliders set its position `X/Y/Z` and rotation
  `X/Y/Z` in degrees. Defaults: position `(0, 3, 0)`, rotation `(-90°, 0, 0)`,
  which puts a horizontal screen just above an upright phone.
- Each connected phone gets its own beam and spot, colored with that phone's
  randomly generated color.
- Intersection uses `THREE.Ray.intersectPlane()` against the screen's world-space
  plane, then converts the hit into screen-local coordinates to check the
  rectangle bounds. The beam and spot are hidden on a miss.

## Reference fidelity

The orientation math and connection protocol are copied from the reference
game:

- `euler2quaternion(alpha, beta, gamma)` maps `beta → x`, `gamma → y`,
  `alpha → z` and builds the quaternion exactly as in the host reference.
- Calibration uses `CALIBRATION_TIME_MS = 200` and per-connection
  `initial_matrices`. The first sample with `dt_ms > 200` becomes the baseline;
  later samples are premultiplied by the inverse baseline and applied with
  `setRotationFromMatrix`.
- The phone sends `dt_ms = t2 - t1` with a **fixed** `t1`, exactly as in the
  reference client. Because `dt_ms` keeps growing, deleting the baseline on
  reset makes the very next sample the new baseline, which snaps the clone
  upright.
- Reset is sent as `{reset_mirror: "true"}` (the reference message name), and
  the host handles it with `delete initial_matrices[conn.uuid]`.
- Color assignment, PeerJS `new Peer()` / `peer.connect(id)`, the Connect and
  Reset buttons, and NoSleep behavior follow the reference client.

The original game logic (mirrors, lasers, levels) is not used; the added laser
screen is a separate, simple ray/plane interaction layered on top of the same
orientation pipeline. The clone is phone-shaped rather than the game's mirror cube.
