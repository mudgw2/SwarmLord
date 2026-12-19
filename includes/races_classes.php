<?php
declare(strict_types=1);

require_once __DIR__ . '/auth.php';

function swarmlord_definition_defaults(string $kind): array
{
    if ($kind === 'races') {
        return [[
            'id' => 'unbound',
            'name' => 'Unbound',
            'description' => 'A baseline humanoid lineage awaiting a model assignment.',
            'enabled' => true,
            'models' => ['default' => '', 'male' => '', 'female' => ''],
            'modifiers' => ['hp' => 0, 'attack' => 0, 'defense' => 0, 'movement' => 0.0, 'stamina' => 0],
            'created_at' => date('c'),
            'updated_at' => date('c'),
        ]];
    }

    $seeds = [
        ['broodbinder', 'Broodbinder', 'A balanced commander who binds the swarm.', ['hp'=>0,'attack'=>0,'defense'=>0,'minion_hp'=>0,'minion_damage'=>0,'movement'=>0,'stamina'=>0], 24],
        ['warden', 'Warden', 'A durable protector and anchor for the swarm.', ['hp'=>20,'attack'=>0,'defense'=>3,'minion_hp'=>4,'minion_damage'=>0,'movement'=>0,'stamina'=>0], 24],
        ['vermin_shepherd', 'Vermin Shepherd', 'A specialist in resilient, hard-hitting vermin.', ['hp'=>0,'attack'=>0,'defense'=>0,'minion_hp'=>2,'minion_damage'=>1,'movement'=>0,'stamina'=>0], 30],
        ['blight_weaver', 'Blight Weaver', 'A destructive caster who empowers offensive damage.', ['hp'=>0,'attack'=>3,'defense'=>0,'minion_hp'=>0,'minion_damage'=>2,'movement'=>0,'stamina'=>0], 24],
        ['carrion_warden', 'Carrion Warden', 'A heavy guardian with enhanced survivability.', ['hp'=>20,'attack'=>0,'defense'=>3,'minion_hp'=>4,'minion_damage'=>0,'movement'=>0,'stamina'=>0], 24],
    ];
    $out = [];
    foreach ($seeds as [$id,$name,$description,$mods,$cap]) {
        $out[] = ['id'=>$id,'name'=>$name,'description'=>$description,'enabled'=>true,'legacy_archetype'=>$name,
            'character_modifiers'=>['hp'=>$mods['hp'],'attack'=>$mods['attack'],'defense'=>$mods['defense'],'movement'=>$mods['movement'],'stamina'=>$mods['stamina']],
            'minion_modifiers'=>['hp'=>$mods['minion_hp'],'damage'=>$mods['minion_damage']],
            'swarm_capacity'=>$cap,'starting_equipment'=>['robe_cloth','tunic_cloth','trousers_cloth','staff_wood'],
            'abilities'=>[],'created_at'=>date('c'),'updated_at'=>date('c')];
    }
    return $out;
}

function swarmlord_definition_file(string $kind): string
{
    if (!in_array($kind, ['races','classes'], true)) throw new InvalidArgumentException('Unknown definition kind.');
    return SWARMLORD_DATA_DIR . '/' . $kind . '.json';
}

function swarmlord_load_definitions(string $kind): array
{
    $path = swarmlord_definition_file($kind);
    if (!is_file($path)) {
        $seed = swarmlord_definition_defaults($kind);
        write_json_atomic($path, $seed);
        return $seed;
    }
    $rows = read_json_store($path);
    return array_values(array_filter($rows, 'is_array'));
}

function swarmlord_normalize_definition(string $kind, array $input, ?array $existing = null): array
{
    if (!in_array($kind, ['races','classes'], true)) throw new InvalidArgumentException('Unknown definition kind.');
    $name = trim((string)($input['name'] ?? ''));
    if ($name === '') throw new InvalidArgumentException('A name is required.');
    $id = strtolower(trim((string)($input['id'] ?? '')));
    if ($id === '') $id = strtolower(preg_replace('/[^a-z0-9]+/i', '_', $name) ?? '');
    $id = trim($id, '_');
    if (!preg_match('/^[a-z0-9_]{2,48}$/', $id)) throw new InvalidArgumentException('ID must contain 2–48 letters, numbers or underscores.');
    $old = $existing ?? [];
    $row = ['id'=>$id,'name'=>swarmlord_mb_substr($name,0,48),
        'description'=>swarmlord_mb_substr(trim((string)($input['description'] ?? '')),0,500),
        'enabled'=>isset($input['enabled']) && (string)$input['enabled'] === '1',
        'created_at'=>(string)($old['created_at'] ?? date('c')),'updated_at'=>date('c')];
    $number = static function(array $source,string $key,float $default=0.0): float {
        $v=$source[$key]??$default; return is_numeric($v)?max(-9999.0,min(9999.0,(float)$v)):$default;
    };
    if ($kind === 'races') {
        $models = is_array($input['models'] ?? null) ? $input['models'] : [];
        $row['models'] = [];
        foreach (['default','male','female'] as $sex) {
            $path = trim(str_replace('\\\\', '/', (string)($models[$sex] ?? '')));
            if ($path === '') {
                $row['models'][$sex] = '';
                continue;
            }

            // Runtime GLBs live exclusively in public/assets/models/.
            // Accept common ways of entering that location, then persist one
            // canonical URL relative to the public game root.
            $prefixes = ['public/assets/models/', '/public/assets/models/', 'assets/models/', '/assets/models/', './assets/models/'];
            $relative = null;
            foreach ($prefixes as $prefix) {
                if (str_starts_with($path, $prefix)) {
                    $relative = substr($path, strlen($prefix));
                    break;
                }
            }
            if ($relative === null && !str_contains($path, '/')) {
                $relative = $path;
            }
            $segments = $relative === null ? [] : explode('/', $relative);
            if ($relative === null || $relative === '' || count($segments) === 0
                || in_array('', $segments, true) || in_array('.', $segments, true) || in_array('..', $segments, true)
                || !preg_match('/\\.glb$/i', $relative)) {
                throw new InvalidArgumentException('Choose a .glb inside public/assets/models/ (for example: ./assets/models/Elf_Male.glb).');
            }
            $row['models'][$sex] = './assets/models/' . swarmlord_mb_substr($relative, 0, 200);
        }
        $m = is_array($input['modifiers'] ?? null) ? $input['modifiers'] : [];
        $row['modifiers'] = [];
        foreach (['hp','attack','defense','movement','stamina'] as $key) $row['modifiers'][$key] = $number($m,$key);
    } else {
        $cm = is_array($input['character_modifiers'] ?? null) ? $input['character_modifiers'] : [];
        $mm = is_array($input['minion_modifiers'] ?? null) ? $input['minion_modifiers'] : [];
        $row['legacy_archetype'] = swarmlord_mb_substr(trim((string)($input['legacy_archetype'] ?? ($old['legacy_archetype'] ?? ''))),0,48);
        $row['character_modifiers'] = [];
        foreach (['hp','attack','defense','movement','stamina'] as $key) $row['character_modifiers'][$key] = $number($cm,$key);
        $row['minion_modifiers'] = ['hp'=>$number($mm,'hp'),'damage'=>$number($mm,'damage')];
        $row['swarm_capacity'] = (int)max(0,min(999,$number($input,'swarm_capacity',24)));
        $equipment = is_array($input['starting_equipment'] ?? null) ? $input['starting_equipment'] : [];
        $row['starting_equipment'] = array_values(array_unique(array_filter(array_map(static fn($v)=>swarmlord_mb_substr(trim((string)$v),0,64),$equipment))));
        $abilities = is_array($input['abilities'] ?? null) ? $input['abilities'] : [];
        $row['abilities'] = array_values(array_unique(array_filter(array_map(static fn($v)=>swarmlord_mb_substr(trim((string)$v),0,64),$abilities))));
    }
    return $row;
}

function swarmlord_save_definitions(string $kind, array $rows): bool
{
    return write_json_atomic(swarmlord_definition_file($kind), array_values($rows));
}
