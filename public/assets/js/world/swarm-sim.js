import { createPlayerRig } from './player-rig.js';
import { createMinionSwarm, MAX_TEST_MINIONS } from './minion-swarm.js';
import { createRallyAndCamera } from './rally-camera.js';

export { MAX_TEST_MINIONS };

export function createSwarmSimulation({
  scene,
  camera,
  canvas,
  groundMeshes,
  terrain,
  initialPos,
  initialMinionCount,
  minionCountInput,
  applyMinionCountBtn,
  add100MinionsBtn,
  rallyResetBtn,
  onMinionCountChange,
  onRallyChange,
  characterConfig = null,
  minionCatalog = null,
  modelsBaseUrl = './assets/models',
  glbUrl = './assets/models/core-humanoid.glb',
  minionGlbUrl = './assets/models/core-humanoid.glb',
  initialDisengagedTypes = [],
}) {
  const playerRig = createPlayerRig({
    scene,
    terrain,
    initialPos,
    characterConfig,
    glbUrl,
  });

  const rallyAndCamera = createRallyAndCamera({
    scene,
    camera,
    canvas,
    groundMeshes,
    terrain,
    playerGroup: playerRig.playerGroup,
    rallyResetBtn,
    onRallyChange,
  });

  const minionSwarm = createMinionSwarm({
    scene,
    terrain,
    playerGroup: playerRig.playerGroup,
    initialMinionCount,
    minionCountInput,
    applyMinionCountBtn,
    add100MinionsBtn,
    onMinionCountChange,
    characterConfig,
    minionCatalog,
    modelsBaseUrl,
    minionGlbUrl,
    initialDisengagedTypes,
    getTargetPosition: rallyAndCamera.getTargetPosition,
    hasExplicitRally: rallyAndCamera.hasExplicitRally,
  });

  let stepCounter = 0;

  function step(dt) {
    stepCounter += 1;
    const playerSpeed = rallyAndCamera.stepPlayerAndCamera(dt);
    playerRig.update(dt, playerSpeed, true);
    minionSwarm.step(dt, stepCounter);
  }

  return {
    playerGroup: playerRig.playerGroup,
    minions: minionSwarm.minions,
    getActiveMinionCount: minionSwarm.getActiveMinionCount,
    setMinionTypeDisengaged: minionSwarm.setMinionTypeDisengaged,
    getDisengagedMinionTypes: minionSwarm.getDisengagedMinionTypes,
    refreshMinionModels: minionSwarm.refreshMinionModels,
    resetRally: rallyAndCamera.resetRally,
    step,
    dispose() {
      minionSwarm.dispose();
      rallyAndCamera.dispose();
      playerRig.dispose();
    },
  };
}