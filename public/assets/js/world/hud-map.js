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
  const mapBaseCanvas = mapCanvas ? document.createElement('canvas') : null;
  const mapBaseCtx = mapBaseCanvas ? mapBaseCanvas.getContext('2d') : null;

  if (hudMapSeed) hudMapSeed.textContent = `#${worldSeed}`;

  let fpsFrames = 0;
  let fpsAccum = 0;
  let bestObservedFrameMs = Infinity;
  let maxDistReached = Number(initialDist) || 0;
  let frontierXp = Math.floor(maxDistReached * 4);
  let lastTelemetryAt = -Infinity;
  let lastRenderedDiscoveryCount = -1;
  let mapLayout = null;
  let lastMinionReadout = null;

  function setTextIfChanged(element, value) {
    if (element && element.textContent !== value) element.textContent = value;
  }

  function setMinionReadout(count) {
    const value = `${count} / ${count}`;
    if (value !== lastMinionReadout) {
      setTextIfChanged(hudMinions, value);
      lastMinionReadout = value;
    }
  }

  function setRallyReadout(label) {
    setTextIfChanged(hudRally, label);
  }

  function setSaveStatus(text) {
    setTextIfChanged(saveStatus, text);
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
        setTextIfChanged(hudFps, `FPS: ${fps} · RAF peak: ${bestObservedHz}Hz`);
        hudFps.style.color = fps >= 100 ? '#34d399' : (fps >= 50 ? '#fbbf24' : '#f87171');
        hudFps.title = 'Measured browser animation-frame rate. RAF peak is the fastest observed frame cadence, not a guaranteed monitor specification.';
      }
      fpsFrames = 0;
      fpsAccum = 0;
      bestObservedFrameMs = Infinity;
    }
  }

  function rebuildMapBase(w, h) {
    if (!mapBaseCanvas || !mapBaseCtx) return;
    mapBaseCanvas.width = w;
    mapBaseCanvas.height = h;
    mapBaseCtx.clearRect(0, 0, w, h);
    mapBaseCtx.fillStyle = '#090d16';
    mapBaseCtx.fillRect(0, 0, w, h);

    let minCx = 0, maxCx = 0, minCz = 0, maxCz = 0;
    for (const key of discoveredChunks) {
      const comma = key.indexOf(',');
      const cx = Number(key.slice(0, comma));
      const cz = Number(key.slice(comma + 1));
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
      const comma = key.indexOf(',');
      const cx = Number(key.slice(0, comma));
      const cz = Number(key.slice(comma + 1));
      const biome = terrain.getBiomeAt(cx * CHUNK_SIZE + CHUNK_SIZE * 0.5, cz * CHUNK_SIZE + CHUNK_SIZE * 0.5);
      const drawX = offsetX + cx * cellSize;
      const drawY = offsetY + cz * cellSize;
      mapBaseCtx.fillStyle = biome.mapColor;
      mapBaseCtx.fillRect(drawX + 1, drawY + 1, cellSize - 2, cellSize - 2);
      mapBaseCtx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      mapBaseCtx.strokeRect(drawX + 0.5, drawY + 0.5, cellSize - 1, cellSize - 1);
    }

    mapLayout = { minCx, minCz, spanX, spanZ, cellSize, offsetX, offsetY, w, h };
    lastRenderedDiscoveryCount = discoveredChunks.size;
  }

  function renderWorldMap(px, pz) {
    if (hudChunks) setTextIfChanged(hudChunks, String(discoveredChunks.size));
    if (!mapCtx || !mapCanvas || !mapBaseCanvas) return;

    const w = mapCanvas.width;
    const h = mapCanvas.height;
    if (!mapLayout || mapLayout.w !== w || mapLayout.h !== h ||
        lastRenderedDiscoveryCount !== discoveredChunks.size) {
      rebuildMapBase(w, h);
    }

    mapCtx.clearRect(0, 0, w, h);
    mapCtx.drawImage(mapBaseCanvas, 0, 0);

    const { cellSize, offsetX, offsetY } = mapLayout;
    const playerMapX = offsetX + (px / CHUNK_SIZE) * cellSize;
    const playerMapY = offsetY + (pz / CHUNK_SIZE) * cellSize;
    mapCtx.fillStyle = '#38bdf8';
    mapCtx.beginPath();
    mapCtx.arc(playerMapX, playerMapY, 4, 0, Math.PI * 2);
    mapCtx.fill();
  }

  function updateTelemetry(playerPos, activeMinionCount) {
    // This used to redraw every discovered map tile and rewrite every HUD
    // element on every RAF callback. Keep simulation/rendering independent
    // from UI work; 10Hz is ample for positional telemetry and the map marker.
    const now = performance.now();
    if (now - lastTelemetryAt < 100) return;
    lastTelemetryAt = now;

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

    setTextIfChanged(hudPos, `(${px.toFixed(1)}, ${pz.toFixed(1)})`);
    setTextIfChanged(hudTier, `[${cx}, ${cz}] · Tier ${tier}`);
    setTextIfChanged(hudXp, `${frontierXp} XP (${currentDist.toFixed(1)}m)`);
    setTextIfChanged(hudZone, biome.name);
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
