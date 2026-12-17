<?php
declare(strict_types=1);

$target = 'public/index.php';

if (!headers_sent()) {
    header('Location: ' . $target, true, 302);
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="refresh" content="0;url=public/index.php" />
  <title>Redirecting to Swarmlord</title>
</head>
<body>
  <p>Redirecting to <a href="public/index.php">public/index.php</a>...</p>
</body>
</html>
