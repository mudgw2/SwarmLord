import { bootstrapWorld } from './world/world-bootstrap.js?v=20261219-live-character-sync-2';

// Keep this file as the stable browser entry point. All world construction,
// dependency wiring, and startup ordering live in the bootstrap module.
try {
  bootstrapWorld();
} catch (error) {
  console.error('[Swarmlord] World startup failed:', error);
  const stage = document.getElementById('world-stage');
  if (stage) {
    const notice = document.createElement('div');
    notice.className = 'world-runtime-alert';
    notice.setAttribute('role', 'alert');
    notice.textContent = 'World initialization failed. Check the browser console for details.';
    stage.appendChild(notice);
  }
}
