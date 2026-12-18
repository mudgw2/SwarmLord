// Smoky-glass ARPG HUD; reads the active character record and exposes only stats currently modeled by SwarmLord.
export function initArpgHud(config = {}) {
  const root = document.getElementById('sl-arpg-hud');
  if (!root) return null;
  const stats = config.stats && typeof config.stats === 'object' ? config.stats : {};
  const hpMax = Math.max(1, Number(stats.max_hp ?? 100));
  const hp = Math.max(0, Math.min(hpMax, Number(stats.hp ?? hpMax)));
  const level = Math.max(1, Number(config.level ?? 1));
  const xp = Math.max(0, Number(config.xp ?? 0));
  const nextLevelXp = Math.max(100, level * 100);
  const staminaMax = 100;
  let stamina = staminaMax;
  let last = performance.now();
  const $ = (id) => root.querySelector('#' + id);
  const hpFill = $('sl-hp-fill'), staminaFill = $('sl-stamina-fill');
  const hpValue = $('sl-hp-value'), staminaValue = $('sl-stamina-value');
  const xpFill = $('sl-xp-fill');
  if (hpFill) hpFill.style.height = (hp / hpMax * 100) + '%';
  if (hpValue) hpValue.textContent = hp + ' / ' + hpMax;
  if (xpFill) xpFill.style.width = (xp % nextLevelXp / nextLevelXp * 100) + '%';
  const timeToggle = $('sl-time-toggle');
  timeToggle?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('swarmlord:toggle-day-night')));
  const panel = $('sl-character-panel');
  const toggle = $('sl-character-toggle');
  const setPanel = (open) => { panel?.classList.toggle('open', open); toggle?.setAttribute('aria-expanded', String(open)); };
  toggle?.addEventListener('click', () => setPanel(!panel?.classList.contains('open')));
  const keyHandler = (event) => {
    if (event.code === 'KeyC' && !['INPUT','TEXTAREA','SELECT'].includes(event.target?.tagName)) {
      event.preventDefault(); setPanel(!panel?.classList.contains('open'));
    }
  };
  window.addEventListener('keydown', keyHandler);
  const movement = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space']);
  const held = new Set();
  const down = e => { if (movement.has(e.code)) held.add(e.code); };
  const up = e => held.delete(e.code);
  window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', () => held.clear());
  let raf = 0;
  const tick = now => {
    const dt = Math.min(.08, Math.max(0, (now-last)/1000)); last = now;
    const moving = [...held].some(k => k !== 'ShiftLeft' && k !== 'ShiftRight');
    const sprinting = held.has('ShiftLeft') || held.has('ShiftRight');
    stamina = Math.max(0, Math.min(staminaMax, stamina + (moving && sprinting ? -25 : moving ? -9 : 18) * dt));
    if (staminaFill) staminaFill.style.height = (stamina/staminaMax*100) + '%';
    if (staminaValue) staminaValue.textContent = Math.round(stamina) + ' / 100';
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return { dispose(){ cancelAnimationFrame(raf); window.removeEventListener('keydown',keyHandler); window.removeEventListener('keydown',down); window.removeEventListener('keyup',up); } };
}
