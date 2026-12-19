import * as THREE from 'three';

// Owns all village flame, torch, candle, smoke, flicker and day/night lighting.
// Geometry and timing are intentionally unchanged from the village implementation.
export function createVillageLighting({ root, materials, rng, terrain }) {
const villageLights = [];
const flameMaterial = new THREE.MeshStandardMaterial({
  color: 0xffb34d, emissive: 0xff6a16, emissiveIntensity: 2.2,
  roughness: 0.55, transparent: true
});
const candleMaterial = new THREE.MeshStandardMaterial({ color: 0xe8d7a8, roughness: 1 });
const innerFlameMaterial = new THREE.MeshBasicMaterial({ color: 0xffe6a0, transparent: true, opacity: 0.92 });
const smokeMaterial = new THREE.MeshBasicMaterial({ color: 0x77736d, transparent: true, opacity: 0.22, depthWrite: false });
const smokeGeometry = new THREE.SphereGeometry(0.035, 5, 4);
function addFlameLight(parent, x, y, z, range = 7, intensity = 1.15, scale = 1, kind = 'torch') {
  const flame = new THREE.Group();
  flame.name = 'village-lamp-flame';
  flame.position.set(x, y, z);
  const outer = new THREE.Mesh(new THREE.ConeGeometry(0.078 * scale, 0.29 * scale, 7), flameMaterial);
  outer.position.y = 0.105 * scale;
  const inner = new THREE.Mesh(new THREE.ConeGeometry(0.038 * scale, 0.19 * scale, 6), innerFlameMaterial);
  inner.position.set(0, 0.085 * scale, 0.006 * scale);
  flame.add(outer, inner);
  parent.add(flame);
  const glow = new THREE.PointLight(0xffa34f, 0, range, 2);
  glow.position.set(x, y + 0.08 * scale, z);
  glow.castShadow = false;
  parent.add(glow);
  const smoke = [];
  if (kind === 'torch') {
    for (let i = 0; i < 4; i++) {
      const particle = new THREE.Mesh(smokeGeometry, smokeMaterial.clone());
      particle.position.set(x, y + 0.24 + i * 0.13, z);
      particle.visible = false;
      parent.add(particle);
      smoke.push({ mesh: particle, phase: i * 1.73, age: i * 0.23, life: 1.7 + i * 0.12 });
    }
  }
  villageLights.push({ flame, outer, inner, glow, smoke, kind, x, y, z, scale, intensity, phase: rng() * Math.PI * 2 });
  return { flame, glow };
}
function addCandle(parent, x, y, z, scale = 1) {
  const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.075 * scale, 0.09 * scale, 0.11 * scale, 8),
    new THREE.MeshStandardMaterial({ color: 0x796347, metalness: 0.35, roughness: 0.7 }));
  holder.position.set(x, y + 0.055 * scale, z);
  parent.add(holder);
  const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.045 * scale, 0.05 * scale, 0.2 * scale, 7), candleMaterial);
  wax.position.set(x, y + 0.19 * scale, z);
  parent.add(wax);
  addFlameLight(parent, x, y + 0.36 * scale, z, 4.8, 0.52, 0.55 * scale, 'candle');
}
function addWallTorch(x, z, radius, doorAngle, flatY, isHall) {
  // Right-hand jamb as viewed from outside the entrance.
  const rightX = Math.cos(doorAngle), rightZ = -Math.sin(doorAngle);
  // Mount well clear of the doorway and its approach. Project the
  // tangential offset back onto the outer wall so the bracket stays seated.
  const lateral = (isHall ? 2.2 : 1.75) * 0.5 + 0.82;
  const radial = Math.sqrt(Math.max(0.01, (radius + 0.10) ** 2 - lateral ** 2));
  const mountX = x + Math.sin(doorAngle) * radial + rightX * lateral;
  const mountZ = z + Math.cos(doorAngle) * radial + rightZ * lateral;
  const shaftTilt = -0.16;
  const shaftLength = 0.72;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, shaftLength, 9), materials.wood);
  shaft.position.set(mountX, flatY + 1.62, mountZ);
  shaft.rotation.z = shaftTilt;
  root.add(shaft);

  // A compact wooden/iron cup sits directly on the tilted shaft axis;
  // matching the stem's angle prevents the flame head looking detached.
  const headX = mountX + Math.sin(shaftTilt) * (shaftLength * 0.5);
  const headY = flatY + 1.62 + Math.cos(shaftTilt) * (shaftLength * 0.5);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.072, 0.075, 9),
    new THREE.MeshStandardMaterial({ color: 0x34312b, metalness: 0.62, roughness: 0.68 }));
  collar.position.set(headX, headY, mountZ);
  collar.rotation.z = shaftTilt;
  root.add(collar);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.072, 0.14, 9, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x493526, roughness: 0.88, side: THREE.DoubleSide }));
  cup.position.set(headX + Math.sin(shaftTilt) * 0.075, headY + Math.cos(shaftTilt) * 0.075, mountZ);
  cup.rotation.z = shaftTilt;
  root.add(cup);
  addFlameLight(root, headX + Math.sin(shaftTilt) * 0.15,
    headY + Math.cos(shaftTilt) * 0.15 + 0.07, mountZ, 10, 1.35, 1.15);
}
function addTikiTorch(x, z) {
  const y = terrain.getGroundHeight(x, z);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.11, 1.65, 7), materials.wood);
  shaft.position.set(x, y + 0.82, z);
  shaft.rotation.z = -0.045;
  root.add(shaft);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.14, 0.18, 7), materials.wood);
  collar.position.set(x, y + 1.65, z);
  root.add(collar);
  addFlameLight(root, x, y + 1.86, z, 12, 1.5, 1.25);
}
function updateVillageLighting(hour = 12, dt = 0.016) {
  const solarElevation = Math.sin(((hour - 6) / 24) * Math.PI * 2);
  const daylight = THREE.MathUtils.smoothstep(solarElevation, -0.12, 0.2);
  const night = 1 - daylight;
  const time = performance.now() * 0.001;
  for (const source of villageLights) {
    const flicker = 0.88
      + Math.sin(time * 17.3 + source.phase) * 0.075
      + Math.sin(time * 29.1 + source.phase * 1.91) * 0.045
      + Math.sin(time * 43.7 + source.phase * 0.73) * 0.025
      + Math.sin(time * 7.1 + source.phase * 2.3) * 0.025;
    const brightness = source.kind === 'torch' ? 2 : 1;
    source.glow.intensity = source.intensity * brightness * night * flicker;
    source.flame.visible = night > 0.035;
    const flutter = Math.sin(time * 11.5 + source.phase) * 0.16 + Math.sin(time * 19.7 + source.phase * 1.4) * 0.09;
    source.flame.scale.set(1 + flutter * 0.22, 0.82 + flicker * 0.22 + flutter, 1 + Math.sin(time * 15.2 + source.phase) * 0.12);
    source.flame.rotation.z = Math.sin(time * 8.7 + source.phase) * 0.13 + Math.sin(time * 21.3 + source.phase * 0.6) * 0.055;
    source.outer.rotation.z = Math.sin(time * 14.2 + source.phase) * 0.12;
    source.inner.rotation.z = -source.flame.rotation.z * 0.7;
    source.inner.material.opacity = 0.78 + Math.sin(time * 18.6 + source.phase) * 0.12;
    if (source.smoke?.length) {
      for (const particle of source.smoke) {
        particle.age += Math.max(0, Math.min(0.05, dt));
        if (particle.age >= particle.life) {
          particle.age = 0;
          particle.life = 1.45 + Math.random() * 1.1;
          particle.mesh.position.set(source.x + (Math.random() - 0.5) * 0.06, source.y + 0.22, source.z + (Math.random() - 0.5) * 0.06);
        }
        const t = particle.age / particle.life;
        particle.mesh.visible = night > 0.035 && t < 1;
        particle.mesh.position.y = source.y + 0.22 + t * 1.65;
        particle.mesh.position.x = source.x + Math.sin(time * 1.7 + particle.phase) * (0.05 + t * 0.2);
        particle.mesh.position.z = source.z + Math.cos(time * 1.35 + particle.phase) * (0.04 + t * 0.15);
        const size = (0.55 + t * 1.7) * (source.scale || 1);
        particle.mesh.scale.setScalar(size);
        particle.mesh.material.opacity = (1 - t) * 0.24;
      }
    }
  }
}

  return { addCandle, addWallTorch, addTikiTorch, updateVillageLighting };
}
