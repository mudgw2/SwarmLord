import * as THREE from 'three';
import { createAvatarInstance } from '../avatarFactory.js';
import { attachPlayerGear } from '../avatarGear.js';

/** World player rig; all avatar and equipment behavior is delegated to shared services. */
export function createPlayerRig({ scene, terrain, initialPos, characterConfig = null, glbUrl = './assets/models/core-humanoid.glb' }) {
  const playerGroup = new THREE.Group();
  playerGroup.name = 'SwarmlordPlayerRig';
  const fallbackGeometry = new THREE.CapsuleGeometry(0.34, 0.92, 5, 8);
  const fallbackMaterial = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.55 });
  const fallbackMesh = new THREE.Mesh(fallbackGeometry, fallbackMaterial);
  fallbackMesh.position.y = 0.8;
  fallbackMesh.castShadow = true;
  playerGroup.add(fallbackMesh);

  const x = Number(initialPos?.x) || 0;
  const z = Number(initialPos?.z) || 0;
  playerGroup.position.set(x, terrain.getGroundHeight(x, z), z);
  scene.add(playerGroup);
  const cfg = characterConfig || {};
  let avatar = null;
  let disposed = false;
  let gearRevision = 0;

  const ready = createAvatarInstance({
    glbUrl,
    archetype: cfg.archetype || 'Broodbinder',
    morality: Number(cfg.morality || 0),
    tintHex: cfg.coat_hex || '#3b5978',
    accentHex: cfg.accent_hex || '#38bdf8',
    castShadow: true,
    receiveShadow: true,
  }).then(async (instance) => {
    if (disposed) { instance.dispose(); return null; }
    avatar = instance;
    playerGroup.remove(fallbackMesh);
    fallbackGeometry.dispose();
    fallbackMaterial.dispose();
    playerGroup.add(instance.root);
    await attachPlayerGear(instance, cfg);
    return instance;
  }).catch((error) => {
    console.warn('[Swarmlord] Player avatar failed to initialize; fallback retained.', error);
    return null;
  });

  return {
    playerGroup,
    ready,
    refreshGear(nextConfig = cfg) {
      if (!avatar || disposed) return Promise.resolve(false);
      const revision = ++gearRevision;
      return attachPlayerGear(avatar, nextConfig).then(() => revision === gearRevision);
    },
    update(dt, speed, isGrounded = true) { avatar?.update?.(dt, { speed, isGrounded }); },
    dispose() {
      if (disposed) return;
      disposed = true;
      gearRevision += 1;
      avatar?.dispose?.();
      avatar = null;
      fallbackGeometry.dispose();
      fallbackMaterial.dispose();
      if (playerGroup.parent) playerGroup.parent.remove(playerGroup);
    },
  };
}
