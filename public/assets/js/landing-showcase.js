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
  let travelTime = 0;
  const cameraRaycaster = new THREE.Raycaster();
  const cameraDirection = new THREE.Vector3();
  const cameraTarget = new THREE.Vector3();
  const desiredCamera = new THREE.Vector3();
  const cameraForward = new THREE.Vector3();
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

  // The showcase party continuously travels a gentle loop through the nearby
  // seeded landscape. The same simulation moves the minions in formation.
  const travelRadius = 23;
  const travelRate = 0.052;
  function advanceShowcaseParty(dt) {
    travelTime += dt;
    const phase = travelTime * travelRate;
    const nextX = travelRadius * Math.sin(phase);
    const nextZ = travelRadius * (1 - Math.cos(phase));
    const previousX = swarm.playerGroup.position.x;
    const previousZ = swarm.playerGroup.position.z;
    const resolved = village.collision?.resolvePosition
      ? village.collision.resolvePosition(previousX, previousZ, nextX, nextZ, 0.42)
      : { x: nextX, z: nextZ };
    const x = Number.isFinite(resolved?.x) ? resolved.x : nextX;
    const z = Number.isFinite(resolved?.z) ? resolved.z : nextZ;
    const groundY = terrain.getGroundHeight(x, z);
    swarm.playerGroup.position.set(x, groundY, z);
    const tangentX = Math.cos(phase);
    const tangentZ = Math.sin(phase);
    swarm.playerGroup.rotation.y = Math.atan2(tangentX, tangentZ);
    world.updateChunksAround(x, z);
  }

  // A trailing shoulder camera follows the party's heading. A terrain raycast
  // shortens the boom before a ridge, and a final ground-height check keeps it
  // above the local surface rather than inside a hill or below the landscape.
  function updateShowcaseCamera(dt) {
    const player = swarm.playerGroup;
    cameraForward.set(Math.sin(player.rotation.y), 0, Math.cos(player.rotation.y)).normalize();
    cameraTarget.set(player.position.x, player.position.y + 1.65, player.position.z);
    desiredCamera.copy(cameraTarget)
      .addScaledVector(cameraForward, -9.5)
      .add(new THREE.Vector3(0, 4.7, 0));

    cameraDirection.subVectors(desiredCamera, cameraTarget);
    const boomLength = cameraDirection.length();
    if (boomLength > 0.001) {
      cameraDirection.multiplyScalar(1 / boomLength);
      cameraRaycaster.set(cameraTarget, cameraDirection);
      cameraRaycaster.near = 0.35;
      cameraRaycaster.far = boomLength;
      const terrainHits = cameraRaycaster.intersectObjects(world.groundMeshes, false);
      if (terrainHits.length) {
        const safeLength = Math.max(3.2, terrainHits[0].distance - 1.15);
        desiredCamera.copy(cameraTarget).addScaledVector(cameraDirection, Math.min(boomLength, safeLength));
      }
    }

    const localGround = terrain.getGroundHeight(desiredCamera.x, desiredCamera.z);
    desiredCamera.y = Math.max(desiredCamera.y, localGround + 2.25);
    const blend = 1 - Math.exp(-Math.max(0, dt) * 5.5);
    camera.position.lerp(desiredCamera, blend);
    camera.lookAt(cameraTarget);
  }

  function animate(timestamp) {
    if (disposed) return;
    requestAnimationFrame(animate);
    const dt = previousFrame ? Math.min(0.05, Math.max(0, (timestamp - previousFrame) / 1000)) : 0;
    previousFrame = timestamp;
    if (document.hidden) return;

    advanceShowcaseParty(dt);
    swarm.step(dt);
    world.updateDayNight(dt);
    village.update(dt, world.getWorldTime().hours);
    world.updateSunTarget(swarm.playerGroup.position);
    world.updateDistantTerrainFade(dt);

    updateShowcaseCamera(dt);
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
