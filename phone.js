// Connection/orientation flow kept as close as possible to the reference:
// https://github.com/andersource/andersource.github.io/blob/master/static/lasers-in-space-client.html
// Laser calibration is layered on top; the orientation math is unchanged.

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
    var markButton = document.getElementById('mark_point');
    var laserButton = document.getElementById('hold_laser');
    var recalibrateButton = document.getElementById('recalibrate');
    var status = document.getElementById('status');
    var hostId = window.location.hash.replace('#hid=', '');

    var conn = null;
    var calibrated = false;
    var laserActive = false;
    var laserInterval = null;

    if (!hostId) {
        status.textContent = 'Open this page using the QR code shown on the host.';
        return;
    }

    function send(payload) {
        if (conn && conn.open) conn.send(JSON.stringify(payload));
    }

    function startOrientationStream() {
        // t1 is intentionally fixed, exactly as in the reference implementation.
        // dt_ms therefore grows with time, which triggers the host's baseline on
        // the first sample after CALIBRATION_TIME_MS. Our laser calibration is
        // fitted on top of the resulting clone rotation.
        var t1 = new Date();
        window.addEventListener('deviceorientation', function(event) {
            var t2 = new Date();
            send({
                alpha: event.alpha,
                beta: event.beta,
                gamma: event.gamma,
                dt_ms: t2 - t1
            });
        }, true);
    }

    function stopLaser() {
        if (!laserActive) return;
        laserActive = false;
        if (laserInterval) {
            clearInterval(laserInterval);
            laserInterval = null;
        }
        laserButton.classList.remove('active');
        send({type: 'laser_off'});
    }

    function startLaser() {
        if (!calibrated || laserActive) return;
        laserActive = true;
        laserButton.classList.add('active');
        send({type: 'laser_on'});
        // Heartbeat so the host can stop the laser if this tab sleeps or dies.
        laserInterval = setInterval(function() {
            send({type: 'laser_on'});
        }, 200);
    }

    function enterCalibrationUi() {
        calibrated = false;
        stopLaser();
        laserButton.style.display = 'none';
        recalibrateButton.style.display = 'none';
        markButton.style.display = 'block';
        markButton.textContent = 'Mark point 1/5';
    }

    function handleHostData(data) {
        if (typeof data === 'string') data = JSON.parse(data);
        if (!data || typeof data !== 'object') return;

        if (data.type === 'calibration_point') {
            enterCalibrationUi();
            markButton.textContent = 'Mark point ' + (data.index + 1) + '/5';
            status.textContent = 'Point at marker ' + (data.index + 1) + '/5, then tap Mark.';
        } else if (data.type === 'calibration_done') {
            calibrated = true;
            stopLaser();
            markButton.style.display = 'none';
            laserButton.style.display = 'block';
            recalibrateButton.style.display = 'block';
            status.textContent = 'Calibrated. Hold for laser.';
        } else if (data.type === 'laser_off') {
            stopLaser();
        }
    }

    markButton.addEventListener('click', function() {
        if (calibrated) return;
        send({type: 'calibration_mark'});
    });

    recalibrateButton.addEventListener('click', function() {
        stopLaser();
        send({type: 'recalibrate'});
        enterCalibrationUi();
        status.textContent = 'Recalibrating — point at marker 1/5.';
    });

    laserButton.addEventListener('pointerdown', function(event) {
        event.preventDefault();
        startLaser();
    });

    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function(eventName) {
        laserButton.addEventListener(eventName, stopLaser);
    });

    laserButton.addEventListener('contextmenu', function(event) {
        event.preventDefault();
    });

    window.addEventListener('blur', stopLaser);
    window.addEventListener('pagehide', stopLaser);
    document.addEventListener('visibilitychange', function() {
        if (document.hidden) stopLaser();
    });

    peer.on('open', function(id) {
        status.textContent = 'Connecting to host…';
        conn = peer.connect(hostId);

        conn.on('open', function() {
            status.textContent = 'Connected. Tap Connect to begin.';
            connectButton.style.display = 'block';

            connectButton.addEventListener('click', function() {
                noSleep.enable().catch(function() {});

                connectButton.style.display = 'none';
                send(self_data);

                if ( typeof( DeviceOrientationEvent ) !== "undefined"
                    && typeof( DeviceOrientationEvent.requestPermission ) === "function" ) {
                    DeviceOrientationEvent.requestPermission().then(response => {
                        if (response == 'granted') {
                            startOrientationStream();
                            status.textContent = 'Orientation active. Waiting for calibration…';
                        } else {
                            status.textContent = 'Orientation permission denied.';
                        }
                    }).catch(function(err) {
                        status.textContent = 'Could not get orientation permission.';
                        console.error(err);
                    });
                } else {
                    startOrientationStream();
                    status.textContent = 'Orientation active. Waiting for calibration…';
                }
            });
        });

        conn.on('data', handleHostData);

        conn.on('close', function() {
            stopLaser();
            status.textContent = 'Disconnected from host.';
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
