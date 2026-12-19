import { createTerrainModel } from './seed-terrain.js?v=20261218-ground-revision-1';
import { createVillage } from './village.js?v=20261218-sheep-original-mesh-2';
import { createWorldStage } from './chunk-stream.js?v=20261218-distant-world-gap-fix-1';
import { createSwarmSimulation } from './swarm-sim.js?v=20261218-hood-drape-mask-1';
import { createHudAndMap } from './hud-map.js?v=20261219-map-module-split-1';
import { initMinionManagement } from './minion-management.js?v=20261218-minion-spec-hero-1';
import { startWorldFrameLoop } from './frame-loop.js?v=20261219-frame-loop-module-1';
import { initWorldControls } from './world-controls.js?v=20261219-world-controls-module-1';
import { initActorHover } from './actor-hover.js?v=20261219-actor-hover-module-1';

export function bootstrapWorld(cfg = window.SWARMLORD_WORLD_CONFIG) {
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
  
    initActorHover({ canvas, camera: worldStage.camera, village });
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
  return Boolean(cfg);
}
