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
$user = null;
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

    $activeChar['_csrf'] = function_exists('swarmlord_csrf_token') ? swarmlord_csrf_token() : '';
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

// Swarm capacity is only a maximum. Spawn only minions explicitly saved
// on this character; nearby/world NPCs are not automatically minions.
$initialCount = max(0, min(5000, count(
    is_array($activeChar['minion_roster'] ?? null) ? $activeChar['minion_roster'] : []
)));
?>
<!doctype html>
<html lang="en" data-bs-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Swarmlord — 3D World</title>
  <link href="assets/vendor/bootstrap/5.3.3/css/bootstrap.min.css" rel="stylesheet">
  <link href="assets/css/swarmlord.css?v=20261218-silver-gold-glass-1" rel="stylesheet">
  <link href="assets/css/inventoryGearUi.css" rel="stylesheet">
  <link href="assets/css/arpgHud.css?v=20261218-metallic-hotbar-telemetry-2" rel="stylesheet">
  <link rel="stylesheet" href="./assets/css/world.css?v=20261219-actor-hover-1">
</head>
<body>
  <div class="world-topbar d-flex flex-wrap justify-content-between align-items-center gap-2">
    <a class="world-brand" href="roster.php" aria-label="Swarmlord — character selection">
      <img src="assets/images/logo.webp" alt="Swarmlord" onerror="this.hidden=true;this.nextElementSibling.hidden=false">
      <span class="sl-brand-wordmark" hidden>SWARMLORD</span>
    </a>
    <div class="world-topbar-controls d-flex flex-wrap align-items-center gap-2">
      <div class="input-group input-group-sm world-time-control">
        <span class="input-group-text bg-secondary text-light">Minions</span>
        <input
          type="number"
          id="minion-count-input"
          class="form-control bg-black text-light"
          min="0"
          max="5000"
          value="<?= $initialCount ?>"
        />
        <button type="button" class="btn btn-outline-info" id="apply-minion-count-btn">Set</button>
      </div>
      <button type="button" class="btn btn-outline-warning btn-sm" id="add-100-minions-btn">+100</button>
      <button type="button" class="btn btn-outline-success btn-sm" id="rally-reset-btn">Rally to Player</button>
      <button type="button" class="btn btn-warning btn-sm fw-semibold text-dark" id="save-progress-btn">Save Position</button>
      <?php if (($user['role'] ?? '') === 'admin'): ?>
        <a href="../admin/index.php" class="btn btn-outline-info btn-sm" target="_blank" rel="noopener">Admin Backend ↗</a>
      <?php endif; ?>
      <a href="roster.php" class="btn btn-outline-light btn-sm">Switch Character</a>
    </div>
  </div>

  <div class="world-viewport-wrap" id="world-stage">
    <canvas id="world-canvas"></canvas>

    <section id="sl-arpg-hud" aria-label="Character combat HUD">
      <button class="sl-time-toggle" id="sl-time-toggle" type="button" title="Toggle day and night" aria-label="Toggle day and night"><span class="sl-time-icon" id="sl-time-icon">☀</span><span class="sl-time-phase" id="sl-time-phase">DAY</span></button>
      <div class="sl-arpg-bottom">
        <div class="sl-orb health" aria-label="Health">
          <div class="sl-orb-fill" id="sl-hp-fill"></div>
          <div class="sl-orb-label"><span>Health</span><strong id="sl-hp-value">-- / --</strong></div>
        </div>
        <div class="sl-actionbar" aria-label="Action bar">
          <button class="sl-action-slot" type="button" title="Attack · Mouse 1 / F" data-action="attack">⚔<small>F</small></button>
          <button class="sl-action-slot" type="button" title="Inventory · I" data-action="inventory">▣<small>I</small></button>
          <button class="sl-action-slot" type="button" title="World map · M" data-action="map">⌖<small>M</small></button>
          <button class="sl-action-slot" type="button" title="Jump · Space" data-action="jump">↟<small>␣</small></button>
          <button class="sl-action-slot" type="button" title="Rally swarm · Shift + click" data-action="rally">✥<small>⇧</small></button>
          <button class="sl-action-slot" type="button" title="Character stats · C" data-action="character">☷<small>C</small></button>
        </div>
        <div class="sl-orb stamina" aria-label="Stamina">
          <div class="sl-orb-fill" id="sl-stamina-fill"></div>
          <div class="sl-orb-label"><span>Stamina</span><strong id="sl-stamina-value">100 / 100</strong></div>
        </div>
      </div>
      <div class="sl-arpg-name"><?= $escape((string)($activeChar['name'] ?? 'Adventurer')) ?> · LEVEL <?= (int)($activeChar['level'] ?? 1) ?></div>
      <div class="sl-xp-wrap" title="Experience"><div class="sl-xp-fill" id="sl-xp-fill"></div></div>
      <aside class="sl-arpg-panel" id="sl-character-panel" aria-label="Character statistics">
        <h3>Character</h3>
        <div class="sl-stat-row"><span>Level</span><strong><?= (int)($activeChar['level'] ?? 1) ?></strong></div>
        <div class="sl-stat-row"><span>Experience</span><strong><?= (int)($activeChar['xp'] ?? 0) ?> XP</strong></div>
        <div class="sl-stat-row"><span>Archetype</span><strong><?= $escape((string)($activeChar['archetype'] ?? 'Broodbinder')) ?></strong></div>
        <div class="sl-stat-row"><span>Health</span><strong><?= (int)($activeChar['stats']['hp'] ?? 100) ?> / <?= (int)($activeChar['stats']['max_hp'] ?? 100) ?></strong></div>
        <div class="sl-stat-row"><span>Attack</span><strong><?= (int)($activeChar['stats']['attack'] ?? 0) ?></strong></div>
        <div class="sl-stat-row"><span>Defense</span><strong><?= (int)($activeChar['stats']['defense'] ?? 0) ?></strong></div>
        <div class="sl-stat-row"><span>Minion health</span><strong><?= (int)($activeChar['stats']['minion_hp'] ?? 0) ?></strong></div>
        <div class="sl-stat-row"><span>Minion damage</span><strong><?= (int)($activeChar['stats']['minion_damage'] ?? 0) ?></strong></div>
        <div class="sl-stat-row"><span>Swarm capacity</span><strong><?= (int)($activeChar['swarm_cap'] ?? 1) ?></strong></div>
        <div class="sl-stat-row"><span>Morality</span><strong><?= (int)($activeChar['morality'] ?? 0) ?></strong></div>
        <div class="sl-stat-row"><span>Weapon</span><strong><?= $escape((string)($activeChar['gear']['weapon'] ?? 'None')) ?></strong></div>
      </aside>
    </section>

    <section class="world-pause-menu" id="world-pause-menu" aria-label="Game menu" aria-hidden="true">
      <header class="world-pause-header">
        <span class="world-pause-version" id="world-game-version">DEV BUILD · 2026.12.17</span>
        <div class="world-pause-title">SWARMLORD</div>
        <div class="world-pause-subtitle">Game Menu <span class="ms-1">· ESC to resume</span></div>
      </header>
      <div class="world-pause-body">
        <nav class="world-pause-actions" aria-label="Game options">
          <button type="button" data-menu-section="character">♙ &nbsp; Character / World</button>
          <button type="button" data-menu-section="keybindings">⌨ &nbsp; Keybindings</button>
          <button type="button" data-menu-section="audio">♫ &nbsp; Audio</button>
          <button type="button" data-menu-section="graphics">▧ &nbsp; Graphics</button>
          <button type="button" data-menu-section="world">◎ &nbsp; World Settings</button>
          <a href="roster.php">♙ &nbsp; Switch Character</a>
          <a class="exit-action" href="logout.php">↪ &nbsp; Exit Game</a>
        </nav>
        <section class="world-pause-section" data-menu-panel="character">
          <h6>Character / World</h6>
          <div class="world-character-summary">
            <div><span>Character</span><strong><?= $escape((string)($activeChar['name'] ?? 'Swarmlord')) ?></strong></div>
            <div><span>Archetype</span><strong><?= $escape((string)($activeChar['archetype'] ?? 'Broodbinder')) ?></strong></div>
            <div><span>Level</span><strong><?= (int)($activeChar['level'] ?? 1) ?></strong></div>
            <div><span>Zone</span><strong><?= $escape((string)($activeChar['zone'] ?? 'Frontier')) ?></strong></div>
            <div><span>World Seed</span><strong>#<?= (int)($activeChar['world_seed'] ?? 0) ?></strong></div>
            <div><span>Morality</span><strong><?= (int)($activeChar['morality'] ?? 0) ?></strong></div>
          </div>
        </section>
        <section class="world-pause-section" data-menu-panel="keybindings">
          <h6 class="text-info">Keybindings</h6>
          <div class="small text-light mb-3">
            WASD / Arrows — Move<br>
            Right Mouse Drag — Orbit camera<br>
            Training Dummy · Mouse 1 / F to attack<br>
            Shift + Left Click — Rally swarm<br>
            Ctrl — Toggle crouch / stealth<br>
            Space — Jump<br>
            E — Open / close nearby hut door<br>
            I — Inventory &amp; Gear<br>
            M — World Map<br>
            Esc — Game Menu
          </div>
          <div class="card">
            <div class="card-header py-2 fw-semibold small">Controls</div>
            <div class="card-body py-2 small hud-muted">
              <ul class="mb-0 ps-3">
                <li><strong>WASD / Arrows:</strong> Move character</li>
                <li><strong>Ctrl:</strong> Toggle crouch / stealth (reduced visibility)</li>
                <li><strong>World:</strong> Accelerated 24-minute day/night cycle</li>
                <li><strong>Right-drag:</strong> Orbit camera</li>
                <li><strong>Mouse 1:</strong> Attack · <strong>Shift + Left Click:</strong> Rally swarm</li>
                <li><strong>F:</strong> Attack training dummy (keyboard fallback)</li>
                <li><strong>E:</strong> Open / close nearby hut door</li>
                <li><strong>I:</strong> Toggle Inventory &amp; Gear</li>
                <li><strong>M:</strong> Toggle World Map</li>
              </ul>
            </div>
          </div>
        </section>
        <section class="world-pause-section" data-menu-panel="audio">
          <h6 class="text-info">Audio</h6>
          <label for="world-audio-volume">Master Volume <output id="world-audio-volume-value">100%</output></label>
          <input id="world-audio-volume" type="range" min="0" max="100" value="100">
          <div class="form-text">Volume preference is saved locally. Audio playback will use this setting as game audio is added.</div>
        </section>
        <section class="world-pause-section" data-menu-panel="graphics">
          <h6 class="text-info">Graphics</h6>
          <label for="world-graphics-quality">Quality Preset</label>
          <select id="world-graphics-quality" class="form-select form-select-sm bg-dark text-light">
            <option value="high">High</option><option value="balanced">Balanced</option><option value="performance">Performance</option>
          </select>
          <div class="form-text">Adjusts renderer pixel ratio and shadow quality.</div>
        </section>
        <section class="world-pause-section" data-menu-panel="world">
          <h6 class="text-info">World Settings</h6>
          <label for="world-setting-time">Time of Day</label>
          <input id="world-setting-time" class="form-control form-control-sm bg-dark text-light" type="time" value="12:00">
          <label for="world-setting-day-length">Full Day Length (real minutes)</label>
          <input id="world-setting-day-length" class="form-control form-control-sm bg-dark text-light" type="number" min="2" max="240" value="24">
          <button type="button" class="btn btn-sm btn-info mt-3" id="world-setting-apply">Apply World Settings</button>
        </section>
        <div class="world-pause-footer">
          <span class="small text-secondary">ESC · Resume Game</span>
          <button type="button" class="btn btn-sm btn-outline-light" id="world-menu-resume">Resume</button>
        </div>
      </div>
    </section>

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
          <div class="telemetry-performance mb-2" id="hud-fps">FPS: --</div>
          <div class="mb-1">Position: <strong class="text-warning" id="hud-pos">(0.0, 0.0)</strong></div>
          <div class="mb-1">Active Minions: <strong class="text-warning" id="hud-minions">0 / 0</strong></div>
          <div class="mb-1">Swarm Order: <strong class="text-success" id="hud-rally">Following Player</strong></div>
          <div class="text-info mt-1" id="save-status">Ready</div>
          <div class="text-info mt-1 fw-semibold" id="hud-world-time">World Time: 12:00 · Day</div>
          <div class="text-success mt-1 fw-semibold" id="hud-stealth">Stealth: crouch to reduce exposure</div>
        </div>
      </div>


    </div>

    <?php if ($error !== ''): ?>
      <div class="alert alert-danger position-fixed top-0 start-50 translate-middle-x mt-3 world-runtime-alert">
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
        "three": "./assets/vendor/three/0.170.0/build/three.module.js",
        "three/addons/": "./assets/vendor/three/0.170.0/examples/jsm/"
      }
    }
  </script>
  <script type="module" src="./assets/js/world3d.js?v=20261219-live-character-sync-2"></script>
  <script type="module">
    import { initArpgHud } from './assets/js/arpgHud.js?v=20261219-live-character-sync-2';
    const arpgHud = initArpgHud(window.SWARMLORD_WORLD_CONFIG || {});
    document.querySelectorAll('#sl-arpg-hud [data-action]').forEach((button) => {
      button.addEventListener('click', () => {
        const action = button.dataset.action;
        if (action === 'inventory') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyI', bubbles: true }));
        if (action === 'map') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM', bubbles: true }));
        if (action === 'character') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true }));
        if (action === 'rally') document.getElementById('rally-reset-btn')?.click();
        if (action === 'attack') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', bubbles: true }));
        if (action === 'jump') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
      });
    });
  </script>
  <script type="module">
    import { initInventoryGearUI } from './assets/js/inventoryGearUi.js?v=20261219-preview-renderer-1';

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