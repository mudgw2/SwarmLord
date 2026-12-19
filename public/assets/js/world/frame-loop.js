import { CHUNK_SIZE } from './chunk-stream.js?v=20261218-distant-world-gap-fix-1';

/**
 * Owns the world requestAnimationFrame loop and its performance diagnostics.
 * Rendering cadence is left to requestAnimationFrame; no fixed FPS cap is used.
 */
export function startWorldFrameLoop({
  worldStage,
  hud,
  swarm,
  village,
  isPaused = () => false,
  syncTimeToggle = () => {},
  startX = 0,
  startZ = 0,
}) {
  const worldTimeHud = document.getElementById('hud-world-time');
  let worldTimeHudAccumulator = 0;
  worldStage.updateChunksAround(startX, startZ);
  hud.renderWorldMap(startX, startZ);

  let lastChunkX = Math.floor(startX / CHUNK_SIZE);
  let lastChunkZ = Math.floor(startZ / CHUNK_SIZE);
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
    if (!isPaused()) swarm.step(dt);
    const t1 = performance.now();
    const playerX = swarm.playerGroup.position.x;
    const playerZ = swarm.playerGroup.position.z;
    worldStage.refreshGroundMeshesIfNeeded();
    const chunkX = Math.floor(playerX / CHUNK_SIZE);
    const chunkZ = Math.floor(playerZ / CHUNK_SIZE);
    if (chunkX !== lastChunkX || chunkZ !== lastChunkZ) {
      worldStage.updateChunksAround(playerX, playerZ);
      lastChunkX = chunkX;
      lastChunkZ = chunkZ;
    }
    const t2 = performance.now();
    if (!isPaused()) {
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
    worldStage.updateDistantTerrainFade(dt);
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
        slowFrames,
        minions: swarm.getActiveMinionCount(),
        drawCalls: info.render.calls,
        triangles: info.render.triangles,
        stepMs: Number((stepMsSum / perfFrames).toFixed(2)),
        chunksMs: Number((chunkMsSum / perfFrames).toFixed(2)),
        renderSubmitMs: Number((renderMsSum / perfFrames).toFixed(2)),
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
