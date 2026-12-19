import { createWorldMapRenderer } from './map-renderer.js';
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
  if (hudMapSeed) hudMapSeed.textContent = `#${worldSeed}`;

  const mapRenderer = createWorldMapRenderer({ mapCanvas, hudChunks, terrain, discoveredChunks });

  let fpsFrames = 0;
  let fpsAccum = 0;
  let bestObservedFrameMs = Infinity;
  let maxDistReached = Number(initialDist) || 0;
  let frontierXp = Math.floor(maxDistReached * 4);
  let lastTelemetryAt = -Infinity;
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
    mapRenderer.renderWorldMap(px, pz);
  }

  return {
    setMinionReadout,
    setRallyReadout,
    setSaveStatus,
    updateFps,
    renderWorldMap: mapRenderer.renderWorldMap,
    updateTelemetry
  };
}
