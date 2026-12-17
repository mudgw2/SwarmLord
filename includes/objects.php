<?php
declare(strict_types=1);

if (!defined('SWARMLORD_OBJECTS_FILE')) {
    $root = is_file(__DIR__ . '/../data/objects.json') || is_dir(__DIR__ . '/../data')
        ? dirname(__DIR__)
        : dirname(__DIR__, 2);
    define('SWARMLORD_OBJECTS_FILE', $root . '/data/objects.json');
}

function swarmlord_default_objects_admin(): array
{
    return [
        [
            'id' => 'hood_cloth',
            'name' => 'Cloth Hood',
            'slot' => 'head',
            'model_key' => 'hood_cloth',
            'coat_hex' => '#3b5978',
            'accent_hex' => '#38bdf8',
            'stats' => [
                'attack' => 0,
                'defense' => 2,
                'max_hp' => 5,
                'speed' => 0.1,
                'swarm_cap' => 0,
            ],
        ],
        [
            'id' => 'helm_iron',
            'name' => 'Iron Helm',
            'slot' => 'head',
            'model_key' => 'helm_iron',
            'coat_hex' => '#64748b',
            'accent_hex' => '#eab308',
            'stats' => [
                'attack' => 1,
                'defense' => 6,
                'max_hp' => 15,
                'speed' => -0.2,
                'swarm_cap' => 0,
            ],
        ],
        [
            'id' => 'tunic_cloth',
            'name' => 'Cloth Tunic',
            'slot' => 'torso',
            'model_key' => 'tunic_cloth',
            'coat_hex' => '#3b5978',
            'accent_hex' => '#38bdf8',
            'stats' => [
                'attack' => 0,
                'defense' => 4,
                'max_hp' => 10,
                'speed' => 0.1,
                'swarm_cap' => 0,
            ],
        ],
        [
            'id' => 'plate_carapace',
            'name' => 'Carapace Plate',
            'slot' => 'torso',
            'model_key' => 'plate_carapace',
            'coat_hex' => '#475569',
            'accent_hex' => '#f59e0b',
            'stats' => [
                'attack' => 1,
                'defense' => 10,
                'max_hp' => 25,
                'speed' => -0.3,
                'swarm_cap' => 1,
            ],
        ],
        [
            'id' => 'trousers_cloth',
            'name' => 'Cloth Trousers',
            'slot' => 'legs',
            'model_key' => 'trousers_cloth',
            'coat_hex' => '#3b5978',
            'accent_hex' => '#38bdf8',
            'stats' => [
                'attack' => 0,
                'defense' => 3,
                'max_hp' => 8,
                'speed' => 0.2,
                'swarm_cap' => 0,
            ],
        ],
        [
            'id' => 'staff_wood',
            'name' => 'Gnarled Staff',
            'slot' => 'weapon',
            'model_key' => 'staff_wood',
            'coat_hex' => '#6d4c41',
            'accent_hex' => '#38bdf8',
            'stats' => [
                'attack' => 4,
                'defense' => 0,
                'max_hp' => 0,
                'speed' => 0.0,
                'swarm_cap' => 3,
            ],
        ],
        [
            'id' => 'blade_bone',
            'name' => 'Bone Blade',
            'slot' => 'weapon',
            'model_key' => 'blade_bone',
            'coat_hex' => '#94a3b8',
            'accent_hex' => '#ef4444',
            'stats' => [
                'attack' => 7,
                'defense' => 1,
                'max_hp' => 0,
                'speed' => 0.2,
                'swarm_cap' => 0,
            ],
        ],
    ];
}

function swarmlord_clean_hex(string $hex, string $fallback): string
{
    $v = trim($hex);
    return preg_match('/^#[0-9a-fA-F]{6}$/', $v) ? strtolower($v) : $fallback;
}

function swarmlord_normalize_object(array $raw): array
{
    $allowedSlots = ['head', 'torso', 'legs', 'weapon'];
    $slot = (string)($raw['slot'] ?? 'weapon');
    if (!in_array($slot, $allowedSlots, true)) {
        $slot = 'weapon';
    }

    $slug = preg_replace('/[^a-z0-9_]+/', '_', strtolower(trim((string)($raw['id'] ?? '')))) ?? '';
    $slug = trim($slug, '_');
    if ($slug === '') {
        $slug = 'obj_' . substr(bin2hex(random_bytes(3)), 0, 6);
    }

    $name = trim((string)($raw['name'] ?? ''));
    if ($name === '') {
        $name = ucwords(str_replace('_', ' ', $slug));
    }

    $modelKey = trim((string)($raw['model_key'] ?? $slug));
    if ($modelKey === '') {
        $modelKey = $slug;
    }

    $stats = is_array($raw['stats'] ?? null) ? $raw['stats'] : [];

    return [
        'id' => $slug,
        'name' => mb_substr($name, 0, 48),
        'slot' => $slot,
        'model_key' => mb_substr($modelKey, 0, 48),
        'coat_hex' => swarmlord_clean_hex((string)($raw['coat_hex'] ?? '#3b5978'), '#3b5978'),
        'accent_hex' => swarmlord_clean_hex((string)($raw['accent_hex'] ?? '#38bdf8'), '#38bdf8'),
        'stats' => [
            'attack' => (int)($stats['attack'] ?? 0),
            'defense' => (int)($stats['defense'] ?? 0),
            'max_hp' => (int)($stats['max_hp'] ?? 0),
            'speed' => round((float)($stats['speed'] ?? 0.0), 2),
            'swarm_cap' => (int)($stats['swarm_cap'] ?? 0),
        ],
    ];
}

function swarmlord_load_objects(): array
{
    $path = SWARMLORD_OBJECTS_FILE;
    if (function_exists('load_json_store')) {
        $rows = load_json_store($path, 'swarmlord_default_objects_admin');
        return array_map('swarmlord_normalize_object', is_array($rows) ? $rows : []);
    }

    if (!is_file($path)) {
        $defaults = array_map('swarmlord_normalize_object', swarmlord_default_objects_admin());
        swarmlord_save_objects($defaults);
        return $defaults;
    }

    $raw = @file_get_contents($path);
    if ($raw === false || $raw === '') {
        return array_map('swarmlord_normalize_object', swarmlord_default_objects_admin());
    }

    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        return array_map('swarmlord_normalize_object', swarmlord_default_objects_admin());
    }

    return array_map('swarmlord_normalize_object', $decoded);
}

function swarmlord_save_objects(array $objects): bool
{
    $normalized = array_map('swarmlord_normalize_object', $objects);
    $path = SWARMLORD_OBJECTS_FILE;

    if (function_exists('save_json_store')) {
        return save_json_store($path, $normalized);
    }

    $dir = dirname($path);
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }

    $json = json_encode($normalized, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        return false;
    }

    return @file_put_contents($path, $json . PHP_EOL, LOCK_EX) !== false;
}