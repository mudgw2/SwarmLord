import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const glbCache = new Map();

function candidateGlbPaths(modelKey, modelsBaseUrl) {
  const base = String(modelsBaseUrl || './assets/models').replace(/\/+$/, '');
  const key = String(modelKey || '').trim().replace(/^\/+|\/+$/g, '');
  if (!key) return [];
  return [
    `${base}/${key}/${key}.glb`,
    `${base}/${key}/mesh.glb`,
    `${base}/${key}/model.glb`,
    `${base}/${key}.glb`,
  ];
}

function applyMaterialColors(object3d, coatHex, accentHex) {
  if (!object3d) return;
  const coatColor = coatHex ? new THREE.Color(coatHex) : null;
  const accentColor = accentHex ? new THREE.Color(accentHex) : null;

  object3d.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const updated = mats.map((mat) => {
      const cloned = mat.clone();
      const label = `${obj.name || ''} ${cloned.name || ''}`.toLowerCase();
      if (label.includes('accent') || label.includes('trim')) {
        if (accentColor && cloned.color) cloned.color.copy(accentColor);
      } else if (coatColor && cloned.color) {
        cloned.color.copy(coatColor);
      }
      return cloned;
    });
    obj.material = Array.isArray(obj.material) ? updated : updated[0];
  });
}

async function tryLoadGlb(modelKey, modelsBaseUrl, coatHex, accentHex) {
  const cacheKey = `${modelsBaseUrl}::${modelKey}`;
  if (glbCache.has(cacheKey)) {
    const cached = await glbCache.get(cacheKey);
    if (!cached) return null;
    const cloned = cached.clone(true);
    applyMaterialColors(cloned, coatHex, accentHex);
    return cloned;
  }

  const pending = (async () => {
    for (const url of candidateGlbPaths(modelKey, modelsBaseUrl)) {
      try {
        const gltf = await loader.loadAsync(url);
        const root = gltf.scene || gltf.scenes?.[0];
        if (root) {
          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          return root;
        }
      } catch (_) {
        // Missing .glb falls through to sculpted procedural mesh
      }
    }
    return null;
  })();

  glbCache.set(cacheKey, pending);
  const resolved = await pending;
  if (!resolved) return null;
  const cloned = resolved.clone(true);
  applyMaterialColors(cloned, coatHex, accentHex);
  return cloned;
}

function makeSculptedLathe(points, segments = 24, radialScaleX = 1.0, radialScaleZ = 1.0) {
  const geo = new THREE.LatheGeometry(points, segments);
  geo.computeVertexNormals();
  if (radialScaleX !== 1.0 || radialScaleZ !== 1.0) {
    geo.scale(radialScaleX, 1.0, radialScaleZ);
  }
  return geo;
}

function buildSculptedGear(slot, modelKey, coatHex, accentHex) {
  const key = String(modelKey || '').toLowerCase();
  const coat = new THREE.Color(coatHex || '#3b5978');
  const accent = new THREE.Color(accentHex || '#38bdf8');

  const clothMat = new THREE.MeshStandardMaterial({
    color: coat,
    roughness: 0.78,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: accent,
    roughness: 0.42,
    metalness: 0.35,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: coat.clone().multiplyScalar(0.55),
    roughness: 0.85,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

  const group = new THREE.Group();
  group.name = `swarmlord_gear_${slot}_${key}`;

  if (slot === 'head') {
    const isHelm = key.includes('helm') || key.includes('iron');
    const profile = isHelm
      ? [
          new THREE.Vector2(0.001, 0.17),
          new THREE.Vector2(0.08, 0.155),
          new THREE.Vector2(0.135, 0.09),
          new THREE.Vector2(0.145, 0.01),
          new THREE.Vector2(0.13, -0.02),
        ]
      : [
          new THREE.Vector2(0.001, 0.18),
          new THREE.Vector2(0.09, 0.155),
          new THREE.Vector2(0.155, 0.075),
          new THREE.Vector2(0.165, -0.04),
          new THREE.Vector2(0.195, -0.14),
        ];

    const shell = new THREE.Mesh(
      makeSculptedLathe(profile, 24, 1.02, 1.12),
      isHelm ? trimMat : clothMat
    );
    shell.position.set(0, 0.04, -0.015);
    group.add(shell);

    const browBand = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.014, 10, 24), trimMat);
    browBand.rotation.x = Math.PI / 2;
    browBand.scale.set(1.0, 1.12, 1.0);
    browBand.position.set(0, 0.02, 0.0);
    group.add(browBand);

    if (isHelm) {
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.1, 0.2), darkTrimMat);
      crest.position.set(0, 0.18, 0.0);
      group.add(crest);
    }
  } else if (slot === 'torso') {
    const tunicProfile = [
      new THREE.Vector2(0.08, 0.04),
      new THREE.Vector2(0.18, 0.01),
      new THREE.Vector2(0.21, -0.08),
      new THREE.Vector2(0.165, -0.18),
      new THREE.Vector2(0.195, -0.32),
      new THREE.Vector2(0.245, -0.46),
    ];
    const tunic = new THREE.Mesh(makeSculptedLathe(tunicProfile, 24, 1.18, 0.78), clothMat);
    tunic.position.set(0, 0.02, 0);
    group.add(tunic);

    const hemTrim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.014, 10, 24), trimMat);
    hemTrim.rotation.x = Math.PI / 2;
    hemTrim.scale.set(1.18, 0.78, 1.0);
    hemTrim.position.set(0, -0.44, 0);
    group.add(hemTrim);

    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.018, 10, 24), darkTrimMat);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.18, 0.78, 1.0);
    belt.position.set(0, -0.16, 0);
    group.add(belt);
  } else if (slot === 'legs') {
    const legProfile = [
      new THREE.Vector2(0.068, 0.0),
      new THREE.Vector2(0.062, -0.14),
      new THREE.Vector2(0.052, -0.28),
      new THREE.Vector2(0.058, -0.31),
    ];
    for (const side of [-1, 1]) {
      const legWrap = new THREE.Mesh(makeSculptedLathe(legProfile, 18, 1.0, 1.05), clothMat);
      legWrap.position.set(side * 0.1, -0.04, 0);
      group.add(legWrap);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.01, 8, 18), trimMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(side * 0.1, -0.34, 0);
      group.add(cuff);
    }
  } else if (slot === 'weapon') {
    if (key.includes('blade') || key.includes('bone')) {
      const bladeShape = new THREE.Shape();
      bladeShape.moveTo(-0.025, 0);
      bladeShape.lineTo(0.025, 0);
      bladeShape.lineTo(0.016, 0.36);
      bladeShape.lineTo(0, 0.46);
      bladeShape.lineTo(-0.016, 0.36);
      bladeShape.closePath();

      const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.004,
        bevelSegments: 2,
      });
      bladeGeo.center();
      const blade = new THREE.Mesh(bladeGeo, trimMat);
      blade.position.set(0, 0.24, 0.03);

      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.024, 0.04), darkTrimMat);
      guard.position.set(0, 0.01, 0.03);
      group.add(blade, guard);
    } else {
      const shaftProfile = [
        new THREE.Vector2(0.018, -0.35),
        new THREE.Vector2(0.024, 0.0),
        new THREE.Vector2(0.019, 0.65),
        new THREE.Vector2(0.028, 0.95),
      ];
      const staff = new THREE.Mesh(makeSculptedLathe(shaftProfile, 16), clothMat);
      staff.position.set(0, 0.15, 0.04);

      const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.058, 1), trimMat);
      finial.position.set(0, 1.13, 0.04);
      group.add(staff, finial);
    }
  }

  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return group;
}

export async function createHybridGearMesh({
  slot,
  modelKey,
  coatHex = '#3b5978',
  accentHex = '#38bdf8',
  modelsBaseUrl = './assets/models',
}) {
  if (!modelKey || String(modelKey).toLowerCase() === 'none') {
    return null;
  }
  const externalGlb = await tryLoadGlb(modelKey, modelsBaseUrl, coatHex, accentHex);
  if (externalGlb) {
    return externalGlb;
  }
  return buildSculptedGear(slot, modelKey, coatHex, accentHex);
}