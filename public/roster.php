<?php
declare(strict_types=1);

$error = '';
$notice = '';
$user = null;
$chars = [];
$objectsCatalog = [];
$raceOptions = [];
$selectedId = '';

try {
    require_once __DIR__ . '/../config/config.php';
    require_once __DIR__ . '/../includes/auth.php';
    require_once __DIR__ . '/../includes/characters.php';
    require_once __DIR__ . '/../includes/races_classes.php';
    require_once __DIR__ . '/../includes/object_catalog.php';
    // Object catalog is read directly from data/objects.json below.
    // includes/objects.php is a legacy admin page controller, not a library;
    // including it here rendered the admin UI inside the roster response.
    if (is_file(__DIR__ . '/../includes/layout.php')) {
        require_once __DIR__ . '/../includes/layout.php';
    }

    if (!function_exists('ensure_data_store')) {
        throw new RuntimeException('Call to undefined function ensure_data_store()');
    }
    ensure_data_store();
    $raceOptions = array_values(array_filter(swarmlord_load_definitions('races'), static fn($race) => is_array($race) && !empty($race['enabled'])));
    if (!$raceOptions) {
        $raceOptions = [['id' => 'unbound', 'name' => 'Unbound', 'enabled' => true]];
    }

    $user = require_login();

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
        swarmlord_require_csrf();
        $action = (string)($_POST['action'] ?? '');

        if ($action === 'create_character' && function_exists('create_character_for_account')) {
            $res = create_character_for_account(
                (string)$user['id'],
                (string)($_POST['name'] ?? ''),
                (string)($_POST['archetype'] ?? 'Broodbinder'),
                (int)($_POST['world_seed'] ?? 0),
                (int)($_POST['morality'] ?? 0),
                (string)($_POST['race'] ?? 'unbound'),
                (string)($_POST['gender'] ?? 'male')
            );
            if (!empty($res['ok'])) {
                $notice = 'Created ' . $res['character']['name'] . '.';
                if (!empty($res['character']['id'])) {
                    $_SESSION['active_character_id'] = (string)$res['character']['id'];
                }
            } else {
                $error = (string)($res['error'] ?? 'Could not create character.');
            }
        } elseif ($action === 'enter_world' && function_exists('find_character_by_id')) {
            $charId = (string)($_POST['character_id'] ?? '');
            $chosen = find_character_by_id($charId);
            if ($chosen && ($chosen['account_id'] ?? '') === (string)$user['id']) {
                $_SESSION['active_character_id'] = $chosen['id'];
                header('Location: world.php');
                exit;
            }
            $error = 'Invalid character selection.';
        } elseif ($action === 'edit_character' && function_exists('find_character_by_id')) {
            $charId = (string)($_POST['character_id'] ?? '');
            $chosen = find_character_by_id($charId);
            if ($chosen && ($chosen['account_id'] ?? '') === (string)$user['id']) {
                $_SESSION['active_character_id'] = $chosen['id'];
                header('Location: edit_character.php?id=' . urlencode((string)$chosen['id']));
                exit;
            }
            $error = 'Invalid character selection.';
        } elseif ($action === 'logout') {
            session_destroy();
            header('Location: index.php');
            exit;
        }
    }

    if (!function_exists('get_characters_for_account')) {
        throw new RuntimeException('Call to undefined function get_characters_for_account()');
    }

    $chars = get_characters_for_account((string)$user['id']);

    if (function_exists('swarmlord_load_objects')) {
        $objectsCatalog = swarmlord_load_objects();
    } elseif (function_exists('get_all_objects')) {
        $objectsCatalog = get_all_objects();
    } elseif (defined('OBJECTS_FILE') && is_file((string)OBJECTS_FILE)) {
        $decoded = json_decode((string)@file_get_contents((string)OBJECTS_FILE), true);
        if (is_array($decoded)) {
            $objectsCatalog = $decoded;
        }
    } elseif (is_file(__DIR__ . '/../data/objects.json')) {
        $decoded = json_decode((string)@file_get_contents(__DIR__ . '/../data/objects.json'), true);
        if (is_array($decoded)) {
            $objectsCatalog = $decoded;
        }
    }
    if (!is_array($objectsCatalog)) {
        $objectsCatalog = [];
    }

    $selectedId = (string)($_SESSION['active_character_id'] ?? ($chars[0]['id'] ?? ''));
} catch (Throwable $e) {
    if (function_exists('log_swarmlord_error')) {
        log_swarmlord_error('public/roster.php', $e);
    }
    $error = 'Roster error logged: ' . $e->getMessage();
}

if (function_exists('render_header')) {
    render_header('Character Roster', 'roster', '');
} else {
    ?>
<!doctype html>
<html lang="en" data-bs-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Swarmlord — Character Roster</title>
  <link href="assets/vendor/bootstrap/5.3.3/css/bootstrap.min.css" rel="stylesheet">
  <script type="importmap">
    {
      "imports": {
        "three": "./assets/vendor/three/0.170.0/build/three.module.js",
        "three/addons/": "./assets/vendor/three/0.170.0/examples/jsm/"
      }
    }
  </script>
  <link href="assets/css/roster.css?v=20261219-css-extract-2" rel="stylesheet">
</head>
<body class="bg-dark text-light p-3 p-md-4">
    <?php
}
?>
  

  <div class="container-fluid roster-container">
    <header class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
      <div class="sl-roster-heading">
        <div class="sl-page-brand">
          <img class="sl-page-logo" src="assets/images/logo.png" alt="Swarmlord" onerror="this.hidden=true;this.nextElementSibling.hidden=false">
          <span class="sl-brand-wordmark" hidden>SWARMLORD</span>
        </div>
        <h1 class="h5 mb-1 text-light">Character Selection</h1>
        <div class="small text-secondary">
          Account: <strong class="text-light"><?= h((string)($user['username'] ?? 'Guest')) ?></strong>
        </div>
      </div>
      <div class="d-flex gap-2">
        <a href="index.php" class="btn btn-outline-secondary btn-sm">Account / Entry</a>
        <form method="post" class="d-inline">
<?= swarmlord_csrf_field() ?>
          <input type="hidden" name="action" value="logout">
          <button type="submit" class="btn btn-outline-danger btn-sm">Log Out</button>
        </form>
      </div>
    </header>

    <?php if ($notice !== ''): ?>
      <div class="alert alert-success py-2 small"><?= h($notice) ?></div>
    <?php endif; ?>
    <?php if ($error !== ''): ?>
      <div class="alert alert-danger py-2 small"><?= h($error) ?></div>
    <?php endif; ?>

    <div class="row g-4 align-items-start">
      <div class="col-12 col-lg-7">
        <div class="card bg-dark border-secondary shadow">
          <div class="card-body">
            <canvas id="preview-canvas"></canvas>

            <div class="d-flex flex-wrap justify-content-between align-items-center mt-3 gap-2">
              <div>
                <div class="h5 mb-0" id="preview-name">No Character Selected</div>
                <div class="small text-secondary" id="preview-meta">—</div>
              </div>
              <div class="d-flex flex-wrap gap-2">
                <form method="post" id="edit-character-form" class="d-inline">
<?= swarmlord_csrf_field() ?>
                  <input type="hidden" name="action" value="edit_character">
                  <input type="hidden" name="character_id" id="edit-character-id" value="<?= h($selectedId) ?>">
                  <button type="submit" class="btn btn-outline-info fw-semibold px-3" id="edit-character-btn" <?= empty($chars) ? 'disabled' : '' ?>>
                    Edit Character
                  </button>
                </form>
                <form method="post" id="enter-world-form" class="d-inline">
<?= swarmlord_csrf_field() ?>
                  <input type="hidden" name="action" value="enter_world">
                  <input type="hidden" name="character_id" id="enter-character-id" value="<?= h($selectedId) ?>">
                  <button type="submit" class="btn btn-warning fw-bold text-dark px-4" id="enter-world-btn" <?= empty($chars) ? 'disabled' : '' ?>>
                    Enter World
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="col-12 col-lg-5">
        <div class="card bg-dark border-secondary shadow mb-3">
          <div class="card-header fw-semibold">Saved Characters (<?= count($chars) ?>)</div>
          <div class="list-group list-group-flush" id="roster-list">
            <?php if (empty($chars)): ?>
              <div class="list-group-item text-secondary small">No characters yet. Create one below.</div>
            <?php else: ?>
              <?php foreach ($chars as $idx => $c): ?>
                <?php $isSel = ((string)$c['id'] === $selectedId) || ($selectedId === '' && $idx === 0); ?>
                <button
                  type="button"
                  class="list-group-item list-group-item-action char-item <?= $isSel ? 'active' : '' ?>"
                  data-char-id="<?= h((string)$c['id']) ?>"
                >
                  <div class="d-flex justify-content-between align-items-center">
                    <strong><?= h((string)$c['name']) ?></strong>
                    <span class="badge bg-secondary">Lv. <?= (int)($c['level'] ?? 1) ?> · <?= h((string)($c['archetype'] ?? 'Broodbinder')) ?></span>
                  </div>
                  <div class="small text-secondary mt-1">
                    Zone: <?= h((string)($c['zone'] ?? 'Ashen Hollow')) ?> · Seed #<?= (int)($c['world_seed'] ?? 0) ?> · Cap <?= (int)($c['swarm_cap'] ?? 24) ?> · Morality <?= (int)($c['morality'] ?? 0) ?>
                  </div>
                </button>
              <?php endforeach; ?>
            <?php endif; ?>
          </div>
        </div>

        <div class="card bg-dark border-secondary shadow">
          <div class="card-header fw-semibold">Create New Character</div>
          <div class="card-body">
            <form method="post">
<?= swarmlord_csrf_field() ?>
              <input type="hidden" name="action" value="create_character">
              <div class="mb-2">
                <label class="form-label small">Name</label>
                <input type="text" name="name" class="form-control form-control-sm" placeholder="e.g. Rowan of Thornfield" required>
              </div>
              <div class="row g-2 mb-2">
                <div class="col-6">
                  <label class="form-label small">Race</label>
                  <select name="race" class="form-select form-select-sm" required>
                    <?php foreach ($raceOptions as $race): ?>
                      <option value="<?= h((string)$race['id']) ?>"><?= h((string)$race['name']) ?></option>
                    <?php endforeach; ?>
                  </select>
                </div>
                <div class="col-6">
                  <label class="form-label small">Gender</label>
                  <select name="gender" class="form-select form-select-sm" required>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </div>
              </div>
              <div class="row g-2 mb-2">
                <div class="col-6">
                  <label class="form-label small">Archetype</label>
                  <select name="archetype" class="form-select form-select-sm">
                    <option value="Broodbinder">Broodbinder</option>
                    <option value="Warden">Warden</option>
                    <option value="Vermin Shepherd">Vermin Shepherd</option>
                    <option value="Blight Weaver">Blight Weaver</option>
                    <option value="Carrion Warden">Carrion Warden</option>
                  </select>
                </div>
                <div class="col-6">
                  <label class="form-label small">World Seed (0 = Random)</label>
                  <input type="number" name="world_seed" class="form-control form-control-sm" value="0">
                </div>
              </div>
              <div class="mb-3">
                <label class="form-label small">Starting Morality (-100 Ruthless to +100 Protective)</label>
                <input type="number" name="morality" class="form-control form-control-sm" min="-100" max="100" value="0">
              </div>
              <button type="submit" class="btn btn-info w-100 fw-semibold text-dark">Create Character</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  </div>

  <script>
    window.SWARMLORD_ROSTER = <?= json_encode($chars, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR) ?>;
    window.SWARMLORD_OBJECTS = <?= json_encode($objectsCatalog, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR) ?>;
    window.SWARMLORD_SELECTED_ID = <?= json_encode($selectedId, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR) ?>;
    (function syncCharacterFocus() {
      const editInput = document.getElementById('edit-character-id');
      const editBtn = document.getElementById('edit-character-btn');
      const enterInput = document.getElementById('enter-character-id');
      const enterBtn = document.getElementById('enter-world-btn');
      const nameEl = document.getElementById('preview-name');
      const metaEl = document.getElementById('preview-meta');
      const roster = Array.isArray(window.SWARMLORD_ROSTER) ? window.SWARMLORD_ROSTER : [];

      const applyFocus = (id) => {
        const charObj = roster.find((c) => String(c.id) === String(id)) || roster[0] || null;
        const activeId = charObj ? String(charObj.id) : '';
        if (editInput) editInput.value = activeId;
        if (enterInput) enterInput.value = activeId;
        if (editBtn) editBtn.disabled = !activeId;
        if (enterBtn) enterBtn.disabled = !activeId;

        document.querySelectorAll('.char-item').forEach((btn) => {
          btn.classList.toggle('active', String(btn.dataset.charId) === activeId);
        });

        if (charObj) {
          if (nameEl) nameEl.textContent = charObj.name || 'Unnamed';
          if (metaEl) {
            const minionCount = Array.isArray(charObj.minion_roster) ? charObj.minion_roster.length : 0;
            metaEl.textContent =
              `${charObj.archetype || 'Broodbinder'} · Lv. ${charObj.level ?? 1} (${charObj.xp ?? 0} XP) · ` +
              `Morality: ${charObj.morality ?? 0} · Seed #${charObj.world_seed ?? 0} · ` +
              `Minions: ${minionCount} / ${charObj.swarm_cap ?? 24}`;
          }
          if (window.SwarmlordPreview && typeof window.SwarmlordPreview.setCharacter === 'function') {
            window.SwarmlordPreview.setCharacter(charObj);
          }
        }
      };

      document.querySelectorAll('.char-item').forEach((btn) => {
        btn.addEventListener('click', () => applyFocus(btn.dataset.charId));
      });

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => applyFocus(window.SWARMLORD_SELECTED_ID));
      } else {
        applyFocus(window.SWARMLORD_SELECTED_ID);
      }
    })();
  </script>
  <script type="module" src="./assets/js/preview3d.js"></script>
<?php
if (function_exists('render_footer')) {
    render_footer();
} else {
    echo '</body></html>';
}