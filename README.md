# Swarmlord — Self-Hosted Web Stack

Multi-file PHP, JavaScript, HTML, CSS, and Bootstrap 5 project structured for self-hosting.

## Folder Layout
- `config/config.php` — App constants, session initialization, and JSON persistence helpers.
- `includes/auth.php` — Sign in, test-account sign in, registration, and logout helpers.
- `includes/characters.php` — Character creation, selection, state persistence, and deletion.
- `includes/layout.php` — Shared Bootstrap 5 navigation header and footer.
- `public/index.php` — Landing page, sign-in/registration forms, quick test-account button, and activity log.
- `public/roster.php` — Character roster list, live character preview canvas, character creation modal, and world entry.
- `public/world.php` — Active character 3D-projected ground movement (WASD), ground rally orders, and minion swarm simulation.
- `public/api/save_character.php` — JSON endpoint for saving character world coordinates.
- `public/assets/css/swarmlord.css` — Custom dark styling layered over Bootstrap 5.
- `public/assets/js/preview3d.js` — Character preview canvas animation.
- `public/assets/js/world3d.js` — Movement, rally orders, and minion separation loop.
- `admin/index.php` — Admin backend for account status/role management, character stat editing, and audit logs.
- `data/` — Auto-created writable JSON store (`accounts.json`, `characters.json`, `audit_log.json`).

## Engineering Rules

- **Required:** Read [docs/SWARMLORD_GOLDEN_RULES.md](docs/SWARMLORD_GOLDEN_RULES.md) before making code changes. It defines project-wide architecture, feature-preservation, terrain-placement, collision, and regression requirements.

## Self-Hosting Instructions
1. Extract the zip onto a PHP-capable web server (PHP 8.0+ recommended, e.g., Apache, Nginx + PHP-FPM, or `php -S localhost:8000 -t public`).
2. Ensure the `data/` directory (and parent folder) is writable by the web server user (`www-data`, etc.).
3. Point your document root to `public/` (or visit `public/index.php` and `admin/index.php`).
4. Default credentials:
   - Player test account: `testlord` / `test123` (or click **Quick Test Account Login**)
   - Admin account: `admin` / `admin123`
