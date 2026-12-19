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
                // Honor the role stored on the account. The development quick-login
                // helper below remains explicitly player-only.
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
            // "index.php" is correct from public routes, but from /admin/index.php
            // it resolves back to the protected admin page and creates a redirect loop.
            $scriptDirectory = str_replace('\\\\', '/', dirname((string)($_SERVER['SCRIPT_NAME'] ?? '')));
            $loginTarget = basename($scriptDirectory) === 'admin'
                ? '../public/index.php'
                : 'index.php';
            header('Location: ' . $loginTarget, true, 302);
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
                    // Password-authenticated accounts retain their configured role.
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
/**
 * Render a branded 403 response instead of the browser's plain-text/white error page.
 * This is intentionally self-contained so it works from nested admin routes.
 */
function swarmlord_render_access_denied(): never
{
    http_response_code(403);
    header('Content-Type: text/html; charset=utf-8');
    $homeUrl = '../public/index.php';
    $logoutUrl = '../public/logout.php';
    echo '<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Access Restricted — ' . htmlspecialchars(APP_NAME, ENT_QUOTES, 'UTF-8') . '</title>
<style>
:root{color-scheme:dark;--bg:#090b10;--panel:rgba(20,24,32,.94);--line:rgba(196,163,93,.24);--gold:#d4ad62;--muted:#a7adb8}
*{box-sizing:border-box}
html,body{min-height:100%;margin:0}
body{display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at 50% 0%,#252333 0%,#11141c 42%,var(--bg) 78%);color:#f2f0eb;font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}
.card{width:min(100%,560px);padding:clamp(28px,6vw,52px);text-align:center;background:var(--panel);border:1px solid var(--line);border-radius:18px;box-shadow:0 24px 80px #0009, inset 0 1px #ffffff0a}
.mark{display:grid;place-items:center;width:76px;height:76px;margin:0 auto 24px;border:1px solid #d4ad6255;border-radius:50%;color:var(--gold);font-size:34px;background:#d4ad6210}
.eyebrow{margin:0 0 8px;color:var(--gold);font-size:12px;font-weight:700;letter-spacing:.2em;text-transform:uppercase}
h1{margin:0 0 12px;font-size:clamp(27px,5vw,36px);line-height:1.15}
p{margin:0 auto;color:var(--muted);max-width:420px}
.actions{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:30px}
a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:650}
.primary{background:var(--gold);color:#17140e}
.secondary{border:1px solid #ffffff2b;color:#e9e7e2}
a:focus-visible{outline:3px solid #fff;outline-offset:3px}
.code{margin-top:28px;color:#737b89;font-size:12px;letter-spacing:.12em}
</style>
</head>
<body>
<main class="card" role="main">
<div class="mark" aria-hidden="true">⌑</div>
<p class="eyebrow">403 · Access restricted</p>
<h1>You can’t access this area</h1>
<p>Your account is signed in, but it doesn’t have permission to view this page. If you believe this is a mistake, sign in with an administrator account or contact the server administrator.</p>
<div class="actions">
<a class="primary" href="' . $homeUrl . '">Return to SwarmLord</a>
<a class="secondary" href="' . $logoutUrl . '">Sign out</a>
</div>
<div class="code">SWARMLORD · AUTHORIZATION REQUIRED</div>
</main>
</body>
</html>';
    exit;
}

function require_admin_login(): array
{
    $user = require_login();
    if (($user['role'] ?? '') !== 'admin') {
        swarmlord_render_access_denied();
    }
    return $user;
}
