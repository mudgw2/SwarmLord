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
  const ys = bones.map(b => positions.get(b).y).sort((a, b) => a - b);
  const minY = ys[0], maxY = ys[ys.length - 1];
  const height = Math.max(0.001, maxY - minY);
  const centerX = mapped.hips ? positions.get(bones.find(b => b.name === mapped.hips))?.x
    : bones.reduce((sum, bone) => sum + positions.get(bone).x, 0) / bones.length;
  const set = (role, bone, confidence = 0.24) => {
    if (!mapped[role] && bone) {
      mapped[role] = bone.name;
      mapped._confidence[role] = confidence;
    }
  };
  const unused = () => bones.filter(bone => !Object.entries(mapped).some(([role, name]) => role !== '_confidence' && name === bone.name));
  const nearY = (bone, low, high) => {
    const y = (positions.get(bone).y - minY) / height;
    return y >= low && y <= high;
  };
  const lateral = bone => Math.abs(positions.get(bone).x - centerX);

  // First infer the central chain from vertical placement. The topmost
  // central joint is a head candidate; pelvis/hips sit around the lower torso.
  if (!mapped.head) {
    const headCandidates = unused().filter(b => nearY(b, 0.78, 1.01));
    headCandidates.sort((a, b) => positions.get(b).y - positions.get(a).y);
    set('head', headCandidates[0], 0.3);
  }
  if (!mapped.hips) {
    const candidates = unused().filter(b => nearY(b, 0.34, 0.62) && lateral(b) < height * 0.13);
    candidates.sort((a, b) => Math.abs((positions.get(a).y - minY) / height - 0.48) - Math.abs((positions.get(b).y - minY) / height - 0.48));
    set('hips', candidates[0], 0.26);
  }
  if (!mapped.chest) {
    const candidates = unused().filter(b => nearY(b, 0.58, 0.84) && lateral(b) < height * 0.11);
    candidates.sort((a, b) => positions.get(b).y - positions.get(a).y);
    set('chest', candidates[0], 0.24);
  }
  if (!mapped.spine) {
    const candidates = unused().filter(b => nearY(b, 0.48, 0.72) && lateral(b) < height * 0.09);
    candidates.sort((a, b) => positions.get(b).y - positions.get(a).y);
    set('spine', candidates[0], 0.2);
  }
  if (!mapped.neck) {
    const candidates = unused().filter(b => nearY(b, 0.76, 0.9) && lateral(b) < height * 0.1);
    candidates.sort((a, b) => positions.get(b).y - positions.get(a).y);
    set('neck', candidates[0], 0.18);
  }

  // Unknown bone names: infer paired limbs from bilateral position and
  // vertical bands. This is intentionally low confidence; unusual axis
  // conventions or asymmetrical rigs should be flagged for preview review.
  for (const side of ['left', 'right']) {
    const sign = side === 'left' ? -1 : 1;
    const sideBones = () => unused().filter(b => (positions.get(b).x - centerX) * sign > height * 0.025);
    const armCandidates = sideBones().filter(b => nearY(b, 0.52, 0.9) && lateral(b) > height * 0.06);
    armCandidates.sort((a, b) => lateral(a) - lateral(b));
    set(side + 'UpperArm', armCandidates[0], 0.2);
    const armRemainder = armCandidates.filter(b => b.name !== mapped[side + 'UpperArm']);
    armRemainder.sort((a, b) => lateral(b) - lateral(a));
    set(side + 'LowerArm', armRemainder[0], 0.16);
    set(side + 'Hand', armRemainder[1], 0.12);

    const legCandidates = sideBones().filter(b => nearY(b, 0.03, 0.53) && lateral(b) > height * 0.025);
    legCandidates.sort((a, b) => positions.get(b).y - positions.get(a).y);
    set(side + 'UpperLeg', legCandidates[0], 0.2);
    const lowerCandidates = legCandidates.filter(b => b.name !== mapped[side + 'UpperLeg']);
    lowerCandidates.sort((a, b) => positions.get(a).y - positions.get(b).y);
    set(side + 'LowerLeg', lowerCandidates[0], 0.16);
    set(side + 'Foot', lowerCandidates[lowerCandidates.length - 1], 0.12);
  }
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
  const coverage = mappedRequired.length / required.length;
  const confidence = mappedRequired.length
    ? mappedRequired.reduce((sum, role) => sum + Number(mapping._confidence[role] || 0), 0) / required.length
    : 0;
  const skinnedMeshes = [];
  root.traverse(object => { if (object.isSkinnedMesh) skinnedMeshes.push(object); });
  return {
    mapping,
    boneCount: bones.length,
    skinnedMeshCount: skinnedMeshes.length,
    requiredRoles: required,
    missingRequiredRoles: required.filter(role => !mapping[role]),
    confidence: Number(confidence.toFixed(2)),
    coverage: Number(coverage.toFixed(2)),
    usableHumanoid: bones.length >= 8 && skinnedMeshes.length > 0 && coverage >= 0.67,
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
    const sourceBounds = new THREE.Box3().setFromObject(sourceRoot);
    const targetBounds = new THREE.Box3().setFromObject(targetRoot);
    const sourceHeight = Math.max(0.001, sourceBounds.getSize(new THREE.Vector3()).y);
    const targetHeight = Math.max(0.001, targetBounds.getSize(new THREE.Vector3()).y);
    const proportionScale = targetHeight / sourceHeight;
    for (const clip of sourceClips) {
      try {
        if (!clip.tracks?.length || !(clip.duration > 0)) { failures.push({ clip: clip.name, reason: 'Animation clip has no usable timed tracks.' }); continue; }
        const converted = retargetClip(targetMesh, sourceRoot, clip, {
          names, hip: sourceByRole.hips || 'Hips', scale: proportionScale,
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
