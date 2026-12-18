// Shared weapon-to-hand attachment helpers for gameplay and inventory previews.
import * as THREE from 'three';

const ZERO = Object.freeze([0, 0, 0]);

function vector3(value, fallback = ZERO) {
  const source = Array.isArray(value) && value.length >= 3 ? value : fallback;
  return new THREE.Vector3(
    Number(source[0]) || 0,
    Number(source[1]) || 0,
    Number(source[2]) || 0
  );
}

function euler(value, fallback = ZERO) {
  const v = vector3(value, fallback);
  return new THREE.Euler(v.x, v.y, v.z, 'XYZ');
}

/**
 * Attach a weapon whose grip point is expressed in the weapon model's local
 * coordinates. The grip point is placed at the hand socket, not the model
 * origin or bounding-box centre.
 *
 * Catalog metadata:
 *   grip_point: [x,y,z]   point inside the handle where the palm should sit
 *   grip_rotation: [x,y,z] weapon correction relative to the hand socket
 *   hand_offset: [x,y,z]  optional socket offset in hand-bone coordinates
 *   hand_rotation: [x,y,z] optional socket rotation in hand-bone coordinates
 */
export function attachWeaponAtGrip(handBone, weaponNode, options = {}) {
  if (!handBone || !weaponNode) return null;

  const {
    gripPoint = ZERO,
    gripRotation = ZERO,
    handOffset = ZERO,
    handRotation = ZERO,
  } = options;

  const socket = new THREE.Group();
  socket.name = 'swarmlord_weapon_grip_socket';
  socket.position.copy(vector3(handOffset));
  socket.rotation.copy(euler(handRotation));
  handBone.add(socket);

  // Preserve the catalog-authored pivot offset (for example iron_sword's
  // pos field). The previous implementation zeroed this value, silently
  // discarding item-specific fitting data on every weapon attachment.
  const authoredOffset = weaponNode.position.clone();
  // Keep the weapon's catalog-authored orientation (rot) and apply the grip
  // correction on top. Replacing rotation here erased the catalog rotation,
  // which left the sword aligned with its unheld model axis.
  const authoredRotation = weaponNode.quaternion.clone();
  const gripCorrection = new THREE.Quaternion().setFromEuler(euler(gripRotation));
  weaponNode.quaternion.copy(authoredRotation).multiply(gripCorrection);
  weaponNode.updateMatrix();
  const localGrip = vector3(gripPoint)
    .multiply(weaponNode.scale)
    .applyEuler(weaponNode.rotation);
  weaponNode.position.copy(authoredOffset).sub(localGrip);

  socket.add(weaponNode);
  socket.updateMatrixWorld(true);
  return socket;
}
