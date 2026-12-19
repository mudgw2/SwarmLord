<?php
declare(strict_types=1);

/**
 * JSON endpoint used by world3d.js to persist character position and zone.
 */

require_once __DIR__ . '/../../includes/characters.php';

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

    $raw = file_get_contents('php://input');
    $payload = json_decode($raw ?: '', true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($payload)) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Invalid JSON payload']);
        exit;
    }

    $charId = (string)($payload['id'] ?? '');
    $posX = (float)($payload['pos_x'] ?? 0.0);
    $posY = (float)($payload['pos_y'] ?? 0.0);
    $posZ = (float)($payload['pos_z'] ?? 0.0);
    $zone = (string)($payload['zone'] ?? 'Ashen Hollow');

    $result = update_character_position($charId, (string)$user['id'], $posX, $posY, $posZ, $zone);
    echo json_encode($result, JSON_THROW_ON_ERROR);
} catch (Throwable $e) {
    log_swarmlord_error('api/save_character.php', $e);
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Internal server error logged.']);
}