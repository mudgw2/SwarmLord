<?php
declare(strict_types=1);

$baseDir = is_file(__DIR__ . '/../includes/characters.php')
    ? dirname(__DIR__)
    : (is_file(__DIR__ . '/../../includes/characters.php') ? dirname(__DIR__, 2) : dirname(__DIR__));

require_once $baseDir . '/includes/characters.php';
require_once $baseDir . '/includes/layout.php';
require_once $baseDir . '/includes/object_catalog.php';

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
        // Use the same atomic writer as the rest of the application. Directly
        // truncating characters.json can fail on deployments where the data
        // directory is writable but the existing file is owned by another user,
        // and it risks leaving a partially-written JSON file.
        return write_json_atomic($path, $data);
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
                if (!save_json_store($charFile, $chars)) {
                    return ['ok' => false, 'error' => 'Could not save characters.json. Check server write permissions and disk space.'];
                }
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
        $charId = trim((string)($_POST['char_id'] ?? ''));
        $editableCharacterExists = false;
        foreach (get_all_characters() as $storedCharacter) {
            if (is_array($storedCharacter) && admin_is_player_character($storedCharacter)
                && (string)($storedCharacter['id'] ?? '') === $charId) {
                $editableCharacterExists = true;
                break;
            }
        }
        if (!$editableCharacterExists) {
            $err = 'That record is not a player character.';
        }
        if ($err !== '') { /* Reject non-character records before reading editable fields. */ } else {
        $name = trim((string)($_POST['name'] ?? ''));
        $raceId = trim((string)($_POST['race'] ?? ''));
        $gender = strtolower(trim((string)($_POST['gender'] ?? '')));
        $archetype = trim((string)($_POST['archetype'] ?? 'Broodbinder'));
        $allowedArchetypes = ['Broodbinder','Warden','Vermin Shepherd','Blight Weaver','Carrion Warden'];
        $validRace = ($raceId !== '' && $raceId === (string)($_POST['current_race'] ?? ''));
        foreach (swarmlord_load_definitions('races') as $raceDefinition) {
            if (is_array($raceDefinition) && (string)($raceDefinition['id'] ?? '') === $raceId
                && (!empty($raceDefinition['enabled']) || $raceId === (string)($_POST['current_race'] ?? ''))) {
                $validRace = true; break;
            }
        }
        $inventory = json_decode((string)($_POST['inventory_json'] ?? '[]'), true);
        $minionRoster = json_decode((string)($_POST['minion_roster_json'] ?? '[]'), true);
        if ($name === '' || strlen($name) > 32) $err = 'Character name must contain 1–32 characters.';
        elseif (!$validRace || !in_array($gender,['male','female'],true) || !in_array($archetype,$allowedArchetypes,true)) $err = 'Choose a valid race, gender, and archetype.';
        elseif (!is_array($inventory) || !is_array($minionRoster)) $err = 'Inventory and minion roster must contain valid JSON arrays.';
        else {
            $stats = [
                'hp'=>max(0,min(999999,(int)($_POST['stats']['hp']??100))),
                'max_hp'=>max(1,min(999999,(int)($_POST['stats']['max_hp']??100))),
                'attack'=>max(1,min(999999,(int)($_POST['stats']['attack']??12))),
                'defense'=>max(0,min(999999,(int)($_POST['stats']['defense']??8))),
                'minion_hp'=>max(1,min(999999,(int)($_POST['stats']['minion_hp']??26))),
                'minion_damage'=>max(1,min(999999,(int)($_POST['stats']['minion_damage']??7)))
            ];
            $stats['hp']=min($stats['hp'],$stats['max_hp']);
            $gearInput=is_array($_POST['gear']??null)?$_POST['gear']:[];
            $gear=[];
            foreach(['head','torso','legs','weapon'] as $slot) $gear[$slot]=substr(trim((string)($gearInput[$slot]??'none')),0,80)?:'none';
            $res=update_character($charId,[
                'name'=>$name,'archetype'=>$archetype,'race'=>$raceId,'gender'=>$gender,
                'level'=>max(1,min(99,(int)($_POST['level']??1))),
                'xp'=>max(0,min(2147483647,(int)($_POST['xp']??0))),
                'morality'=>max(-100,min(100,(int)($_POST['morality']??0))),
                'swarm_cap'=>max(0,min(999,(int)($_POST['swarm_cap']??24))),
                'world_seed'=>(int)($_POST['world_seed']??0),
                'zone'=>substr(trim((string)($_POST['zone']??'Ashen Hollow'))?:'Ashen Hollow',0,48),
                'pos_x'=>is_numeric($_POST['pos_x']??null)?(float)$_POST['pos_x']:0.0,
                'pos_y'=>is_numeric($_POST['pos_y']??null)?(float)$_POST['pos_y']:0.0,
                'pos_z'=>is_numeric($_POST['pos_z']??null)?(float)$_POST['pos_z']:0.0,
                'coat_hex'=>preg_match('/^#[0-9a-fA-F]{6}$/',(string)($_POST['coat_hex']??''))?strtolower((string)$_POST['coat_hex']):'#3b5978',
                'accent_hex'=>preg_match('/^#[0-9a-fA-F]{6}$/',(string)($_POST['accent_hex']??''))?strtolower((string)$_POST['accent_hex']):'#38bdf8',
                'stats'=>$stats,'gear'=>$gear,'inventory'=>array_values($inventory),
                'minion_roster'=>array_values(array_filter($minionRoster,'is_array'))
            ],null,true);
            if(!empty($res['ok'])) {
                $msg='Updated character '.(string)($res['character']['name']??$charId).'.';
                append_audit_log((string)($admin['username']??'admin'),'ADMIN_EDIT_CHAR','Updated '.$charId);
            } else $err=(string)($res['error']??'Update failed');
        }
        }
    } elseif ($action === 'delete_character_admin') {
        $charId = (string)($_POST['char_id'] ?? '');
        $isPlayerCharacter = false;
        foreach (get_all_characters() as $storedCharacter) {
            if (is_array($storedCharacter) && admin_is_player_character($storedCharacter)
                && (string)($storedCharacter['id'] ?? '') === $charId) {
                $isPlayerCharacter = true;
                break;
            }
        }
        if (!$isPlayerCharacter) {
            $err = 'That record is not a player character.';
        } else {
        $res = delete_character($charId, null, true);
        if ($res['ok']) {
            $msg = "Deleted character {$charId}.";
            append_audit_log((string)($admin['username'] ?? 'admin'), 'ADMIN_DEL_CHAR', "Deleted {$charId}");
        } else {
            $err = (string)($res['error'] ?? 'Delete failed');
        }
        }
    }
}

$accounts = load_json_store(ACCOUNTS_FILE, 'default_accounts');

/**
 * The characters store has historically contained a stray standalone minion
 * payload (for example "First Thrall"). A player character must have its own
 * character ID and an owning account. Never expose minion payloads as people.
 */
function admin_is_player_character(array $record): bool
{
    $id = trim((string)($record['id'] ?? ''));
    $ownerId = trim((string)($record['account_id'] ?? $record['owner_id'] ?? ''));
    return str_starts_with($id, 'char_') && $ownerId !== '';
}

$characters = array_values(array_filter(
    get_all_characters(),
    static fn($record): bool => is_array($record) && admin_is_player_character($record)
));
$raceDefinitions = swarmlord_load_definitions('races');
$inventoryCatalog = swarmlord_load_objects();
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
    <a href="models.php" class="btn btn-sm btn-outline-success">3D Models</a>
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
  <li class="nav-item" role="presentation">
    <a class="nav-link text-warning" href="api.php">API</a>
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
    <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
      <div><h3 class="h5 mb-1">Character Roster</h3><div class="small text-secondary">Edit opens the complete character record in one form.</div></div>
      <span class="badge bg-secondary"><?= count($characters) ?> characters</span>
    </div>
    <div class="card"><div class="table-responsive">
      <table class="table table-dark table-hover align-middle mb-0">
        <thead><tr><th>Character</th><th>Account</th><th>Race / Gender</th><th>Archetype</th><th>Level</th><th>Zone</th><th class="text-end">Actions</th></tr></thead>
        <tbody>
        <?php if (!$characters): ?><tr><td colspan="7" class="text-center text-secondary py-4">No characters have been created.</td></tr><?php endif; ?>
        <?php foreach ($characters as $c): ?>
          <?php
            $characterId=(string)($c['id']??''); $accountName='Unknown account';
            foreach($accounts as $account) if((string)($account['id']??'')===(string)($c['account_id']??$c['owner_id']??'')) { $accountName=(string)($account['username']??$accountName); break; }
            $characterJson=json_encode($c,JSON_HEX_TAG|JSON_HEX_APOS|JSON_HEX_AMP|JSON_HEX_QUOT|JSON_UNESCAPED_SLASHES);
          ?>
          <tr>
            <td><div class="fw-semibold"><?= h((string)($c['name']??'Unnamed')) ?></div><div class="small text-secondary"><?= h($characterId) ?></div></td>
            <td><?= h($accountName) ?></td>
            <td><?= h((string)($c['race']??'unbound')) ?> <span class="text-secondary small">/ <?= h((string)($c['gender']??'male')) ?></span></td>
            <td><?= h((string)($c['archetype']??'')) ?></td><td><?= (int)($c['level']??1) ?></td><td><?= h((string)($c['zone']??'Ashen Hollow')) ?></td>
            <td class="text-end text-nowrap">
              <button type="button" class="btn btn-sm btn-primary js-edit-character" data-character="<?= h((string)$characterJson) ?>">Edit</button>
              <form method="post" class="d-inline" onsubmit="return confirm('Permanently delete this character? This cannot be undone.');">
                <?= swarmlord_csrf_field() ?><input type="hidden" name="action" value="delete_character_admin"><input type="hidden" name="char_id" value="<?= h($characterId) ?>">
                <button type="submit" class="btn btn-sm btn-danger admin-delete-icon" aria-label="Delete character" title="Delete character"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5.5 5.5a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5Zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5Zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6Z"/><path d="M14 3a1 1 0 0 1-1 1h-.5v9.5A1.5 1.5 0 0 1 11 15H5a1.5 1.5 0 0 1-1.5-1.5V4H3a1 1 0 0 1-1-1V2h4.5a1.5 1.5 0 0 1 3 0H14v1ZM4.5 4v9.5a.5.5 0 0 0 .5.5h6a.5.5 0 0 0 .5-.5V4h-7Z"/></svg></button>
              </form>
            </td>
          </tr>
        <?php endforeach; ?>
        </tbody>
      </table>
    </div></div>
  </div>

  <dialog id="character-edit-modal" class="character-editor">
    <form method="post" id="character-edit-form">
      <?= swarmlord_csrf_field() ?>
      <input type="hidden" name="action" value="update_character_admin"><input type="hidden" name="char_id" id="edit-char-id"><input type="hidden" name="current_race" id="edit-current-race">
      <header class="character-editor__header"><div><div class="small text-info text-uppercase fw-bold">Administrator · Character record</div><h2 class="h4 mb-0" id="character-editor-title">Edit Character</h2></div><button type="button" class="btn-close btn-close-white" id="character-editor-x" aria-label="Close"></button></header>
      <div class="character-editor__body">
        <section class="character-editor__section"><h3>Identity &amp; Progression</h3><div class="character-editor__grid">
          <label>Character name<input class="form-control" name="name" id="edit-name" maxlength="32" required></label>
          <label>Archetype<select class="form-select" name="archetype" id="edit-archetype"><?php foreach(['Broodbinder','Warden','Vermin Shepherd','Blight Weaver','Carrion Warden'] as $v): ?><option value="<?= h($v) ?>"><?= h($v) ?></option><?php endforeach; ?></select></label>
          <label>Race<select class="form-select" name="race" id="edit-race"><?php foreach($raceDefinitions as $r): if(!is_array($r)) continue; ?><option value="<?= h((string)($r['id']??'')) ?>"><?= h((string)($r['name']??$r['id']??'')) ?><?= empty($r['enabled'])?' (disabled)':'' ?></option><?php endforeach; ?></select></label>
          <label>Gender<select class="form-select" name="gender" id="edit-gender"><option value="male">Male</option><option value="female">Female</option></select></label>
          <label>Level<input class="form-control" type="number" name="level" id="edit-level" min="1" max="99"></label><label>Experience<input class="form-control" type="number" name="xp" id="edit-xp" min="0"></label>
          <label>Morality<input class="form-control" type="number" name="morality" id="edit-morality" min="-100" max="100"></label><label>Swarm capacity<input class="form-control" type="number" name="swarm_cap" id="edit-swarm-cap" min="0" max="999"></label><label>World seed<input class="form-control" type="number" name="world_seed" id="edit-world-seed"></label>
        </div><div class="small text-secondary mt-2">Character ID and account ownership are protected.</div></section>
        <section class="character-editor__section"><h3>World Position</h3><div class="character-editor__grid">
          <label>Zone<input class="form-control" name="zone" id="edit-zone" maxlength="48"></label><label>Position X<input class="form-control" type="number" step="any" name="pos_x" id="edit-pos-x"></label><label>Position Y<input class="form-control" type="number" step="any" name="pos_y" id="edit-pos-y"></label><label>Position Z<input class="form-control" type="number" step="any" name="pos_z" id="edit-pos-z"></label>
        </div></section>
        <section class="character-editor__section"><h3>Appearance</h3><div class="character-editor__grid"><label>Coat color<input class="form-control form-control-color" type="color" name="coat_hex" id="edit-coat-hex"></label><label>Accent color<input class="form-control form-control-color" type="color" name="accent_hex" id="edit-accent-hex"></label></div></section>
        <section class="character-editor__section"><h3>Character &amp; Minion Stats</h3><div class="character-editor__grid">
          <label>Current HP<input class="form-control" type="number" name="stats[hp]" id="edit-stat-hp" min="0"></label><label>Maximum HP<input class="form-control" type="number" name="stats[max_hp]" id="edit-stat-max-hp" min="1"></label><label>Attack<input class="form-control" type="number" name="stats[attack]" id="edit-stat-attack" min="1"></label><label>Defense<input class="form-control" type="number" name="stats[defense]" id="edit-stat-defense" min="0"></label><label>Minion HP<input class="form-control" type="number" name="stats[minion_hp]" id="edit-stat-minion-hp" min="1"></label><label>Minion damage<input class="form-control" type="number" name="stats[minion_damage]" id="edit-stat-minion-damage" min="1"></label>
        </div></section>
        <section class="character-editor__section"><h3>Equipped Gear</h3><div class="character-editor__grid">
          <label>Head<input class="form-control" name="gear[head]" id="edit-gear-head"></label><label>Torso<input class="form-control" name="gear[torso]" id="edit-gear-torso"></label><label>Legs<input class="form-control" name="gear[legs]" id="edit-gear-legs"></label><label>Weapon<input class="form-control" name="gear[weapon]" id="edit-gear-weapon"></label>
        </div></section>
        <section class="character-editor__section"><h3>Inventory</h3>
          <div class="character-editor__grid">
            <label>Item to add<select class="form-select" id="inventory-item-select"><option value="">Choose an item…</option><?php foreach($inventoryCatalog as $catalogItem): ?><option value="<?= h((string)$catalogItem['id']) ?>"><?= h((string)$catalogItem['name']) ?> · <?= h((string)$catalogItem['slot']) ?></option><?php endforeach; ?></select></label>
            <div class="d-flex align-items-end"><button type="button" class="btn btn-outline-info" id="inventory-add-item">Add to inventory</button></div>
            <div class="character-editor__wide"><div class="small text-secondary mb-2">Items currently owned · click Remove to take an item out. Adding an item does not equip it.</div><div id="inventory-item-list" class="d-flex flex-wrap gap-2"></div></div>
            <label class="character-editor__wide">Inventory data (JSON)<textarea class="form-control font-monospace" name="inventory_json" id="edit-inventory" rows="3" spellcheck="false"></textarea></label>
            <label class="character-editor__wide">Minion roster (JSON array)<textarea class="form-control font-monospace" name="minion_roster_json" id="edit-minion-roster" rows="6" spellcheck="false"></textarea></label>
          </div>
        </section>
      </div>
      <footer class="character-editor__footer"><button type="button" class="btn btn-outline-light" id="character-editor-cancel">Cancel</button><button type="submit" class="btn btn-success">Save Character</button></footer>
    </form>
  </dialog>
  <style>
    .character-editor{width:min(960px,calc(100% - 28px));max-width:none;max-height:92vh;padding:0;border:1px solid rgba(148,163,184,.25);border-radius:14px;background:#10151d;color:#edf2f7;box-shadow:0 28px 100px #000c}
    .character-editor[open]{display:block;margin:auto}.character-editor::backdrop{background:rgba(0,0,0,.78);backdrop-filter:blur(5px)}
    .character-editor__header,.character-editor__footer{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 22px;background:#151d28}
    .character-editor__header{border-bottom:1px solid rgba(148,163,184,.15)}.character-editor__footer{position:sticky;bottom:0;justify-content:flex-end;border-top:1px solid rgba(148,163,184,.15)}
    .character-editor__body{padding:8px 22px 22px;overflow:auto;max-height:calc(92vh - 145px)}.character-editor__section{padding:16px 0;border-bottom:1px solid rgba(148,163,184,.12)}
    .character-editor__section:last-child{border-bottom:0}.character-editor__section h3{font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#75c8dc;margin:0 0 14px}
    .character-editor__grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px}.character-editor__grid label{display:flex;flex-direction:column;gap:6px;font-size:12px;color:#aeb9c8}
    .character-editor__grid .form-control,.character-editor__grid .form-select{background:#090e15;border-color:#344153;color:#f4f6f8}.character-editor__wide{grid-column:1/-1}
    @media(max-width:700px){.character-editor__grid{grid-template-columns:repeat(2,minmax(0,1fr))}.character-editor__body{padding:8px 14px 18px}}
    @media(max-width:460px){.character-editor__grid{grid-template-columns:1fr}}
  </style>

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
document.addEventListener('DOMContentLoaded',function(){
 const buttons=[...document.querySelectorAll('[data-bs-toggle="tab"][data-bs-target]')],panes=[...document.querySelectorAll('.tab-content > .tab-pane')];
 function activate(button,hash){const target=button.getAttribute('data-bs-target'),pane=document.querySelector(target);if(!pane)return;
  buttons.forEach(x=>{const on=x===button;x.classList.toggle('active',on);x.setAttribute('aria-selected',on?'true':'false');});
  panes.forEach(x=>{const on=x===pane;x.classList.toggle('active',on);x.classList.toggle('show',on);x.hidden=!on;});
  if(hash)history.replaceState(null,'',target);
 }
 buttons.forEach(x=>x.addEventListener('click',e=>{e.preventDefault();activate(x,true);}));
 const initial=buttons.find(x=>x.getAttribute('data-bs-target')===location.hash)||buttons.find(x=>x.classList.contains('active'))||buttons[0];if(initial)activate(initial,false);
 const modal=document.getElementById('character-edit-modal'),form=document.getElementById('character-edit-form'),get=id=>document.getElementById(id);
 const put=(id,v)=>{get(id).value=v===undefined||v===null?'':String(v);};
 function edit(c){const st=c.stats||{},g=c.gear||{};
  get('character-editor-title').textContent='Edit '+(c.name||'Character');
  put('edit-char-id',c.id);put('edit-current-race',c.race||'unbound');put('edit-name',c.name);
  put('edit-archetype',c.archetype||'Broodbinder');
  const raceSelect=get('edit-race'),raceId=String(c.race||'unbound');
  if(![...raceSelect.options].some(option=>option.value===raceId)){const legacyOption=document.createElement('option');legacyOption.value=raceId;legacyOption.textContent=raceId+' (legacy)';raceSelect.appendChild(legacyOption);}
  put('edit-race',raceId);put('edit-gender',c.gender||'male');
  put('edit-level',c.level??1);put('edit-xp',c.xp??0);put('edit-morality',c.morality??0);put('edit-swarm-cap',c.swarm_cap??24);put('edit-world-seed',c.world_seed??0);
  put('edit-zone',c.zone||'Ashen Hollow');put('edit-pos-x',c.pos_x??0);put('edit-pos-y',c.pos_y??0);put('edit-pos-z',c.pos_z??0);
  put('edit-coat-hex',/^#[0-9a-f]{6}$/i.test(c.coat_hex||'')?c.coat_hex:'#3b5978');put('edit-accent-hex',/^#[0-9a-f]{6}$/i.test(c.accent_hex||'')?c.accent_hex:'#38bdf8');
  put('edit-stat-hp',st.hp??100);put('edit-stat-max-hp',st.max_hp??100);put('edit-stat-attack',st.attack??12);put('edit-stat-defense',st.defense??8);put('edit-stat-minion-hp',st.minion_hp??26);put('edit-stat-minion-damage',st.minion_damage??7);
  put('edit-gear-head',g.head||'none');put('edit-gear-torso',g.torso||'tunic_cloth');put('edit-gear-legs',g.legs||'trousers_cloth');put('edit-gear-weapon',g.weapon||'staff_wood');
  put('edit-inventory',JSON.stringify(Array.isArray(c.inventory)?c.inventory:[],null,2));renderInventoryItems();put('edit-minion-roster',JSON.stringify(Array.isArray(c.minion_roster)?c.minion_roster:[],null,2));modal.showModal();
 }
 const inventorySelect=get('inventory-item-select'),inventoryList=get('inventory-item-list'),inventoryField=get('edit-inventory');
 const catalogItems=<?= json_encode(array_map(static fn($item)=>['id'=>(string)$item['id'],'name'=>(string)$item['name'],'slot'=>(string)$item['slot']],$inventoryCatalog),JSON_HEX_TAG|JSON_HEX_APOS|JSON_HEX_AMP|JSON_HEX_QUOT) ?>;
 function readInventory(){try{const v=JSON.parse(inventoryField.value||'[]');return Array.isArray(v)?v:[];}catch(_){return [];}}
 function writeInventory(items){inventoryField.value=JSON.stringify(items,null,2);renderInventoryItems();}
 function renderInventoryItems(){if(!inventoryList)return;const items=readInventory();inventoryList.replaceChildren();if(!items.length){const empty=document.createElement('span');empty.className='small text-secondary';empty.textContent='No items';inventoryList.append(empty);return;}
  items.forEach((entry,index)=>{const id=typeof entry==='string'?entry:String(entry?.id||'');const meta=catalogItems.find(x=>x.id===id);const chip=document.createElement('span');chip.className='badge rounded-pill text-bg-secondary d-inline-flex align-items-center gap-2 py-2 px-3';const label=document.createElement('span');label.textContent=meta?meta.name:id||'Unknown item';chip.append(label);if(meta){const equip=document.createElement('button');equip.type='button';equip.className='btn btn-sm btn-outline-info py-0 px-2';equip.textContent='Equip';equip.addEventListener('click',()=>{const slot=meta.slot;const field=get('edit-gear-'+slot);if(!field)return;const previous=field.value.trim();field.value=id;const next=readInventory();next.splice(index,1);if(previous&&previous!=='none'&&!next.includes(previous))next.push(previous);writeInventory(next);});chip.append(equip);}const remove=document.createElement('button');remove.type='button';remove.className='btn-close btn-close-white';remove.setAttribute('aria-label','Remove '+label.textContent);remove.style.width='9px';remove.style.height='9px';remove.addEventListener('click',()=>{const next=readInventory();next.splice(index,1);writeInventory(next);});chip.append(remove);inventoryList.append(chip);});
 }
 get('inventory-add-item').addEventListener('click',()=>{const id=inventorySelect.value;if(!id)return;const items=readInventory();if(!items.some(x=>(typeof x==='string'?x:String(x?.id||''))===id))items.push(id);writeInventory(items);inventorySelect.value='';});
 inventoryField.addEventListener('input',renderInventoryItems);
 document.querySelectorAll('.js-edit-character').forEach(btn=>btn.addEventListener('click',()=>{try{edit(JSON.parse(btn.dataset.character||'{}'));}catch(e){alert('Unable to load this character record.');console.error(e);}}));
 const close=()=>{if(modal.open)modal.close();};get('character-editor-x').addEventListener('click',close);get('character-editor-cancel').addEventListener('click',close);
 modal.addEventListener('click',e=>{if(e.target===modal)close();});
 form.addEventListener('submit',e=>{
  const hp=Number(get('edit-stat-hp').value),max=Number(get('edit-stat-max-hp').value);
  if(!Number.isFinite(hp)||!Number.isFinite(max)||max<1||hp<0||hp>max){e.preventDefault();alert('Current HP must be between 0 and Maximum HP.');return;}
  for(const id of ['edit-inventory','edit-minion-roster'])try{if(!Array.isArray(JSON.parse(get(id).value||'[]')))throw Error();}catch(_){e.preventDefault();alert((id==='edit-inventory'?'Inventory':'Minion roster')+' must be a valid JSON array.');get(id).focus();return;}
 });
});
</script>
<?php
render_footer();