// Orientation handling below is kept as close as possible to the reference:
// https://github.com/andersource/andersource.github.io/blob/master/assets/lasers-in-space/index.js

var degtorad = Math.PI / 180;
var initial_matrices = {};
const CALIBRATION_TIME_MS = 200;

function euler2quaternion(alpha, beta, gamma) {
  var _x = beta  ? beta  * degtorad : 0; // beta value
  var _y = gamma ? gamma * degtorad : 0; // gamma value
  var _z = alpha ? alpha * degtorad : 0; // alpha value

  var cX = Math.cos( _x/2 );
  var cY = Math.cos( _y/2 );
  var cZ = Math.cos( _z/2 );
  var sX = Math.sin( _x/2 );
  var sY = Math.sin( _y/2 );
  var sZ = Math.sin( _z/2 );

  var w = cX * cY * cZ - sX * sY * sZ;
  var x = sX * cY * cZ - cX * sY * sZ;
  var y = cX * sY * cZ + sX * cY * sZ;
  var z = cX * cY * sZ + sX * sY * cZ;

  return new THREE.Quaternion(x, y, z, w);
}

function uuidv4() {
    return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c =>
        (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)
    );
}

var clones = {};

const SCREEN_WIDTH = 4;
const SCREEN_HEIGHT = 2.5;
const CALIBRATION_INSET = 0.2;
const LASER_TIMEOUT_MS = 600;
var EMITTER_LOCAL = new THREE.Vector3(0, 1.3, 0); // center of the phone's top edge

const CALIBRATION_POINTS = [
    new THREE.Vector2(-SCREEN_WIDTH / 2 + CALIBRATION_INSET,  SCREEN_HEIGHT / 2 - CALIBRATION_INSET),
    new THREE.Vector2( SCREEN_WIDTH / 2 - CALIBRATION_INSET,  SCREEN_HEIGHT / 2 - CALIBRATION_INSET),
    new THREE.Vector2( SCREEN_WIDTH / 2 - CALIBRATION_INSET, -SCREEN_HEIGHT / 2 + CALIBRATION_INSET),
    new THREE.Vector2(-SCREEN_WIDTH / 2 + CALIBRATION_INSET, -SCREEN_HEIGHT / 2 + CALIBRATION_INSET),
    new THREE.Vector2(0, 0)
];

function setStatus(text) {
    document.getElementById('status').textContent = text;
}

function makeQR(data) {
    var typeNumber = 0;
    var errorCorrectionLevel = 'L';
    var qr = qrcode(typeNumber, errorCorrectionLevel);
    qr.addData(data);
    qr.make();
    document.getElementById('qr-code').innerHTML = qr.createImgTag(4);
}

function makePhoneClone(color) {
    var group = new THREE.Group();

    var body = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 2.6, 0.14),
        new THREE.MeshPhongMaterial({color: 0x11161f, shininess: 70})
    );
    group.add(body);

    var edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1.4, 2.6, 0.14)),
        new THREE.LineBasicMaterial({color: 0x73829a, transparent: true, opacity: 0.65})
    );
    group.add(edges);

    var screen = new THREE.Mesh(
        new THREE.PlaneGeometry(1.24, 2.36),
        new THREE.MeshBasicMaterial({color: color, transparent: true, opacity: 0.28})
    );
    screen.position.z = 0.071;
    group.add(screen);

    var screenInner = new THREE.Mesh(
        new THREE.PlaneGeometry(1.12, 2.18),
        new THREE.MeshBasicMaterial({color: 0x05070b, transparent: true, opacity: 0.9})
    );
    screenInner.position.z = 0.072;
    group.add(screenInner);

    var glow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 1.9),
        new THREE.MeshBasicMaterial({
            color: color,
            transparent: true,
            opacity: 0.35,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        })
    );
    glow.position.z = 0.073;
    group.add(glow);

    var notch = new THREE.Mesh(
        new THREE.CircleGeometry(0.065, 24),
        new THREE.MeshBasicMaterial({color: 0x020305})
    );
    notch.position.set(0, 1.11, 0.075);
    group.add(notch);

    var indicator = new THREE.Mesh(
        new THREE.PlaneGeometry(0.38, 0.028),
        new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.55})
    );
    indicator.position.set(0, -1.12, 0.075);
    group.add(indicator);

    // A faint, unrotated outline of the clone makes "upright" easy to see.
    var uprightFrame = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1.55, 2.75, 0.18)),
        new THREE.LineBasicMaterial({color: 0x4b5b73, transparent: true, opacity: 0.3})
    );
    uprightFrame.position.z = -0.04;

    var emitter = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 16, 16),
        new THREE.MeshBasicMaterial({color: color})
    );
    emitter.position.copy(EMITTER_LOCAL);
    group.add(emitter);

    var beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 1, 8),
        new THREE.MeshBasicMaterial({
            color: color,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        })
    );
    beam.visible = false;

    var spot = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 20, 20),
        new THREE.MeshBasicMaterial({
            color: color,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        })
    );
    spot.visible = false;

    return {group: group, frame: uprightFrame, beam: beam, spot: spot};
}

function layoutClones() {
    var items = Object.values(clones);
    var spacing = items.length > 2 ? 1.75 : 2.3;
    items.forEach(function(item, i) {
        var x = (i - (items.length - 1) / 2) * spacing;
        item.group.position.set(x, 0.15, 0);
        item.frame.position.x = x;
    });
}

// Least-squares solver via normal equations, for the 8-unknown homography.
function solveLinearSystem(A, b) {
    var n = A[0].length;
    var m = A.length;

    var normal = [];
    var rhs = [];
    for (var i = 0; i < n; i++) {
        normal.push(new Array(n).fill(0));
        rhs.push(0);
    }

    for (var i = 0; i < n; i++) {
        for (var j = 0; j < n; j++) {
            var sum = 0;
            for (var k = 0; k < m; k++) sum += A[k][i] * A[k][j];
            normal[i][j] = sum;
        }
        for (var k = 0; k < m; k++) rhs[i] += A[k][i] * b[k];
    }

    var M = normal.map(function(row, i) { return row.concat([rhs[i]]); });

    for (var col = 0; col < n; col++) {
        var pivot = col;
        for (var r = col + 1; r < n; r++) {
            if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
        }
        if (Math.abs(M[pivot][col]) < 1e-12) return null;

        var tmp = M[col]; M[col] = M[pivot]; M[pivot] = tmp;

        var pv = M[col][col];
        for (var c = col; c <= n; c++) M[col][c] /= pv;

        for (var r = 0; r < n; r++) {
            if (r === col) continue;
            var factor = M[r][col];
            if (Math.abs(factor) < 1e-12) continue;
            for (var c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
        }
    }

    return M.map(function(row) { return row[n]; });
}

// Fit a homography from projected phone direction to screen-local (u, v).
// samples: [{q: THREE.Quaternion, uv: THREE.Vector2}, ...]
function fitCalibration(samples) {
    if (samples.length !== CALIBRATION_POINTS.length) return null;

    var directions = samples.map(function(sample) {
        return new THREE.Vector3(0, 1, 0).applyQuaternion(sample.q).normalize();
    });

    var k = new THREE.Vector3();
    directions.forEach(function(d) { k.add(d); });
    if (k.lengthSq() < 1e-8) return null;
    k.normalize();

    var reference = Math.abs(k.z) > 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    var e1 = new THREE.Vector3().crossVectors(reference, k).normalize();
    var e2 = new THREE.Vector3().crossVectors(k, e1).normalize();

    var projected = [];
    for (var i = 0; i < directions.length; i++) {
        var den = directions[i].dot(k);
        if (den <= 0.01) return null;
        projected.push({
            s: directions[i].dot(e1) / den,
            t: directions[i].dot(e2) / den,
            uv: samples[i].uv
        });
    }

    function average(key) {
        var sum = 0;
        projected.forEach(function(p) { sum += p[key]; });
        return sum / projected.length;
    }
    function stddev(key, mean) {
        var sum = 0;
        projected.forEach(function(p) { sum += (p[key] - mean) * (p[key] - mean); });
        return Math.sqrt(sum / projected.length) || 1e-6;
    }

    var meanS = average('s'), meanT = average('t');
    var scaleS = stddev('s', meanS), scaleT = stddev('t', meanT);

    var A = [], b = [];
    projected.forEach(function(p) {
        var sn = (p.s - meanS) / scaleS;
        var tn = (p.t - meanT) / scaleT;
        var u = p.uv.x, v = p.uv.y;
        A.push([sn, tn, 1, 0, 0, 0, -u * sn, -u * tn]); b.push(u);
        A.push([0, 0, 0, sn, tn, 1, -v * sn, -v * tn]); b.push(v);
    });

    var H = solveLinearSystem(A, b);
    if (!H) return null;

    var error = 0;
    projected.forEach(function(p) {
        var sn = (p.s - meanS) / scaleS;
        var tn = (p.t - meanT) / scaleT;
        var w = H[6] * sn + H[7] * tn + 1;
        if (Math.abs(w) < 1e-9) return;
        var mu = (H[0] * sn + H[1] * tn + H[2]) / w;
        var mv = (H[3] * sn + H[4] * tn + H[5]) / w;
        error += (mu - p.uv.x) * (mu - p.uv.x) + (mv - p.uv.y) * (mv - p.uv.y);
    });

    return {
        k: k, e1: e1, e2: e2,
        meanS: meanS, scaleS: scaleS,
        meanT: meanT, scaleT: scaleT,
        H: H,
        rms: Math.sqrt(error / projected.length)
    };
}

function mapDirectionToScreen(calibration, direction) {
    var den = direction.dot(calibration.k);
    if (den <= 0.01) return null;

    var s = direction.dot(calibration.e1) / den;
    var t = direction.dot(calibration.e2) / den;
    var sn = (s - calibration.meanS) / calibration.scaleS;
    var tn = (t - calibration.meanT) / calibration.scaleT;

    var w = calibration.H[6] * sn + calibration.H[7] * tn + 1;
    if (Math.abs(w) < 1e-9) return null;

    var u = (calibration.H[0] * sn + calibration.H[1] * tn + calibration.H[2]) / w;
    var v = (calibration.H[3] * sn + calibration.H[4] * tn + calibration.H[5]) / w;
    return new THREE.Vector2(u, v);
}

window.onload = function() {
    var peer = new Peer();

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    const renderer = new THREE.WebGLRenderer({alpha: true, antialias: true});
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    document.getElementById('scene').appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xffffff, 0.5));
    const light = new THREE.DirectionalLight(0xffffff);
    light.position.set(0, 0, 1);
    scene.add(light);

    camera.position.z = 5;

    // Screen: a fixed rectangle in world space, positioned relative to the
    // phone clone's neutral pose (the world origin).
    const screenGeometry = new THREE.PlaneGeometry(SCREEN_WIDTH, SCREEN_HEIGHT);
    const screenMesh = new THREE.Mesh(screenGeometry, new THREE.MeshBasicMaterial({
        color: 0x14213a,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72
    }));
    scene.add(screenMesh);

    const screenBorder = new THREE.LineSegments(
        new THREE.EdgesGeometry(screenGeometry),
        new THREE.LineBasicMaterial({color: 0x6ad7ff, transparent: true, opacity: 0.8})
    );
    screenMesh.add(screenBorder);

    const markers = [];
    const ghosts = [];
    CALIBRATION_POINTS.forEach(function(point) {
        var marker = new THREE.Mesh(
            new THREE.RingGeometry(0.1, 0.145, 32),
            new THREE.MeshBasicMaterial({
                color: 0xffd166, side: THREE.DoubleSide,
                transparent: true, opacity: 0.95, depthWrite: false
            })
        );
        marker.position.set(point.x, point.y, 0.012);
        marker.visible = false;
        screenMesh.add(marker);
        markers.push(marker);

        var ghost = new THREE.Mesh(
            new THREE.SphereGeometry(0.06, 16, 16),
            new THREE.MeshBasicMaterial({
                color: 0x4de3d0, transparent: true, opacity: 0.85, depthWrite: false
            })
        );
        ghost.position.set(point.x, point.y, 0.015);
        ghost.visible = false;
        screenMesh.add(ghost);
        ghosts.push(ghost);
    });

    const screenControls = {
        x: document.getElementById('screen-x'),
        y: document.getElementById('screen-y'),
        z: document.getElementById('screen-z'),
        rx: document.getElementById('screen-rx'),
        ry: document.getElementById('screen-ry'),
        rz: document.getElementById('screen-rz')
    };
    const screenOutputs = {
        x: document.getElementById('screen-x-val'),
        y: document.getElementById('screen-y-val'),
        z: document.getElementById('screen-z-val'),
        rx: document.getElementById('screen-rx-val'),
        ry: document.getElementById('screen-ry-val'),
        rz: document.getElementById('screen-rz-val')
    };

    function syncScreenOutput(key) {
        var value = parseFloat(screenControls[key].value);
        screenOutputs[key].textContent = key.charAt(0) === 'r'
            ? Math.round(value) + '°'
            : value.toFixed(1);
    }

    Object.keys(screenControls).forEach(function(key) {
        syncScreenOutput(key);
        screenControls[key].addEventListener('input', function() {
            syncScreenOutput(key);
        });
    });

    function updateScreenTransform() {
        screenMesh.position.set(
            parseFloat(screenControls.x.value),
            parseFloat(screenControls.y.value),
            parseFloat(screenControls.z.value)
        );
        screenMesh.rotation.set(
            parseFloat(screenControls.rx.value) * degtorad,
            parseFloat(screenControls.ry.value) * degtorad,
            parseFloat(screenControls.rz.value) * degtorad
        );
    }

    var calibrationStatusElement = document.getElementById('calibration-status');

    function setCalibrationStatus(text, ready) {
        calibrationStatusElement.textContent = text;
        calibrationStatusElement.classList.toggle('ready', !!ready);
    }

    function startCalibration(uuid, conn) {
        var clone = clones[uuid];
        if (!clone) return;

        clone.calibrationState = 'calibrating';
        clone.calibration = null;
        clone.calibrated = false;
        clone.laserOn = false;
        clone.samples = [];
        clone.calibrationIndex = 0;
        clone.currentRawHitLocal = null;

        ghosts.forEach(function(ghost) { ghost.visible = false; });
        setCalibrationStatus('Point at marker 1/5 and tap Mark on the phone.');
        if (conn) conn.send(JSON.stringify({type: 'calibration_point', index: 0}));
    }

    function handleMark(uuid, conn) {
        var clone = clones[uuid];
        if (!clone || clone.calibrationState !== 'calibrating') return;

        if (!clone.currentRawHitLocal) {
            setCalibrationStatus('Point the beam at the marker first, then tap Mark.');
            return;
        }

        clone.samples.push({
            q: clone.group.quaternion.clone(),
            uv: CALIBRATION_POINTS[clone.calibrationIndex].clone()
        });

        var ghost = ghosts[clone.calibrationIndex];
        ghost.position.set(clone.currentRawHitLocal.x, clone.currentRawHitLocal.y, 0.015);
        ghost.visible = true;

        clone.calibrationIndex++;

        if (clone.calibrationIndex < CALIBRATION_POINTS.length) {
            setCalibrationStatus('Point at marker ' + (clone.calibrationIndex + 1) + '/5 and tap Mark.');
            conn.send(JSON.stringify({type: 'calibration_point', index: clone.calibrationIndex}));
            return;
        }

        var fit = fitCalibration(clone.samples);
        if (!fit) {
            setCalibrationStatus('Calibration failed (bad pointing angles). Restarting…');
            startCalibration(uuid, conn);
            return;
        }

        clone.calibration = fit;
        clone.calibrated = true;
        clone.calibrationState = 'ready';
        clone.laserOn = false;

        setCalibrationStatus('Calibrated — ' + fit.rms.toFixed(3) + ' units average error. Hold to laser.', true);
        conn.send(JSON.stringify({type: 'calibration_done', rms: fit.rms}));
    }

    function updateCalibrationVisuals(now) {
        var active = null;
        Object.values(clones).some(function(clone) {
            if (clone.calibrationState === 'calibrating') {
                active = clone;
                return true;
            }
            return false;
        });

        markers.forEach(function(marker, i) {
            marker.visible = !!active && active.calibrationIndex === i;
            if (marker.visible) {
                var pulse = 1 + 0.12 * Math.sin(now * 0.006);
                marker.scale.set(pulse, pulse, 1);
            }
        });
    }

    var laserRay = new THREE.Ray();
    var laserPlane = new THREE.Plane();
    var laserHit = new THREE.Vector3();
    var localHit = new THREE.Vector3();
    var screenNormal = new THREE.Vector3();
    var beamMidpoint = new THREE.Vector3();
    var upLocal = new THREE.Vector3(0, 1, 0);
    var beamQuaternion = new THREE.Quaternion();

    function hideLaser(clone) {
        clone.beam.visible = false;
        clone.spot.visible = false;
    }

    function setLaserVisual(clone, origin, direction, hitPoint) {
        clone.beam.visible = true;
        clone.spot.visible = true;

        var distance = origin.distanceTo(hitPoint);
        beamMidpoint.copy(origin).add(hitPoint).multiplyScalar(0.5);
        clone.beam.position.copy(beamMidpoint);
        beamQuaternion.setFromUnitVectors(upLocal, direction);
        clone.beam.quaternion.copy(beamQuaternion);
        clone.beam.scale.set(1, distance, 1);
        clone.spot.position.copy(hitPoint).addScaledVector(screenNormal, 0.02);
    }

    function emitterOriginAndDirection(clone) {
        clone.group.updateMatrixWorld(true);
        return {
            origin: EMITTER_LOCAL.clone().applyMatrix4(clone.group.matrixWorld),
            direction: upLocal.clone().transformDirection(clone.group.matrixWorld)
        };
    }

    // Used only while calibrating: shows the raw +Y beam so the user can aim.
    function updateRawLaser(clone) {
        var od = emitterOriginAndDirection(clone);
        laserRay.set(od.origin, od.direction);

        var hit = laserRay.intersectPlane(laserPlane, laserHit);
        if (!hit) {
            clone.currentRawHitLocal = null;
            hideLaser(clone);
            return;
        }

        localHit.copy(laserHit);
        screenMesh.worldToLocal(localHit);
        if (Math.abs(localHit.x) > SCREEN_WIDTH / 2 || Math.abs(localHit.y) > SCREEN_HEIGHT / 2) {
            clone.currentRawHitLocal = null;
            hideLaser(clone);
            return;
        }

        clone.currentRawHitLocal = localHit.clone();
        setLaserVisual(clone, od.origin, od.direction, laserHit);
    }

    // Used after calibration: homography maps orientation to a screen point.
    function updateMappedLaser(clone) {
        var od = emitterOriginAndDirection(clone);
        var uv = mapDirectionToScreen(clone.calibration, od.direction);

        if (!uv || Math.abs(uv.x) > SCREEN_WIDTH / 2 || Math.abs(uv.y) > SCREEN_HEIGHT / 2) {
            hideLaser(clone);
            return;
        }

        var hit = screenMesh.localToWorld(new THREE.Vector3(uv.x, uv.y, 0));
        setLaserVisual(clone, od.origin, od.direction, hit);
    }

    function updateLaser(clone) {
        if (clone.calibrationState === 'calibrating') {
            updateRawLaser(clone);
        } else if (clone.calibrated && clone.laserOn) {
            updateMappedLaser(clone);
        } else {
            hideLaser(clone);
        }
    }

    function updateReadout(data) {
        document.getElementById('readout').textContent =
            'α ' + (data.alpha === null ? '–' : data.alpha.toFixed(1)) +
            '   β ' + (data.beta === null ? '–' : data.beta.toFixed(1)) +
            '   γ ' + (data.gamma === null ? '–' : data.gamma.toFixed(1));
    }

    peer.on('open', function(id) {
        makeQR(new URL('phone.html', window.location.href).href + '#hid=' + id);
        setStatus('Waiting for a phone to connect…');

        peer.on('connection', function(conn) {
            conn.uuid = uuidv4();

            conn.on('data', function(data) {
                data = JSON.parse(data);
                if (!data || typeof data !== 'object') return;

                if ('color' in data) {
                    document.getElementById('qr-panel').classList.add('connected');

                    if (!(conn.uuid in clones)) {
                        clones[conn.uuid] = makePhoneClone(data.color);
                        scene.add(clones[conn.uuid].frame);
                        scene.add(clones[conn.uuid].group);
                        scene.add(clones[conn.uuid].beam);
                        scene.add(clones[conn.uuid].spot);
                        layoutClones();
                        startCalibration(conn.uuid, conn);
                    }

                    setStatus('Phone connected (' + Object.keys(clones).length + ')');
                } else if (data.type === 'calibration_mark') {
                    handleMark(conn.uuid, conn);
                } else if (data.type === 'recalibrate') {
                    startCalibration(conn.uuid, conn);
                } else if (data.type === 'laser_on') {
                    var laserClone = clones[conn.uuid];
                    if (laserClone && laserClone.calibrated) {
                        laserClone.laserOn = true;
                        laserClone.lastLaserOn = Date.now();
                    }
                } else if (data.type === 'laser_off') {
                    if (clones[conn.uuid]) clones[conn.uuid].laserOn = false;
                } else if ('reset_mirror' in data) {
                    // Exactly like the reference: the next orientation sample
                    // becomes the new "upright" baseline, so the clone snaps upright.
                    delete initial_matrices[conn.uuid];
                } else {
                    if (!(conn.uuid in clones)) return;

                    const q = euler2quaternion(data.alpha, data.beta, data.gamma);
                    const rotMatrix = new THREE.Matrix4();
                    rotMatrix.makeRotationFromQuaternion(q);

                    if (!(conn.uuid in initial_matrices)) {
                        if (CALIBRATION_TIME_MS < data.dt_ms) {
                            initial_matrices[conn.uuid] = rotMatrix;
                        }
                    } else {
                        rotMatrix.premultiply(initial_matrices[conn.uuid].clone().invert());
                        clones[conn.uuid].group.setRotationFromMatrix(rotMatrix);
                    }

                    updateReadout(data);
                }
            });

            conn.on('close', function() {
                if (conn.uuid in clones) {
                    scene.remove(clones[conn.uuid].group);
                    scene.remove(clones[conn.uuid].frame);
                    scene.remove(clones[conn.uuid].beam);
                    scene.remove(clones[conn.uuid].spot);
                    delete clones[conn.uuid];
                    layoutClones();
                }
                delete initial_matrices[conn.uuid];
                var n = Object.keys(clones).length;
                setStatus(n ? 'Phone connected (' + n + ')' : 'Waiting for a phone to connect…');
                if (!n) setCalibrationStatus('Not calibrated');
            });

            conn.on('error', function(err) {
                console.error('Connection error', err);
            });
        });
    });

    peer.on('error', function(err) {
        setStatus('PeerJS error: ' + err.type);
        console.error(err);
    });

    window.addEventListener('resize', function() {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });

    function animate() {
        requestAnimationFrame(animate);
        var now = performance.now();

        updateScreenTransform();
        screenMesh.updateMatrixWorld(true);
        screenNormal.set(0, 0, 1).transformDirection(screenMesh.matrixWorld);
        laserPlane.setFromNormalAndCoplanarPoint(screenNormal, screenMesh.position);

        Object.values(clones).forEach(function(clone) {
            // Fail-safe: stop the laser if the hold heartbeats stop arriving.
            if (clone.laserOn && Date.now() - clone.lastLaserOn > LASER_TIMEOUT_MS) {
                clone.laserOn = false;
            }
            updateLaser(clone);
        });

        updateCalibrationVisuals(now);
        renderer.render(scene, camera);
    }
    animate();
};
