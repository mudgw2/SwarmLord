<?php
declare(strict_types=1);

if (session_status() !== PHP_SESSION_ACTIVE) {
    session_start();
}

if (!defined('APP_NAME')) {
    define('APP_NAME', 'Swarmlord');
}
if (!defined('SWARMLORD_AUTOLOGIN_ENABLED')) {
    define('SWARMLORD_AUTOLOGIN_ENABLED', true);
}
if (!defined('SWARMLORD_TEST_USERNAME')) {
    define('SWARMLORD_TEST_USERNAME', 'testlord');
}

if (!defined('SWARMLORD_ROOT')) {
    define('SWARMLORD_ROOT', dirname(__DIR__));
}
if (!defined('SWARMLORD_DATA_DIR')) {
    define('SWARMLORD_DATA_DIR', SWARMLORD_ROOT . '/data');
}
if (!defined('SWARMLORD_LOG_FILE')) {
    define('SWARMLORD_LOG_FILE', SWARMLORD_DATA_DIR . '/swarmlord_error.log');
}
if (!defined('SWARMLORD_JSON_LOG_FILE')) {
    define('SWARMLORD_JSON_LOG_FILE', SWARMLORD_DATA_DIR . '/swarmlord_errors.json');
}
if (!defined('SWARMLORD_ACCOUNTS_FILE')) {
    define('SWARMLORD_ACCOUNTS_FILE', SWARMLORD_DATA_DIR . '/accounts.json');
}
if (!defined('SWARMLORD_CHARACTERS_FILE')) {
    define('SWARMLORD_CHARACTERS_FILE', SWARMLORD_DATA_DIR . '/characters.json');
}

function log_swarmlord_error(string $context, Throwable $e, array $meta = []): void
{
    $entry = sprintf(
        "[%s] [%s] (%s) %s in %s:%d | meta=%s\n%s\n%s\n",
        date('c'),
        $context,
        get_class($e),
        $e->getMessage(),
        $e->getFile(),
        $e->getLine(),
        json_encode($meta, JSON_UNESCAPED_SLASHES) ?: '{}',
        $e->getTraceAsString(),
        str_repeat('-', 72)
    );

    @error_log(trim($entry));

    try {
        if (!is_dir(SWARMLORD_DATA_DIR)) {
            @mkdir(SWARMLORD_DATA_DIR, 0775, true);
        }
        if (is_dir(SWARMLORD_DATA_DIR) && is_writable(SWARMLORD_DATA_DIR)) {
            @file_put_contents(SWARMLORD_LOG_FILE, $entry, FILE_APPEND | LOCK_EX);
        }
    } catch (Throwable) {
        // Ignore secondary log write failures.
    }
}

function write_json_atomic(string $path, array $data): bool
{
    try {
        $dir = dirname($path);
        if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) {
            throw new RuntimeException('Unable to create directory: ' . $dir);
        }
        $tmp = $path . '.tmp.' . bin2hex(random_bytes(4));
        $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        if (@file_put_contents($tmp, $json . PHP_EOL, LOCK_EX) === false) {
            throw new RuntimeException('Unable to write temp file: ' . $tmp);
        }
        if (!@rename($tmp, $path)) {
            @unlink($tmp);
            throw new RuntimeException('Unable to move temp file to: ' . $path);
        }
        return true;
    } catch (Throwable $e) {
        log_swarmlord_error('write_json_atomic', $e, ['path' => $path]);
        return false;
    }
}

function ensure_data_store(): void
{
    try {
        if (!is_dir(SWARMLORD_DATA_DIR) && !@mkdir(SWARMLORD_DATA_DIR, 0775, true) && !is_dir(SWARMLORD_DATA_DIR)) {
            throw new RuntimeException('Unable to create data directory: ' . SWARMLORD_DATA_DIR);
        }

        if (!file_exists(SWARMLORD_ACCOUNTS_FILE)) {
            $seedAccounts = [
                [
                    'id' => 'acct_player_1',
                    'username' => SWARMLORD_TEST_USERNAME,
                    'email' => 'testlord@swarmlord.local',
                    'password_hash' => password_hash('test123', PASSWORD_DEFAULT),
                    'role' => 'player',
                    'status' => 'active',
                    'created_at' => date('c'),
                ],
            ];
            write_json_atomic(SWARMLORD_ACCOUNTS_FILE, $seedAccounts);
        }

        if (!file_exists(SWARMLORD_CHARACTERS_FILE)) {
            $seedChars = [
                [
                    'id' => 'char_1001',
                    'account_id' => 'acct_player_1',
                    'name' => 'Vaelen Dusk',
                    'archetype' => 'Broodbinder',
                    'level' => 3,
                    'xp' => 240,
                    'morality' => -15,
                    'world_seed' => 48291,
                    'swarm_cap' => 25,
                    'zone' => 'Ashen Hollow',
                    'pos_x' => 0.0,
                    'pos_y' => 0.0,
                    'pos_z' => 2.0,
                    'coat_hex' => '#5b21b6',
                    'accent_hex' => '#dc2626',
                ],
            ];
            write_json_atomic(SWARMLORD_CHARACTERS_FILE, $seedChars);
        }
    } catch (Throwable $e) {
        log_swarmlord_error('ensure_data_store', $e);
        throw $e;
    }
}

function read_json_store(string $path): array
{
    try {
        ensure_data_store();
        if (!file_exists($path)) {
            return [];
        }
        $raw = file_get_contents($path);
        if ($raw === false || trim($raw) === '') {
            return [];
        }
        $decoded = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
        return is_array($decoded) ? $decoded : [];
    } catch (Throwable $e) {
        log_swarmlord_error('read_json_store', $e, ['path' => $path]);
        throw $e;
    }
}

function h(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}