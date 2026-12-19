<?php
declare(strict_types=1);

/**
 * File: admin/objects.php
 * Admin UI for managing objects/gear and previewing items in 3D.
 */

require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/layout.php';
require_once __DIR__ . '/../includes/objects.php';

$admin = require_login(); // Development phase: keep admin tools available to authenticated testers.
$msg = '';
$err = '';

$objects = swarmlord_load_objects();

function swarmlord_gear_script_path(string $id): string {
    if (!preg_match('/^[a-z0-9][a-z0-9_-]{1,63}$/i', $id)) throw new RuntimeException('Invalid gear ID for Blender script.');
    return SWARMLORD_ROOT . '/data/gear/scripts/' . $id . '.py';
}
function swarmlord_save_gear_script(string $id, string $source): void {
    if (strlen($source) > 200000) throw new RuntimeException('Blender script is too large (maximum 200 KB).');
    $path = swarmlord_gear_script_path($id); $dir = dirname($path);
    if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) throw new RuntimeException('Could not create private Blender script directory.');
    if ($source === '') { if (is_file($path)) @unlink($path); return; }
    $tmp = $path . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (file_put_contents($tmp, $source, LOCK_EX) === false || !@rename($tmp, $path)) { @unlink($tmp); throw new RuntimeException('Could not save custom Blender script.'); }
    @chmod($path, 0600);
}
function swarmlord_valid_generated_glb(string $path): bool {
    if (!is_file($path) || filesize($path) < 256) return false;
    $handle = @fopen($path, 'rb');
    if (!$handle) return false;
    $header = fread($handle, 12);
    fclose($handle);
    if (strlen($header) !== 12 || substr($header, 0, 4) !== 'glTF') return false;
    $meta = unpack('Vversion/Vlength', substr($header, 4, 8));
    return is_array($meta) && (int)$meta['version'] === 2 && (int)$meta['length'] >= 256 && (int)$meta['length'] <= filesize($path);
}


// Idempotent catalog migration: register the bundled iron sword without replacing
// or modifying any existing object records.
$hasIronSword = false;
foreach ($objects as $existingObject) {
    if (($existingObject['id'] ?? '') === 'iron_sword') {
        $hasIronSword = true;
        break;
    }
}
if (!$hasIronSword) {
    $objects[] = [
        'id' => 'iron_sword',
        'name' => 'Iron Sword',
        'slot' => 'weapon',
        'model_key' => 'iron_sword',
        'glb_url' => './assets/models/gear/iron_sword.glb',
        'coat_hex' => '#64748b',
        'accent_hex' => '#cbd5e1',
        'stats' => ['attack' => 8, 'defense' => 1, 'max_hp' => 0, 'speed' => 0, 'swarm_cap' => 0],
    ];
    if (!swarmlord_save_objects($objects)) {
        throw new RuntimeException('Could not register the bundled Iron Sword in the object catalog.');
    }
}

// One-time definition-file backfill for the existing catalog. Existing hand-authored
// definitions are never overwritten by this migration.
$gearDefinitionDir = SWARMLORD_ROOT . '/data/gear';
if (!is_dir($gearDefinitionDir)) {
    @mkdir($gearDefinitionDir, 0775, true);
}
if (is_dir($gearDefinitionDir) && is_writable($gearDefinitionDir)) {
    foreach ($objects as $catalogItem) {
        $gearId = (string)($catalogItem['id'] ?? '');
        if (!preg_match('/^[a-z0-9][a-z0-9_-]{1,63}$/i', $gearId)) continue;
        $gearFile = $gearDefinitionDir . '/' . $gearId . '.json';
        if (is_file($gearFile)) continue;
        $gearDefinition = [
            'schema_version' => 1,
            'id' => $gearId,
            'name' => (string)($catalogItem['name'] ?? $gearId),
            'slot' => (string)($catalogItem['slot'] ?? 'weapon'),
            'model_key' => (string)($catalogItem['model_key'] ?? ''),
            'design' => [
                'description' => (string)($catalogItem['name'] ?? $gearId) . ', a grounded medieval fantasy equipment asset.',
                'style' => 'grounded medieval fantasy',
                'material' => (string)($catalogItem['coat_hex'] ?? '#64748b'),
                'material_type' => (string)($catalogItem['material_type'] ?? 'custom'),
                'material_profile' => (string)($catalogItem['material_profile'] ?? ''),
                'material_roughness' => (float)($catalogItem['material_roughness'] ?? 0.65),
                'material_metalness' => (float)($catalogItem['material_metalness'] ?? 0.0),
                'behaviour' => (string)($catalogItem['behaviour'] ?? 'static'),
                'accent' => (string)($catalogItem['accent_hex'] ?? '#d4a84f'),
                'detail_level' => 'high'
            ],
            'cloth' => $catalogItem['cloth'] ?? [],
            'stats' => $catalogItem['stats'] ?? [],
            'model' => ['format' => 'glb', 'path' => trim((string)($catalogItem['glb_url'] ?? '')) ?: null]
        ];
        $gearDefinition['material_type'] = (string)($catalogItem['material_type'] ?? 'custom');
        $gearDefinition['material_profile'] = (string)($catalogItem['material_profile'] ?? '');
        $gearDefinition['material_roughness'] = (float)($catalogItem['material_roughness'] ?? 0.65);
        $gearDefinition['material_metalness'] = (float)($catalogItem['material_metalness'] ?? 0.0);
        $gearDefinition['behaviour'] = (string)($catalogItem['behaviour'] ?? 'static');
        write_json_atomic($gearFile, $gearDefinition);
    }
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    try {
        swarmlord_require_csrf();
        $action = (string)($_POST['action'] ?? '');

        if ($action === 'save_object') {
            $item = swarmlord_normalize_object([
                'id' => (string)($_POST['id'] ?? ''),
                'name' => (string)($_POST['name'] ?? ''),
                'slot' => (string)($_POST['slot'] ?? 'weapon'),
                'model_key' => (string)($_POST['model_key'] ?? ''),
                'glb_url' => trim((string)($_POST['glb_url'] ?? '')),
                'material_type' => (string)($_POST['material_type'] ?? 'custom'),
                'material_profile' => (string)($_POST['material_profile'] ?? ''),
                'material_roughness' => (float)($_POST['material_roughness'] ?? 0.65),
                'material_metalness' => (float)($_POST['material_metalness'] ?? 0.0),
                'behaviour' => (string)($_POST['behaviour'] ?? 'static'),
                'cloth' => [
                    'enabled' => isset($_POST['cloth_enabled']),
                    'mode' => (string)($_POST['cloth_mode'] ?? 'none'),
                    'preset' => (string)($_POST['cloth_preset'] ?? 'hood'),
                    'stiffness' => (float)($_POST['cloth_stiffness'] ?? 0.72),
                    'damping' => (float)($_POST['cloth_damping'] ?? 0.035),
                    'gravity' => (float)($_POST['cloth_gravity'] ?? 1.0),
                    'movement_response' => (float)($_POST['cloth_movement_response'] ?? 1.0),
                    'pin_ratio' => (float)($_POST['cloth_pin_ratio'] ?? 0.72),
                ],
                'coat_hex' => (string)($_POST['coat_hex'] ?? '#3b5978'),
                'accent_hex' => (string)($_POST['accent_hex'] ?? '#38bdf8'),
                'stats' => [
                    'attack' => (int)($_POST['stat_attack'] ?? 0),
                    'defense' => (int)($_POST['stat_defense'] ?? 0),
                    'max_hp' => (int)($_POST['stat_max_hp'] ?? 0),
                    'speed' => (float)($_POST['stat_speed'] ?? 0.0),
                    'swarm_cap' => (int)($_POST['stat_swarm_cap'] ?? 0),
                ],
            ]);

            if (!preg_match('/^[a-z0-9][a-z0-9_-]{1,63}$/i', $item['id'])) {
                throw new RuntimeException('Object ID must be 2–64 letters, numbers, hyphens or underscores.');
            }

            $found = false;
            foreach ($objects as &$row) {
                if (($row['id'] ?? '') === $item['id']) {
                    $row = $item;
                    $found = true;
                    break;
                }
            }
            unset($row);

            if (!$found) {
                $objects[] = $item;
            }

            if (!swarmlord_save_objects($objects)) {
                throw new RuntimeException('Failed to write objects catalog.');
            }

            $gearDir = SWARMLORD_ROOT . '/data/gear';
            if (!is_dir($gearDir) && !mkdir($gearDir, 0775, true) && !is_dir($gearDir)) {
                throw new RuntimeException('Object saved to catalog, but data/gear could not be created.');
            }
            $customBlenderScript = array_key_exists('blender_script', $_POST) ? (string)$_POST['blender_script'] : (is_file(swarmlord_gear_script_path($item['id'])) ? (string)file_get_contents(swarmlord_gear_script_path($item['id'])) : '');
            swarmlord_save_gear_script($item['id'], $customBlenderScript);
            $gearDefinition = [
                'schema_version' => 1,
                'id' => $item['id'],
                'name' => $item['name'],
                'slot' => $item['slot'],
                'model_key' => $item['model_key'],
                'design' => [
                    'description' => $item['name'] . ', a grounded medieval fantasy ' . $item['slot'] . ' equipment asset.',
                    'style' => 'grounded medieval fantasy',
                    'material' => $item['coat_hex'],
                    'accent' => $item['accent_hex'],
                    'detail_level' => 'high'
                ],
                'material_type' => $item['material_type'],
                'material_profile' => $item['material_profile'],
                'material_roughness' => $item['material_roughness'],
                'material_metalness' => $item['material_metalness'],
                'behaviour' => $item['behaviour'],
                'cloth' => $item['cloth'],
                'stats' => $item['stats'],
                'model' => ['format' => 'glb', 'path' => trim($item['glb_url']) !== '' ? $item['glb_url'] : null]
            ];
            if (!write_json_atomic($gearDir . '/' . $item['id'] . '.json', $gearDefinition)) {
                throw new RuntimeException('Object saved to catalog, but its data/gear JSON could not be written.');
            }

            $msg = "Saved object {$item['name']} ({$item['id']}).";
            if (function_exists('append_audit_log')) {
                append_audit_log($admin['username'] ?? 'admin', 'ADMIN_SAVE_OBJ', "{$item['id']} [{$item['slot']}]");
            }
        } elseif ($action === 'generate_object') {
            $generateId = trim((string)($_POST['id'] ?? ''));
            if ($generateId === '' || !preg_match('/^[a-z0-9][a-z0-9_-]{1,63}$/i', $generateId)) {
                throw new RuntimeException('Invalid gear ID. Use 2–64 letters, numbers, hyphens or underscores.');
            }
            $targetIndex = null;
            foreach ($objects as $index => $row) {
                if (($row['id'] ?? '') === $generateId) { $targetIndex = $index; break; }
            }
            if ($targetIndex === null) throw new RuntimeException('Save this object to the catalog before generating its model.');
            $item = swarmlord_normalize_object($objects[$targetIndex]);
            if (!function_exists('proc_open')) throw new RuntimeException('PHP proc_open is disabled; Blender cannot be launched by the web server.');
            $safeId = $item['id']; $gearDir = SWARMLORD_ROOT . '/data/gear'; $modelDir = SWARMLORD_ROOT . '/public/assets/models/gear';
            if (!is_dir($gearDir) && !mkdir($gearDir,0775,true) && !is_dir($gearDir)) throw new RuntimeException('Could not create data/gear.');
            if (!is_dir($modelDir) && !mkdir($modelDir,0775,true) && !is_dir($modelDir)) throw new RuntimeException('Could not create public/assets/models/gear.');
            $definition = ['schema_version'=>1,'id'=>$safeId,'name'=>$item['name'],'slot'=>$item['slot'],'model_key'=>$item['model_key'],
                'design'=>['description'=>$item['name'].', a grounded medieval fantasy '.$item['slot'].' equipment asset.','style'=>'grounded medieval fantasy','material'=>$item['coat_hex'],'accent'=>$item['accent_hex'],'detail_level'=>'high'],
                'material_type'=>$item['material_type'],'material_profile'=>$item['material_profile'],'material_roughness'=>$item['material_roughness'],'material_metalness'=>$item['material_metalness'],'behaviour'=>$item['behaviour'],'cloth'=>$item['cloth'],
                'model'=>['format'=>'glb','path'=>'/assets/models/gear/'.$safeId.'.glb']];
            $definitionPath=$gearDir.'/'.$safeId.'.json';
            if(!write_json_atomic($definitionPath,$definition))throw new RuntimeException('Could not save gear definition JSON.');
            $outputPath=$modelDir.'/'.$safeId.'.glb'; $tempOutput=$modelDir.'/.'.$safeId.'.'.bin2hex(random_bytes(5)).'.tmp.glb';
            $blender=trim((string)(getenv('SWARMLORD_BLENDER_BIN')?:'blender'));
            $customSource=array_key_exists('blender_script',$_POST)?(string)$_POST['blender_script']:(is_file(swarmlord_gear_script_path($safeId))?(string)file_get_contents(swarmlord_gear_script_path($safeId)):'');
            swarmlord_save_gear_script($safeId,$customSource);
            $customOk=false; $customError='';
            if(trim($customSource)!==''){
                $customPath=swarmlord_gear_script_path($safeId); $log=$gearDir.'/.'.$safeId.'.custom.log';
                $oldOut=getenv('SWARLORD_GEAR_OUTPUT'); $oldDef=getenv('SWARLORD_GEAR_DEFINITION');
                putenv('SWARLORD_GEAR_OUTPUT='.$tempOutput); putenv('SWARLORD_GEAR_DEFINITION='.$definitionPath);
                $cmd=escapeshellarg($blender).' --background --factory-startup --python '.escapeshellarg($customPath).' > '.escapeshellarg($log).' 2>&1';
                $proc=proc_open($cmd,[0=>['file',PHP_OS_FAMILY==='Windows'?'NUL':'/dev/null','r']],$pipes,SWARMLORD_ROOT);
                $code=is_resource($proc)?proc_close($proc):-1;
                $oldOut===false?putenv('SWARLORD_GEAR_OUTPUT'):putenv('SWARLORD_GEAR_OUTPUT='.$oldOut);
                $oldDef===false?putenv('SWARLORD_GEAR_DEFINITION'):putenv('SWARLORD_GEAR_DEFINITION='.$oldDef);
                $logText=is_file($log)?(string)file_get_contents($log):''; @unlink($log);
                $customOk=$code===0&&swarmlord_valid_generated_glb($tempOutput);
                if(!$customOk){$customError='Custom Blender script failed (exit '.$code.'); built-in generator fallback used. '.substr(trim($logText),-1200);@unlink($tempOutput);}
            }
            if(!$customOk){
                $fallback=$modelDir.'/.'.$safeId.'.'.bin2hex(random_bytes(5)).'.fallback.glb';
                $builtIn=SWARMLORD_ROOT.'/tools/blender/generate_gear.py';
                if(!is_file($builtIn))throw new RuntimeException('Built-in Blender generator script is missing.');
                $cmd=escapeshellarg($blender).' --background --factory-startup --python '.escapeshellarg($builtIn).' -- --definition '.escapeshellarg($definitionPath).' --output '.escapeshellarg($fallback);
                $log=$gearDir.'/.'.$safeId.'.fallback.log';$cmd.=' > '.escapeshellarg($log).' 2>&1';
                $proc=proc_open($cmd,[0=>['file',PHP_OS_FAMILY==='Windows'?'NUL':'/dev/null','r']],$pipes,SWARMLORD_ROOT);
                $code=is_resource($proc)?proc_close($proc):-1;$logText=is_file($log)?(string)file_get_contents($log):'';@unlink($log);
                if($code!==0||!swarmlord_valid_generated_glb($fallback)){@unlink($fallback);throw new RuntimeException(trim($customError.' Built-in fallback also failed (exit '.$code.'). '.substr(trim($logText),-1500)));}
                if(!@rename($fallback,$tempOutput)){@unlink($fallback);throw new RuntimeException('Could not stage fallback GLB.');}
            }
            if(!@rename($tempOutput,$outputPath)){@unlink($tempOutput);throw new RuntimeException('Generated GLB could not replace the existing model.');}
            $objects[$targetIndex]['glb_url'] = './assets/models/gear/' . $safeId . '.glb';
            if (!swarmlord_save_objects($objects)) throw new RuntimeException('Model generated, but catalog update failed. GLB is at public/assets/models/gear/' . $safeId . '.glb');
            $msg = $customOk ? 'Generated ' . $item['name'] . ' using its custom Blender script and saved ' . $safeId . '.glb.' : 'Generated ' . $item['name'] . ' using the built-in generator and saved ' . $safeId . '.glb.' . ($customError !== '' ? ' Custom script failed; fallback was used.' : '');
            if (function_exists('append_audit_log')) append_audit_log($admin['username'] ?? 'admin', 'ADMIN_GENERATE_GEAR', $safeId);
        } elseif ($action === 'delete_object') {
            $delId = (string)($_POST['id'] ?? '');
            $objects = array_values(array_filter(
                $objects,
                static fn(array $row): bool => ($row['id'] ?? '') !== $delId
            ));

            if (!swarmlord_save_objects($objects)) {
                throw new RuntimeException('Failed to write objects catalog after delete.');
            }

            $msg = "Deleted object {$delId}.";
            if (function_exists('append_audit_log')) {
                append_audit_log($admin['username'] ?? 'admin', 'ADMIN_DEL_OBJ', "Deleted {$delId}");
            }
        } elseif ($action === 'reset_objects') {
            $objects = array_map('swarmlord_normalize_object', swarmlord_default_objects_admin());
            if (!swarmlord_save_objects($objects)) {
                throw new RuntimeException('Failed to reset objects catalog.');
            }

            $msg = 'Reset object catalog to defaults.';
            if (function_exists('append_audit_log')) {
                append_audit_log($admin['username'] ?? 'admin', 'ADMIN_RESET_OBJ', 'Reset objects catalog');
            }
        }
    } catch (Throwable $e) {
        $err = $e->getMessage();
    }
}

$editId = (string)($_GET['edit'] ?? '');
$editItem = null;
foreach ($objects as $row) {
    if (($row['id'] ?? '') === $editId) {
        $editItem = $row;
        break;
    }
}

$formItem = $editItem ?? [
    'id' => '',
    'name' => '',
    'slot' => 'weapon',
    'model_key' => 'staff_wood',
    'glb_url' => '',
    'material_type' => 'custom',
    'material_profile' => '',
    'material_roughness' => 0.65,
    'material_metalness' => 0.0,
    'behaviour' => 'static',
    'cloth' => ['enabled' => false, 'mode' => 'none', 'preset' => 'hood', 'stiffness' => 0.72, 'damping' => 0.035, 'gravity' => 1.0, 'movement_response' => 1.0, 'pin_ratio' => 0.72],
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

$formBlenderScript = '';
if ($editItem) { $p = swarmlord_gear_script_path((string)$editItem['id']); if (is_file($p)) $formBlenderScript = (string)file_get_contents($p); }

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
    'iron_sword' => 'Weapon: Iron Sword (GLB)',
];

render_header('Objects & Gear — Admin', 'admin', '../public/', ['assets/css/admin-objects.css']);
?>


<div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
  <div>
    <h1 class="h3 mb-1">Objects &amp; Gear Catalog</h1>
    <div class="text-secondary small">Manage equippable gear, model presets, colors, and stat modifiers.</div>
  </div>
  <div class="d-flex gap-2">
    <a class="btn btn-sm btn-primary" href="objects.php?new=1">+ Add Object</a>
    <a class="btn btn-sm btn-outline-secondary" href="index.php">Admin Home</a>
    <a class="btn btn-sm btn-outline-warning" href="minions.php">Minions</a>
    <form method="post" class="d-inline">
      <?= swarmlord_csrf_field() ?>
      <input type="hidden" name="action" value="reset_objects">
      <button type="submit" class="btn btn-sm btn-outline-warning">Reset Defaults</button>
    </form>
  </div>
</div>

<?php if ($msg !== ''): ?>
  <div class="alert alert-success"><?= htmlspecialchars($msg, ENT_QUOTES, 'UTF-8') ?></div>
<?php endif; ?>
<?php if ($err !== ''): ?>
  <div class="alert alert-danger"><?= htmlspecialchars($err, ENT_QUOTES, 'UTF-8') ?></div>
<?php endif; ?>

<div class="row g-3">
  <div class="col-lg-5">
    <div class="card bg-dark border-secondary mb-3">
      <div class="card-header d-flex justify-content-between align-items-center">
        <span id="obj-preview-title"><?= htmlspecialchars((string)($formItem['name'] ?: 'Object Preview'), ENT_QUOTES, 'UTF-8') ?></span>
        <span id="obj-preview-badge" class="badge bg-info text-dark"><?= htmlspecialchars((string)($formItem['slot'] ?: 'weapon'), ENT_QUOTES, 'UTF-8') ?></span>
      </div>
      <div class="card-body">
        <canvas id="admin-object-preview-canvas"></canvas>
        <div id="obj-preview-source" class="small text-secondary mt-2">Ready</div>
      </div>
    </div>

    <div class="card bg-dark border-secondary">
      <div class="card-header"><?= $editItem ? 'Edit Object' : 'Create / Save Object' ?></div>
      <div class="card-body">
        <form method="post" id="object-editor-form">
          <?= swarmlord_csrf_field() ?>
          <input type="hidden" name="action" value="save_object">

          <div class="mb-2">
            <label class="form-label small" for="obj_id">ID (slug)</label>
            <input type="text" class="form-control form-control-sm" id="obj_id" name="id"
              value="<?= htmlspecialchars((string)$formItem['id'], ENT_QUOTES, 'UTF-8') ?>"
              placeholder="e.g. blade_obsidian">
          </div>

          <div class="mb-2">
            <label class="form-label small" for="obj_name">Display Name</label>
            <input type="text" class="form-control form-control-sm" id="obj_name" name="name"
              value="<?= htmlspecialchars((string)$formItem['name'], ENT_QUOTES, 'UTF-8') ?>"
              placeholder="e.g. Obsidian Blade">
          </div>

          <div class="row g-2 mb-2">
            <div class="col-6">
              <label class="form-label small" for="obj_slot">Slot</label>
              <select class="form-select form-select-sm" id="obj_slot" name="slot">
                <?php foreach (['head', 'torso', 'legs', 'weapon'] as $slotOpt): ?>
                  <option value="<?= $slotOpt ?>" <?= (($formItem['slot'] ?? 'weapon') === $slotOpt) ? 'selected' : '' ?>>
                    <?= ucfirst($slotOpt) ?>
                  </option>
                <?php endforeach; ?>
              </select>
            </div>
            <div class="col-6">
              <label class="form-label small" for="obj_model">Model Key</label>
              <select class="form-select form-select-sm" id="obj_model" name="model_key">
                <?php foreach ($modelPresets as $mKey => $mLabel): ?>
                  <option value="<?= htmlspecialchars($mKey, ENT_QUOTES, 'UTF-8') ?>"
                    <?= (($formItem['model_key'] ?? '') === $mKey) ? 'selected' : '' ?>>
                    <?= htmlspecialchars($mLabel, ENT_QUOTES, 'UTF-8') ?>
                  </option>
                <?php endforeach; ?>
              </select>
            </div>
          </div>

          <div class="mb-2">
            <label class="form-label small" for="obj_glb_url">Optional GLB URL</label>
            <input type="text" class="form-control form-control-sm" id="obj_glb_url" name="glb_url"
              value="<?= htmlspecialchars((string)($formItem['glb_url'] ?? ''), ENT_QUOTES, 'UTF-8') ?>"
              placeholder="assets/models/example.glb">
          </div>

          <div class="card bg-black bg-opacity-25 border-secondary mb-3">
            <div class="card-header py-2 small fw-semibold">Material &amp; Behaviour</div>
            <div class="card-body py-2">
              <div class="row g-2">
                <div class="col-6">
                  <label class="form-label small" for="material_type">Material Type</label>
                  <select class="form-select form-select-sm" id="material_type" name="material_type">
                    <?php foreach (['cloth'=>'Cloth','leather'=>'Leather','metal'=>'Metal','wood'=>'Wood','bone'=>'Bone','stone'=>'Stone','hide'=>'Hide / Fur','custom'=>'Custom'] as $v=>$label): ?>
                      <option value="<?= $v ?>" <?= (($formItem['material_type'] ?? 'custom') === $v) ? 'selected' : '' ?>><?= $label ?></option>
                    <?php endforeach; ?>
                  </select>
                </div>
                <div class="col-6">
                  <label class="form-label small" for="material_profile">Material Profile</label>
                  <input class="form-control form-control-sm" id="material_profile" name="material_profile" maxlength="64"
                    value="<?= htmlspecialchars((string)($formItem['material_profile'] ?? ''), ENT_QUOTES, 'UTF-8') ?>" placeholder="e.g. Worn Iron">
                </div>
                <div class="col-6">
                  <label class="form-label small" for="material_roughness">Roughness (0–1)</label>
                  <input class="form-control form-control-sm" type="number" min="0" max="1" step="0.01" id="material_roughness" name="material_roughness"
                    value="<?= htmlspecialchars((string)($formItem['material_roughness'] ?? 0.65), ENT_QUOTES, 'UTF-8') ?>">
                </div>
                <div class="col-6">
                  <label class="form-label small" for="material_metalness">Metalness (0–1)</label>
                  <input class="form-control form-control-sm" type="number" min="0" max="1" step="0.01" id="material_metalness" name="material_metalness"
                    value="<?= htmlspecialchars((string)($formItem['material_metalness'] ?? 0), ENT_QUOTES, 'UTF-8') ?>">
                </div>
                <div class="col-12">
                  <label class="form-label small" for="behaviour">Runtime Behaviour</label>
                  <select class="form-select form-select-sm" id="behaviour" name="behaviour">
                    <?php foreach (['static'=>'Static (no simulation)','secondary_motion'=>'Secondary motion','cloth_simulation'=>'Cloth simulation'] as $v=>$label): ?>
                      <option value="<?= $v ?>" <?= (($formItem['behaviour'] ?? 'static') === $v) ? 'selected' : '' ?>><?= $label ?></option>
                    <?php endforeach; ?>
                  </select>
                </div>
              </div>
              <div class="small text-secondary mt-2">Material controls PBR surface response. Behaviour independently controls runtime motion; simulation tuning applies only when enabled.</div>
            </div>
          </div>

          <div class="card bg-black bg-opacity-25 border-secondary mb-3">
            <div class="card-header py-2 small fw-semibold">Cloth Simulation Tuning</div>
            <div class="card-body py-2">
              <input type="hidden" name="cloth_enabled" value="1">
              <div class="row g-2">
                <input type="hidden" name="cloth_mode" value="<?= htmlspecialchars((string)($formItem['cloth']['mode'] ?? 'none'), ENT_QUOTES, 'UTF-8') ?>">
                <div class="col-6"><label class="form-label small" for="cloth_preset">Garment preset</label>
                  <select class="form-select form-select-sm" id="cloth_preset" name="cloth_preset">
                    <?php foreach (['hood'=>'Hood / cowl','cape'=>'Cape','robe'=>'Robe','tunic'=>'Tunic','custom'=>'Custom mesh'] as $v=>$label): ?>
                      <option value="<?= $v ?>" <?= (($formItem['cloth']['preset'] ?? 'hood') === $v) ? 'selected' : '' ?>><?= $label ?></option>
                    <?php endforeach; ?>
                  </select>
                </div>
                <?php foreach (['stiffness'=>'Stiffness','damping'=>'Damping','gravity'=>'Gravity','movement_response'=>'Movement response','pin_ratio'=>'Pinned vertex ratio'] as $field=>$label): ?>
                  <div class="col-6"><label class="form-label small" for="cloth_<?= $field ?>"><?= $label ?></label>
                    <input class="form-control form-control-sm" type="number" step="0.01" id="cloth_<?= $field ?>" name="cloth_<?= $field ?>" value="<?= htmlspecialchars((string)($formItem['cloth'][$field] ?? ['stiffness'=>0.72,'damping'=>0.035,'gravity'=>1.0,'movement_response'=>1.0,'pin_ratio'=>0.72][$field]), ENT_QUOTES, 'UTF-8') ?>">
                  </div>
                <?php endforeach; ?>
              </div>
              <div class="small text-secondary mt-2">Physics mode needs a reasonably subdivided mesh. Pin ratio controls how much of the upper garment stays attached.</div>
            </div>
          </div>

          <div class="row g-2 mb-3">
            <div class="col-6">
              <label class="form-label small" for="obj_coat">Coat Color</label>
              <input type="color" class="form-control form-control-color w-100" id="obj_coat" name="coat_hex"
                value="<?= htmlspecialchars((string)($formItem['coat_hex'] ?? '#3b5978'), ENT_QUOTES, 'UTF-8') ?>">
            </div>
            <div class="col-6">
              <label class="form-label small" for="obj_accent">Accent Color</label>
              <input type="color" class="form-control form-control-color w-100" id="obj_accent" name="accent_hex"
                value="<?= htmlspecialchars((string)($formItem['accent_hex'] ?? '#38bdf8'), ENT_QUOTES, 'UTF-8') ?>">
            </div>
          </div>

          <div class="row g-2 mb-3">
            <div class="col-4">
              <label class="form-label small" for="stat_attack">ATK</label>
              <input type="number" class="form-control form-control-sm" id="stat_attack" name="stat_attack"
                value="<?= (int)($formItem['stats']['attack'] ?? 0) ?>">
            </div>
            <div class="col-4">
              <label class="form-label small" for="stat_defense">DEF</label>
              <input type="number" class="form-control form-control-sm" id="stat_defense" name="stat_defense"
                value="<?= (int)($formItem['stats']['defense'] ?? 0) ?>">
            </div>
            <div class="col-4">
              <label class="form-label small" for="stat_max_hp">HP</label>
              <input type="number" class="form-control form-control-sm" id="stat_max_hp" name="stat_max_hp"
                value="<?= (int)($formItem['stats']['max_hp'] ?? 0) ?>">
            </div>
            <div class="col-6">
              <label class="form-label small" for="stat_speed">Speed</label>
              <input type="number" step="0.05" class="form-control form-control-sm" id="stat_speed" name="stat_speed"
                value="<?= htmlspecialchars((string)($formItem['stats']['speed'] ?? 0.0), ENT_QUOTES, 'UTF-8') ?>">
            </div>
            <div class="col-6">
              <label class="form-label small" for="stat_swarm_cap">Swarm Cap</label>
              <input type="number" class="form-control form-control-sm" id="stat_swarm_cap" name="stat_swarm_cap"
                value="<?= (int)($formItem['stats']['swarm_cap'] ?? 0) ?>">
            </div>
          </div>

          <div class="card bg-black bg-opacity-25 border-secondary mb-3">
            <div class="card-header py-2 small fw-semibold">Custom Blender Python Script</div>
            <div class="card-body py-2">
              <textarea class="form-control font-monospace small" id="blender_script" name="blender_script" rows="16" maxlength="200000" spellcheck="false" placeholder="# Paste a Blender Python script here. Export your model to:&#10;# os.environ['SWARMLORD_GEAR_OUTPUT']"><?= htmlspecialchars($formBlenderScript, ENT_QUOTES, 'UTF-8') ?></textarea>
              <div class="form-text">Regeneration runs this script first. Export a GLB to <code>os.environ['SWARMLORD_GEAR_OUTPUT']</code>. The object definition path is in <code>os.environ['SWARMLORD_GEAR_DEFINITION']</code>. If the script errors or fails to export a valid GLB, the built-in generator runs automatically. Saved privately per object.</div>
              <div class="alert alert-warning small mt-2 mb-0">Blender scripts are executable Python and run with the web server account's permissions. Only use scripts you trust.</div>
            </div>
          </div>
          <div class="d-flex gap-2">
            <button type="submit" name="action" value="save_object" class="btn btn-primary btn-sm flex-fill"><?= $editItem ? 'Save Changes' : 'Add Object' ?></button>
            <?php if ($editItem): ?><button type="submit" name="action" value="generate_object" class="btn btn-success btn-sm flex-fill" onclick="return confirm('Run the custom Blender script first, then built-in fallback if it fails?');">Regenerate Object</button><?php endif; ?>
          </div>
        </form>
      </div>
    </div>
  </div>

  <div class="col-lg-7">
    <div class="card bg-dark border-secondary">
      <div class="card-header">Catalog (<?= count($objects) ?>)</div>
      <div class="table-responsive">
        <table class="table table-dark table-hover table-sm align-middle mb-0">
          <thead>
            <tr>
              <th>Item</th>
              <th>Slot</th>
              <th>Model</th>
              <th>Colors</th>
              <th class="text-end">Actions</th>
            </tr>
          </thead>
          <tbody>
            <?php foreach ($objects as $row): ?>
              <?php
                $rowId = (string)($row['id'] ?? '');
                $rowJson = json_encode($row, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP | JSON_HEX_QUOT);
              ?>
              <tr class="object-row <?= ($rowId === $editId) ? 'is-selected' : '' ?>" data-obj="<?= htmlspecialchars((string)$rowJson, ENT_QUOTES, 'UTF-8') ?>">
                <td>
                  <div class="fw-semibold"><?= htmlspecialchars((string)($row['name'] ?? $rowId), ENT_QUOTES, 'UTF-8') ?></div>
                  <div class="small text-secondary"><?= htmlspecialchars($rowId, ENT_QUOTES, 'UTF-8') ?></div>
                </td>
                <td><span class="badge bg-secondary"><?= htmlspecialchars((string)($row['slot'] ?? 'weapon'), ENT_QUOTES, 'UTF-8') ?></span></td>
                <td class="small"><?= htmlspecialchars((string)($row['model_key'] ?? ''), ENT_QUOTES, 'UTF-8') ?></td>
                <td class="small">
                  <span class="swatch-dot" style="background:<?= htmlspecialchars((string)($row['coat_hex'] ?? '#3b5978'), ENT_QUOTES, 'UTF-8') ?>"></span>
                  <span class="swatch-dot" style="background:<?= htmlspecialchars((string)($row['accent_hex'] ?? '#38bdf8'), ENT_QUOTES, 'UTF-8') ?>"></span>
                </td>
                <td class="text-end">
                  <a class="btn btn-outline-info btn-sm" href="?edit=<?= urlencode($rowId) ?>">Edit</a>
                  <?php if (in_array((string)($row['slot'] ?? ''), ['head','torso','legs','weapon'], true)): ?>
                    <a class="btn btn-outline-success btn-sm" href="?edit=<?= urlencode($rowId) ?>#blender_script">Edit / Generate</a>
                  <?php endif; ?>
                  <form method="post" class="d-inline">
                    <?= swarmlord_csrf_field() ?>
                    <input type="hidden" name="action" value="delete_object">
                    <input type="hidden" name="id" value="<?= htmlspecialchars($rowId, ENT_QUOTES, 'UTF-8') ?>">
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

<!-- File: admin/objects.php (3D Object Preview Module) -->
<script type="module">
  import * as THREE from 'three';
  import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
  import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
  import { createProceduralGearFallback } from '../public/assets/js/gearBuilder.js?v=cloth-hood-glb-2';

  const canvasId = 'admin-object-preview-canvas';
  const titleEl = document.getElementById('obj-preview-title');
  const badgeEl = document.getElementById('obj-preview-badge');
  const sourceEl = document.getElementById('obj-preview-source');
  const gltfLoader = new GLTFLoader();
  let previewRequest = 0;

  function createPreview(canvasElement) {
    try {
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0f172a);

      const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 100);
      camera.position.set(0, 0.4, 1.6);

      const renderer = new THREE.WebGLRenderer({ canvas: canvasElement, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

      const controls = new OrbitControls(camera, canvasElement);
      controls.enableDamping = true;

      scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 1.3));

      const dirLight = new THREE.DirectionalLight(0xfff1d6, 1.5);
      dirLight.position.set(2, 4, 3);
      scene.add(dirLight);

      scene.add(new THREE.GridHelper(2.4, 12, 0x334155, 0x1e293b));

      const group = new THREE.Group();
      scene.add(group);
      let current = null;

      const resize = () => {
        try {
          const rect = canvasElement.getBoundingClientRect();
          const w = Math.max(1, Math.floor(rect.width));
          const h = Math.max(1, Math.floor(rect.height));
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h, false);
        } catch (err) {
          console.error('Preview resize failed:', err);
        }
      };
      window.addEventListener('resize', resize);
      resize();

      const animate = () => {
        try {
          requestAnimationFrame(animate);
          group.rotation.y += 0.008;
          controls.update();
          renderer.render(scene, camera);
        } catch (err) {
          console.error('Preview animation loop failed:', err);
        }
      };
      animate();

      return {
        async updatePreview(item = {}) {
          const requestId = ++previewRequest;
          try {
            if (current) {
              group.remove(current);
              current = null;
            }

            const slot = String(item.slot || 'weapon');
            const glbPath = String(item.glb_url || '').trim();
            if (glbPath) {
              try {
                // Catalog values may be public-relative paths, asset-relative paths,
                // or a bare generated filename. Bare filenames are gear models.
                const rawPath = glbPath.replace(/\\/g, '/').replace(/^\.\//, '');
                let resolvedPath;
                if (/^(https?:|blob:|data:)/i.test(rawPath) || rawPath.startsWith('/')) {
                  resolvedPath = rawPath;
                } else if (rawPath.startsWith('../public/')) {
                  resolvedPath = rawPath;
                } else if (rawPath.startsWith('public/')) {
                  resolvedPath = '../' + rawPath;
                } else if (rawPath.startsWith('assets/')) {
                  resolvedPath = '../public/' + rawPath;
                } else if (rawPath.includes('/')) {
                  resolvedPath = '../public/' + rawPath;
                } else {
                  resolvedPath = '../public/assets/models/gear/' + encodeURIComponent(rawPath);
                }
                const gltf = await gltfLoader.loadAsync(resolvedPath);
                if (requestId !== previewRequest) return;
                const model = gltf.scene;
                const box = new THREE.Box3().setFromObject(model);
                const size = box.getSize(new THREE.Vector3());
                const center = box.getCenter(new THREE.Vector3());
                model.position.sub(center);
                const largest = Math.max(size.x, size.y, size.z) || 1;
                model.scale.setScalar(0.95 / largest);
                const pbrDefaults = { cloth:[0.88,0], leather:[0.78,0], metal:[0.32,0.85], wood:[0.82,0], bone:[0.58,0], stone:[0.92,0], hide:[0.9,0], custom:[0.65,0] };
                const pbr = pbrDefaults[item.material_type] || pbrDefaults.custom;
                const roughness = Number.isFinite(Number(item.material_roughness)) ? Number(item.material_roughness) : pbr[0];
                const metalness = Number.isFinite(Number(item.material_metalness)) ? Number(item.material_metalness) : pbr[1];
                model.traverse((node) => {
                  if (!node.isMesh) return;
                  node.castShadow = true;
                  node.receiveShadow = true;
                  const applyPbr = (source) => {
                    const material = source.clone();
                    if ('roughness' in material) material.roughness = roughness;
                    if ('metalness' in material) material.metalness = metalness;
                    material.needsUpdate = true;
                    return material;
                  };
                  node.material = Array.isArray(node.material) ? node.material.map(applyPbr) : applyPbr(node.material);
                });
                current = model;
                group.add(current);
                if (sourceEl) sourceEl.textContent = `Loaded GLB: ${glbPath}`;
                return;
              } catch (glbError) {
                console.warn('[Swarmlord admin preview] GLB failed; showing procedural fallback.', glbPath, glbError);
                if (requestId !== previewRequest) return;
              }
            }

            // Use the exact procedural model builder used by the live avatar.
            // This keeps the admin preview honest while tuning each catalog item.
            const mesh = createProceduralGearFallback(
              slot,
              String(item.model_key || ''),
              item.coat_hex || '#3b5978',
              item.accent_hex || '#38bdf8'
            );

            current = mesh;
            group.add(current);

            if (sourceEl) {
              sourceEl.textContent = `Procedural model: ${item.model_key || slot}${glbPath ? ` · GLB failed: ${glbPath}` : ''}`;
            }
          } catch (err) {
            console.error('updatePreview failed:', err);
          }
        },
      };
    } catch (err) {
      console.error('createPreview failed:', err);
      return {
        updatePreview() {},
      };
    }
  }

  let previewApi = { updatePreview() {} };
  try {
    const canvas = document.getElementById(canvasId);
    if (canvas) {
      previewApi = createPreview(canvas);
    }
  } catch (err) {
    console.error('Preview initialization failed:', err);
  }

  const form = document.getElementById('object-editor-form');
  const materialType = document.getElementById('material_type');
  const roughnessInput = document.getElementById('material_roughness');
  const metalnessInput = document.getElementById('material_metalness');
  const materialDefaults = { cloth:[0.88,0], leather:[0.78,0], metal:[0.32,0.85], wood:[0.82,0], bone:[0.58,0], stone:[0.92,0], hide:[0.9,0], custom:[0.65,0] };
  let materialValuesTouched = false;
  [roughnessInput, metalnessInput].forEach((input) => input?.addEventListener('input', () => { materialValuesTouched = true; }));
  materialType?.addEventListener('change', () => {
    if (materialValuesTouched) return;
    const defaults = materialDefaults[materialType.value] || materialDefaults.custom;
    if (roughnessInput) roughnessInput.value = defaults[0];
    if (metalnessInput) metalnessInput.value = defaults[1];
    syncUi(readFormItem());
  });
  const readFormItem = () => {
    try {
      return {
        id: document.getElementById('obj_id')?.value || '',
        name: document.getElementById('obj_name')?.value || 'Object Preview',
        slot: document.getElementById('obj_slot')?.value || 'weapon',
        model_key: document.getElementById('obj_model')?.value || '',
        glb_url: document.getElementById('obj_glb_url')?.value || '',
        material_type: document.getElementById('material_type')?.value || 'custom',
        material_roughness: Number(document.getElementById('material_roughness')?.value ?? 0.65),
        material_metalness: Number(document.getElementById('material_metalness')?.value ?? 0),
        behaviour: document.getElementById('behaviour')?.value || 'static',
        coat_hex: document.getElementById('obj_coat')?.value || '#3b5978',
        accent_hex: document.getElementById('obj_accent')?.value || '#38bdf8',
      };
    } catch (err) {
      console.error('readFormItem failed:', err);
      return {
        id: '',
        name: 'Object Preview',
        slot: 'weapon',
        model_key: '',
        glb_url: '',
        material_type: 'custom',
        material_roughness: 0.65,
        material_metalness: 0,
        behaviour: 'static',
        coat_hex: '#3b5978',
        accent_hex: '#38bdf8',
      };
    }
  };

  const applyItemToForm = (item) => {
    try {
      const fields = {
        obj_id: item.id || '',
        obj_name: item.name || '',
        obj_slot: item.slot || 'weapon',
        obj_model: item.model_key || '',
        obj_glb_url: item.glb_url || '',
        material_type: item.material_type || 'custom',
        material_profile: item.material_profile || '',
        material_roughness: item.material_roughness ?? 0.65,
        material_metalness: item.material_metalness ?? 0,
        behaviour: item.behaviour || 'static',
        obj_coat: item.coat_hex || '#3b5978',
        obj_accent: item.accent_hex || '#38bdf8',
      };
      for (const [id, val] of Object.entries(fields)) {
        const el = document.getElementById(id);
        if (el) el.value = val;
      }
    } catch (err) {
      console.error('applyItemToForm failed:', err);
    }
  };

  const syncUi = (item) => {
    try {
      if (titleEl) titleEl.textContent = item.name || 'Object Preview';
      if (badgeEl) badgeEl.textContent = item.slot || 'weapon';
      previewApi.updatePreview(item);
    } catch (err) {
      console.error('syncUi failed:', err);
    }
  };

  form?.addEventListener('input', () => {
    try {
      syncUi(readFormItem());
    } catch (err) {
      console.error('Form input handler failed:', err);
    }
  });

  form?.addEventListener('change', () => {
    try {
      syncUi(readFormItem());
    } catch (err) {
      console.error('Form change handler failed:', err);
    }
  });

  document.querySelectorAll('.object-row').forEach((row) => {
    row.addEventListener('click', (event) => {
      try {
        if (event.target.closest('a, button, form')) return;
        const item = JSON.parse(row.dataset.obj || '{}');
        document.querySelectorAll('.object-row').forEach((r) => r.classList.remove('is-selected'));
        row.classList.add('is-selected');
        applyItemToForm(item);
        syncUi(item);
      } catch (err) {
        console.error('Object row click handler failed:', err);
      }
    });
  });

  try {
    syncUi(readFormItem());
  } catch (err) {
    console.error('Initial preview sync failed:', err);
  }
</script>

<?php render_footer('../public/'); ?>