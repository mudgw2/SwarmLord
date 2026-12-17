// File: public/assets/js/avatarGear.js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';

const gltfCache = new Map();
const loader = new GLTFLoader();

// Set to false once your .glb gear assets are in place if you want strict GLB-only mode
export const USE_FALLBACK_GEAR_WHEN_NO_GLB = true;

/**
 * Map item IDs (or slot defaults) to external .glb paths and local fit overrides.
 * Example:
 * 'helm_iron': {
 *   glbUrl: './assets/models/gear/helm_iron.glb',
 *   pos: [0, 0.05, 0],
 *   rot: [0, 0, 0],
 *   scale: 1.0,
 *   targetHeight: 0.24,
 * }
 */
export const GEAR_GLB_CATALOG = {
  // Add external .glb entries here or supply glb_url via data/objects.json
};

function loadGearGlbCached(url) {
  if (!url) return Promise.resolve(null);
  if (!gltfCache.has(url)) {
    const promise = loader.loadAsync(url).catch((err) => {
      console.warn(`[avatarGear] Failed to load GLB "${url}":`, err);
      return null;
    });
    gltfCache.set(url, promise);
  }
  return gltfCache.get(url);
}

function findRigBone(root, candidateNames = []) {
  if (!root || typeof root.traverse !== 'function') return null;
  const loweredTargets = candidateNames.map((n) => String(n).toLowerCase());
  let found = null;

  root.traverse((obj) => {
    if (found || !obj || !obj.name) return;
    const lowerName = obj.name.toLowerCase();
    if (loweredTargets.includes(lowerName)) {
      found = obj;
    }
  });

  if (found) return found;

  root.traverse((obj) => {
    if (found || !obj || !obj.name) return;
    const lowerName = obj.name.toLowerCase();
    if (loweredTargets.some((t) => lowerName.includes(t))) {
      found = obj;
    }
  });

  return found;
}

export function clearPreviousGear(avatarInst) {
  if (!avatarInst) return;
  const searchRoots = [avatarInst.root, avatarInst.model].filter(Boolean);
  const toRemove = [];

  for (const searchRoot of searchRoots) {
    if (typeof searchRoot.traverse !== 'function') continue;
    searchRoot.traverse((obj) => {
      if (
        obj &&
        typeof obj.name === 'string' &&
        (obj.name.startsWith('swarmlord_gear_') ||
          obj.name.startsWith('swarmlord_trouser_') ||
          obj.name === 'swarmlord_equipped_gear')
      ) {
        toRemove.push(obj);
      }
    });
  }

  for (const obj of toRemove) {
    if (obj.parent) {
      obj.parent.remove(obj);
    }
  }
}

function findObjectCatalogRecord(cleanId, lowerId, charCfg) {
  const sources = [
    charCfg?.objectsCatalog,
    charCfg?.objects_catalog,
    charCfg?.objects,
    typeof window !== 'undefined' ? window.SWARMLORD_OBJECTS_CATALOG : null,
  ];

  for (const src of sources) {
    if (!src) continue;
    if (Array.isArray(src)) {
      const hit = src.find((row) => {
        if (!row || typeof row !== 'object') return false;
        const rid = String(row.id || '').trim();
        const rkey = String(row.model_key || '').trim();
        return (
          rid === cleanId ||
          rid.toLowerCase() === lowerId ||
          rkey === cleanId ||
          rkey.toLowerCase() === lowerId
        );
      });
      if (hit) return hit;
    } else if (typeof src === 'object') {
      if (src[cleanId]) return src[cleanId];
      if (src[lowerId]) return src[lowerId];
    }
  }
  return null;
}

function extractUrl(entry) {
  if (!entry) return '';
  if (typeof entry === 'string') return entry.trim();
  if (typeof entry === 'object') {
    return String(entry.glbUrl || entry.glb_url || entry.url || '').trim();
  }
  return '';
}

function resolveGearSpec(slot, itemId, charCfg) {
  const cleanId = String(itemId || '').trim();
  const lowerId = cleanId.toLowerCase();
  if (!cleanId || lowerId === 'none') return null;

  const catalogEntry = GEAR_GLB_CATALOG[cleanId] || GEAR_GLB_CATALOG[lowerId] || null;
  const objRecord = findObjectCatalogRecord(cleanId, lowerId, charCfg);
  const customGlbMap = charCfg?.gear_models || charCfg?.gearGlb || null;
  const customEntry =
    customGlbMap && typeof customGlbMap === 'object'
      ? customGlbMap[cleanId] || customGlbMap[lowerId] || customGlbMap[slot] || null
      : null;

  const glbUrl =
    extractUrl(customEntry) ||
    extractUrl(catalogEntry) ||
    extractUrl(objRecord) ||
    null;

  const normalizedCustom =
    typeof customEntry === 'object' && customEntry !== null ? customEntry : {};
  const normalizedObj =
    typeof objRecord === 'object' && objRecord !== null
      ? {
          modelKey: objRecord.model_key || objRecord.modelKey || cleanId,
          coatHex: objRecord.coat_hex || objRecord.coatHex || null,
          accentHex: objRecord.accent_hex || objRecord.accentHex || null,
        }
      : {};

  return {
    itemId: cleanId,
    lowerId,
    glbUrl: glbUrl || null,
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    scale: 1.0,
    // Weapon GLBs are authored around their grip/origin. Centering their
    // bounding box moves the grip away from the hand and causes bad fitting.
    centerBounds: slot !== 'weapon',
    targetHeight: null,
    ...normalizedObj,
    ...(catalogEntry || {}),
    ...normalizedCustom,
  };
}

function cloneGlbScene(scene) {
  let hasSkinned = false;
  scene.traverse((obj) => {
    if (obj.isSkinnedMesh) {
      hasSkinned = true;
    }
  });
  return hasSkinned ? skeletonClone(scene) : scene.clone(true);
}

async function buildGlbGearNode(spec, { castShadow = true, receiveShadow = false } = {}) {
  if (!spec?.glbUrl) return null;
  const gltf = await loadGearGlbCached(spec.glbUrl);
  if (!gltf || !gltf.scene) return null;

  const rawClone = cloneGlbScene(gltf.scene);
  const pivot = new THREE.Group();

  rawClone.position.set(0, 0, 0);
  rawClone.rotation.set(0, 0, 0);
  rawClone.scale.set(1, 1, 1);
  pivot.add(rawClone);
  pivot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(rawClone);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  if (spec.centerBounds && !box.isEmpty()) {
    rawClone.position.sub(center);
    pivot.updateMatrixWorld(true);
  }

  let finalScale = Number(spec.scale) || 1.0;
  if (typeof spec.targetHeight === 'number' && spec.targetHeight > 0 && size.y > 0.0001) {
    finalScale *= spec.targetHeight / size.y;
  }

  const posArr = Array.isArray(spec.pos) ? spec.pos : [0, 0, 0];
  const rotArr = Array.isArray(spec.rot) ? spec.rot : [0, 0, 0];

  pivot.position.set(Number(posArr[0]) || 0, Number(posArr[1]) || 0, Number(posArr[2]) || 0);
  pivot.rotation.set(Number(rotArr[0]) || 0, Number(rotArr[1]) || 0, Number(rotArr[2]) || 0);
  pivot.scale.setScalar(finalScale);

  pivot.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = castShadow;
      child.receiveShadow = receiveShadow;
    }
  });

  return pivot;
}

function makeFallbackMaterials(coatColor, accentColor) {
  const coatMat = new THREE.MeshStandardMaterial({
    color: coatColor,
    roughness: 0.65,
    metalness: 0.12,
    flatShading: true,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.4,
    metalness: 0.3,
    flatShading: true,
  });
  return { coatMat, accentMat };
}

function createFallbackSlotMesh(slot, itemId, coatColor, accentColor) {
  if (!USE_FALLBACK_GEAR_WHEN_NO_GLB) return null;
  const id = String(itemId || '').toLowerCase().trim();
  if (!id || id === 'none') return null;

  const { coatMat, accentMat } = makeFallbackMaterials(coatColor, accentColor);
  const group = new THREE.Group();

  if (slot === 'head') {
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.075, 0.14), accentMat);
    crest.position.set(0, 0.14, 0);
    group.add(crest);
  } else if (slot === 'torso') {
    const cape = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.42, 0.03), coatMat);
    cape.position.set(0, -0.14, -0.13);
    cape.rotation.x = 0.14;
    group.add(cape);

    const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.04), accentMat);
    clasp.position.set(0, 0.06, -0.12);
    group.add(clasp);
  } else if (slot === 'weapon') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.9, 6), coatMat);
    shaft.position.set(0, 0.25, 0);
    group.add(shaft);

    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.14, 4), accentMat);
    tip.position.set(0, 0.75, 0);
    group.add(tip);
  }

  group.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = false;
    }
  });

  return group;
}

function createBoneSpanSleeve(startBone, endBone, radiusTop, radiusBot, material, name) {
  if (!startBone || !endBone) return null;
  startBone.updateWorldMatrix(true, false);
  endBone.updateWorldMatrix(true, false);

  const startWorld = new THREE.Vector3();
  const endWorld = new THREE.Vector3();
  startBone.getWorldPosition(startWorld);
  endBone.getWorldPosition(endWorld);

  const endLocal = startBone.worldToLocal(endWorld.clone());
  const length = Math.max(0.04, endLocal.length());

  const geo = new THREE.CylinderGeometry(radiusTop, radiusBot, length, 10, 1, false);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = false;

  const dir = endLocal.clone().normalize();
  const up = new THREE.Vector3(0, 1, 0);
  mesh.quaternion.setFromUnitVectors(up, dir);
  mesh.position.copy(endLocal).multiplyScalar(0.5);

  startBone.add(mesh);
  return mesh;
}

async function attachLegGear(boneSearchRoot, rigBones, coatColor, accentColor, charCfg, tokenRef) {
  const legSpec = resolveGearSpec('legs', charCfg?.gear?.legs, charCfg);
  if (!legSpec) return;

  const legBones = [
    rigBones.thigh_l || findRigBone(boneSearchRoot, ['thigh_l', 'upleg_l', 'LeftUpLeg', 'mixamorigLeftUpLeg']),
    rigBones.thigh_r || findRigBone(boneSearchRoot, ['thigh_r', 'upleg_r', 'RightUpLeg', 'mixamorigRightUpLeg']),
    rigBones.calf_l || findRigBone(boneSearchRoot, ['calf_l', 'leg_l', 'LeftLeg', 'mixamorigLeftLeg']),
    rigBones.calf_r || findRigBone(boneSearchRoot, ['calf_r', 'leg_r', 'RightLeg', 'mixamorigRightLeg']),
  ].filter(Boolean);

  if (legSpec.glbUrl) {
    // A trousers/greaves GLB represents one complete item. Attaching the full
    // model to each thigh/calf bone creates four overlapping copies. Attach it
    // once to the pelvis/hips so the garment follows the character as a unit.
    if (tokenRef.cancelled) return;
    const node = await buildGlbGearNode(legSpec, { castShadow: true, receiveShadow: false });
    if (tokenRef.cancelled || !node) return;
    node.name = 'swarmlord_gear_legs';
    const pelvis = rigBones.pelvis || rigBones.hips ||
      findRigBone(boneSearchRoot, ['pelvis', 'hips', 'mixamorigHips', 'root']);
    (pelvis || boneSearchRoot).add(node);
    return;
  }

  if (!USE_FALLBACK_GEAR_WHEN_NO_GLB) return;

  const { coatMat, accentMat } = makeFallbackMaterials(coatColor, accentColor);
  const sides = [
    {
      side: 'l',
      thigh: rigBones.thigh_l || findRigBone(boneSearchRoot, ['thigh_l', 'upleg_l', 'LeftUpLeg']),
      calf: rigBones.calf_l || findRigBone(boneSearchRoot, ['calf_l', 'leg_l', 'LeftLeg']),
      foot: rigBones.foot_l || findRigBone(boneSearchRoot, ['foot_l', 'LeftFoot']),
    },
    {
      side: 'r',
      thigh: rigBones.thigh_r || findRigBone(boneSearchRoot, ['thigh_r', 'upleg_r', 'RightUpLeg']),
      calf: rigBones.calf_r || findRigBone(boneSearchRoot, ['calf_r', 'leg_r', 'RightLeg']),
      foot: rigBones.foot_r || findRigBone(boneSearchRoot, ['foot_r', 'RightFoot']),
    },
  ];

  for (const s of sides) {
    if (s.thigh && s.calf) {
      createBoneSpanSleeve(
        s.thigh,
        s.calf,
        0.072,
        0.056,
        coatMat,
        `swarmlord_trouser_thigh_${s.side}`
      );
    }
    if (s.calf && s.foot) {
      createBoneSpanSleeve(
        s.calf,
        s.foot,
        0.055,
        0.044,
        accentMat,
        `swarmlord_trouser_shin_${s.side}`
      );
    }
  }
}

export async function attachPlayerGear(avatarInst, charCfg) {
  if (!avatarInst || !avatarInst.root) return;

  if (avatarInst._gearAttachToken) {
    avatarInst._gearAttachToken.cancelled = true;
  }

  clearPreviousGear(avatarInst);

  if (!charCfg?.gear) return;

  const tokenRef = { cancelled: false };
  avatarInst._gearAttachToken = tokenRef;

  const boneSearchRoot = avatarInst.model || avatarInst.root;
  const rigBones = avatarInst.bones || {};
  const coatColor = new THREE.Color(charCfg.coat_hex || '#3b5978');
  const accentColor = new THREE.Color(charCfg.accent_hex || '#38bdf8');

  const gearContainer = new THREE.Group();
  gearContainer.name = 'swarmlord_equipped_gear';
  avatarInst.root.add(gearContainer);

  await attachLegGear(boneSearchRoot, rigBones, coatColor, accentColor, charCfg, tokenRef);
  if (tokenRef.cancelled) return;

  const slotTargets = [
    {
      slot: 'head',
      bone: rigBones.head || findRigBone(boneSearchRoot, ['head', 'Head', 'mixamorigHead']),
      fallbackPos: [0, 1.62, 0],
    },
    {
      slot: 'torso',
      bone:
        rigBones.spine_03 ||
        rigBones.spine_02 ||
        findRigBone(boneSearchRoot, ['spine_03', 'spine_02', 'chest', 'Spine2', 'mixamorigSpine2']),
      fallbackPos: [0, 1.24, 0],
    },
    {
      slot: 'weapon',
      bone:
        rigBones.hand_r ||
        rigBones.lowerarm_r ||
        findRigBone(boneSearchRoot, ['hand_r', 'hand_R', 'RightHand', 'mixamorigRightHand', 'lowerarm_r']),
      fallbackPos: [0.36, 1.05, 0.14],
    },
  ];

  for (const spec of slotTargets) {
    if (tokenRef.cancelled) return;
    const gearSpec = resolveGearSpec(spec.slot, charCfg.gear[spec.slot], charCfg);
    if (!gearSpec) continue;

    let mesh = null;
    if (gearSpec.glbUrl) {
      mesh = await buildGlbGearNode(gearSpec, { castShadow: true, receiveShadow: false });
    }
    if (!mesh) {
      mesh = createFallbackSlotMesh(spec.slot, gearSpec.itemId, coatColor, accentColor);
    }
    if (tokenRef.cancelled || !mesh) continue;

    mesh.name = `swarmlord_gear_${spec.slot}`;
    if (spec.bone) {
      spec.bone.add(mesh);
    } else {
      mesh.position.set(...spec.fallbackPos);
      gearContainer.add(mesh);
    }
  }
}