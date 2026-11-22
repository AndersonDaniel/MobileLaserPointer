// Connection/orientation flow kept as close as possible to the reference:
// https://github.com/andersource/andersource.github.io/blob/master/static/lasers-in-space-client.html

function genIdAndColor() {
    return {
        color: "hsl(" + Math.round(360 * Math.random()) + ',' +
            (25 + Math.round(70 * Math.random())) + '%,' +
            (55 + Math.round(10 * Math.random())) + '%)'
    }
}

window.onload = function() {
    var noSleep = new NoSleep();
    var peer = new Peer();
    var self_data = genIdAndColor();
    document.body.setAttribute('style', 'background: ' + self_data.color);

    var connectButton = document.getElementById('connect');
    var resetButton = document.getElementById('reset_mirror');
    var status = document.getElementById('status');
    var hostId = window.location.hash.replace('#hid=', '');

    if (!hostId) {
        status.textContent = 'Open this page using the QR code shown on the host.';
        return;
    }

    function startOrientationStream(conn) {
        // t1 is intentionally fixed, exactly as in the reference implementation.
        // dt_ms therefore grows with time, which triggers calibration on the
        // first sample after CALIBRATION_TIME_MS and after every reset.
        var t1 = new Date();
        window.addEventListener('deviceorientation', function(event) {
            var t2 = new Date();
            conn.send(JSON.stringify({
                alpha: event.alpha,
                beta: event.beta,
                gamma: event.gamma,
                dt_ms: t2 - t1
            }));
        }, true);
    }

    peer.on('open', function(id) {
        status.textContent = 'Connecting to host…';
        var conn = peer.connect(hostId);

        conn.on('open', function() {
            status.textContent = 'Connected. Tap Connect to begin.';
            connectButton.style.display = 'block';

            connectButton.addEventListener('click', function() {
                noSleep.enable().catch(function() {});

                connectButton.style.display = 'none';
                resetButton.style.display = 'block';
                conn.send(JSON.stringify(self_data));

                if ( typeof( DeviceOrientationEvent ) !== "undefined"
                    && typeof( DeviceOrientationEvent.requestPermission ) === "function" ) {
                    DeviceOrientationEvent.requestPermission().then(response => {
                        if (response == 'granted') {
                            startOrientationStream(conn);
                            status.textContent = 'Orientation active. Tap Reset to align.';
                        } else {
                            status.textContent = 'Orientation permission denied.';
                        }
                    }).catch(function(err) {
                        status.textContent = 'Could not get orientation permission.';
                        console.error(err);
                    });
                } else {
                    startOrientationStream(conn);
                    status.textContent = 'Orientation active. Tap Reset to align.';
                }

                resetButton.addEventListener('click', function() {
                    conn.send(JSON.stringify({reset_mirror: "true"}));
                });
            });
        });

        conn.on('error', function(err) {
            status.textContent = 'Connection error: ' + err.type;
            console.error(err);
        });
    });

    peer.on('error', function(err) {
        status.textContent = 'PeerJS error: ' + err.type;
        console.error(err);
    });
}
