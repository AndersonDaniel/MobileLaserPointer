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
var EMITTER_LOCAL = new THREE.Vector3(0, 1.3, 0); // center of the phone's top edge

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

    var laserRay = new THREE.Ray();
    var laserPlane = new THREE.Plane();
    var laserHit = new THREE.Vector3();
    var localHit = new THREE.Vector3();
    var screenNormal = new THREE.Vector3();
    var beamMidpoint = new THREE.Vector3();
    var upLocal = new THREE.Vector3(0, 1, 0);
    var beamQuaternion = new THREE.Quaternion();

    function updateLaser(clone) {
        clone.group.updateMatrixWorld(true);

        var origin = EMITTER_LOCAL.clone().applyMatrix4(clone.group.matrixWorld);
        var direction = upLocal.clone().transformDirection(clone.group.matrixWorld);
        laserRay.set(origin, direction);

        screenNormal.set(0, 0, 1).transformDirection(screenMesh.matrixWorld);
        laserPlane.setFromNormalAndCoplanarPoint(screenNormal, screenMesh.position);

        var hit = laserRay.intersectPlane(laserPlane, laserHit);
        var onScreen = false;
        if (hit) {
            localHit.copy(laserHit);
            screenMesh.worldToLocal(localHit);
            onScreen = Math.abs(localHit.x) <= SCREEN_WIDTH / 2 &&
                       Math.abs(localHit.y) <= SCREEN_HEIGHT / 2;
        }

        clone.beam.visible = onScreen;
        clone.spot.visible = onScreen;
        if (!onScreen) return;

        var distance = origin.distanceTo(laserHit);
        beamMidpoint.copy(origin).add(laserHit).multiplyScalar(0.5);
        clone.beam.position.copy(beamMidpoint);
        beamQuaternion.setFromUnitVectors(upLocal, direction);
        clone.beam.quaternion.copy(beamQuaternion);
        clone.beam.scale.set(1, distance, 1);
        clone.spot.position.copy(laserHit).addScaledVector(screenNormal, 0.02);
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

                if ('color' in data) {
                    document.getElementById('qr-panel').classList.add('connected');

                    if (!(conn.uuid in clones)) {
                        clones[conn.uuid] = makePhoneClone(data.color);
                        scene.add(clones[conn.uuid].frame);
                        scene.add(clones[conn.uuid].group);
                        scene.add(clones[conn.uuid].beam);
                        scene.add(clones[conn.uuid].spot);
                        layoutClones();
                    }

                    setStatus('Phone connected (' + Object.keys(clones).length + ')');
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
        updateScreenTransform();
        screenMesh.updateMatrixWorld(true);
        Object.values(clones).forEach(updateLaser);
        renderer.render(scene, camera);
    }
    animate();
};
