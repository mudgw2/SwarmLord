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
  const cacheKey = `crow_wings_v3|${role}|${rank}`;
  if (mergedMorphCache.has(cacheKey)) return mergedMorphCache.get(cacheKey);

  const roleWidthMult = role === 'defense' ? 1.12 : role === 'support' ? 1.04 : 1;
  const gradeSpan = 1 + (rank - 1) * 0.075;

  const buildSingleWing = (side) => {
    const coatParts = [];
    const accentParts = [];

    // ShapeGeometry is authored in the X/Z plane and turned face-up. Each
    // feather is a separate low-poly silhouette layered over the wing mantle.
    const addWingShape = (bucket, points, y) => {
      const shape = new THREE.Shape();
      points.forEach(([x, z], index) => {
        const px = side * x * gradeSpan * roleWidthMult;
        const pz = z * gradeSpan;
        if (index === 0) shape.moveTo(px, -pz);
        else shape.lineTo(px, -pz);
      });
      shape.closePath();
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false, steps: 1, curveSegments: 1 });
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(0, y, 0);
      pushTransformedPart(bucket, geometry);
    };

    const addFeather = (bucket, baseX, baseZ, tipX, tipZ, width, y) => {
      const dx = tipX - baseX;
      const dz = tipZ - baseZ;
      const length = Math.max(0.001, Math.hypot(dx, dz));
      const px = (-dz / length) * width * 0.5;
      const pz = (dx / length) * width * 0.5;
      const points = [
        [baseX - px * 0.48, baseZ - pz * 0.48],
        [baseX + dx * 0.42 - px, baseZ + dz * 0.42 - pz],
        [baseX + dx * 0.82 - px * 0.55, baseZ + dz * 0.82 - pz * 0.55],
        [tipX, tipZ],
        [baseX + dx * 0.82 + px * 0.55, baseZ + dz * 0.82 + pz * 0.55],
        [baseX + dx * 0.42 + px, baseZ + dz * 0.42 + pz],
        [baseX + px * 0.48, baseZ + pz * 0.48],
      ];
      addWingShape(bucket, points, y);
    };

    // Continuous wing mantle gives the feathers a believable shoulder-to-wrist
    // silhouette instead of the old disconnected box-and-cone construction.
    addWingShape(coatParts, [
      [0.015, 0.105], [0.16, 0.16], [0.39, 0.17], [0.62, 0.10],
      [0.79, -0.045], [0.84, -0.27], [0.73, -0.31],
      [0.59, -0.25], [0.45, -0.19], [0.29, -0.13],
      [0.14, -0.105], [0.025, -0.075],
    ], 0.008);

    // Long outer primaries form the recognizable fingered crow-wing edge.
    for (let i = 0; i < 7; i += 1) {
      const t = i / 6;
      addFeather(
        coatParts,
        0.38 + t * 0.18,
        0.035 - t * 0.12,
        0.69 + t * 0.19,
        -0.29 - t * 0.31,
        0.105 - t * 0.018,
        0.018 + (i % 2) * 0.001
      );
    }

    // Shorter secondaries overlap the inner trailing edge and create visible
    // feather layering without turning the silhouette into a rigid fan.
    for (let i = 0; i < 7; i += 1) {
      const t = i / 6;
      addFeather(
        coatParts,
        0.09 + t * 0.31,
        -0.035 - t * 0.045,
        0.20 + t * 0.36,
        -0.31 - t * 0.08,
        0.105,
        0.021 + (i % 2) * 0.001
      );
    }

    // Compact covert feathers blend the shoulder into the flight feathers.
    for (let i = 0; i < 4; i += 1) {
      const t = i / 3;
      addFeather(
        coatParts,
        0.035 + t * 0.19,
        0.105 - t * 0.035,
        0.15 + t * 0.22,
        -0.075 - t * 0.035,
        0.082,
        0.026
      );
    }

    // A compact shoulder/scapular mass gives the wing a physical attachment
    // to the torso at every grade; the coat material keeps it integrated.
    pushTransformedPart(
      coatParts,
      new THREE.IcosahedronGeometry(0.078 + rank * 0.003, 1),
      {
        pos: [side * 0.105, 0.026, 0.045],
        scale: [1.55, 0.48, 1.2],
      }
    );

    // Grade IV gains a subtle raised shoulder mantle; it remains the same
    // crow species and silhouette rather than becoming a different creature.
    if (rank >= 4) {
      pushTransformedPart(
        accentParts,
        new THREE.IcosahedronGeometry(0.075, 1),
        { pos: [side * 0.105, 0.034, 0.045], scale: [1.65, 0.42, 1.1] }
      );
    }

    const mergedCoat = coatParts.length ? mergeGeometries(coatParts, false) : null;
    const mergedAccent = accentParts.length ? mergeGeometries(accentParts, false) : null;
    for (const part of coatParts) part.dispose();
    for (const part of accentParts) part.dispose();
    return { coatGeo: mergedCoat, accentGeo: mergedAccent };
  };

  const result = { left: buildSingleWing(-1), right: buildSingleWing(1) };
  mergedMorphCache.set(cacheKey, result);
  return result;
}

function getMergedMorphGeometries(type, subType, role, rank) {
  const key = `${type}|${subType}|${role}|${rank}`;
  if (mergedMorphCache.has(key)) {
    return mergedMorphCache.get(key);
  }

  const coatParts = [];
  const accentParts = [];
  const roleWidthMult = role === 'defense' ? 1.2 : role === 'support' ? 1.05 : 1.0;

  if (type === 'snake') {
    const segments = 5 + rank * 2;
    for (let i = 0; i < segments; i += 1) {
      const t = i / Math.max(1, segments - 1);
      const swell = Math.sin(t * Math.PI) * (0.04 + rank * 0.015);
      const rad = Math.max(0.03, (0.11 - t * 0.065 + swell) * roleWidthMult);
      const waveX = Math.sin(t * Math.PI * 2.2) * (0.12 + rank * 0.025);
      const liftY = 0.09 + Math.cos(t * Math.PI * 1.4) * (0.04 * rank);
      const targetBucket = i % 3 === 0 ? accentParts : coatParts;

      pushTransformedPart(
        targetBucket,
        new THREE.OctahedronGeometry(rad, 0),
        {
          pos: [waveX, liftY, -t * (0.55 + rank * 0.1)],
          scale: [1.15, 0.85, 1.35],
        }
      );
    }

    pushTransformedPart(
      coatParts,
      new THREE.ConeGeometry(0.11 + rank * 0.015, 0.24 + rank * 0.03, 5),
      {
        pos: [0, 0.14 + rank * 0.02, 0.14],
        rot: [Math.PI * 0.5, 0, 0],
      }
    );

    if (rank >= 2 || subType === 'viper' || subType === 'wyrm') {
      pushHornPairParts(
        accentParts,
        0.055,
        0.11 + rank * 0.015,
        0.24,
        0.11 + rank * 0.02,
        0.018,
        0.22
      );
    }
    if (rank >= 3 || subType === 'hooded') {
      pushTransformedPart(
        accentParts,
        new THREE.BoxGeometry(0.24 + rank * 0.04, 0.18 + rank * 0.02, 0.04),
        {
          pos: [0, 0.17 + rank * 0.02, 0.08],
        }
      );
    }
    if (rank >= 4 || subType === 'wyrm') {
      for (let s = 0; s < 4; s += 1) {
        pushTransformedPart(
          accentParts,
          new THREE.ConeGeometry(0.035, 0.14, 5),
          {
            pos: [0, 0.2 + rank * 0.02, 0.02 - s * 0.14],
            rot: [-0.35, 0, 0],
          }
        );
      }
    }
  } else if (subType === 'crow') {
    pushTransformedPart(
      coatParts,
      new THREE.OctahedronGeometry(0.165 * roleWidthMult, 0),
      {
        pos: [0, 0.21, -0.02],
        rot: [-0.22, 0, 0],
        scale: [0.92, 0.95, 1.38],
      }
    );

    pushTransformedPart(
      coatParts,
      new THREE.OctahedronGeometry(0.095 * roleWidthMult, 0),
      {
        pos: [0, 0.30, 0.16],
        rot: [0.12, 0, 0],
        scale: [0.95, 0.95, 1.15],
      }
    );

    pushTransformedPart(
      accentParts,
      new THREE.ConeGeometry(0.036 + rank * 0.006, 0.16 + rank * 0.02, 5),
      {
        pos: [0, 0.285, 0.29],
        rot: [Math.PI * 0.56, 0, 0],
        scale: [0.85, 1, 1.15],
      }
    );

    // Five individually tapered tail feathers replace the old single cone.
    // Their slight fan keeps the crow silhouette readable from behind and above.
    for (let i = -2; i <= 2; i += 1) {
      pushTransformedPart(
        coatParts,
        new THREE.ConeGeometry(0.025 + rank * 0.003, 0.30 + rank * 0.025, 4),
        {
          pos: [i * 0.038, 0.18, -0.29],
          rot: [-Math.PI / 2, 0, i * 0.11],
          scale: [1, 1, 0.62],
        }
      );
    }

    pushLegPairParts(accentParts, 0.01, 0.075, 0.08, 0.13, 0.016, 0.12);

    if (rank >= 2) {
      pushHornPairParts(
        accentParts,
        0.035,
        0.35 + rank * 0.01,
        0.13,
        0.09 + rank * 0.02,
        0.016,
        0.16
      );
    }
    if (rank >= 4) {
      pushTransformedPart(
        accentParts,
        new THREE.ConeGeometry(0.03, 0.14, 4),
        {
          pos: [0, 0.38, 0.12],
          rot: [-0.45, 0, 0],
        }
      );
    }
  } else if (subType === 'rat') {
    pushTransformedPart(
      coatParts,
      new THREE.OctahedronGeometry(0.18 * roleWidthMult, 0),
      {
        pos: [0, 0.18, 0],
        scale: [1.05, 0.9, 1.45],
      }
    );

    pushTransformedPart(
      coatParts,
      new THREE.ConeGeometry(0.07, 0.18, 5),
      {
        pos: [0, 0.18, 0.26],
        rot: [Math.PI * 0.5, 0, 0],
      }
    );

    pushTransformedPart(
      accentParts,
      new THREE.CylinderGeometry(0.012, 0.025, 0.36 + rank * 0.04, 5),
      {
        pos: [0, 0.2, -0.34],
        rot: [Math.PI * 0.38, 0, 0],
      }
    );

    pushLegPairParts(coatParts, 0.12, 0.08, 0.13, 0.14, 0.022, 0.35);
    pushLegPairParts(coatParts, -0.11, 0.09, 0.14, 0.16, 0.026, 0.35);

    if (rank >= 2) {
      pushHornPairParts(accentParts, 0.035, 0.14, 0.33, 0.09 + rank * 0.015, 0.015, 0.08);
    }
    if (rank >= 3) {
      for (let r = 0; r < rank - 1; r += 1) {
        pushTransformedPart(
          accentParts,
          new THREE.ConeGeometry(0.035, 0.11, 5),
          {
            pos: [0, 0.31, 0.08 - r * 0.11],
            rot: [-0.25, 0, 0],
          }
        );
      }
    }
  } else {
    pushTransformedPart(
      coatParts,
      new THREE.OctahedronGeometry(0.16 * roleWidthMult, 0),
      {
        pos: [0, 0.17, 0.06],
        scale: [1.1, 0.85, 1.2],
      }
    );

    const abdomenBucket = rank >= 3 ? accentParts : coatParts;
    pushTransformedPart(
      abdomenBucket,
      new THREE.OctahedronGeometry(0.19 * roleWidthMult, 0),
      {
        pos: [0, 0.19, -0.18],
        scale: [1.15, 0.9, 1.35],
      }
    );

    const legPairs = rank >= 3 ? 4 : rank >= 2 ? 3 : 2;
    for (let p = 0; p < legPairs; p += 1) {
      const zOff = 0.12 - p * 0.11;
      pushLegPairParts(coatParts, zOff, 0.08, 0.15, 0.15 + rank * 0.015, 0.016, 0.55);
    }

    if (rank >= 2) {
      pushHornPairParts(accentParts, 0.07, 0.14, 0.25, 0.15 + rank * 0.02, 0.022, 0.35);
    }
    if (rank >= 4) {
      pushHornPairParts(accentParts, 0.04, 0.28, 0.18, 0.22, 0.028, 0.18);
    }
  }

  const mergedCoat = coatParts.length > 0 ? mergeGeometries(coatParts, false) : null;
  const mergedAccent = accentParts.length > 0 ? mergeGeometries(accentParts, false) : null;

  for (const part of coatParts) part.dispose();
  for (const part of accentParts) part.dispose();

  const result = { coatGeo: mergedCoat, accentGeo: mergedAccent };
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