import * as THREE from 'three';
import { createAvatarInstance } from '../avatarFactory.js';

function findRigBone(root, candidateNames) {
  if (!root) return null;
  for (const name of candidateNames) {
    const exact =
      typeof root.getObjectByName === 'function' ? root.getObjectByName(name) : null;
    if (exact) return exact;
  }
  const lowerTargets = candidateNames.map((n) => n.toLowerCase());
  let matched = null;
  if (typeof root.traverse === 'function') {
    root.traverse((obj) => {
      if (matched || !obj || !obj.name) return;
      const lower = obj.name.toLowerCase();
      if (lowerTargets.some((t) => lower === t || lower.includes(t))) {
        matched = obj;
      }
    });
  }
  return matched;
}

function makeGearMaterials(coatColor, accentColor) {
  return {
    coatMat: new THREE.MeshStandardMaterial({
      color: coatColor,
      roughness: 0.72,
      metalness: 0.08,
    }),
    coatDarkMat: new THREE.MeshStandardMaterial({
      color: coatColor.clone().multiplyScalar(0.75),
      roughness: 0.78,
      metalness: 0.1,
    }),
    accentMat: new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.42,
      metalness: 0.35,
    }),
    metalMat: new THREE.MeshStandardMaterial({
      color: 0xb0bec5,
      roughness: 0.3,
      metalness: 0.82,
    }),
    woodMat: new THREE.MeshStandardMaterial({
      color: coatColor.clone().lerp(new THREE.Color(0x6d4c41), 0.5),
      roughness: 0.78,
      metalness: 0.08,
    }),
  };
}

function createSegmentBetweenBones(startBone, endBone, radiusTop, radiusBot, material, name) {
  if (!startBone || !endBone) return null;
  startBone.updateWorldMatrix(true, false);
  endBone.updateWorldMatrix(true, false);
  const startWorld = new THREE.Vector3();
  const endWorld = new THREE.Vector3();
  startBone.getWorldPosition(startWorld);
  endBone.getWorldPosition(endWorld);
  const endLocal = startBone.worldToLocal(endWorld.clone());
  const length = Math.max(0.05, endLocal.length());
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBot, length, 14, 1, false);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const dir = endLocal.clone().normalize();
  const up = new THREE.Vector3(0, 1, 0);
  mesh.quaternion.setFromUnitVectors(up, dir);
  mesh.position.copy(endLocal).multiplyScalar(0.5);
  startBone.add(mesh);
  return mesh;
}

function attachTrousersToRig(boneSearchRoot, rigBones, coatColor, accentColor) {
  const { coatMat, coatDarkMat, accentMat } = makeGearMaterials(coatColor, accentColor);
  const sides = [
    {
      side: 'l',
      thigh:
        rigBones.thigh_l ||
        findRigBone(boneSearchRoot, ['thigh_l', 'Thigh_L', 'LeftUpLeg', 'mixamorigLeftUpLeg']),
      calf:
        rigBones.calf_l ||
        findRigBone(boneSearchRoot, ['calf_l', 'Calf_L', 'LeftLeg', 'mixamorigLeftLeg']),
      foot:
        rigBones.foot_l ||
        findRigBone(boneSearchRoot, ['foot_l', 'Foot_L', 'LeftFoot', 'mixamorigLeftFoot']),
    },
    {
      side: 'r',
      thigh:
        rigBones.thigh_r ||
        findRigBone(boneSearchRoot, ['thigh_r', 'Thigh_R', 'RightUpLeg', 'mixamorigRightUpLeg']),
      calf:
        rigBones.calf_r ||
        findRigBone(boneSearchRoot, ['calf_r', 'Calf_R', 'RightLeg', 'mixamorigRightLeg']),
      foot:
        rigBones.foot_r ||
        findRigBone(boneSearchRoot, ['foot_r', 'Foot_R', 'RightFoot', 'mixamorigRightFoot']),
    },
  ];

  for (const s of sides) {
    if (s.thigh && s.calf) {
      createSegmentBetweenBones(
        s.thigh,
        s.calf,
        0.072,
        0.056,
        coatMat,
        `swarmlord_trouser_thigh_${s.side}`
      );
    }
    if (s.calf && s.foot) {
      createSegmentBetweenBones(
        s.calf,
        s.foot,
        0.055,
        0.044,
        coatDarkMat,
        `swarmlord_trouser_shin_${s.side}`
      );
      const kneeTrim = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.009, 8, 16), accentMat);
      kneeTrim.name = `swarmlord_trouser_trim_${s.side}`;
      s.calf.add(kneeTrim);
    }
  }
}

function createGearMesh(slot, itemId, coatColor, accentColor) {
  const id = String(itemId || 'none').toLowerCase();
  if (id === '' || id === 'none') return null;
  const { coatMat, coatDarkMat, accentMat, metalMat, woodMat } = makeGearMaterials(
    coatColor,
    accentColor
  );
  const group = new THREE.Group();
  group.name = `swarmlord_gear_${slot}_${id}`;

  if (slot === 'head') {
    if (id.includes('helm') || id.includes('iron')) {
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.165, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
        metalMat
      );
      cap.position.set(0, 0.04, 0.01);
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.12, 0.22), accentMat);
      crest.position.set(0, 0.17, 0.01);
      group.add(cap, crest);
    } else if (id.includes('cowl') || id.includes('shadow')) {
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.32, 18), coatMat);
      hood.position.set(0, 0.08, -0.02);
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.024, 10, 22), accentMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, -0.04, 0.01);
      group.add(hood, collar);
    } else {
      const hood = new THREE.Mesh(
        new THREE.SphereGeometry(0.165, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.75),
        coatMat
      );
      hood.scale.set(1.06, 1.05, 1.15);
      hood.position.set(0, 0.04, -0.01);
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.015, 8, 22), accentMat);
      trim.rotation.x = Math.PI / 2 - 0.1;
      trim.position.set(0, 0.01, 0.03);
      group.add(hood, trim);
    }
  } else if (slot === 'torso') {
    if (id.includes('plate') || id.includes('carapace')) {
      const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.185, 0.38, 16), metalMat);
      chest.scale.set(1.2, 1.0, 0.82);
      chest.position.set(0, 0.02, 0);
      const pL = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), accentMat);
      pL.position.set(0.28, 0.16, 0);
      const pR = pL.clone();
      pR.position.x = -0.28;
      group.add(chest, pL, pR);
    } else if (id.includes('mantle') || id.includes('swarm')) {
      const mantle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.185, 0.38, 0.62, 20, 1, true),
        coatMat
      );
      mantle.material.side = THREE.DoubleSide;
      mantle.position.set(0, -0.14, -0.04);
      const clasp = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), accentMat);
      clasp.position.set(0, 0.16, 0.14);
      group.add(mantle, clasp);
    } else {
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.175, 0.24, 16), coatMat);
      upper.scale.set(1.18, 1.0, 0.78);
      upper.position.set(0, 0.08, 0);
      const skirt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.175, 0.25, 0.24, 16, 1, true),
        coatDarkMat
      );
      skirt.material.side = THREE.DoubleSide;
      skirt.scale.set(1.16, 1.0, 0.85);
      skirt.position.set(0, -0.14, 0);
      const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.04, 16), accentMat);
      belt.scale.set(1.18, 1.0, 0.8);
      belt.position.set(0, -0.03, 0);
      group.add(upper, skirt, belt);
    }
  } else if (slot === 'weapon') {
    if (id.includes('blade') || id.includes('bone')) {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.48, 4), metalMat);
      blade.scale.set(1.0, 1.0, 0.35);
      blade.position.set(0, 0.24, 0.02);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.028, 0.07), accentMat);
      guard.position.set(0, 0.02, 0.02);
      group.add(blade, guard);
    } else {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 1.48, 12), woodMat);
      shaft.position.set(0, 0.22, 0.02);
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), accentMat);
      tip.position.set(0, 0.98, 0.02);
      group.add(shaft, tip);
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

function clearPreviousGear(avatarInst) {
  if (!avatarInst || !avatarInst.root) return;
  const existingContainer = avatarInst.root.getObjectByName('swarmlord_equipped_gear');
  if (existingContainer && existingContainer.parent) {
    existingContainer.parent.remove(existingContainer);
  }
  const boneSearchRoot = avatarInst.model || avatarInst.root;
  const toRemove = [];
  if (typeof boneSearchRoot.traverse === 'function') {
    boneSearchRoot.traverse((obj) => {
      if (
        obj &&
        typeof obj.name === 'string' &&
        (obj.name.startsWith('swarmlord_gear_') || obj.name.startsWith('swarmlord_trouser_'))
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

export function attachPlayerGear(avatarInst, charCfg) {
  if (!avatarInst || !avatarInst.root || !charCfg?.gear) return;
  clearPreviousGear(avatarInst);

  const boneSearchRoot = avatarInst.model || avatarInst.root;
  const rigBones = avatarInst.bones || {};
  const gearContainer = new THREE.Group();
  gearContainer.name = 'swarmlord_equipped_gear';
  avatarInst.root.add(gearContainer);

  const coatColor = new THREE.Color(charCfg.coat_hex || '#3b5978');
  const accentColor = new THREE.Color(charCfg.accent_hex || '#38bdf8');

  const legItemId = String(charCfg.gear.legs || 'none').toLowerCase();
  if (legItemId !== '' && legItemId !== 'none') {
    attachTrousersToRig(boneSearchRoot, rigBones, coatColor, accentColor);
  }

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
        findRigBone(boneSearchRoot, [
          'hand_r',
          'hand_R',
          'RightHand',
          'mixamorigRightHand',
          'lowerarm_r',
        ]),
      fallbackPos: [0.36, 1.05, 0.14],
    },
  ];

  for (const spec of slotTargets) {
    const itemId = charCfg.gear[spec.slot] || 'none';
    const mesh = createGearMesh(spec.slot, itemId, coatColor, accentColor);
    if (!mesh) continue;
    if (spec.bone) {
      mesh.name = `swarmlord_gear_${spec.slot}`;
      spec.bone.add(mesh);
    } else {
      mesh.position.set(...spec.fallbackPos);
      gearContainer.add(mesh);
    }
  }
}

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
    .then((inst) => {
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
      attachPlayerGear(avatar, characterConfig);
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