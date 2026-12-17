import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const gltfLoader = new GLTFLoader();
const glbCache = new Map();
const geoCache = new Map();
const matCache = new Map();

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

function getCachedGeometry(key, factory) {
  if (geoCache.has(key)) return geoCache.get(key);
  const geo = factory();
  geoCache.set(key, geo);
  return geo;
}

function getCachedMaterial(hex, role = 'coat') {
  const cleanHex = String(hex || (role === 'accent' ? '#f59e0b' : '#4b5563')).toLowerCase();
  const key = `${role}:${cleanHex}`;
  if (matCache.has(key)) return matCache.get(key);

  const mat = new THREE.MeshStandardMaterial({
    color: cleanHex,
    roughness: role === 'accent' ? 0.42 : 0.58,
    metalness: role === 'accent' ? 0.32 : 0.16,
    flatShading: true,
  });
  matCache.set(key, mat);
  return mat;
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

function applyColorsToHierarchy(root, coatMat, accentMat) {
  let meshIdx = 0;
  root.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = false;
    child.receiveShadow = true;
    child.material = meshIdx % 4 === 0 ? accentMat : coatMat;
    meshIdx += 1;
  });
}

function addLegPair(group, zPos, yPos, spreadX, length, radius, mat, tiltZ = 0.35) {
  const geo = getCachedGeometry(
    `leg:${radius.toFixed(3)}:${length.toFixed(3)}`,
    () => new THREE.CylinderGeometry(radius * 0.72, radius, length, 4)
  );
  [-1, 1].forEach((side) => {
    const leg = new THREE.Mesh(geo, mat);
    leg.position.set(side * spreadX, yPos, zPos);
    leg.rotation.z = -side * tiltZ;
    leg.rotation.x = 0.2;
    group.add(leg);
  });
}

function addHornPair(group, xPos, yPos, zPos, length, radius, mat, flareOut = 0.35) {
  const geo = getCachedGeometry(
    `horn:${radius.toFixed(3)}:${length.toFixed(3)}`,
    () => new THREE.ConeGeometry(radius, length, 4)
  );
  [-1, 1].forEach((side) => {
    const horn = new THREE.Mesh(geo, mat);
    horn.position.set(side * xPos, yPos, zPos);
    horn.rotation.x = Math.PI * 0.36;
    horn.rotation.z = -side * flareOut;
    group.add(horn);
  });
}

function buildProceduralMinion(spec, coatMat, accentMat) {
  const group = new THREE.Group();
  const type = String(spec.type || 'vermin').toLowerCase();
  const subType = String(spec.sub_type || 'bug').toLowerCase();
  const role = String(spec.role || 'attack').toLowerCase();
  const rank = gradeRankFromSpec(spec);

  const gradeScale = 0.78 + (rank - 1) * 0.24;
  const roleWidthMult = role === 'defense' ? 1.2 : role === 'support' ? 1.05 : 1.0;

  if (type === 'snake') {
    const segments = 3 + rank * 2;
    const segGeo = getCachedGeometry('snake_seg_octa', () => new THREE.OctahedronGeometry(0.1, 0));
    for (let i = 0; i < segments; i += 1) {
      const t = i / Math.max(1, segments - 1);
      const swell = Math.sin(t * Math.PI) * (0.04 + rank * 0.015);
      const rad = Math.max(0.035, (0.11 - t * 0.06 + swell) * roleWidthMult);
      const seg = new THREE.Mesh(segGeo, i % 3 === 0 ? accentMat : coatMat);
      const waveX = Math.sin(t * Math.PI * 2.2) * (0.12 + rank * 0.025);
      const liftY = 0.09 + Math.cos(t * Math.PI * 1.4) * (0.04 * rank);
      seg.position.set(waveX, liftY, -t * (0.52 + rank * 0.09));
      seg.scale.set(rad * 11.5, rad * 8.5, rad * 13.5);
      group.add(seg);
    }

    const headGeo = getCachedGeometry('snake_head', () => new THREE.ConeGeometry(0.12, 0.26, 5));
    const head = new THREE.Mesh(headGeo, coatMat);
    head.rotation.x = Math.PI * 0.5;
    head.position.set(0, 0.14 + rank * 0.02, 0.14);
    head.scale.setScalar(0.9 + rank * 0.08);
    group.add(head);

    if (rank >= 2 || subType === 'viper' || subType === 'wyrm') {
      addHornPair(group, 0.055, 0.11 + rank * 0.015, 0.24, 0.11 + rank * 0.02, 0.018, accentMat, 0.22);
    }
    if (rank >= 3 || subType === 'hooded') {
      const hoodGeo = getCachedGeometry('snake_hood', () => new THREE.BoxGeometry(0.28, 0.2, 0.035));
      const hood = new THREE.Mesh(hoodGeo, accentMat);
      hood.position.set(0, 0.17 + rank * 0.02, 0.08);
      hood.scale.setScalar(0.85 + rank * 0.08);
      group.add(hood);
    }
    if (rank >= 4 || subType === 'wyrm') {
      const spikeGeo = getCachedGeometry('snake_spike', () => new THREE.ConeGeometry(0.035, 0.14, 4));
      for (let s = 0; s < 3; s += 1) {
        const spike = new THREE.Mesh(spikeGeo, accentMat);
        spike.position.set(0, 0.2 + rank * 0.02, 0.02 - s * 0.18);
        spike.rotation.x = -0.35;
        group.add(spike);
      }
    }
  } else if (subType === 'crow') {
    const bodyGeo = getCachedGeometry('crow_body', () => new THREE.OctahedronGeometry(0.18, 0));
    const body = new THREE.Mesh(bodyGeo, coatMat);
    body.scale.set(0.95 * roleWidthMult, 1.05 * roleWidthMult, 1.35 * roleWidthMult);
    body.position.set(0, 0.22, 0);
    group.add(body);

    const beakGeo = getCachedGeometry('crow_beak', () => new THREE.ConeGeometry(0.05, 0.2, 4));
    const beak = new THREE.Mesh(beakGeo, accentMat);
    beak.rotation.x = Math.PI * 0.5;
    beak.position.set(0, 0.26, 0.26);
    group.add(beak);

    const wingGeo = getCachedGeometry('crow_wing', () => new THREE.BoxGeometry(0.36, 0.035, 0.24));
    [-1, 1].forEach((side) => {
      const wing = new THREE.Mesh(wingGeo, rank >= 3 ? accentMat : coatMat);
      wing.position.set(side * (0.24 + rank * 0.03), 0.25 + rank * 0.02, 0.02);
      wing.scale.x = 0.75 + rank * 0.18;
      wing.rotation.z = side * (0.28 + rank * 0.08);
      group.add(wing);
    });

    addLegPair(group, 0.02, 0.08, 0.09, 0.14, 0.018, accentMat, 0.1);

    if (rank >= 3) {
      addHornPair(group, 0.04, 0.34, 0.12, 0.12, 0.02, accentMat, 0.15);
    }
  } else if (subType === 'rat') {
    const torsoGeo = getCachedGeometry('rat_torso', () => new THREE.OctahedronGeometry(0.19, 0));
    const torso = new THREE.Mesh(torsoGeo, coatMat);
    torso.scale.set(1.05 * roleWidthMult, 0.9 * roleWidthMult, 1.45 * roleWidthMult);
    torso.position.set(0, 0.18, 0);
    group.add(torso);

    const snoutGeo = getCachedGeometry('rat_snout', () => new THREE.ConeGeometry(0.075, 0.18, 5));
    const snout = new THREE.Mesh(snoutGeo, coatMat);
    snout.rotation.x = Math.PI * 0.5;
    snout.position.set(0, 0.18, 0.26);
    group.add(snout);

    const tailGeo = getCachedGeometry('rat_tail', () => new THREE.CylinderGeometry(0.012, 0.025, 0.38, 4));
    const tail = new THREE.Mesh(tailGeo, accentMat);
    tail.rotation.x = Math.PI * 0.38;
    tail.position.set(0, 0.2, -0.34);
    group.add(tail);

    addLegPair(group, 0.12, 0.08, 0.13, 0.14, 0.022, coatMat, 0.35);
    addLegPair(group, -0.11, 0.09, 0.14, 0.16, 0.026, coatMat, 0.35);

    if (rank >= 2) {
      addHornPair(group, 0.035, 0.14, 0.33, 0.09 + rank * 0.015, 0.015, accentMat, 0.08);
    }
    if (rank >= 3) {
      const ridgeGeo = getCachedGeometry('rat_ridge', () => new THREE.ConeGeometry(0.035, 0.11, 4));
      for (let r = 0; r < Math.min(3, rank - 1); r += 1) {
        const ridge = new THREE.Mesh(ridgeGeo, accentMat);
        ridge.position.set(0, 0.31, 0.08 - r * 0.11);
        ridge.rotation.x = -0.25;
        group.add(ridge);
      }
    }
  } else {
    // Default vermin sub-type: bug
    const thoraxGeo = getCachedGeometry('bug_thorax', () => new THREE.OctahedronGeometry(0.17, 0));
    const thorax = new THREE.Mesh(thoraxGeo, coatMat);
    thorax.scale.set(1.1 * roleWidthMult, 0.85 * roleWidthMult, 1.2 * roleWidthMult);
    thorax.position.set(0, 0.17, 0.06);
    group.add(thorax);

    const abdomenGeo = getCachedGeometry('bug_abdomen', () => new THREE.OctahedronGeometry(0.2, 0));
    const abdomen = new THREE.Mesh(abdomenGeo, rank >= 3 ? accentMat : coatMat);
    abdomen.scale.set(1.15 * roleWidthMult, 0.9 * roleWidthMult, 1.35 * roleWidthMult);
    abdomen.position.set(0, 0.19, -0.18);
    group.add(abdomen);

    const legPairs = rank >= 3 ? 3 : 2;
    for (let p = 0; p < legPairs; p += 1) {
      const zOff = 0.12 - p * 0.14;
      addLegPair(group, zOff, 0.08, 0.15, 0.15 + rank * 0.015, 0.016, coatMat, 0.55);
    }

    if (rank >= 2) {
      addHornPair(group, 0.07, 0.14, 0.25, 0.15 + rank * 0.02, 0.022, accentMat, 0.35);
    }
    if (rank >= 4) {
      addHornPair(group, 0.04, 0.28, 0.18, 0.22, 0.028, accentMat, 0.18);
    }
  }

  group.scale.multiplyScalar(gradeScale);
  return group;
}

export async function createMinionMorphMesh(spec = {}, options = {}) {
  const coatMat = getCachedMaterial(spec.coat_hex, 'coat');
  const accentMat = getCachedMaterial(spec.accent_hex, 'accent');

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

  return buildProceduralMinion(spec, coatMat, accentMat);
}