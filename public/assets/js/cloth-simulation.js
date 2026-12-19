// File: public/assets/js/cloth-simulation.js
// Vertex-cloth setup, fixed-rate simulation, and lifecycle cleanup for wearable gear.
import * as THREE from 'three';

export function disposeClothSimulation(node) {
  for (const simulation of node?.userData?.vertexClothSimulations || []) {
    simulation.geometry?.dispose?.();
  }
  if (node?.userData) {
    delete node.userData.vertexClothSimulations;
    delete node.userData.clothSimulationState;
  }
}

export function initializeVertexCloth(node, config) {
  if (!config?.enabled || config.mode !== 'physics') return;
  const settings = {
    stiffness: THREE.MathUtils.clamp(Number(config.stiffness ?? 0.72), 0.05, 1),
    damping: THREE.MathUtils.clamp(Number(config.damping ?? 0.035), 0, 0.25),
    gravity: THREE.MathUtils.clamp(Number(config.gravity ?? 1), 0, 3),
    movementResponse: THREE.MathUtils.clamp(Number(config.movement_response ?? 1), 0, 3),
    pinRatio: THREE.MathUtils.clamp(Number(config.pin_ratio ?? 0.72), 0.35, 0.98),
    weldTolerance: 0.00001,
    hoodDrapeMask: config.preset === 'hood',
  };
  const simulations = [];
  let totalRenderVertices = 0;
  let totalSimVertices = 0;
  let totalConstraints = 0;

  node.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position || mesh.isSkinnedMesh) return;
    const sourceGeometry = mesh.geometry;
    const sourcePosition = sourceGeometry.getAttribute('position');
    const renderCount = sourcePosition.count;
    if (renderCount < 24) return;

    // GLB exporters commonly emit non-indexed geometry: every triangle owns
    // three duplicate vertices. Weld coincident positions for simulation,
    // while retaining the original render geometry/UV seams.
    const geometry = sourceGeometry.clone();
    mesh.geometry = geometry;
    const position = geometry.getAttribute('position');
    const renderOriginal = new Float32Array(position.array);
    const renderToSim = new Uint32Array(renderCount);
    const uniquePositions = [];
    const vertexLookup = new Map();
    const tolerance = settings.weldTolerance;
    const invTolerance = 1 / tolerance;

    for (let i = 0; i < renderCount; i++) {
      const o = i * 3;
      const x = renderOriginal[o], y = renderOriginal[o + 1], z = renderOriginal[o + 2];
      const qx = Math.round(x * invTolerance);
      const qy = Math.round(y * invTolerance);
      const qz = Math.round(z * invTolerance);
      const key = `${qx},${qy},${qz}`;
      let simIndex = vertexLookup.get(key);
      if (simIndex === undefined) {
        simIndex = uniquePositions.length / 3;
        vertexLookup.set(key, simIndex);
        uniquePositions.push(x, y, z);
      }
      renderToSim[i] = simIndex;
    }

    const count = uniquePositions.length / 3;
    if (count < 8) {
      geometry.dispose();
      mesh.geometry = sourceGeometry;
      return;
    }

    const original = new Float32Array(uniquePositions);
    const current = new Float32Array(uniquePositions);
    const previous = new Float32Array(uniquePositions);
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      minX = Math.min(minX, original[o]); maxX = Math.max(maxX, original[o]);
      minY = Math.min(minY, original[o + 1]); maxY = Math.max(maxY, original[o + 1]);
      minZ = Math.min(minZ, original[o + 2]); maxZ = Math.max(maxZ, original[o + 2]);
    }
    const pinY = minY + (maxY - minY) * settings.pinRatio;
    const pinned = new Uint8Array(count);
    let pinnedCount = 0;
    let hoodDrapeCount = 0;
    // The supplied hood GLB is a single mesh. Keep the crown, face frame,
    // cheeks and front half rigid; only the lower rear (+Z) cowl is cloth.
    // Its upper edge remains attached to the rigid shell by pinning the seam.
    const hoodRearStartZ = minZ + (maxZ - minZ) * 0.58;
    const hoodDrapeHemY = minY + (maxY - minY) * 0.55;
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      let isPinned;
      if (settings.hoodDrapeMask) {
        const isRearDrape = original[o + 2] >= hoodRearStartZ &&
          original[o + 1] < hoodDrapeHemY;
        if (isRearDrape) hoodDrapeCount++;
        isPinned = !isRearDrape;
      } else {
        isPinned = original[o + 1] >= pinY;
      }
      if (isPinned) {
        pinned[i] = 1;
        pinnedCount++;
      }
    }
    if (settings.hoodDrapeMask && hoodDrapeCount < 24) {
      geometry.dispose();
      mesh.geometry = sourceGeometry;
      console.warn('[avatarGear] Hood drape mask found too few rear-cowl vertices; physics safely skipped.', { hoodDrapeCount });
      return;
    }
    if (settings.hoodDrapeMask) {
      console.info('[avatarGear] Hood rigid-shell/drape mask:', {
        renderVertices: renderCount,
        simulatedDrapeVertices: hoodDrapeCount,
        pinnedShellVertices: pinnedCount,
        rearStartZ: Number(hoodRearStartZ.toFixed(4)),
        drapeHemY: Number(hoodDrapeHemY.toFixed(4)),
      });
    }
    if (pinnedCount < 3) {
      const sorted = Array.from({ length: count }, (_, i) => i)
        .sort((a, b) => original[b * 3 + 1] - original[a * 3 + 1]);
      for (let i = 0; i < Math.min(6, count); i++) pinned[sorted[i]] = 1;
    }

    const sourceIndex = geometry.index?.array;
    const triangleCount = sourceIndex ? Math.floor(sourceIndex.length / 3) : Math.floor(renderCount / 3);
    const edgeSet = new Set();
    const edges = [];
    for (let tri = 0; tri < triangleCount; tri++) {
      const base = tri * 3;
      const r0 = sourceIndex ? sourceIndex[base] : base;
      const r1 = sourceIndex ? sourceIndex[base + 1] : base + 1;
      const r2 = sourceIndex ? sourceIndex[base + 2] : base + 2;
      const a0 = renderToSim[r0], a1 = renderToSim[r1], a2 = renderToSim[r2];
      for (const [a, b] of [[a0, a1], [a1, a2], [a2, a0]]) {
        if (a === b) continue;
        const lo = Math.min(a, b), hi = Math.max(a, b);
        const key = lo * count + hi;
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          edges.push(lo, hi);
        }
      }
    }
    if (!edges.length) {
      geometry.dispose();
      mesh.geometry = sourceGeometry;
      return;
    }

    simulations.push({
      geometry, position, original, current, previous, pinned,
      renderToSim, renderOriginal, edges: new Uint32Array(edges),
      count, renderCount, settings, accumulator: 0, simulationTime: 0,
    });
    totalRenderVertices += renderCount;
    totalSimVertices += count;
    totalConstraints += edges.length / 2;
  });

  if (simulations.length) {
    node.userData.vertexClothSimulations = simulations;
    node.userData.clothSimulationState = { time: 0 };
    console.info('[avatarGear] Vertex cloth physics initialized:', {
      meshes: simulations.length,
      renderVertices: totalRenderVertices,
      simulatedVertices: totalSimVertices,
      constraints: totalConstraints,
      preset: config.preset || 'custom',
    });
  } else {
    console.warn('[avatarGear] Cloth physics enabled, but no suitable static mesh topology was found.');
  }
}

export function stepVertexCloth(node, dt, timeSec, movementSpeed) {
  const simulations = node?.userData?.vertexClothSimulations;
  if (!simulations?.length || dt <= 0) return;
  for (const sim of simulations) {
    // High-density wearable meshes are intentionally simulated at 15 Hz,
    // independently of the render loop. This prevents cloth constraints and
    // normal reconstruction from consuming the frame budget at 144 FPS.
    sim.accumulator = Math.min(sim.accumulator + dt, 0.1);
    if (sim.accumulator < 1 / 15) continue;
    const step = Math.min(sim.accumulator, 1 / 15);
    sim.accumulator = 0;
    sim.simulationTime += step;
    const simTime = sim.simulationTime;
    const { position, original, current, previous, pinned, edges, count, renderToSim, settings } = sim;
    const drag = 1 - settings.damping;
    const wind = Math.min(1, Math.max(0, movementSpeed / 7)) * settings.movementResponse;

    for (let i = 0; i < count; i++) {
      const o = i * 3;
      if (pinned[i]) {
        current[o] = original[o];
        current[o + 1] = original[o + 1];
        current[o + 2] = original[o + 2];
        previous[o] = current[o];
        previous[o + 1] = current[o + 1];
        previous[o + 2] = current[o + 2];
        continue;
      }
      const vx = (current[o] - previous[o]) * drag;
      const vy = (current[o + 1] - previous[o + 1]) * drag;
      const vz = (current[o + 2] - previous[o + 2]) * drag;
      previous[o] = current[o];
      previous[o + 1] = current[o + 1];
      previous[o + 2] = current[o + 2];
      current[o] += vx + Math.sin(simTime * 2.1 + i * 0.17) * 0.0008 * wind;
      current[o + 1] += vy - 9.81 * settings.gravity * step * step;
      current[o + 2] += vz + Math.sin(simTime * 1.7 + i * 0.11) * 0.0012 * wind;
    }

    for (let pass = 0; pass < 1; pass++) {
      for (let e = 0; e < edges.length; e += 2) {
        const a = edges[e], b = edges[e + 1];
        const ao = a * 3, bo = b * 3;
        const dx = current[bo] - current[ao];
        const dy = current[bo + 1] - current[ao + 1];
        const dz = current[bo + 2] - current[ao + 2];
        const length = Math.hypot(dx, dy, dz) || 1e-6;
        const restDx = original[bo] - original[ao];
        const restDy = original[bo + 1] - original[ao + 1];
        const restDz = original[bo + 2] - original[ao + 2];
        const rest = Math.hypot(restDx, restDy, restDz) || length;
        const correction = ((length - rest) / length) * (1 - settings.stiffness) * 0.5;
        if (!pinned[a]) {
          current[ao] += dx * correction;
          current[ao + 1] += dy * correction;
          current[ao + 2] += dz * correction;
        }
        if (!pinned[b]) {
          current[bo] -= dx * correction;
          current[bo + 1] -= dy * correction;
          current[bo + 2] -= dz * correction;
        }
      }
    }

    // Copy each welded simulation point back to every original render vertex.
    // This preserves the GLB's UV/material seams while preventing cloth tears.
    const render = position.array;
    for (let i = 0; i < sim.renderCount; i++) {
      const src = renderToSim[i] * 3;
      const dst = i * 3;
      render[dst] = current[src];
      render[dst + 1] = current[src + 1];
      render[dst + 2] = current[src + 2];
    }
    position.needsUpdate = true;
    sim.geometry.computeVertexNormals();
    sim.geometry.computeBoundingSphere();
  }
}
