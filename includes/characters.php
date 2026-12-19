<?php
declare(strict_types=1);

/**
 * Character roster queries, creation, customization/updates, and coordinate/zone persistence.
 * All storage operations catch Throwable and log via log_swarmlord_error().
 */

require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/races_classes.php';

/**
 * Normalizes and validates a hex color string, falling back to $defaultHex.
 */
function swarmlord_normalize_hex(string $hex, string $defaultHex): string
{
    $clean = trim($hex);
    if ($clean !== '' && $clean[0] !== '#') {
        $clean = '#' . $clean;
    }
    if (preg_match('/^#[0-9a-fA-F]{6}$/', $clean) === 1) {
        return strtolower($clean);
    }
    return strtolower($defaultHex);
}

/**
 * Returns default character stats and starting minion payload for an archetype and morality.
 */
function swarmlord_default_character_payload(string $archetype, int $morality, int $level = 1): array
{
    $allowedArchetypes = [
        'Broodbinder',
        'Warden',
        'Vermin Shepherd',
        'Blight Weaver',
        'Carrion Warden',
    ];
    if (!in_array($archetype, $allowedArchetypes, true)) {
        $archetype = 'Broodbinder';
    }

    $morality = max(-100, min(100, $morality));
    $level = max(1, $level);

    $defaultCoat = $morality < -15 ? '#5b21b6' : ($morality > 15 ? '#2f6f4e' : '#3b5978');
    $defaultAccent = $morality < -15 ? '#dc2626' : ($morality > 15 ? '#eab308' : '#38bdf8');

    $maxHp = 100 + (($level - 1) * 15);
    $attack = 12 + (($level - 1) * 2);
    $defense = 8 + (($level - 1) * 2);
    $minionHp = 26 + (($level - 1) * 4);
    $minionDamage = 7 + (($level - 1) * 1);

    if ($archetype === 'Carrion Warden' || $archetype === 'Warden') {
        $maxHp += 20;
        $defense += 3;
        $minionHp += 4;
    } elseif ($archetype === 'Blight Weaver') {
        $attack += 3;
        $minionDamage += 2;
    } elseif ($archetype === 'Vermin Shepherd') {
        $minionHp += 2;
        $minionDamage += 1;
    }

    return [
        'archetype' => $archetype,
        'morality' => $morality,
        'coat_hex' => $defaultCoat,
        'accent_hex' => $defaultAccent,
        'inventory' => ['robe_cloth'],
        'gear' => [
            'head' => 'none',
            'torso' => 'tunic_cloth',
            'legs' => 'trousers_cloth',
            'weapon' => 'staff_wood',
        ],
        'stats' => [
            'hp' => $maxHp,
            'max_hp' => $maxHp,
            'attack' => $attack,
            'defense' => $defense,
            'minion_hp' => $minionHp,
            'minion_damage' => $minionDamage,
        ],
        'starting_minions' => 1,
        'swarm_cap' => 24,
        'starting_minion' => [
            'id' => 'minion_1',
            'name' => 'First Thrall',
            'role' => 'starter',
            'max_hp' => $minionHp,
            'damage' => $minionDamage,
            'speed' => 7.2,
        ],
    ];
}

/**
 * Ensures a loaded character record has all expected fields populated.
 */
function swarmlord_hydrate_character(array $c): array
{
    $morality = max(-100, min(100, (int)($c['morality'] ?? 0)));
    $level = max(1, (int)($c['level'] ?? 1));
    $archetype = (string)($c['archetype'] ?? 'Broodbinder');
    $defaults = swarmlord_default_character_payload($archetype, $morality, $level);

    $gearIn = is_array($c['gear'] ?? null) ? $c['gear'] : [];
    $inventoryIn = is_array($c['inventory'] ?? null) ? $c['inventory'] : [];
    $statsIn = is_array($c['stats'] ?? null) ? $c['stats'] : [];
    $minionIn = is_array($c['starting_minion'] ?? null) ? $c['starting_minion'] : [];

    $c['archetype'] = $defaults['archetype'];
    $c['race'] = trim((string)($c['race'] ?? 'unbound')) ?: 'unbound';
    $gender = strtolower(trim((string)($c['gender'] ?? 'male')));
    $c['gender'] = in_array($gender, ['male', 'female'], true) ? $gender : 'male';
    $c['level'] = $level;
    $c['xp'] = max(0, (int)($c['xp'] ?? 0));
    $c['morality'] = $morality;
    $c['world_seed'] = (int)($c['world_seed'] ?? 0);
    $c['zone'] = swarmlord_mb_substr(trim((string)($c['zone'] ?? 'Ashen Hollow')) ?: 'Ashen Hollow', 0, 48);
    $c['pos_x'] = is_numeric($c['pos_x'] ?? null) ? (float)$c['pos_x'] : 0.0;
    $c['pos_y'] = is_numeric($c['pos_y'] ?? null) ? (float)$c['pos_y'] : 0.0;
    $c['pos_z'] = is_numeric($c['pos_z'] ?? null) ? (float)$c['pos_z'] : 0.0;
    $c['coat_hex'] = swarmlord_normalize_hex((string)($c['coat_hex'] ?? ''), $defaults['coat_hex']);
    $c['accent_hex'] = swarmlord_normalize_hex((string)($c['accent_hex'] ?? ''), $defaults['accent_hex']);

    // Temporary test grant: every existing and newly-created character receives
    // one robe_cloth item. Preserve any other inventory entries and avoid duplicates.
    $inventoryIds = [];
    foreach ($inventoryIn as $entry) {
        $itemId = is_string($entry) ? trim($entry) : (is_array($entry) ? trim((string)($entry['id'] ?? '')) : '');
        if ($itemId !== '' && !in_array($itemId, $inventoryIds, true)) {
            $inventoryIds[] = $itemId;
        }
    }
    if (!in_array('robe_cloth', $inventoryIds, true)) {
        $inventoryIds[] = 'robe_cloth';
    }
    $c['inventory'] = $inventoryIds;

    $c['gear'] = [
        'head' => trim((string)($gearIn['head'] ?? $defaults['gear']['head'])) ?: 'none',
        'torso' => trim((string)($gearIn['torso'] ?? $defaults['gear']['torso'])) ?: 'tunic_cloth',
        'legs' => trim((string)($gearIn['legs'] ?? $defaults['gear']['legs'])) ?: 'trousers_cloth',
        'weapon' => trim((string)($gearIn['weapon'] ?? $defaults['gear']['weapon'])) ?: 'staff_wood',
    ];

    $maxHp = max(1, (int)($statsIn['max_hp'] ?? $defaults['stats']['max_hp']));
    $hp = max(0, min($maxHp, (int)($statsIn['hp'] ?? $maxHp)));
    $minionHp = max(1, (int)($minionIn['max_hp'] ?? ($statsIn['minion_hp'] ?? $defaults['stats']['minion_hp'])));
    $minionDamage = max(1, (int)($minionIn['damage'] ?? ($statsIn['minion_damage'] ?? $defaults['stats']['minion_damage'])));
    $minionSpeed = is_numeric($minionIn['speed'] ?? null) ? max(1.0, (float)$minionIn['speed']) : 7.2;

    $c['stats'] = [
        'hp' => $hp,
        'max_hp' => $maxHp,
        'attack' => max(1, (int)($statsIn['attack'] ?? $defaults['stats']['attack'])),
        'defense' => max(0, (int)($statsIn['defense'] ?? $defaults['stats']['defense'])),
        'minion_hp' => $minionHp,
        'minion_damage' => $minionDamage,
    ];

    // "Swarm Commander" is the player title, never an NPC/minion.
    // Remove the legacy record older builds incorrectly inserted into the roster.
    if (is_array($c['minion_roster'] ?? null)) {
        $c['minion_roster'] = array_values(array_filter(
            $c['minion_roster'],
            static function ($entry): bool {
                if (!is_array($entry)) return false;
                $id = strtolower(trim((string)($entry['id'] ?? '')));
                $name = strtolower(trim((string)($entry['name'] ?? '')));
                return $id !== 'minion_hero_1' && $name !== 'swarm commander';
            }
        ));
    }

    $c['starting_minions'] = 0;
    $c['swarm_cap'] = max($c['starting_minions'], (int)($c['swarm_cap'] ?? $defaults['swarm_cap']));
    // Legacy starter-minion metadata is not an actual roster entry.
    unset($c['starting_minion']);

    return $c;
}

/**
 * Returns all characters belonging to the given account ID.
 */
function get_characters_for_account(string $accountId): array
{
    try {
        if ($accountId === '') {
            return [];
        }
        $chars = read_json_store(SWARMLORD_CHARACTERS_FILE);
        $matched = [];
        foreach ($chars as $c) {
            if (is_array($c) && (string)($c['account_id'] ?? '') === $accountId) {
                $matched[] = swarmlord_hydrate_character($c);
            }
        }
        return $matched;
    } catch (Throwable $e) {
        log_swarmlord_error('get_characters_for_account', $e, ['account_id' => $accountId]);
        return [];
    }
}

/**
 * Finds a single character record by ID, or null if not found.
 */
function find_character_by_id(string $charId): ?array
{
    try {
        if ($charId === '') {
            return null;
        }
        foreach (read_json_store(SWARMLORD_CHARACTERS_FILE) as $c) {
            if (is_array($c) && (string)($c['id'] ?? '') === $charId) {
                return swarmlord_hydrate_character($c);
            }
        }
        return null;
    } catch (Throwable $e) {
        log_swarmlord_error('find_character_by_id', $e, ['char_id' => $charId]);
        return null;
    }
}

/**
 * Creates a new character for an account and persists it atomically.
 */
function create_character_for_account(
    string $accountId,
    string $name,
    string $archetype,
    int $worldSeed,
    int $morality = 0,
    string $raceId = 'unbound',
    string $gender = 'male'
): array {
    try {
        $name = trim($name);
        if ($name === '') {
            return ['ok' => false, 'error' => 'Character name is required.'];
        }

        $raceId = trim($raceId) ?: 'unbound';
        $gender = strtolower(trim($gender));
        if (!in_array($gender, ['male', 'female'], true)) {
            return ['ok' => false, 'error' => 'Choose a valid gender.'];
        }
        $availableRaces = array_values(array_filter(
            swarmlord_load_definitions('races'),
            static fn($race) => is_array($race) && !empty($race['enabled'])
        ));
        $race = null;
        foreach ($availableRaces as $candidate) {
            if ((string)($candidate['id'] ?? '') === $raceId) {
                $race = $candidate;
                break;
            }
        }
        if ($race === null) {
            return ['ok' => false, 'error' => 'Choose an enabled race.'];
        }

        $payload = swarmlord_default_character_payload($archetype, $morality, 1);
        $seed = $worldSeed !== 0 ? $worldSeed : random_int(1000, 999999);

        $chars = read_json_store(SWARMLORD_CHARACTERS_FILE);
        $newChar = swarmlord_hydrate_character([
            'id' => 'char_' . bin2hex(random_bytes(5)),
            'account_id' => $accountId,
            'name' => swarmlord_mb_substr($name, 0, 32),
            'archetype' => $payload['archetype'],
            'race' => $raceId,
            'gender' => $gender,
            'level' => 1,
            'xp' => 0,
            'morality' => $payload['morality'],
            'world_seed' => $seed,
            'zone' => 'Ashen Hollow',
            'pos_x' => 0.0,
            'pos_y' => 0.0,
            'pos_z' => 0.0,
            'coat_hex' => $payload['coat_hex'],
            'accent_hex' => $payload['accent_hex'],
            'gear' => $payload['gear'],
            'stats' => $payload['stats'],
            'starting_minions' => $payload['starting_minions'],
            'swarm_cap' => $payload['swarm_cap'],
            'starting_minion' => $payload['starting_minion'],
        ]);
        $chars[] = $newChar;

        if (!write_json_atomic(SWARMLORD_CHARACTERS_FILE, $chars)) {
            throw new RuntimeException('Failed writing characters.json on character creation');
        }

        $_SESSION['active_character_id'] = $newChar['id'];
        return ['ok' => true, 'character' => $newChar];
    } catch (Throwable $e) {
        log_swarmlord_error('create_character_for_account', $e, ['account_id' => $accountId, 'name' => $name]);
        return ['ok' => false, 'error' => 'Failed to create character. Error logged.'];
    }
}

/**
 * Updates editable character appearance/gear/minion settings and saves atomically.
 */
function update_character_customization(
    string $charId,
    string $accountId,
    array $updates
): array {
    try {
        $chars = read_json_store(SWARMLORD_CHARACTERS_FILE);
        $updatedChar = null;

        foreach ($chars as &$c) {
            if (!is_array($c)) {
                continue;
            }
            if ((string)($c['id'] ?? '') === $charId && (string)($c['account_id'] ?? '') === $accountId) {
                $hydrated = swarmlord_hydrate_character($c);

                if (isset($updates['name']) && trim((string)$updates['name']) !== '') {
                    $hydrated['name'] = swarmlord_mb_substr(trim((string)$updates['name']), 0, 32);
                }
                if (isset($updates['archetype'])) {
                    $hydrated['archetype'] = (string)$updates['archetype'];
                }
                if (isset($updates['morality']) && is_numeric($updates['morality'])) {
                    $hydrated['morality'] = max(-100, min(100, (int)$updates['morality']));
                }
                if (isset($updates['coat_hex'])) {
                    $hydrated['coat_hex'] = swarmlord_normalize_hex((string)$updates['coat_hex'], $hydrated['coat_hex']);
                }
                if (isset($updates['accent_hex'])) {
                    $hydrated['accent_hex'] = swarmlord_normalize_hex((string)$updates['accent_hex'], $hydrated['accent_hex']);
                }
                if (is_array($updates['gear'] ?? null)) {
                    foreach (['head', 'torso', 'legs', 'weapon'] as $slot) {
                        if (isset($updates['gear'][$slot])) {
                            $val = trim((string)$updates['gear'][$slot]);
                            $hydrated['gear'][$slot] = $val !== '' ? swarmlord_mb_substr($val, 0, 40) : 'none';
                        }
                    }
                }
                if (is_array($updates['starting_minion'] ?? null)) {
                    $sm = $updates['starting_minion'];
                    if (isset($sm['name']) && trim((string)$sm['name']) !== '') {
                        $hydrated['starting_minion']['name'] = swarmlord_mb_substr(trim((string)$sm['name']), 0, 32);
                    }
                    if (isset($sm['role']) && trim((string)$sm['role']) !== '') {
                        $hydrated['starting_minion']['role'] = swarmlord_mb_substr(trim((string)$sm['role']), 0, 24);
                    }
                    if (isset($sm['max_hp']) && is_numeric($sm['max_hp'])) {
                        $hpVal = max(1, min(9999, (int)$sm['max_hp']));
                        $hydrated['starting_minion']['max_hp'] = $hpVal;
                        $hydrated['stats']['minion_hp'] = $hpVal;
                    }
                    if (isset($sm['damage']) && is_numeric($sm['damage'])) {
                        $dmgVal = max(1, min(9999, (int)$sm['damage']));
                        $hydrated['starting_minion']['damage'] = $dmgVal;
                        $hydrated['stats']['minion_damage'] = $dmgVal;
                    }
                    if (isset($sm['speed']) && is_numeric($sm['speed'])) {
                        $hydrated['starting_minion']['speed'] = round(max(1.0, min(50.0, (float)$sm['speed'])), 2);
                    }
                }

                $c = swarmlord_hydrate_character($hydrated);
                $updatedChar = $c;
                break;
            }
        }
        unset($c);

        if ($updatedChar === null) {
            return ['ok' => false, 'error' => 'Character not found for this account.'];
        }

        if (!write_json_atomic(SWARMLORD_CHARACTERS_FILE, $chars)) {
            throw new RuntimeException('Failed writing updated character to characters.json');
        }

        return ['ok' => true, 'character' => $updatedChar];
    } catch (Throwable $e) {
        log_swarmlord_error('update_character_customization', $e, ['char_id' => $charId, 'account_id' => $accountId]);
        return ['ok' => false, 'error' => 'Failed saving character changes. Error logged.'];
    }
}

/**
 * Updates and atomically saves a character's 3D position and zone.
 */
function update_character_position(
    string $charId,
    string $accountId,
    float $x,
    float $y,
    float $z,
    string $zone
): array {
    try {
        if (!is_finite($x) || !is_finite($y) || !is_finite($z)) {
            return ['ok' => false, 'error' => 'Invalid coordinates received.'];
        }

        $chars = read_json_store(SWARMLORD_CHARACTERS_FILE);
        $updated = false;
        foreach ($chars as &$c) {
            if (is_array($c) && (string)($c['id'] ?? '') === $charId && (string)($c['account_id'] ?? '') === $accountId) {
                $c['pos_x'] = round($x, 2);
                $c['pos_y'] = round($y, 2);
                $c['pos_z'] = round($z, 2);
                $c['zone'] = swarmlord_mb_substr(trim($zone) ?: (string)($c['zone'] ?? 'Ashen Hollow'), 0, 48);
                $updated = true;
                break;
            }
        }
        unset($c);

        if (!$updated) {
            return ['ok' => false, 'error' => 'Character not found for this account.'];
        }

        if (!write_json_atomic(SWARMLORD_CHARACTERS_FILE, $chars)) {
            throw new RuntimeException('Failed writing updated position to characters.json');
        }

        return ['ok' => true];
    } catch (Throwable $e) {
        log_swarmlord_error('update_character_position', $e, ['char_id' => $charId, 'account_id' => $accountId]);
        return ['ok' => false, 'error' => 'Save error logged.'];
    }
}