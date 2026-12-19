<?php
declare(strict_types=1);

$error = '';
$notice = '';
$user = null;
$character = null;
$startingMinion = [];
$stats = [];
$gear = [];

try {
    $configInclude = __DIR__ . '/../config/config.php';
    if (is_file($configInclude)) {
        require_once $configInclude;
    }

    $authInclude = __DIR__ . '/../includes/auth.php';
    if (is_file($authInclude)) {
        require_once $authInclude;
    }

    $charsInclude = __DIR__ . '/../includes/characters.php';
    if (is_file($charsInclude)) {
        require_once $charsInclude;
    }

    if (function_exists('ensure_data_store')) {
        ensure_data_store();
    }

    if (!function_exists('require_login')) {
        throw new RuntimeException('Call to undefined function require_login()');
    }
    $user = require_login();

    if (!function_exists('get_characters_for_account') || !function_exists('find_character_by_id')) {
        throw new RuntimeException('Character helper functions are unavailable.');
    }

    $chars = get_characters_for_account((string)$user['id']);
    $requestedId = (string)($_POST['character_id'] ?? $_GET['id'] ?? $_SESSION['active_character_id'] ?? ($chars[0]['id'] ?? ''));
    $character = find_character_by_id($requestedId);

    if (!$character || (string)($character['account_id'] ?? '') !== (string)$user['id']) {
        $character = $chars[0] ?? null;
    }

    if ($character && ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
        swarmlord_require_csrf();
        $action = (string)($_POST['action'] ?? '');

        if ($action === 'save_customization' && function_exists('update_character_customization')) {
            $updates = [
                'name' => (string)($_POST['name'] ?? ''),
                'archetype' => (string)($_POST['archetype'] ?? ''),
                'morality' => (int)($_POST['morality'] ?? 0),
                'coat_hex' => (string)($_POST['coat_hex'] ?? ''),
                'accent_hex' => (string)($_POST['accent_hex'] ?? ''),
                'gear' => [
                    'head' => (string)($_POST['gear_head'] ?? 'none'),
                    'torso' => (string)($_POST['gear_torso'] ?? 'tunic_cloth'),
                    'legs' => (string)($_POST['gear_legs'] ?? 'trousers_cloth'),
                    'weapon' => (string)($_POST['gear_weapon'] ?? 'staff_wood'),
                ],
                'starting_minion' => [
                    'name' => (string)($_POST['minion_name'] ?? 'First Thrall'),
                    'role' => (string)($_POST['minion_role'] ?? 'starter'),
                    'max_hp' => (int)($_POST['minion_max_hp'] ?? 26),
                    'damage' => (int)($_POST['minion_damage'] ?? 7),
                    'speed' => (float)($_POST['minion_speed'] ?? 7.2),
                ],
            ];

            $res = update_character_customization((string)$character['id'], (string)$user['id'], $updates);
            if (!empty($res['ok']) && is_array($res['character'] ?? null)) {
                $character = $res['character'];
                $notice = 'Saved changes to ' . (string)$character['name'] . '.';
            } else {
                $error = (string)($res['error'] ?? 'Could not save changes.');
            }
        }
    }

    if ($character) {
        $_SESSION['active_character_id'] = (string)$character['id'];
        $startingMinion = is_array($character['starting_minion'] ?? null) ? $character['starting_minion'] : [];
        $stats = is_array($character['stats'] ?? null) ? $character['stats'] : [];
        $gear = is_array($character['gear'] ?? null) ? $character['gear'] : [];
    }
} catch (Throwable $e) {
    if (function_exists('log_swarmlord_error')) {
        log_swarmlord_error('public/edit_character.php', $e);
    } else {
        @error_log('[Swarmlord public/edit_character.php] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    }
    $error = 'Editor error logged: ' . $e->getMessage();
}

function esc(string $value): string
{
    return function_exists('h')
        ? h($value)
        : htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

$archetypeOptions = [
    'Broodbinder',
    'Warden',
    'Vermin Shepherd',
    'Blight Weaver',
    'Carrion Warden',
];
$headGearOptions = [
    'none' => 'None (Bare)',
    'hood_cloth' => 'Cloth Hood',
    'cowl_shadow' => 'Shadow Cowl',
    'helm_iron' => 'Iron Helm',
];
$torsoGearOptions = [
    'tunic_cloth' => 'Cloth Tunic',
    'mantle_swarm' => 'Swarm Mantle',
    'brigandine_leather' => 'Leather Brigandine',
    'plate_carapace' => 'Carapace Plate',
];
$legsGearOptions = [
    'trousers_cloth' => 'Cloth Trousers',
    'greaves_leather' => 'Leather Greaves',
    'tassets_iron' => 'Iron Tassets',
];
$weaponGearOptions = [
    'staff_wood' => 'Gnarled Staff',
    'crook_herder' => 'Swarm Crook',
    'blade_bone' => 'Bone Dirk',
    'censer_blight' => 'Blight Censer',
];
?>
<!doctype html>
<html lang="en" data-bs-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Swarmlord — Edit Character</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
  
  <link href="assets/css/edit-character.css?v=20261219-css-extract-2" rel="stylesheet">
</head>
<body class="p-3 p-md-4">
  <div class="container-fluid" style="max-width: 1200px;">
    <header class="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
      <div>
        <h1 class="h3 mb-0 text-info">Character Editor</h1>
        <div class="small text-secondary">
          Account: <strong class="text-light"><?= esc((string)($user['username'] ?? 'Guest')) ?></strong>
          <?php if ($character): ?>
            · Editing: <strong class="text-warning"><?= esc((string)($character['name'] ?? 'Unnamed')) ?></strong>
          <?php endif; ?>
        </div>
      </div>
      <div class="d-flex gap-2">
        <a href="roster.php" class="btn btn-outline-light btn-sm">Back to Roster</a>
      </div>
    </header>

    <?php if ($notice !== ''): ?>
      <div class="alert alert-success py-2 small"><?= esc($notice) ?></div>
    <?php endif; ?>
    <?php if ($error !== ''): ?>
      <div class="alert alert-danger py-2 small"><?= esc($error) ?></div>
    <?php endif; ?>

    <?php if (!$character): ?>
      <div class="alert alert-warning">
        No character available to edit. <a href="roster.php" class="alert-link">Return to Character Selection</a> to create one.
      </div>
    <?php else: ?>
      <form method="post">
<?= swarmlord_csrf_field() ?>
        <input type="hidden" name="action" value="save_customization">
        <input type="hidden" name="character_id" value="<?= esc((string)($character['id'] ?? '')) ?>">

        <div class="row g-4">
          <!-- Major Section 1: Character -->
          <div class="col-12 col-lg-6">
            <section class="card bg-dark border-secondary shadow h-100" id="section-character" aria-labelledby="heading-character">
              <div class="card-header fw-semibold text-warning" id="heading-character">Character</div>
              <div class="card-body">
                <div class="small text-secondary mb-3">
                  ID: <span class="text-light"><?= esc((string)($character['id'] ?? '')) ?></span> ·
                  Lv. <span class="text-light"><?= (int)($character['level'] ?? 1) ?></span> ·
                  XP: <span class="text-light"><?= (int)($character['xp'] ?? 0) ?></span> ·
                  HP: <span class="text-light"><?= (int)($stats['hp'] ?? 100) ?>/<?= (int)($stats['max_hp'] ?? 100) ?></span> ·
                  ATK: <span class="text-light"><?= (int)($stats['attack'] ?? 12) ?></span> ·
                  DEF: <span class="text-light"><?= (int)($stats['defense'] ?? 8) ?></span> ·
                  Swarm Cap: <span class="text-light"><?= (int)($character['swarm_cap'] ?? 24) ?></span>
                </div>

                <div class="row g-2 mb-2">
                  <div class="col-12 col-sm-6">
                    <label class="form-label small">Name</label>
                    <input type="text" name="name" class="form-control form-control-sm" value="<?= esc((string)($character['name'] ?? '')) ?>" required>
                  </div>
                  <div class="col-12 col-sm-6">
                    <label class="form-label small">Archetype</label>
                    <select name="archetype" class="form-select form-select-sm">
                      <?php $curArch = (string)($character['archetype'] ?? 'Broodbinder'); ?>
                      <?php foreach ($archetypeOptions as $arch): ?>
                        <option value="<?= esc($arch) ?>" <?= $curArch === $arch ? 'selected' : '' ?>><?= esc($arch) ?></option>
                      <?php endforeach; ?>
                    </select>
                  </div>
                </div>

                <div class="row g-2 mb-3">
                  <div class="col-4">
                    <label class="form-label small">Morality</label>
                    <input type="number" name="morality" class="form-control form-control-sm" min="-100" max="100" value="<?= (int)($character['morality'] ?? 0) ?>">
                  </div>
                  <div class="col-4">
                    <label class="form-label small">Coat Color</label>
                    <input type="color" name="coat_hex" class="form-control form-control-sm form-control-color w-100" value="<?= esc((string)($character['coat_hex'] ?? '#3b5978')) ?>">
                  </div>
                  <div class="col-4">
                    <label class="form-label small">Accent Color</label>
                    <input type="color" name="accent_hex" class="form-control form-control-sm form-control-color w-100" value="<?= esc((string)($character['accent_hex'] ?? '#38bdf8')) ?>">
                  </div>
                </div>

                <div class="small fw-semibold text-light mb-2">Clothing &amp; Gear</div>
                <div class="row g-2">
                  <div class="col-6">
                    <label class="form-label small">Head</label>
                    <select name="gear_head" class="form-select form-select-sm">
                      <?php $curHead = (string)($gear['head'] ?? 'none'); ?>
                      <?php foreach ($headGearOptions as $val => $label): ?>
                        <option value="<?= esc($val) ?>" <?= $curHead === $val ? 'selected' : '' ?>><?= esc($label) ?></option>
                      <?php endforeach; ?>
                    </select>
                  </div>
                  <div class="col-6">
                    <label class="form-label small">Torso</label>
                    <select name="gear_torso" class="form-select form-select-sm">
                      <?php $curTorso = (string)($gear['torso'] ?? 'tunic_cloth'); ?>
                      <?php foreach ($torsoGearOptions as $val => $label): ?>
                        <option value="<?= esc($val) ?>" <?= $curTorso === $val ? 'selected' : '' ?>><?= esc($label) ?></option>
                      <?php endforeach; ?>
                    </select>
                  </div>
                  <div class="col-6">
                    <label class="form-label small">Legs</label>
                    <select name="gear_legs" class="form-select form-select-sm">
                      <?php $curLegs = (string)($gear['legs'] ?? 'trousers_cloth'); ?>
                      <?php foreach ($legsGearOptions as $val => $label): ?>
                        <option value="<?= esc($val) ?>" <?= $curLegs === $val ? 'selected' : '' ?>><?= esc($label) ?></option>
                      <?php endforeach; ?>
                    </select>
                  </div>
                  <div class="col-6">
                    <label class="form-label small">Weapon</label>
                    <select name="gear_weapon" class="form-select form-select-sm">
                      <?php $curWeapon = (string)($gear['weapon'] ?? 'staff_wood'); ?>
                      <?php foreach ($weaponGearOptions as $val => $label): ?>
                        <option value="<?= esc($val) ?>" <?= $curWeapon === $val ? 'selected' : '' ?>><?= esc($label) ?></option>
                      <?php endforeach; ?>
                    </select>
                  </div>
                </div>
              </div>
            </section>
          </div>

          <!-- Major Section 2: Minion -->
          <div class="col-12 col-lg-6">
            <section class="card bg-dark border-secondary shadow h-100" id="section-minion" aria-labelledby="heading-minion">
              <div class="card-header fw-semibold text-info" id="heading-minion">Minion</div>
              <div class="card-body">
                <div class="small text-secondary mb-3">
                  Starting Minion ID: <span class="text-light"><?= esc((string)($startingMinion['id'] ?? 'minion_1')) ?></span> ·
                  Starting Count: <span class="text-light"><?= (int)($character['starting_minions'] ?? 1) ?></span> ·
                  Swarm Cap: <span class="text-light"><?= (int)($character['swarm_cap'] ?? 24) ?></span>
                </div>

                <div class="row g-2 mb-2">
                  <div class="col-12 col-sm-6">
                    <label class="form-label small">Starting Minion Name</label>
                    <input type="text" name="minion_name" class="form-control form-control-sm" value="<?= esc((string)($startingMinion['name'] ?? 'First Thrall')) ?>" required>
                  </div>
                  <div class="col-12 col-sm-6">
                    <label class="form-label small">Role</label>
                    <input type="text" name="minion_role" class="form-control form-control-sm" value="<?= esc((string)($startingMinion['role'] ?? 'starter')) ?>" required>
                  </div>
                </div>

                <div class="row g-2">
                  <div class="col-4">
                    <label class="form-label small">Max HP</label>
                    <input type="number" name="minion_max_hp" class="form-control form-control-sm" min="1" max="9999" value="<?= (int)($startingMinion['max_hp'] ?? ($stats['minion_hp'] ?? 26)) ?>">
                  </div>
                  <div class="col-4">
                    <label class="form-label small">Damage</label>
                    <input type="number" name="minion_damage" class="form-control form-control-sm" min="1" max="9999" value="<?= (int)($startingMinion['damage'] ?? ($stats['minion_damage'] ?? 7)) ?>">
                  </div>
                  <div class="col-4">
                    <label class="form-label small">Speed</label>
                    <input type="number" step="0.1" name="minion_speed" class="form-control form-control-sm" min="1" max="50" value="<?= esc((string)($startingMinion['speed'] ?? '7.2')) ?>">
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>

        <div class="mt-4 d-flex justify-content-end gap-2">
          <a href="roster.php" class="btn btn-outline-secondary">Cancel</a>
          <button type="submit" class="btn btn-info fw-semibold text-dark px-4">Save Character &amp; Minion</button>
        </div>
      </form>
    <?php endif; ?>
  </div>
</body>
</html>