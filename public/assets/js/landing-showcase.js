import * as THREE from 'three';
import { createTerrainModel } from './world/seed-terrain.js?v=20261218-ground-revision-1';
import { createVillage } from './world/village.js?v=20261218-npc-identity-separation-1';
import { createWorldStage } from './world/chunk-stream.js?v=20261218-distant-world-gap-fix-1';
import { createSwarmSimulation } from './world/swarm-sim.js?v=20261218-showcase-input-toggle-1';

const stage = document.getElementById('landing-world-stage');
const canvas = document.getElementById('landing-world-canvas');
const config = window.SWARMLORD_LANDING_CONFIG;
const minionCatalog = Array.isArray(window.SWARMLORD_LANDING_MINIONS)
  ? window.SWARMLORD_LANDING_MINIONS
  : [];

if (!stage || !canvas || !config) {
  console.error('[Swarmlord Landing] Showcase markup/configuration is missing.');
} else {
  let disposed = false;
  let previousFrame = 0;
  const terrain = createTerrainModel(Number(config.world_seed) || 1337);
  const world = createWorldStage({ stage, canvas, terrain });
  world.setWorldTime(12);

  // Build the same seeded starter settlement, NPCs, animals, props and terrain
  // used by the playable world. The landing view is a spectator, not a second
  // simplified mock scene.
  const village = createVillage({
    scene: world.scene,
    terrain,
    glbUrl: './assets/models/core-humanoid.glb',
  });
  world.pruneNaturalObjects();
  world.refreshGroundMeshes();
  world.updateChunksAround(0, 0);

  const showcaseCharacter = {
    ...config,
    gear: { ...(config.gear || {}) },
    inventory: [],
    minion_roster: Array.isArray(config.minion_roster) ? config.minion_roster : [],
  };

  // The live simulation creates the actual player rig and resolves each
  // minion's saved definition against the same admin catalog as gameplay.
  // Input and combat training props are disabled for this read-only showcase.
  const swarm = createSwarmSimulation({
    scene: world.scene,
    camera: world.camera,
    canvas: null,
    groundMeshes: world.groundMeshes,
    getStealthOccluders: world.getStealthOccluders,
    collisionWorld: village.collision,
    combatants: village.combatants,
    terrain,
    initialPos: { x: Number(config.pos_x) || 0, z: Number(config.pos_z) || 0 },
    minionCountInput: null,
    applyMinionCountBtn: null,
    add100MinionsBtn: null,
    rallyResetBtn: null,
    onMinionCountChange: null,
    onRallyChange: null,
    characterConfig: showcaseCharacter,
    minionCatalog,
    modelsBaseUrl: './assets/models',
    glbUrl: './assets/models/core-humanoid.glb',
    enableInput: false,
    showTrainingDummy: false,
  });

  const camera = world.camera;
  camera.fov = 48;
  camera.near = 0.1;
  camera.far = 9000;
  camera.updateProjectionMatrix();

  function animate(timestamp) {
    if (disposed) return;
    requestAnimationFrame(animate);
    const dt = previousFrame ? Math.min(0.05, Math.max(0, (timestamp - previousFrame) / 1000)) : 0;
    previousFrame = timestamp;
    if (document.hidden) return;

    swarm.step(dt);
    world.updateDayNight(dt);
    village.update(dt, world.getWorldTime().hours);
    world.updateSunTarget(swarm.playerGroup.position);
    world.updateDistantTerrainFade(dt);

    // A slow, elevated orbit gives a changing view of the actual settlement
    // while keeping the player and their small active swarm in frame.
    const seconds = timestamp * 0.001;
    const orbit = seconds * 0.035;
    const radius = 39;
    camera.position.set(
      Math.sin(orbit) * radius,
      17.5 + Math.sin(seconds * 0.075) * 0.9,
      Math.cos(orbit) * radius
    );
    camera.lookAt(0, 1.8, 0);
    world.renderer.render(world.scene, camera);
  }

  window.addEventListener('pagehide', () => {
    disposed = true;
    swarm.dispose();
    village.dispose();
    world.renderer.dispose();
  }, { once: true });

  requestAnimationFrame(animate);
}
