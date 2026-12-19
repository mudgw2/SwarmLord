// File: public/assets/js/avatarGear.js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { createProceduralGearFallback } from './gearBuilder.js?v=cloth-hood-glb-3';
import { attachWeaponAtGrip } from './weaponGrip.js';
import { disposeClothSimulation, initializeVertexCloth, stepVertexCloth } from './cloth-simulation.js?v=20261219-cloth-module-1';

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

/**
 * The hand bone origin is normally the wrist joint, not the palm centre.
 * Find the proximal finger bones and place the weapon socket toward their
 * bases, so the handle sits in the palm instead of emerging from the wrist.
 */
function getPalmSocketOffset(handBone) {
  if (!handBone) return new THREE.Vector3();

  // Do not depend on a particular rig vendor's finger-bone naming convention.
  // The first bone tier below the wrist contains the metacarpal/finger roots
  // on the supported humanoid rigs. Their centroid gives us the palm direction.
  handBone.updateWorldMatrix(true, true);
  const roots = [];
  handBone.traverse((obj) => {
    if (!obj.isBone || obj === handBone) return;
    let firstBone = obj;
    while (firstBone.parent && firstBone.parent !== handBone) firstBone = firstBone.parent;
    if (firstBone !== obj || firstBone.parent !== handBone) return;
    const world = new THREE.Vector3();
    obj.getWorldPosition(world);
    const local = handBone.worldToLocal(world);
    if (local.lengthSq() > 1e-8) roots.push(local);
  });

  if (!roots.length) {
    console.warn('[avatarGear] Hand bone has no child finger/metacarpal bones; palm socket remains at wrist origin:', handBone.name);
    return new THREE.Vector3();
  }

  const centroid = roots.reduce((sum, point) => sum.add(point), new THREE.Vector3())
    .multiplyScalar(1 / roots.length);
  return centroid.multiplyScalar(0.65);
}

function disposeProceduralNode(node) {
  const geometries = new Set();
  const materials = new Set();
  node.traverse((child) => {
    if (!child.isMesh) return;
    if (child.geometry) geometries.add(child.geometry);
    for (const material of (Array.isArray(child.material) ? child.material : [child.material])) {
      if (material) materials.add(material);
    }
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
}


export function clearPreviousGear(avatarInst) {
  if (!avatarInst?.root) return;
  if (avatarInst._gearAttachToken) avatarInst._gearAttachToken.cancelled = true;
  const removed = new Set();
  for (const searchRoot of [avatarInst.root, avatarInst.model].filter(Boolean)) {
    searchRoot.traverse((obj) => {
      if (!obj || removed.has(obj) || typeof obj.name !== 'string') return;
      if (obj.name === 'swarmlord_equipped_gear' ||
          obj.name === 'swarmlord_weapon_grip_socket' ||
          obj.name.startsWith('swarmlord_gear_') ||
          obj.name.startsWith('swarmlord_trouser_')) removed.add(obj);
    });
  }
  for (const obj of removed) {
    if (obj.parent) obj.parent.remove(obj);
    disposeClothSimulation(obj);
    if (obj.userData?.swarmlordProcedural) disposeProceduralNode(obj);
  }
}

function findObjectCatalogRecord(cleanId, lowerId, charCfg) {
  const sources = [
    // The server-injected admin catalog is authoritative; character payloads
    // are only compatibility fallbacks for isolated previews/tests.
    typeof window !== 'undefined' ? window.SWARMLORD_OBJECTS_CATALOG : null,
    charCfg?.objectsCatalog,
    charCfg?.objects_catalog,
    charCfg?.objects,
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

  // The administrator's Objects & Gear catalog is the sole item definition.
  // Do not silently resurrect stale per-character maps or frontend constants.
  const objRecord = findObjectCatalogRecord(cleanId, lowerId, charCfg);
  if (!objRecord) {
    console.error(`[avatarGear] Equipped item "${cleanId}" is not present in the admin Objects & Gear catalog.`);
    return null;
  }

  const glbUrl = extractUrl(objRecord) || null;
  const spec = {
    itemId: cleanId,
    lowerId,
    glbUrl,
    modelKey: objRecord.model_key || cleanId,
    coatHex: objRecord.coat_hex || null,
    accentHex: objRecord.accent_hex || null,
    pos: Array.isArray(objRecord.pos) ? objRecord.pos : [0, 0, 0],
    rot: Array.isArray(objRecord.rot) ? objRecord.rot : [0, 0, 0],
    scale: Number.isFinite(Number(objRecord.scale)) ? Number(objRecord.scale) : 1,
    centerBounds: Object.prototype.hasOwnProperty.call(objRecord, 'center_bounds')
      ? Boolean(objRecord.center_bounds)
      : slot !== 'weapon',
    targetHeight: Number.isFinite(Number(objRecord.target_height)) && Number(objRecord.target_height) > 0
      ? Number(objRecord.target_height)
      : null,
    materialType: String(objRecord.material_type || 'custom'),
    materialProfile: String(objRecord.material_profile || ''),
    materialRoughness: Number.isFinite(Number(objRecord.material_roughness)) ? THREE.MathUtils.clamp(Number(objRecord.material_roughness), 0, 1) : null,
    materialMetalness: Number.isFinite(Number(objRecord.material_metalness)) ? THREE.MathUtils.clamp(Number(objRecord.material_metalness), 0, 1) : null,
    behaviour: String(objRecord.behaviour || 'static'),
    cloth: objRecord.cloth && typeof objRecord.cloth === 'object' ? objRecord.cloth : null,
    gripPoint: Array.isArray(objRecord.grip_point) ? objRecord.grip_point : undefined,
    gripRotation: Array.isArray(objRecord.grip_rotation) ? objRecord.grip_rotation : undefined,
    handOffset: Array.isArray(objRecord.hand_offset) ? objRecord.hand_offset : undefined,
    handRotation: Array.isArray(objRecord.hand_rotation) ? objRecord.hand_rotation : undefined,
  };
  return spec;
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
  // Retain the catalog scale as a multiplier after automatic avatar fitting.
  pivot.userData.gearScaleMultiplier = Number(spec.scale) || 1;
  const materialDefaults = {
    cloth: [0.88, 0.0], leather: [0.78, 0.0], metal: [0.32, 0.85],
    wood: [0.82, 0.0], bone: [0.58, 0.0], stone: [0.92, 0.0],
    hide: [0.9, 0.0], custom: [0.65, 0.0],
  };
  const pbrDefaults = materialDefaults[spec.materialType] || materialDefaults.custom;
  pivot.userData.materialConfig = {
    type: spec.materialType,
    profile: spec.materialProfile,
    roughness: spec.materialRoughness ?? pbrDefaults[0],
    metalness: spec.materialMetalness ?? pbrDefaults[1],
  };
  if (spec.cloth && typeof spec.cloth === 'object') {
    const clothConfig = { ...spec.cloth };
    if (spec.behaviour === 'static') {
      clothConfig.enabled = false;
      clothConfig.mode = 'none';
    } else if (spec.behaviour === 'secondary_motion') {
      clothConfig.enabled = true;
      clothConfig.mode = 'secondary';
    } else if (spec.behaviour === 'cloth_simulation') {
      clothConfig.enabled = true;
      clothConfig.mode = 'physics';
    }
    pivot.userData.clothConfig = clothConfig;
    if (clothConfig.enabled && clothConfig.mode === 'physics') initializeVertexCloth(pivot, clothConfig);
  }

  pivot.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = castShadow;
      child.receiveShadow = receiveShadow;
      // Clone GLB materials before applying catalog overrides so cached source
      // scenes and other items never inherit this object's surface settings.
      const applyCatalogMaterial = (material) => {
        const instance = material.clone();
        if ('roughness' in instance) instance.roughness = pivot.userData.materialConfig.roughness;
        if ('metalness' in instance) instance.metalness = pivot.userData.materialConfig.metalness;
        instance.needsUpdate = true;
        return instance;
      };
      child.material = Array.isArray(child.material)
        ? child.material.map(applyCatalogMaterial)
        : applyCatalogMaterial(child.material);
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
  const id = String(itemId || '').trim();
  if (!id || id.toLowerCase() === 'none') return null;

  // Use the exact same procedural model builder as item previews and roster
  // equipment. Previously the live avatar used a crude pole-and-cone weapon
  // while inventory previews showed a different sword model.
  const node = createProceduralGearFallback(
    slot,
    id,
    `#${coatColor.getHexString()}`,
    `#${accentColor.getHexString()}`
  );
  node.userData.swarmlordProcedural = true;
  node.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = false;
    }
  });
  return node;
}

/**
 * Measure the skinned avatar region belonging to an equipment slot, expressed
 * in the attachment bone's local space. This makes fitting independent of the
 * source GLB's authored units and works with different humanoid rig names.
 */
function measureWearableRegion(anchorBone, searchRoot, slot) {
  if (!anchorBone || !searchRoot) return null;

  const regionCandidates = {
    // Headwear must be measured against the cranium itself, not the neck. Including
    // neck vertices makes helmets scale against an oversized head+neck envelope.
    head: ['head'],
    torso: [
      'spine_01', 'spine_1', 'spine1', 'spine_02', 'spine_2', 'spine2',
      'spine_03', 'spine_3', 'spine3', 'chest', 'pelvis', 'hips',
      'clavicle_l', 'clavicle_r', 'shoulder_l', 'shoulder_r',
      'leftshoulder', 'rightshoulder',
    ],
    legs: [
      'pelvis', 'hips', 'thigh_l', 'thigh_r', 'leftupleg', 'rightupleg',
      'calf_l', 'calf_r', 'leftleg', 'rightleg',
    ],
    full_body: [
      'spine_01', 'spine_1', 'spine1', 'spine_02', 'spine_2', 'spine2',
      'spine_03', 'spine_3', 'spine3', 'chest', 'pelvis', 'hips',
      'thigh_l', 'thigh_r', 'leftupleg', 'rightupleg',
      'calf_l', 'calf_r', 'leftleg', 'rightleg', 'foot_l', 'foot_r',
      'leftfoot', 'rightfoot',
    ],
  }[slot];

  if (!regionCandidates) return null;
  const regionNames = [anchorBone.name, ...regionCandidates]
    .map((name) => String(name).toLowerCase())
    .filter(Boolean);

  // A newly cloned SkeletonUtils rig may not have refreshed boneMatrices yet.
  // Update both world matrices and each skeleton before asking it to deform
  // vertices; otherwise the measured region can be empty and fitting silently
  // falls back to the source GLB's near-human-sized dimensions.
  searchRoot.updateMatrixWorld(true);
  searchRoot.traverse((obj) => {
    if (obj.isSkinnedMesh && obj.skeleton) {
      obj.updateWorldMatrix(true, false);
      obj.skeleton.update();
    }
  });
  anchorBone.updateMatrixWorld(true);

  const bounds = new THREE.Box3();
  let samples = 0;

  searchRoot.traverse((mesh) => {
    if (!mesh.isSkinnedMesh || !mesh.skeleton) return;
    const regionIndices = new Set();
    mesh.skeleton.bones.forEach((bone, index) => {
      const boneName = String(bone?.name || '').toLowerCase();
      if (boneName && regionNames.some((candidate) => boneName.includes(candidate))) {
        regionIndices.add(index);
      }
    });
    if (!regionIndices.size) return;

    const indices = mesh.geometry?.getAttribute('skinIndex');
    const weights = mesh.geometry?.getAttribute('skinWeight');
    const positions = mesh.geometry?.getAttribute('position');
    if (!indices || !weights || !positions) return;

    const vertex = new THREE.Vector3();
    for (let i = 0; i < positions.count; i += 1) {
      let influence = 0;
      for (let lane = 0; lane < 4; lane += 1) {
        if (regionIndices.has(indices.getComponent(i, lane))) {
          influence += weights.getComponent(i, lane);
        }
      }
      if (influence < 0.2) continue;

      // getVertexPosition includes the current skin deformation. Keep a
      // compatibility fallback for Three.js versions without that method.
      if (typeof mesh.getVertexPosition === 'function') {
        mesh.getVertexPosition(i, vertex);
      } else {
        vertex.fromBufferAttribute(positions, i);
        mesh.applyBoneTransform(i, vertex);
      }
      mesh.localToWorld(vertex);
      anchorBone.worldToLocal(vertex);
      bounds.expandByPoint(vertex);
      samples += 1;
    }
  });

  if (samples < 8 || bounds.isEmpty()) return null;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bounds.getSize(size);
  bounds.getCenter(center);
  if (size.x < 0.04 || size.y < 0.04 || size.z < 0.04) return null;
  return { size, center, samples };
}
/**
 * Automatically fit a wearable GLB to the matching skinned body region.
 * The authored rotation and position offsets are retained, while scale is
 * normalized from the actual avatar geometry. Weapons are intentionally not
 * passed here because their scale and grip point are authored independently.
 */
function fitWearableToRig(node, slot, anchorBone, searchRoot) {
  let measured = measureWearableRegion(anchorBone, searchRoot, slot);

  // Hard fallback: even if a rig's skin weights cannot be measured, never
  // leave a wearable at its source-authored scale (the supplied hood is almost
  // 1.8 units tall, while the avatar head is roughly 0.3 units tall).
  if (!measured) {
    searchRoot.updateMatrixWorld(true);
    const avatarBounds = new THREE.Box3().setFromObject(searchRoot);
    const avatarSize = new THREE.Vector3();
    if (!avatarBounds.isEmpty()) avatarBounds.getSize(avatarSize);
    const avatarHeight = Math.max(0.5, avatarSize.y || 1.83);
    const fallbackHeights = { head: 0.18, torso: 0.39, legs: 0.48, full_body: 0.88 };
    const fallbackCenters = {
      head: new THREE.Vector3(0, 0.13, 0),
      torso: new THREE.Vector3(0, 0, 0),
      legs: new THREE.Vector3(0, -0.36, 0),
      full_body: new THREE.Vector3(0, -0.02, 0),
    };
    measured = {
      size: new THREE.Vector3(avatarHeight * 0.18, avatarHeight * fallbackHeights[slot], avatarHeight * 0.18),
      center: fallbackCenters[slot]?.clone() || new THREE.Vector3(),
      samples: 0,
    };
    console.warn(`[avatarGear] Using avatar-proportion fallback fitting for ${slot}; skin-region samples were unavailable.`);
  }

  const authoredOffset = node.position.clone();
  node.position.set(0, 0, 0);
  node.updateMatrixWorld(true);

  const modelBounds = new THREE.Box3().setFromObject(node);
  if (modelBounds.isEmpty()) {
    console.warn(`[avatarGear] Cannot fit ${slot}: equipment model has empty bounds.`);
    return false;
  }

  const modelSize = new THREE.Vector3();
  const modelCenter = new THREE.Vector3();
  modelBounds.getSize(modelSize);
  modelBounds.getCenter(modelCenter);
  if (modelSize.y < 0.0001) {
    console.warn(`[avatarGear] Cannot fit ${slot}: equipment model has zero height.`);
    return false;
  }

  // The catalog's scale is an authored multiplier, but the avatar rig defines
  // the physical envelope. Headwear is constrained by the actual cranium width,
  // height AND depth so a tall/narrow GLB cannot become wider than the race head.
  // Other wearable slots retain their established height-based uniform fitting.
  const clearance = slot === 'head'
    ? 1.035
    : (slot === 'full_body' ? 1.02 : (slot === 'torso' ? 1.045 : 1.035));
  let fitScale;
  if (slot === 'head') {
    const limits = [
      modelSize.x > 0.0001 ? measured.size.x / modelSize.x : Infinity,
      modelSize.y > 0.0001 ? measured.size.y / modelSize.y : Infinity,
      modelSize.z > 0.0001 ? measured.size.z / modelSize.z : Infinity,
    ];
    fitScale = Math.min(...limits) * clearance;
  } else {
    fitScale = (measured.size.y * clearance) / modelSize.y;
  }
  fitScale = THREE.MathUtils.clamp(fitScale, 0.001, 10);
  node.scale.multiplyScalar(fitScale);
  node.position.set(
    measured.center.x - modelCenter.x * fitScale + authoredOffset.x,
    measured.center.y - modelCenter.y * fitScale + authoredOffset.y,
    measured.center.z - modelCenter.z * fitScale + authoredOffset.z
  );
  node.updateMatrixWorld(true);

  console.info('[avatarGear] Wearable auto-fit applied:', {
    slot,
    sourceHeight: Number(modelSize.y.toFixed(4)),
    targetHeight: Number((measured.size.y * clearance).toFixed(4)),
    fitScale: Number(fitScale.toFixed(5)),
    regionSamples: measured.samples,
  });
  return true;
}
/**
 * Add a small body-clearance allowance to every equipped wearable model.
 * Gear remains parented to its animation bone, so the allowance follows the rig.
 * Weapons are deliberately excluded: their grip alignment must remain exact.
 */
function applyWearableClearance(node, slot) {
  if (!node) return;
  const factors = {
    // Never inflate a head item after it has failed automatic fitting.
    // A conservative cranium-sized fit is preferable to oversized headwear.
    torso: [1.16, 1.10, 1.16],
    legs: [1.14, 1.10, 1.14],
  }[slot];
  if (!factors) return;
  node.scale.set(
    node.scale.x * factors[0],
    node.scale.y * factors[1],
    node.scale.z * factors[2]
  );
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
  mesh.userData.swarmlordProcedural = true;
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
      findRigBone(boneSearchRoot, ['pelvis', 'hips', 'mixamorigHips']);
    const fitted = pelvis ? fitWearableToRig(node, 'legs', pelvis, boneSearchRoot) : false;
    if (!fitted) applyWearableClearance(node, 'legs');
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
        0.102,
        0.086,
        coatMat,
        `swarmlord_trouser_thigh_${s.side}`
      );
    }
    if (s.calf && s.foot) {
      createBoneSpanSleeve(
        s.calf,
        s.foot,
        0.084,
        0.068,
        accentMat,
        `swarmlord_trouser_shin_${s.side}`
      );
    }
  }
}

/**
 * Cheap secondary motion for procedural cloth only. It animates two small
 * transform nodes rather than touching vertices or running a physics solver.
 */
export function updatePlayerGearSecondaryMotion(avatarInst, timeSec, movementSpeed = 0, deltaTime = 1 / 60) {
  const avatarRoot = avatarInst?.root;
  if (!avatarRoot) return;
  const speed = THREE.MathUtils.clamp(Number(movementSpeed) / 7, 0, 1);
  const sway = 0.012 + speed * 0.045;
  avatarRoot.traverse((obj) => {
    if (obj.userData?.vertexClothSimulations) stepVertexCloth(obj, deltaTime, timeSec, movementSpeed);
    if (obj.userData?.clothConfig?.enabled && obj.userData.clothConfig.mode === 'secondary') {
      const response = THREE.MathUtils.clamp(Number(obj.userData.clothConfig.movement_response ?? 1), 0, 3);
      obj.rotation.x = Math.sin(timeSec * 2.6) * (0.008 + speed * 0.025) * response;
      obj.rotation.z = Math.sin(timeSec * 1.9 + 0.6) * sway * response;
    }
    if (obj.name === 'swarmlord_cloth_hood_drape') {
      obj.rotation.x = Math.sin(timeSec * 3.1) * (0.012 + speed * 0.028);
      obj.rotation.z = Math.sin(timeSec * 2.2 + 0.7) * sway;
    } else if (obj.name === 'swarmlord_cloth_mantle') {
      obj.rotation.x = Math.sin(timeSec * 2.4 + 0.4) * (0.008 + speed * 0.025);
      obj.rotation.z = Math.sin(timeSec * 1.8) * (0.012 + speed * 0.035);
    }
  });
}


/**
 * Convert a static full-body garment into a runtime SkinnedMesh using the
 * avatar's existing skeleton. The garment MUST already be parented to its
 * fitted attachment bone before this runs, so garmentMesh.matrixWorld includes
 * the pelvis transform. Both garment vertices and source body vertices are
 * then converted into the same avatar-model bind space before weight lookup.
 * We transfer the four strongest skin influences from the nearest body vertex.
 */
/**
 * Bind a static garment in the exact local space of the avatar's primary
 * SkinnedMesh. The previous implementation converted vertices to avatar-root
 * space but bound them using the avatar-root matrix; that is not necessarily
 * the bind space used by the source skeleton. This version uses the source
 * mesh's own matrix and bindMatrix, preserving its authored skeleton contract.
 */
function bindStaticGarmentToAvatar(garmentRoot, avatarModel) {
  if (!garmentRoot || !avatarModel) return false;
  avatarModel.updateMatrixWorld(true);
  garmentRoot.updateMatrixWorld(true);

  const sources = [];
  avatarModel.traverse((obj) => {
    if (obj.isSkinnedMesh && obj.skeleton &&
        obj.geometry?.getAttribute('skinIndex') &&
        obj.geometry?.getAttribute('skinWeight') &&
        obj.geometry?.getAttribute('position')) sources.push(obj);
  });
  sources.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count);
  const source = sources[0];
  if (!source) {
    console.warn('[avatarGear] Cannot rig garment: no weighted avatar mesh found.');
    return false;
  }

  const sourcePosition = source.geometry.getAttribute('position');
  const sourceIndex = source.geometry.getAttribute('skinIndex');
  const sourceWeight = source.geometry.getAttribute('skinWeight');
  const sourceWorldToLocal = new THREE.Matrix4().copy(source.matrixWorld).invert();
  const sourceSkeleton = source.skeleton;
  const cellSize = 0.065;
  const grid = new Map();
  const sample = new THREE.Vector3();
  const cellKey = (x, y, z) =>
    `${Math.floor(x / cellSize)},${Math.floor(y / cellSize)},${Math.floor(z / cellSize)}`;

  // Index weighted body vertices in source-mesh local coordinates.
  for (let i = 0; i < sourcePosition.count; i++) {
    sample.fromBufferAttribute(sourcePosition, i);
    const key = cellKey(sample.x, sample.y, sample.z);
    let bucket = grid.get(key);
    if (!bucket) grid.set(key, bucket = []);
    bucket.push(i);
  }

  const result = new THREE.Group();
  result.name = 'swarmlord_gear_torso_skinned';
  let convertedMeshes = 0;
  let weightedVertices = 0;

  garmentRoot.traverse((garmentMesh) => {
    if (!garmentMesh.isMesh || garmentMesh.isSkinnedMesh || !garmentMesh.geometry?.getAttribute('position')) return;

    // Convert garment vertices directly from world space into the SAME local
    // coordinate system as source.geometry.position.
    const geometry = garmentMesh.geometry.clone();
    const garmentToSource = new THREE.Matrix4().multiplyMatrices(
      sourceWorldToLocal,
      garmentMesh.matrixWorld
    );
    geometry.applyMatrix4(garmentToSource);

    const positions = geometry.getAttribute('position');
    const skinIndices = new Uint16Array(positions.count * 4);
    const skinWeights = new Float32Array(positions.count * 4);
    const point = new THREE.Vector3();

    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i);
      const cx = Math.floor(point.x / cellSize);
      const cy = Math.floor(point.y / cellSize);
      const cz = Math.floor(point.z / cellSize);
      const candidates = [];
      let nearestLocal = null;
      // Collect local body samples, not a single arbitrary nearest vertex.
      for (let radius = 1; radius <= 9 && candidates.length < 24; radius += 2) {
        for (let x = -radius; x <= radius; x++) {
          for (let y = -radius; y <= radius; y++) {
            for (let z = -radius; z <= radius; z++) {
              const bucket = grid.get(`${cx + x},${cy + y},${cz + z}`);
              if (!bucket) continue;
              for (const candidate of bucket) {
                sample.fromBufferAttribute(sourcePosition, candidate);
                const d2 = sample.distanceToSquared(point);
                if (!nearestLocal || d2 < nearestLocal.d2) nearestLocal = { index: candidate, d2 };
                if (d2 < 4.0) candidates.push({ index: candidate, d2 });
              }
            }
          }
        }
      }
      // If the garment vertex lies outside the normal clearance threshold,
      // still use the closest sample in the expanded local neighborhood.
      // This avoids zero-weight vertices collapsing to the origin, without
      // the old unbounded full-body scan for every garment vertex.
      if (!candidates.length && nearestLocal) candidates.push(nearestLocal);
      candidates.sort((a, b) => a.d2 - b.d2);
      const blended = new Map();
      for (const candidate of candidates.slice(0, 4)) {
        const influence = 1 / Math.max(candidate.d2, 0.000025);
        for (let lane = 0; lane < 4; lane++) {
          const bone = sourceIndex.getComponent(candidate.index, lane);
          const weight = sourceWeight.getComponent(candidate.index, lane);
          if (weight <= 0 || bone >= sourceSkeleton.bones.length) continue;
          blended.set(bone, (blended.get(bone) || 0) + influence * weight);
        }
      }
      const top = [...blended.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const total = top.reduce((sum, entry) => sum + entry[1], 0);
      if (!total) continue;
      for (let lane = 0; lane < top.length; lane++) {
        skinIndices[i * 4 + lane] = top[lane][0];
        skinWeights[i * 4 + lane] = top[lane][1] / total;
      }
      weightedVertices++;
    }

    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
    const skinned = new THREE.SkinnedMesh(geometry, garmentMesh.material);
    skinned.name = garmentMesh.name || 'swarmlord_robe_skinned_mesh';
    skinned.castShadow = true;
    skinned.receiveShadow = false;
    skinned.frustumCulled = false;

    // Keep the source mesh's local transform and bind matrix. This is critical:
    // skeleton bone inverses were authored relative to this bind transform.
    skinned.position.copy(source.position);
    skinned.quaternion.copy(source.quaternion);
    skinned.scale.copy(source.scale);
    result.add(skinned);
    convertedMeshes++;
  });

  if (!convertedMeshes || !weightedVertices) {
    result.traverse((obj) => obj.geometry?.dispose?.());
    console.warn('[avatarGear] Garment skinning produced no weighted geometry.');
    return false;
  }

  avatarModel.add(result);
  avatarModel.updateMatrixWorld(true);
  result.traverse((obj) => {
    if (!obj.isSkinnedMesh) return;
    obj.bind(sourceSkeleton, source.bindMatrix.clone());
    obj.normalizeSkinWeights();
  });
  if (garmentRoot.parent) garmentRoot.parent.remove(garmentRoot);

  console.info('[avatarGear] Garment skinned in source-mesh bind space:', {
    meshes: convertedMeshes,
    weightedVertices,
    sourceMesh: source.name,
    bones: sourceSkeleton.bones.length,
  });
  return true;
}

export async function attachPlayerGear(avatarInst, charCfg = {}) {
  if (!avatarInst?.root) return false;
  clearPreviousGear(avatarInst);
  const tokenRef = { cancelled: false };
  avatarInst._gearAttachToken = tokenRef;
  const gear = charCfg.gear && typeof charCfg.gear === 'object' ? charCfg.gear : {};
  if (!Object.values(gear).some((id) => id && String(id).toLowerCase() !== 'none')) return true;

  const boneSearchRoot = avatarInst.model || avatarInst.root;
  const rigBones = avatarInst.bones || {};
  const coatColor = new THREE.Color(charCfg.coat_hex || '#3b5978');
  const accentColor = new THREE.Color(charCfg.accent_hex || '#38bdf8');
  const gearContainer = new THREE.Group();
  gearContainer.name = 'swarmlord_equipped_gear';
  avatarInst.root.add(gearContainer);

  await attachLegGear(boneSearchRoot, rigBones, coatColor, accentColor, charCfg, tokenRef);
  if (tokenRef.cancelled) return false;

  const slotTargets = [
    { slot: 'head', bone: rigBones.head || findRigBone(boneSearchRoot, ['head', 'Head', 'mixamorigHead']), fallbackPos: [0, 1.62, 0] },
    { slot: 'torso', bone: rigBones.spine_03 || rigBones.spine_02 || findRigBone(boneSearchRoot, ['spine_03', 'spine_02', 'chest', 'Spine2', 'mixamorigSpine2']), fallbackPos: [0, 1.24, 0] },
    { slot: 'weapon', bone: rigBones.hand_r || findRigBone(boneSearchRoot, ['hand_r', 'hand_R', 'RightHand', 'mixamorigRightHand']), fallbackPos: [0.36, 1.05, 0.14] },
  ];

  for (const target of slotTargets) {
    if (tokenRef.cancelled) return false;
    const spec = resolveGearSpec(target.slot, gear[target.slot], charCfg);
    if (!spec) continue;
    let node = spec.glbUrl ? await buildGlbGearNode(spec, { castShadow: true, receiveShadow: false }) : null;
    if (tokenRef.cancelled) return false;
    if (!node && spec.glbUrl) {
      // A configured admin GLB failing to load is an asset error, not permission
      // to display an unrelated procedural/legacy model in its place.
      console.error(`[avatarGear] Admin-configured GLB failed for item "${spec.itemId}": ${spec.glbUrl}`);
      continue;
    }
    if (!node && !spec.glbUrl) {
      node = createFallbackSlotMesh(target.slot, spec.itemId, coatColor, accentColor);
    }
    if (!node) continue;
    // Floor-length robes must be fitted to the complete body and follow the
    // pelvis, not be squeezed into the short chest-only torso region.
    const isFullBodyRobe = target.slot === 'torso' && spec.itemId === 'robe_cloth';
    const attachBone = isFullBodyRobe
      ? (rigBones.pelvis || rigBones.hips || findRigBone(boneSearchRoot, ['pelvis', 'hips', 'mixamorigHips']) || target.bone)
      : target.bone;
    if (target.slot !== 'weapon') {
      const fitRegion = isFullBodyRobe ? 'full_body' : target.slot;
      const fitted = attachBone
        ? fitWearableToRig(node, fitRegion, attachBone, boneSearchRoot)
        : false;
      if (!fitted) applyWearableClearance(node, target.slot);
    }
    node.name = `swarmlord_gear_${target.slot}`;
    // A full-body robe must be parented to its fitted pelvis-space transform
    // BEFORE weight transfer. bindStaticGarmentToAvatar converts the garment's
    // now-correct world transform into avatar-model bind space; calling it
    // while the robe is still unparented treats pelvis-local coordinates as
    // model-local coordinates and produces the old knee-level / wing distortion.
    if (isFullBodyRobe && attachBone) {
      attachBone.add(node);
      node.updateMatrixWorld(true);
      const rigged = bindStaticGarmentToAvatar(node, boneSearchRoot);
      if (!rigged) {
        console.warn('[avatarGear] Robe skinning failed; retaining fitted pelvis attachment.');
      }
    } else if (target.slot === 'weapon' && target.bone) {
      // Procedural weapons use the handle centre as their grip marker.
      // GLB weapons should provide grip_point in objects.json when their
      // authored origin is not already at the handle/palm contact point.
      const gripPoint = Array.isArray(spec.gripPoint)
        ? spec.gripPoint
        : (node.userData?.swarmlordProcedural || node.userData?.gearSource === 'procedural' || node.name.startsWith('procedural_')
          ? [0, -0.04, 0]
          : [0, 0, 0]);
      attachWeaponAtGrip(target.bone, node, {
        gripPoint,
        gripRotation: spec.gripRotation,
        handOffset: Array.isArray(spec.handOffset)
          ? spec.handOffset
          : getPalmSocketOffset(target.bone).toArray(),
        handRotation: spec.handRotation,
      });
    } else if (attachBone) {
      attachBone.add(node);
    } else {
      node.position.set(...target.fallbackPos);
      gearContainer.add(node);
    }
  }
  return !tokenRef.cancelled;
}
