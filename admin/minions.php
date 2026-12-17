<?php
declare(strict_types=1);

$error = '';
$notice = '';
$adminUser = null;
$minions = [];

try {
    $configPath = is_file(__DIR__ . '/../config/config.php') ? __DIR__ . '/../config/config.php' : __DIR__ . '/../../config/config.php';
    $authPath = is_file(__DIR__ . '/../includes/auth.php') ? __DIR__ . '/../includes/auth.php' : __DIR__ . '/../../includes/auth.php';
    $layoutPath = is_file(__DIR__ . '/../includes/layout.php') ? __DIR__ . '/../includes/layout.php' : __DIR__ . '/../../includes/layout.php';
    $minionsPath = is_file(__DIR__ . '/../includes/minions.php') ? __DIR__ . '/../includes/minions.php' : __DIR__ . '/../../includes/minions.php';

    if (is_file($configPath)) {
        require_once $configPath;
    }
    if (is_file($authPath)) {
        require_once $authPath;
    }
    if (is_file($layoutPath)) {
        require_once $layoutPath;
    }
    require_once $minionsPath;

    if (function_exists('ensure_data_store')) {
        ensure_data_store();
    }

    if (!function_exists('require_admin')) {
        function require_admin(): array
        {
            if (function_exists('current_user')) {
                $u = current_user();
                if (is_array($u) && (($u['role'] ?? '') === 'admin')) {
                    return $u;
                }
            }
            if (session_status() !== PHP_SESSION_ACTIVE) {
                @session_start();
            }
            if (!empty($_SESSION['user']) && is_array($_SESSION['user']) && (($_SESSION['user']['role'] ?? '') === 'admin')) {
                return $_SESSION['user'];
            }
            http_response_code(403);
            exit('Forbidden');
        }
    }

    $adminUser = require_admin();

    if (!function_exists('h')) {
        function h(string $value): string
        {
            return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        }
    }

    $minions = swarmlord_load_minions();

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
        $action = (string)($_POST['action'] ?? '');

        if ($action === 'save_minion') {
            $entry = swarmlord_normalize_minion([
                'id' => (string)($_POST['id'] ?? ''),
                'name' => (string)($_POST['name'] ?? ''),
                'type' => (string)($_POST['type'] ?? 'vermin'),
                'sub_type' => (string)($_POST['sub_type'] ?? 'bug'),
                'role' => (string)($_POST['role'] ?? 'attack'),
                'level' => (int)($_POST['level'] ?? 1),
                'grade' => (string)($_POST['grade'] ?? ''),
                'source_mode' => (string)($_POST['source_mode'] ?? 'procedural'),
                'glb_path' => (string)($_POST['glb_path'] ?? ''),
                'disengage_model' => !empty($_POST['disengage_model']),
                'coat_hex' => (string)($_POST['coat_hex'] ?? '#4b5563'),
                'accent_hex' => (string)($_POST['accent_hex'] ?? '#f59e0b'),
                'stats' => [
                    'hp' => (int)($_POST['hp'] ?? 25),
                    'attack' => (int)($_POST['attack'] ?? 6),
                    'defense' => (int)($_POST['defense'] ?? 3),
                    'speed' => (float)($_POST['speed'] ?? 7.2),
                ],
            ]);

            $found = false;
            foreach ($minions as $idx => $existing) {
                if ((string)$existing['id'] === $entry['id']) {
                    $minions[$idx] = $entry;
                    $found = true;
                    break;
                }
            }
            if (!$found) {
                $minions[] = $entry;
            }

            if (swarmlord_save_minions($minions)) {
                $notice = ($found ? 'Updated' : 'Created') . ' minion "' . $entry['name'] . '".';
            } else {
                $error = 'Failed saving minion catalog.';
            }
        } elseif ($action === 'delete_minion') {
            $targetId = trim((string)($_POST['id'] ?? ''));
            $before = count($minions);
            $minions = array_values(array_filter(
                $minions,
                static fn(array $m): bool => (string)($m['id'] ?? '') !== $targetId
            ));
            if (count($minions) < $before && swarmlord_save_minions($minions)) {
                $notice = 'Deleted minion "' . $targetId . '".';
            } else {
                $error = 'Could not delete minion.';
            }
        }
    }
} catch (Throwable $e) {
    if (function_exists('log_swarmlord_error')) {
        log_swarmlord_error('admin/minions.php', $e);
    }
    $error = 'Admin minion error: ' . $e->getMessage();
}

$publicBase = is_dir(__DIR__ . '/../public') ? '../public' : '.';
?>
<!doctype html>
<html lang="en" data-bs-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Swarmlord Admin — Minion Catalog & Procedural Morph</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
  <style>
    body { min-height: 100vh; background: #0d1118; }
    .preview-stage { position: relative; height: 340px; border-radius: 0.5rem; background: #141b26; overflow: hidden; }
    #admin-minion-preview-canvas { width: 100%; height: 100%; display: block; }
    .minion-row { cursor: pointer; }
    .minion-row.is-selected { background: rgba(255, 193, 7, 0.14) !important; }
  </style>
</head>
<body class="p-3 p-md-4">
  <div class="container-fluid" style="max-width: 1320px;">
    <header class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
      <div>
        <h1 class="h3 mb-0 text-warning">Minion Catalog & Procedural Morph</h1>
        <div class="small text-secondary">
          Admin: <strong class="text-light"><?= h((string)($adminUser['username'] ?? 'Admin')) ?></strong>
          · Store: <code>data/minions.json</code>
        </div>
      </div>
      <div class="d-flex gap-2">
        <a href="<?= h($publicBase) ?>/roster.php" class="btn btn-outline-secondary btn-sm">Roster</a>
        <a href="<?= h($publicBase) ?>/world.php" class="btn btn-outline-info btn-sm">World</a>
      </div>
    </header>

    <?php if ($notice !== ''): ?>
      <div class="alert alert-success py-2 small"><?= h($notice) ?></div>
    <?php endif; ?>
    <?php if ($error !== ''): ?>
      <div class="alert alert-danger py-2 small"><?= h($error) ?></div>
    <?php endif; ?>

    <div class="row g-4 align-items-start">
      <div class="col-12 col-lg-5">
        <div class="card bg-dark border-secondary shadow mb-3">
          <div class="card-header d-flex justify-content-between align-items-center">
            <span class="fw-semibold" id="minion-preview-title">Minion Morph Preview</span>
            <span class="badge bg-warning text-dark" id="minion-preview-badge">VERMIN · bug · attack · Grade I</span>
          </div>
          <div class="card-body">
            <div class="preview-stage mb-2">
              <canvas id="admin-minion-preview-canvas"></canvas>
            </div>
            <div class="small text-secondary mb-2" id="minion-preview-meta">Lv. 1 (Grade I) · Mode: procedural</div>
            <div class="d-flex flex-wrap gap-1">
              <span class="small text-secondary me-1 align-self-center">Test Morph Grade:</span>
              <button type="button" class="btn btn-outline-light btn-sm" data-morph-grade="I">Grade I (Lv.1–4)</button>
              <button type="button" class="btn btn-outline-light btn-sm" data-morph-grade="II">Grade II (Lv.5–9)</button>
              <button type="button" class="btn btn-outline-light btn-sm" data-morph-grade="III">Grade III (Lv.10–14)</button>
              <button type="button" class="btn btn-outline-warning btn-sm" data-morph-grade="IV">Grade IV (Lv.15+)</button>
            </div>
          </div>
        </div>

        <div class="card bg-dark border-secondary shadow">
          <div class="card-header fw-semibold">Create / Edit Minion Definition</div>
          <div class="card-body">
            <form method="post" id="minion-editor-form">
              <input type="hidden" name="action" value="save_minion">
              <div class="row g-2 mb-2">
                <div class="col-6">
                  <label class="form-label small">ID (slug)</label>
                  <input type="text" name="id" id="minion_id" class="form-control form-control-sm" placeholder="vermin_bug_skitter">
                </div>
                <div class="col-6">
                  <label class="form-label small">Name</label>
                  <input type="text" name="name" id="minion_name" class="form-control form-control-sm" placeholder="Mite-Skitter" required>
                </div>
              </div>

              <div class="row g-2 mb-2">
                <div class="col-4">
                  <label class="form-label small">Type</label>
                  <select name="type" id="minion_type" class="form-select form-select-sm">
                    <option value="vermin">vermin</option>
                    <option value="snake">snake</option>
                  </select>
                </div>
                <div class="col-4">
                  <label class="form-label small">Sub-Type</label>
                  <select name="sub_type" id="minion_sub_type" class="form-select form-select-sm">
                    <option value="bug">bug</option>
                    <option value="rat">rat</option>
                    <option value="crow">crow</option>
                    <option value="viper">viper</option>
                    <option value="coil">coil</option>
                    <option value="hooded">hooded</option>
                    <option value="wyrm">wyrm</option>
                  </select>
                </div>
                <div class="col-4">
                  <label class="form-label small">Role (AI/Cmd)</label>
                  <select name="role" id="minion_role" class="form-select form-select-sm">
                    <option value="attack">attack</option>
                    <option value="defense">defense</option>
                    <option value="support">support</option>
                  </select>
                </div>
              </div>

              <div class="row g-2 mb-2">
                <div class="col-6">
                  <label class="form-label small">Minion Level</label>
                  <input type="number" name="level" id="minion_level" class="form-control form-control-sm" min="1" max="100" value="1">
                </div>
                <div class="col-6">
                  <label class="form-label small">Grade</label>
                  <select name="grade" id="minion_grade" class="form-select form-select-sm">
                    <option value="I">I</option>
                    <option value="II">II</option>
                    <option value="III">III</option>
                    <option value="IV">IV</option>
                  </select>
                </div>
              </div>

              <div class="row g-2 mb-2">
                <div class="col-5">
                  <label class="form-label small">3D Source Mode</label>
                  <select name="source_mode" id="minion_source_mode" class="form-select form-select-sm">
                    <option value="procedural">procedural</option>
                    <option value="glb">glb</option>
                  </select>
                </div>
                <div class="col-7">
                  <label class="form-label small">GLB Path (when mode = glb)</label>
                  <input type="text" name="glb_path" id="minion_glb_path" class="form-control form-control-sm" placeholder="minions/goliath_reaper.glb">
                </div>
              </div>

              <div class="mb-3 form-check form-switch">
                <input
                  class="form-check-input"
                  type="checkbox"
                  role="switch"
                  id="minion_disengage_model"
                  name="disengage_model"
                  value="1"
                >
                <label class="form-check-label small" for="minion_disengage_model">
                  Disengage model (render as primitive pyramid in world)
                </label>
              </div>

              <div class="row g-2 mb-2">
                <div class="col-6">
                  <label class="form-label small">Coat / Shell Hex</label>
                  <input type="color" name="coat_hex" id="minion_coat_hex" class="form-control form-control-color form-control-sm w-100" value="#4b5563">
                </div>
                <div class="col-6">
                  <label class="form-label small">Accent / Horn Hex</label>
                  <input type="color" name="accent_hex" id="minion_accent_hex" class="form-control form-control-color form-control-sm w-100" value="#f59e0b">
                </div>
              </div>

              <div class="row g-2 mb-3">
                <div class="col-3">
                  <label class="form-label small">HP</label>
                  <input type="number" name="hp" id="minion_hp" class="form-control form-control-sm" value="25">
                </div>
                <div class="col-3">
                  <label class="form-label small">ATK</label>
                  <input type="number" name="attack" id="minion_attack" class="form-control form-control-sm" value="6">
                </div>
                <div class="col-3">
                  <label class="form-label small">DEF</label>
                  <input type="number" name="defense" id="minion_defense" class="form-control form-control-sm" value="3">
                </div>
                <div class="col-3">
                  <label class="form-label small">SPD</label>
                  <input type="number" step="0.1" name="speed" id="minion_speed" class="form-control form-control-sm" value="7.2">
                </div>
              </div>

              <button type="submit" class="btn btn-warning w-100 fw-bold text-dark">Save Minion</button>
            </form>
          </div>
        </div>
      </div>

      <div class="col-12 col-lg-7">
        <div class="card bg-dark border-secondary shadow">
          <div class="card-header fw-semibold">Saved Minion Definitions (<?= count($minions) ?>)</div>
          <div class="table-responsive">
            <table class="table table-dark table-hover align-middle mb-0 small">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type / Sub-Type</th>
                  <th>Role</th>
                  <th>Lv. / Grade</th>
                  <th>Mode</th>
                  <th class="text-end">Action</th>
                </tr>
              </thead>
              <tbody>
                <?php foreach ($minions as $m): ?>
                  <?php $jsonAttr = json_encode($m, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR); ?>
                  <tr class="minion-row" data-minion="<?= h((string)$jsonAttr) ?>">
                    <td>
                      <strong><?= h((string)$m['name']) ?></strong>
                      <div class="text-secondary"><code><?= h((string)$m['id']) ?></code></div>
                    </td>
                    <td><?= h((string)$m['type']) ?> / <strong><?= h((string)$m['sub_type']) ?></strong></td>
                    <td><span class="badge bg-secondary"><?= h((string)$m['role']) ?></span></td>
                    <td>Lv. <?= (int)($m['level'] ?? 1) ?> · <strong><?= h((string)($m['grade'] ?? 'I')) ?></strong></td>
                    <td>
                      <?= h((string)($m['source_mode'] ?? 'procedural')) ?>
                      <?php if (!empty($m['disengage_model'])): ?>
                        <span class="badge bg-warning text-dark ms-1">Pyramid</span>
                      <?php endif; ?>
                    </td>
                    <td class="text-end">
                      <form method="post" class="d-inline" onsubmit="return confirm('Delete this minion definition?');">
                        <input type="hidden" name="action" value="delete_minion">
                        <input type="hidden" name="id" value="<?= h((string)$m['id']) ?>">
                        <button type="submit" class="btn btn-outline-danger btn-sm">Delete</button>
                      </form>
                    </td>
                  </tr>
                <?php endforeach; ?>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  </div>

  <script>
    (function syncAdminMinionEditor() {
      const typeSelect = document.getElementById('minion_type');
      const subSelect = document.getElementById('minion_sub_type');
      const disengageToggle = document.getElementById('minion_disengage_model');
      const rows = document.querySelectorAll('.minion-row');

      const optionsByType = {
        vermin: ['bug', 'rat', 'crow'],
        snake: ['viper', 'coil', 'hooded', 'wyrm'],
      };

      function populateSubTypes(typeVal, preferredSub) {
        if (!subSelect) return;
        const list = optionsByType[typeVal] || optionsByType.vermin;
        subSelect.innerHTML = '';
        list.forEach((item) => {
          const opt = document.createElement('option');
          opt.value = item;
          opt.textContent = item;
          subSelect.appendChild(opt);
        });
        subSelect.value = list.includes(preferredSub) ? preferredSub : list[0];
      }

      if (typeSelect && subSelect) {
        typeSelect.addEventListener('change', () => {
          populateSubTypes(typeSelect.value, subSelect.value);
        });
      }

      rows.forEach((row) => {
        row.addEventListener('click', (e) => {
          if (e.target.closest('form')) return;
          rows.forEach((r) => r.classList.remove('is-selected'));
          row.classList.add('is-selected');

          let data = null;
          try {
            data = JSON.parse(row.dataset.minion || '{}');
          } catch (_) {
            data = null;
          }
          if (!data || typeof data !== 'object') return;

          const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = val ?? '';
          };

          setVal('minion_id', data.id);
          setVal('minion_name', data.name);
          if (typeSelect) {
            typeSelect.value = data.type || 'vermin';
            populateSubTypes(typeSelect.value, data.sub_type);
          }
          setVal('minion_role', data.role || 'attack');
          setVal('minion_level', data.level ?? 1);
          setVal('minion_grade', data.grade || 'I');
          setVal('minion_source_mode', data.source_mode || 'procedural');
          setVal('minion_glb_path', data.glb_path || '');
          setVal('minion_coat_hex', data.coat_hex || '#4b5563');
          setVal('minion_accent_hex', data.accent_hex || '#f59e0b');
          setVal('minion_hp', data.stats?.hp ?? 25);
          setVal('minion_attack', data.stats?.attack ?? 6);
          setVal('minion_defense', data.stats?.defense ?? 3);
          setVal('minion_speed', data.stats?.speed ?? 7.2);

          if (disengageToggle) {
            disengageToggle.checked = Boolean(data.disengage_model);
          }
        });
      });
    })();
  </script>
  <script type="importmap">
    {
      "imports": {
        "three": "https://unpkg.com/three@0.170.0/build/three.module.js",
        "three/addons/": "https://unpkg.com/three@0.170.0/examples/jsm/"
      }
    }
  </script>
  <script type="module">
    import { initAdminMinionPreview } from '<?= h($publicBase) ?>/assets/js/adminMinionPreview.js';
    initAdminMinionPreview({
      modelsBaseUrl: '<?= h($publicBase) ?>/assets/models',
    });
  </script>
</body>
</html>