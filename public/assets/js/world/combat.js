import * as THREE from 'three';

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
      for (const mat of [wood, darkWood, targetMat, trim, barBack.material, barFill.material, ring.material]) mat.dispose();
    },
  };
}
