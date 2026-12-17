import * as THREE from 'three';
import { createAvatarInstance } from '../avatarFactory.js';
import { attachPlayerGear } from '../avatarGear.js';

export function createPlayerRig({
  scene,
  terrain,
  initialPos,
  characterConfig = null,
  glbUrl = './assets/models/core-humanoid.glb',
}) {
  const playerGroup = new THREE.Group();
  const fallbackMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 1.6, 7),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.45,
      flatShading: true,
    })
  );
  fallbackMesh.position.y = 0.8;
  fallbackMesh.castShadow = true;
  playerGroup.add(fallbackMesh);

  let avatar = null;
  let disposed = false;
  const morality = Number(characterConfig?.morality ?? 0);
  const coatHex = String(characterConfig?.coat_hex || '#4b5563');
  const accentHex = String(characterConfig?.accent_hex || '#f59e0b');

  createAvatarInstance({
    glbUrl,
    archetype: characterConfig?.archetype || 'Broodbinder',
    morality,
    tintHex: coatHex,
    accentHex,
    idleClip: 'Idle_A',
    moveClip: 'Walk',
    castShadow: true,
    receiveShadow: true,
  })
    .then(async (inst) => {
      if (disposed) {
        inst.dispose?.();
        return;
      }
      avatar = inst;
      if (typeof avatar.applyAppearance === 'function') {
        avatar.applyAppearance({
          morality,
          tintHex: coatHex,
          accentHex,
          gear: characterConfig?.gear || null,
        });
      }
      await attachPlayerGear(avatar, characterConfig);
      playerGroup.remove(fallbackMesh);
      fallbackMesh.geometry.dispose();
      fallbackMesh.material.dispose();
      playerGroup.add(avatar.root);
    })
    .catch((err) => {
      console.warn('Avatar GLB load failed, keeping fallback mesh:', err);
    });

  const startX = Number(initialPos?.x) || 0;
  const startZ = Number(initialPos?.z) || 0;
  const startY = terrain.getGroundHeight(startX, startZ);
  playerGroup.position.set(startX, startY, startZ);
  scene.add(playerGroup);

  return {
    playerGroup,
    update(dt, speed, isGrounded = true) {
      if (avatar && typeof avatar.update === 'function') {
        avatar.update(dt, { speed, isGrounded });
      }
    },
    dispose() {
      disposed = true;
      if (avatar && typeof avatar.dispose === 'function') {
        avatar.dispose();
      }
      if (fallbackMesh.parent) {
        fallbackMesh.parent.remove(fallbackMesh);
      }
      fallbackMesh.geometry?.dispose?.();
      fallbackMesh.material?.dispose?.();
      if (playerGroup.parent) {
        playerGroup.parent.remove(playerGroup);
      }
    },
  };
}