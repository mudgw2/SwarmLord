import * as THREE from 'three';


export function createWorldCombatant(root, { eyeHeight = 2.1, maxHp = 40, forward = 'z' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const eye = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false }));
  eye.position.set(0, eyeHeight, 0);
  eye.scale.set(0.58, 0.29, 1);
  eye.renderOrder = 30;
  eye.visible = false;
  root.add(eye);
  const raycaster = new THREE.Raycaster();
  const origin = new THREE.Vector3(), target = new THREE.Vector3(), direction = new THREE.Vector3();
  const forwardVector = new THREE.Vector3();
  let exposure = 0, hp = maxHp, lastDraw = -999, flash = 0;
  const damageMaterials = [];
  root.traverse(o => {
    if (!o.isMesh || !o.material) return;
    for (const material of (Array.isArray(o.material) ? o.material : [o.material])) {
      if (material && material.emissive) damageMaterials.push({ material, color: material.emissive.clone(), intensity: material.emissiveIntensity });
    }
  });
  function draw(degrees) {
    ctx.clearRect(0, 0, 256, 128);
    const opening = THREE.MathUtils.clamp(degrees / 180, 0, 1);
    const aperture = 4 + opening * 43;
    ctx.beginPath(); ctx.moveTo(31, 62);
    ctx.quadraticCurveTo(128, 62 - aperture, 225, 62);
    ctx.quadraticCurveTo(128, 62 + aperture, 31, 62);
    ctx.closePath(); ctx.fillStyle = '#e5edf5'; ctx.fill();
    ctx.strokeStyle = degrees >= 120 ? '#ef4444' : degrees >= 55 ? '#f59e0b' : '#34d399';
    ctx.lineWidth = 6; ctx.stroke();
    if (opening > 0.08) {
      ctx.beginPath(); ctx.arc(128, 62, 8 + opening * 9, 0, Math.PI * 2);
      ctx.fillStyle = '#111827'; ctx.fill();
    }
    texture.needsUpdate = true; lastDraw = degrees;
  }
  return {
    root,
    get position() { return root.position; },
    get hp() { return hp; },
    get maxHp() { return maxHp; },
    updateAwareness({ playerPosition, crouching = false, speed = 0, occluders = [], dt = 0.12 } = {}) {
      if (!crouching || !playerPosition) {
        exposure = 0; eye.visible = false;
        return { degrees: 0, visible: false, distance: Infinity };
      }
      root.updateMatrixWorld(true);
      origin.setFromMatrixPosition(root.matrixWorld).add(new THREE.Vector3(0, eyeHeight * 0.72, 0));
      target.copy(playerPosition).add(new THREE.Vector3(0, 0.82, 0));
      direction.subVectors(target, origin);
      const distance = direction.length();
      if (distance > 0.0001) direction.multiplyScalar(1 / distance);
      forwardVector.set(forward === 'x' ? 1 : 0, 0, forward === '-z' ? -1 : forward === 'x' ? 0 : 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
      const facing = THREE.MathUtils.clamp((forwardVector.dot(direction) + 0.18) / 0.72, 0, 1);
      let visible = false;
      if (distance < 32 && facing > 0) {
        raycaster.set(origin, direction); raycaster.near = 0.05; raycaster.far = Math.max(0.05, distance - 0.25);
        visible = !occluders.length || raycaster.intersectObjects(occluders, false).length === 0;
      }
      const range = THREE.MathUtils.clamp(1 - Math.max(0, distance - 3) / 27, 0, 1);
      const movement = 1 + Math.min(0.45, Math.max(0, speed) / 18);
      const step = Math.max(0, Math.min(0.5, Number(dt) || 0));
      exposure = visible ? Math.min(180, exposure + 42 * range * movement * facing * step) : Math.max(0, exposure - 72 * step);
      if (Math.abs(exposure - lastDraw) >= 2 || lastDraw < 0) draw(exposure);
      eye.visible = distance < 34 && exposure > 1.5;
      return { degrees: exposure, visible, distance };
    },
    receiveHit(damage = 10) {
      const dealt = Math.max(1, Number(damage) || 1);
      hp = Math.max(0, hp - dealt); flash = 0.18;
      // Villager GLBs load asynchronously after their combatant is created.
      // Refresh material references at hit time so late-loaded models also flash.
      root.traverse(o => {
        if (!o.isMesh || !o.material) return;
        for (const material of (Array.isArray(o.material) ? o.material : [o.material])) {
          if (!material?.emissive || damageMaterials.some(item => item.material === material)) continue;
          damageMaterials.push({ material, color: material.emissive.clone(), intensity: material.emissiveIntensity });
        }
      });
      for (const item of damageMaterials) { item.material.emissive.setHex(0x9f1717); item.material.emissiveIntensity = 1.4; }
      return { damage: dealt, hp, maxHp, defeated: hp <= 0 };
    },
    update(dt) {
      if (flash <= 0) return;
      flash = Math.max(0, flash - dt);
      if (!flash) for (const item of damageMaterials) {
        item.material.emissive.copy(item.color); item.material.emissiveIntensity = item.intensity;
      }
    },
    dispose() { root.remove(eye); texture.dispose(); eye.material.dispose(); }
  };
}

export function createTrainingDummy(scene, terrain, x, z) {
  const root = new THREE.Group();
  root.name = 'SwarmlordTrainingDummy';
  root.position.set(x, terrain.getGroundHeight(x, z), z);

  const wood = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.86 });
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x4b3020, roughness: 0.9 });
  const targetMat = new THREE.MeshStandardMaterial({
    color: 0xdc4545, roughness: 0.58, metalness: 0.05,
    emissive: 0x250404, emissiveIntensity: 0.35,
  });
  const trim = new THREE.MeshStandardMaterial({ color: 0xd6a85b, roughness: 0.55, metalness: 0.35 });

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 2.35, 8), darkWood);
  post.position.y = 1.17;
  post.castShadow = true;
  root.add(post);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.43, 0.62, 4, 8), wood);
  torso.position.y = 1.48;
  torso.castShadow = true;
  root.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), wood);
  head.position.y = 2.22;
  head.castShadow = true;
  root.add(head);

  const target = new THREE.Mesh(new THREE.CircleGeometry(0.24, 24), targetMat);
  target.position.set(0, 1.52, 0.405);
  target.rotation.y = Math.PI;
  root.add(target);

  const armGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.9, 8);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(armGeo, darkWood);
    arm.position.set(side * 0.52, 1.55, 0);
    arm.rotation.z = side * -0.48;
    arm.castShadow = true;
    root.add(arm);
  }

  const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.65, 8), trim);
  crossbar.position.y = 2.02;
  crossbar.rotation.z = Math.PI / 2;
  root.add(crossbar);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.68, 0.18, 12), darkWood);
  base.position.y = 0.09;
  base.castShadow = true;
  root.add(base);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.72, 0.86, 32),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.025;
  root.add(ring);

  const barBack = new THREE.Mesh(
    new THREE.PlaneGeometry(1.25, 0.12),
    new THREE.MeshBasicMaterial({ color: 0x1f2937, side: THREE.DoubleSide })
  );
  barBack.position.set(0, 2.72, 0);
  root.add(barBack);
  const barFill = new THREE.Mesh(
    new THREE.PlaneGeometry(1.2, 0.075),
    new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide })
  );
  barFill.position.set(0, 2.72, 0.012);
  root.add(barFill);

  scene.add(root);

  // Billboard eye aperture communicates exposure visually without a backing panel or text.
  const eyeCanvas = document.createElement('canvas');
  eyeCanvas.width = 256;
  eyeCanvas.height = 128;
  const eyeContext = eyeCanvas.getContext('2d');
  const eyeTexture = new THREE.CanvasTexture(eyeCanvas);
  eyeTexture.colorSpace = THREE.SRGBColorSpace;
  const eyeSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: eyeTexture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  }));
  eyeSprite.position.set(0, 3.25, 0);
  eyeSprite.scale.set(0.775, 0.39, 1);
  eyeSprite.renderOrder = 30;
  root.add(eyeSprite);

  const awarenessRaycaster = new THREE.Raycaster();
  const awarenessOrigin = new THREE.Vector3();
  const awarenessTarget = new THREE.Vector3();
  const awarenessDirection = new THREE.Vector3();
  const targetForward = new THREE.Vector3(0, 0, -1);
  let exposureDegrees = 0;
  let hasLineOfSight = false;
  let lastEyeDegrees = -999;

  function drawExposureEye(degrees) {
    const opening = THREE.MathUtils.clamp(degrees / 180, 0, 1);
    const ctx = eyeContext;
    ctx.clearRect(0, 0, eyeCanvas.width, eyeCanvas.height);
    const aperture = 4 + opening * 43;
    ctx.beginPath();
    ctx.moveTo(31, 62);
    ctx.quadraticCurveTo(128, 62 - aperture, 225, 62);
    ctx.quadraticCurveTo(128, 62 + aperture, 31, 62);
    ctx.closePath();
    ctx.fillStyle = opening > 0.06 ? '#e5edf5' : '#64748b';
    ctx.fill();
    ctx.strokeStyle = degrees >= 120 ? '#ef4444' : degrees >= 55 ? '#f59e0b' : '#34d399';
    ctx.lineWidth = 6;
    ctx.stroke();

    if (opening > 0.08) {
      ctx.beginPath();
      ctx.arc(128, 62, 8 + opening * 9, 0, Math.PI * 2);
      ctx.fillStyle = '#111827';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(128, 62, 4 + opening * 4, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
    }

    eyeTexture.needsUpdate = true;
    lastEyeDegrees = degrees;
  }

  function updateAwareness({ playerPosition, crouching = false, speed = 0, occluders = [], dt = 0.12 } = {}) {
    if (!playerPosition || !crouching) {
      exposureDegrees = 0;
      hasLineOfSight = false;
      eyeSprite.visible = false;
      if (lastEyeDegrees !== 0) drawExposureEye(0);
      return { degrees: 0, visible: false, distance: Infinity };
    }
    awarenessOrigin.copy(root.position).add(new THREE.Vector3(0, 2.28, 0));
    awarenessTarget.copy(playerPosition).add(new THREE.Vector3(0, crouching ? 0.82 : 1.22, 0));
    awarenessDirection.subVectors(awarenessTarget, awarenessOrigin);
    const distance = awarenessDirection.length();
    if (distance > 0.0001) awarenessDirection.multiplyScalar(1 / distance);

    const facingDot = targetForward.dot(awarenessDirection);
    const facingFactor = THREE.MathUtils.clamp((facingDot + 0.18) / 0.72, 0, 1);
    hasLineOfSight = false;
    if (distance > 0.0001 && distance < 32 && facingFactor > 0 && occluders.length > 0) {
      awarenessRaycaster.set(awarenessOrigin, awarenessDirection);
      awarenessRaycaster.near = 0.05;
      awarenessRaycaster.far = Math.max(0.05, distance - 0.28);
      hasLineOfSight = awarenessRaycaster.intersectObjects(occluders, false).length === 0;
    } else if (distance > 0.0001 && distance < 32 && facingFactor > 0) {
      hasLineOfSight = true;
    }

    const distanceFactor = THREE.MathUtils.clamp(1 - Math.max(0, distance - 3) / 27, 0, 1);
    const stanceFactor = crouching ? 0.30 : 1.0;
    const movementFactor = 1 + Math.min(0.45, Math.max(0, speed) / 18);
    const desiredExposure = hasLineOfSight
      ? 180 * distanceFactor * stanceFactor * movementFactor * facingFactor
      : 0;
    const safeDt = Math.max(0, Math.min(0.5, Number(dt) || 0));
    // Exposure builds the longer a target can continuously see the player.
    // A clear view accumulates toward 180 degrees; cover/out-of-range breaks
    // visibility and lets exposure fall away more quickly.
    if (hasLineOfSight) {
      const accumulationRate = 42 * distanceFactor * stanceFactor * movementFactor * facingFactor;
      exposureDegrees = Math.min(180, exposureDegrees + accumulationRate * safeDt);
    } else {
      exposureDegrees = Math.max(0, exposureDegrees - 72 * safeDt);
    }
    if (Math.abs(exposureDegrees - lastEyeDegrees) >= 2 || lastEyeDegrees < 0) {
      drawExposureEye(exposureDegrees);
    }
    // A fully closed eye is hidden entirely, rather than rendered as a line.
    eyeSprite.visible = distance < 34 && exposureDegrees > 1.5;
    return { degrees: exposureDegrees, visible: hasLineOfSight, distance };
  }

  drawExposureEye(0);

  const maxHp = 100;
  let hp = maxHp;
  let flashRemaining = 0;

  function updateHealthBar() {
    const ratio = Math.max(0, hp / maxHp);
    barFill.scale.x = ratio;
    barFill.position.x = -0.6 * (1 - ratio);
    barFill.material.color.set(ratio > 0.5 ? 0x22c55e : ratio > 0.2 ? 0xf59e0b : 0xef4444);
  }

  return {
    root,
    position: root.position,
    get hp() { return hp; },
    get maxHp() { return maxHp; },
    get exposureDegrees() { return exposureDegrees; },
    updateAwareness,
    receiveHit(damage = 10) {
      if (hp <= 0) hp = maxHp;
      const dealt = Math.max(1, Number(damage) || 1);
      hp = Math.max(0, hp - dealt);
      flashRemaining = 0.18;
      targetMat.emissive.setHex(0x9f1717);
      targetMat.emissiveIntensity = 1.8;
      updateHealthBar();
      return { damage: dealt, hp, maxHp, defeated: hp <= 0 };
    },
    update(dt) {
      if (flashRemaining > 0) {
        flashRemaining = Math.max(0, flashRemaining - dt);
        if (flashRemaining === 0) {
          targetMat.emissive.setHex(0x250404);
          targetMat.emissiveIntensity = 0.35;
        }
      }
      ring.rotation.z += dt * 0.35;
    },
    dispose() {
      if (root.parent) root.parent.remove(root);
      root.traverse((node) => {
        if (node.geometry) node.geometry.dispose();
      });
      eyeTexture.dispose();
      eyeSprite.material.dispose();
      for (const mat of [wood, darkWood, targetMat, trim, barBack.material, barFill.material, ring.material]) mat.dispose();
    },
  };
}
