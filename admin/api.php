<?php
declare(strict_types=1);

require_once __DIR__ . '/../includes/characters.php';
require_once __DIR__ . '/../includes/layout.php';

$admin = require_admin_login();
if (($admin['role'] ?? '') !== 'admin') {
    http_response_code(403);
    exit('Administrator access required.');
}

$settingsPath = SWARMLORD_DATA_DIR . '/private/gemini_api.json';
$defaults = [
    'provider' => 'google_gemini',
    'enabled' => false,
    'base_url' => 'https://generativelanguage.googleapis.com',
    'api_version' => 'v1beta',
    'model' => 'gemini-2.5-flash',
    'timeout_seconds' => 180,
    'temperature' => 0.25,
    'top_p' => 0.9,
    'max_output_tokens' => 8192,
    'candidate_count' => 1,
    'response_mime_type' => 'text/plain',
];
$settings = $defaults;
if (is_file($settingsPath)) {
    $stored = json_decode((string)@file_get_contents($settingsPath), true);
    if (is_array($stored)) $settings = array_merge($defaults, $stored);
}
$hasKey = !empty($settings['api_key']);
$message = '';
$error = '';
$testResult = null;

function gemini_api_save(array $data, string $path): bool
{
    $dir = dirname($path);
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) return false;
    if (!write_json_atomic($path, $data)) return false;
    @chmod($path, 0600);
    @chmod($dir, 0700);
    return true;
}

function gemini_api_test(array $cfg): array
{
    if (!function_exists('curl_init')) return ['ok' => false, 'message' => 'PHP cURL extension is not enabled.'];
    $key = trim((string)($cfg['api_key'] ?? ''));
    if ($key === '') return ['ok' => false, 'message' => 'No API key is saved. Enter your Gemini API key first.'];
    $base = rtrim((string)($cfg['base_url'] ?? ''), '/');
    $version = (string)($cfg['api_version'] ?? 'v1beta');
    $model = (string)($cfg['model'] ?? '');
    if (!preg_match('#^https://generativelanguage\.googleapis\.com$#i', $base)
        || !in_array($version, ['v1', 'v1beta'], true)
        || !preg_match('/^[a-zA-Z0-9._-]{2,100}$/', $model)) {
        return ['ok' => false, 'message' => 'The Gemini endpoint, API version, or model ID is invalid.'];
    }
    $url = $base . '/' . $version . '/models/' . rawurlencode($model) . ':generateContent';
    $body = [
        'contents' => [[ 'role' => 'user', 'parts' => [[ 'text' => 'Reply with exactly: SWARMLORD GEMINI CONNECTION OK' ]] ]],
        'generationConfig' => [
            'temperature' => 0,
            'maxOutputTokens' => 64,
            'candidateCount' => 1,
        ],
    ];
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'x-goog-api-key: ' . $key],
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_SLASHES),
        CURLOPT_CONNECTTIMEOUT => 15,
        CURLOPT_TIMEOUT => max(15, min(300, (int)($cfg['timeout_seconds'] ?? 180))),
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
    ]);
    $response = curl_exec($ch);
    $curlError = curl_error($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($response === false) return ['ok' => false, 'message' => 'Connection failed: ' . ($curlError ?: 'Unknown cURL error')];
    $decoded = json_decode((string)$response, true);
    if ($status < 200 || $status >= 300) {
        $apiMessage = is_array($decoded) ? (string)($decoded['error']['message'] ?? 'Google returned an API error.') : 'Google returned an unreadable response.';
        return ['ok' => false, 'message' => 'Gemini HTTP ' . $status . ': ' . substr($apiMessage, 0, 700)];
    }
    $text = (string)($decoded['candidates'][0]['content']['parts'][0]['text'] ?? '');
    if ($text === '') return ['ok' => false, 'message' => 'Google accepted the request but returned no text candidate. Check model access and API usage limits.'];
    return ['ok' => true, 'message' => 'Gemini connection successful. Model response: ' . trim($text)];
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    swarmlord_require_csrf();
    $action = (string)($_POST['action'] ?? 'save');
    $next = $settings;
    $next['provider'] = 'google_gemini';
    $next['enabled'] = isset($_POST['enabled']);
    $baseUrl = rtrim(trim((string)($_POST['base_url'] ?? $defaults['base_url'])), '/');
    $version = trim((string)($_POST['api_version'] ?? 'v1beta'));
    $model = trim((string)($_POST['model'] ?? $defaults['model']));
    $timeout = (int)($_POST['timeout_seconds'] ?? 180);
    $temperature = (float)($_POST['temperature'] ?? 0.25);
    $topP = (float)($_POST['top_p'] ?? 0.9);
    $maxTokens = (int)($_POST['max_output_tokens'] ?? 8192);
    $candidateCount = (int)($_POST['candidate_count'] ?? 1);
    $responseMime = trim((string)($_POST['response_mime_type'] ?? 'text/plain'));
    $newKey = trim((string)($_POST['api_key'] ?? ''));

    if (!preg_match('#^https://generativelanguage\.googleapis\.com$#i', $baseUrl)) $error = 'Use the official HTTPS Gemini API endpoint: https://generativelanguage.googleapis.com';
    elseif (!in_array($version, ['v1', 'v1beta'], true)) $error = 'API version must be v1 or v1beta.';
    elseif (!preg_match('/^[a-zA-Z0-9._-]{2,100}$/', $model)) $error = 'Enter a valid Gemini model ID.';
    elseif ($timeout < 15 || $timeout > 300) $error = 'Request timeout must be between 15 and 300 seconds.';
    elseif ($temperature < 0 || $temperature > 2) $error = 'Temperature must be between 0 and 2.';
    elseif ($topP < 0 || $topP > 1) $error = 'Top P must be between 0 and 1.';
    elseif ($maxTokens < 256 || $maxTokens > 65536) $error = 'Maximum output tokens must be between 256 and 65536.';
    elseif ($candidateCount < 1 || $candidateCount > 4) $error = 'Candidate count must be between 1 and 4.';
    elseif (!in_array($responseMime, ['text/plain', 'application/json'], true)) $error = 'Choose a supported response MIME type.';

    if ($error === '') {
        $next = array_merge($next, [
            'base_url' => $baseUrl,
            'api_version' => $version,
            'model' => $model,
            'timeout_seconds' => $timeout,
            'temperature' => $temperature,
            'top_p' => $topP,
            'max_output_tokens' => $maxTokens,
            'candidate_count' => $candidateCount,
            'response_mime_type' => $responseMime,
        ]);
        if ($newKey !== '') $next['api_key'] = $newKey;
        if (isset($_POST['clear_api_key'])) unset($next['api_key']);
        if ($next['enabled'] && empty($next['api_key'])) $error = 'Enter an API key before enabling Gemini.';
    }

    if ($error === '') {
        if (!gemini_api_save($next, $settingsPath)) {
            $error = 'Could not save Gemini settings. Check that the web server can write to the data directory.';
        } else {
            $settings = $next;
            $hasKey = !empty($settings['api_key']);
            if ($action === 'test') {
                $testResult = gemini_api_test($settings);
                $message = $testResult['ok'] ? 'Settings saved and connection verified.' : 'Settings saved, but the connection test failed.';
            } else {
                $message = 'Gemini API settings saved.';
            }
            if (function_exists('append_audit_log')) {
                append_audit_log((string)($admin['username'] ?? 'admin'), 'ADMIN_GEMINI_SETTINGS', $action === 'test' ? 'Saved settings and tested Gemini connection' : 'Updated Gemini API settings');
            }
        }
    }
}

render_header('API Settings — Admin', 'admin', '../public/');
?>
<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
  <div><h1 class="h3 mb-1">API Configuration</h1><div class="text-secondary small">Configure external AI services used by SwarmLord's administrative asset tools.</div></div>
  <a class="btn btn-sm btn-outline-light" href="index.php">Admin Backend</a>
</div>
<?php if ($message !== ''): ?><div class="alert alert-success"><?= h($message) ?></div><?php endif; ?>
<?php if ($error !== ''): ?><div class="alert alert-danger"><?= h($error) ?></div><?php endif; ?>
<?php if (is_array($testResult)): ?><div class="alert <?= $testResult['ok'] ? 'alert-success' : 'alert-warning' ?>"><?= h($testResult['message']) ?></div><?php endif; ?>

<form method="post" class="card bg-dark border-secondary">
  <div class="card-header d-flex justify-content-between align-items-center"><span class="fw-semibold">Google Gemini</span><span class="badge <?= $hasKey ? 'bg-success' : 'bg-warning text-dark' ?>"><?= $hasKey ? 'API key saved' : 'API key not configured' ?></span></div>
  <div class="card-body">
    <?= swarmlord_csrf_field() ?>
    <input type="hidden" name="action" value="save">
    <div class="form-check form-switch mb-4">
      <input class="form-check-input" type="checkbox" id="gemini_enabled" name="enabled" value="1" <?= !empty($settings['enabled']) ? 'checked' : '' ?>>
      <label class="form-check-label" for="gemini_enabled">Enable Gemini for AI-assisted asset generation</label>
      <div class="form-text">This enables the integration setting; it does not trigger AI requests until an admin tool uses it.</div>
    </div>
    <h2 class="h6 text-info text-uppercase mb-3">Authentication &amp; Endpoint</h2>
    <div class="row g-3 mb-4">
      <div class="col-md-6"><label class="form-label" for="api_provider">Provider</label><input class="form-control" id="api_provider" value="Google Gemini API" readonly><div class="form-text">Provider is fixed to Gemini for this initial integration.</div></div>
      <div class="col-md-6"><label class="form-label" for="api_key">Gemini API key</label><input class="form-control" type="password" id="api_key" name="api_key" value="" autocomplete="new-password" placeholder="<?= $hasKey ? 'Saved — leave blank to keep current key' : 'Paste your Google AI Studio API key' ?>"><div class="form-text"><?= $hasKey ? 'A key is stored. It is never sent back to the browser.' : 'The key is stored server-side and never exposed to game clients.' ?></div></div>
      <div class="col-md-6"><label class="form-label" for="base_url">API base URL</label><input class="form-control" id="base_url" name="base_url" value="<?= h((string)$settings['base_url']) ?>" required></div>
      <div class="col-md-3"><label class="form-label" for="api_version">API version</label><select class="form-select" id="api_version" name="api_version"><?php foreach (['v1beta','v1'] as $v): ?><option value="<?= h($v) ?>" <?= $settings['api_version'] === $v ? 'selected' : '' ?>><?= h($v) ?></option><?php endforeach; ?></select></div>
      <div class="col-md-3"><label class="form-label" for="model">Model ID</label><input class="form-control" id="model" name="model" value="<?= h((string)$settings['model']) ?>" required></div>
      <div class="col-md-6"><label class="form-label" for="timeout_seconds">Request timeout (seconds)</label><input class="form-control" type="number" id="timeout_seconds" name="timeout_seconds" min="15" max="300" value="<?= (int)$settings['timeout_seconds'] ?>"></div>
      <div class="col-md-6 d-flex align-items-end"><div class="form-check"><input class="form-check-input" type="checkbox" id="clear_api_key" name="clear_api_key" value="1"><label class="form-check-label" for="clear_api_key">Remove the currently saved API key</label></div></div>
    </div>
    <h2 class="h6 text-info text-uppercase mb-3">Generation Defaults</h2>
    <div class="row g-3">
      <div class="col-md-3"><label class="form-label" for="temperature">Temperature</label><input class="form-control" type="number" step="0.05" min="0" max="2" id="temperature" name="temperature" value="<?= h((string)$settings['temperature']) ?>"><div class="form-text">Lower values favour consistent code.</div></div>
      <div class="col-md-3"><label class="form-label" for="top_p">Top P</label><input class="form-control" type="number" step="0.05" min="0" max="1" id="top_p" name="top_p" value="<?= h((string)$settings['top_p']) ?>"></div>
      <div class="col-md-3"><label class="form-label" for="max_output_tokens">Maximum output tokens</label><input class="form-control" type="number" min="256" max="65536" step="256" id="max_output_tokens" name="max_output_tokens" value="<?= (int)$settings['max_output_tokens'] ?>"><div class="form-text">Allows longer Blender Python scripts.</div></div>
      <div class="col-md-3"><label class="form-label" for="candidate_count">Candidate count</label><input class="form-control" type="number" min="1" max="4" id="candidate_count" name="candidate_count" value="<?= (int)$settings['candidate_count'] ?>"></div>
      <div class="col-md-6"><label class="form-label" for="response_mime_type">Response format</label><select class="form-select" id="response_mime_type" name="response_mime_type"><option value="text/plain" <?= $settings['response_mime_type'] === 'text/plain' ? 'selected' : '' ?>>Text (Python source / instructions)</option><option value="application/json" <?= $settings['response_mime_type'] === 'application/json' ? 'selected' : '' ?>>JSON (structured responses)</option></select></div>
    </div>
  </div>
  <div class="card-footer d-flex flex-wrap justify-content-between gap-2">
    <div class="small text-secondary align-self-center">Settings are stored under data/private and are not publicly downloadable.</div>
    <div class="d-flex gap-2"><button type="submit" class="btn btn-outline-info" onclick="this.form.querySelector('[name=action]').value='test'">Save &amp; Test Connection</button><button type="submit" class="btn btn-success" onclick="this.form.querySelector('[name=action]').value='save'">Save Settings</button></div>
  </div>
</form>
<?php render_footer('../public/'); ?>
