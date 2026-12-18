<?php
// File: public/world.php
declare(strict_types=1);

/**
 * Active 3D Swarm World view for Swarmlord.
 * Loads the authenticated player's selected character from session/JSON storage,
 * hydrates window.SWARMLORD_WORLD_CONFIG, window.SWARMLORD_MINIONS, and window.SWARMLORD_OBJECTS_CATALOG,
 * and mounts the modular Three.js world.
 */
$error = '';
$activeChar = null;
$worldJson = 'null';
$minionsJson = '[]';
$objectsJson = '[]';

try {
    $charsFile = __DIR__ . '/../includes/characters.php';
    $minionsFile = __DIR__ . '/../includes/minions.php';
    $objectsFile = __DIR__ . '/../includes/objects.php';
    $layoutFile = __DIR__ . '/../includes/layout.php';

    if (!is_file($charsFile)) {
        throw new RuntimeException('Missing includes/characters.php at ' . $charsFile);
    }

    require_once $charsFile;
    if (is_file($minionsFile)) {
        require_once $minionsFile;
    }
    if (is_file($objectsFile)) {
        require_once $objectsFile;
    }
    if (is_file($layoutFile)) {
        require_once $layoutFile;
    }

    if (function_exists('ensure_data_store')) {
        ensure_data_store();
    }

    $user = require_login();
    $chars = get_characters_for_account((string)($user['id'] ?? ''));

    $activeCharId = $_SESSION['active_character_id'] ?? ($chars[0]['id'] ?? null);
    $activeChar = is_string($activeCharId) && $activeCharId !== ''
        ? find_character_by_id($activeCharId)
        : null;

    if (!$activeChar || (string)($activeChar['account_id'] ?? '') !== (string)($user['id'] ?? '')) {
        if (!empty($chars)) {
            $activeChar = $chars[0];
            $_SESSION['active_character_id'] = $activeChar['id'];
        } else {
            header('Location: roster.php');
            exit;
        }
    }

    $worldJson = json_encode(
        $activeChar,
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR
    );

    $minionsList = function_exists('swarmlord_load_minions') ? swarmlord_load_minions() : [];
    $minionsJson = json_encode(
        $minionsList,
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR
    );

    $objectsList = [];
    if (function_exists('swarmlord_load_objects')) {
        $objectsList = swarmlord_load_objects();
    } elseif (is_file(__DIR__ . '/../data/objects.json')) {
        $decodedObjs = json_decode((string)file_get_contents(__DIR__ . '/../data/objects.json'), true);
        if (is_array($decodedObjs)) {
            $objectsList = $decodedObjs;
        }
    }
    $objectsJson = json_encode(
        $objectsList,
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR
    );
} catch (Throwable $e) {
    if (function_exists('log_swarmlord_error')) {
        log_swarmlord_error('public/world.php', $e);
    } else {
        @error_log('[Swarmlord public/world.php] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    }
    $error = 'World initialization failed: ' . $e->getMessage();
}

$escape = static fn(string $value): string => function_exists('h')
    ? h($value)
    : htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

$initialCount = max(1, min(5000, (int)($activeChar['swarm_cap'] ?? 20)));
?>
<!doctype html>
<html lang="en" data-bs-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Swarmlord — 3D World</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
  <link href="assets/css/swarmlord.css" rel="stylesheet">
  <link href="assets/css/inventoryGearUi.css" rel="stylesheet">
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #0b0f17;
      color: #f8fafc;
      border: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
    }

    .world-topbar {
      background: rgba(15, 23, 42, 0.94);
      border: 0 !important;
      border-bottom: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
    }

    .world-viewport-wrap {
      position: relative;
      width: 100vw;
      height: calc(100vh - 52px);
      overflow: hidden;
      background: #0b0f17;
      border: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
    }

    #world-canvas {
      display: block;
      width: 100%;
      height: 100%;
      cursor: crosshair;
      border: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
    }

    .world-fps-badge {
      position: absolute;
      top: 14px;
      left: 14px;
      z-index: 20;
      padding: 4px 10px;
      background: rgba(15, 23, 42, 0.85);
      color: #34d399;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.85rem;
      border: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
    }

    .world-overlay-hud {
      position: absolute;
      top: 14px;
      right: 14px;
      width: 300px;
      max-width: calc(100vw - 28px);
      z-index: 20;
      border: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
    }

    .world-map-window {
      position: absolute;
      z-index: 40;
      left: 50%;
      top: 50%;
      width: min(560px, calc(100vw - 36px));
      height: min(560px, calc(100% - 36px));
      min-width: 260px;
      min-height: 260px;
      display: none;
      flex-direction: column;
      transform: translate(-50%, -50%);
      background: rgba(8, 13, 24, 0.96);
      border: 1px solid rgba(148, 163, 184, 0.55);
      box-shadow: 0 18px 55px rgba(0, 0, 0, 0.55);
      resize: both;
      overflow: hidden;
    }
    .world-map-window.is-open { display: flex; }
    .world-map-titlebar {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 9px 12px;
      background: rgba(30, 41, 59, 0.98);
      color: #f8fafc;
      font-weight: 700;
      cursor: move;
      user-select: none;
      touch-action: none;
    }
    .world-map-content {
      flex: 1 1 auto;
      min-height: 0;
      padding: 10px;
    }
    #world-map-canvas {
      display: block;
      width: 100%;
      height: 100%;
      image-rendering: pixelated;
      background: #090d16;
    }
    .world-map-hint {
      color: #94a3b8;
      font-size: 11px;
      font-weight: 400;
    }

    .world-overlay-hud .card,
    .world-overlay-hud .card-header,
    .world-overlay-hud .card-body,
    .world-topbar .form-control,
    .world-topbar .input-group-text,
    .world-topbar .btn,
    .world-topbar .badge,
    .alert {
      border: 0 !important;
      border-top: 0 !important;
      border-right: 0 !important;
      border-bottom: 0 !important;
      border-left: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
      outline: 0 !important;
    }

    .world-overlay-hud .card {
      background: rgba(15, 23, 42, 0.88) !important;
      color: #f8fafc !important;
    }

    .world-overlay-hud .card-header {
      background: rgba(30, 41, 59, 0.92) !important;
      color: #fbbf24 !important;
    }

    .world-overlay-hud .hud-muted {
      color: #e2e8f0 !important;
    }
  </style>
</head>
<body>
  <div class="world-topbar px-3 py-2 d-flex flex-wrap justify-content-between align-items-center gap-2">
    <div>
      <span class="fw-bold fs-5 text-light"><?= $escape((string)($activeChar['name'] ?? 'Swarmlord')) ?></span>
      <span class="badge bg-info text-dark ms-1">
        <?= $escape((string)($activeChar['archetype'] ?? 'Broodbinder')) ?> · Lv. <?= (int)($activeChar['level'] ?? 1) ?>
      </span>
      <span class="text-light small ms-2">
        Zone: <strong><?= $escape((string)($activeChar['zone'] ?? 'Frontier')) ?></strong> ·
        Seed: <strong>#<?= (int)($activeChar['world_seed'] ?? 0) ?></strong> ·
        Morality: <strong><?= (int)($activeChar['morality'] ?? 0) ?></strong>
      </span>
    </div>
    <div class="d-flex flex-wrap align-items-center gap-2">
      <div class="input-group input-group-sm" style="width: 185px;">
        <span class="input-group-text bg-secondary text-light">Minions</span>
        <input
          type="number"
          id="minion-count-input"
          class="form-control bg-black text-light"
          min="1"
          max="5000"
          value="<?= $initialCount ?>"
        />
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

    <div class="world-fps-badge" id="hud-fps">FPS: --</div>

    <section class="world-map-window" id="world-map-window" aria-label="World map" aria-hidden="true">
      <header class="world-map-titlebar" id="world-map-titlebar">
        <span>World Map <span class="world-map-hint">· M to close · drag to move · resize from corner</span></span>
        <button type="button" class="btn btn-sm btn-outline-light" id="world-map-close">Close</button>
      </header>
      <div class="world-map-content">
        <canvas id="world-map-canvas" width="512" height="512" aria-label="Discovered world map"></canvas>
      </div>
    </section>

    <div class="world-overlay-hud">
      <div class="card mb-2">
        <div class="card-header py-2 fw-semibold small">Live Telemetry</div>
        <div class="card-body py-2 small hud-muted">
          <div class="mb-1">Position: <strong class="text-warning" id="hud-pos">(0.0, 0.0)</strong></div>
          <div class="mb-1">Active Minions: <strong class="text-warning" id="hud-minions">0 / 0</strong></div>
          <div class="mb-1">Swarm Order: <strong class="text-success" id="hud-rally">Following Player</strong></div>
          <div class="text-info mt-1" id="save-status">Ready</div>
          <div class="text-info mt-1 fw-semibold" id="hud-world-time">World Time: 12:00 · Day</div>
          <div class="text-warning mt-1 fw-semibold" id="hud-combat">Training Dummy · Mouse 1 / F to attack</div>
          <div class="text-success mt-1 fw-semibold" id="hud-stealth">Stealth: crouch to reduce exposure</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header py-2 fw-semibold small">Controls</div>
        <div class="card-body py-2 small hud-muted">
          <ul class="mb-0 ps-3">
            <li><strong>WASD / Arrows:</strong> Move character</li>
            <li><strong>Ctrl:</strong> Toggle crouch / stealth (reduced visibility)</li>
            <li><strong>World:</strong> Accelerated 24-minute day/night cycle</li>
            <li><strong>Right-drag / Q &amp; E:</strong> Orbit camera</li>
            <li><strong>Mouse 1:</strong> Attack · <strong>Shift + Left Click:</strong> Rally swarm</li>
            <li><strong>F:</strong> Attack training dummy (keyboard fallback)</li>
            <li><strong>I:</strong> Toggle Inventory &amp; Gear</li>
            <li><strong>M:</strong> Toggle World Map</li>
          </ul>
        </div>
      </div>
    </div>

    <?php if ($error !== ''): ?>
      <div class="alert alert-danger position-fixed top-0 start-50 translate-middle-x mt-3" style="z-index: 2000;">
        <?= $escape($error) ?>
      </div>
    <?php endif; ?>
  </div>

  <script>
    window.SWARMLORD_WORLD_CONFIG = <?= $worldJson ?>;
    window.SWARMLORD_MINIONS = <?= $minionsJson ?>;
    window.SWARMLORD_OBJECTS_CATALOG = <?= $objectsJson ?>;
  </script>
  <script type="importmap">
    {
      "imports": {
        "three": "https://unpkg.com/three@0.170.0/build/three.module.js",
        "three/addons/": "https://unpkg.com/three@0.170.0/examples/jsm/"
      }
    }
  </script>
  <script type="module" src="./assets/js/world3d.js"></script>
  <script type="module">
    import { initInventoryGearUI } from './assets/js/inventoryGearUi.js';

    window.SWARMLORD_INVENTORY_UI = initInventoryGearUI({
      characterConfig: window.SWARMLORD_WORLD_CONFIG,
      catalog: window.SWARMLORD_OBJECTS_CATALOG,
      onGearChange({ characterConfig }) {
        const refresh = window.SWARMLORD_REFRESH_PLAYER_GEAR;
        if (typeof refresh === 'function') {
          Promise.resolve(refresh(characterConfig)).catch((error) => {
            console.error('[Swarmlord] Player gear refresh failed:', error);
          });
          return;
        }
        console.error('[Swarmlord] Player gear refresh bridge is not ready; equipment was changed in the inventory UI but the world avatar was not refreshed.');
      },
    });
  </script>
</body>
</html>