<?php
declare(strict_types=1);

/**
 * Backwards-compatible object catalog include.
 * The admin page/controller lives exclusively at admin/objects.php.
 * Public pages may safely include this file without rendering admin HTML.
 */
require_once __DIR__ . '/object_catalog.php';
