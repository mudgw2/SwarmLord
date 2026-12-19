import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';

const templatePromises = new Map();

/**
 * Loads and caches the raw GLTF template once so every character/entity
 * clones from the exact same mesh, skeleton, material, and 178 animations.
 */
export function loadHumanoidTemplate(url = './assets/models/core-humanoid.glb') {
  const resolvedUrl = new URL(url, document.baseURI).href;
  if (!templatePromises.has(resolvedUrl)) {
    const loader = new GLTFLoader();
    const promise = loader.loadAsync(resolvedUrl).catch((error) => {
      templatePromises.delete(resolvedUrl);
      throw error;
    });
    templatePromises.set(resolvedUrl, promise);
  }
  return templatePromises.get(resolvedUrl);
}


/**
 * Collects named bones/nodes into a lookup map (case-insensitive fallback).
 */
export function collectBoneMap(rootObject) {
  const bones = {};
  rootObject.traverse((obj) => {
    if (obj.name) {
      bones[obj.name] = obj;
      const lower = obj.name.toLowerCase();
      if (!bones[lower]) bones[lower] = obj;
    }
  });
  return bones;
}

/**
 * Wraps a cloned humanoid rig in a clean pivot container (`avatarRoot`) so
 * world position, yaw rotation, and ground contact (`y = 0`) stay aligned
 * across roster previews and gameplay worlds.
 */
export function buildNormalizedRig(gltf, { castShadow = true, receiveShadow = true } = {}) {
  const model = skeletonClone(gltf.scene);
  const avatarRoot = new THREE.Group();
  avatarRoot.name = 'AvatarPivotRoot';

  const meshes = [];
  model.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = castShadow;
      obj.receiveShadow = receiveShadow;
      meshes.push(obj);
    }
  });

  // Reset local transforms on the imported model before measuring ground bounds
  model.position.set(0, 0, 0);
  model.rotation.set(0, 0, 0);
  model.scale.set(1, 1, 1);
  avatarRoot.add(model);
  avatarRoot.updateMatrixWorld(true);

  // Align lowest vertex/box point to y = 0 so feet/plinth contact matches across views
  const box = new THREE.Box3().setFromObject(model);
  const groundOffsetY = Number.isFinite(box.min.y) ? -box.min.y : 0;
  model.position.y += groundOffsetY;
  avatarRoot.updateMatrixWorld(true);

  const bones = collectBoneMap(model);
  const mixer = new THREE.AnimationMixer(model);
  const animationsByName = new Map();
  for (const clip of gltf.animations || []) {
    animationsByName.set(clip.name, clip);
  }

  return {
    avatarRoot,
    model,
    meshes,
    bones,
    mixer,
    animations: gltf.animations || [],
    animationsByName,
    groundOffsetY,
  };
}