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


function createClothHood(coatMat, coatDarkMat) {
  const group = new THREE.Group();
  group.name = 'swarmlord_cloth_hood';

  // The reference is a simple, faceted cloth cowl: rounded skull cover,
  // deep face aperture, angular cheek panels and a broad rear neck drape.
  // Keep the mesh deliberately low-poly; avoid piping, metal trim and cords.
  const shellMat = coatMat.clone();
  shellMat.flatShading = true;
  shellMat.needsUpdate = true;
  const shadowMat = coatDarkMat.clone();
  shadowMat.color.set('#20252b');
  shadowMat.roughness = 0.96;
  shadowMat.metalness = 0;
  shadowMat.flatShading = true;
  shadowMat.needsUpdate = true;

  function surface(rows, cols, pointAt, material, name) {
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
    return mesh;
  }

  // Crown wraps over the head and down to a broad, forward face opening.
  surface(10, 14, (v, u) => {
    const angle = (u * 2 - 1) * 1.43;
    const latitude = -0.06 + v * 1.60;
    const radius = Math.cos(latitude);
    return new THREE.Vector3(
      Math.sin(angle) * 0.205 * radius,
      0.015 + 0.190 * Math.sin(latitude),
      -0.018 - Math.cos(angle) * 0.222 * radius
    );
  }, shellMat, 'hood_fabric_crown');

  // Dark recessed opening gives the hood depth without creating a helmet visor.
  const opening = new THREE.Mesh(
    new THREE.SphereGeometry(0.148, 8, 6, 0, Math.PI * 2, 0.32, 1.18),
    shadowMat
  );
  opening.name = 'hood_face_shadow';
  opening.scale.set(0.82, 1.02, 0.20);
  opening.position.set(0, -0.005, -0.145);
  opening.castShadow = false;
  group.add(opening);

  // Angular cloth wings frame the face and taper into the cheek/neck area.
  for (const side of [-1, 1]) {
    surface(4, 3, (v, u) => {
      const xTop = 0.105 + 0.055 * u;
      const xBottom = 0.155 + 0.035 * u;
      const y = 0.105 - 0.235 * v + 0.018 * Math.sin(u * Math.PI);
      const z = -0.125 + 0.055 * v + 0.035 * u;
      return new THREE.Vector3(side * (xTop * (1 - v) + xBottom * v), y, z);
    }, shellMat, side < 0 ? 'hood_left_cheek_panel' : 'hood_right_cheek_panel');
  }

  // One continuous, broad rear cowl falls from the crown over the nape.
  surface(7, 12, (v, u) => {
    const angle = (u * 2 - 1) * 1.48;
    const width = 0.145 + 0.090 * v;
    const depth = 0.145 + 0.055 * v;
    const fold = Math.sin(angle * 4.0 + 0.4) * 0.008;
    const hem = Math.sin(angle * 3.0) * 0.018;
    return new THREE.Vector3(
      Math.sin(angle) * (width + fold),
      -0.035 - 0.285 * v + hem * v,
      0.015 + Math.cos(angle) * (depth + fold * 0.5) + 0.018 * v
    );
  }, shellMat, 'swarmlord_cloth_hood_drape');

  // A small inner rear surface prevents the nape from looking hollow in profile.
  surface(3, 8, (v, u) => {
    const x = (u * 2 - 1) * (0.12 + 0.035 * v);
    return new THREE.Vector3(x, -0.12 - 0.16 * v, 0.145 + 0.025 * v);
  }, coatDarkMat, 'hood_inner_nape');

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
      group.add(createClothHood(coatMat, coatDarkMat));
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