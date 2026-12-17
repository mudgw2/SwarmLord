import * as THREE from 'three';
import { createTerrainModel } from './world/seed-terrain.js';
import { createWorldStage } from './world/chunk-stream.js';
import { createSwarmSimulation } from './world/swarm-sim.js';
import { createHudAndMap } from './world/hud-map.js';

const cfg = window.SWARMLORD_WORLD_CONFIG;
if (cfg) {
  const stage = document.getElementById('world-stage');
  const canvas = document.getElementById('world-canvas');
  const mapCanvas = document.getElementById('world-map-canvas');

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

  const minionCatalog = Array.isArray(window.SWARMLORD_MINIONS) ? window.SWARMLORD_MINIONS : [];

  const swarm = createSwarmSimulation({
    scene: worldStage.scene,
    camera: worldStage.camera,
    canvas,
    groundMeshes: worldStage.groundMeshes,
    terrain,
    initialPos: { x: startX, z: startZ },
    initialMinionCount: Number(cfg.swarm_cap) || 20,
    minionCountInput,
    applyMinionCountBtn,
    add100MinionsBtn,
    rallyResetBtn,
    characterConfig: cfg,
    minionCatalog,
    modelsBaseUrl: './assets/models',
    glbUrl: './assets/models/core-humanoid.glb',
    onMinionCountChange: (count) => hud.setMinionReadout(count),
    onRallyChange: (label) => hud.setRallyReadout(label),
  });

  window.swarmSim = swarm;
  // Explicit bridge used by Inventory & Gear. This avoids relying on legacy
  // globals or guessing which simulation alias is active.
  window.SWARMLORD_REFRESH_PLAYER_GEAR = (nextCharacterConfig) =>
    swarm.refreshPlayerGear(nextCharacterConfig);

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

  const clock = new THREE.Clock();
  let perfFrames = 0;
  let stepMsSum = 0;
  let chunkMsSum = 0;
  let renderMsSum = 0;

  function animate() {
    requestAnimationFrame(animate);
    const rawDt = clock.getDelta();
    const dt = Math.min(rawDt, 0.05);

    hud.updateFps(rawDt);

    const t0 = performance.now();
    swarm.step(dt);
    const t1 = performance.now();
    worldStage.updateChunksAround(swarm.playerGroup.position.x, swarm.playerGroup.position.z);
    const t2 = performance.now();
    worldStage.updateSunTarget(swarm.playerGroup.position);
    hud.updateTelemetry(swarm.playerGroup.position, swarm.getActiveMinionCount());
    worldStage.renderer.render(worldStage.scene, worldStage.camera);
    const t3 = performance.now();

    stepMsSum += t1 - t0;
    chunkMsSum += t2 - t1;
    renderMsSum += t3 - t2;
    perfFrames += 1;

    if (perfFrames >= 60) {
      console.log(
        `[SwarmPerf n=${swarm.getActiveMinionCount()}] step=${(stepMsSum / perfFrames).toFixed(2)}ms | chunks=${(chunkMsSum / perfFrames).toFixed(2)}ms | render=${(renderMsSum / perfFrames).toFixed(2)}ms`
      );
      perfFrames = 0;
      stepMsSum = 0;
      chunkMsSum = 0;
      renderMsSum = 0;
    }
  }

  animate();
}