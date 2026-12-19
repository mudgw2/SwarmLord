<?php
declare(strict_types=1);

$baseDir = is_file(__DIR__ . '/../includes/characters.php')
    ? dirname(__DIR__)
    : (is_file(__DIR__ . '/../../includes/characters.php') ? dirname(__DIR__, 2) : dirname(__DIR__));

require_once $baseDir . '/includes/characters.php';
require_once $baseDir . '/includes/layout.php';

if (!function_exists('require_admin')) { function require_admin(): array { return require_login(); } }

if (!defined('ACCOUNTS_FILE')) {
    define('ACCOUNTS_FILE', defined('SWARMLORD_ACCOUNTS_FILE') ? SWARMLORD_ACCOUNTS_FILE : ($baseDir . '/data/accounts.json'));
}
if (!defined('LOGS_FILE')) {
    define('LOGS_FILE', defined('SWARMLORD_LOGS_FILE') ? SWARMLORD_LOGS_FILE : ($baseDir . '/data/audit_log.json'));
}

if (!function_exists('default_accounts')) {
    function default_accounts(): array
    {
        return [];
    }
}

if (!function_exists('load_json_store')) {
    function load_json_store(string $path, callable|string $defaultFactory): array
    {
        if (!is_file($path)) {
            $data = is_callable($defaultFactory) ? $defaultFactory() : $defaultFactory();
            save_json_store($path, is_array($data) ? $data : []);
            return is_array($data) ? $data : [];
        }
        $raw = @file_get_contents($path);
        if ($raw === false || $raw === '') {
            return is_callable($defaultFactory) ? $defaultFactory() : [];
        }
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : (is_callable($defaultFactory) ? $defaultFactory() : []);
    }
}

if (!function_exists('save_json_store')) {
    function save_json_store(string $path, array $data): bool
    {
        $dir = dirname($path);
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }
        $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
        if ($json === false) {
            return false;
        }
        return @file_put_contents($path, $json . PHP_EOL, LOCK_EX) !== false;
    }
}

if (!function_exists('append_audit_log')) {
    function append_audit_log(string $actor, string $action, string $detail): void
    {
        $logs = load_json_store(LOGS_FILE, static fn(): array => []);
        array_unshift($logs, [
            'time' => date('Y-m-d H:i:s'),
            'actor' => $actor,
            'action' => $action,
            'detail' => $detail,
        ]);
        save_json_store(LOGS_FILE, array_slice($logs, 0, 500));
    }
}

if (!function_exists('get_all_characters')) {
    function get_all_characters(): array
    {
        $charFile = defined('SWARMLORD_CHARACTERS_FILE') ? SWARMLORD_CHARACTERS_FILE : ($baseDir . '/data/characters.json');
        return load_json_store($charFile, static fn(): array => []);
    }
}

if (!function_exists('update_character')) {
    function update_character(string $charId, array $fields, ?string $ownerId = null, bool $isAdmin = false): array
    {
        $charFile = defined('SWARMLORD_CHARACTERS_FILE') ? SWARMLORD_CHARACTERS_FILE : ($baseDir . '/data/characters.json');
        $chars = load_json_store($charFile, static fn(): array => []);
        foreach ($chars as &$c) {
            if ((string)($c['id'] ?? '') === $charId) {
                if (!$isAdmin && $ownerId !== null && (string)($c['owner_id'] ?? '') !== $ownerId) {
                    return ['ok' => false, 'error' => 'Permission denied'];
                }
                foreach ($fields as $k => $v) {
                    $c[$k] = $v;
                }
                save_json_store($charFile, $chars);
                return ['ok' => true, 'character' => $c];
            }
        }
        unset($c);
        return ['ok' => false, 'error' => 'Character not found'];
    }
}

if (!function_exists('delete_character')) {
    function delete_character(string $charId, ?string $ownerId = null, bool $isAdmin = false): array
    {
        $charFile = defined('SWARMLORD_CHARACTERS_FILE') ? SWARMLORD_CHARACTERS_FILE : ($baseDir . '/data/characters.json');
        $chars = load_json_store($charFile, static fn(): array => []);
        $kept = [];
        $found = false;
        foreach ($chars as $c) {
            if ((string)($c['id'] ?? '') === $charId) {
                if (!$isAdmin && $ownerId !== null && (string)($c['owner_id'] ?? '') !== $ownerId) {
                    return ['ok' => false, 'error' => 'Permission denied'];
                }
                $found = true;
                continue;
            }
            $kept[] = $c;
        }
        if (!$found) {
            return ['ok' => false, 'error' => 'Character not found'];
        }
        save_json_store($charFile, $kept);
        return ['ok' => true];
    }
}

if (!function_exists('h')) {
    function h(string $value): string
    {
        return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }
}

if (!function_exists('render_header')) {
    function render_header(string $title, string $activeNav = '', string $publicPrefix = '../public/'): void
    {
        $p = rtrim($publicPrefix, '/') . '/';
        echo '<!doctype html><html lang="en" data-bs-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'
            . h($title)
            . '</title><link href="../public/assets/vendor/bootstrap/5.3.3/css/bootstrap.min.css" rel="stylesheet"><link href="../public/assets/css/admin-dashboard.css?v=20261219-css-extract-3" rel="stylesheet"></head><body class="bg-dark text-light"><nav class="navbar navbar-expand-lg border-bottom border-secondary mb-4"><div class="container"><a class="navbar-brand" href="'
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
        echo '</main><script src="../public/assets/vendor/bootstrap/5.3.3/js/bootstrap.bundle.min.js"></script></body></html>';
    }
}

$admin = require_admin_login();
$msg = '';
$err = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    swarmlord_require_csrf();
    $action = $_POST['action'] ?? '';
    if ($action === 'toggle_account_status') {
        $acctId = (string)($_POST['account_id'] ?? '');
        $accounts = load_json_store(ACCOUNTS_FILE, 'default_accounts');
        foreach ($accounts as &$a) {
            if ((string)($a['id'] ?? '') === $acctId) {
                $a['status'] = (($a['status'] ?? 'active') === 'active') ? 'suspended' : 'active';
                $msg = "Account {$a['username']} status set to {$a['status']}.";
                append_audit_log((string)($admin['username'] ?? 'admin'), 'ADMIN_ACCT_STATUS', "{$a['username']} -> {$a['status']}");
                break;
            }
        }
        unset($a);
        save_json_store(ACCOUNTS_FILE, $accounts);
    } elseif ($action === 'toggle_role') {
        $acctId = (string)($_POST['account_id'] ?? '');
        $accounts = load_json_store(ACCOUNTS_FILE, 'default_accounts');
        foreach ($accounts as &$a) {
            if ((string)($a['id'] ?? '') === $acctId) {
                $a['role'] = (($a['role'] ?? 'player') === 'admin') ? 'player' : 'admin';
                $msg = "Account {$a['username']} role set to {$a['role']}.";
                append_audit_log((string)($admin['username'] ?? 'admin'), 'ADMIN_ACCT_ROLE', "{$a['username']} -> {$a['role']}");
                break;
            }
        }
        unset($a);
        save_json_store(ACCOUNTS_FILE, $accounts);
    } elseif ($action === 'update_character_admin') {
        $charId = (string)($_POST['char_id'] ?? '');
        $raceId = (string)($_POST['race'] ?? '');
        $gender = strtolower((string)($_POST['gender'] ?? ''));
        $validRace = false;
        foreach (swarmlord_load_definitions('races') as $raceDefinition) {
            if (is_array($raceDefinition) && !empty($raceDefinition['enabled']) && (string)($raceDefinition['id'] ?? '') === $raceId) {
                $validRace = true;
                break;
            }
        }
        if (!$validRace || !in_array($gender, ['male', 'female'], true)) {
            $err = 'Choose a valid enabled race and gender.';
        } else {
            $res = update_character(
                $charId,
                [
                    'level' => (int)($_POST['level'] ?? 1),
                    'xp' => (int)($_POST['xp'] ?? 0),
                    'morality' => (int)($_POST['morality'] ?? 0),
                    'race' => $raceId,
                    'gender' => $gender,
                    'swarm_cap' => (int)($_POST['swarm_cap'] ?? 20),
                    'zone' => (string)($_POST['zone'] ?? 'Ashen Hollow')
                ],
                null,
                true
            );
            if ($res['ok']) {
                $msg = "Updated character {$res['character']['name']}.";
                append_audit_log((string)($admin['username'] ?? 'admin'), 'ADMIN_EDIT_CHAR', "Updated {$charId}");
            } else {
                $err = (string)($res['error'] ?? 'Update failed');
            }
        }
    } elseif ($action === 'delete_character_admin') {
        $charId = (string)($_POST['char_id'] ?? '');
        $res = delete_character($charId, null, true);
        if ($res['ok']) {
            $msg = "Deleted character {$charId}.";
            append_audit_log((string)($admin['username'] ?? 'admin'), 'ADMIN_DEL_CHAR', "Deleted {$charId}");
        } else {
            $err = (string)($res['error'] ?? 'Delete failed');
        }
    }
}

$accounts = load_json_store(ACCOUNTS_FILE, 'default_accounts');
$characters = get_all_characters();
$raceDefinitions = swarmlord_load_definitions('races');
$enabledRaces = array_values(array_filter($raceDefinitions, static fn($race) => is_array($race) && !empty($race['enabled'])));
$logs = load_json_store(LOGS_FILE, static fn(): array => []);

$publicPrefix = is_dir($baseDir . '/public') ? ($baseDir === dirname(__DIR__) ? '../public/' : '../../public/') : '../public/';
render_header('Admin Backend', 'admin', $publicPrefix);
?>

<div class="d-flex justify-content-between align-items-center mb-3">
  <div>
    <h2 class="h4 mb-0 text-info">Swarmlord Admin Backend</h2>
    <div class="text-secondary small">Manage player accounts, roles, character progression/stats, minions, and world objects</div>
  </div>
  <div class="d-flex gap-2">
    <a href="minions.php" class="btn btn-sm btn-outline-warning">Minions</a>
    <a href="objects.php" class="btn btn-sm btn-outline-info">Objects &amp; Gear</a>
    <a href="races.php" class="btn btn-sm btn-outline-info">Races</a>
    <a href="classes.php" class="btn btn-sm btn-outline-warning">Classes</a>
  </div>
</div>

<?php if ($msg): ?>
  <div class="alert alert-success"><?= h($msg) ?></div>
<?php endif; ?>
<?php if ($err): ?>
  <div class="alert alert-danger"><?= h($err) ?></div>
<?php endif; ?>

<ul class="nav nav-tabs mb-3" role="tablist">
  <li class="nav-item" role="presentation">
    <button class="nav-link active" data-bs-toggle="tab" data-bs-target="#tab-accounts" type="button">
      Accounts (<?= count($accounts) ?>)
    </button>
  </li>
  <li class="nav-item" role="presentation">
    <button class="nav-link" data-bs-toggle="tab" data-bs-target="#tab-characters" type="button">
      Characters (<?= count($characters) ?>)
    </button>
  </li>
  <li class="nav-item" role="presentation">
    <button class="nav-link" data-bs-toggle="tab" data-bs-target="#tab-logs" type="button">
      Audit Log
    </button>
  </li>
</ul>

<div class="tab-content">
  <div class="tab-pane fade show active" id="tab-accounts">
    <div class="card">
      <div class="table-responsive">
        <table class="table table-dark table-striped table-hover mb-0 align-middle">
          <thead>
            <tr>
              <th>Username</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th class="text-end">Actions</th>
            </tr>
          </thead>
          <tbody>
            <?php foreach ($accounts as $a): ?>
              <tr>
                <td class="fw-semibold"><?= h((string)($a['username'] ?? '')) ?></td>
                <td><?= h((string)($a['email'] ?? '')) ?></td>
                <td><span class="badge bg-info text-dark"><?= h((string)($a['role'] ?? 'player')) ?></span></td>
                <td>
                  <span class="badge <?= (($a['status'] ?? 'active') === 'active') ? 'bg-success' : 'bg-danger' ?>">
                    <?= h((string)($a['status'] ?? 'active')) ?>
                  </span>
                </td>
                <td class="text-end">
                  <form method="post" class="d-inline">
<?= swarmlord_csrf_field() ?>
                    <input type="hidden" name="action" value="toggle_role" />
                    <input type="hidden" name="account_id" value="<?= h((string)($a['id'] ?? '')) ?>" />
                    <button type="submit" class="btn btn-sm btn-outline-info">Toggle Role</button>
                  </form>
                  <form method="post" class="d-inline">
<?= swarmlord_csrf_field() ?>
                    <input type="hidden" name="action" value="toggle_account_status" />
                    <input type="hidden" name="account_id" value="<?= h((string)($a['id'] ?? '')) ?>" />
                    <button type="submit" class="btn btn-sm btn-outline-warning">
                      <?= (($a['status'] ?? 'active') === 'active') ? 'Suspend' : 'Activate' ?>
                    </button>
                  </form>
                </td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <div class="tab-pane fade" id="tab-characters">
    <div class="card">
      <div class="table-responsive">
        <table class="table table-dark table-striped mb-0 align-middle">
          <thead>
            <tr>
              <th>Name</th>
              <th>Archetype</th>
              <th>Race</th>
              <th>Gender</th>
              <th>Lvl</th>
              <th>XP</th>
              <th>Morality</th>
              <th>Cap</th>
              <th>Zone</th>
              <th class="text-end">Save / Delete</th>
            </tr>
          </thead>
          <tbody>
            <?php foreach ($characters as $c): ?>
              <tr>
                  <td class="fw-semibold"><?= h((string)($c['name'] ?? '')) ?></td>
                  <td><?= h((string)($c['archetype'] ?? '')) ?></td>
                  <td>
                    <select name="race" form="admin-character-<?= h((string)($c['id'] ?? '')) ?>" class="form-select form-select-sm bg-black text-light border-secondary" aria-label="Race">
                      <?php
                        $currentRace = (string)($c['race'] ?? 'unbound');
                        $raceFound = false;
                        foreach ($enabledRaces as $raceOption):
                          $raceId = (string)($raceOption['id'] ?? '');
                          if ($raceId === '') continue;
                          $isCurrent = $currentRace === $raceId;
                          if ($isCurrent) $raceFound = true;
                      ?>
                        <option value="<?= h($raceId) ?>" <?= $isCurrent ? 'selected' : '' ?>><?= h((string)($raceOption['name'] ?? $raceId)) ?></option>
                      <?php endforeach; ?>
                      <?php if (!$raceFound && $currentRace !== ''): ?>
                        <option value="<?= h($currentRace) ?>" selected><?= h($currentRace) ?> (current / unavailable)</option>
                      <?php endif; ?>
                    </select>
                  </td>
                  <td>
                    <select name="gender" form="admin-character-<?= h((string)($c['id'] ?? '')) ?>" class="form-select form-select-sm bg-black text-light border-secondary" aria-label="Gender">
                      <option value="male" <?= strtolower((string)($c['gender'] ?? 'male')) === 'male' ? 'selected' : '' ?>>Male</option>
                      <option value="female" <?= strtolower((string)($c['gender'] ?? 'male')) === 'female' ? 'selected' : '' ?>>Female</option>
                    </select>
                  </td>
                  <td class="admin-col-level">
                    <input type="number" name="level" form="admin-character-<?= h((string)($c['id'] ?? '')) ?>" class="form-control form-control-sm bg-black text-light border-secondary" value="<?= (int)($c['level'] ?? 1) ?>" min="1" max="99" />
                  </td>
                  <td class="admin-col-xp">
                    <input type="number" name="xp" form="admin-character-<?= h((string)($c['id'] ?? '')) ?>" class="form-control form-control-sm bg-black text-light border-secondary" value="<?= (int)($c['xp'] ?? 0) ?>" min="0" />
                  </td>
                  <td class="admin-col-morality">
                    <input type="number" name="morality" form="admin-character-<?= h((string)($c['id'] ?? '')) ?>" class="form-control form-control-sm bg-black text-light border-secondary" value="<?= (int)($c['morality'] ?? 0) ?>" min="-100" max="100" />
                  </td>
                  <td class="admin-col-swarm-cap">
                    <input type="number" name="swarm_cap" form="admin-character-<?= h((string)($c['id'] ?? '')) ?>" class="form-control form-control-sm bg-black text-light border-secondary" value="<?= (int)($c['swarm_cap'] ?? 20) ?>" min="5" max="100" />
                  </td>
                  <td class="admin-col-zone">
                    <input type="text" name="zone" form="admin-character-<?= h((string)($c['id'] ?? '')) ?>" class="form-control form-control-sm bg-black text-light border-secondary" value="<?= h((string)($c['zone'] ?? 'Ashen Hollow')) ?>" />
                  </td>
                  <td class="text-end text-nowrap">
                    <form method="post" action="<?= h((string)($_SERVER['SCRIPT_NAME'] ?? 'index.php')) ?>" id="admin-character-<?= h((string)($c['id'] ?? '')) ?>" class="d-inline">
                      <?= swarmlord_csrf_field() ?>
                      <input type="hidden" name="action" value="update_character_admin">
                      <input type="hidden" name="char_id" value="<?= h((string)($c['id'] ?? '')) ?>">
                      <button type="submit" class="btn btn-sm btn-success">Update</button>
                    </form>
                    <form method="post" class="d-inline" onsubmit="return confirm('Delete character?');">
<?= swarmlord_csrf_field() ?>
                      <input type="hidden" name="action" value="delete_character_admin" />
                      <input type="hidden" name="char_id" value="<?= h((string)($c['id'] ?? '')) ?>" />
                      <button type="submit" class="btn btn-sm btn-danger admin-delete-icon" aria-label="Delete character" title="Delete character"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false"><path d="M5.5 5.5a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5Zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5Zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6Z"/><path d="M14 3a1 1 0 0 1-1 1h-.5v9.5A1.5 1.5 0 0 1 11 15H5a1.5 1.5 0 0 1-1.5-1.5V4H3a1 1 0 0 1-1-1V2h4.5a1.5 1.5 0 0 1 3 0H14v1ZM4.5 4v9.5a.5.5 0 0 0 .5.5h6a.5.5 0 0 0 .5-.5V4h-7Z"/></svg></button>
                    </form>
                  </td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <div class="tab-pane fade" id="tab-logs">
    <div class="card">
      <div class="card-body log-feed">
        <?php foreach ($logs as $entry): ?>
          <div class="mb-1">
            <span class="text-secondary">[<?= h((string)($entry['time'] ?? '')) ?>]</span>
            <span class="text-warning"><?= h((string)($entry['actor'] ?? '')) ?></span>
            <span class="badge bg-secondary"><?= h((string)($entry['action'] ?? '')) ?></span>
            <span><?= h((string)($entry['detail'] ?? '')) ?></span>
          </div>
        <?php endforeach; ?>
      </div>
    </div>
  </div>
</div>

<script>
/**
 * Admin tabs work independently of Bootstrap's JavaScript.
 * This also keeps direct links such as #tab-characters working if the
 * vendor bundle is unavailable or fails to initialize.
 */
document.addEventListener('DOMContentLoaded', function () {
  const tabButtons = Array.from(document.querySelectorAll('[data-bs-toggle="tab"][data-bs-target]'));
  const tabPanes = Array.from(document.querySelectorAll('.tab-content > .tab-pane'));

  function activateTab(button, updateHash) {
    const targetSelector = button.getAttribute('data-bs-target');
    const pane = targetSelector ? document.querySelector(targetSelector) : null;
    if (!pane) return;

    tabButtons.forEach(function (item) {
      const selected = item === button;
      item.classList.toggle('active', selected);
      item.setAttribute('aria-selected', selected ? 'true' : 'false');
      item.setAttribute('tabindex', selected ? '0' : '-1');
    });

    tabPanes.forEach(function (item) {
      const selected = item === pane;
      item.classList.toggle('active', selected);
      item.classList.toggle('show', selected);
      item.hidden = !selected;
    });

    if (updateHash && window.history && window.history.replaceState) {
      window.history.replaceState(null, '', targetSelector);
    }
  }

  // Serialize all controls in each character row into its update form.
  // This avoids browser inconsistencies with form-associated controls spread
  // across separate table cells.
  document.querySelectorAll('form[id^="admin-character-"]').forEach(function (form) {
    form.addEventListener('submit', function () {
      const row = form.closest('tr');
      if (!row) return;
      row.querySelectorAll('input[name], select[name], textarea[name]').forEach(function (control) {
        if (control.form === form || control.disabled) return;
        const hidden = document.createElement('input');
        hidden.type = 'hidden';
        hidden.name = control.name;
        hidden.value = control.value;
        form.appendChild(hidden);
      });
    });
  });

  tabButtons.forEach(function (button) {
    button.addEventListener('click', function (event) {
      event.preventDefault();
      activateTab(button, true);
    });
  });

  const initialTarget = window.location.hash;
  const initialButton = tabButtons.find(function (button) {
    return button.getAttribute('data-bs-target') === initialTarget;
  });
  const activeButton = initialButton || tabButtons.find(function (button) {
    return button.classList.contains('active');
  }) || tabButtons[0];

  if (activeButton) activateTab(activeButton, false);
});
</script>
<?php
render_footer();