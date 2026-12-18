<?php
declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/layout.php';

$error = '';
$info = '';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    swarmlord_require_csrf();
    $action = (string)($_POST['action'] ?? '');

    if ($action === 'login') {
        $res = login_user(
            (string)($_POST['username'] ?? ''),
            (string)($_POST['password'] ?? '')
        );
        if (!empty($res['ok'])) {
            header('Location: roster.php');
            exit;
        }
        $error = (string)($res['error'] ?? 'Login failed.');
    } elseif ($action === 'dev_quick_login') {
        $res = dev_quick_login_test_account();
        if (!empty($res['ok'])) {
            header('Location: roster.php');
            exit;
        }
        $error = (string)($res['error'] ?? 'Development quick login failed.');
    } elseif ($action === 'autologin' || $action === 'test_login') {
        $res = autologin_test_account();
        if (!empty($res['ok'])) {
            header('Location: roster.php');
            exit;
        }
        $error = (string)($res['error'] ?? 'Could not sign into test account.');
    } elseif ($action === 'register') {
        $username = (string)($_POST['username'] ?? $_POST['reg_username'] ?? '');
        $password = (string)($_POST['password'] ?? $_POST['reg_password'] ?? '');
        $res = register_account($username, $password);
        if (!empty($res['ok'])) {
            header('Location: roster.php');
            exit;
        }
        $error = (string)($res['error'] ?? 'Registration failed.');
    }
}

$allChars = [];
$charsFile = defined('SWARMLORD_CHARACTERS_FILE') ? SWARMLORD_CHARACTERS_FILE : (__DIR__ . '/../data/characters.json');
if (function_exists('get_all_characters')) {
    $allChars = get_all_characters();
} elseif (function_exists('read_json_store')) {
    $allChars = read_json_store($charsFile);
} elseif (is_file($charsFile)) {
    $decoded = json_decode((string)@file_get_contents($charsFile), true);
    if (is_array($decoded)) {
        $allChars = $decoded;
    }
}
$allChars = array_values(array_filter(is_array($allChars) ? $allChars : [], 'is_array'));

// The landing-page renderer only receives presentation-safe fields. Never fall
// back to another account's character when the visitor is unauthenticated.
$showcaseSource = null;
$curUser = current_user();
if (is_array($curUser)) {
    $uid = (string)($curUser['id'] ?? '');
    $uname = strtolower((string)($curUser['username'] ?? ''));
    foreach ($allChars as $c) {
        $cAcct = (string)($c['account_id'] ?? '');
        $cUser = strtolower((string)($c['username'] ?? ''));
        if (($uid !== '' && $cAcct === $uid) || ($uname !== '' && ($cAcct === $uname || $cUser === $uname))) {
            $showcaseSource = $c;
            break;
        }
    }
}

$showcaseChar = [
    'name' => 'Vaelen',
    'archetype' => 'Broodbinder',
    'morality' => 0,
    'coat_hex' => '#3b5978',
    'accent_hex' => '#38bdf8',
    'starting_minions' => 24,
    'swarm_cap' => 80,
    'gear' => [],
];
if (is_array($showcaseSource)) {
    foreach (['name', 'archetype', 'morality', 'coat_hex', 'accent_hex', 'swarm_cap', 'gear'] as $field) {
        if (array_key_exists($field, $showcaseSource)) {
            $showcaseChar[$field] = $showcaseSource[$field];
        }
    }
    // The preview uses a fixed display count, not the player's saved roster.
    $showcaseChar['starting_minions'] = 24;
}
$showcaseChar['gear'] = is_array($showcaseChar['gear'] ?? null) ? $showcaseChar['gear'] : [];

$objectsList = [];
$objsFile = defined('SWARMLORD_OBJECTS_FILE') ? SWARMLORD_OBJECTS_FILE : (__DIR__ . '/../data/objects.json');
if (function_exists('swarmlord_load_objects')) {
    $objectsList = swarmlord_load_objects();
} elseif (function_exists('get_all_objects')) {
    $objectsList = get_all_objects();
} elseif (function_exists('read_json_store')) {
    $objectsList = read_json_store($objsFile);
} elseif (is_file($objsFile)) {
    $decoded = json_decode((string)@file_get_contents($objsFile), true);
    if (is_array($decoded)) {
        $objectsList = $decoded;
    }
}
if (!is_array($objectsList)) {
    $objectsList = [];
}

render_header('Landing & Account Login', 'landing', '');
?>

<canvas id="landing-canvas" class="position-fixed top-0 start-0 w-100 h-100" style="z-index: 0; background: #0d131f;"></canvas>

<div class="position-relative min-vh-100 py-3" style="z-index: 1; pointer-events: none;">
  <div class="d-flex justify-content-between align-items-start flex-wrap gap-3">
    <div>
      <div class="sl-page-brand sl-landing-brand">
        <img class="sl-page-logo" src="assets/images/logo.png" alt="Swarmlord" onerror="this.hidden=true;this.nextElementSibling.hidden=false">
        <span class="sl-brand-wordmark" hidden>SWARMLORD</span>
      </div>
      <div id="landing-model-status" class="small text-warning">Loading core-humanoid.glb...</div>
      <div class="d-flex gap-2 mt-2" style="pointer-events: auto;">
        <a href="roster.php" class="btn btn-sm btn-outline-light">Character Select</a>
        <?php if (current_user() && ((current_user()['role'] ?? '') === 'admin')): ?>
          <a href="../admin/index.php" class="btn btn-sm btn-outline-info">Admin Panel</a>
        <?php endif; ?>
      </div>
    </div>

    <div class="col-12 col-md-5 col-lg-4 ms-auto" id="login-card" style="pointer-events: auto;">
      <?php if ($error !== ''): ?>
        <div class="alert alert-danger py-2 small"><?= h($error) ?></div>
      <?php endif; ?>
      <?php if ($info !== ''): ?>
        <div class="alert alert-info py-2 small"><?= h($info) ?></div>
      <?php endif; ?>

      <div class="card shadow-lg bg-dark bg-opacity-90 border-secondary">
        <div class="card-body">
          <ul class="nav nav-tabs nav-fill mb-3" role="tablist">
            <li class="nav-item" role="presentation">
              <button class="nav-link active" data-bs-toggle="tab" data-bs-target="#tab-login" type="button">Login</button>
            </li>
            <li class="nav-item" role="presentation">
              <button class="nav-link" data-bs-toggle="tab" data-bs-target="#tab-register" type="button">Create Account</button>
            </li>
          </ul>

          <div class="tab-content">
            <div class="tab-pane fade show active" id="tab-login">
              <form method="post">
<?= swarmlord_csrf_field() ?>
                <input type="hidden" name="action" value="login">
                <div class="mb-2">
                  <label class="form-label small">Username</label>
                  <input type="text" name="username" class="form-control form-control-sm bg-dark text-light border-secondary" required autofocus>
                </div>
                <div class="mb-3">
                  <label class="form-label small">Password</label>
                  <input type="password" name="password" class="form-control form-control-sm bg-dark text-light border-secondary" required>
                </div>
                <button type="submit" class="btn btn-warning w-100 fw-semibold text-dark">Sign In</button>
              </form>
            </div>

            <div class="tab-pane fade" id="tab-register">
              <form method="post">
<?= swarmlord_csrf_field() ?>
                <input type="hidden" name="action" value="register">
                <div class="mb-2">
                  <label class="form-label small">New Username</label>
                  <input type="text" name="username" class="form-control form-control-sm bg-dark text-light border-secondary" minlength="3" maxlength="24" required>
                </div>
                <div class="mb-3">
                  <label class="form-label small">Password</label>
                  <input type="password" name="password" class="form-control form-control-sm bg-dark text-light border-secondary" minlength="4" required>
                </div>
                <button type="submit" class="btn btn-info w-100 fw-semibold text-dark">Create Account</button>
              </form>
            </div>
          </div>

          <?php if (defined('SWARMLORD_DEV_QUICK_LOGIN_ENABLED') && SWARMLORD_DEV_QUICK_LOGIN_ENABLED): ?>
            <hr class="my-3 border-secondary">
            <form method="post">
<?= swarmlord_csrf_field() ?>
              <input type="hidden" name="action" value="dev_quick_login">
              <button type="submit" class="btn btn-outline-success btn-sm w-100">
                DEV QUICK LOGIN — <?= h((string)SWARMLORD_TEST_USERNAME) ?> (Player)
              </button>
            </form>
          <?php endif; ?>

          <?php if (defined('SWARMLORD_AUTOLOGIN_ENABLED') && SWARMLORD_AUTOLOGIN_ENABLED): ?>
            <hr class="my-3 border-secondary">
            <form method="post">
<?= swarmlord_csrf_field() ?>
              <input type="hidden" name="action" value="autologin">
              <button type="submit" class="btn btn-outline-success btn-sm w-100">
                Auto-Login (Dev Test Account: <?= h((string)(defined('SWARMLORD_TEST_USERNAME') ? SWARMLORD_TEST_USERNAME : 'testlord')) ?>)
              </button>
            </form>
          <?php endif; ?>
        </div>
      </div>
    </div>
  </div>
</div>


<script>
  window.SWARMLORD_SHOWCASE_CHAR = <?= json_encode($showcaseChar, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) ?>;
  window.SWARMLORD_OBJECTS = <?= json_encode($objectsList, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) ?>;
</script>
<script type="module">
  import * as THREE from 'three';
  import { createAvatarInstance } from './assets/js/avatarFactory.js';
  import { createHybridGearMesh } from './assets/js/gearBuilder.js';

  const canvas = document.getElementById('landing-canvas');
  const statusEl = document.getElementById('landing-model-status');
  const charObj = window.SWARMLORD_SHOWCASE_CHAR || {};
  const catalog = Array.isArray(window.SWARMLORD_OBJECTS) ? window.SWARMLORD_OBJECTS : [];
  const objById = new Map();
  for (const o of catalog) {
    if (o && o.id) objById.set(String(o.id), o);
  }

  function findBone(root, candidates) {
    if (!root || typeof root.getObjectByName !== 'function') return null;
    for (const name of candidates) {
      const hit = root.getObjectByName(name);
      if (hit) return hit;
    }
    const lowerTargets = candidates.map((n) => n.toLowerCase());
    let matched = null;
    root.traverse((obj) => {
      if (!matched && obj && obj.name) {
        const l = obj.name.toLowerCase();
        if (lowerTargets.some((t) => l === t || l.includes(t))) matched = obj;
      }
    });
    return matched;
  }

  if (canvas) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d131f);
    scene.fog = new THREE.FogExp2(0x0d131f, 0.022);

    const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 160);
    camera.position.set(0, 5.5, 12);
    camera.lookAt(0, 1.2, 0);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);

    scene.add(new THREE.HemisphereLight(0x8fa8c8, 0x26211b, 1.15));
    const dirLight = new THREE.DirectionalLight(0xffd28a, 1.6);
    dirLight.position.set(10, 18, 10);
    scene.add(dirLight);

    function getGroundHeight(x, z) {
      return Math.sin(x * 0.12) * Math.cos(z * 0.12) * 1.2 + Math.cos(x * 0.25 + z * 0.18) * 0.35;
    }

    const groundGeo = new THREE.PlaneGeometry(90, 90, 48, 48);
    groundGeo.rotateX(-Math.PI / 2);
    const pos = groundGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, getGroundHeight(pos.getX(i), pos.getZ(i)));
    }
    groundGeo.computeVertexNormals();
    scene.add(new THREE.Mesh(
      groundGeo,
      new THREE.MeshStandardMaterial({ color: 0x2f4534, flatShading: true, roughness: 0.9 })
    ));

    const coatHex = charObj.coat_hex || '#3b5978';
    const accentHex = charObj.accent_hex || '#38bdf8';
    const minionCount = Math.max(4, Math.min(80, Number(charObj.starting_minions ?? charObj.swarm_cap ?? 80)));

    const minions = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), flatShading: true }),
      minionCount
    );
    scene.add(minions);

    const dummy = new THREE.Object3D();
    let avatar = null;

    const candidateUrls = [
      './assets/models/core-humanoid.glb',
      '../core-humanoid.glb',
      './core-humanoid.glb',
    ];

    async function loadAvatarFromCandidates() {
      let lastErr = null;
      for (const glbUrl of candidateUrls) {
        try {
          const inst = await createAvatarInstance({
            glbUrl,
            idleClip: 'Idle_A',
            moveClip: 'Walk',
          });
          return { inst, glbUrl };
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr || new Error('Unable to load core-humanoid.glb from any candidate path');
    }

    loadAvatarFromCandidates()
      .then(async ({ inst, glbUrl }) => {
        avatar = inst;
        scene.add(avatar.root);
        avatar.applyAppearance({
          archetype: charObj.archetype || 'Broodbinder',
          morality: Number(charObj.morality ?? 0),
          tintHex: coatHex,
          accentHex,
          idleClip: 'Idle_A',
          moveClip: 'Walk',
        });

        const slotAnchors = {
          head: findBone(avatar.root, ['head', 'Head', 'mixamorigHead']),
          torso: findBone(avatar.root, ['spine_03', 'spine_02', 'chest', 'Spine2', 'mixamorigSpine2']),
          legs: findBone(avatar.root, ['pelvis', 'hips', 'Hips', 'mixamorigHips']),
          weapon: findBone(avatar.root, ['hand_r', 'hand_R', 'RightHand', 'mixamorigRightHand']),
        };

        const gear = charObj.gear && typeof charObj.gear === 'object' ? charObj.gear : {};
        for (const slot of ['head', 'torso', 'legs', 'weapon']) {
          const rawVal = gear[slot];
          if (!rawVal || String(rawVal).toLowerCase() === 'none') continue;
          const hit = objById.get(String(rawVal));
          const mesh = await createHybridGearMesh({
            slot,
            modelKey: hit?.model_key || hit?.id || String(rawVal),
            coatHex: hit?.coat_hex || coatHex,
            accentHex: hit?.accent_hex || accentHex,
            modelsBaseUrl: './assets/models',
          });
          if (mesh) {
            if (slotAnchors[slot]) {
              slotAnchors[slot].add(mesh);
            } else {
              avatar.root.add(mesh);
            }
          }
        }

        if (statusEl) {
          const charLabel = charObj.name ? `${charObj.name} (${charObj.archetype || 'Swarmlord'})` : glbUrl;
          statusEl.textContent = `Base rig ready: ${charLabel}`;
          statusEl.className = 'small text-success';
        }
      })
      .catch((err) => {
        console.error('Failed to load core-humanoid.glb:', err);
        if (statusEl) {
          statusEl.textContent = `Failed to load core-humanoid.glb (${err?.message || 'check file path'})`;
          statusEl.className = 'small text-danger';
        }
      });

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight, false);
    });

    const clock = new THREE.Clock();
    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.getElapsedTime();

      const mx = Math.cos(t * 0.35) * 4.5;
      const mz = Math.sin(t * 0.35) * 4.5;
      const my = getGroundHeight(mx, mz);

      if (avatar) {
        avatar.root.position.set(mx, my, mz);
        avatar.root.rotation.y = -t * 0.35;
        avatar.update(dt, { speed: 1.5, isGrounded: true });
      }

      const rallyX = mx + Math.cos(t * 0.7) * 3.0;
      const rallyZ = mz + Math.sin(t * 0.7) * 3.0;
      for (let i = 0; i < minionCount; i++) {
        const angle = (i / minionCount) * Math.PI * 2 + t * 1.3;
        const radius = 1.1 + (i % 6) * 0.45;
        const x = rallyX + Math.cos(angle) * radius;
        const z = rallyZ + Math.sin(angle) * radius;
        const y = getGroundHeight(x, z) + 0.22;

        dummy.position.set(x, y, z);
        dummy.rotation.set(0, -angle, 0);
        dummy.updateMatrix();
        minions.setMatrixAt(i, dummy.matrix);
      }
      minions.instanceMatrix.needsUpdate = true;

      camera.position.x = Math.sin(t * 0.14) * 12;
      camera.position.z = Math.cos(t * 0.14) * 12;
      camera.lookAt(mx * 0.5, my + 1.1, mz * 0.5);

      renderer.render(scene, camera);
    }
    animate();
  }
</script>

<?php
render_footer();