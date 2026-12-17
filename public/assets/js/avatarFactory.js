import * as THREE from 'three';
import { loadHumanoidTemplate, buildNormalizedRig } from './rigNormalizer.js';

const DEFAULT_APPEARANCE = {
  archetype: 'Swarmlord',
  scale: 1.0,
  tintHex: null,       // Primary coat/tint hex (e.g. char.coat_hex)
  accentHex: null,     // Secondary accent hex (e.g. char.accent_hex)
  morality: 0,         // Negative = dark/corrupt tint, positive = bright/sanctified tint
  idleClip: 'Idle_A',
  moveClip: 'Walk',
};

function resolveTintColor(appearance) {
  if (appearance.tintHex) {
    try {
      return new THREE.Color(appearance.tintHex);
    } catch {
      return new THREE.Color(0xffffff);
    }
  }

  const targetTint = new THREE.Color(0xffffff);
  if (typeof appearance.morality === 'number' && appearance.morality !== 0) {
    const clamped = Math.max(-100, Math.min(100, appearance.morality)) / 100;
    if (clamped < 0) {
      targetTint.lerp(new THREE.Color(0xb982ff), Math.min(0.45, Math.abs(clamped) * 0.45));
    } else {
      targetTint.lerp(new THREE.Color(0xffe49e), Math.min(0.35, clamped * 0.35));
    }
  }
  return targetTint;
}

/**
 * Creates a modular Avatar controller that works identically in a roster/ragdoll
 * preview scene, character editor, and in the main 3D world.
 */
export async function createAvatarInstance(options = {}) {
  const gltf = await loadHumanoidTemplate(options.glbUrl || './core-humanoid.glb');
  const rig = buildNormalizedRig(gltf, {
    castShadow: options.castShadow ?? true,
    receiveShadow: options.receiveShadow ?? true,
  });

  // Clone material(s) per avatar instance when tinting so one character's look
  // never mutates another character's shared material.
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
  let state = { ...DEFAULT_APPEARANCE, ...options };

  // Lightweight spring/impulse overlay for character-select preview reactions
  // without breaking skeletal animation playback.
  const impulseVel = { pitch: 0, roll: 0, armL: 0, armR: 0 };
  const impulsePos = { pitch: 0, roll: 0, armL: 0, armR: 0 };

  function playAnimation(clipName, { loop = true, fadeDuration = 0.2 } = {}) {
    if (!clipName || clipName === currentClipName) return currentAction;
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

  function applyAppearance(nextAppearance = {}) {
    state = { ...state, ...nextAppearance };

    const uniformScale = Number(state.scale) || 1.0;
    rig.avatarRoot.scale.setScalar(uniformScale);

    const targetTint = resolveTintColor(state);

    for (const mat of clonedMaterials.values()) {
      if (mat.color) {
        mat.color.copy(targetTint);
      }
      mat.needsUpdate = true;
    }

    playAnimation(state.idleClip || 'Idle_A', { loop: true, fadeDuration: 0.15 });
  }

  function getAppearance() {
    return { ...state };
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

  function update(dt, { speed = 0, isGrounded = true } = {}) {
    const safeDt = Math.min(dt, 0.05);
    rig.mixer.update(safeDt);

    // Choose locomotion/idle clip automatically if speed is passed
    if (!isGrounded) {
      playAnimation('Jump_air', { loop: true, fadeDuration: 0.12 });
    } else if (speed > 4.5 && rig.animationsByName.has('Sprint')) {
      playAnimation('Sprint', { loop: true, fadeDuration: 0.15 });
    } else if (speed > 0.15) {
      playAnimation(state.moveClip || 'Walk', { loop: true, fadeDuration: 0.15 });
    } else {
      playAnimation(state.idleClip || 'Idle_A', { loop: true, fadeDuration: 0.2 });
    }

    // Damped spring settle for preview ragdoll/selection impulses
    const stiffness = 28;
    const damping = 5.5;
    for (const key of ['pitch', 'roll', 'armL', 'armR']) {
      const accel = -stiffness * impulsePos[key] - damping * impulseVel[key];
      impulseVel[key] += accel * safeDt;
      impulsePos[key] += impulseVel[key] * safeDt;
    }

    if (rig.bones.spine_02) {
      rig.bones.spine_02.rotation.x += impulsePos.pitch * 0.15 * safeDt;
      rig.bones.spine_02.rotation.z += impulsePos.roll * 0.15 * safeDt;
    }
    if (rig.bones.upperarm_l) {
      rig.bones.upperarm_l.rotation.x += impulsePos.armL * 0.2 * safeDt;
    }
    if (rig.bones.upperarm_r) {
      rig.bones.upperarm_r.rotation.x += impulsePos.armR * 0.2 * safeDt;
    }
  }

  function dispose() {
    rig.mixer.stopAllAction();
    for (const mat of clonedMaterials.values()) {
      mat.dispose();
    }
    rig.meshes.forEach((m) => {
      if (m.geometry) m.geometry.dispose();
    });
  }

  applyAppearance(state);

  return {
    root: rig.avatarRoot,
    model: rig.model,
    bones: rig.bones,
    mixer: rig.mixer,
    animations: rig.animations,
    playAnimation,
    applyAppearance,
    getAppearance,
    triggerPreviewImpulse,
    setWorldTransform,
    update,
    dispose,
  };
}