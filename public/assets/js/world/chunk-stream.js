import * as THREE from 'three';

import { hashCoords, mulberry32 } from './seed-terrain.js?v=20261218-ground-revision-1';
import { createCelestialSystem } from './celestial-system.js?v=20261218-seeded-star-moons-1';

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
  // Distant terrain is deliberately atmospheric and non-interactive. Keep the near
  // chunk simulation unchanged while allowing the visual horizon to extend outward.
  scene.fog = new THREE.Fog(0x141923, 145, 1550);

  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 9000);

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

  const celestial = createCelestialSystem({
    scene,
    hemiLight,
    dirLight,
    terrainSeed: terrain.seed,
  });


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
  let distantTerrainMesh = null;
  let distantTerrainBuildKey = '';
  const fadingDistantTerrainMeshes = new Set();
  const DISTANT_TERRAIN_FADE_SECONDS = 0.85;

  // Ground geometry is never destructively cut for authored buildings.
  // Building floors cover the continuous terrain surface; keeping every
  // triangle prevents footprint intersections from creating polygon holes.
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
      // Preserve the complete terrain index. Authored building floors sit
      // above the conforming pad; terrain triangles are never removed.
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
    }
    appliedGroundRenderRevision = terrain.getGroundRenderRevision?.() ?? appliedGroundRenderRevision;
  }

  // Cheap revision check for callers that need to keep streamed terrain in
  // sync even when the player remains inside the same chunk.
  function refreshGroundMeshesIfNeeded() {
    const renderRevision = terrain.getGroundRenderRevision?.() ?? appliedGroundRenderRevision;
    if (renderRevision === appliedGroundRenderRevision) return false;
    refreshGroundMeshes();
    return true;
  }

  // A single coarse, seed-consistent terrain mesh gives the world a distant
  // horizon without streaming distant gameplay chunks, vegetation, collision,
  // resources, or actors. The central square is omitted so full-detail chunks
  // remain the sole owner of nearby ground.
  function rebuildDistantTerrain(px, pz) {
    const chunkX = Math.floor(px / CHUNK_SIZE);
    const chunkZ = Math.floor(pz / CHUNK_SIZE);
    const groundRevision = terrain.getGroundRenderRevision?.() ?? 0;
    const buildKey = `${chunkX},${chunkZ}:${groundRevision}`;
    if (buildKey === distantTerrainBuildKey) return;

    const segments = 112;
    const span = 3584;
    const cellSize = span / segments;
    const centerX = chunkX * CHUNK_SIZE + CHUNK_SIZE * 0.5;
    const centerZ = chunkZ * CHUNK_SIZE + CHUNK_SIZE * 0.5;
    const originX = centerX - span * 0.5;
    const originZ = centerZ - span * 0.5;
    const row = segments + 1;
    const vertexCount = row * row;
    const positions = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 3);
    const color = new THREE.Color();

    for (let z = 0; z <= segments; z++) {
      const worldZ = originZ + z * cellSize;
      for (let x = 0; x <= segments; x++) {
        const worldX = originX + x * cellSize;
        const index = z * row + x;
        const offset = index * 3;
        positions[offset] = worldX;
        positions[offset + 1] = terrain.getGroundRenderHeight?.(worldX, worldZ) ?? terrain.getGroundHeight(worldX, worldZ);
        positions[offset + 2] = worldZ;
        const biome = terrain.getBiomeAt(worldX, worldZ);
        color.setHex(biome.groundHex);
        colors[offset] = color.r;
        colors[offset + 1] = color.g;
        colors[offset + 2] = color.b;
      }
    }

    const indices = [];
    const nearHalfExtent = 64;
    for (let z = 0; z < segments; z++) {
      const minZ = originZ + z * cellSize;
      const maxZ = minZ + cellSize;
      for (let x = 0; x < segments; x++) {
        const minX = originX + x * cellSize;
        const maxX = minX + cellSize;
        // Omit every cell touching the near-world square. This leaves a small
        // safety margin around the streamed chunks and prevents z-fighting.
        if (minX < px + nearHalfExtent && maxX > px - nearHalfExtent &&
            minZ < pz + nearHalfExtent && maxZ > pz - nearHalfExtent) continue;
        const a = z * row + x;
        const b = a + 1;
        const d = a + row;
        const c = d + 1;
        // Winding is upward-facing for the X/Z ground plane.
        indices.push(a, d, b, b, d, c);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      flatShading: true,
      fog: true,
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'distant-world-terrain-lod';
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    mesh.frustumCulled = true;

    // Cross-fade the replacement rather than swapping the horizon in one frame.
    // Keep outgoing meshes alive until their opacity reaches zero; this also
    // handles rapid consecutive chunk crossings without abruptly removing a fade.
    if (distantTerrainMesh) {
      distantTerrainMesh.userData.fadeDirection = -1;
      fadingDistantTerrainMeshes.add(distantTerrainMesh);
    }
    mesh.userData.fadeDirection = 1;
    mesh.userData.fadeProgress = 0;
    scene.add(mesh);
    distantTerrainMesh = mesh;
    fadingDistantTerrainMeshes.add(mesh);
    distantTerrainBuildKey = buildKey;
  }

  function updateDistantTerrainFade(dt = 0) {
    if (fadingDistantTerrainMeshes.size === 0) return;
    const step = Math.max(0, Math.min(dt, 0.05)) / DISTANT_TERRAIN_FADE_SECONDS;
    for (const mesh of fadingDistantTerrainMeshes) {
      const direction = mesh.userData.fadeDirection || 1;
      const progress = THREE.MathUtils.clamp((mesh.userData.fadeProgress || 0) + step * direction, 0, 1);
      mesh.userData.fadeProgress = progress;
      mesh.material.opacity = progress;
      if (direction < 0 && progress <= 0) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        fadingDistantTerrainMeshes.delete(mesh);
      } else if (direction > 0 && progress >= 1) {
        mesh.material.opacity = 1;
        // Fully opaque terrain can return to the normal depth-writing path.
        mesh.material.transparent = false;
        mesh.material.depthWrite = true;
        mesh.material.needsUpdate = true;
        fadingDistantTerrainMeshes.delete(mesh);
      }
    }
  }

  // Resolve minion movement against the streamed chunk's actual instanced
  // rocks, tree trunks and bushes. This keeps natural obstacles solid without
  // introducing settlement collision volumes into the landing environment.
  const naturalCollisionMatrix = new THREE.Matrix4();
  const naturalCollisionPosition = new THREE.Vector3();
  const naturalCollisionQuaternion = new THREE.Quaternion();
  const naturalCollisionScale = new THREE.Vector3();
  function resolveNaturalMinionPosition(fromX, fromZ, toX, toZ, actorRadius = 0.26) {
    const sx = toX - fromX, sz = toZ - fromZ;
    const lengthSq = sx * sx + sz * sz;
    let resolvedX = toX, resolvedZ = toZ, blocked = false;
    for (const entry of loadedChunks.values()) {
      entry.group.traverse((object) => {
        if (!object.isInstancedMesh || !object.visible) return;
        const name = object.name || '';
        let obstacleRadius = 0;
        if (name.startsWith('chunk-rocks-')) obstacleRadius = 0.72;
        else if (name.startsWith('chunk-tree-trunks-')) obstacleRadius = 0.58;
        else if (name.startsWith('chunk-bushes-')) obstacleRadius = 0.42;
        if (!obstacleRadius) return;
        object.updateWorldMatrix(true, false);
        for (let i = 0; i < object.count; i++) {
          object.getMatrixAt(i, naturalCollisionMatrix);
          // Instance transforms are local to the chunk group. Convert to world
          // space before comparing against world-space actor coordinates.
          naturalCollisionMatrix.premultiply(object.matrixWorld);
          naturalCollisionMatrix.decompose(naturalCollisionPosition, naturalCollisionQuaternion, naturalCollisionScale);
          const ox = naturalCollisionPosition.x, oz = naturalCollisionPosition.z;
          const dx = toX - ox, dz = toZ - oz;
          const clearance = obstacleRadius * Math.max(0.65, naturalCollisionScale.x) + actorRadius;
          if (dx * dx + dz * dz >= clearance * clearance) continue;
          const startDx = fromX - ox, startDz = fromZ - oz;
          const startDist = Math.hypot(startDx, startDz);
          if (startDist < clearance) continue;
          const t = lengthSq > 1e-8 ? THREE.MathUtils.clamp(((ox - fromX) * sx + (oz - fromZ) * sz) / lengthSq, 0, 1) : 0;
          const closestX = fromX + sx * t, closestZ = fromZ + sz * t;
          if ((closestX - ox) ** 2 + (closestZ - oz) ** 2 >= clearance * clearance) continue;
          const nx = closestX - ox, nz = closestZ - oz;
          const nlen = Math.hypot(nx, nz) || 1;
          resolvedX = ox + nx / nlen * clearance;
          resolvedZ = oz + nz / nlen * clearance;
          blocked = true;
        }
      });
    }
    return { x: resolvedX, z: resolvedZ, blocked };
  }

  function updateChunksAround(px, pz) {
    refreshGroundMeshesIfNeeded();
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
    rebuildDistantTerrain(px, pz);

    if (changed && typeof onDiscoveryChange === 'function') {
      onDiscoveryChange();
    }
  }

  function updateDayNight(dt = 0) {
    return celestial.update(dt);
  }

  function getWorldTime() {
    return celestial.getWorldTime();
  }

  function setWorldTime(hours) {
    return celestial.setWorldTime(hours);
  }

  function setDayLengthMinutes(minutes) {
    return celestial.setDayLengthMinutes(minutes);
  }

  function updateSunTarget(focusPos) {
    celestial.updateTarget(focusPos);
  }

  updateDayNight(0);

  return {
    scene,
    camera,
    renderer,
    groundMeshes,
    resolveNaturalMinionPosition,
    refreshGroundMeshes,
    refreshGroundMeshesIfNeeded,
    pruneNaturalObjects,
    discoveredChunks,
    getStealthOccluders: () => stealthOccluders,
    updateChunksAround,
    updateDistantTerrainFade,
    updateSunTarget,
    updateDayNight,
    getWorldTime,
    setWorldTime,
    setDayLengthMinutes
  };
}
