// File: public/assets/js/minionMorphBuilder.js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const gltfLoader = new GLTFLoader();
const glbCache = new Map();
const materialCache = new Map();
const mergedMorphCache = new Map();

export function gradeFromLevel(level = 1) {
  const lv = Math.max(1, Number(level) || 1);
  if (lv <= 4) return 'I';
  if (lv <= 9) return 'II';
  if (lv <= 14) return 'III';
  return 'IV';
}

export function gradeRankFromSpec(spec = {}) {
  const rawGrade = String(spec.grade || '').trim().toUpperCase();
  if (rawGrade === 'I' || rawGrade === '1') return 1;
  if (rawGrade === 'II' || rawGrade === '2') return 2;
  if (rawGrade === 'III' || rawGrade === '3') return 3;
  if (rawGrade === 'IV' || rawGrade === '4') return 4;
  return gradeRankFromSpec({ grade: gradeFromLevel(spec.level ?? 1) });
}

function normalizedSubType(spec = {}) {
  const raw = spec?.sub_type ?? spec?.subType ?? spec?.type ?? '';
  return String(raw).toLowerCase().trim();
}

export function isFlyingMinionSpec(spec = {}) {
  const sub = normalizedSubType(spec);
  const type = String(spec?.type || '').toLowerCase().trim();
  const idOrName = `${String(spec?.id || '')} ${String(spec?.name || '')}`.toLowerCase();
  return sub === 'crow' || type === 'crow' || idOrName.includes('crow');
}

function seededUnitFloat(seed = 1) {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export function getFlightAltitudeOffset(spec = {}, seed = 0) {
  if (!isFlyingMinionSpec(spec)) return 0;
  const rank = gradeRankFromSpec(spec);
  const r = seededUnitFloat(seed + rank * 19.37);
  const minLift = 0.85 + (rank - 1) * 0.12;
  const maxLift = 1.65 + (rank - 1) * 0.18;
  return minLift + r * (maxLift - minLift);
}

function resolveGlbUrl(glbPath, modelsBaseUrl = './assets/models') {
  const clean = String(glbPath || '').trim().replace(/^\/+/, '');
  if (!clean || clean.includes('..')) return null;
  if (clean.startsWith('http://') || clean.startsWith('https://')) return clean;
  const base = String(modelsBaseUrl || './assets/models').replace(/\/+$/, '');
  if (clean.startsWith('assets/')) {
    return base.endsWith('/assets') ? `${base.slice(0, -7)}/${clean}` : `./${clean}`;
  }
  return `${base}/${clean}`;
}

async function loadCachedGlb(url) {
  if (glbCache.has(url)) {
    return glbCache.get(url);
  }
  const promise = new Promise((resolve, reject) => {
    gltfLoader.load(
      url,
      (gltf) => resolve(gltf.scene),
      undefined,
      (err) => reject(err)
    );
  });
  glbCache.set(url, promise);
  return promise;
}

function getCachedStandardMaterial(hex, fallbackHex, roughness, metalness) {
  const cleanHex = String(hex || fallbackHex).toLowerCase().trim();
  const key = `${cleanHex}|${roughness}|${metalness}`;
  let mat = materialCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color: cleanHex,
      roughness,
      metalness,
      flatShading: true,
    });
    materialCache.set(key, mat);
  }
  return mat;
}

function applyColorsToHierarchy(root, coatMat, accentMat) {
  let meshIdx = 0;
  root.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = false;
    child.receiveShadow = false;
    child.material = meshIdx % 4 === 0 ? accentMat : coatMat;
    meshIdx += 1;
  });
}

function normalizeForMerge(sourceGeo, matrix) {
  const geo = sourceGeo.index ? sourceGeo.toNonIndexed() : sourceGeo.clone();
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  if (matrix) {
    geo.applyMatrix4(matrix);
  }
  for (const attrName of Object.keys(geo.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      geo.deleteAttribute(attrName);
    }
  }
  return geo;
}

function pushTransformedPart(bucket, baseGeo, {
  pos = [0, 0, 0],
  rot = [0, 0, 0],
  scale = [1, 1, 1],
} = {}) {
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ')
  );
  const vecPos = new THREE.Vector3(pos[0], pos[1], pos[2]);
  const vecScale = new THREE.Vector3(scale[0], scale[1], scale[2]);
  mat4.compose(vecPos, quat, vecScale);

  const normalized = normalizeForMerge(baseGeo, mat4);
  baseGeo.dispose();
  bucket.push(normalized);
}

function pushLegPairParts(bucket, zPos, yPos, spreadX, length, radius, tiltZ = 0.35) {
  [-1, 1].forEach((side) => {
    pushTransformedPart(
      bucket,
      new THREE.CylinderGeometry(radius * 0.75, radius, length, 5),
      {
        pos: [side * spreadX, yPos, zPos],
        rot: [0.2, 0, -side * tiltZ],
      }
    );
  });
}

function pushHornPairParts(bucket, xPos, yPos, zPos, length, radius, flareOut = 0.35) {
  [-1, 1].forEach((side) => {
    pushTransformedPart(
      bucket,
      new THREE.ConeGeometry(radius, length, 5),
      {
        pos: [side * xPos, yPos, zPos],
        rot: [Math.PI * 0.36, 0, -side * flareOut],
      }
    );
  });
}

function getCrowWingGeometries(role, rank) {
  const cacheKey = `crow_wings_v5|${role}|${rank}`;
  if (mergedMorphCache.has(cacheKey)) return mergedMorphCache.get(cacheKey);

  const roleWidth = role === 'defense' ? 1.08 : role === 'support' ? 1.02 : 1;
  const gradeSpan = 1 + (rank - 1) * 0.045;
  const buildWing = (side) => {
    const parts = [];
    const addShape = (points, y, depth = 0.018) => {
      const shape = new THREE.Shape();
      points.forEach(([x, z], i) => {
        const px = side * x * gradeSpan * roleWidth;
        const pz = z * gradeSpan;
        if (i === 0) shape.moveTo(px, -pz);
        else shape.lineTo(px, -pz);
      });
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth, bevelEnabled: false, steps: 1, curveSegments: 1,
      });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, y, 0);
      pushTransformedPart(parts, geo);
    };

    // One broad, tapered wing silhouette; the outer edge is intentionally
    // angular and fingered, but the feather count stays modest for swarm use.
    addShape([
      [0.015, 0.105], [0.15, 0.16], [0.36, 0.17], [0.58, 0.11],
      [0.78, -0.015], [0.91, -0.22], [0.87, -0.34], [0.77, -0.32],
      [0.68, -0.43], [0.59, -0.31], [0.49, -0.40], [0.40, -0.27],
      [0.29, -0.34], [0.20, -0.20], [0.08, -0.12],
    ], 0.008, 0.022);

    // Broad secondary feather planes read as facets rather than individual
    // decorative quills. They overlap the mantle and remain part of one mesh.
    const featherSets = [
      [[0.10, -0.015], [0.30, -0.06], [0.51, -0.31], [0.36, -0.24]],
      [[0.23, 0.015], [0.43, -0.015], [0.66, -0.34], [0.49, -0.27]],
      [[0.37, 0.035], [0.57, 0.005], [0.80, -0.29], [0.63, -0.25]],
    ];
    for (const quad of featherSets) addShape(quad, 0.024, 0.012);

    const geo = parts.length ? mergeGeometries(parts, false) : null;
    for (const part of parts) part.dispose();
    return { coatGeo: geo, accentGeo: null };
  };

  const result = { left: buildWing(-1), right: buildWing(1) };
  mergedMorphCache.set(cacheKey, result);
  return result;
}
function getMergedMorphGeometries(type, subType, role, rank) {
  const key = `creature_anatomy_v2|${type}|${subType}|${role}|${rank}`;
  if (mergedMorphCache.has(key)) return mergedMorphCache.get(key);

  const coatParts = [];
  const accentParts = [];
  const roleScale = role === 'defense' ? 1.06 : role === 'support' ? 1.02 : 1;
  const addIco = (bucket, radius, pos, scale = [1, 1, 1], detail = 1) =>
    pushTransformedPart(bucket, new THREE.IcosahedronGeometry(radius, detail), { pos, scale });

  // Low-poly lofts create continuous, tapered anatomy instead of a stack of
  // primitive spheres. Each ring is [z, halfWidth, halfHeight, centerY].
  const addLoft = (bucket, rings, sides = 7) => {
    const positions = [];
    const indices = [];
    for (const [z, rx, ry, cy] of rings) {
      for (let j = 0; j < sides; j += 1) {
        const angle = (j / sides) * Math.PI * 2;
        positions.push(Math.cos(angle) * rx, cy + Math.sin(angle) * ry, z);
      }
    }
    for (let i = 0; i < rings.length - 1; i += 1) {
      for (let j = 0; j < sides; j += 1) {
        const n = (j + 1) % sides;
        const p = i * sides + j;
        const q = i * sides + n;
        const r = (i + 1) * sides + j;
        const s = (i + 1) * sides + n;
        indices.push(p, q, r, q, s, r);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    const nonIndexed = geo.toNonIndexed();
    geo.dispose();
    nonIndexed.computeVertexNormals();
    bucket.push(nonIndexed);
  };

  const addSegment = (bucket, start, end, radiusStart, radiusEnd, sides = 5) => {
    const from = new THREE.Vector3(...start);
    const to = new THREE.Vector3(...end);
    const direction = new THREE.Vector3().subVectors(to, from);
    const length = Math.max(direction.length(), 0.001);
    const geo = new THREE.CylinderGeometry(radiusEnd, radiusStart, length, sides, 1, false);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), direction.normalize()
    );
    const matrix = new THREE.Matrix4().compose(
      from.add(to).multiplyScalar(0.5), quaternion, new THREE.Vector3(1, 1, 1)
    );
    const transformed = normalizeForMerge(geo, matrix);
    geo.dispose();
    bucket.push(transformed);
  };

  const addTaperedTube = (bucket, points, radiusProfile, tubularSegments = 18, radialSegments = 6) => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const frames = curve.computeFrenetFrames(tubularSegments, false);
    const positions = [];
    const indices = [];
    const profileRadius = (t) => {
      const scaled = t * (radiusProfile.length - 1);
      const index = Math.min(Math.floor(scaled), radiusProfile.length - 2);
      const blend = scaled - index;
      return THREE.MathUtils.lerp(radiusProfile[index], radiusProfile[index + 1], blend);
    };

    for (let i = 0; i <= tubularSegments; i += 1) {
      const t = i / tubularSegments;
      const center = curve.getPointAt(t);
      const radius = Math.max(0.001, profileRadius(t));
      for (let j = 0; j < radialSegments; j += 1) {
        const angle = (j / radialSegments) * Math.PI * 2;
        const normal = frames.normals[i].clone().multiplyScalar(Math.cos(angle));
        const binormal = frames.binormals[i].clone().multiplyScalar(Math.sin(angle));
        const vertex = center.clone().addScaledVector(normal.add(binormal), radius);
        positions.push(vertex.x, vertex.y, vertex.z);
      }
    }

    for (let i = 0; i < tubularSegments; i += 1) {
      for (let j = 0; j < radialSegments; j += 1) {
        const next = (j + 1) % radialSegments;
        const a = i * radialSegments + j;
        const b = i * radialSegments + next;
        const c = (i + 1) * radialSegments + j;
        const d = (i + 1) * radialSegments + next;
        indices.push(a, b, c, b, d, c);
      }
    }

    // Explicit end caps close the tube so neither the tail tip nor the
    // head-side connection exposes an open circular end.
    const startCenter = positions.length / 3;
    positions.push(...curve.getPointAt(0).toArray());
    const endCenter = positions.length / 3;
    positions.push(...curve.getPointAt(1).toArray());
    for (let j = 0; j < radialSegments; j += 1) {
      const next = (j + 1) % radialSegments;
      indices.push(startCenter, next, j);
      const lastRing = tubularSegments * radialSegments;
      indices.push(endCenter, lastRing + j, lastRing + next);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    pushTransformedPart(bucket, geo);
  };

  const addEyePair = (bucket, y, z, spread, radius = 0.018) => {
    for (const side of [-1, 1]) {
      addIco(bucket, radius, [side * spread, y, z], [0.72, 0.72, 0.58], 0);
    }
  };

  if (subType === 'crow') {
    // Corvid: long sloping breast, compact raised neck, wedge head and
    // tapered tail. Wings remain separate animated meshes on shoulder pivots.
    addLoft(coatParts, [
      [-0.48, 0.018, 0.025, 0.19], [-0.34, 0.105, 0.105, 0.205],
      [-0.12, 0.155, 0.145, 0.215], [0.08, 0.132, 0.135, 0.225],
      [0.25, 0.078, 0.095, 0.245], [0.34, 0.045, 0.065, 0.27],
    ], 8);
    addLoft(coatParts, [
      [0.16, 0.045, 0.055, 0.265], [0.25, 0.052, 0.075, 0.31],
      [0.34, 0.068, 0.075, 0.355], [0.43, 0.052, 0.055, 0.36],
      [0.48, 0.025, 0.035, 0.355],
    ], 7);
    // Long pointed beak, angled slightly down from the face.
    addSegment(accentParts, [0, 0.35, 0.43], [0, 0.315, 0.61], 0.043, 0.004, 5);
    // A shallow, fan-shaped tail silhouette.
    addLoft(coatParts, [
      [-0.72, 0.012, 0.012, 0.17], [-0.59, 0.075, 0.025, 0.18],
      [-0.43, 0.11, 0.035, 0.19],
    ], 6);
    for (const side of [-1, 1]) {
      addSegment(accentParts, [side * 0.065, 0.19, -0.12], [side * 0.075, 0.035, -0.08], 0.014, 0.009, 4);
      addSegment(accentParts, [side * 0.075, 0.035, -0.08], [side * 0.11, 0.018, 0.015], 0.009, 0.006, 4);
      addSegment(accentParts, [side * 0.075, 0.022, 0.015], [side * 0.14, 0.014, 0.035], 0.007, 0.003, 4);
      addIco(accentParts, 0.014, [side * 0.058, 0.382, 0.405], [0.7, 0.7, 0.55], 0);
    }
    if (rank >= 3) addLoft(accentParts, [
      [-0.03, 0.105, 0.018, 0.30], [0.12, 0.09, 0.022, 0.32],
    ], 6);
    if (rank >= 4) addSegment(accentParts, [0, 0.425, 0.35], [0, 0.49, 0.29], 0.018, 0.002, 4);
  } else if (subType === 'rat') {
    // Rat: continuous low torso, sloped shoulder, wedge muzzle, round ears,
    // haunches and four articulated-looking legs with a fine tapering tail.
    addLoft(coatParts, [
      [-0.48, 0.012, 0.018, 0.16], [-0.34, 0.115, 0.105, 0.17],
      [-0.14, 0.165, 0.13, 0.175], [0.08, 0.145, 0.12, 0.18],
      [0.25, 0.09, 0.085, 0.185], [0.36, 0.045, 0.052, 0.18],
    ], 8);
    addLoft(coatParts, [
      [0.18, 0.055, 0.06, 0.20], [0.29, 0.075, 0.075, 0.22],
      [0.39, 0.058, 0.055, 0.205], [0.50, 0.012, 0.018, 0.185],
    ], 7);
    for (const side of [-1, 1]) {
      // Move each ear outward with a low-poly leaf-like profile.
      const ear = new THREE.IcosahedronGeometry(0.047, 0);
      pushTransformedPart(accentParts, ear, {
        pos: [side * 0.075, 0.285, 0.255], scale: [0.68, 1.25, 0.38],
      });
      addIco(accentParts, 0.012, [side * 0.051, 0.245, 0.385], [0.7, 0.7, 0.55], 0);
      addSegment(coatParts, [side * 0.105, 0.14, 0.12], [side * 0.13, 0.045, 0.19], 0.028, 0.018, 5);
      addSegment(coatParts, [side * 0.13, 0.045, 0.19], [side * 0.15, 0.025, 0.28], 0.018, 0.009, 5);
      addSegment(coatParts, [side * 0.11, 0.14, -0.24], [side * 0.13, 0.045, -0.20], 0.03, 0.018, 5);
      addSegment(coatParts, [side * 0.13, 0.045, -0.20], [side * 0.15, 0.022, -0.10], 0.018, 0.009, 5);
    }
    addTaperedTube(accentParts, [
      [0, 0.15, -0.38], [0.025, 0.12, -0.53], [0.065, 0.10, -0.69],
      [0.095, 0.075, -0.86], [0.12, 0.055, -1.00],
    ], [0.022, 0.016, 0.011, 0.006, 0.0015], 16, 5);
    if (rank >= 3) addLoft(accentParts, [
      [-0.06, 0.15, 0.018, 0.27], [0.11, 0.13, 0.02, 0.29],
    ], 6);
    if (rank >= 4) {
      for (const side of [-1, 1]) addSegment(accentParts,
        [side * 0.07, 0.29, 0.22], [side * 0.09, 0.36, 0.18], 0.014, 0.002, 4);
    }
  } else if (type === 'snake' || subType === 'viper' || subType === 'snake' || subType === 'coil' || subType === 'hooded' || subType === 'wyrm') {
    // Snake: one continuous low-poly tube follows a natural S curve. A short
    // rising neck/head replaces the previous disconnected bead-like segments.
    const bodyPath = [
      [-0.22, 0.105, -0.60], [-0.12, 0.11, -0.43], [0.13, 0.115, -0.28],
      [0.20, 0.12, -0.08], [0.10, 0.13, 0.10], [-0.12, 0.16, 0.22],
      [-0.20, 0.22, 0.34], [-0.14, 0.31, 0.43], [-0.04, 0.36, 0.48],
    ];
    addTaperedTube(coatParts, bodyPath,
      [0.003, 0.045, 0.068, 0.075, 0.075, 0.075, 0.069, 0.052, 0.026]
        .map((radius) => radius * roleScale), 28, 7);
    addLoft(coatParts, [
      [0.39, 0.045, 0.035, 0.37], [0.45, 0.072, 0.055, 0.405],
      [0.53, 0.068, 0.052, 0.415], [0.60, 0.035, 0.03, 0.405],
    ], 7);
    addEyePair(accentParts, 0.435, 0.555, 0.052, 0.012);
    if (subType === 'viper') {
      for (const side of [-1, 1]) {
        addSegment(accentParts, [side * 0.045, 0.39, 0.48], [side * 0.06, 0.35, 0.57], 0.018, 0.002, 4);
      }
    }
    if (subType === 'hooded' || rank >= 3) {
      addLoft(accentParts, [
        [0.28, 0.025, 0.10, 0.35], [0.39, 0.11, 0.13, 0.37],
        [0.50, 0.12, 0.10, 0.39], [0.57, 0.04, 0.04, 0.40],
      ], 7);
    }
    if (rank >= 4) addSegment(accentParts, [0, 0.52, 0.48], [0, 0.61, 0.43], 0.018, 0.002, 4);
  } else {
    // Beetle/bug: one broad segmented abdomen shell, raised thorax, angular
    // head plate and six splayed legs, matching the supplied beetle reference.
    addLoft(coatParts, [
      [-0.49, 0.012, 0.018, 0.20], [-0.38, 0.17, 0.13, 0.22],
      [-0.18, 0.245, 0.19, 0.225], [0.02, 0.23, 0.175, 0.22],
      [0.20, 0.15, 0.12, 0.205], [0.31, 0.075, 0.075, 0.19],
    ], 9);
    addLoft(accentParts, [
      [-0.10, 0.20, 0.055, 0.31], [0.02, 0.205, 0.07, 0.32],
      [0.18, 0.13, 0.055, 0.29],
    ], 8);
    addLoft(coatParts, [
      [0.16, 0.06, 0.055, 0.20], [0.25, 0.105, 0.09, 0.19],
      [0.34, 0.085, 0.075, 0.18], [0.43, 0.025, 0.025, 0.17],
    ], 7);
    // Six legs, attached under the thorax and abdomen, taper to pointed feet.
    for (const side of [-1, 1]) {
      for (let pair = 0; pair < 3; pair += 1) {
        const z = 0.12 - pair * 0.19;
        const hip = [side * 0.15, 0.18, z];
        const knee = [side * (0.29 + pair * 0.015), 0.105, z + (pair === 0 ? 0.08 : -0.025)];
        const foot = [side * (0.36 + pair * 0.015), 0.018, knee[2] + (pair === 2 ? -0.10 : 0.045)];
        addSegment(coatParts, hip, knee, 0.035, 0.023, 5);
        addSegment(coatParts, knee, foot, 0.023, 0.008, 5);
      }
      addSegment(accentParts, [side * 0.055, 0.18, 0.39], [side * 0.09, 0.20, 0.48], 0.012, 0.003, 4);
      addIco(accentParts, 0.014, [side * 0.075, 0.205, 0.39], [0.7, 0.7, 0.55], 0);
    }
    if (rank >= 2) addLoft(accentParts, [
      [-0.25, 0.16, 0.018, 0.37], [0.02, 0.17, 0.02, 0.385],
    ], 8);
    if (rank >= 3) {
      for (const side of [-1, 1]) addSegment(accentParts,
        [side * 0.12, 0.33, 0.22], [side * 0.17, 0.39, 0.16], 0.024, 0.002, 4);
    }
    if (rank >= 4) addIco(accentParts, 0.07, [0, 0.39, -0.12], [1.3, 0.35, 1.0], 0);
  }

  const coatGeo = coatParts.length ? mergeGeometries(coatParts, false) : null;
  const accentGeo = accentParts.length ? mergeGeometries(accentParts, false) : null;
  for (const part of coatParts) part.dispose();
  for (const part of accentParts) part.dispose();
  const result = { coatGeo, accentGeo };
  mergedMorphCache.set(key, result);
  return result;
}
function attachWingPivot(parentGroup, wingParts, coatMat, accentMat, xPos, yPos, zPos, side) {
  const pivot = new THREE.Group();
  pivot.position.set(xPos, yPos, zPos);

  // Keep the existing wing geometry in precisely the same rest position.
  // The secondary pivot is placed halfway along the wing and the mesh is
  // offset back into its original coordinates beneath that pivot.
  const elbowPivot = new THREE.Group();
  const elbowOffset = 0.46;
  elbowPivot.position.x = side * elbowOffset;

  if (wingParts.coatGeo) {
    const mCoat = new THREE.Mesh(wingParts.coatGeo, coatMat);
    mCoat.position.x = -side * elbowOffset;
    mCoat.castShadow = false;
    mCoat.receiveShadow = false;
    elbowPivot.add(mCoat);
  }
  if (wingParts.accentGeo) {
    const mAcc = new THREE.Mesh(wingParts.accentGeo, accentMat);
    mAcc.position.x = -side * elbowOffset;
    mAcc.castShadow = false;
    mAcc.receiveShadow = false;
    elbowPivot.add(mAcc);
  }

  pivot.add(elbowPivot);
  parentGroup.add(pivot);
  return { pivot, elbowPivot, side };
}

function buildProceduralMinion(spec, coatMat, accentMat, motionSeed = 0) {
  const group = new THREE.Group();
  const type = String(spec.type || 'vermin').toLowerCase();
  const subType = normalizedSubType(spec) || 'bug';
  const role = String(spec.role || 'attack').toLowerCase();
  const rank = gradeRankFromSpec(spec);
  const gradeScale = 0.78 + (rank - 1) * 0.24;

  const { coatGeo, accentGeo } = getMergedMorphGeometries(type, subType, role, rank);

  if (coatGeo) {
    const coatMesh = new THREE.Mesh(coatGeo, coatMat);
    coatMesh.castShadow = false;
    coatMesh.receiveShadow = false;
    group.add(coatMesh);
  }

  if (accentGeo) {
    const accentMesh = new THREE.Mesh(accentGeo, accentMat);
    accentMesh.castShadow = false;
    accentMesh.receiveShadow = false;
    group.add(accentMesh);
  }

  if (isFlyingMinionSpec(spec)) {
    const wings = getCrowWingGeometries(role, rank);
    const roleWidthMult = role === 'defense' ? 1.2 : role === 'support' ? 1.05 : 1.0;
    const shoulderX = 0.1 * roleWidthMult;
    const shoulderY = 0.24 + rank * 0.012;
    const shoulderZ = 0.02;

    const leftWing = attachWingPivot(
      group,
      wings.left,
      coatMat,
      accentMat,
      -shoulderX,
      shoulderY,
      shoulderZ,
      -1
    );
    const rightWing = attachWingPivot(
      group,
      wings.right,
      coatMat,
      accentMat,
      shoulderX,
      shoulderY,
      shoulderZ,
      1
    );

    const n1 = seededUnitFloat(motionSeed * 3.17 + 1.1);
    const n2 = seededUnitFloat(motionSeed * 7.41 + 2.7);
    const n3 = seededUnitFloat(motionSeed * 11.83 + 4.3);
    const n4 = seededUnitFloat(motionSeed * 17.29 + 6.9);

    group.userData.wingPivots = [leftWing, rightWing];
    group.userData.flapPhaseOffset = n1 * Math.PI * 2;
    group.userData.flapRateScale = 0.72 + n2 * 0.56;
    group.userData.flapAmpScale = 0.8 + n3 * 0.45;
    group.userData.flapAsymmetry = (n4 - 0.5) * 0.14;
    group.userData.glideCycleOffset = n3 * Math.PI * 2;
  }

  group.scale.multiplyScalar(gradeScale);
  return group;
}

export function applyMinionFlightMotion(object3d, timeSec, speed = 0, options = {}) {
  if (!object3d) return;
  const wingPivots = object3d.userData?.wingPivots;
  if (!Array.isArray(wingPivots) || wingPivots.length === 0) return;

  const stride = Math.max(1, Number(options.flapStride) || 1);
  const stepTick = Math.max(0, Number(options.stepTick) || 0);
  if (stride > 1 && stepTick % stride !== 0) return;

  const phaseOffset = Number(object3d.userData?.flapPhaseOffset) || 0;
  const rateScale = Number(object3d.userData?.flapRateScale) || 1;
  const ampScale = Number(object3d.userData?.flapAmpScale) || 1;
  const asymmetry = Number(object3d.userData?.flapAsymmetry) || 0;
  const glideOffset = Number(object3d.userData?.glideCycleOffset) || 0;

  const speedBoost = Math.min(1.5, Math.max(0, speed) * 0.12);
  const baseFreq = (7.2 + speedBoost * 3.0) * rateScale;
  const phase = timeSec * baseFreq + phaseOffset;
  const glideEnv = 0.58 + 0.42 * Math.sin(timeSec * 1.35 + glideOffset);
  const primaryWave = Math.sin(phase) + 0.12 * Math.sin(phase * 2);
  const flapAmp = (0.48 + speedBoost * 0.13) * ampScale * glideEnv;
  const recovery = Math.cos(phase);

  for (const wing of wingPivots) {
    if (!wing?.pivot) continue;
    const sideBias = wing.side < 0 ? asymmetry : -asymmetry;
    // Z drives the powerful up/down stroke. X twists the trailing edge and Y
    // sweeps the wing slightly back on recovery, avoiding a flat propeller flap.
    wing.pivot.rotation.z = wing.side * primaryWave * flapAmp * 0.78 + sideBias;
    wing.pivot.rotation.x = 0.08 + recovery * 0.12;
    wing.pivot.rotation.y = wing.side * (0.045 + Math.max(0, recovery) * 0.075);

    // The outer wing follows the shoulder with a small phase lag. It flexes
    // more on recovery and opens on the power stroke, giving the existing
    // silhouette a natural two-section wing motion without changing geometry.
    if (wing.elbowPivot) {
      const elbowFlex = (Math.sin(phase - 0.62) * 0.16 + recovery * 0.055) * ampScale;
      wing.elbowPivot.rotation.z = wing.side * elbowFlex;
      wing.elbowPivot.rotation.x = -0.035 - Math.max(0, recovery) * 0.045;
    }
  }
}

export async function createMinionMorphMesh(spec = {}, options = {}) {
  const coatMat = getCachedStandardMaterial(spec.coat_hex, '#4b5563', 0.55, 0.2);
  const accentMat = getCachedStandardMaterial(spec.accent_hex, '#f59e0b', 0.4, 0.35);
  const motionSeed = Number(options.motionSeed ?? spec.slot ?? spec.index ?? 0) || 0;

  if (String(spec.source_mode || 'procedural').toLowerCase() === 'glb') {
    const glbUrl = resolveGlbUrl(spec.glb_path, options.modelsBaseUrl);
    if (glbUrl) {
      try {
        const sourceScene = await loadCachedGlb(glbUrl);
        const clone = sourceScene.clone(true);
        applyColorsToHierarchy(clone, coatMat, accentMat);
        const rank = gradeRankFromSpec(spec);
        clone.scale.multiplyScalar(0.8 + (rank - 1) * 0.22);
        return clone;
      } catch (err) {
        console.warn('GLB minion load failed, falling back to procedural morph:', glbUrl, err);
      }
    }
  }

  return buildProceduralMinion(spec, coatMat, accentMat, motionSeed);
}