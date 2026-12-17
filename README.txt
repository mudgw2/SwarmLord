Swarmlord DEV QUICK LOGIN patch

Files:
- config/config.php
- includes/auth.php
- public/index.php

Install:
1. Back up these three files.
2. Extract this patch into the Swarmlord project root and overwrite the matching files.
3. Open config/config.php and change:
   define('SWARMLORD_DEV_QUICK_LOGIN_ENABLED', false);
   to:
   define('SWARMLORD_DEV_QUICK_LOGIN_ENABLED', true);
4. Use the new "DEV QUICK LOGIN — testlord (Player)" button on the login page.

SECURITY:
- The feature is OFF by default.
- Enable it only on a development/test deployment that is not publicly accessible.
- The shortcut always authenticates as the configured test account and forces player role.
- It never grants administrator privileges.
- Turn the setting back to false before exposing the site publicly.

Normal password login remains available. The supplied accounts.json hash verifies against testlord / test123; no data file needs to be overwritten.
