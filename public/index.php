<?php
declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/layout.php';
require_once __DIR__ . '/../includes/minions.php';
require_once __DIR__ . '/../includes/objects.php';

$error = '';
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    swarmlord_require_csrf();
    $action = (string)($_POST['action'] ?? '');

    if ($action === 'login') {
        $res = login_user((string)($_POST['username'] ?? ''), (string)($_POST['password'] ?? ''));
        if (!empty($res['ok'])) {
            $target = (($res['user']['role'] ?? '') === 'admin') ? '../admin/index.php' : 'roster.php';
            header('Location: ' . $target, true, 302);
            exit;
        }
        $error = (string)($res['error'] ?? 'Login failed.');
    } elseif ($action === 'register') {
        $res = register_account(
            (string)($_POST['username'] ?? ''),
            (string)($_POST['password'] ?? '')
        );
        if (!empty($res['ok'])) { header('Location: roster.php'); exit; }
        $error = (string)($res['error'] ?? 'Registration failed.');
    } elseif ($action === 'dev_quick_login') {
        $res = dev_quick_login_test_account();
        if (!empty($res['ok'])) {
            $target = (($res['user']['role'] ?? '') === 'admin') ? '../admin/index.php' : 'roster.php';
            header('Location: ' . $target, true, 302);
            exit;
        }
        $error = (string)($res['error'] ?? 'Development quick login failed.');
    }
}

$minionCatalog = array_values(swarmlord_load_minions());
$showcaseRoster = $minionCatalog;
shuffle($showcaseRoster);
$showcaseCount = min(count($showcaseRoster), random_int(7, 11));
$minionRoster = [];
$showcaseRoster = array_slice($showcaseRoster, 0, $showcaseCount);
$heroId = 'landing-showcase-minion-1';
foreach ($showcaseRoster as $i => $definition) {
    $hp = (int)($definition['stats']['hp'] ?? 25);
    $minionRoster[] = [
        'id' => 'landing-showcase-minion-' . ($i + 1),
        'definition_id' => (string)($definition['id'] ?? ''),
        'spec' => $definition,
        'rank' => $i === 0 ? 'hero' : 'soldier',
        'leader_id' => $i === 0 ? null : $heroId,
        'hp' => $hp,
        'max_hp' => $hp,
        'damage' => (int)($definition['stats']['attack'] ?? 6),
        'speed' => (float)($definition['stats']['speed'] ?? 7.2),
    ];
}

$archetypes = ['Broodbinder', 'Warden', 'Vermin Shepherd', 'Blight Weaver', 'Carrion Warden'];
$appearances = [
    ['coat' => '#3b5978', 'accent' => '#c6a45f', 'morality' => 0],
    ['coat' => '#5b314f', 'accent' => '#d6a36b', 'morality' => -55],
    ['coat' => '#42664d', 'accent' => '#d2bd70', 'morality' => 55],
    ['coat' => '#68605a', 'accent' => '#8bb4b8', 'morality' => 12],
    ['coat' => '#55477a', 'accent' => '#c78b70', 'morality' => -28],
];
$appearance = $appearances[random_int(0, count($appearances) - 1)];
$archetype = $archetypes[random_int(0, count($archetypes) - 1)];
$gearSets = [
    ['head' => 'none', 'torso' => 'tunic_cloth', 'legs' => 'trousers_cloth', 'weapon' => 'staff_wood'],
    ['head' => 'hood_leather', 'torso' => 'tunic_leather', 'legs' => 'trousers_leather', 'weapon' => 'sword_iron'],
    ['head' => 'helm_iron', 'torso' => 'armor_iron', 'legs' => 'greaves_iron', 'weapon' => 'axe_iron'],
    ['head' => 'none', 'torso' => 'robe_cloth', 'legs' => 'trousers_cloth', 'weapon' => 'wand_wood'],
];
$landingConfig = [
    'id' => 'landing-showcase',
    'name' => 'Wanderer',
    'archetype' => $archetype,
    'level' => random_int(4, 18),
    'world_seed' => random_int(1000, 999999),
    'pos_x' => 0,
    'pos_z' => 0,
    'coat_hex' => $appearance['coat'],
    'accent_hex' => $appearance['accent'],
    'morality' => $appearance['morality'],
    'gear' => $gearSets[random_int(0, count($gearSets) - 1)],
    'inventory' => [],
    'minion_roster' => $minionRoster,
];
?>
<!doctype html>
<html lang="en" data-bs-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Swarmlord — Command the Swarm</title>
  <link href="assets/vendor/bootstrap/5.3.3/css/bootstrap.min.css" rel="stylesheet">
  <link href="assets/css/swarmlord.css?v=20261218-silver-gold-glass-1" rel="stylesheet">
  <script type="importmap">
    {
      "imports": {
        "three": "./assets/vendor/three/0.170.0/build/three.module.js",
        "three/addons/": "./assets/vendor/three/0.170.0/examples/jsm/"
      }
    }
  </script>
  <link rel="stylesheet" href="./assets/css/landing.css?v=20261219-css-extract-1">
</head>
<body>
  <main id="landing-screen">
    <header id="landing-brand" aria-label="Swarmlord">
      <canvas id="landing-logo-smoke" aria-hidden="true"></canvas>
      <img src="assets/images/logo.webp" alt="Swarmlord">
    </header>

    <section id="landing-world-stage" aria-label="A living snapshot of the Swarmlord world">
      <canvas id="landing-world-canvas"></canvas>
    </section>

    <section id="landing-login" aria-label="Account access">
      <?php if ($error !== ''): ?>
        <div id="landing-error" class="alert py-2 px-3 small"><?= h($error) ?></div>
      <?php endif; ?>
      <div class="card">
        <div class="card-body">
          <ul class="nav nav-tabs nav-fill mb-3" role="tablist">
            <li class="nav-item" role="presentation">
              <button class="nav-link active" data-bs-toggle="tab" data-bs-target="#landing-login-tab" type="button">Sign In</button>
            </li>
            <li class="nav-item" role="presentation">
              <button class="nav-link" data-bs-toggle="tab" data-bs-target="#landing-register-tab" type="button">Create Account</button>
            </li>
          </ul>
          <div class="tab-content">
            <div class="tab-pane fade show active" id="landing-login-tab">
              <form method="post" autocomplete="on">
                <?= swarmlord_csrf_field() ?>
                <input type="hidden" name="action" value="login">
                <div class="mb-3">
                  <label class="form-label" for="landing-username">Username</label>
                  <input id="landing-username" type="text" name="username" class="form-control" autocomplete="username" required autofocus>
                </div>
                <div class="mb-3">
                  <label class="form-label" for="landing-password">Password</label>
                  <input id="landing-password" type="password" name="password" class="form-control" autocomplete="current-password" required>
                </div>
                <button type="submit" class="btn btn-warning w-100 fw-semibold">Enter the World</button>
              </form>
            </div>
            <div class="tab-pane fade" id="landing-register-tab">
              <form method="post" autocomplete="on">
                <?= swarmlord_csrf_field() ?>
                <input type="hidden" name="action" value="register">
                <div class="mb-3">
                  <label class="form-label" for="landing-new-username">New Username</label>
                  <input id="landing-new-username" type="text" name="username" class="form-control" minlength="3" maxlength="24" autocomplete="username" required>
                </div>
                <div class="mb-3">
                  <label class="form-label" for="landing-new-password">Password</label>
                  <input id="landing-new-password" type="password" name="password" class="form-control" minlength="4" autocomplete="new-password" required>
                </div>
                <button type="submit" class="btn btn-info w-100 fw-semibold text-dark">Create Account</button>
              </form>
            </div>
          </div>
          <?php if (defined('SWARMLORD_DEV_QUICK_LOGIN_ENABLED') && SWARMLORD_DEV_QUICK_LOGIN_ENABLED): ?>
            <form method="post" class="mt-3">
              <?= swarmlord_csrf_field() ?>
              <input type="hidden" name="action" value="dev_quick_login">
              <button type="submit" class="btn dev-login btn-sm w-100">Development Quick Login</button>
            </form>
          <?php endif; ?>
        </div>
      </div>
    </section>
  </main>

  <script>
    window.SWARMLORD_LANDING_CONFIG = <?= json_encode($landingConfig, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>;
    window.SWARMLORD_LANDING_MINIONS = <?= json_encode($minionCatalog, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>;
  </script>
  <script src="assets/vendor/bootstrap/5.3.3/js/bootstrap.bundle.min.js"></script>
  <script src="./assets/js/landing-logo-smoke.js?v=20261218-letter-smoke-1"></script>
  <script type="module" src="./assets/js/landing-showcase.js?v=20261218-rolling-showcase-terrain-1"></script>
</body>
</html>
