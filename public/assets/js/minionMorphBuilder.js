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
}) {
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
  const cacheKey = `crow_wings_v4|${role}|${rank}`;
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
  const key = `creature_style_v1|${type}|${subType}|${role}|${rank}`;
  if (mergedMorphCache.has(key)) return mergedMorphCache.get(key);

  const coatParts = [];
  const accentParts = [];
  const roleWidth = role === 'defense' ? 1.12 : role === 'support' ? 1.04 : 1;
  const addIco = (bucket, radius, pos, scale = [1, 1, 1], detail = 1) =>
    pushTransformedPart(bucket, new THREE.IcosahedronGeometry(radius, detail), { pos, scale });
  const addCone = (bucket, radius, height, pos, rot = [0, 0, 0], radial = 5, scale = [1, 1, 1]) =>
    pushTransformedPart(bucket, new THREE.ConeGeometry(radius, height, radial), { pos, rot, scale });

  if (subType === 'crow') {
    // Compact corvid body: deep chest, sloped back, raised neck and distinct
    // head/beak. Forward is +Z; the long tail points toward -Z.
    addIco(coatParts, 0.19 * roleWidth, [0, 0.205, -0.015], [0.88, 0.92, 1.48]);
    addIco(coatParts, 0.105, [0, 0.295, 0.17], [0.88, 1.0, 1.05]);
    addIco(coatParts, 0.082, [0, 0.345, 0.245], [0.92, 0.9, 0.92]);
    addCone(accentParts, 0.035 + rank * 0.003, 0.17, [0, 0.325, 0.355],
      [Math.PI / 2, 0, 0], 5, [0.8, 1, 1.05]);
    // A narrow, tapered tail fan rather than a single blunt cone.
    for (let i = -2; i <= 2; i += 1) {
      addCone(coatParts, 0.025, 0.34 + rank * 0.012, [i * 0.027, 0.17, -0.31],
        [-Math.PI / 2, 0, i * 0.075], 4, [0.9, 1, 0.72]);
    }
    // Long shanks and small feet establish the bird's ground silhouette.
    pushLegPairParts(accentParts, 0.045, 0.075, 0.075, 0.15, 0.013, 0.10);
    for (const side of [-1, 1]) {
      addCone(accentParts, 0.012, 0.085, [side * 0.075, 0.018, 0.085],
        [Math.PI / 2, 0, side * 0.16], 4, [1, 1, 0.55]);
      addIco(accentParts, 0.018, [side * 0.072, 0.35, 0.292], [0.65, 0.65, 0.5], 0);
    }
    if (rank >= 3) addIco(accentParts, 0.045, [0, 0.405, 0.19], [1.0, 0.45, 0.9], 0);
    if (rank >= 4) {
      addCone(accentParts, 0.022, 0.11, [0, 0.43, 0.16], [-0.45, 0, 0], 4);
    }
  } else if (subType === 'rat') {
    // Low, elongated rodent with a tapered muzzle, visible ears, haunches,
    // four short legs and a long tapering tail.
    addIco(coatParts, 0.18 * roleWidth, [0, 0.16, -0.035], [1.0, 0.78, 1.48]);
    addIco(coatParts, 0.112, [0, 0.205, 0.205], [0.9, 0.82, 1.05]);
    addCone(coatParts, 0.061, 0.19, [0, 0.17, 0.345], [Math.PI / 2, 0, 0], 5, [0.78, 0.72, 1.0]);
    for (const side of [-1, 1]) {
      addIco(accentParts, 0.055, [side * 0.078, 0.285, 0.19], [0.65, 1.35, 0.42], 0);
      addIco(accentParts, 0.014, [side * 0.092, 0.225, 0.265], [0.7, 0.7, 0.55], 0);
    }
    // Tail is a single tapered low-sided segment, not a string of beads.
    pushTransformedPart(coatParts, new THREE.CylinderGeometry(0.009, 0.026, 0.43, 5), {
      pos: [0, 0.13, -0.39], rot: [-Math.PI / 2, 0, 0],
    });
    pushLegPairParts(coatParts, 0.105, 0.065, 0.105, 0.115, 0.021, 0.28);
    pushLegPairParts(coatParts, -0.13, 0.065, 0.12, 0.12, 0.022, 0.3);
    if (rank >= 2) {
      addIco(accentParts, 0.018, [0, 0.19, 0.415], [1, 0.65, 0.55], 0);
    }
    if (rank >= 3) {
      addIco(accentParts, 0.045, [0, 0.31, 0.16], [1.2, 0.45, 0.7], 0);
    }
    if (rank >= 4) {
      for (const side of [-1, 1]) addCone(accentParts, 0.018, 0.09,
        [side * 0.07, 0.34, 0.13], [0, 0, -side * 0.35], 4);
    }
  } else if (type === 'snake' || subType === 'viper' || subType === 'snake') {
    // Overlapping faceted body sections form one continuous serpentine curve;
    // overlap avoids the disconnected bead appearance of the previous model.
    const segments = 9 + rank;
    for (let i = 0; i < segments; i += 1) {
      const t = i / (segments - 1);
      const z = 0.28 - t * 0.78;
      const x = Math.sin(t * Math.PI * 2.0) * (0.105 + rank * 0.008);
      const y = 0.095 + Math.sin(t * Math.PI) * 0.035;
      const radius = (0.092 - t * 0.048) * roleWidth;
      addIco(i % 4 === 0 ? accentParts : coatParts, radius, [x, y, z],
        [1.0, 0.78, 1.28], 0);
    }
    addIco(coatParts, 0.095, [0, 0.14, 0.34], [0.88, 0.8, 1.2], 0);
    addIco(accentParts, 0.014, [-0.052, 0.17, 0.405], [0.7, 0.7, 0.7], 0);
    addIco(accentParts, 0.014, [0.052, 0.17, 0.405], [0.7, 0.7, 0.7], 0);
    addCone(coatParts, 0.052, 0.14, [0, 0.115, 0.45], [Math.PI / 2, 0, 0], 5, [0.8, 0.7, 1]);
    if (subType === 'viper' || rank >= 2) {
      // Low, swept viper brow/cheek planes; no oversized horns that change
      // the underlying species silhouette.
      for (const side of [-1, 1]) {
        addCone(accentParts, 0.018, 0.085, [side * 0.064, 0.205, 0.32],
          [0.15, 0, -side * 0.48], 4);
      }
    }
    if (rank >= 3) {
      addIco(accentParts, 0.12, [0, 0.18, 0.29], [1.8, 0.75, 0.42], 0);
    }
    if (rank >= 4) {
      for (let i = 0; i < 3; i += 1) addCone(accentParts, 0.014, 0.075,
        [0, 0.19, 0.05 - i * 0.13], [-0.35, 0, 0], 4);
    }
  } else {
    // Beetle: broad domed wing case, separate pronotum/head, six articulated
    // legs and small antennae. Large planes keep the reference's faceted look.
    addIco(coatParts, 0.22 * roleWidth, [0, 0.19, -0.075], [1.0, 0.9, 1.38]);
    addIco(accentParts, 0.19 * roleWidth, [0, 0.255, -0.065], [0.98, 0.72, 1.34]);
    addIco(coatParts, 0.105, [0, 0.19, 0.205], [0.95, 0.82, 0.88]);
    addIco(coatParts, 0.072, [0, 0.16, 0.29], [0.95, 0.75, 0.75], 0);
    for (const side of [-1, 1]) {
      addIco(accentParts, 0.022, [side * 0.065, 0.205, 0.345], [0.8, 0.8, 0.6], 0);
      addCone(coatParts, 0.012, 0.12, [side * 0.035, 0.245, 0.34],
        [0.2, 0, side * 0.32], 4);
    }
    for (let pair = 0; pair < 3; pair += 1) {
      const z = 0.105 - pair * 0.16;
      pushLegPairParts(coatParts, z, 0.075, 0.19, 0.17, 0.018, 0.48);
    }
    if (rank >= 2) {
      addIco(accentParts, 0.065, [0, 0.345, -0.075], [1.2, 0.48, 1.0], 0);
    }
    if (rank >= 3) {
      for (const side of [-1, 1]) addCone(accentParts, 0.025, 0.13,
        [side * 0.12, 0.30, 0.20], [0.2, 0, -side * 0.5], 4);
    }
    if (rank >= 4) {
      addIco(accentParts, 0.08, [0, 0.39, -0.10], [1.25, 0.45, 1.1], 0);
    }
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

  if (wingParts.coatGeo) {
    const mCoat = new THREE.Mesh(wingParts.coatGeo, coatMat);
    mCoat.castShadow = false;
    mCoat.receiveShadow = false;
    pivot.add(mCoat);
  }
  if (wingParts.accentGeo) {
    const mAcc = new THREE.Mesh(wingParts.accentGeo, accentMat);
    mAcc.castShadow = false;
    mAcc.receiveShadow = false;
    pivot.add(mAcc);
  }

  parentGroup.add(pivot);
  return { pivot, side };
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
    wing.pivot.rotation.z = wing.side * primaryWave * flapAmp + sideBias;
    wing.pivot.rotation.x = 0.08 + recovery * 0.12;
    wing.pivot.rotation.y = wing.side * (0.045 + Math.max(0, recovery) * 0.075);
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