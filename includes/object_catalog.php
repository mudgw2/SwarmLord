<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/config.php';

if (!defined('SWARMLORD_OBJECTS_FILE')) {
    define('SWARMLORD_OBJECTS_FILE', SWARMLORD_DATA_DIR . '/objects.json');
}

function swarmlord_clean_gear_glb_url(string $rawUrl): string
{
    $clean = trim(str_replace('\\', '/', $rawUrl));
    if ($clean === '' || preg_match('#^(?:https?:)?//#i', $clean)) return '';
    $path = preg_replace('#^(?:\./|\.\./|/)+#', '', $clean) ?? '';
    $path = preg_replace('#^public/#i', '', $path) ?? '';
    if (str_starts_with($path, 'assets/models/gear/')) $path = substr($path, strlen('assets/models/gear/'));
    $parts = array_values(array_filter(explode('/', $path), static fn($v) => $v !== '' && $v !== '.' && $v !== '..'));
    $rel = implode('/', $parts);
    return ($rel !== '' && preg_match('/\.(glb|gltf)$/i', $rel)) ? './assets/models/gear/' . $rel : '';
}

function swarmlord_scan_gear_glb_files(string $projectRoot): array
{
    $dir = rtrim($projectRoot, '/\\') . '/public/assets/models/gear';
    if (!is_dir($dir)) return [];
    $found = [];
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
    foreach ($it as $file) {
        if (!$file->isFile() || !in_array(strtolower($file->getExtension()), ['glb','gltf'], true)) continue;
        $rel = substr(str_replace('\\', '/', $file->getPathname()), strlen(str_replace('\\', '/', $dir)) + 1);
        if ($rel === '' || str_contains($rel, '..')) continue;
        $found[$rel] = ['rel'=>$rel, 'url'=>'./assets/models/gear/'.$rel, 'label'=>$rel];
    }
    ksort($found, SORT_NATURAL | SORT_FLAG_CASE);
    return array_values($found);
}

function swarmlord_default_objects_admin(): array
{
    return [
        ['id'=>'hood_cloth','name'=>'Cloth Hood','slot'=>'head','model_key'=>'hood_cloth','material_type'=>'cloth','coat_hex'=>'#3b5978','accent_hex'=>'#38bdf8','stats'=>['attack'=>0,'defense'=>2,'max_hp'=>5,'speed'=>0.1,'swarm_cap'=>0]],
        ['id'=>'helm_iron','name'=>'Iron Helm','slot'=>'head','model_key'=>'helm_iron','material_type'=>'metal','coat_hex'=>'#64748b','accent_hex'=>'#eab308','stats'=>['attack'=>1,'defense'=>6,'max_hp'=>15,'speed'=>-0.2,'swarm_cap'=>0]],
        ['id'=>'tunic_cloth','name'=>'Cloth Tunic','slot'=>'torso','model_key'=>'tunic_cloth','material_type'=>'cloth','coat_hex'=>'#3b5978','accent_hex'=>'#38bdf8','stats'=>['attack'=>0,'defense'=>4,'max_hp'=>10,'speed'=>0.1,'swarm_cap'=>0]],
        ['id'=>'plate_carapace','name'=>'Carapace Plate','slot'=>'torso','model_key'=>'plate_carapace','material_type'=>'bone','coat_hex'=>'#475569','accent_hex'=>'#f59e0b','stats'=>['attack'=>1,'defense'=>10,'max_hp'=>25,'speed'=>-0.3,'swarm_cap'=>1]],
        ['id'=>'trousers_cloth','name'=>'Cloth Trousers','slot'=>'legs','model_key'=>'trousers_cloth','material_type'=>'cloth','coat_hex'=>'#3b5978','accent_hex'=>'#38bdf8','stats'=>['attack'=>0,'defense'=>3,'max_hp'=>8,'speed'=>0.2,'swarm_cap'=>0]],
        ['id'=>'staff_wood','name'=>'Gnarled Staff','slot'=>'weapon','model_key'=>'staff_wood','material_type'=>'wood','coat_hex'=>'#6d4c41','accent_hex'=>'#38bdf8','stats'=>['attack'=>4,'defense'=>0,'max_hp'=>0,'speed'=>0,'swarm_cap'=>3]],
        ['id'=>'blade_bone','name'=>'Bone Blade','slot'=>'weapon','model_key'=>'blade_bone','material_type'=>'bone','coat_hex'=>'#94a3b8','accent_hex'=>'#ef4444','stats'=>['attack'=>7,'defense'=>1,'max_hp'=>0,'speed'=>0.2,'swarm_cap'=>0]],
    ];
}

function swarmlord_normalize_object(array $item): array
{
    $slots = ['head','torso','legs','weapon'];
    $stats = is_array($item['stats'] ?? null) ? $item['stats'] : [];
    $materialTypes = ['cloth','leather','metal','wood','bone','stone','hide','custom'];
    $materialType = in_array(($item['material_type'] ?? ''), $materialTypes, true)
        ? (string)$item['material_type'] : 'custom';
    $materialDefaults = [
        'cloth' => [0.88, 0.0], 'leather' => [0.78, 0.0], 'metal' => [0.32, 0.85],
        'wood' => [0.82, 0.0], 'bone' => [0.58, 0.0], 'stone' => [0.92, 0.0],
        'hide' => [0.9, 0.0], 'custom' => [0.65, 0.0],
    ];
    $materialProfile = trim((string)($item['material_profile'] ?? ''));
    $materialProfile = substr($materialProfile, 0, 64);
    $clothInput = is_array($item['cloth'] ?? null) ? $item['cloth'] : [];
    $legacyMode = in_array(($clothInput['mode'] ?? 'none'), ['none','secondary','physics'], true)
        ? (string)($clothInput['mode'] ?? 'none') : 'none';
    $behaviours = ['static','secondary_motion','cloth_simulation'];
    $behaviour = in_array(($item['behaviour'] ?? ''), $behaviours, true)
        ? (string)$item['behaviour']
        : (!empty($clothInput['enabled']) && $legacyMode === 'physics' ? 'cloth_simulation'
            : (!empty($clothInput['enabled']) && $legacyMode === 'secondary' ? 'secondary_motion' : 'static'));
    $clothMode = $behaviour === 'cloth_simulation' ? 'physics'
        : ($behaviour === 'secondary_motion' ? 'secondary' : 'none');
    $clothEnabled = $behaviour !== 'static';
    return [
        'id' => trim((string)($item['id'] ?? 'obj_' . bin2hex(random_bytes(4)))),
        'name' => trim((string)($item['name'] ?? 'Unnamed Object')),
        'slot' => in_array(($item['slot'] ?? ''), $slots, true) ? (string)$item['slot'] : 'weapon',
        'model_key' => trim((string)($item['model_key'] ?? '')),
        'glb_url' => swarmlord_clean_gear_glb_url((string)($item['glb_url'] ?? '')),
        'material_type' => $materialType,
        'material_profile' => $materialProfile,
        'material_roughness' => max(0.0, min(1.0, (float)($item['material_roughness'] ?? $materialDefaults[$materialType][0]))),
        'material_metalness' => max(0.0, min(1.0, (float)($item['material_metalness'] ?? $materialDefaults[$materialType][1]))),
        'behaviour' => $behaviour,
        'cloth' => [
            'enabled' => $clothEnabled,
            'mode' => $clothMode,
            'preset' => in_array(($clothInput['preset'] ?? 'hood'), ['hood','cape','robe','tunic','custom'], true) ? (string)($clothInput['preset'] ?? 'hood') : 'hood',
            'stiffness' => max(0.05, min(1.0, (float)($clothInput['stiffness'] ?? 0.72))),
            'damping' => max(0.0, min(0.25, (float)($clothInput['damping'] ?? 0.035))),
            'gravity' => max(0.0, min(3.0, (float)($clothInput['gravity'] ?? 1.0))),
            'movement_response' => max(0.0, min(3.0, (float)($clothInput['movement_response'] ?? 1.0))),
            'pin_ratio' => max(0.35, min(0.98, (float)($clothInput['pin_ratio'] ?? 0.72))),
        ],
        'coat_hex' => preg_match('/^#[0-9a-f]{6}$/i', (string)($item['coat_hex'] ?? '')) ? $item['coat_hex'] : '#3b5978',
        'accent_hex' => preg_match('/^#[0-9a-f]{6}$/i', (string)($item['accent_hex'] ?? '')) ? $item['accent_hex'] : '#38bdf8',
        'stats' => [
            'attack'=>(int)($stats['attack'] ?? 0), 'defense'=>(int)($stats['defense'] ?? 0),
            'max_hp'=>(int)($stats['max_hp'] ?? 0), 'speed'=>(float)($stats['speed'] ?? 0),
            'swarm_cap'=>(int)($stats['swarm_cap'] ?? 0),
        ],
    ];
}

function swarmlord_load_objects(): array
{
    ensure_data_store();
    if (!is_file(SWARMLORD_OBJECTS_FILE)) return swarmlord_default_objects_admin();
    $raw = file_get_contents(SWARMLORD_OBJECTS_FILE);
    if ($raw === false || trim($raw) === '') return [];
    $rows = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($rows)) return [];
    return array_values(array_map('swarmlord_normalize_object', array_filter($rows, 'is_array')));
}

function swarmlord_save_objects(array $objects): bool
{
    $rows = array_values(array_map('swarmlord_normalize_object', array_filter($objects, 'is_array')));
    return write_json_atomic(SWARMLORD_OBJECTS_FILE, $rows);
}

if (!function_exists('require_admin_login')) {
    function require_admin_login(): array
    {
        $user = require_login();
        if (($user['role'] ?? '') !== 'admin') { http_response_code(403); exit('Forbidden'); }
        return $user;
    }
}
