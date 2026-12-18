import { CHUNK_SIZE } from './chunk-stream.js';

export function createHudAndMap({
  mapCanvas,
  hudFps,
  hudPos,
  hudTier,
  hudXp,
  hudZone,
  hudChunks,
  hudMapSeed,
  hudMinions,
  hudRally,
  saveStatus,
  terrain,
  discoveredChunks,
  worldSeed,
  initialDist
}) {
  const mapCtx = mapCanvas ? mapCanvas.getContext('2d') : null;

  if (hudMapSeed) {
    hudMapSeed.textContent = `#${worldSeed}`;
  }

  let fpsFrames = 0;
  let fpsAccum = 0;
  let bestObservedFrameMs = Infinity;
  let maxDistReached = Number(initialDist) || 0;
  let frontierXp = Math.floor(maxDistReached * 4);

  function setMinionReadout(count) {
    if (hudMinions) {
      hudMinions.textContent = `${count} / ${count}`;
    }
  }

  function setRallyReadout(label) {
    if (hudRally) {
      hudRally.textContent = label;
    }
  }

  function setSaveStatus(text) {
    if (saveStatus) {
      saveStatus.textContent = text;
    }
  }

  function updateFps(rawDt) {
    if (!(rawDt > 0) || !Number.isFinite(rawDt)) return;
    fpsFrames += 1;
    fpsAccum += rawDt;
    bestObservedFrameMs = Math.min(bestObservedFrameMs, rawDt * 1000);

    if (fpsAccum >= 0.5) {
      const fps = Math.round(fpsFrames / fpsAccum);
      const bestObservedHz = bestObservedFrameMs < Infinity
        ? Math.round(1000 / bestObservedFrameMs)
        : 0;
      if (hudFps) {
        hudFps.textContent = `FPS: ${fps} · RAF peak: ${bestObservedHz}Hz`;
        hudFps.style.color = fps >= 100 ? '#34d399' : (fps >= 50 ? '#fbbf24' : '#f87171');
        hudFps.title = 'Measured browser animation-frame rate. RAF peak is the fastest observed frame cadence, not a guaranteed monitor specification.';
      }
      fpsFrames = 0;
      fpsAccum = 0;
      bestObservedFrameMs = Infinity;
    }
  }

  function renderWorldMap(px, pz) {
    if (hudChunks) {
      hudChunks.textContent = String(discoveredChunks.size);
    }
    if (!mapCtx || !mapCanvas) return;

    const w = mapCanvas.width;
    const h = mapCanvas.height;
    mapCtx.clearRect(0, 0, w, h);
    mapCtx.fillStyle = '#090d16';
    mapCtx.fillRect(0, 0, w, h);

    let minCx = 0, maxCx = 0, minCz = 0, maxCz = 0;
    for (const key of discoveredChunks) {
      const [cx, cz] = key.split(',').map(Number);
      if (cx < minCx) minCx = cx;
      if (cx > maxCx) maxCx = cx;
      if (cz < minCz) minCz = cz;
      if (cz > maxCz) maxCz = cz;
    }

    const spanX = Math.max(3, maxCx - minCx + 1);
    const spanZ = Math.max(3, maxCz - minCz + 1);
    const cellSize = Math.max(10, Math.min(28, Math.floor(Math.min((w - 20) / spanX, (h - 20) / spanZ))));
    const offsetX = Math.floor((w - spanX * cellSize) * 0.5) - minCx * cellSize;
    const offsetY = Math.floor((h - spanZ * cellSize) * 0.5) - minCz * cellSize;

    for (const key of discoveredChunks) {
      const [cx, cz] = key.split(',').map(Number);
      const biome = terrain.getBiomeAt(cx * CHUNK_SIZE + CHUNK_SIZE * 0.5, cz * CHUNK_SIZE + CHUNK_SIZE * 0.5);
      const drawX = offsetX + cx * cellSize;
      const drawY = offsetY + cz * cellSize;

      mapCtx.fillStyle = biome.mapColor;
      mapCtx.fillRect(drawX + 1, drawY + 1, cellSize - 2, cellSize - 2);
      mapCtx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      mapCtx.strokeRect(drawX + 0.5, drawY + 0.5, cellSize - 1, cellSize - 1);
    }

    const playerMapX = offsetX + (px / CHUNK_SIZE) * cellSize;
    const playerMapY = offsetY + (pz / CHUNK_SIZE) * cellSize;
    mapCtx.fillStyle = '#38bdf8';
    mapCtx.beginPath();
    mapCtx.arc(playerMapX, playerMapY, 4, 0, Math.PI * 2);
    mapCtx.fill();
  }

  function updateTelemetry(playerPos, activeMinionCount) {
    const px = playerPos.x;
    const pz = playerPos.z;
    const cx = Math.floor(px / CHUNK_SIZE);
    const cz = Math.floor(pz / CHUNK_SIZE);
    const currentDist = Math.hypot(px, pz);

    if (currentDist > maxDistReached) {
      maxDistReached = currentDist;
      frontierXp = Math.floor(maxDistReached * 4);
    }

    const tier = terrain.getDangerTier(px, pz);
    const biome = terrain.getBiomeAt(px, pz);

    if (hudPos) hudPos.textContent = `(${px.toFixed(1)}, ${pz.toFixed(1)})`;
    if (hudTier) hudTier.textContent = `[${cx}, ${cz}] · Tier ${tier}`;
    if (hudXp) hudXp.textContent = `${frontierXp} XP (${currentDist.toFixed(1)}m)`;
    if (hudZone) hudZone.textContent = biome.name;
    setMinionReadout(activeMinionCount);
    renderWorldMap(px, pz);
  }

  return {
    setMinionReadout,
    setRallyReadout,
    setSaveStatus,
    updateFps,
    renderWorldMap,
    updateTelemetry
  };
}
