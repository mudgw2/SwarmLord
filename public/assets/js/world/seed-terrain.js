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
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);

  const n00 = hashCoords(seed, xi, zi);
  const n10 = hashCoords(seed, xi + 1, zi);
  const n01 = hashCoords(seed, xi, zi + 1);
  const n11 = hashCoords(seed, xi + 1, zi + 1);

  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return (nx0 + (nx1 - nx0) * v) * 2 - 1;
}

export function createTerrainModel(worldSeed) {
  const seed = Number(worldSeed) || 1337;

  function getGroundHeight(x, z) {
    const baseHills = valueNoise2D(x * 0.035, z * 0.035, seed) * 2.4;
    const ridges = Math.abs(valueNoise2D(x * 0.09, z * 0.09, seed ^ 0x5bd1e995)) * 1.1;
    const micro = Math.sin(x * 0.16) * Math.cos(z * 0.16) * 0.25;
    return baseHills + ridges + micro;
  }

  function getDangerTier(x, z) {
    const dist = Math.hypot(x, z);
    return Math.max(1, Math.floor(dist / 35) + 1);
  }

  function getBiomeAt(x, z) {
    const dist = Math.hypot(x, z);
    if (dist < 28) {
      return { name: 'Ashen Hollow', groundHex: 0x38573c, rockHex: 0x64748b, mapColor: '#38573c' };
    }
    const n = valueNoise2D(x * 0.012, z * 0.012, seed ^ 0x9e3779b9);
    if (n > 0.32) {
      return { name: 'Cinder Crags', groundHex: 0x573b34, rockHex: 0x78716c, mapColor: '#6b443a' };
    }
    if (n < -0.32) {
      return { name: 'Frost Mire', groundHex: 0x35535c, rockHex: 0x94a3b8, mapColor: '#3b6875' };
    }
    return { name: 'Blight Steppe', groundHex: 0x4b5836, rockHex: 0x57534e, mapColor: '#52613b' };
  }

  return {
    seed,
    getGroundHeight,
    getDangerTier,
    getBiomeAt
  };
}
