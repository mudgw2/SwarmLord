// File: public/assets/js/world/rally-camera.js
import * as THREE from 'three';

const JUMP_VELOCITY = 7.8;
const GRAVITY = 21.0;

export function createRallyAndCamera({
  scene,
  camera,
  canvas,
  groundMeshes,
  terrain,
  playerGroup,
  rallyResetBtn,
  onRallyChange,
  onJumpStart = null,
  onFurnitureInteraction = null,
  onFurnitureWake = null,
  collisionWorld = null,
  enableInput = true,
}) {
  const rallyMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.72, 24),
    new THREE.MeshBasicMaterial({
      color: 0x34d399,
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

  let verticalOffsetY = 0;
  let jumpVelY = 0;
  let isGrounded = true;

  function setRallyAt(x, z) {
    const gy = terrain.getGroundHeight(x, z);
    rallyPoint.set(x, gy, z);
    hasExplicitRally = true;
    rallyMarker.position.set(x, gy + 0.04, z);
    rallyMarker.visible = true;
    if (typeof onRallyChange === 'function') {
      onRallyChange(`Rally (${x.toFixed(1)}, ${z.toFixed(1)})`);
    }
  }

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

  const keys = new Set();
  let isCrouching = false;
  let furnitureLocked = false;

  function triggerJump() {
    if (!isGrounded) return false;
    isGrounded = false;
    jumpVelY = JUMP_VELOCITY;
    if (typeof onJumpStart === 'function') {
      onJumpStart();
    }
    return true;
  }

  function onKeyDown(e) {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
      e.preventDefault();
      if (!e.repeat) isCrouching = !isCrouching;
      return;
    }
    if (e.code === 'KeyE') {
      e.preventDefault();
      if (furnitureLocked) return;
      const interaction = collisionWorld?.interact?.(playerGroup.position.x, playerGroup.position.z);
      if (interaction && typeof interaction === 'object' && typeof onFurnitureInteraction === 'function') {
        const accepted = onFurnitureInteraction(interaction);
        if (accepted !== false) furnitureLocked = true;
      }
      return;
    }
    if (furnitureLocked && /^(KeyW|KeyA|KeyS|KeyD|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Space)$/.test(e.code)) {
      furnitureLocked = false;
      if (typeof onFurnitureWake === 'function') onFurnitureWake();
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) {
        triggerJump();
      }
      return;
    }
    keys.add(e.code);
  }

  function onKeyUp(e) {
    keys.delete(e.code);
  }

  if (enableInput) {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
  }

  let isDragging = false;
  let dragMoved = false;
  let prevX = 0;
  let prevY = 0;
  let camYaw = 0.65;
  let camPitch = 0.58;
  let camDist = 11.5;

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const cameraBlockRay = new THREE.Raycaster();
  const cameraRayDirection = new THREE.Vector3();
  let smoothedCameraDistance = camDist;

  // A normal left-click on the ground is the original swarm movement command.
  // Mouse 1 pressed while Mouse 2 is already held remains the combat attack input.
  // Track rally clicks separately from right-button camera dragging so the two
  // controls cannot cancel or reinterpret one another.
  let rallyClick = null;

  function onMouseDown(e) {
    if (e.button === 0) {
      rallyClick = {
        x: e.clientX,
        y: e.clientY,
        moved: false,
        eligible: (e.buttons & 2) === 0,
      };
      return;
    }
    if (e.button !== 2) return;
    isDragging = true;
    dragMoved = false;
    prevX = e.clientX;
    prevY = e.clientY;
  }

  function onMouseMove(e) {
    if (rallyClick && Math.hypot(e.clientX - rallyClick.x, e.clientY - rallyClick.y) > 5) {
      rallyClick.moved = true;
    }
    if (!isDragging || (e.buttons & 2) === 0) return;
    const dx = e.clientX - prevX;
    const dy = e.clientY - prevY;
    if (Math.abs(dx) + Math.abs(dy) > 4) dragMoved = true;
    prevX = e.clientX;
    prevY = e.clientY;
    camYaw -= dx * 0.0065;
    camPitch = Math.max(0.18, Math.min(1.25, camPitch + dy * 0.0055));
  }

  function onMouseUp(e) {
    if (e.button === 2 && isDragging) {
      isDragging = false;
      return;
    }
    if (e.button !== 0 || !rallyClick) return;
    const click = rallyClick;
    rallyClick = null;
    if (!click.eligible || click.moved || !canvas ||
        !Array.isArray(groundMeshes) || groundMeshes.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(groundMeshes, false);
    if (hits.length > 0) setRallyAt(hits[0].point.x, hits[0].point.z);
  }

  function onWheel(e) {
    e.preventDefault();
    // Allow close shoulder/body framing; this also leaves room for a later
    // first-person threshold without changing the camera control model.
    camDist = Math.max(0.65, Math.min(34, camDist + e.deltaY * 0.01));
  }

  if (canvas && enableInput) {
    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
  }

  const moveDir = new THREE.Vector3();
  const forwardVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const desiredCamPos = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();

  return {
    hasExplicitRally: () => hasExplicitRally,
    getTargetPosition: () => (hasExplicitRally ? rallyPoint : playerGroup.position),
    isGrounded: () => isGrounded,
    getVerticalOffsetY: () => verticalOffsetY,
    triggerJump,
    resetRally,
    stepPlayerAndCamera(dt) {
      const safeDt = Math.min(dt, 0.05);
      moveDir.set(0, 0, 0);
      if (keys.has('KeyW') || keys.has('ArrowUp')) moveDir.z -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) moveDir.z += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) moveDir.x -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) moveDir.x += 1;

      let speed = 0;
      let nextX = playerGroup.position.x;
      let nextZ = playerGroup.position.z;

      if (moveDir.lengthSq() > 0 && !furnitureLocked) {
        moveDir.normalize();
        forwardVec.set(-Math.sin(camYaw), 0, -Math.cos(camYaw)).normalize();
        rightVec.crossVectors(forwardVec, upVec).normalize();

        const worldMoveX = forwardVec.x * (-moveDir.z) + rightVec.x * moveDir.x;
        const worldMoveZ = forwardVec.z * (-moveDir.z) + rightVec.z * moveDir.x;
        const moveLen = Math.hypot(worldMoveX, worldMoveZ) || 1;
        const nx = worldMoveX / moveLen;
        const nz = worldMoveZ / moveLen;

        speed = isCrouching ? 3.0 : (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 13.5 : 8.5);
        const desiredX = nextX + nx * speed * safeDt;
        const desiredZ = nextZ + nz * speed * safeDt;
        if (collisionWorld?.resolvePosition) {
          const resolved = collisionWorld.resolvePosition(nextX, nextZ, desiredX, desiredZ, 0.42);
          nextX = resolved.x; nextZ = resolved.z;
        } else {
          nextX = desiredX; nextZ = desiredZ;
        }
        playerGroup.rotation.y = Math.atan2(nx, nz);
      }

      if (!furnitureLocked && !isGrounded) {
        jumpVelY -= GRAVITY * safeDt;
        verticalOffsetY += jumpVelY * safeDt;
        if (verticalOffsetY <= 0) {
          verticalOffsetY = 0;
          jumpVelY = 0;
          isGrounded = true;
        }
      }

      const terrainY = terrain.getGroundHeight(nextX, nextZ);
      // Use the physical stair tread elevations while inside an entry stair
      // corridor; elsewhere movement follows the terrain surface normally.
      const groundY = collisionWorld?.getStairHeight?.(nextX, nextZ, terrainY, 0.42) ?? terrainY;
      if (!furnitureLocked) playerGroup.position.set(nextX, groundY + verticalOffsetY, nextZ);

      const insideStructure = Boolean(collisionWorld?.isInsideStructure?.(playerGroup.position.x, playerGroup.position.z));
      const targetCameraDistance = insideStructure ? Math.min(camDist, 3.6) : camDist;
      smoothedCameraDistance += (targetCameraDistance - smoothedCameraDistance) * Math.min(1, safeDt * (insideStructure ? 9 : 4));
      const effectiveCamDist = smoothedCameraDistance;
      const horizDist = Math.cos(camPitch) * effectiveCamDist;
      desiredCamPos.set(
        playerGroup.position.x + Math.sin(camYaw) * horizDist,
        playerGroup.position.y + Math.sin(camPitch) * effectiveCamDist + 1.2,
        playerGroup.position.z + Math.cos(camYaw) * horizDist
      );

      // Keep the camera on the player side of solid building walls/doors.
      // The obstruction query only tests structural meshes, not scenery.
      lookTarget.set(playerGroup.position.x, playerGroup.position.y + 1.2, playerGroup.position.z);
      const cameraOffset = desiredCamPos.clone().sub(lookTarget);
      const cameraRayLength = cameraOffset.length();
      if (cameraRayLength > 0.001 && collisionWorld?.getCameraObstruction) {
        cameraRayDirection.copy(cameraOffset).normalize();
        const obstructionDistance = collisionWorld.getCameraObstruction(lookTarget, cameraRayDirection, cameraRayLength);
        if (Number.isFinite(obstructionDistance)) {
          const safeDistance = Math.max(0.65, obstructionDistance - 0.28);
          desiredCamPos.copy(lookTarget).addScaledVector(cameraRayDirection, Math.min(cameraRayLength, safeDistance));
        }
      }

      const minCamGround = terrain.getGroundHeight(desiredCamPos.x, desiredCamPos.z) + 0.85;
      if (desiredCamPos.y < minCamGround) {
        desiredCamPos.y = minCamGround;
      }

      camera.position.lerp(desiredCamPos, Math.min(1, safeDt * 12));
      camera.lookAt(lookTarget);

      return {
        speed: furnitureLocked ? 0 : speed,
        isFurnitureInteracting: furnitureLocked,
        isGrounded,
        isJumping: !isGrounded,
        isCrouching,
        verticalOffsetY,
      };
    },
    dispose() {
      if (rallyResetBtn) {
        rallyResetBtn.removeEventListener('click', resetRally);
      }
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (canvas) {
        canvas.removeEventListener('mousedown', onMouseDown);
        canvas.removeEventListener('wheel', onWheel);
      }
      if (rallyMarker.parent) {
        rallyMarker.parent.remove(rallyMarker);
      }
      rallyMarker.geometry?.dispose?.();
      rallyMarker.material?.dispose?.();
    },
  };
}