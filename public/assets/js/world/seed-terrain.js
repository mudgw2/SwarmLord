export function hashCoords(seed, a, b = 0) {
  let h = (seed ^ Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function valueNoise2D(x, z, seed) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const n00 = hashCoords(seed, xi, zi), n10 = hashCoords(seed, xi + 1, zi);
  const n01 = hashCoords(seed, xi, zi + 1), n11 = hashCoords(seed, xi + 1, zi + 1);
  const nx0 = n00 + (n10 - n00) * u, nx1 = n01 + (n11 - n01) * u;
  return (nx0 + (nx1 - nx0) * v) * 2 - 1;
}

const BIOMES = [
  { name: 'Ashen Hollow', groundHex: 0x59634a, rockHex: 0x77766c, treeHex: 0x526448, bushHex: 0x71834c, mapColor: '#59634a', trees: 0.25, bushes: 0.42, rocks: 0.7 },
  { name: 'Cinder Crags', groundHex: 0x765044, rockHex: 0xaaa097, treeHex: 0x665044, bushHex: 0x82604c, mapColor: '#765044', trees: 0.08, bushes: 0.12, rocks: 1.25 },
  { name: 'Frost Mire', groundHex: 0x66838a, rockHex: 0xaab9c4, treeHex: 0x657d83, bushHex: 0x82999b, mapColor: '#66838a', trees: 0.18, bushes: 0.3, rocks: 0.55 },
  { name: 'Blight Steppe', groundHex: 0x78804a, rockHex: 0x777568, treeHex: 0x586b3b, bushHex: 0x89944e, mapColor: '#78804a', trees: 0.38, bushes: 0.65, rocks: 0.45 },
  { name: 'Verdant Wilds', groundHex: 0x426b43, rockHex: 0x68766a, treeHex: 0x285438, bushHex: 0x4f8745, mapColor: '#426b43', trees: 1.0, bushes: 1.0, rocks: 0.38 },
  { name: 'Sunscar Desert', groundHex: 0xa58a59, rockHex: 0x89785f, treeHex: 0x6c7545, bushHex: 0x9a895c, mapColor: '#a58a59', trees: 0.04, bushes: 0.12, rocks: 0.55 },
  { name: 'Highland Tundra', groundHex: 0x87969a, rockHex: 0xc0c8cc, treeHex: 0x647a78, bushHex: 0x9ba9a1, mapColor: '#87969a', trees: 0.12, bushes: 0.2, rocks: 0.9 },
];

export function createTerrainModel(worldSeed) {
  const seed = Number(worldSeed) || 1337;
  const waterCellSize = 112;

  function getWaterBodiesInBounds(minX, minZ, maxX, maxZ) {
    const bodies = [];
    const minCX = Math.floor(minX / waterCellSize) - 1;
    const maxCX = Math.floor(maxX / waterCellSize) + 1;
    const minCZ = Math.floor(minZ / waterCellSize) - 1;
    const maxCZ = Math.floor(maxZ / waterCellSize) + 1;
    for (let cz = minCZ; cz <= maxCZ; cz++) for (let cx = minCX; cx <= maxCX; cx++) {
      const chance = hashCoords(seed ^ 0x71ac39, cx, cz);
      if (chance > 0.34) continue;
      const x = (cx + 0.18 + hashCoords(seed ^ 0x219ab, cx, cz) * 0.64) * waterCellSize;
      const z = (cz + 0.18 + hashCoords(seed ^ 0x52f17, cx, cz) * 0.64) * waterCellSize;
      const radius = 8 + hashCoords(seed ^ 0x9a13, cx, cz) * 13;
      if (x + radius < minX || x - radius > maxX || z + radius < minZ || z - radius > maxZ) continue;
      bodies.push({ x, z, radius, level: 0.35 + hashCoords(seed ^ 0x811, cx, cz) * 0.5 });
    }
    return bodies;
  }

  function getBaseHeight(x, z) {
    const broad = valueNoise2D(x * 0.009, z * 0.009, seed) * 3.8;
    const hills = valueNoise2D(x * 0.027, z * 0.027, seed ^ 0x2d31) * 2.1;
    const ridgeNoise = valueNoise2D(x * 0.014, z * 0.014, seed ^ 0x5bd1e995);
    const ridges = Math.pow(1 - Math.abs(ridgeNoise), 3.2) * 17;
    const mountainMask = Math.max(0, valueNoise2D(x * 0.004, z * 0.004, seed ^ 0x67ac) + 0.08);
    const mountains = ridges * mountainMask * 1.9;
    const detail = valueNoise2D(x * 0.11, z * 0.11, seed ^ 0x7711) * 0.34;
    return broad + hills + mountains + detail;
  }

  // Registered placement pads are deterministic world edits applied to every
  // terrain query, so streamed chunks and placed props share the same surface.
  const groundConformity = [];
  // Placed structures reserve ground footprints so procedural nature never
  // grows through buildings, paths, farms, or other authored world models.
  const naturalExclusions = [];
  function addNaturalExclusion(spec = {}) {
    if (!['circle', 'rect', 'path'].includes(spec.type)) return null;
    if (spec.type === 'circle' && !(spec.radius > 0)) return null;
    if (spec.type === 'rect' && (!(spec.width > 0) || !(spec.depth > 0))) return null;
    if (spec.type === 'path' && (!Array.isArray(spec.points) || spec.points.length < 2)) return null;
    naturalExclusions.push({ ...spec });
    return naturalExclusions.length;
  }

  function isNaturalPlacementBlocked(x, z, objectRadius = 0) {
    const radius = Math.max(0, Number(objectRadius) || 0);
    for (const area of naturalExclusions) {
      if (area.type === 'circle') {
        if (Math.hypot(x - area.x, z - area.z) <= area.radius + radius) return true;
      } else if (area.type === 'rect') {
        const dx = Math.abs(x - area.x) - (area.width * 0.5 + radius);
        const dz = Math.abs(z - area.z) - (area.depth * 0.5 + radius);
        if (dx <= 0 && dz <= 0) return true;
      } else {
        const limit = (area.width || 1) * 0.5 + radius;
        for (let i = 0; i < area.points.length - 1; i++) {
          const a = area.points[i], b = area.points[i + 1];
          const vx = b[0] - a[0], vz = b[1] - a[1];
          const lenSq = vx * vx + vz * vz;
          const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / lenSq)) : 0;
          if (Math.hypot(x - (a[0] + vx * t), z - (a[1] + vz * t)) <= limit) return true;
        }
      }
    }
    return false;
  }
  function addGroundConformity(spec = {}) {
    const modifier = { ...spec, id: spec.id || `ground-conformity-${groundConformity.length + 1}` };
    if (modifier.type === 'path' && (!Array.isArray(modifier.points) || modifier.points.length < 2)) return null;
    if (modifier.type === 'rect' && (!(modifier.width > 0) || !(modifier.depth > 0))) return null;
    if (modifier.type === 'circle' && !(modifier.radius > 0)) return null;
    if (!['path', 'rect', 'circle'].includes(modifier.type)) return null;
    if (modifier.type !== 'path') {
      if (Number.isFinite(modifier.targetHeight)) {
        modifier.targetHeight = modifier.targetHeight;
      } else if (modifier.targetMode === 'max') {
        // Level building/farm pads use the highest natural sample in their
        // footprint so the finished ground never cuts through the uphill edge.
        let highest = -Infinity;
        // Sample the entire footprint at construction-grade resolution.
        // Include the exact perimeter as well as the interior grid so a
        // narrow ridge at a wall edge cannot be missed by the pad elevation.
        const sampleStep = 0.2;
        if (modifier.type === 'rect') {
          const halfW = modifier.width * 0.5;
          const halfD = modifier.depth * 0.5;
          for (let z = -halfD; z <= halfD + 0.001; z += sampleStep) {
            for (let x = -halfW; x <= halfW + 0.001; x += sampleStep) {
              highest = Math.max(highest, getBaseHeight(modifier.x + x, modifier.z + z));
            }
          }
          for (let i = 0; i <= 64; i++) {
            const t = i / 64;
            for (const x of [-halfW, halfW]) highest = Math.max(highest, getBaseHeight(modifier.x + x, modifier.z - halfD + 2 * halfD * t));
            for (const z of [-halfD, halfD]) highest = Math.max(highest, getBaseHeight(modifier.x - halfW + 2 * halfW * t, modifier.z + z));
          }
        } else {
          const radius = modifier.radius;
          for (let z = -radius; z <= radius + 0.001; z += sampleStep) {
            for (let x = -radius; x <= radius + 0.001; x += sampleStep) {
              if (x * x + z * z <= radius * radius) {
                highest = Math.max(highest, getBaseHeight(modifier.x + x, modifier.z + z));
              }
            }
          }
          for (let i = 0; i < 128; i++) {
            const angle = (i / 128) * Math.PI * 2;
            highest = Math.max(highest, getBaseHeight(
              modifier.x + Math.cos(angle) * radius,
              modifier.z + Math.sin(angle) * radius
            ));
          }
        }
        modifier.targetHeight = highest;
      } else {
        modifier.targetHeight = getBaseHeight(modifier.x, modifier.z);
      }
    }
    groundConformity.push(modifier);
    // Later high-priority structural pads override path/farm feathering where
    // their footprints overlap, keeping the building interior truly level.
    groundConformity.sort((a, b) => (a.priority || 0) - (b.priority || 0));
    return modifier.id;
  }

  function getGroundHeight(x, z) {
    let height = getBaseHeight(x, z);
    const bodies = getWaterBodiesInBounds(x - 24, z - 24, x + 24, z + 24);
    for (const body of bodies) {
      const distance = Math.hypot(x - body.x, z - body.z);
      if (distance >= body.radius) continue;
      const edge = 1 - distance / body.radius;
      const basin = body.level - 1.15 * Math.min(1, edge * 5);
      height = Math.min(height, basin);
    }
    // Apply placement deformation after natural terrain/water shaping.
    for (const modifier of groundConformity) {
      let distance = Infinity;
      let target = modifier.targetHeight;
      if (modifier.type === 'circle') {
        distance = Math.hypot(x - modifier.x, z - modifier.z) - modifier.radius;
      } else if (modifier.type === 'rect') {
        const dx = Math.abs(x - modifier.x) - modifier.width * 0.5;
        const dz = Math.abs(z - modifier.z) - modifier.depth * 0.5;
        distance = Math.hypot(Math.max(0, dx), Math.max(0, dz)) + Math.min(0, Math.max(dx, dz));
      } else {
        let bestSq = Infinity;
        let bestT = 0;
        for (let i = 0; i < modifier.points.length - 1; i++) {
          const a = modifier.points[i], b = modifier.points[i + 1];
          const vx = b[0] - a[0], vz = b[1] - a[1];
          const lenSq = vx * vx + vz * vz;
          const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / lenSq)) : 0;
          const px = a[0] + vx * t, pz = a[1] + vz * t;
          const sq = (x - px) ** 2 + (z - pz) ** 2;
          if (sq < bestSq) {
            bestSq = sq;
            bestT = t;
            target = Number.isFinite(modifier.targetHeightStart) && Number.isFinite(modifier.targetHeightEnd)
              ? (modifier.targetHeightStart + (modifier.targetHeightEnd - modifier.targetHeightStart) * t)
              : getBaseHeight(px, pz);
          }
        }
        distance = Math.sqrt(bestSq) - (modifier.width || 1) * 0.5;
      }
      const feather = Math.max(0.05, modifier.feather ?? 1.25);
      if (distance <= 0) height = target;
      else if (distance < feather) {
        const t = 1 - distance / feather;
        const blend = t * t * (3 - 2 * t);
        height += (target - height) * blend;
      }
    }
    return height;
  }

  // Rendering-only terrain cuts keep the landscape mesh below authored
  // building floors. Gameplay ground height is deliberately unchanged, so
  // actors still walk on the level foundation rather than falling into a cut.
  const groundRenderExclusions = [];
  let groundRenderRevision = 0;
  function addGroundRenderExclusion(spec = {}) {
    if (spec.type !== 'circle' || !(spec.radius > 0)) return null;
    const exclusion = {
      x: spec.x, z: spec.z, radius: spec.radius,
      depth: Math.max(0.15, spec.depth ?? 0.55),
      id: spec.id || `ground-render-exclusion-${groundRenderExclusions.length + 1}`
    };
    groundRenderExclusions.push(exclusion);
    groundRenderRevision++;
    return exclusion.id;
  }

  function isGroundRenderExcluded(x, z) {
    return groundRenderExclusions.some(exclusion =>
      Math.hypot(x - exclusion.x, z - exclusion.z) <= exclusion.radius
    );
  }

  function getGroundRenderHeight(x, z) {
    let height = getGroundHeight(x, z);
    for (const exclusion of groundRenderExclusions) {
      if (Math.hypot(x - exclusion.x, z - exclusion.z) <= exclusion.radius) {
        height -= exclusion.depth;
      }
    }
    return height;
  }

  function getGroundRenderRevision() { return groundRenderRevision; }
  function getGroundRenderExclusions() { return groundRenderExclusions; }

  function getWaterLevelAt(x, z) {
    const bodies = getWaterBodiesInBounds(x - 1, z - 1, x + 1, z + 1);
    for (const body of bodies) {
      if (Math.hypot(x - body.x, z - body.z) < body.radius * 0.94) return body.level;
    }
    return null;
  }

  function getDangerTier(x, z) {
    return Math.max(1, Math.floor(Math.hypot(x, z) / 35) + 1);
  }

  function getBiomeAt(x, z) {
    if (Math.hypot(x, z) < 28) return BIOMES[0];
    const temperature = valueNoise2D(x * 0.0038, z * 0.0038, seed ^ 0x1f123bb5);
    const moisture = valueNoise2D(x * 0.0052, z * 0.0052, seed ^ 0x4cf5ad43);
    const elevation = getBaseHeight(x, z);
    if (elevation > 10) return BIOMES[6];
    if (temperature > 0.28 && moisture < -0.12) return BIOMES[5];
    if (temperature < -0.28 && moisture < 0.12) return BIOMES[2];
    if (moisture > 0.32) return BIOMES[4];
    if (elevation > 5.5) return BIOMES[1];
    if (temperature < -0.35) return BIOMES[2];
    return BIOMES[3];
  }

  return { seed, getGroundHeight, getGroundRenderHeight, addGroundRenderExclusion, isGroundRenderExcluded, getGroundRenderRevision, getGroundRenderExclusions, addGroundConformity, addNaturalExclusion, isNaturalPlacementBlocked, getDangerTier, getBiomeAt, getWaterBodiesInBounds, getWaterLevelAt };
}
