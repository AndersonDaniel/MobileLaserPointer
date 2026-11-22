# Phone Orientation Clone

A tiny static WebRTC toy: open the host page on a computer, scan the QR code with
your phone, and a 3D virtual clone of the phone on the host follows the phone's
orientation. The phone's **Reset orientation** button snaps the clone upright.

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

The only visual difference is that the host renders a phone-shaped clone instead
of the game's mirror cube.
