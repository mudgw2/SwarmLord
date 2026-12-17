import * as THREE from 'three';
import { createAvatarInstance } from '../avatarFactory.js';
import { createMinionMorphMesh, gradeFromLevel } from '../minionMorphBuilder.js';

export const MAX_TEST_MINIONS = 5000;
const MAX_HERO_MINIONS = 36;

function findRigBone(root, candidateNames) {
  if (!root) return null;
  for (const name of candidateNames) {
    const exact = typeof root.getObjectByName === 'function' ? root.getObjectByName(name) : null;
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
  const attachedObjects = [];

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
      const thighSleeve = createSegmentBetweenBones(
        s.thigh,
        s.calf,
        0.072,
        0.056,
        coatMat,
        `swarmlord_trouser_thigh_${s.side}`
      );
      if (thighSleeve) attachedObjects.push(thighSleeve);
    }

    if (s.calf && s.foot) {
      const shinSleeve = createSegmentBetweenBones(
        s.calf,
        s.foot,
        0.055,
        0.044,
        coatDarkMat,
        `swarmlord_trouser_shin_${s.side}`
      );
      if (shinSleeve) attachedObjects.push(shinSleeve);

      const kneeTrim = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.009, 8, 16), accentMat);
      kneeTrim.name = `swarmlord_trouser_trim_${s.side}`;
      s.calf.add(kneeTrim);
      attachedObjects.push(kneeTrim);
    }
  }

  return attachedObjects;
}

function createGearMesh(slot, itemId, coatColor, accentColor) {
  const id = String(itemId || 'none').toLowerCase();
  if (id === '' || id === 'none') return null;

  const { coatMat, coatDarkMat, accentMat, metalMat, woodMat } = makeGearMaterials(
    coatColor,
    accentColor
  );
  const group = new THREE.Group();
  group.name = `gear_${slot}_${id}`;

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

function attachPlayerGear(avatarInst, charCfg) {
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
      bone:
        rigBones.head ||
        findRigBone(boneSearchRoot, ['head', 'Head', 'mixamorigHead']),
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

export function createSwarmSimulation({
  scene,
  camera,
  canvas,
  groundMeshes,
  terrain,
  initialPos,
  initialMinionCount,
  minionCountInput,
  applyMinionCountBtn,
  add100MinionsBtn,
  rallyResetBtn,
  onMinionCountChange,
  onRallyChange,
  characterConfig = null,
  minionCatalog = [],
  modelsBaseUrl = './assets/models',
  glbUrl = './assets/models/core-humanoid.glb',
  minionGlbUrl = null,
}) {
  const playerGroup = new THREE.Group();
  const coatHex = characterConfig?.coat_hex || '#3b5978';
  const accentHex = characterConfig?.accent_hex || '#38bdf8';

  const fallbackMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 1.6, 7),
    new THREE.MeshStandardMaterial({ color: coatHex, roughness: 0.45, flatShading: true })
  );
  fallbackMesh.position.y = 0.8;
  fallbackMesh.castShadow = true;
  playerGroup.add(fallbackMesh);

  let avatar = null;
  createAvatarInstance({
    glbUrl,
    archetype: characterConfig?.archetype || 'Broodbinder',
    morality: Number(characterConfig?.morality ?? 0),
    tintHex: coatHex,
    accentHex,
    idleClip: 'Idle_A',
    moveClip: 'Walk',
    castShadow: true,
    receiveShadow: true,
  })
    .then((inst) => {
      avatar = inst;
      if (typeof avatar.applyAppearance === 'function') {
        avatar.applyAppearance({
          archetype: characterConfig?.archetype || 'Broodbinder',
          morality: Number(characterConfig?.morality ?? 0),
          tintHex: coatHex,
          accentHex,
          idleClip: 'Idle_A',
          moveClip: 'Walk',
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

  const startX = Number(initialPos.x) || 0;
  const startZ = Number(initialPos.z) || 0;
  playerGroup.position.set(startX, terrain.getGroundHeight(startX, startZ), startZ);
  scene.add(playerGroup);

  const rallyMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.72, 24),
    new THREE.MeshBasicMaterial({
      color: accentHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    })
  );
  rallyMarker.rotation.x = -Math.PI / 2;
  rallyMarker.visible = false;
  scene.add(rallyMarker);

  let hasExplicitRally = false;
  const rallyPoint = new THREE.Vector3();

  function resetRally() {
    hasExplicitRally = false;
    rallyMarker.visible = false;
    if (typeof onRallyChange === 'function') {
      onRallyChange('Following Player');
    }
  }
  if (rallyResetBtn) {
    rallyResetBtn.addEventListener('click', resetRally);
  }

  const catalogList = Array.isArray(minionCatalog) && minionCatalog.length > 0 ? minionCatalog : [];
  const starterMinionCfg = characterConfig?.starting_minion || {};
  const matchedCatalogStarter =
    catalogList.find((m) => m.id && m.id === starterMinionCfg.id) ||
    catalogList[0] ||
    null;

  const starterSpec = {
    id: starterMinionCfg.id || matchedCatalogStarter?.id || 'minion_starter_1',
    name: starterMinionCfg.name || matchedCatalogStarter?.name || 'Starter Minion',
    type: starterMinionCfg.type || matchedCatalogStarter?.type || 'vermin',
    sub_type: starterMinionCfg.sub_type || matchedCatalogStarter?.sub_type || 'bug',
    role: starterMinionCfg.role || matchedCatalogStarter?.role || 'attack',
    level: Number(starterMinionCfg.level ?? matchedCatalogStarter?.level ?? characterConfig?.level ?? 1) || 1,
    grade:
      starterMinionCfg.grade ||
      matchedCatalogStarter?.grade ||
      gradeFromLevel(starterMinionCfg.level ?? characterConfig?.level ?? 1),
    source_mode: starterMinionCfg.source_mode || matchedCatalogStarter?.source_mode || 'procedural',
    glb_path: starterMinionCfg.glb_path || matchedCatalogStarter?.glb_path || '',
    coat_hex: starterMinionCfg.coat_hex || matchedCatalogStarter?.coat_hex || coatHex,
    accent_hex:
      starterMinionCfg.accent_hex ||
      starterMinionCfg.tint_hex ||
      matchedCatalogStarter?.accent_hex ||
      accentHex,
    stats: {
      hp: Number(
        starterMinionCfg.max_hp ??
          matchedCatalogStarter?.stats?.hp ??
          characterConfig?.stats?.minion_hp ??
          26
      ),
      attack: Number(
        starterMinionCfg.damage ??
          matchedCatalogStarter?.stats?.attack ??
          characterConfig?.stats?.minion_damage ??
          7
      ),
      defense: Number(matchedCatalogStarter?.stats?.defense ?? 3),
      speed: Number(starterMinionCfg.speed ?? matchedCatalogStarter?.stats?.speed ?? 7.2),
    },
  };

  function resolveSwarmSpec(index) {
    if (index === 0) return starterSpec;
    if (catalogList.length > 0) {
      const def = catalogList[index % catalogList.length];
      return {
        ...def,
        coat_hex: def.coat_hex || coatHex,
        accent_hex: def.accent_hex || accentHex,
      };
    }
    return {
      ...starterSpec,
      id: `minion_${index + 1}`,
      role: 'swarm',
      coat_hex: coatHex,
      accent_hex: accentHex,
    };
  }

  const minionGroup = new THREE.Group();
  scene.add(minionGroup);

  const bulkGeo = new THREE.OctahedronGeometry(0.24, 0);
  bulkGeo.scale(1.05, 0.82, 1.35);
  const bulkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.58,
    metalness: 0.16,
    flatShading: true,
  });
  const bulkInstanced = new THREE.InstancedMesh(bulkGeo, bulkMat, MAX_TEST_MINIONS);
  bulkInstanced.castShadow = false;
  bulkInstanced.receiveShadow = false;
  bulkInstanced.frustumCulled = false;
  bulkInstanced.count = 0;
  minionGroup.add(bulkInstanced);

  const minions = [];
  let activeMinionCount = 0;
  let buildToken = 0;
  let stepCounter = 0;
  const tmpColor = new THREE.Color();

  function applyBulkColors() {
    for (let i = 0; i < minions.length; i += 1) {
      const m = minions[i];
      const hex = m.role === 'starter' ? m.spec.accent_hex : m.spec.coat_hex;
      tmpColor.set(hex || coatHex);
      bulkInstanced.setColorAt(i, tmpColor);
    }
    if (bulkInstanced.instanceColor) {
      bulkInstanced.instanceColor.needsUpdate = true;
    }
  }

  function createBaseMinionRecord(index) {
    const spec = resolveSwarmSpec(index);
    const isStarter = index === 0;
    const isHero = index < MAX_HERO_MINIONS;
    const ang = index * 2.39996;
    const rad = isStarter ? 1.5 : 1.8 + Math.sqrt(index + 1) * 0.55;
    const mx = playerGroup.position.x + Math.cos(ang) * rad;
    const mz = playerGroup.position.z + Math.sin(ang) * rad;
    const my = terrain.getGroundHeight(mx, mz);

    return {
      id: spec.id || (isStarter ? 'minion_starter_1' : `minion_${index + 1}`),
      slot: index + 1,
      role: isStarter ? 'starter' : spec.role || 'swarm',
      spec,
      isHero,
      hp: Number(spec.stats?.hp ?? 26),
      maxHp: Number(spec.stats?.hp ?? 26),
      damage: Number(spec.stats?.attack ?? 7),
      speed: Number(spec.stats?.speed ?? 7.2),
      pos: new THREE.Vector3(mx, my, mz),
      lastGroundX: mx,
      lastGroundZ: mz,
      vel: new THREE.Vector3(),
      yaw: ang,
      scaleFactor: isStarter ? 1.45 : 1.05,
      holder: null,
      glbAvatar: null,
    };
  }

  async function hydrateHeroRecord(rec, index, token) {
    if (!rec.isHero || rec.holder) return;
    const isStarter = index === 0;

    const holder = new THREE.Group();
    holder.position.copy(rec.pos);
    holder.rotation.y = rec.yaw;
    minionGroup.add(holder);
    rec.holder = holder;

    if (minionGlbUrl && rec.spec.source_mode !== 'procedural') {
      try {
        const inst = await createAvatarInstance({
          glbUrl: minionGlbUrl,
          archetype: characterConfig?.archetype || 'Broodbinder',
          morality: Number(characterConfig?.morality ?? 0),
          tintHex: rec.spec.coat_hex,
          accentHex: rec.spec.accent_hex,
          idleClip: 'Idle_A',
          moveClip: 'Walk',
          castShadow: false,
          receiveShadow: false,
        });
        if (token !== buildToken || !rec.holder) {
          inst.dispose?.();
          return;
        }
        inst.root.scale.setScalar(isStarter ? 0.58 : 0.46);
        rec.glbAvatar = inst;
        holder.add(inst.root);
        return;
      } catch (_) {}
    }

    const morphMesh = await createMinionMorphMesh(rec.spec, { modelsBaseUrl });
    if (token !== buildToken || !rec.holder) {
      return;
    }
    if (morphMesh) {
      morphMesh.scale.multiplyScalar(isStarter ? 1.45 : 1.05);
      holder.add(morphMesh);
    }
  }

  async function rebuildMinionsToCount(targetCount) {
    const token = ++buildToken;
    const clamped = Math.max(1, Math.min(MAX_TEST_MINIONS, Math.floor(Number(targetCount) || 1)));

    while (minions.length > clamped) {
      const removed = minions.pop();
      if (removed?.glbAvatar && typeof removed.glbAvatar.dispose === 'function') {
        removed.glbAvatar.dispose();
      }
      if (removed?.holder && removed.holder.parent) {
        removed.holder.parent.remove(removed.holder);
      }
    }

    const newHeroRecords = [];
    while (minions.length < clamped) {
      const idx = minions.length;
      const rec = createBaseMinionRecord(idx);
      minions.push(rec);
      if (rec.isHero) {
        newHeroRecords.push({ rec, idx });
      }
    }

    activeMinionCount = minions.length;
    bulkInstanced.count = activeMinionCount;
    applyBulkColors();

    if (minionCountInput) {
      minionCountInput.value = String(activeMinionCount);
    }
    if (typeof onMinionCountChange === 'function') {
      onMinionCountChange(activeMinionCount);
    }

    for (const item of newHeroRecords) {
      if (token !== buildToken) return;
      await hydrateHeroRecord(item.rec, item.idx, token);
    }
  }

  const startMinionCount = Math.max(
    1,
    Number(initialMinionCount ?? characterConfig?.starting_minions ?? 1) || 1
  );
  activeMinionCount = startMinionCount;
  if (typeof onMinionCountChange === 'function') {
    onMinionCountChange(activeMinionCount);
  }
  rebuildMinionsToCount(startMinionCount);

  if (applyMinionCountBtn && minionCountInput) {
    applyMinionCountBtn.addEventListener('click', () => {
      rebuildMinionsToCount(minionCountInput.value);
    });
    minionCountInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        rebuildMinionsToCount(minionCountInput.value);
      }
    });
  }

  if (add100MinionsBtn) {
    add100MinionsBtn.addEventListener('click', () => {
      rebuildMinionsToCount(activeMinionCount + 100);
    });
  }

  const keys = new Set();
  let camYaw = 0;
  let camPitch = 0.68;
  let camDist = 16;
  let isDragging = false;
  let pointerDown = { x: 0, y: 0 };
  let lastPointer = { x: 0, y: 0 };

  window.addEventListener('keydown', (e) => {
    if (minionCountInput && document.activeElement === minionCountInput) return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();

  canvas.addEventListener('pointerdown', (e) => {
    isDragging = true;
    pointerDown = { x: e.clientX, y: e.clientY };
    lastPointer = { x: e.clientX, y: e.clientY };
  });

  window.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - lastPointer.x;
    const dy = e.clientY - lastPointer.y;
    lastPointer = { x: e.clientX, y: e.clientY };
    camYaw -= dx * 0.007;
    camPitch = Math.max(0.22, Math.min(1.32, camPitch + dy * 0.006));
  });

  window.addEventListener('pointerup', (e) => {
    if (!isDragging) return;
    isDragging = false;
    const dist = Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y);
    if (e.button === 0 && dist < 6) {
      const rect = canvas.getBoundingClientRect();
      pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObjects(groundMeshes, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        rallyPoint.set(pt.x, terrain.getGroundHeight(pt.x, pt.z), pt.z);
        hasExplicitRally = true;
        rallyMarker.visible = true;
        rallyMarker.position.set(rallyPoint.x, rallyPoint.y + 0.06, rallyPoint.z);
        if (typeof onRallyChange === 'function') {
          onRallyChange(`Rally (${rallyPoint.x.toFixed(1)}, ${rallyPoint.z.toFixed(1)})`);
        }
      }
    }
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      camDist = Math.max(6, Math.min(38, camDist + e.deltaY * 0.012));
    },
    { passive: false }
  );

  const dummy = new THREE.Object3D();
  const moveVec = new THREE.Vector3();
  const forwardVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();

  function step(dt) {
    stepCounter += 1;
    if (keys.has('q')) camYaw += 1.6 * dt;
    if (keys.has('e')) camYaw -= 1.6 * dt;

    let inForward = 0;
    let inRight = 0;
    if (keys.has('w') || keys.has('arrowup')) inForward += 1;
    if (keys.has('s') || keys.has('arrowdown')) inForward -= 1;
    if (keys.has('d') || keys.has('arrowright')) inRight += 1;
    if (keys.has('a') || keys.has('arrowleft')) inRight -= 1;

    forwardVec.set(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    rightVec.set(Math.cos(camYaw), 0, -Math.sin(camYaw));
    moveVec.set(0, 0, 0).addScaledVector(forwardVec, inForward).addScaledVector(rightVec, inRight);

    const playerSpeed = Number(characterConfig?.stats?.speed ?? 8.5) || 8.5;
    let currentSpeed = 0;
    if (moveVec.lengthSq() > 0.0001) {
      moveVec.normalize();
      currentSpeed = playerSpeed;
      const nx = playerGroup.position.x + moveVec.x * playerSpeed * dt;
      const nz = playerGroup.position.z + moveVec.z * playerSpeed * dt;
      playerGroup.position.set(nx, terrain.getGroundHeight(nx, nz), nz);
      playerGroup.rotation.y = Math.atan2(moveVec.x, moveVec.z);
    } else {
      playerGroup.position.y = terrain.getGroundHeight(playerGroup.position.x, playerGroup.position.z);
    }

    if (avatar) {
      avatar.update(dt, { speed: currentSpeed, isGrounded: true });
    }

    const targetX = hasExplicitRally ? rallyPoint.x : playerGroup.position.x;
    const targetZ = hasExplicitRally ? rallyPoint.z : playerGroup.position.z;
    const stopRadius = hasExplicitRally ? 1.5 : 2.4;
    const stopRadiusSq = stopRadius * stopRadius;

    const count = minions.length;
    activeMinionCount = count;

    const maxNeighborChecks = count > 500 ? 8 : Math.min(count - 1, 14);
    const stride =
      maxNeighborChecks > 0 ? Math.max(1, Math.floor((count - 1) / maxNeighborChecks)) : 1;
    const minSep = 0.85;
    const minSepSq = minSep * minSep;
    const blendFactor = Math.min(1, 6 * dt);
    const brakeFactor = Math.min(1, 8 * dt);

    for (let i = 0; i < count; i += 1) {
      const m = minions[i];
      const dx = targetX - m.pos.x;
      const dz = targetZ - m.pos.z;
      const distSq = dx * dx + dz * dz;

      let dirX = 0;
      let dirZ = 0;
      if (distSq > stopRadiusSq) {
        const invDist = 1.45 / Math.sqrt(distSq);
        dirX += dx * invDist;
        dirZ += dz * invDist;
      }

      const skipBulkSep = count > 500 && !m.isHero && (i + stepCounter) % 2 === 1;
      if (!skipBulkSep && maxNeighborChecks > 0) {
        let checked = 0;
        for (let offset = 1; offset < count && checked < maxNeighborChecks; offset += stride) {
          const j = (i + offset) % count;
          checked += 1;
          const other = minions[j];
          const ox = m.pos.x - other.pos.x;
          const oz = m.pos.z - other.pos.z;
          const dSq = ox * ox + oz * oz;
          if (dSq > 0.0001 && dSq < minSepSq) {
            const dLen = Math.sqrt(dSq);
            const push = ((minSep - dLen) / minSep) * 2.2 / dLen;
            dirX += ox * push;
            dirZ += oz * push;
          }
        }
      }

      const maxSpeed = m.speed || 7.2;
      const dirLenSq = dirX * dirX + dirZ * dirZ;
      if (dirLenSq > 0.001) {
        const scale = maxSpeed / Math.sqrt(dirLenSq);
        const goalVx = dirX * scale;
        const goalVz = dirZ * scale;
        m.vel.x += (goalVx - m.vel.x) * blendFactor;
        m.vel.z += (goalVz - m.vel.z) * blendFactor;
      } else {
        m.vel.x += (0 - m.vel.x) * brakeFactor;
        m.vel.z += (0 - m.vel.z) * brakeFactor;
      }

      m.pos.x += m.vel.x * dt;
      m.pos.z += m.vel.z * dt;

      const movedSq =
        (m.pos.x - m.lastGroundX) * (m.pos.x - m.lastGroundX) +
        (m.pos.z - m.lastGroundZ) * (m.pos.z - m.lastGroundZ);
      if (movedSq > 0.04 || (i + stepCounter) % 6 === 0) {
        m.pos.y = terrain.getGroundHeight(m.pos.x, m.pos.z);
        m.lastGroundX = m.pos.x;
        m.lastGroundZ = m.pos.z;
      }

      const speedSq = m.vel.x * m.vel.x + m.vel.z * m.vel.z;
      if (speedSq > 0.0484) {
        m.yaw = Math.atan2(m.vel.x, m.vel.z);
      }

      if (m.holder) {
        m.holder.visible = true;
        m.holder.position.copy(m.pos);
        m.holder.rotation.y = m.yaw;
        if (m.glbAvatar) {
          m.glbAvatar.update(dt, { speed: Math.sqrt(speedSq), isGrounded: true });
        }
        dummy.position.set(0, -100, 0);
        dummy.scale.set(0.0001, 0.0001, 0.0001);
        dummy.updateMatrix();
        bulkInstanced.setMatrixAt(i, dummy.matrix);
      } else {
        dummy.position.set(m.pos.x, m.pos.y + 0.18 * m.scaleFactor, m.pos.z);
        dummy.rotation.set(0, m.yaw, 0);
        dummy.scale.setScalar(m.scaleFactor);
        dummy.updateMatrix();
        bulkInstanced.setMatrixAt(i, dummy.matrix);
      }
    }

    bulkInstanced.count = count;
    bulkInstanced.instanceMatrix.needsUpdate = true;

    const horizDist = Math.cos(camPitch) * camDist;
    const vertDist = Math.sin(camPitch) * camDist;
    camera.position.set(
      playerGroup.position.x + Math.sin(camYaw) * horizDist,
      playerGroup.position.y + 1.2 + vertDist,
      playerGroup.position.z + Math.cos(camYaw) * horizDist
    );
    camera.lookAt(playerGroup.position.x, playerGroup.position.y + 1.0, playerGroup.position.z);
  }

  return {
    playerGroup,
    minions,
    getActiveMinionCount: () => activeMinionCount,
    step,
    dispose() {
      buildToken += 1;
      if (avatar) avatar.dispose();
      for (const m of minions) {
        if (m.glbAvatar && typeof m.glbAvatar.dispose === 'function') {
          m.glbAvatar.dispose();
        }
      }
      bulkGeo.dispose();
      bulkMat.dispose();
    },
  };
}