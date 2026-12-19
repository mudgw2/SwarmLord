<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/config.php';

function render_header(string $title, string $activeNav = 'landing', string $basePrefix = '', array $pageStyles = []): void {
    $user = current_user();
    ?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title><?= h($title) ?> — <?= h(APP_NAME) ?></title>
  <link href="<?= h($basePrefix) ?>assets/vendor/bootstrap/5.3.3/css/bootstrap.min.css" rel="stylesheet" />
  <link href="<?= h($basePrefix) ?>assets/css/swarmlord.css?v=20261218-silver-gold-glass-1" rel="stylesheet" />
  <?php foreach ($pageStyles as $pageStyle): ?>
    <link href="<?= h($basePrefix . ltrim((string)$pageStyle, '/')) ?>?v=20261219-css-extract-2" rel="stylesheet" />
  <?php endforeach; ?>
  <script type="importmap">
    {
      "imports": {
        "three": "./<?= h($basePrefix) ?>assets/vendor/three/0.170.0/build/three.module.js",
        "three/addons/": "./<?= h($basePrefix) ?>assets/vendor/three/0.170.0/examples/jsm/"
      }
    }
  </script>
</head>
<body class="bg-dark text-light">
<nav class="navbar navbar-expand-lg navbar-dark bg-black border-bottom border-secondary">
  <div class="container-fluid">
    <a class="navbar-brand fw-bold text-warning" href="<?= h($basePrefix) ?>index.php">
      SWARMLORD
    </a>
    <button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#slNav">
      <span class="navbar-toggler-icon"></span>
    </button>
    <div class="collapse navbar-collapse" id="slNav">
      <ul class="navbar-nav me-auto mb-2 mb-lg-0">
        <li class="nav-item">
          <a class="nav-link <?= $activeNav === 'landing' ? 'active' : '' ?>" href="<?= h($basePrefix) ?>index.php">Landing &amp; Login</a>
        </li>
        <li class="nav-item">
          <a class="nav-link <?= $activeNav === 'roster' ? 'active' : '' ?>" href="<?= h($basePrefix) ?><?= ($user && ($user['role'] ?? '') === 'admin') ? '../admin/index.php#tab-characters' : 'roster.php' ?>"<?= ($user && ($user['role'] ?? '') === 'admin') ? ' target="_blank" rel="noopener"' : '' ?>>Characters</a>
        </li>
        <li class="nav-item">
          <a class="nav-link <?= $activeNav === 'world' ? 'active' : '' ?>" href="<?= h($basePrefix) ?>world.php">3D World</a>
        </li>
        <?php if ($user && ($user['role'] ?? '') === 'admin'): ?>
          <li class="nav-item">
            <a class="nav-link text-info <?= $activeNav === 'admin' ? 'active' : '' ?>" href="<?= h($basePrefix) ?>../admin/index.php" target="_blank" rel="noopener">Admin Backend <span class="small opacity-75">(new tab)</span></a>
          </li>
          <li class="nav-item">
            <a class="nav-link text-warning <?= $activeNav === 'api' ? 'active' : '' ?>" href="<?= h($basePrefix) ?><?= $basePrefix === '../public/' ? '../admin/api.php' : 'admin/api.php' ?>" target="_blank" rel="noopener">API Settings</a>
          </li>
        <?php endif; ?>
      </ul>
      <div class="d-flex align-items-center gap-2">
        <?php if ($user): ?>
          <span class="badge bg-secondary">
            <?= h($user['username']) ?> (<?= h($user['role']) ?>)
          </span>
          <a class="btn btn-sm btn-outline-light" href="<?= h($basePrefix) ?>logout.php">Logout</a>
        <?php else: ?>
          <a class="btn btn-sm btn-outline-warning" href="<?= h($basePrefix) ?>index.php#login-card">Sign In</a>
        <?php endif; ?>
      </div>
    </div>
  </div>
</nav>
<main class="container py-4">
<?php
}

function render_footer(string $basePrefix = ''): void {
    ?>
</main>
<footer class="border-top border-secondary py-3 mt-5 text-center text-secondary small">
  <div class="container">
    <?= h(APP_NAME) ?> Self-Hosted Web Stack · PHP, JavaScript, HTML, CSS &amp; Bootstrap
  </div>
</footer>
<script src="<?= h($basePrefix) ?>assets/vendor/bootstrap/5.3.3/js/bootstrap.bundle.min.js"></script>
</body>
</html>
<?php
}