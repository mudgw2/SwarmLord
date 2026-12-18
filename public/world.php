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
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
  <link href="assets/css/swarmlord.css?v=20261218-silver-gold-glass-1" rel="stylesheet">
  <link href="assets/css/inventoryGearUi.css" rel="stylesheet">
  <link href="assets/css/arpgHud.css?v=20261218-metallic-hotbar-telemetry-2" rel="stylesheet">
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

    .world-pause-menu {
      position: absolute; z-index: 60; left: 50%; top: 50%;
      width: min(440px, calc(100% - 32px)); max-height: calc(100% - 32px);
      display: none; flex-direction: column; overflow: hidden;
      transform: translate(-50%, -50%);
      background: linear-gradient(160deg, rgba(16, 27, 47, .98), rgba(5, 9, 18, .98));
      border: 1px solid rgba(148, 163, 184, .5);
      box-shadow: 0 24px 80px rgba(0,0,0,.7);
    }
    .world-pause-menu.is-open { display: flex; }
    .world-pause-header { position: relative; padding: 18px 22px 14px; border-bottom: 1px solid rgba(148,163,184,.2); }
    .world-pause-version { position: absolute; top: 8px; right: 10px; color: #94a3b8; font-size: 9px; letter-spacing: .04em; }
    .world-pause-title { color: #f8fafc; font-size: 22px; font-weight: 800; letter-spacing: .12em; }
    .world-pause-subtitle { color: #94a3b8; font-size: 11px; }
    .world-pause-body { padding: 16px 22px 20px; overflow-y: auto; }
    .world-pause-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }
    .world-pause-actions button, .world-pause-actions a {
      min-height: 44px; display: flex; align-items: center; justify-content: flex-start;
      text-align: left; padding: 10px 13px; color: #e2e8f0;
      background: rgba(51,65,85,.48); border: 1px solid rgba(148,163,184,.2);
      text-decoration: none; font-size: 13px; font-weight: 600;
    }
    .world-pause-actions button:hover, .world-pause-actions a:hover {
      background: rgba(30,64,100,.8); border-color: rgba(96,165,250,.65); color: #fff;
    }
    .world-pause-actions .exit-action { color: #fca5a5; }
    .world-pause-section { display: none; margin-top: 15px; padding: 13px; background: rgba(15,23,42,.75); border: 1px solid rgba(148,163,184,.2); }
    .world-pause-section.is-active { display: block; }
    .world-pause-section label { display: block; margin: 9px 0 4px; color: #cbd5e1; font-size: 12px; }
    .world-pause-section input, .world-pause-section select { width: 100%; }
    .world-pause-section .form-text { color: #94a3b8; font-size: 10px; }
    .world-pause-footer { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; }
    @media (max-width: 480px) { .world-pause-actions { grid-template-columns: 1fr; } }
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

    /* Silver/gold smoked-glass world chrome. The health/stamina orbs and
       actionbar retain their existing sizing and visual treatment. */
    .world-topbar {
      min-height: 58px;
      padding: 7px 12px !important;
      background: linear-gradient(110deg, rgba(5,8,13,.92), rgba(20,23,29,.86)) !important;
      border-bottom: 1px solid rgba(198,164,95,.42) !important;
      box-shadow: 0 8px 26px rgba(0,0,0,.32);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
    }
    .world-topbar .btn,
    .world-topbar .input-group-text,
    .world-topbar .form-control {
      border: 1px solid rgba(174,185,198,.28) !important;
      background: rgba(8,12,18,.72) !important;
      color: #dce1e8 !important;
      border-radius: 3px !important;
      box-shadow: inset 0 1px rgba(255,255,255,.04), 0 4px 12px rgba(0,0,0,.22) !important;
    }
    .world-topbar .btn:hover {
      border-color: rgba(229,199,127,.72) !important;
      color: #f0d99d !important;
      background: rgba(115,91,49,.28) !important;
    }
    .world-topbar .btn-warning {
      background: linear-gradient(135deg,#dfc17d,#a8874d) !important;
      color: #17130c !important;
    }
    .world-brand {
      display: flex;
      align-items: center;
      flex: 0 0 auto;
      min-width: 0;
      padding-right: 12px;
    }
    .world-brand img {
      display: block;
      width: 116px;
      height: 40px;
      object-fit: contain;
      object-position: left center;
      filter: drop-shadow(0 3px 9px rgba(0,0,0,.7));
    }
    .world-brand .sl-brand-wordmark { font-size: 12px; }
    .world-topbar-controls { margin-left: auto; justify-content: flex-end; }
    .world-pause-menu {
      background: linear-gradient(150deg,rgba(26,29,34,.97),rgba(5,8,13,.98)) !important;
      border: 1px solid rgba(198,164,95,.5) !important;
      box-shadow: 0 24px 90px rgba(0,0,0,.78), inset 0 1px rgba(255,255,255,.07) !important;
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
    }
    .world-pause-header {
      background: linear-gradient(100deg,rgba(177,190,204,.08),rgba(198,164,95,.09));
      border-bottom-color: rgba(198,164,95,.28) !important;
    }
    .world-pause-title { color: #e3c783 !important; text-shadow: 0 2px 14px #000; }
    .world-pause-subtitle { color: #aeb8c4 !important; }
    .world-pause-actions button, .world-pause-actions a {
      background: rgba(122,132,145,.12) !important;
      border-color: rgba(173,185,198,.2) !important;
      color: #d9dfe6 !important;
      box-shadow: inset 0 1px rgba(255,255,255,.04);
    }
    .world-pause-actions button:hover, .world-pause-actions a:hover {
      background: rgba(164,132,72,.2) !important;
      border-color: rgba(229,199,127,.58) !important;
      color: #f4dfaa !important;
    }
    .world-pause-section {
      background: rgba(5,8,13,.66) !important;
      border-color: rgba(173,185,198,.18) !important;
      color: #dce1e8;
    }
    .world-pause-section h6 { color: #e2c47e !important; }
    .world-character-summary {
      display: grid;
      grid-template-columns: repeat(2,minmax(0,1fr));
      gap: 8px 16px;
      margin-top: 13px;
      padding: 12px;
      background: rgba(3,6,10,.42);
      border: 1px solid rgba(173,185,198,.16);
    }
    .world-character-summary span {
      display: block;
      color: #8f9aa8;
      font-size: 9px;
      letter-spacing: .12em;
      text-transform: uppercase;
    }
    .world-character-summary strong {
      color: #e5d09a;
      font-size: 12px;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .world-overlay-hud .card {
      background: rgba(7,11,17,.78) !important;
      border: 1px solid rgba(173,185,198,.18) !important;
      box-shadow: 0 12px 32px rgba(0,0,0,.36), inset 0 1px rgba(255,255,255,.04) !important;
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
    }
    .world-overlay-hud .card-header {
      color: #e2c47e !important;
      background: rgba(164,132,72,.12) !important;
      border-bottom: 1px solid rgba(198,164,95,.2) !important;
    }
    .world-map-window {
      background: rgba(7,11,17,.94) !important;
      border-color: rgba(198,164,95,.45) !important;
      box-shadow: 0 20px 70px rgba(0,0,0,.72) !important;
      backdrop-filter: blur(16px);
    }
    .world-map-titlebar {
      color: #e2c47e !important;
      background: rgba(164,132,72,.12) !important;
      border-bottom-color: rgba(198,164,95,.22) !important;
    }
    @media (max-width: 760px) {
      .world-topbar { align-items: stretch !important; }
      .world-brand { padding-right: 0; }
      .world-brand img { width: 96px; height: 34px; }
      .world-topbar-controls { width: 100%; margin-left: 0; justify-content: flex-start; }
      .world-viewport-wrap { height: calc(100vh - 104px) !important; }
    }


    /* Borderless game chrome: use smoked glass, light and depth instead of boxes. */
    .world-topbar {
      border: 0 !important;
      box-shadow: 0 10px 30px rgba(0,0,0,.34), inset 0 -1px rgba(198,164,95,.12) !important;
      background: linear-gradient(105deg,rgba(7,10,15,.96),rgba(24,27,32,.9) 55%,rgba(9,12,17,.96)) !important;
    }
    .world-brand img {
      width: min(280px, 34vw) !important;
      height: 42px !important;
      max-width: 100%;
      object-fit: contain !important;
      object-position: left center !important;
      flex: 0 1 auto;
      filter: drop-shadow(0 3px 12px rgba(0,0,0,.65));
    }
    .world-topbar .btn,.world-topbar .input-group-text,.world-topbar .badge {
      border: 0 !important; box-shadow: none !important;
      background: linear-gradient(180deg,rgba(174,184,195,.16),rgba(20,24,30,.62)) !important;
      color: #d7dde4 !important; text-shadow: 0 1px 3px #000;
    }
    .world-topbar .btn-warning {
      background: linear-gradient(180deg,#d8c18e,#9d824d) !important;
      color: #17140f !important; text-shadow: none;
    }
    .world-topbar .btn:hover { filter: brightness(1.2); color: #f3dca7 !important; }
    .world-topbar .form-control {
      border: 1px solid rgba(190,174,135,.25) !important;
      box-shadow: inset 0 2px 7px rgba(0,0,0,.65) !important;
      background: rgba(4,7,11,.86) !important;
    }
    .world-map-window,.world-pause-menu,.world-overlay-hud .card,
    .world-overlay-hud .card-header,.world-overlay-hud .card-body,
    .world-pause-header,.world-pause-actions button,.world-pause-actions a,
    .world-pause-section,.world-character-summary,.world-map-titlebar,
    .world-map-content,.world-pause-footer,.world-overlay-hud,.alert {
      border: 0 !important; outline: 0 !important;
    }
    .world-map-window,.world-pause-menu {
      background: linear-gradient(145deg,rgba(28,31,36,.96),rgba(5,8,12,.97)) !important;
      box-shadow: 0 24px 90px rgba(0,0,0,.76), inset 0 1px rgba(224,231,238,.09) !important;
      backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
    }
    .world-pause-header {
      background: linear-gradient(105deg,rgba(183,194,205,.1),rgba(183,143,72,.1),transparent);
      box-shadow: 0 8px 24px rgba(0,0,0,.22);
    }
    .world-pause-actions button,.world-pause-actions a {
      background: linear-gradient(110deg,rgba(163,175,188,.13),rgba(16,20,26,.38)) !important;
      box-shadow: inset 0 1px rgba(235,239,244,.06), 0 5px 16px rgba(0,0,0,.2) !important;
    }
    .world-pause-actions button:hover,.world-pause-actions a:hover {
      background: linear-gradient(110deg,rgba(196,169,112,.25),rgba(20,22,26,.65)) !important;
      color: #f0dba9 !important;
    }
    .world-pause-section,.world-character-summary {
      background: rgba(4,7,11,.42) !important;
      box-shadow: inset 0 1px rgba(235,239,244,.035);
    }
    .world-overlay-hud .card {
      background: linear-gradient(145deg,rgba(8,12,18,.86),rgba(16,19,24,.78)) !important;
      box-shadow: 0 14px 34px rgba(0,0,0,.34), inset 0 1px rgba(230,235,241,.06) !important;
      backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
    }
    .world-overlay-hud .card-header {
      background: linear-gradient(90deg,rgba(189,199,209,.1),rgba(183,143,72,.1),transparent) !important;
      color: #e0c78e !important;
    }
    .world-map-titlebar {
      background: linear-gradient(90deg,rgba(183,194,205,.12),rgba(183,143,72,.1),transparent) !important;
      box-shadow: 0 7px 20px rgba(0,0,0,.2);
    }
    .telemetry-performance {
      color: #d7c18d; font: 700 11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;
      letter-spacing: .035em; text-shadow: 0 1px 4px #000;
    }
    .world-pause-section input,.world-pause-section select,.world-pause-section textarea {
      border: 1px solid rgba(190,174,135,.28) !important;
      background: rgba(3,6,10,.84) !important;
      box-shadow: inset 0 2px 7px rgba(0,0,0,.6) !important;
    }
    @media (max-width:760px) {
      .world-brand img {
        width: min(210px, 42vw) !important;
        height: 34px !important;
        object-fit: contain !important;
        object-position: left center !important;
      }
    }

    /* Catch remaining Bootstrap button outlines in the in-world menus and map. */
    #world-stage button,#world-stage .btn {
      border:0 !important;
      outline:0 !important;
    }
    #world-stage .card,#world-stage .card-header,#world-stage .card-body,
    #world-stage .world-map-window,#world-stage .world-map-titlebar,
    #world-stage .world-pause-menu,#world-stage .world-pause-section {
      border:0 !important;
    }
    .world-topbar {
      box-shadow:0 10px 30px rgba(0,0,0,.34) !important;
    }
    .world-pause-actions button,.world-pause-actions a {
      box-shadow:0 5px 16px rgba(0,0,0,.2) !important;
    }
    .world-pause-section,.world-character-summary {
      box-shadow:none !important;
    }
    .world-overlay-hud .card {
      box-shadow:0 14px 34px rgba(0,0,0,.34) !important;
    }
  </style>
</head>
<body>
  <div class="world-topbar d-flex flex-wrap justify-content-between align-items-center gap-2">
    <a class="world-brand" href="roster.php" aria-label="Swarmlord — character selection">
      <img src="assets/images/logo.webp" alt="Swarmlord" onerror="this.hidden=true;this.nextElementSibling.hidden=false">
      <span class="sl-brand-wordmark" hidden>SWARMLORD</span>
    </a>
    <div class="world-topbar-controls d-flex flex-wrap align-items-center gap-2">
      <div class="input-group input-group-sm" style="width: 185px;">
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
  <script type="module" src="./assets/js/world3d.js?v=20261218-sheep-original-mesh-2"></script>
  <script type="module">
    import { initArpgHud } from './assets/js/arpgHud.js?v=20261217-window-torch-1';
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