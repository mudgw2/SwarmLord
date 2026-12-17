// File: public/assets/js/avatarGear.js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';

const gltfCache = new Map();
const loader = new GLTFLoader();

/**
 * Frozen baseline configuration for procedural gear.
 * Keep these dimensions and offsets stable so procedural gear never drifts or resizes unexpectedly.
 */
export const GEAR_BASELINE = Object.freeze({
  enableProceduralFallback: true,
  head: Object.freeze({
    pos: Object.freeze([0, 0.03, 0.01]),
    rot: Object.freeze([0, 0, 0]),
    scale: 1.0,
    capRadius: 0.11,
    crestSize: Object.freeze([0.024, 0.07, 0.14]),
    crestPos: Object.freeze([0, 0.11, 0]),
  }),
  torso: Object.freeze({
    pos: Object.freeze([0, 0.02, 0]),
    rot: Object.freeze([0, 0, 0]),
    scale: 1.0,
    chestSize: Object.freeze([0.24, 0.22, 0.15]),
    accentSize: Object.freeze([0.25, 0.035, 0.16]),
    accentPos: Object.freeze([0, -0.08, 0]),
  }),
  legs: Object.freeze({
    thighTopRadius: 0.068,
    thighBotRadius: 0.055,
    shinTopRadius: 0.054,
    shinBotRadius: 0.043,
    kneeBandSize: Object.freeze([0.1, 0.022, 0.1]),
  }),
  weapon: Object.freeze({
    pos: Object.freeze([0.01, 0.02, 0.075]),
    rot: Object.freeze([Math.PI * 0.32, 0.15, 0]),
    scale: 1.0,
    gripLength: 0.12,
    gripRadius: 0.015,
    bladeRadius: 0.028,
    bladeLength: 0.42,
  }),
});

/**
 * Register external .glb overrides here by itemId or slot name.
 * When a valid glbUrl is present, it replaces the procedural baseline for that item/slot.
 */
export const GEAR_GLB_CATALOG = {
  // Add .glb gear entries here as files become available
};

function loadGearGlbCached(url) {
  if (!url) return Promise.resolve(null);
  if (!gltfCache.has(url)) {
    const promise = loader.loadAsync(url).catch((err) => {
      console.warn(`[avatarGear] Failed to load GLB "${url}", using baseline:`, err);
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

function resolveGearSpec(slot, itemId, charCfg) {
  const cleanId = String(itemId || '').trim();
  const lowerId = cleanId.toLowerCase();
  if (!cleanId || lowerId === 'none') return null;

  const catalogEntry = GEAR_GLB_CATALOG[cleanId] || GEAR_GLB_CATALOG[lowerId] || null;
  const customGlbMap = charCfg?.gear_models || charCfg?.gearGlb || null;
  const customEntry =
    customGlbMap && typeof customGlbMap === 'object'
      ? customGlbMap[cleanId] || customGlbMap[lowerId] || customGlbMap[slot] || null
      : null;

  const glbUrl =
    (typeof customEntry === 'string' ? customEntry : customEntry?.glbUrl) ||
    catalogEntry?.glbUrl ||
    null;

  return {
    slot,
    itemId: cleanId,
    lowerId,
    glbUrl,
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    scale: 1.0,
    centerBounds: true,
    targetHeight: null,
    ...(catalogEntry || {}),
    ...(typeof customEntry === 'object' && customEntry !== null ? customEntry : {}),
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

function makeBaselineMaterials(coatColor, accentColor) {
  const coatMat = new THREE.MeshStandardMaterial({
    color: coatColor,
    roughness: 0.6,
    metalness: 0.15,
    flatShading: true,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.38,
    metalness: 0.35,
    flatShading: true,
  });
  return { coatMat, accentMat };
}

function createBaselineSlotMesh(slot, coatColor, accentColor) {
  if (!GEAR_BASELINE.enableProceduralFallback) return null;

  const { coatMat, accentMat } = makeBaselineMaterials(coatColor, accentColor);
  const group = new THREE.Group();

  if (slot === 'head') {
    const cfg = GEAR_BASELINE.head;
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(cfg.capRadius, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.65),
      coatMat
    );
    const crest = new THREE.Mesh(new THREE.BoxGeometry(...cfg.crestSize), accentMat);
    crest.position.set(...cfg.crestPos);
    group.add(cap, crest);

    group.position.set(...cfg.pos);
    group.rotation.set(...cfg.rot);
    group.scale.setScalar(cfg.scale);
  } else if (slot === 'torso') {
    const cfg = GEAR_BASELINE.torso;
    const chest = new THREE.Mesh(new THREE.BoxGeometry(...cfg.chestSize), coatMat);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(...cfg.accentSize), accentMat);
    trim.position.set(...cfg.accentPos);
    group.add(chest, trim);

    group.position.set(...cfg.pos);
    group.rotation.set(...cfg.rot);
    group.scale.setScalar(cfg.scale);
  } else if (slot === 'weapon') {
    const cfg = GEAR_BASELINE.weapon;
    const gripGroup = new THREE.Group();

    const shaftLength = cfg.gripLength + cfg.bladeLength * 0.45;
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(cfg.gripRadius, cfg.gripRadius, shaftLength, 6),
      coatMat
    );
    shaft.position.set(0, shaftLength * 0.5 - cfg.gripLength * 0.25, 0);

    const blade = new THREE.Mesh(
      new THREE.ConeGeometry(cfg.bladeRadius, cfg.bladeLength, 4),
      accentMat
    );
    blade.scale.set(1.0, 1.0, 0.35);
    blade.position.set(0, cfg.gripLength * 0.75 + cfg.bladeLength * 0.5, 0);

    gripGroup.add(shaft, blade);
    gripGroup.rotation.set(...cfg.rot);
    group.add(gripGroup);

    group.position.set(...cfg.pos);
    group.scale.setScalar(cfg.scale);
  } else {
    return null;
  }

  group.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = false;
    }
  });

  return group;
}

function createBoneSpanSegment(startBone, endBone, radiusTop, radiusBot, material, name) {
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
    for (let i = 0; i < legBones.length; i += 1) {
      if (tokenRef.cancelled) return;
      const node = await buildGlbGearNode(legSpec, { castShadow: true, receiveShadow: false });
      if (tokenRef.cancelled || !node) continue;
      node.name = `swarmlord_trouser_glb_${i}`;
      legBones[i].add(node);
    }
    return;
  }

  if (!GEAR_BASELINE.enableProceduralFallback) return;

  const { coatMat, accentMat } = makeBaselineMaterials(coatColor, accentColor);
  const legCfg = GEAR_BASELINE.legs;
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
      createBoneSpanSegment(
        s.thigh,
        s.calf,
        legCfg.thighTopRadius,
        legCfg.thighBotRadius,
        coatMat,
        `swarmlord_trouser_thigh_${s.side}`
      );
    }
    if (s.calf && s.foot) {
      createBoneSpanSegment(
        s.calf,
        s.foot,
        legCfg.shinTopRadius,
        legCfg.shinBotRadius,
        accentMat,
        `swarmlord_trouser_shin_${s.side}`
      );

      const kneeBand = new THREE.Mesh(new THREE.BoxGeometry(...legCfg.kneeBandSize), accentMat);
      kneeBand.name = `swarmlord_trouser_trim_${s.side}`;
      s.calf.add(kneeBand);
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
      mesh = createBaselineSlotMesh(spec.slot, coatColor, accentColor);
    }
    if (tokenRef.cancelled || !mesh) continue;

    mesh.name = `swarmlord_gear_${spec.slot}`;
    if (spec.bone) {
      spec.bone.add(mesh);
    } else {
      mesh.position.set(...spec.fallbackPos);
      gearContainer.add(mesh);
    }

    if (spec.slot === 'weapon') {
      console.info('[avatarGear] weapon attached:', {
        boneName: spec.bone?.name || 'FALLBACK_ROOT',
        pos: mesh.position.toArray(),
        baselineWeaponPos: GEAR_BASELINE.weapon.pos,
        baselineWeaponRot: GEAR_BASELINE.weapon.rot,
      });
    }
  }
}