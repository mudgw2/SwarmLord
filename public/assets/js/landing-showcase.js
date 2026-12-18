import * as THREE from 'three';
import { createTerrainModel } from './world/seed-terrain.js?v=20261218-ground-revision-1';
import { createWorldStage } from './world/chunk-stream.js?v=20261218-rolling-showcase-terrain-1';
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
  let previousTravelX = 0;
  let previousTravelZ = 0;
  const cameraRaycaster = new THREE.Raycaster();
  const cameraDirection = new THREE.Vector3();
  const cameraTarget = new THREE.Vector3();
  const desiredCamera = new THREE.Vector3();
  const cameraLift = new THREE.Vector3(0, 2.25, 0);
  const cameraForward = new THREE.Vector3();
  const generatedTerrain = createTerrainModel(Number(config.world_seed) || 1337);
  // Keep the showcase easy to traverse, but avoid the featureless test plane:
  // soften the production heightfield into broad rolling terrain, cap steep
  // peaks, and retain sparse biome-native details rather than dense obstacles.
  const terrain = Object.create(generatedTerrain);
  const showcaseGroundHeight = (x, z) => THREE.MathUtils.clamp(
    generatedTerrain.getGroundHeight(x, z) * 0.34,
    -1.4,
    4.8
  );
  terrain.getGroundHeight = showcaseGroundHeight;
  terrain.getGroundRenderHeight = showcaseGroundHeight;
  terrain.getBiomeAt = (x, z) => {
    const biome = generatedTerrain.getBiomeAt(x, z);
    return {
      ...biome,
      trees: Math.min(0.2, (biome.trees || 0) * 0.38),
      bushes: Math.min(0.24, (biome.bushes || 0) * 0.42),
      rocks: Math.min(0.2, (biome.rocks || 0) * 0.4),
    };
  };
  terrain.getWaterBodiesInBounds = () => [];
  terrain.getWaterLevelAt = () => null;
  terrain.isNaturalPlacementBlocked = () => false;
  terrain.addNaturalExclusion = () => null;
  terrain.addGroundConformity = () => null;

  const world = createWorldStage({ stage, canvas, terrain });
  world.setWorldTime(12);

  // Keep the real streamed chunk meshes and their lightweight natural detail,
  // but omit the settlement and all of its collision/combat actors.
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
    collisionWorld: null,
    minionCollisionWorld: { resolvePosition: (...args) => world.resolveNaturalMinionPosition(...args) },
    combatants: [],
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
    externalPlayerMotion: true,
  });

  const camera = world.camera;
  camera.fov = 58;
  camera.near = 0.1;
  camera.far = 9000;
  camera.updateProjectionMatrix();

  // A gently meandering forward expedition crosses many streamed chunks
  // rather than circling a tiny patch of terrain. The party follows the same
  // route and the camera stays behind the travel direction.
  const explorationSpeed = 3.1;
  function advanceShowcaseParty(dt) {
    travelTime += dt;
    const x = 24 * Math.sin(travelTime * 0.052) + 8 * Math.sin(travelTime * 0.019);
    const z = travelTime * explorationSpeed;
    const dx = x - previousTravelX;
    const dz = z - previousTravelZ;
    const distance = Math.hypot(dx, dz);
    const yaw = distance > 0.0001 ? Math.atan2(dx, dz) : swarm.playerGroup.rotation.y;
    const groundY = terrain.getGroundHeight(x, z);
    swarm.playerGroup.position.set(x, groundY, z);
    swarm.playerGroup.rotation.y = yaw;
    swarm.setShowcaseMotion(distance / Math.max(dt, 0.0001));
    previousTravelX = x;
    previousTravelZ = z;
    world.updateChunksAround(x, z);
  }

  // A trailing shoulder camera follows the party's heading. A terrain raycast
  // shortens the boom before a ridge, and a final ground-height check keeps it
  // above the local surface rather than inside a hill or below the landscape.
  function updateShowcaseCamera(dt) {
    const player = swarm.playerGroup;
    cameraForward.set(Math.sin(player.rotation.y), 0, Math.cos(player.rotation.y)).normalize();
    cameraTarget.set(player.position.x, player.position.y + 1.45, player.position.z);
    desiredCamera.copy(cameraTarget)
      .addScaledVector(cameraForward, -11.5)
      .add(cameraLift);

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
    world.updateSunTarget(swarm.playerGroup.position);
    world.updateDistantTerrainFade(dt);

    updateShowcaseCamera(dt);
    world.renderer.render(world.scene, camera);
  }

  window.addEventListener('pagehide', () => {
    disposed = true;
    swarm.dispose();
    world.renderer.dispose();
  }, { once: true });

  requestAnimationFrame(animate);
}
