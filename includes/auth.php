<?php
declare(strict_types=1);

/**
 * Session and account helpers for Swarmlord.
 */

require_once __DIR__ . '/../config/config.php';

function current_user(): ?array
{
    try {
        $userId = $_SESSION['user_id'] ?? null;
        if (!is_string($userId) || $userId === '') {
            return null;
        }
        foreach (read_json_store(SWARMLORD_ACCOUNTS_FILE) as $acct) {
            if ((string)($acct['id'] ?? '') === $userId) {
                if (strtolower((string)($acct['status'] ?? 'active')) !== 'active') { unset($_SESSION['user_id']); return null; }
                if (strcasecmp((string)($acct['username'] ?? ''), SWARMLORD_TEST_USERNAME) === 0) $acct['role'] = 'player';
                return $acct;
            }
        }
        return null;
    } catch (Throwable $e) {
        log_swarmlord_error('current_user', $e);
        return null;
    }
}

function require_login(): array
{
    try {
        $user = current_user();
        if (!$user) {
            header('Location: index.php');
            exit;
        }
        return $user;
    } catch (Throwable $e) {
        log_swarmlord_error('require_login', $e);
        throw $e;
    }
}

function autologin_test_account(): array
{
    try {
        if (!SWARMLORD_AUTOLOGIN_ENABLED) {
            return ['ok' => false, 'error' => 'Auto-login is disabled in config.php.'];
        }
        foreach (read_json_store(SWARMLORD_ACCOUNTS_FILE) as $acct) {
            if (strcasecmp((string)($acct['username'] ?? ''), SWARMLORD_TEST_USERNAME) === 0 && strtolower((string)($acct['status'] ?? 'active')) === 'active' && ($acct['role'] ?? 'player') !== 'admin') {
                session_regenerate_id(true);
                $_SESSION['user_id'] = $acct['id'];
                return ['ok' => true, 'user' => $acct];
            }
        }
        throw new RuntimeException('Test account not found: ' . SWARMLORD_TEST_USERNAME);
    } catch (Throwable $e) {
        log_swarmlord_error('autologin_test_account', $e);
        return ['ok' => false, 'error' => 'Auto-login error logged.'];
    }
}

function dev_quick_login_test_account(): array
{
    try {
        if (!defined('SWARMLORD_DEV_QUICK_LOGIN_ENABLED') || SWARMLORD_DEV_QUICK_LOGIN_ENABLED !== true) {
            return ['ok' => false, 'error' => 'Development quick login is disabled. Enable SWARMLORD_DEV_QUICK_LOGIN_ENABLED in config/config.php for local testing.'];
        }
        foreach (read_json_store(SWARMLORD_ACCOUNTS_FILE) as $acct) {
            if (strcasecmp((string)($acct['username'] ?? ''), SWARMLORD_TEST_USERNAME) !== 0) {
                continue;
            }
            if (strtolower((string)($acct['status'] ?? 'active')) !== 'active') {
                return ['ok' => false, 'error' => 'The test account is inactive.'];
            }
            // This shortcut can never grant administrator privileges.
            $acct['role'] = 'player';
            session_regenerate_id(true);
            $_SESSION['user_id'] = (string)($acct['id'] ?? '');
            return ['ok' => true, 'user' => $acct];
        }
        return ['ok' => false, 'error' => 'Test account not found.'];
    } catch (Throwable $e) {
        log_swarmlord_error('dev_quick_login_test_account', $e);
        return ['ok' => false, 'error' => 'Development quick login failed; see application logs.'];
    }
}

function login_user(string $username, string $password): array
{
    try {
        $username = trim($username);
        if ($username === '' || $password === '') {
            return ['ok' => false, 'error' => 'Username and password are required.'];
        }
        foreach (read_json_store(SWARMLORD_ACCOUNTS_FILE) as $acct) {
            if (strcasecmp((string)($acct['username'] ?? ''), $username) === 0) {
                if (strtolower((string)($acct['status'] ?? 'active')) !== 'active') return ['ok' => false, 'error' => 'This account is inactive.'];
                if (password_verify($password, (string)($acct['password_hash'] ?? ''))) {
                    session_regenerate_id(true);
                    $_SESSION['user_id'] = $acct['id'];
                    if (strcasecmp((string)($acct['username'] ?? ''), SWARMLORD_TEST_USERNAME) === 0) $acct['role'] = 'player';
                    return ['ok' => true, 'user' => $acct];
                }
            }
        }
        return ['ok' => false, 'error' => 'Invalid username or password.'];
    } catch (Throwable $e) {
        log_swarmlord_error('login_user', $e, ['username' => $username]);
        return ['ok' => false, 'error' => 'Login error logged.'];
    }
}

function register_account(string $username, string $password, string $email = ''): array
{
    try {
        $username = trim($username);
        if (strlen($username) < 3 || strlen($username) > 24) {
            return ['ok' => false, 'error' => 'Username must be 3–24 characters.'];
        }
        if (strlen($password) < 4) {
            return ['ok' => false, 'error' => 'Password must be at least 4 characters.'];
        }
        $accounts = read_json_store(SWARMLORD_ACCOUNTS_FILE);
        foreach ($accounts as $acct) {
            if (strcasecmp((string)($acct['username'] ?? ''), $username) === 0) {
                return ['ok' => false, 'error' => 'Account name already taken.'];
            }
        }
        $newAcct = [
            'id' => 'acct_' . bin2hex(random_bytes(5)),
            'username' => $username,
            'email' => trim($email) !== '' ? trim($email) : ($username . '@swarmlord.local'),
            'password_hash' => password_hash($password, PASSWORD_DEFAULT),
            'role' => 'player',
            'status' => 'active',
            'created_at' => date('c'),
        ];
        $accounts[] = $newAcct;
        if (!write_json_atomic(SWARMLORD_ACCOUNTS_FILE, $accounts)) {
            throw new RuntimeException('Failed writing accounts.json');
        }
        session_regenerate_id(true);
        $_SESSION['user_id'] = $newAcct['id'];
        return ['ok' => true, 'user' => $newAcct];
    } catch (Throwable $e) {
        log_swarmlord_error('register_account', $e, ['username' => $username]);
        return ['ok' => false, 'error' => 'Registration error logged.'];
    }
}
function require_admin_login(): array
{
    $user = require_login();
    if (($user['role'] ?? '') !== 'admin') { http_response_code(403); exit('Forbidden'); }
    return $user;
}
