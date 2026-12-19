/**
 * Binds the world map, pause menu, time, audio and graphics controls.
 * World simulation and rendering remain owned by their respective modules.
 */
export function initWorldControls({ stage, worldStage, hud, getSwarm = () => null }) {
  const mapWindow = document.getElementById('world-map-window');
  const mapTitlebar = document.getElementById('world-map-titlebar');
  const mapCloseBtn = document.getElementById('world-map-close');

  function setMapOpen(open) {
    if (!mapWindow) return;
    mapWindow.classList.toggle('is-open', open);
    mapWindow.setAttribute('aria-hidden', open ? 'false' : 'true');
    const swarm = getSwarm();
    if (open && swarm?.playerGroup) {
      hud.renderWorldMap(swarm.playerGroup.position.x, swarm.playerGroup.position.z);
    }
  }

  function toggleWorldMap() {
    if (mapWindow) setMapOpen(!mapWindow.classList.contains('is-open'));
  }

  function onWorldMapKeyDown(event) {
    const target = event.target;
    const tag = target?.tagName;
    if (event.code !== 'KeyM' || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
    event.preventDefault();
    toggleWorldMap();
  }
  window.addEventListener('keydown', onWorldMapKeyDown);
  mapCloseBtn?.addEventListener('click', () => setMapOpen(false));

  if (mapWindow && mapTitlebar) {
    let mapDrag = null;
    mapTitlebar.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button')) return;
      const rect = mapWindow.getBoundingClientRect();
      const stageRect = stage.getBoundingClientRect();
      const left = rect.left - stageRect.left;
      const top = rect.top - stageRect.top;
      mapWindow.style.transform = 'none';
      mapWindow.style.left = left + 'px';
      mapWindow.style.top = top + 'px';
      mapDrag = { x: event.clientX, y: event.clientY, left, top };
      mapTitlebar.setPointerCapture(event.pointerId);
    });
    mapTitlebar.addEventListener('pointermove', (event) => {
      if (!mapDrag) return;
      const maxLeft = Math.max(0, stage.clientWidth - mapWindow.offsetWidth);
      const maxTop = Math.max(0, stage.clientHeight - mapWindow.offsetHeight);
      mapWindow.style.left = Math.max(0, Math.min(maxLeft, mapDrag.left + event.clientX - mapDrag.x)) + 'px';
      mapWindow.style.top = Math.max(0, Math.min(maxTop, mapDrag.top + event.clientY - mapDrag.y)) + 'px';
    });
    const stopMapDrag = () => { mapDrag = null; };
    mapTitlebar.addEventListener('pointerup', stopMapDrag);
    mapTitlebar.addEventListener('pointercancel', stopMapDrag);
  }

  window.SWARMLORD_WORLD_CLOCK = {
    setTime: (hours) => worldStage.setWorldTime(hours),
    setDayLength: (minutes) => worldStage.setDayLengthMinutes(minutes),
    getState: () => worldStage.getWorldTime(),
  };

  const timeToggleIcon = document.getElementById('sl-time-icon');
  const timeTogglePhase = document.getElementById('sl-time-phase');
  function syncTimeToggle() {
    const hour = worldStage.getWorldTime().hours;
    const isDay = hour >= 6 && hour < 18;
    if (timeToggleIcon) timeToggleIcon.textContent = isDay ? '☀' : '☾';
    if (timeTogglePhase) timeTogglePhase.textContent = isDay ? 'DAY' : 'NIGHT';
    const button = document.getElementById('sl-time-toggle');
    if (button) button.title = isDay ? 'Switch to night' : 'Switch to day';
  }
  syncTimeToggle();
  window.addEventListener('swarmlord:toggle-day-night', () => {
    const hour = worldStage.getWorldTime().hours;
    worldStage.setWorldTime(hour >= 6 && hour < 18 ? 0 : 12);
    syncTimeToggle();
  });

  const gameMenu = document.getElementById('world-pause-menu');
  const gameMenuResume = document.getElementById('world-menu-resume');
  let gameMenuOpen = false;
  function setGameMenuOpen(open) {
    gameMenuOpen = Boolean(open);
    window.SWARMLORD_GAME_MENU_OPEN = gameMenuOpen;
    gameMenu?.classList.toggle('is-open', gameMenuOpen);
    gameMenu?.setAttribute('aria-hidden', gameMenuOpen ? 'false' : 'true');
    if (gameMenuOpen) {
      const time = worldStage.getWorldTime();
      const timeInput = document.getElementById('world-setting-time');
      if (timeInput) timeInput.value = time.label;
    }
  }
  function onGameMenuKeyDown(event) {
    if (event.code !== 'Escape' || event.repeat) return;
    event.preventDefault();
    event.stopPropagation();
    setGameMenuOpen(!gameMenuOpen);
  }
  window.addEventListener('keydown', onGameMenuKeyDown, true);
  gameMenuResume?.addEventListener('click', () => setGameMenuOpen(false));

  gameMenu?.querySelectorAll('[data-menu-section]').forEach((button) => {
    button.addEventListener('click', () => {
      const name = button.dataset.menuSection;
      gameMenu.querySelectorAll('[data-menu-panel]').forEach((section) => {
        section.classList.toggle('is-active', section.dataset.menuPanel === name);
      });
    });
  });

  const volumeInput = document.getElementById('world-audio-volume');
  const volumeValue = document.getElementById('world-audio-volume-value');
  if (volumeInput) {
    const savedVolume = Number(localStorage.getItem('swarmlord.masterVolume'));
    if (Number.isFinite(savedVolume) && savedVolume >= 0 && savedVolume <= 100) {
      volumeInput.value = String(savedVolume);
    }
    const updateVolume = () => {
      if (volumeValue) volumeValue.textContent = volumeInput.value + '%';
      localStorage.setItem('swarmlord.masterVolume', volumeInput.value);
      window.SWARMLORD_AUDIO_VOLUME = Number(volumeInput.value) / 100;
    };
    volumeInput.addEventListener('input', updateVolume);
    updateVolume();
  }

  const graphicsSelect = document.getElementById('world-graphics-quality');
  function applyGraphicsPreset(preset) {
    const ratio = preset === 'performance' ? 0.75
      : preset === 'balanced' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    worldStage.renderer.setPixelRatio(ratio);
    worldStage.renderer.setSize(stage.clientWidth, stage.clientHeight, false);
    worldStage.renderer.shadowMap.enabled = preset !== 'performance';
    localStorage.setItem('swarmlord.graphicsQuality', preset);
  }
  if (graphicsSelect) {
    const savedPreset = localStorage.getItem('swarmlord.graphicsQuality') || 'high';
    graphicsSelect.value = ['high', 'balanced', 'performance'].includes(savedPreset) ? savedPreset : 'high';
    applyGraphicsPreset(graphicsSelect.value);
    graphicsSelect.addEventListener('change', () => applyGraphicsPreset(graphicsSelect.value));
  }

  document.getElementById('world-setting-apply')?.addEventListener('click', () => {
    const timeValue = document.getElementById('world-setting-time')?.value || '12:00';
    const [hours, minutes] = timeValue.split(':').map(Number);
    if (Number.isFinite(hours) && Number.isFinite(minutes)) {
      worldStage.setWorldTime(hours + minutes / 60);
      syncTimeToggle();
    }
    const dayLength = Number(document.getElementById('world-setting-day-length')?.value);
    if (Number.isFinite(dayLength)) {
      worldStage.setDayLengthMinutes(Math.max(2, Math.min(240, dayLength)));
    }
  });

  return {
    isPaused: () => gameMenuOpen,
    syncTimeToggle,
    setMapOpen,
    setGameMenuOpen,
  };
}
