<?php
declare(strict_types=1);

/**
 * Returns the authenticated session's active character from the canonical
 * characters.json store. The 3D world polls this endpoint so admin edits are
 * applied to the already-running avatar without tearing down the WebGL scene.
 */
require_once __DIR__ . '/../../includes/characters.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');

try {
    $user = current_user();
    if (!$user) {
        http_response_code(401);
        echo json_encode(['ok' => false, 'error' => 'Authentication required.']);
        exit;
    }
    $characterId = (string)($_SESSION['active_character_id'] ?? '');
    $character = $characterId !== '' ? find_character_by_id($characterId) : null;

    if (!$character || (string)($character['account_id'] ?? '') !== (string)($user['id'] ?? '')) {
        http_response_code(404);
        echo json_encode(['ok' => false, 'error' => 'Active character not found.']);
        exit;
    }

    unset($character['_csrf']);
    echo json_encode(
        ['ok' => true, 'character' => $character],
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR
    );
} catch (Throwable $e) {
    log_swarmlord_error('api/active-character', $e);
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Unable to load active character.']);
}
