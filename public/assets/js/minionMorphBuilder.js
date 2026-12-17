import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const gltfLoader = new GLTFLoader();
const glbCache = new Map();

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
    child.castShadow = true;
    child.receiveShadow = true;
    child.material = meshIdx % 4 === 0 ? accentMat : coatMat;
    meshIdx += 1;
  });
}

function addLegPair(group, zPos, yPos, spreadX, length, radius, coatMat, tiltZ = 0.35) {
  [-1, 1].forEach((side) => {
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.75, radius, length, 6),
      coatMat
    );
    leg.position.set(side * spreadX, yPos, zPos);
    leg.rotation.z = -side * tiltZ;
    leg.rotation.x = 0.2;
    leg.castShadow = true;
    group.add(leg);
  });
}

function addHornPair(group, xPos, yPos, zPos, length, radius, mat, flareOut = 0.35) {
  [-1, 1].forEach((side) => {
    const horn = new THREE.Mesh(
      new THREE.ConeGeometry(radius, length, 6),
      mat
    );
    horn.position.set(side * xPos, yPos, zPos);
    horn.rotation.x = Math.PI * 0.36;
    horn.rotation.z = -side * flareOut;
    horn.castShadow = true;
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
    const segments = 5 + rank * 2;
    for (let i = 0; i < segments; i += 1) {
      const t = i / Math.max(1, segments - 1);
      const swell = Math.sin(t * Math.PI) * (0.04 + rank * 0.015);
      const rad = Math.max(0.03, (0.11 - t * 0.065 + swell) * roleWidthMult);
      const seg = new THREE.Mesh(
        new THREE.DodecahedronGeometry(rad, 0),
        i % 3 === 0 ? accentMat : coatMat
      );
      const waveX = Math.sin(t * Math.PI * 2.2) * (0.12 + rank * 0.025);
      const liftY = 0.09 + Math.cos(t * Math.PI * 1.4) * (0.04 * rank);
      seg.position.set(waveX, liftY, -t * (0.55 + rank * 0.1));
      seg.scale.set(1.15, 0.85, 1.35);
      seg.castShadow = true;
      group.add(seg);
    }

    const head = new THREE.Mesh(
      new THREE.ConeGeometry(0.11 + rank * 0.015, 0.24 + rank * 0.03, 6),
      coatMat
    );
    head.rotation.x = Math.PI * 0.5;
    head.position.set(0, 0.14 + rank * 0.02, 0.14);
    head.castShadow = true;
    group.add(head);

    if (rank >= 2 || subType === 'viper' || subType === 'wyrm') {
      addHornPair(group, 0.055, 0.11 + rank * 0.015, 0.24, 0.11 + rank * 0.02, 0.018, accentMat, 0.22);
    }
    if (rank >= 3 || subType === 'hooded') {
      const hood = new THREE.Mesh(
        new THREE.BoxGeometry(0.24 + rank * 0.04, 0.18 + rank * 0.02, 0.04),
        accentMat
      );
      hood.position.set(0, 0.17 + rank * 0.02, 0.08);
      hood.castShadow = true;
      group.add(hood);
    }
    if (rank >= 4 || subType === 'wyrm') {
      for (let s = 0; s < 4; s += 1) {
        const spike = new THREE.Mesh(
          new THREE.ConeGeometry(0.035, 0.14, 5),
          accentMat
        );
        spike.position.set(0, 0.2 + rank * 0.02, 0.02 - s * 0.14);
        spike.rotation.x = -0.35;
        spike.castShadow = true;
        group.add(spike);
      }
    }
  } else if (subType === 'crow') {
    const body = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.17 * roleWidthMult, 0),
      coatMat
    );
    body.scale.set(0.95, 1.05, 1.35);
    body.position.set(0, 0.22, 0);
    body.castShadow = true;
    group.add(body);

    const beak = new THREE.Mesh(
      new THREE.ConeGeometry(0.045 + rank * 0.01, 0.18 + rank * 0.025, 5),
      accentMat
    );
    beak.rotation.x = Math.PI * 0.5;
    beak.position.set(0, 0.26, 0.26);
    beak.castShadow = true;
    group.add(beak);

    const wingSpan = 0.24 + rank * 0.07;
    [-1, 1].forEach((side) => {
      const wing = new THREE.Mesh(
        new THREE.BoxGeometry(wingSpan, 0.03 + rank * 0.008, 0.22 + rank * 0.03),
        rank >= 3 ? accentMat : coatMat
      );
      wing.position.set(side * (0.14 + wingSpan * 0.45), 0.25 + rank * 0.02, 0.02);
      wing.rotation.z = side * (0.28 + rank * 0.08);
      wing.castShadow = true;
      group.add(wing);
    });

    addLegPair(group, 0.02, 0.08, 0.09, 0.14, 0.018, accentMat, 0.1);

    if (rank >= 3) {
      addHornPair(group, 0.04, 0.34, 0.12, 0.12, 0.02, accentMat, 0.15);
    }
  } else if (subType === 'rat') {
    const torso = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.18 * roleWidthMult, 0),
      coatMat
    );
    torso.scale.set(1.05, 0.9, 1.45);
    torso.position.set(0, 0.18, 0);
    torso.castShadow = true;
    group.add(torso);

    const snout = new THREE.Mesh(
      new THREE.ConeGeometry(0.07, 0.18, 6),
      coatMat
    );
    snout.rotation.x = Math.PI * 0.5;
    snout.position.set(0, 0.18, 0.26);
    snout.castShadow = true;
    group.add(snout);

    const tail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.025, 0.36 + rank * 0.04, 6),
      accentMat
    );
    tail.rotation.x = Math.PI * 0.38;
    tail.position.set(0, 0.2, -0.34);
    tail.castShadow = true;
    group.add(tail);

    addLegPair(group, 0.12, 0.08, 0.13, 0.14, 0.022, coatMat, 0.35);
    addLegPair(group, -0.11, 0.09, 0.14, 0.16, 0.026, coatMat, 0.35);

    if (rank >= 2) {
      addHornPair(group, 0.035, 0.14, 0.33, 0.09 + rank * 0.015, 0.015, accentMat, 0.08);
    }
    if (rank >= 3) {
      for (let r = 0; r < rank - 1; r += 1) {
        const ridge = new THREE.Mesh(
          new THREE.ConeGeometry(0.035, 0.11, 5),
          accentMat
        );
        ridge.position.set(0, 0.31, 0.08 - r * 0.11);
        ridge.rotation.x = -0.25;
        ridge.castShadow = true;
        group.add(ridge);
      }
    }
  } else {
    // Default vermin sub-type: bug
    const thorax = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.16 * roleWidthMult, 0),
      coatMat
    );
    thorax.scale.set(1.1, 0.85, 1.2);
    thorax.position.set(0, 0.17, 0.06);
    thorax.castShadow = true;
    group.add(thorax);

    const abdomen = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.19 * roleWidthMult, 0),
      rank >= 3 ? accentMat : coatMat
    );
    abdomen.scale.set(1.15, 0.9, 1.35);
    abdomen.position.set(0, 0.19, -0.18);
    abdomen.castShadow = true;
    group.add(abdomen);

    const legPairs = rank >= 3 ? 4 : rank >= 2 ? 3 : 2;
    for (let p = 0; p < legPairs; p += 1) {
      const zOff = 0.12 - p * 0.11;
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
  const coatHex = String(spec.coat_hex || '#4b5563');
  const accentHex = String(spec.accent_hex || '#f59e0b');
  const coatMat = new THREE.MeshStandardMaterial({
    color: coatHex,
    roughness: 0.55,
    metalness: 0.2,
    flatShading: true,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.4,
    metalness: 0.35,
    flatShading: true,
  });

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