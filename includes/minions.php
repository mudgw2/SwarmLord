<?php
declare(strict_types=1);

if (!defined('SWARMLORD_MINIONS_FILE')) {
    $root = is_file(__DIR__ . '/../data/minions.json') || is_dir(__DIR__ . '/../data')
        ? dirname(__DIR__)
        : dirname(__DIR__, 2);
    define('SWARMLORD_MINIONS_FILE', $root . '/data/minions.json');
}

function swarmlord_grade_from_level(int $level): string
{
    $lv = max(1, $level);
    if ($lv <= 4) {
        return 'I';
    }
    if ($lv <= 9) {
        return 'II';
    }
    if ($lv <= 14) {
        return 'III';
    }
    return 'IV';
}

function swarmlord_grade_rank(string $grade): int
{
    return match (strtoupper(trim($grade))) {
        'I', '1' => 1,
        'II', '2' => 2,
        'III', '3' => 3,
        'IV', '4' => 4,
        default => 1,
    };
}

function swarmlord_default_minions_admin(): array
{
    return [
        [
            'id' => 'vermin_bug_skitter',
            'name' => 'Mite-Skitter',
            'type' => 'vermin',
            'sub_type' => 'bug',
            'role' => 'attack',
            'level' => 1,
            'grade' => 'I',
            'source_mode' => 'procedural',
            'glb_path' => '',
            'disengage_model' => false,
            'coat_hex' => '#5c4033',
            'accent_hex' => '#f59e0b',
            'stats' => [
                'hp' => 24,
                'attack' => 7,
                'defense' => 3,
                'speed' => 8.4,
            ],
        ],
        [
            'id' => 'vermin_rat_gnawer',
            'name' => 'Gutter-Gnawer',
            'type' => 'vermin',
            'sub_type' => 'rat',
            'role' => 'attack',
            'level' => 6,
            'grade' => 'II',
            'source_mode' => 'procedural',
            'glb_path' => '',
            'disengage_model' => false,
            'coat_hex' => '#4b5563',
            'accent_hex' => '#ef4444',
            'stats' => [
                'hp' => 42,
                'attack' => 12,
                'defense' => 6,
                'speed' => 7.8,
            ],
        ],
        [
            'id' => 'vermin_crow_shrike',
            'name' => 'Carrion-Shrike',
            'type' => 'vermin',
            'sub_type' => 'crow',
            'role' => 'attack',
            'level' => 11,
            'grade' => 'III',
            'source_mode' => 'procedural',
            'glb_path' => '',
            'disengage_model' => false,
            'coat_hex' => '#1e293b',
            'accent_hex' => '#38bdf8',
            'stats' => [
                'hp' => 66,
                'attack' => 19,
                'defense' => 9,
                'speed' => 9.2,
            ],
        ],
        [
            'id' => 'snake_viper_lash',
            'name' => 'Viper-Lash',
            'type' => 'snake',
            'sub_type' => 'viper',
            'role' => 'attack',
            'level' => 7,
            'grade' => 'II',
            'source_mode' => 'procedural',
            'glb_path' => '',
            'disengage_model' => false,
            'coat_hex' => '#3f6212',
            'accent_hex' => '#a3e635',
            'stats' => [
                'hp' => 46,
                'attack' => 14,
                'defense' => 7,
                'speed' => 8.1,
            ],
        ],
    ];
}

function swarmlord_clean_minion_hex(string $hex, string $fallback): string
{
    $v = trim($hex);
    return preg_match('/^#[0-9a-fA-F]{6}$/', $v) ? strtolower($v) : $fallback;
}

function swarmlord_clean_glb_path(string $path): string
{
    $clean = trim(str_replace('\\', '/', $path));
    if ($clean === '') {
        return '';
    }
    $clean = preg_replace('#^(\./|\../)+#', '', $clean) ?? '';
    $clean = ltrim($clean, '/');
    if ($clean === '' || str_contains($clean, '..')) {
        return '';
    }
    if (!preg_match('/\.(glb|gltf)$/i', $clean)) {
        return '';
    }
    return swarmlord_mb_substr($clean, 0, 160);
}

function swarmlord_parse_bool(mixed $val, bool $default = false): bool
{
    if (is_bool($val)) {
        return $val;
    }
    if (is_int($val) || is_float($val)) {
        return (int)$val !== 0;
    }
    if (is_string($val)) {
        $v = strtolower(trim($val));
        if (in_array($v, ['1', 'true', 'yes', 'on'], true)) {
            return true;
        }
        if (in_array($v, ['0', 'false', 'no', 'off', ''], true)) {
            return false;
        }
    }
    return $default;
}

function swarmlord_normalize_minion(array $raw): array
{
    $allowedTypes = ['vermin', 'snake'];
    $type = strtolower(trim((string)($raw['type'] ?? 'vermin')));
    if (!in_array($type, $allowedTypes, true)) {
        $type = 'vermin';
    }

    $allowedSubTypesByType = [
        'vermin' => ['bug', 'rat', 'crow'],
        'snake' => ['viper', 'coil', 'hooded', 'wyrm'],
    ];
    $allowedSubTypes = $allowedSubTypesByType[$type];
    $subType = strtolower(trim((string)($raw['sub_type'] ?? $allowedSubTypes[0])));
    if (!in_array($subType, $allowedSubTypes, true)) {
        $subType = $allowedSubTypes[0];
    }

    $allowedRoles = ['attack', 'defense', 'support'];
    $role = strtolower(trim((string)($raw['role'] ?? 'attack')));
    if (!in_array($role, $allowedRoles, true)) {
        $role = 'attack';
    }

    $level = max(1, min(100, (int)($raw['level'] ?? 1)));
    $gradeFromLv = swarmlord_grade_from_level($level);
    $rawGrade = strtoupper(trim((string)($raw['grade'] ?? $gradeFromLv)));
    $grade = in_array($rawGrade, ['I', 'II', 'III', 'IV'], true) ? $rawGrade : $gradeFromLv;

    $sourceMode = strtolower(trim((string)($raw['source_mode'] ?? 'procedural')));
    if (!in_array($sourceMode, ['procedural', 'glb'], true)) {
        $sourceMode = 'procedural';
    }

    $glbPath = swarmlord_clean_glb_path((string)($raw['glb_path'] ?? ''));
    if ($sourceMode === 'glb' && $glbPath === '') {
        $sourceMode = 'procedural';
    }

    $disengageModel = swarmlord_parse_bool($raw['disengage_model'] ?? false, false);

    $slug = preg_replace('/[^a-z0-9_]+/', '_', strtolower(trim((string)($raw['id'] ?? '')))) ?? '';
    $slug = trim($slug, '_');
    if ($slug === '') {
        $baseSlug = $type . '_' . $subType . '_' . $role;
        $slug = preg_replace('/[^a-z0-9_]+/', '_', $baseSlug) . '_' . substr(bin2hex(random_bytes(2)), 0, 4);
    }

    $name = trim((string)($raw['name'] ?? ''));
    if ($name === '') {
        $name = ucwords($subType . ' ' . $role . ' (' . $grade . ')');
    }

    $stats = is_array($raw['stats'] ?? null) ? $raw['stats'] : [];

    return [
        'id' => $slug,
        'name' => swarmlord_mb_substr($name, 0, 48),
        'type' => $type,
        'sub_type' => $subType,
        'role' => $role,
        'level' => $level,
        'grade' => $grade,
        'source_mode' => $sourceMode,
        'glb_path' => $glbPath,
        'disengage_model' => $disengageModel,
        'coat_hex' => swarmlord_clean_minion_hex((string)($raw['coat_hex'] ?? '#4b5563'), '#4b5563'),
        'accent_hex' => swarmlord_clean_minion_hex((string)($raw['accent_hex'] ?? '#f59e0b'), '#f59e0b'),
        'stats' => [
            'hp' => max(1, (int)($stats['hp'] ?? 25)),
            'attack' => max(0, (int)($stats['attack'] ?? 6)),
            'defense' => max(0, (int)($stats['defense'] ?? 3)),
            'speed' => round(max(0.5, (float)($stats['speed'] ?? 7.2)), 2),
        ],
    ];
}

function swarmlord_load_minions(): array
{
    $path = SWARMLORD_MINIONS_FILE;
    if (function_exists('load_json_store')) {
        $rows = load_json_store($path, 'swarmlord_default_minions_admin');
        return array_map('swarmlord_normalize_minion', is_array($rows) ? $rows : []);
    }

    if (!is_file($path)) {
        $defaults = array_map('swarmlord_normalize_minion', swarmlord_default_minions_admin());
        swarmlord_save_minions($defaults);
        return $defaults;
    }

    $raw = @file_get_contents($path);
    if ($raw === false || $raw === '') {
        return array_map('swarmlord_normalize_minion', swarmlord_default_minions_admin());
    }

    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        if (function_exists('log_swarmlord_error')) {
            log_swarmlord_error('includes/minions.php', new RuntimeException('Invalid JSON in ' . $path));
        }
        return array_map('swarmlord_normalize_minion', swarmlord_default_minions_admin());
    }

    return array_map('swarmlord_normalize_minion', $decoded);
}

function swarmlord_save_minions(array $minions): bool
{
    $normalized = array_map('swarmlord_normalize_minion', $minions);
    $path = SWARMLORD_MINIONS_FILE;

    if (function_exists('save_json_store')) {
        return save_json_store($path, $normalized);
    }

    $dir = dirname($path);
    if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) {
        if (function_exists('log_swarmlord_error')) {
            log_swarmlord_error('includes/minions.php', new RuntimeException('Failed creating directory: ' . $dir));
        }
        return false;
    }

    $json = json_encode($normalized, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        return false;
    }

    $tmpPath = $path . '.tmp.' . getmypid();
    if (@file_put_contents($tmpPath, $json . PHP_EOL, LOCK_EX) === false) {
        return false;
    }
    if (!@rename($tmpPath, $path)) {
        @unlink($tmpPath);
        return false;
    }
    return true;
}