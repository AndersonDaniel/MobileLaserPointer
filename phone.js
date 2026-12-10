// Connection/orientation flow kept as close as possible to the reference:
// https://github.com/andersource/andersource.github.io/blob/master/static/lasers-in-space-client.html
// Laser calibration is layered on top; the orientation math is unchanged.

const WHEEL_SATURATION = 90;
const WHEEL_LIGHTNESS = 55;
const INITIAL_HUE = Math.random() * 360;

function hueColor(hue) {
    return 'hsl(' + Math.round(hue) + ', ' + WHEEL_SATURATION + '%, ' + WHEEL_LIGHTNESS + '%)';
}

function genIdAndColor() {
    return { color: hueColor(INITIAL_HUE) };
}

function hslToRgb(h, s, l) {
    function hue2rgb(p, q, t) {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    }

    if (s === 0) {
        var v = Math.round(l * 255);
        return [v, v, v];
    }

    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    return [
        Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
        Math.round(hue2rgb(p, q, h) * 255),
        Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
    ];
}

window.onload = function() {
    var noSleep = new NoSleep();
    var peer = new Peer();
    var self_data = genIdAndColor();
    document.body.setAttribute('style', 'background: ' + self_data.color);

    var connectButton = document.getElementById('connect');
    var changeColorButton = document.getElementById('change_color');
    var colorWheel = document.getElementById('color_wheel');
    var colorSwatch = document.getElementById('color_swatch');
    var colorDone = document.getElementById('color_done');
    var markButton = document.getElementById('mark_point');
    var laserButton = document.getElementById('hold_laser');
    var recalibrateButton = document.getElementById('recalibrate');
    var status = document.getElementById('status');
    var hostId = window.location.hash.replace('#hid=', '');

    var conn = null;
    var calibrated = false;
    var laserActive = false;
    var laserInterval = null;
    var recalibRetry = null;
    var awaitingRecalibAck = false;

    if (!hostId) {
        status.textContent = 'Open this page using the QR code shown on the host.';
        return;
    }

    function send(payload) {
        if (conn && conn.open) conn.send(JSON.stringify(payload));
    }

    var selectedHue = INITIAL_HUE;
    var wheelBase = document.createElement('canvas');
    wheelBase.width = colorWheel.width;
    wheelBase.height = colorWheel.height;
    var baseCtx = wheelBase.getContext('2d');
    var wheelCtx = colorWheel.getContext('2d');

    function buildWheelBase() {
        var size = wheelBase.width;
        var image = baseCtx.createImageData(size, size);
        var center = size / 2;
        var radius = center;

        for (var y = 0; y < size; y++) {
            for (var x = 0; x < size; x++) {
                var dx = x - center;
                var dy = center - y;
                var distance = Math.sqrt(dx * dx + dy * dy);
                var offset = (y * size + x) * 4;

                if (distance > radius) {
                    image.data[offset + 3] = 0;
                    continue;
                }

                var hue = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
                var rgb = hslToRgb(
                    hue / 360,
                    WHEEL_SATURATION / 100,
                    WHEEL_LIGHTNESS / 100
                );
                image.data[offset] = rgb[0];
                image.data[offset + 1] = rgb[1];
                image.data[offset + 2] = rgb[2];
                image.data[offset + 3] = 255;
            }
        }

        baseCtx.putImageData(image, 0, 0);
    }

    function drawWheel() {
        var size = colorWheel.width;
        wheelCtx.clearRect(0, 0, size, size);
        wheelCtx.drawImage(wheelBase, 0, 0);

        var radians = selectedHue * Math.PI / 180;
        var distance = size * 0.44;
        var x = size / 2 + Math.cos(radians) * distance;
        var y = size / 2 - Math.sin(radians) * distance;

        wheelCtx.beginPath();
        wheelCtx.arc(x, y, 9, 0, Math.PI * 2);
        wheelCtx.lineWidth = 3;
        wheelCtx.strokeStyle = '#fff';
        wheelCtx.stroke();

        wheelCtx.beginPath();
        wheelCtx.arc(x, y, 4, 0, Math.PI * 2);
        wheelCtx.fillStyle = '#000';
        wheelCtx.fill();
    }

    function setLaserColor(color) {
        self_data.color = color;
        document.body.setAttribute('style', 'background: ' + color);
        colorSwatch.style.background = color;
        send({type: 'set_color', color: color});
    }

    function selectHue(hue) {
        selectedHue = (hue + 360) % 360;
        setLaserColor(hueColor(selectedHue));
        drawWheel();
    }

    function pickHueFromEvent(event) {
        var rect = colorWheel.getBoundingClientRect();
        var x = event.clientX - rect.left - rect.width / 2;
        var y = rect.height / 2 - (event.clientY - rect.top);

        if (Math.sqrt(x * x + y * y) > rect.width / 2 * 1.15) return;
        selectHue(Math.atan2(y, x) * 180 / Math.PI);
    }

    colorWheel.addEventListener('pointerdown', function(event) {
        event.preventDefault();
        pickHueFromEvent(event);
    });

    colorWheel.addEventListener('pointermove', function(event) {
        if (!event.buttons) return;
        event.preventDefault();
        pickHueFromEvent(event);
    });

    changeColorButton.addEventListener('click', function() {
        document.body.classList.add('wheel-open');
        drawWheel();
    });

    colorDone.addEventListener('click', function() {
        document.body.classList.remove('wheel-open');
    });

    buildWheelBase();
    colorSwatch.style.background = self_data.color;
    drawWheel();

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
            // Host is driving calibration now; stop the resend safety net.
            awaitingRecalibAck = false;
            if (recalibRetry) {
                clearInterval(recalibRetry);
                recalibRetry = null;
            }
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

    function requestRecalibration() {
        awaitingRecalibAck = true;
        send({type: 'recalibrate'});

        // If the host misses the message, the Mark taps would be ignored and
        // no targets would appear. Resend until the host confirms with a
        // calibration_point message (cleared in handleHostData above).
        if (recalibRetry) clearInterval(recalibRetry);
        var attempts = 0;
        recalibRetry = setInterval(function() {
            if (!awaitingRecalibAck || !conn || !conn.open) {
                clearInterval(recalibRetry);
                recalibRetry = null;
                return;
            }
            if (++attempts > 8) {
                clearInterval(recalibRetry);
                recalibRetry = null;
                status.textContent = 'Host did not respond. Reconnect and try again.';
                return;
            }
            send({type: 'recalibrate'});
        }, 600);
    }

    recalibrateButton.addEventListener('click', function() {
        stopLaser();
        enterCalibrationUi();
        status.textContent = 'Recalibrating — point at marker 1/5.';
        requestRecalibration();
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
            changeColorButton.style.display = 'block';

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
