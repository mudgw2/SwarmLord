import * as THREE from 'three';
import { createAvatarInstance } from '../avatarFactory.js';
import { hashCoords, mulberry32 } from './seed-terrain.js';

export function createVillage({ scene, terrain, glbUrl = './assets/models/core-humanoid.glb' }) {
  const root = new THREE.Group();
  root.name = 'seeded-starter-village';
  scene.add(root);
  const seed = Math.floor(hashCoords(terrain.seed, 0x71a11, 0x4492) * 2147483647);
  const rng = mulberry32(seed);
  const materials = {
    wall: new THREE.MeshStandardMaterial({ color: 0xb99a6d, roughness: 1, flatShading: true }),
    hall: new THREE.MeshStandardMaterial({ color: 0x98764f, roughness: 1, flatShading: true }),
    thatch: new THREE.MeshStandardMaterial({ color: 0x9a8048, roughness: 1, flatShading: true }),
    grass: new THREE.MeshStandardMaterial({ color: 0x667b45, roughness: 1, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ color: 0x60452f, roughness: 1, flatShading: true }),
    door: new THREE.MeshStandardMaterial({ color: 0x39291f, roughness: 1, flatShading: true }),
    stone: new THREE.MeshStandardMaterial({ color: 0x77766d, roughness: 1, flatShading: true }),
    path: new THREE.MeshStandardMaterial({ color: 0x9b896c, roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: 0x438eaa, roughness: 0.2, metalness: 0.1 }),
    crop: new THREE.MeshStandardMaterial({ color: 0x8b9b45, roughness: 1 }),
    cropAlt: new THREE.MeshStandardMaterial({ color: 0xb0a34c, roughness: 1 }),
  };
  const sharedGeometries = [];
  const addMesh = (geometry, material, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  const ground = (x, z) => terrain.getGroundHeight(x, z) + 0.035;
  const conform = (spec) => terrain.addGroundConformity?.(spec);
  const center = new THREE.Vector3(0, ground(0, 0), 0);

  function addPath(points, width = 1.05) {
    // Flat, terrain-conforming path ribbon. Unlike a TubeGeometry this has
    // virtually no vertical profile and won't look like raised pipes.
    terrain.addNaturalExclusion?.({ type: 'path', points, width: width + 1.2 });
    conform({ type: 'path', points, width, feather: 1.15, id: `village-path-${Math.round(points[0][0] * 10)}-${Math.round(points[0][1] * 10)}-${Math.round(points[points.length - 1][0] * 10)}` });
    const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const segments = Math.max(16, points.length * 12);
    const positions = [];
    const indices = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const point = curve.getPoint(t);
      const tangent = curve.getTangent(t).setY(0).normalize();
      const side = new THREE.Vector3().crossVectors(tangent, up).normalize().multiplyScalar(width * 0.5);
      const leftX = point.x + side.x, leftZ = point.z + side.z;
      const rightX = point.x - side.x, rightZ = point.z - side.z;
      positions.push(leftX, terrain.getGroundHeight(leftX, leftZ) + 0.012, leftZ);
      positions.push(rightX, terrain.getGroundHeight(rightX, rightZ) + 0.012, rightZ);
      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, materials.path);
    mesh.name = 'village-footpath';
    mesh.receiveShadow = true;
    mesh.material.side = THREE.DoubleSide;
    root.add(mesh);
  }

  function addRoundHouse(x, z, radius, isHall = false, roofType = 'thatch', doorAngle = 0) {
    const padRadius = radius * 1.12;
    terrain.addNaturalExclusion?.({ type: 'circle', x, z, radius: padRadius + 2.0 });
    conform({ type: 'circle', x, z, radius: padRadius, feather: 1.8, id: isHall ? 'village-town-hall-pad' : `village-hut-pad-${huts.length + 1}` });
    const y = ground(x, z);
    const height = isHall ? 3.8 : 2.65;
    const wallMat = isHall ? materials.hall : materials.wall;
    addMesh(new THREE.CylinderGeometry(radius, radius * 1.04, height, 10, 1), wallMat, x, y + height / 2, z);
    const roofMat = roofType === 'grass' ? materials.grass : materials.thatch;
    addMesh(new THREE.ConeGeometry(radius * 1.22, isHall ? 2.4 : 1.9, 10, 1), roofMat, x, y + height + (isHall ? 1.1 : 0.82), z);
    // Raised timber ring and visible front-facing doorway.
    addMesh(new THREE.CylinderGeometry(radius * 1.025, radius * 1.025, 0.18, 10), materials.wood, x, y + height * 0.76, z);
    const dx = Math.sin(doorAngle), dz = Math.cos(doorAngle);
    const door = addMesh(new THREE.BoxGeometry(0.95, 1.75, 0.16), materials.door,
      x + dx * (radius + 0.035), y + 0.9, z + dz * (radius + 0.035), 1, 1, 1);
    door.rotation.y = doorAngle;
    // Small lintel makes the entrance legible at gameplay distance.
    const lintel = addMesh(new THREE.BoxGeometry(1.18, 0.18, 0.22), materials.wood,
      x + dx * (radius + 0.05), y + 1.84, z + dz * (radius + 0.05));
    lintel.rotation.y = doorAngle;
    return { x, z, radius, doorX: x + dx * (radius + 1.2), doorZ: z + dz * (radius + 1.2) };
  }

  // Town hall is the largest communal roundhouse, opposite the spawn-facing side.
  const hall = addRoundHouse(0, -17, 5.2, true, 'grass', Math.PI);
  const huts = [];
  const hutCount = 7;
  for (let i = 0; i < hutCount; i++) {
    const angle = (i / hutCount) * Math.PI * 2 + 0.18;
    const radius = 14 + (i % 2) * 2.2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius + 1;
    const hut = addRoundHouse(x, z, 2.7 + rng() * 0.45, false, rng() < 0.55 ? 'thatch' : 'grass', Math.atan2(-x, -z));
    huts.push(hut);
  }

  // Main footpath loop and spokes connect the plaza to every doorway.
  const loop = [];
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    loop.push([Math.cos(a) * 10.4, Math.sin(a) * 10.4]);
  }
  addPath(loop, 0.92);
  for (const hut of huts) addPath([[0, 0], [hut.x * 0.42, hut.z * 0.42], [hut.doorX, hut.doorZ]], 0.82);
  addPath([[0, 0], [0, -8], [hall.doorX, hall.doorZ]], 1.05);

  // One stone well with a timber crossbeam and bucket.
  const wellX = -5.5, wellZ = -1.5, wellY = ground(wellX, wellZ);
  terrain.addNaturalExclusion?.({ type: 'circle', x: wellX, z: wellZ, radius: 2.6 });
  addMesh(new THREE.CylinderGeometry(1.05, 1.15, 1.05, 10), materials.stone, wellX, wellY + 0.52, wellZ);
  addMesh(new THREE.CylinderGeometry(0.78, 0.78, 0.12, 12), materials.water, wellX, wellY + 1.08, wellZ);
  for (const side of [-1, 1]) addMesh(new THREE.BoxGeometry(0.18, 2.1, 0.18), materials.wood, wellX + side * 0.9, wellY + 1.85, wellZ);
  addMesh(new THREE.BoxGeometry(2.2, 0.16, 0.16), materials.wood, wellX, wellY + 2.85, wellZ);
  addMesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), materials.wood, wellX, wellY + 2.3, wellZ);

  // Small fenced crop plots around the settlement edge, with visible furrows.
  const farmPlots = [
    { x: -22, z: -15, w: 10, d: 7 }, { x: 22, z: -15, w: 10, d: 7 },
    { x: -23, z: 15, w: 9, d: 7 }, { x: 23, z: 15, w: 9, d: 7 },
  ];
  for (const plot of farmPlots) {
    // Farms are deliberately level terraces; the surrounding terrain eases
    // into the pad, while fences and crops all reference the same flat height.
    const terraceWidth = plot.w + 0.7;
    const terraceDepth = plot.d + 0.7;
    terrain.addNaturalExclusion?.({ type: 'rect', x: plot.x, z: plot.z, width: plot.w + 2.2, depth: plot.d + 2.2 });
    conform({
      type: 'rect', x: plot.x, z: plot.z,
      width: terraceWidth, depth: terraceDepth,
      targetMode: 'max', feather: 2.8,
      id: `farm-plot-${plot.x}-${plot.z}`
    });
    // Read the registered terrace height after deformation; every farm
    // component is positioned from this exact shared datum.
    const y = terrain.getGroundHeight(plot.x, plot.z) + 0.012;
    // Render the farm soil as a dense terrain surface, not a raised box/slab.
    // The conformity modifier makes every sample inside the plot share one height.
    const soilGeometry = new THREE.PlaneGeometry(plot.w, plot.d, 40, 28);
    soilGeometry.rotateX(-Math.PI / 2);
    const soilPositions = soilGeometry.attributes.position;
    for (let i = 0; i < soilPositions.count; i++) {
      const worldX = soilPositions.getX(i) + plot.x;
      const worldZ = soilPositions.getZ(i) + plot.z;
      soilPositions.setX(i, worldX);
      soilPositions.setZ(i, worldZ);
      soilPositions.setY(i, terrain.getGroundHeight(worldX, worldZ) + 0.028);
    }
    soilGeometry.computeVertexNormals();
    const soil = new THREE.Mesh(soilGeometry, materials.path);
    soil.name = `farm-soil-${plot.x}-${plot.z}`;
    soil.receiveShadow = true;
    root.add(soil);
    for (const side of [-1, 1]) {
      addMesh(new THREE.BoxGeometry(plot.w + 0.5, 0.35, 0.18), materials.wood, plot.x, y + 0.2, plot.z + side * (plot.d / 2));
      addMesh(new THREE.BoxGeometry(0.18, 0.35, plot.d), materials.wood, plot.x + side * (plot.w / 2), y + 0.2, plot.z);
    }
    for (let row = -2; row <= 2; row++) {
      const rz = plot.z + row * 1.15;
      for (let col = -4; col <= 4; col++) {
        const cx = plot.x + col * 0.95;
        const crop = addMesh(new THREE.ConeGeometry(0.24, 0.72 + rng() * 0.35, 5), rng() < 0.5 ? materials.crop : materials.cropAlt,
          cx, terrain.getGroundHeight(cx, rz) + 0.42, rz);
        crop.rotation.z = (rng() - 0.5) * 0.22;
      }
    }
  }

  // Low-poly livestock: sheep, chickens and a small goat-like animal.
  const animals = [];
  const animalSpecs = [
    { kind: 'sheep', count: 2, color: 0xd8d1bd, speed: 1.0 },
    { kind: 'goat', count: 1, color: 0x8d765d, speed: 1.25 },
    { kind: 'chicken', count: 3, color: 0xe7dfc8, speed: 1.55 },
  ];
  for (const spec of animalSpecs) for (let i = 0; i < spec.count; i++) {
    const group = new THREE.Group();
    const bodyGeo = spec.kind === 'chicken' ? new THREE.SphereGeometry(0.28, 6, 5) : new THREE.IcosahedronGeometry(0.58, 1);
    const body = new THREE.Mesh(bodyGeo, new THREE.MeshStandardMaterial({ color: spec.color, flatShading: true }));
    body.position.y = spec.kind === 'chicken' ? 0.38 : 0.7;
    group.add(body);
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(spec.kind === 'chicken' ? 0.14 : 0.27, 0),
      new THREE.MeshStandardMaterial({ color: spec.kind === 'chicken' ? 0xe7dfc8 : spec.color, flatShading: true }));
    head.position.set(0.35, spec.kind === 'chicken' ? 0.55 : 1.0, 0.08);
    group.add(head);
    if (spec.kind === 'chicken') {
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 4), new THREE.MeshStandardMaterial({ color: 0xd88b32, flatShading: true }));
      beak.position.set(0.52, 0.53, 0.08); beak.rotation.z = -Math.PI / 2; group.add(beak);
    }
    group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const x = (rng() - 0.5) * 22, z = (rng() - 0.5) * 22;
    group.position.set(x, terrain.getGroundHeight(x, z), z);
    root.add(group);
    animals.push({ group, x, z, targetX: x, targetZ: z, wait: rng() * 3, speed: spec.speed * (0.75 + rng() * 0.5), phase: rng() * 6 });
  }

  // NPCs use the same normalized humanoid avatar as the player. Their
  // destinations change by world-clock schedule; each stroll has a small
  // deterministic offset so villagers do not march in lockstep.
  const villagers = [];
  const routines = [
    { home: huts[0], day: { x: -20, z: -13 }, evening: { x: 0, z: -15 } },
    { home: huts[1], day: { x: 20, z: -13 }, evening: { x: -5.5, z: -1.5 } },
    { home: huts[2], day: { x: -22, z: 15 }, evening: { x: 0, z: -15 } },
    { home: huts[3], day: { x: 22, z: 15 }, evening: { x: -5.5, z: -1.5 } },
    { home: huts[4], day: hall, evening: huts[4] },
    { home: huts[5], day: hall, evening: huts[5] },
  ];
  let disposed = false;
  routines.forEach((routine, index) => {
    const start = routine.home;
    const villager = { group: new THREE.Group(), avatar: null, x: start.doorX, z: start.doorZ,
      targetX: start.doorX, targetZ: start.doorZ, speed: 1.45 + rng() * 0.35, wait: rng() * 2,
      routine, index, yaw: 0 };
    villager.group.position.set(villager.x, terrain.getGroundHeight(villager.x, villager.z), villager.z);
    root.add(villager.group);
    villagers.push(villager);
    createAvatarInstance({ glbUrl, archetype: 'Broodbinder', tintHex: ['#b58b65','#758b73','#9a7d9e','#b3a16b','#6d849b','#a8785d'][index],
      accentHex: '#c9a76a', idleClip: 'Idle_A', moveClip: 'Walk', castShadow: true, receiveShadow: true })
      .then(avatar => {
        if (disposed) { avatar.dispose?.(); return; }
        villager.avatar = avatar;
        avatar.root.scale.setScalar(0.82);
        villager.group.add(avatar.root);
      }).catch(error => console.warn('[Village] Villager avatar failed to load', error));
  });

  function chooseVillagerDestination(v, hour) {
    const routine = v.routine;
    let anchor;
    if (hour >= 6 && hour < 18) anchor = routine.day;
    else if (hour >= 18 && hour < 21) anchor = routine.evening;
    else anchor = routine.home;
    const x = anchor.doorX ?? anchor.x;
    const z = anchor.doorZ ?? anchor.z;
    return { x: x + (rng() - 0.5) * 3.2, z: z + (rng() - 0.5) * 3.2 };
  }

  function update(dt, hour = 12) {
    if (disposed) return;
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    for (const v of villagers) {
      if (v.wait > 0) v.wait -= safeDt;
      else {
        const dx = v.targetX - v.x, dz = v.targetZ - v.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 0.45) {
          v.wait = 1.5 + rng() * 4.5;
          const target = chooseVillagerDestination(v, hour);
          v.targetX = target.x; v.targetZ = target.z;
        } else {
          const move = Math.min(distance, v.speed * safeDt);
          v.x += dx / distance * move; v.z += dz / distance * move;
          v.yaw = Math.atan2(dx, dz);
          v.group.rotation.y = v.yaw;
          v.group.position.set(v.x, terrain.getGroundHeight(v.x, v.z), v.z);
        }
      }
      v.avatar?.update(safeDt, { speed: v.wait > 0 ? 0 : v.speed, isGrounded: true });
    }
    for (const animal of animals) {
      animal.wait -= safeDt;
      if (animal.wait <= 0) {
        const dx = animal.targetX - animal.x, dz = animal.targetZ - animal.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 0.3) {
          animal.wait = 1 + rng() * 4;
          animal.targetX = THREE.MathUtils.clamp(animal.x + (rng() - 0.5) * 9, -25, 25);
          animal.targetZ = THREE.MathUtils.clamp(animal.z + (rng() - 0.5) * 9, -25, 25);
        } else {
          const move = Math.min(distance, animal.speed * safeDt);
          animal.x += dx / distance * move; animal.z += dz / distance * move;
          animal.group.rotation.y = Math.atan2(dx, dz);
          animal.group.position.set(animal.x, terrain.getGroundHeight(animal.x, animal.z), animal.z);
        }
      }
      animal.group.position.y = terrain.getGroundHeight(animal.x, animal.z) + Math.sin(performance.now() * 0.004 + animal.phase) * 0.025;
    }
  }

  function dispose() {
    disposed = true;
    for (const v of villagers) v.avatar?.dispose?.();
    scene.remove(root);
  }
  return { root, update, dispose, villagers, animals };
}
