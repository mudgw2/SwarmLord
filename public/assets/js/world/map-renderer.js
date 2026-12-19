import { CHUNK_SIZE } from './chunk-stream.js';

/**
 * Owns the discovered-chunk map cache and player marker rendering.
 * Rebuilds terrain tiles only when the discovery set or canvas dimensions change.
 */
export function createWorldMapRenderer({ mapCanvas, hudChunks, terrain, discoveredChunks }) {
  const mapCtx = mapCanvas ? mapCanvas.getContext('2d') : null;
  const mapBaseCanvas = mapCanvas ? document.createElement('canvas') : null;
  const mapBaseCtx = mapBaseCanvas ? mapBaseCanvas.getContext('2d') : null;
  let lastRenderedDiscoveryCount = -1;
  let mapLayout = null;

  function rebuildMapBase(width, height) {
    if (!mapBaseCanvas || !mapBaseCtx) return;

    mapBaseCanvas.width = width;
    mapBaseCanvas.height = height;
    mapBaseCtx.clearRect(0, 0, width, height);
    mapBaseCtx.fillStyle = '#090d16';
    mapBaseCtx.fillRect(0, 0, width, height);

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
    const cellSize = Math.max(10, Math.min(28, Math.floor(Math.min(
      (width - 20) / spanX,
      (height - 20) / spanZ
    ))));
    const offsetX = Math.floor((width - spanX * cellSize) * 0.5) - minCx * cellSize;
    const offsetY = Math.floor((height - spanZ * cellSize) * 0.5) - minCz * cellSize;

    for (const key of discoveredChunks) {
      const comma = key.indexOf(',');
      const cx = Number(key.slice(0, comma));
      const cz = Number(key.slice(comma + 1));
      const biome = terrain.getBiomeAt(
        cx * CHUNK_SIZE + CHUNK_SIZE * 0.5,
        cz * CHUNK_SIZE + CHUNK_SIZE * 0.5
      );
      const drawX = offsetX + cx * cellSize;
      const drawY = offsetY + cz * cellSize;
      mapBaseCtx.fillStyle = biome.mapColor;
      mapBaseCtx.fillRect(drawX + 1, drawY + 1, cellSize - 2, cellSize - 2);
      mapBaseCtx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      mapBaseCtx.strokeRect(drawX + 0.5, drawY + 0.5, cellSize - 1, cellSize - 1);
    }

    mapLayout = { cellSize, offsetX, offsetY, width, height };
    lastRenderedDiscoveryCount = discoveredChunks.size;
  }

  function renderWorldMap(playerX, playerZ) {
    if (hudChunks) {
      const chunkCount = String(discoveredChunks.size);
      if (hudChunks.textContent !== chunkCount) hudChunks.textContent = chunkCount;
    }
    if (!mapCtx || !mapCanvas || !mapBaseCanvas) return;

    const width = mapCanvas.width;
    const height = mapCanvas.height;
    if (!mapLayout || mapLayout.width !== width || mapLayout.height !== height ||
        lastRenderedDiscoveryCount !== discoveredChunks.size) {
      rebuildMapBase(width, height);
    }
    if (!mapLayout) return;

    mapCtx.clearRect(0, 0, width, height);
    mapCtx.drawImage(mapBaseCanvas, 0, 0);

    const { cellSize, offsetX, offsetY } = mapLayout;
    const playerMapX = offsetX + (playerX / CHUNK_SIZE) * cellSize;
    const playerMapY = offsetY + (playerZ / CHUNK_SIZE) * cellSize;
    mapCtx.fillStyle = '#38bdf8';
    mapCtx.beginPath();
    mapCtx.arc(playerMapX, playerMapY, 4, 0, Math.PI * 2);
    mapCtx.fill();
  }

  return { renderWorldMap };
}
