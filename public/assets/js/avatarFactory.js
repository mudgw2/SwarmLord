// File: public/assets/js/avatarFactory.js
import * as THREE from 'three';
import { loadHumanoidTemplate, buildNormalizedRig } from './rigNormalizer.js';
import { createHumanoidRetargetProfile } from './rig-adapter.js?v=20261219-universal-retarget-1';
import { resolveJumpClipName, classifyWeapon, findAttackAnimation, getCombatAnimationCatalog } from './avatar-animation.js';

const DEFAULT_APPEARANCE = {
  archetype: 'Swarmlord',
  scale: 1.0,
  tintHex: null,
  accentHex: null,
  morality: 0,
  idleClip: 'Idle_A',
  moveClip: 'Walk',
  jumpClip: null,
};

export async function createAvatarInstance(options = {}) {
  const gltf = await loadHumanoidTemplate(options.glbUrl || './assets/models/core-humanoid.glb');
  const rig = buildNormalizedRig(gltf, {
    castShadow: options.castShadow ?? true,
    receiveShadow: options.receiveShadow ?? true,
  });

  // If the imported asset does not carry its own usable gameplay clips,
  // adapt SwarmLord's canonical clips onto its actual skeleton. The target
  // skeleton remains untouched; only retargeted AnimationClips are generated.
  let retargetProfile = null;
  const sourceUrl = './assets/models/core-humanoid.glb';
  const targetUrl = options.glbUrl || sourceUrl;
  if (new URL(targetUrl, document.baseURI).href !== new URL(sourceUrl, document.baseURI).href) {
    try {
      const sourceGltf = await loadHumanoidTemplate(sourceUrl);
      retargetProfile = createHumanoidRetargetProfile(sourceGltf.scene, rig.model, sourceGltf.animations || []);
      for (const clip of retargetProfile.clips) {
        // Keep the imported model's authored clip when it already provides
        // the same action; otherwise expose the translated gameplay clip.
        if (!rig.animationsByName.has(clip.name)) {
          rig.animations.push(clip);
          rig.animationsByName.set(clip.name, clip);
        }
      }
      console.info('[SwarmLord] Imported humanoid rig adaptation:', {
        status: retargetProfile.status,
        confidence: retargetProfile.target.confidence,
        mappedRoles: Object.keys(retargetProfile.target.mapping).filter(key => key !== '_confidence'),
        retargetedClips: retargetProfile.clips.length,
        failures: retargetProfile.failures,
      });
    } catch (error) {
      console.warn('[SwarmLord] Generic rig adaptation failed; native GLB animations remain available:', error);
    }
  }

  // Expose semantic role aliases so secondary motion and future equipment
  // attachment code do not depend on one vendor's literal bone names.
  if (retargetProfile?.target?.mapping) {
    for (const [role, boneName] of Object.entries(retargetProfile.target.mapping)) {
      if (role === '_confidence') continue;
      const bone = rig.bones[boneName] || rig.bones[String(boneName).toLowerCase()];
      if (bone) rig.bones[role] = bone;
    }
  }

  const clonedMaterials = new Map();
  for (const mesh of rig.meshes) {
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((mat) => {
        if (!clonedMaterials.has(mat.uuid)) {
          clonedMaterials.set(mat.uuid, mat.clone());
        }
        return clonedMaterials.get(mat.uuid);
      });
    } else if (mesh.material) {
      if (!clonedMaterials.has(mesh.material.uuid)) {
        clonedMaterials.set(mesh.material.uuid, mesh.material.clone());
      }
      mesh.material = clonedMaterials.get(mesh.material.uuid);
    }
  }

  let currentAction = null;
  let currentClipName = null;
  let combatActionRemaining = 0;
  let state = { ...DEFAULT_APPEARANCE, ...options };
  let resolvedJumpClip = resolveJumpClipName(rig.animationsByName, state.jumpClip);
  let stealthDimmed = false;
  const appearanceTint = new THREE.Color(0xffffff);

  const animationNames = rig.animations.map((clip) => clip.name);
  const attackPattern = /(attack|swing|slash|strike|melee|sword|axe|staff|club|punch|combat)/i;
  const locomotionPattern = /(idle|walk|run|sprint|jump|death|die|hurt|hit.?react|block|equip|unequip)/i;

  function findWeaponAttack(weaponId = '') {
    return findAttackAnimation(rig.animations, weaponId);
  }


  if (typeof window !== 'undefined') {
    window.SWARMLORD_ANIMATION_CATALOG = animationNames.slice();
    window.SWARMLORD_COMBAT_ANIMATIONS = getCombatAnimationCatalog(rig.animations);
  }
  console.info('[SwarmCombat] Humanoid animation scan:', {
    total: animationNames.length,
    attackCandidates: typeof window !== 'undefined' ? window.SWARMLORD_COMBAT_ANIMATIONS : [],
  });

  const impulseVel = { pitch: 0, roll: 0, armL: 0, armR: 0 };
  const impulsePos = { pitch: 0, roll: 0, armL: 0, armR: 0 };

  function playAnimation(clipName, { loop = true, fadeDuration = 0.15, restart = false } = {}) {
    if (!clipName) return null;
    if (!restart && clipName === currentClipName && currentAction?.isRunning()) {
      return currentAction;
    }

    const clip = rig.animationsByName.get(clipName) || rig.animationsByName.get('Idle_A');
    if (!clip) return null;

    const nextAction = rig.mixer.clipAction(clip);
    nextAction.enabled = true;
    nextAction.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    nextAction.clampWhenFinished = !loop;
    nextAction.reset().play();

    if (currentAction && currentAction !== nextAction) {
      currentAction.crossFadeTo(nextAction, fadeDuration, false);
    }

    currentAction = nextAction;
    currentClipName = clip.name;
    return currentAction;
  }

  function playAttackAnimation(weaponId = '') {
    const selected = findWeaponAttack(weaponId);
    if (!selected) {
      console.warn('[SwarmCombat] No suitable attack animation found in avatar GLB.', {
        weapon: weaponId,
        availableAnimations: animationNames,
      });
      return null;
    }
    const action = playAnimation(selected.name, {
      loop: false,
      fadeDuration: 0.06,
      restart: true,
    });
    if (!action) return null;
    combatActionRemaining = Math.max(0.15, selected.duration / Math.max(0.01, action.timeScale || 1));
    return { clipName: selected.name, duration: selected.duration, weaponType: classifyWeapon(weaponId) };
  }

  function triggerJumpAnimation() {
    resolvedJumpClip = resolveJumpClipName(rig.animationsByName, state.jumpClip);
    if (!resolvedJumpClip) return null;
    return playAnimation(resolvedJumpClip, {
      loop: false,
      fadeDuration: 0.08,
      restart: true,
    });
  }

  function setStealthDimmed(dimmed, force = false) {
    const next = Boolean(dimmed);
    if (stealthDimmed === next && !force) return;
    stealthDimmed = next;
    const brightness = stealthDimmed ? 0.48 : 1.0;
    for (const mat of clonedMaterials.values()) {
      if (mat.color) mat.color.copy(appearanceTint).multiplyScalar(brightness);
      mat.needsUpdate = true;
    }
  }

  function applyAppearance(nextAppearance = {}) {
    state = { ...state, ...nextAppearance };
    resolvedJumpClip = resolveJumpClipName(rig.animationsByName, state.jumpClip);

    const uniformScale = Number(state.scale) || 1.0;
    rig.avatarRoot.scale.setScalar(uniformScale);

    const targetTint = new THREE.Color(0xffffff);
    if (state.tintHex) {
      targetTint.set(state.tintHex);
    } else if (typeof state.morality === 'number' && state.morality !== 0) {
      const clamped = Math.max(-100, Math.min(100, state.morality)) / 100;
      if (clamped < 0) {
        targetTint.lerp(new THREE.Color(0xb982ff), Math.min(0.45, Math.abs(clamped) * 0.45));
      } else {
        targetTint.lerp(new THREE.Color(0xffe49e), Math.min(0.35, clamped * 0.35));
      }
    }

    appearanceTint.copy(targetTint);
    for (const mat of clonedMaterials.values()) {
      if (mat.color) mat.color.copy(appearanceTint);
      mat.needsUpdate = true;
    }
    setStealthDimmed(stealthDimmed, true);

    playAnimation(state.idleClip || 'Idle_A', { loop: true, fadeDuration: 0.15 });
  }

  // Render-only pose helper. It freezes the preview rig in the supplied
  // authored standing pose instead of leaving it in the GLB bind/T-pose.
  function setStaticPose(clipName = 'Idle_A', timeSeconds = 0.35) {
    rig.mixer.stopAllAction();
    currentAction = null;
    currentClipName = null;
    const action = playAnimation(clipName, { loop: false, fadeDuration: 0, restart: true });
    if (action) {
      action.paused = false;
      rig.mixer.update(Math.max(0, Number(timeSeconds) || 0));
      action.paused = true;
      action.enabled = true;
    }
    rig.avatarRoot.updateMatrixWorld(true);
  }

  function triggerPreviewImpulse(strength = 1.0) {
    impulseVel.pitch += (Math.random() - 0.5) * 4.0 * strength;
    impulseVel.roll += (Math.random() - 0.5) * 4.0 * strength;
    impulseVel.armL += (Math.random() - 0.3) * 6.0 * strength;
    impulseVel.armR += (Math.random() - 0.7) * 6.0 * strength;
  }

  function setWorldTransform(x, y, z, yaw = 0) {
    rig.avatarRoot.position.set(x, y, z);
    rig.avatarRoot.rotation.set(0, yaw, 0);
  }

  const crouchMoveClip = animationNames.find((name) => /crouch|sneak/i.test(name) && /(walk|move|run)/i.test(name));
  const crouchIdleClip = animationNames.find((name) => /crouch|sneak/i.test(name) && !/(walk|move|run)/i.test(name));

  function update(dt, { speed = 0, isGrounded = true, isJumping = false, isCrouching = false, isSleeping = false, isFurnitureInteracting = false } = {}) {
    const safeDt = Math.min(Math.max(0, Number(dt) || 0), 0.25);
    rig.mixer.update(safeDt);
    // Sleeping is an authored full-body action. Advance the mixer but do not
    // let the normal idle/walk selector replace its pose each frame.
    if (isSleeping || isFurnitureInteracting) return;

    if (combatActionRemaining > 0) {
      combatActionRemaining = Math.max(0, combatActionRemaining - safeDt);
      if (combatActionRemaining > 0) {
        // Do not let locomotion selection immediately replace a one-shot attack.
        return;
      }
    }

    const crouchMoveClip = animationNames.find((name) => /crouch|sneak/i.test(name) && /(walk|move|run)/i.test(name));
    const crouchIdleClip = animationNames.find((name) => /crouch|sneak/i.test(name) && !/(walk|move|run)/i.test(name));

    if (!isGrounded || isJumping) {
      if (resolvedJumpClip) {
        const isOneShot = currentClipName === resolvedJumpClip && currentAction && !currentAction.loop;
        if (!isOneShot || !currentAction.isRunning()) {
          playAnimation(resolvedJumpClip, {
            loop: !isOneShot,
            fadeDuration: 0.08,
            restart: false,
          });
        }
      }
    } else if (isCrouching && speed > 0.15 && crouchMoveClip) {
      playAnimation(crouchMoveClip, { loop: true, fadeDuration: 0.12 });
    } else if (isCrouching && crouchIdleClip) {
      playAnimation(crouchIdleClip, { loop: true, fadeDuration: 0.12 });
    } else if (speed > 4.5 && rig.animationsByName.has('Sprint')) {
      playAnimation('Sprint', { loop: true, fadeDuration: 0.12 });
    } else if (speed > 0.15) {
      playAnimation(state.moveClip || 'Walk', { loop: true, fadeDuration: 0.12 });
    } else {
      playAnimation(state.idleClip || 'Idle_A', { loop: true, fadeDuration: 0.16 });
    }

    const stiffness = 28;
    const damping = 5.5;
    for (const key of ['pitch', 'roll', 'armL', 'armR']) {
      const accel = -stiffness * impulsePos[key] - damping * impulseVel[key];
      impulseVel[key] += accel * safeDt;
      impulsePos[key] += impulseVel[key] * safeDt;
    }

    if (rig.bones.spine || rig.bones.chest || rig.bones.spine_02) {
      const spineBone = rig.bones.spine || rig.bones.chest || rig.bones.spine_02;
      spineBone.rotation.x += impulsePos.pitch * 0.15 * safeDt;
      spineBone.rotation.z += impulsePos.roll * 0.15 * safeDt;
    }
    const leftArm = rig.bones.leftUpperArm || rig.bones.upperarm_l;
    const rightArm = rig.bones.rightUpperArm || rig.bones.upperarm_r;
    if (leftArm) leftArm.rotation.x += impulsePos.armL * 0.2 * safeDt;
    if (rightArm) rightArm.rotation.x += impulsePos.armR * 0.2 * safeDt;
  }

  function dispose() {
    rig.mixer.stopAllAction();
    for (const mat of clonedMaterials.values()) {
      mat.dispose();
    }
    // SkeletonUtils.clone shares immutable template geometries. Disposing
    // them here would invalidate every other avatar cloned from the cache.
  }

  applyAppearance(state);

  return {
    root: rig.avatarRoot,
    model: rig.model,
    bones: rig.bones,
    mixer: rig.mixer,
    animations: rig.animations,
    jumpClipName: resolvedJumpClip,
    playAnimation,
    playAttackAnimation,
    getAnimationNames: () => animationNames.slice(),
    findAttackAnimation: findWeaponAttack,
    setStaticPose,
    triggerJumpAnimation,
    applyAppearance,
    setStealthDimmed,
    triggerPreviewImpulse,
    setWorldTransform,
    update,
    dispose,
  };
}