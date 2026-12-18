import * as THREE from 'three';
import { hashCoords, mulberry32 } from './seed-terrain.js';

export const CHUNK_SIZE = 48;
export const CHUNK_SEGMENTS = 24;
export const LOAD_RADIUS = 2;
export const UNLOAD_RADIUS = 3;

export function chunkKey(cx, cz) {
  return `${cx},${cz}`;
}

export function createWorldStage({ stage, canvas, terrain, onDiscoveryChange }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x141923);
  scene.fog = new THREE.Fog(0x141923, 145, 350);

  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 380);

  // The world is a continuously animated 3D scene. Rendering at 2x device
  // pixel ratio multiplies fragment work by up to 4x on high-DPI displays.
  // Use a restrained resolution and cheaper shadow filtering for stable FPS.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  function resizeStage() {
    const w = stage.clientWidth || window.innerWidth;
    const h = stage.clientHeight || window.innerHeight;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  window.addEventListener('resize', resizeStage);
  resizeStage();

  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x2c3529, 0.95);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xfff3d1, 1.45);
  dirLight.position.set(18, 28, 16);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(512, 512);
  const shadowExtent = 34;
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 110;
  dirLight.shadow.camera.left = -shadowExtent;
  dirLight.shadow.camera.right = shadowExtent;
  dirLight.shadow.camera.top = shadowExtent;
  dirLight.shadow.camera.bottom = -shadowExtent;
  scene.add(dirLight);
  scene.add(dirLight.target);

  // Seeded celestial catalogue: the sun and moon are guaranteed, while
  // additional wandering bodies are deterministic for each world seed.
  const celestialSeed = Math.floor(hashCoords(terrain.seed, 0x51a7, 0x0b17) * 2147483647);
  const celestialRng = mulberry32(celestialSeed);
  const celestialGroup = new THREE.Group();
  celestialGroup.name = 'seeded-celestial-sphere';
  scene.add(celestialGroup);

  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(7.5, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xfff1bd, fog: false })
  );
  sun.name = 'world-sun';
  celestialGroup.add(sun);

  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    color: 0xffd58a, transparent: true, opacity: 0.32,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  }));
  sunGlow.scale.set(34, 34, 1);
  sun.add(sunGlow);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(4.6, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xdce8f5, fog: false })
  );
  moon.name = 'world-moon';
  celestialGroup.add(moon);

  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    color: 0x9dbce8, transparent: true, opacity: 0.13,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  }));
  moonGlow.scale.set(22, 22, 1);
  moon.add(moonGlow);

  const starPositions = new Float32Array(900 * 3);
  for (let i = 0; i < 900; i += 1) {
    const y = celestialRng() * 0.94 + 0.06;
    const angle = celestialRng() * Math.PI * 2;
    const radius = 230 + celestialRng() * 12;
    const horizontal = Math.sqrt(1 - y * y);
    starPositions[i * 3] = Math.cos(angle) * horizontal * radius;
    starPositions[i * 3 + 1] = y * radius;
    starPositions[i * 3 + 2] = Math.sin(angle) * horizontal * radius;
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({
    color: 0xdce8ff, size: 0.9, sizeAttenuation: false,
    transparent: true, opacity: 0.82, depthWrite: false, fog: false
  }));
  stars.name = 'seeded-starfield';
  celestialGroup.add(stars);

  const planets = [];
  const planetPalette = [0xe6a06b, 0x9bb8d5, 0xb8a0d8, 0xd5c48c, 0x8bc4b4];
  const planetCount = 2 + Math.floor(celestialRng() * 3);
  for (let i = 0; i < planetCount; i += 1) {
    const radius = 1.0 + celestialRng() * 1.35;
    const material = new THREE.MeshBasicMaterial({
      color: planetPalette[Math.floor(celestialRng() * planetPalette.length)],
      fog: false
    });
    const body = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), material);
    body.name = `seeded-planet-${i + 1}`;
    celestialGroup.add(body);
    planets.push({
      mesh: body,
      orbitRadius: 118 + celestialRng() * 24,
      inclination: (celestialRng() - 0.5) * 0.75,
      phase: celestialRng() * Math.PI * 2,
      speed: (0.12 + celestialRng() * 0.22) * (celestialRng() < 0.5 ? -1 : 1),
      size: radius,
    });
  }

  const rockGeo = new THREE.DodecahedronGeometry(1.1, 1);
  const treeTrunkGeo = new THREE.CylinderGeometry(0.13, 0.22, 2.4, 5);
  const treeCanopyGeo = new THREE.ConeGeometry(1.25, 3.8, 6);
  const bushGeo = new THREE.IcosahedronGeometry(0.8, 1);
  const beaconGeo = new THREE.OctahedronGeometry(0.9, 0);

  const loadedChunks = new Map();
  const discoveredChunks = new Set(['0,0']);
  const groundMeshes = [];
  const stealthOccluders = [];
  let appliedGroundRenderRevision = terrain.getGroundRenderRevision?.() ?? 0;

  // Remove complete terrain triangles over building interiors. Merely lowering
  // coarse chunk vertices leaves large interpolated triangles spanning the room.
  function applyGroundRenderCuts(geometry) {
    const exclusions = terrain.getGroundRenderExclusions?.() ?? [];
    if (!exclusions.length) return;
    const position = geometry.attributes.position;
    const sourceIndex = geometry.userData.originalGroundIndex ??
      Array.from(geometry.index?.array ?? { length: 0 });
    if (!geometry.userData.originalGroundIndex) {
      geometry.userData.originalGroundIndex = sourceIndex.slice();
    }

    const pointInTriangle = (px, pz, ax, az, bx, bz, cx, cz) => {
      const cross1 = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
      const cross2 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx);
      const cross3 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx);
      return (cross1 >= 0 && cross2 >= 0 && cross3 >= 0) ||
        (cross1 <= 0 && cross2 <= 0 && cross3 <= 0);
    };
    const segmentDistanceSq = (px, pz, ax, az, bx, bz) => {
      const dx = bx - ax, dz = bz - az;
      const lengthSq = dx * dx + dz * dz;
      const t = lengthSq > 0
        ? THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / lengthSq, 0, 1)
        : 0;
      const qx = ax + dx * t, qz = az + dz * t;
      return (px - qx) ** 2 + (pz - qz) ** 2;
    };

    const kept = [];
    for (let i = 0; i + 2 < sourceIndex.length; i += 3) {
      const ia = sourceIndex[i], ib = sourceIndex[i + 1], ic = sourceIndex[i + 2];
      const ax = position.getX(ia), az = position.getZ(ia);
      const bx = position.getX(ib), bz = position.getZ(ib);
      const cx = position.getX(ic), cz = position.getZ(ic);
      let intersectsCut = false;
      for (const exclusion of exclusions) {
        const radiusSq = exclusion.radius * exclusion.radius;
        const centerInside = pointInTriangle(exclusion.x, exclusion.z, ax, az, bx, bz, cx, cz);
        const vertexInside =
          (ax - exclusion.x) ** 2 + (az - exclusion.z) ** 2 <= radiusSq ||
          (bx - exclusion.x) ** 2 + (bz - exclusion.z) ** 2 <= radiusSq ||
          (cx - exclusion.x) ** 2 + (cz - exclusion.z) ** 2 <= radiusSq;
        const edgeIntersects =
          segmentDistanceSq(exclusion.x, exclusion.z, ax, az, bx, bz) <= radiusSq ||
          segmentDistanceSq(exclusion.x, exclusion.z, bx, bz, cx, cz) <= radiusSq ||
          segmentDistanceSq(exclusion.x, exclusion.z, cx, cz, ax, az) <= radiusSq;
        if (centerInside || vertexInside || edgeIntersects) {
          intersectsCut = true;
          break;
        }
      }
      // Drop any triangle touching the room footprint, not just triangles
      // whose centroid happens to land inside it. This prevents large terrain
      // triangles from bridging across the floor and showing through indoors.
      if (!intersectsCut) kept.push(ia, ib, ic);
    }
    geometry.setIndex(kept);
    geometry.computeVertexNormals();
  }
  function buildChunk(cx, cz) {
    const key = chunkKey(cx, cz);
    if (loadedChunks.has(key)) return;

    const group = new THREE.Group();
    const originX = cx * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;
    const centerX = originX + CHUNK_SIZE * 0.5;
    const centerZ = originZ + CHUNK_SIZE * 0.5;
    const biome = terrain.getBiomeAt(centerX, centerZ);

    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, CHUNK_SEGMENTS, CHUNK_SEGMENTS);
    geo.rotateX(-Math.PI / 2);
    const posAttr = geo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const worldX = posAttr.getX(i) + centerX;
      const worldZ = posAttr.getZ(i) + centerZ;
      posAttr.setX(i, worldX);
      posAttr.setZ(i, worldZ);
      posAttr.setY(i, (terrain.getGroundRenderHeight?.(worldX, worldZ) ?? terrain.getGroundHeight(worldX, worldZ)));
    }
    geo.computeVertexNormals();
    applyGroundRenderCuts(geo);

    const mat = new THREE.MeshStandardMaterial({
      color: biome.groundHex,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true
    });
    const groundMesh = new THREE.Mesh(geo, mat);
    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    const chunkSeed = Math.floor(hashCoords(terrain.seed, cx, cz) * 2147483647);
    const rng = mulberry32(chunkSeed);
    const rockMat = new THREE.MeshStandardMaterial({
      color: biome.rockHex,
      roughness: 0.85,
      flatShading: true
    });

    // Rocks share geometry and material within a chunk. One InstancedMesh
    // replaces up to ten individual draw calls while retaining seeded transforms.
    const rockCount = Math.floor((7 + rng() * 11) * (biome.rocks || 0.6));
    const chunkOccluders = [];
    const rockInstances = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rockInstances.name = `chunk-rocks-${key}`;
    rockInstances.castShadow = true;
    rockInstances.receiveShadow = true;
    const instanceTransform = new THREE.Object3D();
    let rockIndex = 0;
    for (let i = 0; i < rockCount; i++) {
      const rx = originX + 4 + rng() * (CHUNK_SIZE - 8);
      const rz = originZ + 4 + rng() * (CHUNK_SIZE - 8);
      if (Math.hypot(rx, rz) < 4.5) continue;
      const sy = 0.45 + Math.pow(rng(), 1.8) * 3.2;
      if (terrain.isNaturalPlacementBlocked?.(rx, rz, 1.7)) continue;
      if (terrain.getWaterLevelAt?.(rx, rz) != null) continue;
      instanceTransform.position.set(rx, terrain.getGroundHeight(rx, rz) + 0.5 * sy, rz);
      instanceTransform.rotation.set(0, rng() * Math.PI * 2, 0);
      instanceTransform.scale.set(0.9 + rng() * 0.5, sy, 0.9 + rng() * 0.5);
      instanceTransform.updateMatrix();
      rockInstances.setMatrixAt(rockIndex++, instanceTransform.matrix);
    }
    rockInstances.count = rockIndex;
    rockInstances.instanceMatrix.needsUpdate = true;
    if (rockIndex > 0) {
      rockInstances.userData.stealthOccluder = true;
      group.add(rockInstances);
      chunkOccluders.push(rockInstances);
      stealthOccluders.push(rockInstances);
    }

    // Seeded vegetation is biome-weighted and instanced to keep draw calls low.
    const treeCount = Math.floor((2 + rng() * 10) * (biome.trees || 0));
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x594332, roughness: 1 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: biome.treeHex || 0x426b43, roughness: 0.95 });
    if (treeCount > 0) {
      const trunks = new THREE.InstancedMesh(treeTrunkGeo, trunkMat, treeCount);
      const canopies = new THREE.InstancedMesh(treeCanopyGeo, canopyMat, treeCount);
      trunks.name = `chunk-tree-trunks-${key}`;
      canopies.name = `chunk-tree-canopies-${key}`;
      let count = 0;
      for (let i = 0; i < treeCount; i++) {
        const tx = originX + 3 + rng() * (CHUNK_SIZE - 6);
        const tz = originZ + 3 + rng() * (CHUNK_SIZE - 6);
        if (Math.hypot(tx, tz) < 5) continue;
        const scale = 0.65 + rng() * 1.15;
        if (terrain.isNaturalPlacementBlocked?.(tx, tz, 1.65 * scale)) continue;
        const ground = terrain.getGroundHeight(tx, tz);
        if (terrain.getWaterLevelAt?.(tx, tz) !== null && terrain.getWaterLevelAt?.(tx, tz) !== undefined) continue;
        instanceTransform.position.set(tx, ground + 1.2 * scale, tz);
        instanceTransform.rotation.set(0, rng() * Math.PI * 2, 0);
        instanceTransform.scale.set(scale, scale, scale);
        instanceTransform.updateMatrix();
        trunks.setMatrixAt(count, instanceTransform.matrix);
        instanceTransform.position.y = ground + 3.0 * scale;
        instanceTransform.scale.set(scale, scale, scale);
        instanceTransform.updateMatrix();
        canopies.setMatrixAt(count, instanceTransform.matrix);
        count++;
      }
      trunks.count = count;
      canopies.count = count;
      trunks.castShadow = canopies.castShadow = true;
      trunks.receiveShadow = canopies.receiveShadow = true;
      group.add(trunks, canopies);
    }

    const bushCount = Math.floor((3 + rng() * 12) * (biome.bushes || 0));
    if (bushCount > 0) {
      const bushMat = new THREE.MeshStandardMaterial({ color: biome.bushHex || biome.treeHex || 0x607b45, roughness: 1 });
      const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
      bushes.name = `chunk-bushes-${key}`;
      let count = 0;
      for (let i = 0; i < bushCount; i++) {
        const bx = originX + 2 + rng() * (CHUNK_SIZE - 4);
        const bz = originZ + 2 + rng() * (CHUNK_SIZE - 4);
        if (Math.hypot(bx, bz) < 4.5) continue;
        const scale = 0.35 + rng() * 0.75;
        if (terrain.isNaturalPlacementBlocked?.(bx, bz, 1.25 * scale)) continue;
        const ground = terrain.getGroundHeight(bx, bz);
        if (terrain.getWaterLevelAt?.(bx, bz) != null) continue;
        instanceTransform.position.set(bx, ground + 0.45 * scale, bz);
        instanceTransform.rotation.set(rng() * 0.3, rng() * Math.PI * 2, rng() * 0.3);
        instanceTransform.scale.set(scale * 1.25, scale, scale);
        instanceTransform.updateMatrix();
        bushes.setMatrixAt(count++, instanceTransform.matrix);
      }
      bushes.count = count;
      bushes.castShadow = true;
      group.add(bushes);
    }

    // Small seed-placed lakes use a radial shoreline rather than square water tiles.
    const waterBodies = terrain.getWaterBodiesInBounds?.(originX, originZ, originX + CHUNK_SIZE, originZ + CHUNK_SIZE) || [];
    for (const body of waterBodies) {
      if (body.x < originX || body.x >= originX + CHUNK_SIZE || body.z < originZ || body.z >= originZ + CHUNK_SIZE) continue;
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(body.radius, 28),
        new THREE.MeshStandardMaterial({ color: 0x397f9b, roughness: 0.18, metalness: 0.18, transparent: true, opacity: 0.82 })
      );
      water.name = `seeded-water-${key}`;
      water.rotation.x = -Math.PI / 2;
      water.position.set(body.x, body.level, body.z);
      water.receiveShadow = true;
      group.add(water);
    }

    let beaconMat = null;
    if (cx !== 0 || cz !== 0) {
      const bx = originX + CHUNK_SIZE * 0.5 + (rng() - 0.5) * 14;
      const bz = originZ + CHUNK_SIZE * 0.5 + (rng() - 0.5) * 14;
      const tier = terrain.getDangerTier(bx, bz);
      beaconMat = new THREE.MeshStandardMaterial({
        color: tier >= 3 ? 0xf87171 : 0x38bdf8,
        emissive: tier >= 3 ? 0x7f1d1d : 0x0c4a6e,
        roughness: 0.35,
        flatShading: true
      });
      const beacon = new THREE.InstancedMesh(beaconGeo, beaconMat, 1);
      beacon.name = `chunk-beacon-${key}`;
      instanceTransform.position.set(bx, terrain.getGroundHeight(bx, bz) + 1.35, bz);
      instanceTransform.rotation.set(0, 0, 0);
      instanceTransform.scale.set(1, 1, 1);
      instanceTransform.updateMatrix();
      beacon.setMatrixAt(0, instanceTransform.matrix);
      beacon.instanceMatrix.needsUpdate = true;
      beacon.castShadow = true;
      beacon.userData.stealthOccluder = true;
      group.add(beacon);
      chunkOccluders.push(beacon);
      stealthOccluders.push(beacon);
    }

    scene.add(group);
    loadedChunks.set(key, { group, groundMesh, rockMat, beaconMat, biome, stealthOccluders: chunkOccluders });
    groundMeshes.push(groundMesh);
    discoveredChunks.add(key);
  }

  // Remove natural instances that were generated before authored structures
  // registered their exclusion footprints (the starter chunks load first).
  function pruneNaturalObjects() {
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    let removed = 0;
    for (const entry of loadedChunks.values()) {
      entry.group.traverse((object) => {
        if (!object.isInstancedMesh) return;
        const name = object.name || '';
        let clearance = 0;
        if (name.startsWith('chunk-rocks-')) clearance = 1.7;
        else if (name.startsWith('chunk-tree-trunks-') || name.startsWith('chunk-tree-canopies-')) clearance = 1.65;
        else if (name.startsWith('chunk-bushes-')) clearance = 1.25;
        if (!clearance) return;
        let writeIndex = 0;
        const originalCount = object.count;
        for (let i = 0; i < originalCount; i++) {
          object.getMatrixAt(i, matrix);
          matrix.decompose(position, rotation, scale);
          const objectClearance = clearance * Math.max(Math.abs(scale.x), Math.abs(scale.z));
          // The starter settlement is authored around world origin. Keep its
          // entire footprint clear even if a placement exclusion was registered
          // after a chunk or an authored prop was created.
          const insideStarterSettlement = Math.hypot(position.x, position.z) <= 38 + objectClearance;
          if (insideStarterSettlement || terrain.isNaturalPlacementBlocked?.(position.x, position.z, objectClearance)) {
            removed++;
            continue;
          }
          if (writeIndex !== i) object.setMatrixAt(writeIndex, matrix);
          writeIndex++;
        }
        object.count = writeIndex;
        object.instanceMatrix.needsUpdate = true;
        object.computeBoundingSphere();
      });
    }
    return removed;
  }

  // Conform already-built chunk meshes after placement modifiers are registered.
  // Chunks are initially generated before the starter village registers its farm/path pads.
  function refreshGroundMeshes() {
    for (const mesh of groundMeshes) {
      const geometry = mesh.geometry;
      const positions = geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        positions.setY(i, terrain.getGroundRenderHeight?.(positions.getX(i), positions.getZ(i)) ?? terrain.getGroundHeight(positions.getX(i), positions.getZ(i)));
      }
      positions.needsUpdate = true;
      // Rebuild from the original index so newly registered building cuts
      // affect chunks that were already loaded before the village was created.
      geometry.setIndex(geometry.userData.originalGroundIndex?.slice() ?? geometry.index);
      applyGroundRenderCuts(geometry);
      geometry.computeBoundingSphere();
    }
    appliedGroundRenderRevision = terrain.getGroundRenderRevision?.() ?? appliedGroundRenderRevision;
  }

  function updateChunksAround(px, pz) {
    const renderRevision = terrain.getGroundRenderRevision?.() ?? appliedGroundRenderRevision;
    if (renderRevision !== appliedGroundRenderRevision) refreshGroundMeshes();
    const pcx = Math.floor(px / CHUNK_SIZE);
    const pcz = Math.floor(pz / CHUNK_SIZE);

    let changed = false;
    for (let dz = -LOAD_RADIUS; dz <= LOAD_RADIUS; dz++) {
      for (let dx = -LOAD_RADIUS; dx <= LOAD_RADIUS; dx++) {
        const k = chunkKey(pcx + dx, pcz + dz);
        if (!loadedChunks.has(k)) {
          buildChunk(pcx + dx, pcz + dz);
          changed = true;
        }
      }
    }

    for (const [key, entry] of loadedChunks.entries()) {
      const [kcx, kcz] = key.split(',').map(Number);
      if (Math.abs(kcx - pcx) > UNLOAD_RADIUS || Math.abs(kcz - pcz) > UNLOAD_RADIUS) {
        scene.remove(entry.group);
        entry.groundMesh.geometry.dispose();
        entry.groundMesh.material.dispose();
        entry.group.traverse((object) => {
          if (object !== entry.groundMesh && object.material) {
            if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
            else object.material.dispose();
          }
        });
        // These materials are chunk-owned; shared primitive geometries remain
        // alive for other loaded chunks.
        entry.rockMat?.dispose();
        entry.beaconMat?.dispose();
        loadedChunks.delete(key);
        const idx = groundMeshes.indexOf(entry.groundMesh);
        if (idx !== -1) groundMeshes.splice(idx, 1);
        for (const mesh of entry.stealthOccluders || []) {
          const occluderIndex = stealthOccluders.indexOf(mesh);
          if (occluderIndex !== -1) stealthOccluders.splice(occluderIndex, 1);
        }
      }
    }

    // Re-check after chunk creation. The initial prune can run before any
    // chunks exist, and later streamed chunks must also respect authored pads.
    pruneNaturalObjects();

    if (changed && typeof onDiscoveryChange === 'function') {
      onDiscoveryChange();
    }
  }

  // A complete accelerated 24-hour cycle. One full in-game day takes
  // 24 real minutes by default (one game minute per real second).
  const worldClock = {
    hours: 12,
    dayLengthMinutes: 12,
    skyColor: new THREE.Color(),
    fogColor: new THREE.Color(),
    sunColor: new THREE.Color(),
    hemiSkyColor: new THREE.Color(),
    hemiGroundColor: new THREE.Color(),
    daylight: 1,
  };
  const skyStops = [
    [0, 0x07101e], [5, 0x17263a], [6, 0x9b6d68],
    [8, 0x83b4d4], [16, 0x83b4d4], [18, 0xd18a68],
    [20, 0x273149], [24, 0x07101e],
  ];
  const fogStops = [
    [0, 0x101827], [5, 0x263448], [6, 0x76666b],
    [8, 0x9fb9c9], [16, 0x9fb9c9], [18, 0x9f786e],
    [20, 0x293449], [24, 0x101827],
  ];
  const sunStops = [
    [0, 0x263858], [5, 0x65758f], [6, 0xffa66f],
    [8, 0xfff0d2], [16, 0xfff0d2], [18, 0xff9a62],
    [20, 0x6c7895], [24, 0x263858],
  ];
  const sampleColorScratch = new THREE.Color();
  const hemiSkyDayColor = new THREE.Color(0xdbeafe);
  const hemiGroundNightColor = new THREE.Color(0x111827);
  const hemiGroundDayColor = new THREE.Color(0x526044);

  function sampleColor(stops, hour, target) {
    let left = stops[0];
    let right = stops[stops.length - 1];
    for (let i = 1; i < stops.length; i += 1) {
      if (hour <= stops[i][0]) {
        left = stops[i - 1];
        right = stops[i];
        break;
      }
    }
    const span = Math.max(0.0001, right[0] - left[0]);
    const t = THREE.MathUtils.clamp((hour - left[0]) / span, 0, 1);
    sampleColorScratch.setHex(right[1]);
    target.setHex(left[1]).lerp(sampleColorScratch, t);
    return target;
  }

  function updateDayNight(dt = 0) {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0;
    const hoursPerSecond = 24 / (worldClock.dayLengthMinutes * 60);
    worldClock.hours = (worldClock.hours + safeDt * hoursPerSecond) % 24;
    const hour = worldClock.hours;

    sampleColor(skyStops, hour, worldClock.skyColor);
    sampleColor(fogStops, hour, worldClock.fogColor);
    sampleColor(sunStops, hour, worldClock.sunColor);
    scene.background.copy(worldClock.skyColor);
    scene.fog.color.copy(worldClock.fogColor);

    const solarElevation = Math.sin(((hour - 6) / 24) * Math.PI * 2);
    const daylight = THREE.MathUtils.smoothstep(solarElevation, -0.12, 0.2);
    worldClock.daylight = daylight;
    dirLight.color.copy(worldClock.sunColor);
    dirLight.intensity = 0.008 + daylight * 1.48;
    hemiLight.intensity = 0.035 + daylight * 0.82;
    worldClock.hemiSkyColor.copy(worldClock.skyColor).lerp(hemiSkyDayColor, daylight * 0.62);
    worldClock.hemiGroundColor.copy(hemiGroundNightColor).lerp(hemiGroundDayColor, daylight * 0.65);
    hemiLight.color.copy(worldClock.hemiSkyColor);
    hemiLight.groundColor.copy(worldClock.hemiGroundColor);

    return getWorldTime();
  }

  function getWorldTime() {
    const hour = Math.floor(worldClock.hours);
    const minute = Math.floor((worldClock.hours - hour) * 60);
    return {
      hours: worldClock.hours,
      hour,
      minute,
      label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      dayLengthMinutes: worldClock.dayLengthMinutes,
    };
  }

  function setWorldTime(hours) {
    const value = Number(hours);
    if (!Number.isFinite(value)) return getWorldTime();
    worldClock.hours = ((value % 24) + 24) % 24;
    updateDayNight(0);
    return getWorldTime();
  }

  function setDayLengthMinutes(minutes) {
    const value = Number(minutes);
    if (!Number.isFinite(value)) return getWorldTime();
    worldClock.dayLengthMinutes = THREE.MathUtils.clamp(value, 1, 240);
    return getWorldTime();
  }

  function updateSunTarget(focusPos) {
    // The camera normally looks toward -Z from behind the player (+Z).
    // Keep the noon sun in that forward view instead of directly overhead or
    // behind the camera, while carrying it below the horizon overnight.
    const dayPhase = ((worldClock.hours - 6) / 12) * Math.PI;
    const solarElevation = Math.sin(dayPhase) * 0.46;
    const azimuth = ((worldClock.hours - 12) / 24) * Math.PI * 2;
    const horizontal = Math.sqrt(Math.max(0.1, 1 - solarElevation * solarElevation));
    const radius = 132;
    const sunDirection = new THREE.Vector3(
      Math.sin(azimuth) * horizontal,
      solarElevation,
      -Math.cos(azimuth) * horizontal
    ).normalize();

    celestialGroup.position.copy(focusPos);
    stars.material.opacity = 0.82 * (1 - worldClock.daylight);
    for (const planet of planets) {
      planet.mesh.material.transparent = true;
      planet.mesh.material.opacity = 0.22 + (1 - worldClock.daylight) * 0.78;
    }
    sun.position.copy(sunDirection).multiplyScalar(radius);
    moon.position.copy(sunDirection).multiplyScalar(-radius * 0.96);

    // Bodies move slowly on independent, seed-derived orbits. Their positions
    // are anchored around the player so they remain visible in the sky dome.
    const elapsedHours = worldClock.hours;
    for (const planet of planets) {
      const angle = planet.phase + elapsedHours * planet.speed;
      const orbitX = Math.cos(angle) * planet.orbitRadius;
      const orbitZ = Math.sin(angle) * planet.orbitRadius;
      planet.mesh.position.set(
        orbitX,
        Math.sin(angle * 0.63 + planet.phase) * planet.orbitRadius * planet.inclination,
        orbitZ
      );
    }

    dirLight.position.copy(focusPos).addScaledVector(sunDirection, radius);
    dirLight.target.position.copy(focusPos);
    dirLight.target.updateMatrixWorld();
  }

  updateDayNight(0);

  return {
    scene,
    camera,
    renderer,
    groundMeshes,
    refreshGroundMeshes,
    pruneNaturalObjects,
    discoveredChunks,
    getStealthOccluders: () => stealthOccluders,
    updateChunksAround,
    updateSunTarget,
    updateDayNight,
    getWorldTime,
    setWorldTime,
    setDayLengthMinutes
  };
}
