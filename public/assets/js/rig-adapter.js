import * as THREE from 'three';
import { retargetClip } from 'three/addons/utils/SkeletonUtils.js';

/**
 * Builds a semantic map for an arbitrary humanoid GLB.
 * Bone names are hints, not requirements. Spatial and parent context are used
 * as a fallback; confidence is retained so callers can report uncertainty.
 */
const ROLE_RULES = {
  hips: [/^(hips?|pelvis|root|cog)$/],
  spine: [/^spine(1|01)?$/, /^spine0?2$/, /^abdomen$/],
  chest: [/^spine0?3$/, /^chest$/, /^upperchest$/],
  neck: [/^neck(0?1)?$/],
  head: [/^head$/],
  leftShoulder: [/^(left|l)shoulder$/, /^clavicle_l$/],
  rightShoulder: [/^(right|r)shoulder$/, /^clavicle_r$/],
  leftUpperArm: [/^(left|l)(upper)?arm$/, /^upperarm_l$/],
  rightUpperArm: [/^(right|r)(upper)?arm$/, /^upperarm_r$/],
  leftLowerArm: [/^(left|l)forearm$/, /^lowerarm_l$/, /^elbow_l$/],
  rightLowerArm: [/^(right|r)forearm$/, /^lowerarm_r$/, /^elbow_r$/],
  leftHand: [/^(left|l)hand$/],
  rightHand: [/^(right|r)hand$/],
  leftUpperLeg: [/^(left|l)(upleg|thigh)$/, /^thigh_l$/],
  rightUpperLeg: [/^(right|r)(upleg|thigh)$/, /^thigh_r$/],
  leftLowerLeg: [/^(left|l)(leg|calf|shin)$/, /^calf_l$/],
  rightLowerLeg: [/^(right|r)(leg|calf|shin)$/, /^calf_r$/],
  leftFoot: [/^(left|l)foot$/],
  rightFoot: [/^(right|r)foot$/],
  leftToes: [/^(left|l)toes?$/],
  rightToes: [/^(right|r)toes?$/],
};

const normalize = value => String(value || '').toLowerCase()
  .replace(/^mixamorig[:_]?/, '').replace(/^armature[|:_-]*/i, '')
  .replace(/[^a-z0-9]/g, '');

function sideOf(name) {
  const n = normalize(name);
  if (/^(left|l)(arm|hand|forearm|shoulder|clavicle|upleg|thigh|leg|calf|foot|toe)/.test(n) || /(\.l|_l|left)$/i.test(name)) return 'left';
  if (/^(right|r)(arm|hand|forearm|shoulder|clavicle|upleg|thigh|leg|calf|foot|toe)/.test(n) || /(\.r|_r|right)$/i.test(name)) return 'right';
  return null;
}

function roleFromName(name) {
  const n = normalize(name);
  for (const [role, patterns] of Object.entries(ROLE_RULES)) {
    if (patterns.some(pattern => pattern.test(n))) return role;
  }
  // Broad aliases commonly found in Blender, Mixamo, UE and DCC exports.
  const side = sideOf(name);
  if (side) {
    const stem = n.replace(/(left|right|_l|_r|l|r)$/i, '');
    if (/(upperarm|arm)$/.test(stem) || /^(left|right)(upper)?arm$/.test(n)) return side + 'UpperArm';
    if (/(forearm|lowerarm|elbow)$/.test(stem)) return side + 'LowerArm';
    if (/(hand|wrist)$/.test(stem)) return side + 'Hand';
    if (/(thigh|upleg|upperleg)$/.test(stem)) return side + 'UpperLeg';
    if (/(calf|shin|lowerleg|leg)$/.test(stem)) return side + 'LowerLeg';
    if (/foot$/.test(stem)) return side + 'Foot';
    if (/toe/.test(stem)) return side + 'Toes';
    if (/(shoulder|clavicle)$/.test(stem)) return side + 'Shoulder';
  }
  if (/pelvis|hips|hip/.test(n)) return 'hips';
  if (/spine|abdomen/.test(n)) return 'spine';
  if (/chest|thorax/.test(n)) return 'chest';
  if (/neck/.test(n)) return 'neck';
  if (/head/.test(n)) return 'head';
  return null;
}

function collectBones(root) {
  const list = [];
  root.traverse(object => {
    if (object.isBone) {
      object.getWorldPosition(new THREE.Vector3());
      list.push(object);
    }
  });
  return list;
}

function inferSpatialRoles(bones, mapped) {
  if (!bones.length) return;
  const positions = new Map();
  const p = new THREE.Vector3();
  for (const bone of bones) {
    bone.getWorldPosition(p);
    positions.set(bone, p.clone());
  }
  const minY = Math.min(...bones.map(b => positions.get(b).y));
  const maxY = Math.max(...bones.map(b => positions.get(b).y));
  const height = Math.max(0.001, maxY - minY);
  const centerX = bones.reduce((sum, b) => sum + positions.get(b).x, 0) / bones.length;
  const unmapped = bones.filter(b => !mapped[b.name]);
  const nearest = (role, predicate) => {
    if (mapped[role]) return;
    const candidates = unmapped.filter(predicate);
    if (!candidates.length) return;
    candidates.sort((a, b) => {
      const pa = positions.get(a), pb = positions.get(b);
      return Math.abs(pa.y - (minY + height * 0.5)) - Math.abs(pb.y - (minY + height * 0.5));
    });
    mapped[role] = candidates[0].name;
    mapped._confidence[role] = 0.28;
    unmapped.splice(unmapped.indexOf(candidates[0]), 1);
  };
  // Spatial fallback is deliberately conservative: it only fills central
  // trunk landmarks. Limb inference without semantic/side evidence is unsafe.
  nearest('head', b => positions.get(b).y > minY + height * 0.78);
  nearest('hips', b => positions.get(b).y > minY + height * 0.35 && positions.get(b).y < minY + height * 0.62);
  nearest('chest', b => positions.get(b).y > minY + height * 0.58 && positions.get(b).y < minY + height * 0.82);
}

export function analyzeHumanoidRig(root) {
  root.updateMatrixWorld(true);
  const bones = collectBones(root);
  const mapping = { _confidence: {} };
  for (const bone of bones) {
    const role = roleFromName(bone.name);
    if (role && !mapping[role]) {
      mapping[role] = bone.name;
      mapping._confidence[role] = 0.92;
    }
  }
  inferSpatialRoles(bones, mapping);
  const required = ['hips', 'head', 'leftUpperArm', 'rightUpperArm', 'leftUpperLeg', 'rightUpperLeg'];
  const mappedRequired = required.filter(role => mapping[role]);
  const score = mappedRequired.length / required.length;
  const skinnedMeshes = [];
  root.traverse(object => { if (object.isSkinnedMesh) skinnedMeshes.push(object); });
  return {
    mapping,
    boneCount: bones.length,
    skinnedMeshCount: skinnedMeshes.length,
    requiredRoles: required,
    missingRequiredRoles: required.filter(role => !mapping[role]),
    confidence: Number(score.toFixed(2)),
    usableHumanoid: bones.length >= 8 && skinnedMeshes.length > 0 && score >= 0.67,
  };
}

/**
 * Retarget source gameplay clips onto a target GLB with Three.js' skeleton
 * retargeter. This is per-model runtime data; the source GLB is never imposed
 * as the target skeleton. Unmapped target bones retain their authored pose.
 */
export function createHumanoidRetargetProfile(sourceRoot, targetRoot, sourceClips = []) {
  const source = analyzeHumanoidRig(sourceRoot);
  const target = analyzeHumanoidRig(targetRoot);
  const sourceMeshes = [];
  const targetMeshes = [];
  sourceRoot.traverse(object => { if (object.isSkinnedMesh && object.skeleton) sourceMeshes.push(object); });
  targetRoot.traverse(object => { if (object.isSkinnedMesh && object.skeleton) targetMeshes.push(object); });
  const sourceMesh = sourceMeshes[0] || null;
  const targetMesh = targetMeshes[0] || null;
  const sourceByRole = Object.fromEntries(Object.entries(source.mapping).filter(([key]) => key !== '_confidence').map(([key, value]) => [key, value]));
  const targetByRole = Object.fromEntries(Object.entries(target.mapping).filter(([key]) => key !== '_confidence').map(([key, value]) => [key, value]));
  // SkeletonUtils walks target bones and looks up their source counterparts.
  // Its names map is therefore targetBoneName -> sourceBoneName.
  const names = {};
  for (const [role, targetName] of Object.entries(targetByRole)) {
    if (sourceByRole[role]) names[targetName] = sourceByRole[role];
  }
  const clips = [];
  const failures = [];
  if (!sourceMesh) failures.push({ clip: '*', reason: 'Canonical SwarmLord source GLB has no SkinnedMesh skeleton.' });
  if (!targetMesh) failures.push({ clip: '*', reason: 'Imported GLB has no SkinnedMesh skeleton to receive animations.' });
  if (sourceMesh && targetMesh && target.usableHumanoid) {
    // Keep animation bindings rooted at the complete source GLTF scene (the
    // animated bones are often siblings of the SkinnedMesh), while exposing
    // the source skin to SkeletonUtils for anatomical correspondence.
    const priorSourceSkeleton = sourceRoot.skeleton;
    sourceRoot.skeleton = sourceMesh.skeleton;
    sourceRoot.updateMatrixWorld(true);
    for (const clip of sourceClips) {
      try {
        if (!clip.tracks?.length || !(clip.duration > 0)) { failures.push({ clip: clip.name, reason: 'Animation clip has no usable timed tracks.' }); continue; }
        const converted = retargetClip(targetMesh, sourceRoot, clip, {
          names, hip: sourceByRole.hips || 'Hips', scale: 1,
          preserveBoneMatrix: true, preserveBonePositions: true,
        });
        if (converted && converted.tracks?.length) {
          converted.name = clip.name;
          // Convert SkinnedMesh-relative bone bindings into named-node tracks
          // because the gameplay mixer is rooted at the imported scene Group.
          for (const track of converted.tracks) track.name = track.name.replace(/^\.bones\[([^\]]+)\](\..+)$/, '$1$2');
          clips.push(converted);
        } else failures.push({ clip: clip.name, reason: 'No compatible animation tracks were generated.' });
      } catch (error) { failures.push({ clip: clip.name, reason: error.message }); }
    }
    targetMesh.skeleton.pose();
    targetRoot.updateMatrixWorld(true);
    if (priorSourceSkeleton === undefined) delete sourceRoot.skeleton;
    else sourceRoot.skeleton = priorSourceSkeleton;
  }
  return { source, target, roleMap: names, clips, failures, status: !target.usableHumanoid || !targetMesh ? 'FAIL' : (target.missingRequiredRoles.length || failures.length ? 'WARN' : 'PASS') };
}
