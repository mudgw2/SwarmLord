<?php
declare(strict_types=1);
require_once __DIR__ . '/../../includes/characters.php';
require_once __DIR__ . '/../../includes/minions.php';
header('Content-Type: application/json; charset=utf-8');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    header('Allow: POST');
    echo json_encode(['ok' => false, 'error' => 'Method not allowed']);
    exit;
}

swarmlord_require_csrf();

try {
    $user = current_user();
    if (!$user) {
        http_response_code(401);
        echo json_encode(['ok' => false, 'error' => 'Not authenticated']);
        exit;
    }

    $payload = json_decode((string)file_get_contents('php://input'), true, 512, JSON_THROW_ON_ERROR);
    $charId = (string)($payload['character_id'] ?? '');
    $minions = $payload['minions'] ?? null;
    if (!is_array($minions) || count($minions) > 5000) {
        throw new InvalidArgumentException('Invalid minion roster size.');
    }

    $chars = read_json_store(SWARMLORD_CHARACTERS_FILE);
    $found = false;
    foreach ($chars as &$character) {
        if (
            !is_array($character)
            || (string)($character['id'] ?? '') !== $charId
            || (string)($character['account_id'] ?? '') !== (string)$user['id']
        ) {
            continue;
        }

        $clean = [];
        $ids = [];
        foreach ($minions as $entry) {
            if (!is_array($entry)) {
                throw new InvalidArgumentException('Invalid minion record.');
            }

            $id = trim((string)($entry['id'] ?? ''));
            if ($id === '' || strlen($id) > 80 || isset($ids[$id])) {
                throw new InvalidArgumentException('Minion IDs must be unique and valid.');
            }
            $ids[$id] = true;

            // Migrate the short-lived legacy rank to Hero; there are only two
            // minion ranks in the current game: Hero and Soldier.
            $rank = (string)($entry['rank'] ?? 'soldier');
            if ($rank === 'commander') {
                $rank = 'hero';
            }
            if (!in_array($rank, ['soldier', 'hero'], true)) {
                throw new InvalidArgumentException('Invalid minion rank.');
            }

            $leader = $entry['leader_id'] ?? $entry['commander_id'] ?? null;
            $leaderId = $leader !== null && $leader !== '' ? (string)$leader : null;
            if ($rank === 'hero') {
                $leaderId = null;
            }

            $existingSpecs = [];
            foreach (($character['minion_roster'] ?? []) as $existingEntry) {
                if (is_array($existingEntry) && isset($existingEntry['id'])) {
                    $existingSpecs[(string)$existingEntry['id']] = $existingEntry['spec'] ?? null;
                }
            }
            $rawSpec = $entry['spec'] ?? ($existingSpecs[$id] ?? null);
            $cleanSpec = null;
            if (is_array($rawSpec)) {
                // Normalize core fields while retaining future creature metadata
                // and additional stats so roster saves never silently erase them.
                $cleanSpec = array_replace($rawSpec, swarmlord_normalize_minion($rawSpec));
                $rawStats = is_array($rawSpec['stats'] ?? null) ? $rawSpec['stats'] : [];
                $cleanSpec['stats'] = array_replace($rawStats, $cleanSpec['stats']);
            }

            $clean[$id] = [
                'id' => $id,
                'name' => swarmlord_mb_substr(trim((string)($entry['name'] ?? $id)), 0, 48),
                'rank' => $rank,
                'leader_id' => $leaderId,
                'dismissed' => (bool)($entry['dismissed'] ?? false),
                'hp' => max(0, (float)($entry['hp'] ?? 0)),
                'max_hp' => max(1, (float)($entry['max_hp'] ?? 1)),
                'damage' => max(0, (float)($entry['damage'] ?? 0)),
                'speed' => max(0, (float)($entry['speed'] ?? 0)),
                ...($cleanSpec !== null ? ['spec' => $cleanSpec] : []),
            ];
        }

        // The only valid relationship is Soldier -> Hero. Heroes report to
        // the player, and Soldiers without a Hero report directly to the player.
        foreach ($clean as $id => $entry) {
            $leaderId = $entry['leader_id'];
            if ($leaderId === null) {
                continue;
            }
            if (
                $entry['rank'] !== 'soldier'
                || !isset($clean[$leaderId])
                || $clean[$leaderId]['rank'] !== 'hero'
                || $leaderId === $id
            ) {
                throw new InvalidArgumentException('Only Soldiers can be assigned to an existing Hero.');
            }
        }

        $character['minion_roster'] = array_values($clean);
        $found = true;
        break;
    }
    unset($character);

    if (!$found) {
        http_response_code(404);
        echo json_encode(['ok' => false, 'error' => 'Character not found.']);
        exit;
    }
    if (!write_json_atomic(SWARMLORD_CHARACTERS_FILE, $chars)) {
        throw new RuntimeException('Unable to persist minion roster.');
    }

    echo json_encode(['ok' => true, 'count' => count($minions)]);
} catch (InvalidArgumentException $e) {
    http_response_code(422);
    echo json_encode(['ok' => false, 'error' => $e->getMessage()]);
} catch (Throwable $e) {
    log_swarmlord_error('api/save_minion_roster.php', $e);
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Roster save failed; see application log.']);
}
