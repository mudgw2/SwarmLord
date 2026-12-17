<?php
declare(strict_types=1);

$__swarmlordRoot = null;
foreach ([dirname(__DIR__), dirname(__DIR__, 2), '/var/www/html/swarmlord'] as $candidate) {
    if (is_string($candidate) && $candidate !== '' && is_file($candidate . '/config/config.php')) {
        $__swarmlordRoot = $candidate;
        break;
    }
}
if ($__swarmlordRoot === null) {
    $__swarmlordRoot = dirname(__DIR__);
}

$__logFile = $__swarmlordRoot . '/data/swarmlord_error.log';
$__logError = static function (string $context, Throwable $e) use ($__logFile): void {
    $line = '[' . date('c') . '] [' . $context . '] ' . $e->getMessage()
        . ' in ' . $e->getFile() . ':' . $e->getLine() . PHP_EOL;
    $dir = dirname($__logFile);
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }
    if (is_dir($dir) && is_writable($dir)) {
        @file_put_contents($__logFile, $line, FILE_APPEND | LOCK_EX);
    }
    @error_log(trim($line));
};

set_exception_handler(static function (Throwable $e) use ($__logError): void {
    $__logError('uncaught_exception', $e);
    if (!headers_sent()) {
        http_response_code(500);
    }
    echo '<pre style="background:#111;color:#f87171;padding:16px;font-family:monospace;">'
        . htmlspecialchars($e->getMessage() . ' (' . $e->getFile() . ':' . $e->getLine() . ')', ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')
        . '</pre>';
});

try {
    require_once $__swarmlordRoot . '/config/config.php';
    if (is_file($__swarmlordRoot . '/includes/auth.php')) {
        require_once $__swarmlordRoot . '/includes/auth.php';
    }
    if (is_file($__swarmlordRoot . '/includes/characters.php')) {
        require_once $__swarmlordRoot . '/includes/characters.php';
    }
    if (is_file($__swarmlordRoot . '/includes/layout.php')) {
        require_once $__swarmlordRoot . '/includes/layout.php';
    }
    if (is_file($__swarmlordRoot . '/includes/objects.php')) {
        require_once $__swarmlordRoot . '/includes/objects.php';
    }

    if (!function_exists('require_admin')) {
        function require_admin(): array
        {
            if (session_status() !== PHP_SESSION_ACTIVE) {
                @session_start();
            }
            $user = function_exists('current_user') ? current_user() : ($_SESSION['user'] ?? null);
            if (!is_array($user) || (($user['role'] ?? '') !== 'admin')) {
                http_response_code(403);
                exit('Forbidden');
            }
            return $user;
        }
    }

    if (!function_exists('h')) {
        function h(string $v): string
        {
            return htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        }
    }

    if (!function_exists('render_header')) {
        function render_header(string $title, string $activeNav = '', string $publicPrefix = '../public/'): void
        {
            $p = rtrim($publicPrefix, '/') . '/';
            echo '<!doctype html><html lang="en" data-bs-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'
                . h($title)
                . '</title><link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet"></head><body class="bg-dark text-light"><nav class="navbar navbar-expand-lg border-bottom border-secondary mb-4"><div class="container"><a class="navbar-brand" href="'
                . h($p)
                . 'roster.php">Swarmlord</a><div class="d-flex gap-2"><a class="btn btn-sm btn-outline-light" href="'
                . h($p)
                . 'roster.php">Roster</a><a class="btn btn-sm btn-outline-light" href="'
                . h($p)
                . 'world.php">World</a><a class="btn btn-sm btn-info text-dark" href="index.php">Admin</a></div></div></nav><main class="container pb-5">';
        }
    }

    if (!function_exists('render_footer')) {
        function render_footer(): void
        {
            echo '</main><script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js"></script></body></html>';
        }
    }

    $admin = require_admin();
    $msg = '';
    $err = '';

    $objects = function_exists('swarmlord_load_objects')
        ? swarmlord_load_objects()
        : (function_exists('get_all_objects') ? get_all_objects() : []);

    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $action = (string)($_POST['action'] ?? 'save_object');

        if ($action === 'save_object') {
            $rawItem = [
                'id' => (string)($_POST['id'] ?? ''),
                'name' => (string)($_POST['name'] ?? ''),
                'slot' => (string)($_POST['slot'] ?? 'weapon'),
                'model_key' => (string)($_POST['model_key'] ?? ''),
                'coat_hex' => (string)($_POST['coat_hex'] ?? '#3b5978'),
                'accent_hex' => (string)($_POST['accent_hex'] ?? '#38bdf8'),
                'stats' => [
                    'attack' => (int)($_POST['stat_attack'] ?? 0),
                    'defense' => (int)($_POST['stat_defense'] ?? 0),
                    'max_hp' => (int)($_POST['stat_max_hp'] ?? 0),
                    'speed' => (float)($_POST['stat_speed'] ?? 0.0),
                    'swarm_cap' => (int)($_POST['stat_swarm_cap'] ?? 0),
                ],
            ];
            $item = function_exists('swarmlord_normalize_object')
                ? swarmlord_normalize_object($rawItem)
                : (function_exists('normalize_object_record') ? normalize_object_record($rawItem) : $rawItem);

            $found = false;
            foreach ($objects as &$row) {
                if (($row['id'] ?? '') === ($item['id'] ?? '')) {
                    $row = $item;
                    $found = true;
                    break;
                }
            }
            unset($row);
            if (!$found) {
                $objects[] = $item;
            }

            if (function_exists('swarmlord_save_objects')) {
                swarmlord_save_objects($objects);
            } elseif (function_exists('write_json_atomic') && defined('SWARMLORD_OBJECTS_FILE')) {
                write_json_atomic(SWARMLORD_OBJECTS_FILE, $objects);
            }

            $msg = "Saved object {$item['name']} ({$item['id']}).";
            if (function_exists('append_audit_log')) {
                append_audit_log((string)($admin['username'] ?? 'admin'), 'ADMIN_SAVE_OBJ', "{$item['id']} [{$item['slot']}]");
            }
        } elseif ($action === 'delete_object') {
            $delId = (string)($_POST['id'] ?? '');
            $objects = array_values(array_filter(
                $objects,
                static fn(array $row): bool => ($row['id'] ?? '') !== $delId
            ));
            if (function_exists('swarmlord_save_objects')) {
                swarmlord_save_objects($objects);
            } elseif (function_exists('write_json_atomic') && defined('SWARMLORD_OBJECTS_FILE')) {
                write_json_atomic(SWARMLORD_OBJECTS_FILE, $objects);
            }
            $msg = "Deleted object {$delId}.";
            if (function_exists('append_audit_log')) {
                append_audit_log((string)($admin['username'] ?? 'admin'), 'ADMIN_DEL_OBJ', "Deleted {$delId}");
            }
        } elseif ($action === 'reset_objects') {
            $defaults = function_exists('swarmlord_default_objects_admin')
                ? swarmlord_default_objects_admin()
                : (function_exists('swarmlord_default_objects') ? swarmlord_default_objects() : []);
            $objects = array_map(
                static fn(array $r): array => function_exists('swarmlord_normalize_object') ? swarmlord_normalize_object($r) : $r,
                $defaults
            );
            if (function_exists('swarmlord_save_objects')) {
                swarmlord_save_objects($objects);
            } elseif (function_exists('write_json_atomic') && defined('SWARMLORD_OBJECTS_FILE')) {
                write_json_atomic(SWARMLORD_OBJECTS_FILE, $objects);
            }
            $msg = 'Reset object catalog to defaults.';
            if (function_exists('append_audit_log')) {
                append_audit_log((string)($admin['username'] ?? 'admin'), 'ADMIN_RESET_OBJ', 'Reset objects catalog');
            }
        }
    }

    $editId = (string)($_GET['edit'] ?? '');
    $editItem = null;
    foreach ($objects as $row) {
        if ((string)($row['id'] ?? '') === $editId) {
            $editItem = $row;
            break;
        }
    }

    $formItem = $editItem ?? [
        'id' => '',
        'name' => '',
        'slot' => 'weapon',
        'model_key' => 'staff_wood',
        'coat_hex' => '#3b5978',
        'accent_hex' => '#38bdf8',
        'stats' => [
            'attack' => 0,
            'defense' => 0,
            'max_hp' => 0,
            'speed' => 0.0,
            'swarm_cap' => 0,
        ],
    ];

    $modelPresets = [
        'hood_cloth' => 'Head: Cloth Hood',
        'helm_iron' => 'Head: Iron Helm',
        'cowl_shadow' => 'Head: Shadow Cowl',
        'tunic_cloth' => 'Torso: Cloth Tunic',
        'plate_carapace' => 'Torso: Carapace Plate',
        'mantle_swarm' => 'Torso: Swarm Mantle',
        'trousers_cloth' => 'Legs: Cloth Trousers (Bone-Aligned)',
        'staff_wood' => 'Weapon: Gnarled Staff',
        'blade_bone' => 'Weapon: Bone Blade',
    ];

    $scriptName = (string)($_SERVER['SCRIPT_NAME'] ?? '/swarmlord/admin/objects.php');
    $appBase = preg_replace('#/(?:public/)?admin/objects\.php$#', '', $scriptName) ?: '/swarmlord';
    $publicPrefix = rtrim($appBase, '/') . '/public/';
    $previewModuleUrl = $publicPrefix . 'assets/js/adminObjectPreview.js';
    $modelsBaseUrl = rtrim($publicPrefix, '/') . '/assets/models';

    render_header('Objects & Gear — Admin', 'admin', $publicPrefix);
    ?>

    <style>
      .admin-objects-wrap .card {
        background: #141920;
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 10px;
        box-shadow: none;
      }
      .admin-objects-wrap .card-header {
        background: transparent;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        color: #e2e8f0;
        font-weight: 600;
      }
      .admin-objects-wrap .form-label {
        color: #cbd5e1;
        font-weight: 500;
        margin-bottom: 0.25rem;
      }
      .admin-objects-wrap .form-control,
      .admin-objects-wrap .form-select {
        background-color: #0d1117;
        color: #f1f5f9;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 6px;
      }
      .admin-objects-wrap .form-control:focus,
      .admin-objects-wrap .form-select:focus {
        background-color: #0d1117;
        color: #ffffff;
        border-color: #38bdf8;
        box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.2);
      }
      .admin-objects-wrap .form-control-color {
        height: 34px;
        padding: 2px;
        border-radius: 6px;
      }
      .admin-objects-wrap .table {
        --bs-table-bg: transparent;
        --bs-table-striped-bg: rgba(255, 255, 255, 0.02);
        --bs-table-hover-bg: rgba(255, 255, 255, 0.05);
        --bs-table-border-color: rgba(255, 255, 255, 0.07);
        color: #e2e8f0;
      }
      .admin-objects-wrap .table th {
        color: #f8fafc;
        font-weight: 600;
        font-size: 0.85rem;
        border-bottom-width: 1px;
      }
      .admin-objects-wrap .table td {
        padding-top: 0.65rem;
        padding-bottom: 0.65rem;
      }
      .admin-objects-wrap .swatch-dot {
        display: inline-block;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        vertical-align: middle;
        border: none;
      }
      .admin-objects-wrap .obj-preview-box {
        position: relative;
        height: 230px;
        border-radius: 8px;
        overflow: hidden;
        background: radial-gradient(circle at 50% 35%, #1d283a 0%, #0d1117 75%);
      }
      .admin-objects-wrap .obj-preview-box canvas {
        display: block;
        width: 100%;
        height: 100%;
      }
      .admin-objects-wrap tr.is-selected {
        background: rgba(56, 189, 248, 0.08);
      }
    </style>

    <div class="admin-objects-wrap">
      <div class="d-flex justify-content-between align-items-center mb-3">
        <div>
          <h2 class="h4 mb-1 text-info">Objects &amp; Gear Manager</h2>
          <div class="text-light-emphasis small">Assign 3D model keys, coat/accent colors, and stat modifiers to armor and weapons</div>
        </div>
        <div class="d-flex gap-2">
          <a href="index.php" class="btn btn-sm btn-outline-light">Back to Admin</a>
          <form method="post" class="d-inline" onsubmit="return confirm('Reset all objects to defaults?');">
            <input type="hidden" name="action" value="reset_objects" />
            <button type="submit" class="btn btn-sm btn-outline-warning">Reset Defaults</button>
          </form>
        </div>
      </div>

      <?php if ($msg): ?>
        <div class="alert alert-success py-2"><?= h($msg) ?></div>
      <?php endif; ?>
      <?php if ($err): ?>
        <div class="alert alert-danger py-2"><?= h($err) ?></div>
      <?php endif; ?>

      <div class="row g-3">
        <div class="col-lg-5">
          <div class="card mb-3">
            <div class="card-header d-flex justify-content-between align-items-center">
              <span id="obj-preview-title"><?= h((string)($formItem['name'] !== '' ? $formItem['name'] : 'Object Preview')) ?></span>
              <span id="obj-preview-badge" class="badge text-bg-dark"><?= h((string)$formItem['slot']) ?></span>
            </div>
            <div class="card-body">
              <div class="obj-preview-box mb-2">
                <canvas id="admin-object-preview-canvas"></canvas>
              </div>
              <div class="d-flex justify-content-between align-items-center small text-light-emphasis">
                <span id="obj-preview-source">Model: <?= h((string)$formItem['model_key']) ?></span>
                <span>Drag to orbit</span>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header d-flex justify-content-between align-items-center">
              <span><?= $editItem ? 'Edit Object' : 'New Object' ?></span>
              <?php if ($editItem): ?>
                <a href="objects.php" class="btn btn-sm btn-outline-light">Clear</a>
              <?php endif; ?>
            </div>
            <div class="card-body">
              <form method="post" id="object-editor-form">
                <input type="hidden" name="action" value="save_object" />

                <div class="mb-2">
                  <label class="form-label small" for="obj_id">Object ID (slug)</label>
                  <input type="text" id="obj_id" name="id" class="form-control form-control-sm"
                         value="<?= h((string)$formItem['id']) ?>" placeholder="e.g. helm_iron" required />
                </div>

                <div class="mb-2">
                  <label class="form-label small" for="obj_name">Name</label>
                  <input type="text" id="obj_name" name="name" class="form-control form-control-sm"
                         value="<?= h((string)$formItem['name']) ?>" placeholder="e.g. Iron Helm" required />
                </div>

                <div class="row g-2 mb-2">
                  <div class="col-6">
                    <label class="form-label small" for="obj_slot">Slot</label>
                    <select id="obj_slot" name="slot" class="form-select form-select-sm">
                      <?php foreach (['head' => 'Head', 'torso' => 'Torso', 'legs' => 'Legs', 'weapon' => 'Weapon'] as $val => $label): ?>
                        <option value="<?= h($val) ?>" <?= ($formItem['slot'] === $val) ? 'selected' : '' ?>><?= h($label) ?></option>
                      <?php endforeach; ?>
                    </select>
                  </div>
                  <div class="col-6">
                    <label class="form-label small" for="obj_model">3D Model Key</label>
                    <input type="text" id="obj_model" name="model_key" list="model_presets"
                           class="form-control form-control-sm"
                           value="<?= h((string)$formItem['model_key']) ?>" required />
                    <datalist id="model_presets">
                      <?php foreach ($modelPresets as $key => $desc): ?>
                        <option value="<?= h($key) ?>"><?= h($desc) ?></option>
                      <?php endforeach; ?>
                    </datalist>
                  </div>
                </div>

                <div class="row g-2 mb-3">
                  <div class="col-6">
                    <label class="form-label small" for="obj_coat">Coat Color</label>
                    <input type="color" id="obj_coat" name="coat_hex" class="form-control form-control-color w-100"
                           value="<?= h((string)$formItem['coat_hex']) ?>" />
                  </div>
                  <div class="col-6">
                    <label class="form-label small" for="obj_accent">Accent Color</label>
                    <input type="color" id="obj_accent" name="accent_hex" class="form-control form-control-color w-100"
                           value="<?= h((string)$formItem['accent_hex']) ?>" />
                  </div>
                </div>

                <div class="small fw-medium text-light-emphasis mb-1">Stat Modifiers</div>
                <div class="row g-2 mb-3">
                  <div class="col-4">
                    <label class="form-label small" for="stat_attack">ATK</label>
                    <input type="number" id="stat_attack" name="stat_attack" class="form-control form-control-sm"
                           value="<?= (int)($formItem['stats']['attack'] ?? 0) ?>" />
                  </div>
                  <div class="col-4">
                    <label class="form-label small" for="stat_defense">DEF</label>
                    <input type="number" id="stat_defense" name="stat_defense" class="form-control form-control-sm"
                           value="<?= (int)($formItem['stats']['defense'] ?? 0) ?>" />
                  </div>
                  <div class="col-4">
                    <label class="form-label small" for="stat_max_hp">Max HP</label>
                    <input type="number" id="stat_max_hp" name="stat_max_hp" class="form-control form-control-sm"
                           value="<?= (int)($formItem['stats']['max_hp'] ?? 0) ?>" />
                  </div>
                  <div class="col-6">
                    <label class="form-label small" for="stat_speed">Speed</label>
                    <input type="number" step="0.1" id="stat_speed" name="stat_speed" class="form-control form-control-sm"
                           value="<?= h((string)($formItem['stats']['speed'] ?? 0)) ?>" />
                  </div>
                  <div class="col-6">
                    <label class="form-label small" for="stat_swarm_cap">Swarm Cap</label>
                    <input type="number" id="stat_swarm_cap" name="stat_swarm_cap" class="form-control form-control-sm"
                           value="<?= (int)($formItem['stats']['swarm_cap'] ?? 0) ?>" />
                  </div>
                </div>

                <button type="submit" class="btn btn-sm btn-success w-100 fw-medium">Save Object</button>
              </form>
            </div>
          </div>
        </div>

        <div class="col-lg-7">
          <div class="card">
            <div class="table-responsive">
              <table class="table table-striped table-hover mb-0 align-middle">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Slot</th>
                    <th>Model</th>
                    <th>Colors</th>
                    <th>Stats</th>
                    <th class="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  <?php foreach ($objects as $row): ?>
                    <?php $isSelectedRow = ($editItem && ($editItem['id'] ?? '') === ($row['id'] ?? '')); ?>
                    <tr class="object-row <?= $isSelectedRow ? 'is-selected' : '' ?>"
                        data-obj="<?= h((string)json_encode($row, JSON_UNESCAPED_SLASHES)) ?>"
                        style="cursor:pointer;">
                      <td>
                        <div class="fw-semibold text-light"><?= h((string)($row['name'] ?? '')) ?></div>
                        <div class="text-light-emphasis small"><?= h((string)($row['id'] ?? '')) ?></div>
                      </td>
                      <td><span class="badge text-bg-dark"><?= h((string)($row['slot'] ?? '')) ?></span></td>
                      <td class="small text-light"><?= h((string)($row['model_key'] ?? '')) ?></td>
                      <td class="text-nowrap">
                        <span class="swatch-dot me-1" style="background:<?= h((string)($row['coat_hex'] ?? '#3b5978')) ?>;"></span>
                        <span class="swatch-dot" style="background:<?= h((string)($row['accent_hex'] ?? '#38bdf8')) ?>;"></span>
                      </td>
                      <td class="small text-light">
                        ATK <?= (int)($row['stats']['attack'] ?? 0) ?> ·
                        DEF <?= (int)($row['stats']['defense'] ?? 0) ?> ·
                        HP <?= (int)($row['stats']['max_hp'] ?? 0) ?> ·
                        SPD <?= h((string)($row['stats']['speed'] ?? 0)) ?> ·
                        CAP <?= (int)($row['stats']['swarm_cap'] ?? 0) ?>
                      </td>
                      <td class="text-end text-nowrap">
                        <a href="objects.php?edit=<?= urlencode((string)($row['id'] ?? '')) ?>" class="btn btn-sm btn-outline-info">Edit</a>
                        <form method="post" class="d-inline" onsubmit="return confirm('Delete object?');">
                          <input type="hidden" name="action" value="delete_object" />
                          <input type="hidden" name="id" value="<?= h((string)($row['id'] ?? '')) ?>" />
                          <button type="submit" class="btn btn-sm btn-outline-danger">Del</button>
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

    <script type="importmap">
      {
        "imports": {
          "three": "https://unpkg.com/three@0.170.0/build/three.module.js",
          "three/addons/": "https://unpkg.com/three@0.170.0/examples/jsm/"
        }
      }
    </script>
    <script type="module">
      import { initAdminObjectPreview } from <?= json_encode($previewModuleUrl, JSON_UNESCAPED_SLASHES) ?>;
      initAdminObjectPreview({
        modelsBaseUrl: <?= json_encode($modelsBaseUrl, JSON_UNESCAPED_SLASHES) ?>
      });
    </script>

    <?php
    render_footer();
} catch (Throwable $e) {
    $__logError('admin/objects.php', $e);
    if (!headers_sent()) {
        http_response_code(500);
    }
    echo '<pre style="background:#111;color:#f87171;padding:16px;font-family:monospace;">'
        . htmlspecialchars($e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine(), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')
        . '</pre>';
}