<?php
declare(strict_types=1);

/**
 * Active 3D Swarm World view for Swarmlord.
 * Loads the authenticated player's selected character from session/JSON storage,
 * hydrates window.SWARMLORD_WORLD_CONFIG and window.SWARMLORD_MINIONS,
 * and mounts the modular Three.js world.
 */

$error = '';
$activeChar = null;
$worldJson = 'null';
$minionsJson = '[]';

try {
    $charsFile = __DIR__ . '/../includes/characters.php';
    $minionsFile = __DIR__ . '/../includes/minions.php';

    if (!is_file($charsFile)) {
        throw new RuntimeException('Missing includes/characters.php at ' . $charsFile);
    }

    require_once $charsFile;
    if (is_file($minionsFile)) {
        require_once $minionsFile;
    }

    ensure_data_store();

    // Enforce authentication before loading character or world state.
    $user = require_login();
    $chars = get_characters_for_account((string)($user['id'] ?? ''));

    $activeCharId = $_SESSION['active_character_id'] ?? ($chars[0]['id'] ?? null);
    $activeChar = is_string($activeCharId) && $activeCharId !== ''
        ? find_character_by_id($activeCharId)
        : null;

    // Ensure the loaded character belongs to the logged-in account.
    if (!$activeChar || (string)($activeChar['account_id'] ?? '') !== (string)($user['id'] ?? '')) {
        if (!empty($chars)) {
            $activeChar = $chars[0];
            $_SESSION['active_character_id'] = $activeChar['id'];
        } else {
            header('Location: roster.php');
            exit;
        }
    }

    $catalogMinions = function_exists('swarmlord_load_minions') ? swarmlord_load_minions() : [];

    $worldJson = json_encode(
        $activeChar,
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR
    );
    $minionsJson = json_encode(
        $catalogMinions,
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR
    );
} catch (Throwable $e) {
    if (function_exists('log_swarmlord_error')) {
        log_swarmlord_error('public/world.php', $e);
    } else {
        @error_log('[Swarmlord public/world.php] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    }
    $error = 'World initialization failed: ' . $e->getMessage() . ' (details written to data/swarmlord_error.log if writable).';
}

$escape = static fn(string $value): string => function_exists('h')
    ? h($value)
    : htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
?>
<!doctype html>
<html lang="en" data-bs-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Swarmlord — 3D World</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
  <style>
    html, body {
      height: 100%;
      margin: 0;
      background: #0b0e14;
      overflow: hidden;
    }
    .world-shell {
      display: flex;
      flex-direction: column;
      height: 100vh;
    }
    .world-viewport-wrap {
      position: relative;
      flex: 1 1 auto;
      min-height: 0;
      background: #090d14;
    }
    #world-canvas {
      width: 100%;
      height: 100%;
      display: block;
    }
    .world-fps-badge {
      position: absolute;
      top: 0.75rem;
      left: 0.75rem;
      z-index: 5;
      background: rgba(15, 19, 28, 0.85);
      border: 1px solid rgba(255, 255, 255, 0.15);
      color: #ffc107;
      padding: 0.25rem 0.6rem;
      border-radius: 0.375rem;
      font-size: 0.8rem;
      font-weight: 600;
    }
    .world-overlay-hud {
      position: absolute;
      top: 0.75rem;
      right: 0.75rem;
      z-index: 5;
      width: 260px;
      max-width: calc(100% - 1.5rem);
    }
    .world-map-box {
      position: absolute;
      bottom: 0.75rem;
      right: 0.75rem;
      z-index: 5;
      width: 220px;
      background: rgba(15, 19, 28, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.15);
      border-radius: 0.5rem;
      padding: 0.5rem;
    }
    #world-map-canvas {
      width: 100%;
      height: 140px;
      display: block;
      background: #070a0f;
      border-radius: 0.25rem;
    }
  </style>
</head>
<body>
<?php if ($error !== '' || !$activeChar): ?>
  <div class="container py-5">
    <div class="alert alert-danger shadow">
      <h2 class="h5">Unable to Enter World</h2>
      <p class="mb-3"><?= $escape($error !== '' ? $error : 'No active character available.') ?></p>
      <a href="roster.php" class="btn btn-warning btn-sm text-dark fw-semibold">Back to Character Roster</a>
    </div>
  </div>
<?php else: ?>
  <div class="world-shell">
    <div class="bg-dark border-bottom border-secondary px-3 py-2 d-flex flex-wrap justify-content-between align-items-center gap-2">
      <div>
        <span class="fw-bold fs-5 text-light"><?= $escape((string)($activeChar['name'] ?? 'Unnamed')) ?></span>
        <span class="badge bg-info text-dark ms-1">
          <?= $escape((string)($activeChar['archetype'] ?? 'Vermin Shepherd')) ?> · Lv. <?= (int)($activeChar['level'] ?? 1) ?>
        </span>
        <span class="text-light-emphasis small ms-2">
          Zone: <strong class="text-light"><?= $escape((string)($activeChar['zone'] ?? 'Ashen Hollow')) ?></strong> ·
          Seed: <strong class="text-warning">#<?= (int)($activeChar['world_seed'] ?? 1337) ?></strong> ·
          Morality: <strong class="text-light"><?= (int)($activeChar['morality'] ?? 0) ?></strong>
        </span>
      </div>

      <div class="d-flex flex-wrap align-items-center gap-2">
        <div class="input-group input-group-sm" style="width: 175px;">
          <span class="input-group-text bg-secondary text-light border-secondary">Minions</span>
          <input
            type="number"
            id="minion-count-input"
            class="form-control bg-black text-light border-secondary"
            min="1"
            max="5000"
            value="<?= max(1, min(5000, (int)($activeChar['starting_minions'] ?? 1))) ?>"
          >
          <button type="button" class="btn btn-outline-info" id="apply-minion-count-btn">Set</button>
        </div>
        <button type="button" class="btn btn-outline-warning btn-sm" id="add-100-minions-btn">+100</button>
        <button type="button" class="btn btn-outline-success btn-sm" id="rally-reset-btn">Rally to Player</button>
        <button type="button" class="btn btn-warning btn-sm fw-semibold text-dark" id="save-progress-btn">Save Position</button>
        <a href="roster.php" class="btn btn-outline-light btn-sm">Switch Character</a>
      </div>
    </div>

    <div class="world-viewport-wrap" id="world-stage">
      <canvas id="world-canvas"></canvas>

      <div class="world-fps-badge shadow" id="hud-fps">FPS: --</div>

      <div class="world-overlay-hud">
        <div class="card bg-dark bg-opacity-90 border-secondary mb-2 shadow">
          <div class="card-header py-2 fw-semibold small">Live Telemetry</div>
          <div class="card-body py-2 small text-light-emphasis">
            <div class="mb-1">Position: <strong class="text-warning" id="hud-pos">(0.0, 0.0)</strong></div>
            <div class="mb-1">Active Minions: <strong class="text-warning" id="hud-minions">0 / 0</strong></div>
            <div class="mb-1">Swarm Order: <strong class="text-success" id="hud-rally">Following Player</strong></div>
            <div class="mb-1">
              Chunks Mapped: <strong class="text-info" id="hud-chunks">0</strong>
              <div class="text-secondary" style="font-size: 0.72rem;" id="hud-map-seed">
                Seed: #<?= (int)($activeChar['world_seed'] ?? 1337) ?>
              </div>
            </div>
            <div class="text-info mt-1" id="save-status">Ready</div>
          </div>
        </div>

        <div class="card bg-dark bg-opacity-90 border-secondary shadow">
          <div class="card-header py-2 fw-semibold small">Controls</div>
          <div class="card-body py-2 small text-light-emphasis">
            <ul class="mb-0 ps-3">
              <li><strong>WASD / Arrows:</strong> Move character</li>
              <li><strong>Drag Mouse / Q &amp; E:</strong> Orbit camera</li>
              <li><strong>Scroll:</strong> Zoom · <strong>Left Click:</strong> Rally swarm</li>
            </ul>
          </div>
        </div>
      </div>

      <div class="world-map-box shadow">
        <div class="d-flex justify-content-between align-items-center small mb-1">
          <span class="fw-semibold text-light">World Map</span>
          <span class="text-secondary" style="font-size: 0.72rem;" id="hud-zone">
            <?= $escape((string)($activeChar['zone'] ?? 'Ashen Hollow')) ?>
          </span>
        </div>
        <canvas id="world-map-canvas"></canvas>
      </div>
    </div>
  </div>

  <script type="importmap">
    {
      "imports": {
        "three": "https://unpkg.com/three@0.170.0/build/three.module.js",
        "three/addons/": "https://unpkg.com/three@0.170.0/examples/jsm/"
      }
    }
  </script>
  <script>
    window.SWARMLORD_WORLD_CONFIG = <?= $worldJson ?>;
    window.SWARMLORD_MINIONS = <?= $minionsJson ?>;
  </script>
  <script type="module" src="assets/js/world3d.js"></script>
<?php endif; ?>

  <script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js"></script>
</body>
</html>