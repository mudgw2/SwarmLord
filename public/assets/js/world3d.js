import * as THREE from 'three';
import { createTerrainModel } from './world/seed-terrain.js?v=20261218-ground-revision-1';
import { createVillage } from './world/village.js?v=20261218-sheep-original-mesh-2';
import { createWorldStage } from './world/chunk-stream.js?v=20261218-distant-world-gap-fix-1';
import { createSwarmSimulation } from './world/swarm-sim.js?v=20261218-hood-drape-mask-1';
import { createHudAndMap } from './world/hud-map.js';
import { initMinionManagement } from './world/minion-management.js?v=20261218-minion-spec-hero-1';
import { startWorldFrameLoop } from './world/frame-loop.js?v=20261219-frame-loop-module-1';
import { initWorldControls } from './world/world-controls.js?v=20261219-world-controls-module-1';

const cfg = window.SWARMLORD_WORLD_CONFIG;
if (cfg) {
  const stage = document.getElementById('world-stage');
  const canvas = document.getElementById('world-canvas');
  const mapCanvas = document.getElementById('world-map-canvas');
  const mapWindow = document.getElementById('world-map-window');
  const mapTitlebar = document.getElementById('world-map-titlebar');
  const mapCloseBtn = document.getElementById('world-map-close');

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
  Object.assign(actorHoverTip.style, { position: 'fixed', display: 'none', pointerEvents: 'none', zIndex: '120',
    padding: '6px 9px', borderRadius: '5px', background: 'rgba(8,12,18,.92)', color: '#e5edf5',
    font: '12px/1.35 monospace', whiteSpace: 'nowrap', boxShadow: '0 3px 12px rgba(0,0,0,.45)',
    transform: 'translate(12px,12px)' });
  document.body.appendChild(actorHoverTip);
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
    actorHoverTip.style.left = `${event.clientX}px`;
    actorHoverTip.style.top = `${event.clientY}px`;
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

  const worldControls = initWorldControls({ stage, worldStage, hud, getSwarm: () => swarm });

  startWorldFrameLoop({
    worldStage,
    hud,
    swarm,
    village,
    isPaused: worldControls.isPaused,
    syncTimeToggle: worldControls.syncTimeToggle,
    startX,
    startZ,
  });
}