// File: public/assets/js/gearBuilder.js
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const gltfLoader = new GLTFLoader();
const gltfCache = new Map();

async function loadGearScene(url) {
  if (!url) return null;
  const key = String(url);
  if (!gltfCache.has(key)) {
    const pending = gltfLoader.loadAsync(key).then((gltf) => gltf.scene).catch((error) => {
      gltfCache.delete(key);
      throw error;
    });
    gltfCache.set(key, pending);
  }
  return gltfCache.get(key);
}

function makeGearMaterials(coatHex = '#3b5978', accentHex = '#38bdf8') {
  const coatMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(coatHex),
    roughness: 0.72,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

  const coatDarkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(coatHex).multiplyScalar(0.68),
    roughness: 0.82,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex),
    roughness: 0.42,
    metalness: 0.35,
    side: THREE.DoubleSide,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex).lerp(new THREE.Color('#ffffff'), 0.25),
    roughness: 0.45,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });

  return { coatMat, coatDarkMat, accentMat, trimMat };
}

function createLathedGarment(points, coatMat, accentMat, segments = 24, addTrimRingY = null, trimRadius = 0.16) {
  const group = new THREE.Group();
  const pts = points.map(([r, y]) => new THREE.Vector2(Math.max(0.004, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, coatMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  if (typeof addTrimRingY === 'number') {
    const ringGeo = new THREE.TorusGeometry(trimRadius, 0.012, 10, segments);
    ringGeo.rotateX(Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, accentMat);
    ring.position.y = addTrimRingY;
    ring.castShadow = true;
    group.add(ring);
  }

  return group;
}


function createClothHood(coatMat, coatDarkMat, trimMat) {
  const group = new THREE.Group();
  group.name = 'swarmlord_cloth_hood';

  function makeSurface(rows, cols, pointAt, material, name) {
    const positions = [];
    const indices = [];
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const p = pointAt(r / rows, c / cols);
        positions.push(p.x, p.y, p.z);
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c;
        const b = a + cols + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // A shaped crown wraps the top and rear of the skull while leaving the face open.
  makeSurface(28, 48, (v, u) => {
    const angle = (u * 2 - 1) * 1.48;
    const latitude = -0.10 + v * 1.58;
    const ripple = Math.sin(angle * 7.0 + 0.35) * 0.003;
    const radius = Math.cos(latitude);
    return new THREE.Vector3(
      Math.sin(angle) * (0.198 + ripple) * radius,
      0.012 + 0.184 * Math.sin(latitude),
      -0.018 - Math.cos(angle) * (0.214 + ripple) * radius
    );
  }, coatMat, 'hood_fabric_crown');

  // The rear panel falls from the skull to the nape, with sculpted gravity folds.
  makeSurface(32, 48, (v, u) => {
    const angle = (u * 2 - 1) * 1.48;
    const fold = Math.sin(angle * 8.5 + 0.5) * 0.009 + Math.sin(angle * 15.0 - 0.7) * 0.0035;
    const hem = Math.sin(angle * 5.0) * 0.018 + Math.cos(angle * 9.0) * 0.008;
    const t = v;
    const rx = 0.145 + 0.085 * t;
    const rz = 0.145 + 0.055 * t;
    return new THREE.Vector3(
      Math.sin(angle) * (rx + fold),
      -0.055 - 0.275 * t + hem * t + Math.sin(angle * 6.0) * 0.006 * t,
      -0.045 - Math.cos(angle) * (rz + fold * 0.55) - 0.018 * t
    );
  }, coatDarkMat, 'swarmlord_cloth_hood_drape');

  // Soft folded edges define the face opening without reading as metal trim.
  for (const side of [-1, 1]) {
    const points = [];
    for (let i = 0; i <= 24; i++) {
      const v = i / 24;
      const latitude = -0.10 + v * 1.58;
      const angle = side * 1.48;
      const radius = Math.cos(latitude);
      points.push(new THREE.Vector3(
        Math.sin(angle) * 0.202 * radius,
        0.012 + 0.184 * Math.sin(latitude),
        -0.018 - Math.cos(angle) * 0.218 * radius
      ));
    }
    const edge = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 36, 0.009, 8, false), coatDarkMat);
    edge.name = side < 0 ? 'hood_left_face_fold' : 'hood_right_face_fold';
    edge.castShadow = true;
    group.add(edge);
  }

  // Narrow raised seams accentuate several irregular folds down the hanging cloth.
  for (const angle of [-1.05, -0.62, -0.20, 0.20, 0.62, 1.05]) {
    const points = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const a = angle + Math.sin(t * Math.PI) * 0.035;
      const fold = Math.sin(a * 8.5 + 0.5) * 0.009;
      points.push(new THREE.Vector3(
        Math.sin(a) * (0.145 + 0.085 * t + fold),
        -0.055 - 0.275 * t + Math.sin(a * 5.0) * 0.012 * t,
        -0.045 - Math.cos(a) * (0.145 + 0.055 * t + fold * 0.55) - 0.018 * t
      ));
    }
    const ridge = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, 0.0045, 6, false), trimMat);
    ridge.name = 'hood_fabric_fold';
    ridge.castShadow = true;
    group.add(ridge);
  }
  return group;
}

export function createProceduralGearFallback(slot, modelKey, coatHex, accentHex) {
  const key = String(modelKey || '').toLowerCase();
  const s = String(slot || '').toLowerCase();
  const { coatMat, coatDarkMat, accentMat, trimMat } = makeGearMaterials(coatHex, accentHex);
  const group = new THREE.Group();
  group.name = `procedural_${s}_${key || 'item'}`;

  if (s === 'head') {
    if (key.includes('hood') || key.includes('cowl')) {
      group.add(createClothHood(coatMat, coatDarkMat, trimMat));
    } else {
      const hoodGeo = new THREE.SphereGeometry(0.205, 40, 24, Math.PI * 0.70, Math.PI * 1.60, 0, Math.PI * 0.66);
      const hood = new THREE.Mesh(hoodGeo, coatMat);
      hood.name = 'swarmlord_headwear_shell';
      hood.scale.set(1.04, 1.0, 1.12);
      hood.position.set(0, 0.015, -0.035);
      hood.castShadow = true;
      hood.receiveShadow = true;
      group.add(hood);
      if (key.includes('helm') || key.includes('iron') || key.includes('crown')) {
        const crest = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.09, 0.2), accentMat);
        crest.position.set(0, 0.19, -0.01);
        group.add(crest);
      }
    }
  } else if (s === 'torso') {
    const tunic = createLathedGarment(
      [
        [0.12, 0.24],
        [0.21, 0.16],
        [0.17, 0.02],
        [0.185, -0.06],
        [0.25, -0.24],
        [0.31, -0.38],
      ],
      coatMat,
      accentMat,
      24,
      -0.02,
      0.182
    );
    tunic.scale.set(1.15, 1.0, 0.82);
    group.add(tunic);

    const mantle = createLathedGarment(
      [
        [0.14, 0.23],
        [0.24, 0.14],
        [0.34, -0.12],
        [0.42, -0.34],
      ],
      coatDarkMat,
      trimMat,
      20
    );
    mantle.name = 'swarmlord_cloth_mantle';
    mantle.scale.set(1.1, 1.0, 0.72);
    mantle.position.set(0, 0.02, -0.05);
    group.add(mantle);
  } else if (s === 'legs') {
    const cuff = createLathedGarment(
      [
        [0.095, 0.12],
        [0.085, 0.0],
        [0.095, -0.12],
        [0.075, -0.16],
      ],
      coatDarkMat,
      accentMat,
      18,
      -0.11,
      0.092
    );
    group.add(cuff);
  } else if (s === 'weapon') {
    if (key.includes('blade') || key.includes('sword') || key.includes('dagger') || key.includes('bone')) {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.18, 12), coatDarkMat);
      grip.position.set(0, -0.04, 0);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.026, 0.055), accentMat);
      guard.position.set(0, 0.05, 0);
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.56, 6), trimMat);
      blade.scale.set(1.0, 1.0, 0.28);
      blade.position.set(0, 0.33, 0);
      group.add(grip, guard, blade);
    } else {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 1.35, 14), coatDarkMat);
      shaft.position.set(0, 0.18, 0);
      const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 1), accentMat);
      finial.position.set(0, 0.88, 0);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 10, 20), trimMat);
      ring.position.set(0, 0.88, 0);
      group.add(shaft, finial, ring);
    }
  } else {
    const fallback = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 1), accentMat);
    group.add(fallback);
  }

  return group;
}

export async function createHybridGearMesh(options = {}) {
  const {
    slot = '',
    modelKey = '',
    glbUrl = null,
    coatHex = '#3b5978',
    accentHex = '#38bdf8',
    gltfScene = null,
  } = options;

  if (!gltfScene && glbUrl) {
    try {
      gltfScene = await loadGearScene(glbUrl);
    } catch (error) {
      console.warn(`[Swarmlord] GLB load failed for ${glbUrl}; using procedural gear fallback.`, error);
    }
  }

  if (gltfScene) {
    let hasSkinned = false;
    gltfScene.traverse((obj) => {
      if (obj.isSkinnedMesh) hasSkinned = true;
    });
    const root = hasSkinned ? skeletonClone(gltfScene) : gltfScene.clone(true);
    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    root.userData.gearSource = 'glb';
    if (glbUrl) root.userData.gearUrl = glbUrl;
    return root;
  }

  const proc = createProceduralGearFallback(slot, modelKey, coatHex, accentHex);
  proc.userData.gearSource = 'procedural';
  return proc;
}