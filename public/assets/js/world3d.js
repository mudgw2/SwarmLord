import * as THREE from 'three';
import { createTerrainModel } from './world/seed-terrain.js?v=20261218-ground-revision-1';
import { createVillage } from './world/village.js?v=20261218-npc-identity-separation-1';
import { createWorldStage, CHUNK_SIZE } from './world/chunk-stream.js?v=20261218-ground-revision-1';
import { createSwarmSimulation } from './world/swarm-sim.js?v=20261218-minion-visible-count-fix-2';
import { createHudAndMap } from './world/hud-map.js';
import { initMinionManagement } from './world/minion-management.js?v=20261218-minion-visible-count-fix-2';

const cfg = window.SWARMLORD_WORLD_CONFIG;
if (cfg) {
  const stage = document.getElementById('world-stage');
  const canvas = document.getElementById('world-canvas');
  const mapCanvas = document.getElementById('world-map-canvas');
  const mapWindow = document.getElementById('world-map-window');
  const mapTitlebar = document.getElementById('world-map-titlebar');
  const mapCloseBtn = document.getElementById('world-map-close');

  function setMapOpen(open) {
    if (!mapWindow) return;
    mapWindow.classList.toggle('is-open', open);
    mapWindow.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open && swarm?.playerGroup) {
      hud.renderWorldMap(swarm.playerGroup.position.x, swarm.playerGroup.position.z);
    }
  }

  function toggleWorldMap() {
    if (!mapWindow) return;
    setMapOpen(!mapWindow.classList.contains('is-open'));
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

  const saveBtn = document.getElementById('save-progress-btn');
  const rallyResetBtn = document.getElementById('rally-reset-btn');
  const minionCountInput = document.getElementById('minion-count-input');
  const applyMinionCountBtn = document.getElementById('apply-minion-count-btn');
  const add100MinionsBtn = document.getElementById('add-100-minions-btn');

  const terrain = createTerrainModel(cfg.world_seed);

  const worldStage = createWorldStage({
    stage,
    canvas,
    terrain,
    onDiscoveryChange: () => {
      hud.renderWorldMap(swarm.playerGroup.position.x, swarm.playerGroup.position.z);
    },
  });

  const startX = Number(cfg.pos_x) || 0;
  const startZ = Number(cfg.pos_z) || 0;

  const hud = createHudAndMap({
    mapCanvas,
    hudFps: document.getElementById('hud-fps'),
    hudPos: document.getElementById('hud-pos'),
    hudTier: document.getElementById('hud-tier'),
    hudXp: document.getElementById('hud-xp'),
    hudZone: document.getElementById('hud-zone'),
    hudChunks: document.getElementById('hud-chunks'),
    hudMapSeed: document.getElementById('hud-map-seed'),
    hudMinions: document.getElementById('hud-minions'),
    hudRally: document.getElementById('hud-rally'),
    saveStatus: document.getElementById('save-status'),
    terrain,
    discoveredChunks: worldStage.discoveredChunks,
    worldSeed: terrain.seed,
    initialDist: Math.hypot(startX, startZ),
  });

  const village = createVillage({ scene: worldStage.scene, terrain, glbUrl: './assets/models/core-humanoid.glb' });

  // Development diagnostic: show stable actor identity when the cursor is over an NPC/animal.
  const actorHoverTip = document.createElement('div');
  actorHoverTip.className = 'swarm-actor-hover-tip';
  Object.assign(actorHoverTip.style, { position: 'absolute', display: 'none', pointerEvents: 'none', zIndex: '120',
    padding: '6px 9px', borderRadius: '5px', background: 'rgba(8,12,18,.92)', color: '#e5edf5',
    font: '12px/1.35 monospace', whiteSpace: 'nowrap', boxShadow: '0 3px 12px rgba(0,0,0,.45)',
    transform: 'translate(12px,12px)' });
  stage.appendChild(actorHoverTip);
  const actorHoverRay = new THREE.Raycaster();
  const actorHoverNdc = new THREE.Vector2();
  function updateActorHover(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    actorHoverNdc.set(((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1);
    actorHoverRay.setFromCamera(actorHoverNdc, worldStage.camera);
    const hits = actorHoverRay.intersectObjects(village.pickTargets, true);
    let data = null;
    for (const hit of hits) {
      let node = hit.object;
      while (node && node !== village.root) {
        if (node.userData?.worldEntityId) { data = node.userData; break; }
        node = node.parent;
      }
      if (data) break;
    }
    if (!data) { actorHoverTip.style.display = 'none'; canvas.style.cursor = ''; return; }
    actorHoverTip.textContent = `${data.worldEntityId} · ${data.worldEntityLabel || data.worldEntityType}`;
    const stageRect = stage.getBoundingClientRect();
    actorHoverTip.style.left = `${event.clientX - stageRect.left}px`;
    actorHoverTip.style.top = `${event.clientY - stageRect.top}px`;
    actorHoverTip.style.display = 'block';
    canvas.style.cursor = 'help';
  }
  canvas.addEventListener('pointermove', updateActorHover);
  canvas.addEventListener('pointerleave', () => { actorHoverTip.style.display = 'none'; canvas.style.cursor = ''; });
  // Chunks (including their trees, rocks and bushes) load before the village.
  // Now that building/path/farm footprints are registered, purge overlaps.
  worldStage.pruneNaturalObjects();
  // The first terrain chunks were built before the village registered its
  // conformity modifiers. Rebuild their vertex heights now so the land itself
  // is cut/flattened beneath the farms and paths, not just the placed meshes.
  if (typeof worldStage.refreshGroundMeshes === 'function') {
    worldStage.refreshGroundMeshes();
  } else {
    // Compatibility fallback for a cached/older chunk-stream.js module.
    // Re-sample existing terrain vertices directly after conformity registration.
    for (const groundMesh of worldStage.groundMeshes || []) {
      const positions = groundMesh.geometry?.attributes?.position;
      if (!positions) continue;
      for (let i = 0; i < positions.count; i++) {
        positions.setY(i, terrain.getGroundHeight(positions.getX(i), positions.getZ(i)));
      }
      positions.needsUpdate = true;
      groundMesh.geometry.computeVertexNormals();
      groundMesh.geometry.computeBoundingSphere();
    }
  }

  const minionCatalog = Array.isArray(window.SWARMLORD_MINIONS) ? window.SWARMLORD_MINIONS : [];

  let minionManagement = null;
  const swarm = createSwarmSimulation({
    scene: worldStage.scene,
    camera: worldStage.camera,
    canvas,
    groundMeshes: worldStage.groundMeshes,
    getStealthOccluders: worldStage.getStealthOccluders,
    combatants: village.combatants,
    collisionWorld: village.collision,
    terrain,
    initialPos: { x: startX, z: startZ },
    minionCountInput,
    applyMinionCountBtn,
    add100MinionsBtn,
    rallyResetBtn,
    characterConfig: cfg,
    minionCatalog,
    modelsBaseUrl: './assets/models',
    glbUrl: './assets/models/core-humanoid.glb',
    onMinionCountChange: (count) => { hud.setMinionReadout(count); minionManagement?.refresh?.(); },
    onRallyChange: (label) => hud.setRallyReadout(label),
  });

  window.swarmSim = swarm;
  minionManagement = initMinionManagement({
    stage,
    minions: swarm.minions,
    characterId: cfg.id,
    csrfToken: cfg._csrf || '',
    onSelect: (minion) => swarm.selectMinion?.(minion?.id || null),
    onRankChange: (minion) => swarm.refreshMinionModel?.(minion.id),
  });
  window.SWARMLORD_MINION_MANAGEMENT = minionManagement;
  // Explicit bridge used by Inventory & Gear. This avoids relying on legacy
  // globals or guessing which simulation alias is active.
  window.SWARMLORD_REFRESH_PLAYER_GEAR = (nextCharacterConfig) =>
    swarm.refreshPlayerGear(nextCharacterConfig);

  // Expose a small tuning hook for world experimentation without requiring
  // another UI panel while the visual cycle is being evaluated.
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

  // Escape game menu. The menu pauses player simulation and the world clock,
  // while leaving the renderer alive so the panel remains responsive.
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
    if (Number.isFinite(savedVolume) && savedVolume >= 0 && savedVolume <= 100) volumeInput.value = String(savedVolume);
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
    const ratio = preset === 'performance' ? 0.75 : preset === 'balanced' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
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
    }
    const dayLength = Number(document.getElementById('world-setting-day-length')?.value);
    if (Number.isFinite(dayLength)) worldStage.setDayLengthMinutes(Math.max(2, Math.min(240, dayLength)));
  });

  const worldTimeHud = document.getElementById('hud-world-time');
  let worldTimeHudAccumulator = 0;
  worldStage.updateChunksAround(startX, startZ);
  hud.renderWorldMap(startX, startZ);

  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      hud.setSaveStatus('Saving...');
      try {
        const res = await fetch('api/save_character.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: cfg.id,
            pos_x: swarm.playerGroup.position.x,
            pos_y: swarm.playerGroup.position.y,
            pos_z: swarm.playerGroup.position.z,
            zone: terrain.getBiomeAt(swarm.playerGroup.position.x, swarm.playerGroup.position.z).name,
          }),
        });
        const data = await res.json();
        hud.setSaveStatus(
          data.ok
            ? 'Saved at ' + new Date().toLocaleTimeString()
            : 'Save failed: ' + (data.error || 'Unknown error')
        );
      } catch {
        hud.setSaveStatus('Network error saving progress');
      }
    });
  }

  // Chunk streaming only changes when the player crosses a chunk boundary.
  // Avoid scanning every loaded chunk on every animation frame.
  let lastChunkX = Math.floor(startX / CHUNK_SIZE);
  let lastChunkZ = Math.floor(startZ / CHUNK_SIZE);

  // requestAnimationFrame follows the active display's refresh cadence. Do not
  // add a 60 FPS timer or frame limiter here: that would waste 120/144 Hz displays.
  let previousFrameTime = 0;
  let perfWindowStart = 0;
  let perfFrames = 0;
  let stepMsSum = 0;
  let chunkMsSum = 0;
  let renderMsSum = 0;
  let frameIntervalSum = 0;
  let fastestFrameInterval = Infinity;
  let slowFrames = 0;

  function animate(timestamp) {
    requestAnimationFrame(animate);

    // RAF timestamps use the browser's monotonic frame clock. Reset after tab
    // suspension so returning to the game cannot produce a huge simulation step.
    const rawDt = previousFrameTime > 0
      ? Math.max(0, (timestamp - previousFrameTime) / 1000)
      : 0;
    previousFrameTime = timestamp;
    const dt = Math.min(rawDt, 0.05);

    if (document.hidden) return;

    hud.updateFps(rawDt);

    const t0 = performance.now();
    if (!gameMenuOpen) swarm.step(dt);
    const t1 = performance.now();
    const playerX = swarm.playerGroup.position.x;
    const playerZ = swarm.playerGroup.position.z;
    // Deformation may be registered after initial chunk creation. Keep the
    // rendered terrain synchronized without waiting for a chunk transition.
    worldStage.refreshGroundMeshesIfNeeded();
    const chunkX = Math.floor(playerX / CHUNK_SIZE);
    const chunkZ = Math.floor(playerZ / CHUNK_SIZE);
    if (chunkX !== lastChunkX || chunkZ !== lastChunkZ) {
      worldStage.updateChunksAround(playerX, playerZ);
      lastChunkX = chunkX;
      lastChunkZ = chunkZ;
    }
    const t2 = performance.now();
    if (!gameMenuOpen) {
      worldStage.updateDayNight(dt);
      village.update(dt, worldStage.getWorldTime().hours);
    }
    worldStage.updateSunTarget(swarm.playerGroup.position);
    worldTimeHudAccumulator += dt;
    if (worldTimeHud && worldTimeHudAccumulator >= 0.25) {
      worldTimeHudAccumulator = 0;
      const clock = worldStage.getWorldTime();
      syncTimeToggle();
      const phase = clock.hours >= 6 && clock.hours < 8 ? 'Dawn'
        : clock.hours >= 8 && clock.hours < 17 ? 'Day'
        : clock.hours >= 17 && clock.hours < 20 ? 'Dusk' : 'Night';
      worldTimeHud.textContent = `World Time: ${clock.label} · ${phase}`;
    }
    hud.updateTelemetry(swarm.playerGroup.position, swarm.getActiveMinionCount());
    worldStage.renderer.render(worldStage.scene, worldStage.camera);
    const t3 = performance.now();

    if (rawDt > 0) {
      const frameMs = rawDt * 1000;
      frameIntervalSum += frameMs;
      fastestFrameInterval = Math.min(fastestFrameInterval, frameMs);
      if (frameMs > 1000 / 144 * 1.5) slowFrames += 1;
    }
    stepMsSum += t1 - t0;
    chunkMsSum += t2 - t1;
    renderMsSum += t3 - t2;
    perfFrames += 1;

    if (!perfWindowStart) perfWindowStart = timestamp;
    if (timestamp - perfWindowStart >= 2000) {
      const elapsedSeconds = (timestamp - perfWindowStart) / 1000;
      const actualFps = perfFrames / elapsedSeconds;
      const averageFrameMs = frameIntervalSum / Math.max(1, perfFrames);
      const rafCadenceHz = fastestFrameInterval < Infinity
        ? 1000 / fastestFrameInterval
        : 0;
      const info = worldStage.renderer.info;
      const diagnostics = {
        fps: Number(actualFps.toFixed(1)),
        rafBestHz: Number(rafCadenceHz.toFixed(1)),
        averageFrameMs: Number(averageFrameMs.toFixed(2)),
        slowFrames: slowFrames,
        minions: swarm.getActiveMinionCount(),
        drawCalls: info.render.calls,
        triangles: info.render.triangles,
        stepMs: Number((stepMsSum / perfFrames).toFixed(2)),
        chunksMs: Number((chunkMsSum / perfFrames).toFixed(2)),
        renderSubmitMs: Number((renderMsSum / perfFrames).toFixed(2))
      };
      window.SWARMLORD_RENDER_DIAGNOSTICS = diagnostics;
      console.info('[SwarmRender]', diagnostics);

      perfWindowStart = timestamp;
      perfFrames = 0;
      stepMsSum = 0;
      chunkMsSum = 0;
      renderMsSum = 0;
      frameIntervalSum = 0;
      fastestFrameInterval = Infinity;
      slowFrames = 0;
    }
  }

  document.addEventListener('visibilitychange', () => {
    previousFrameTime = 0;
    perfWindowStart = 0;
  });

  requestAnimationFrame(animate);
}