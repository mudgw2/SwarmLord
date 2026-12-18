import * as THREE from 'three';
import { hashCoords, mulberry32 } from './seed-terrain.js';

export const CHUNK_SIZE = 48;
export const CHUNK_SEGMENTS = 16;
export const LOAD_RADIUS = 1;
export const UNLOAD_RADIUS = 2;

export function chunkKey(cx, cz) {
  return `${cx},${cz}`;
}

export function createWorldStage({ stage, canvas, terrain, onDiscoveryChange }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x141923);
  scene.fog = new THREE.Fog(0x141923, 42, 105);

  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 260);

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

  const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
  const beaconGeo = new THREE.OctahedronGeometry(0.9, 0);

  const loadedChunks = new Map();
  const discoveredChunks = new Set(['0,0']);
  const groundMeshes = [];
  const stealthOccluders = [];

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
      posAttr.setY(i, terrain.getGroundHeight(worldX, worldZ));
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
    const rockCount = 5 + Math.floor(rng() * 6);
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
      const sy = 0.7 + rng() * 1.5;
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

  function updateChunksAround(px, pz) {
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

    if (changed && typeof onDiscoveryChange === 'function') {
      onDiscoveryChange();
    }
  }

  // A complete accelerated 24-hour cycle. One full in-game day takes
  // 24 real minutes by default (one game minute per real second).
  const worldClock = {
    hours: 8,
    dayLengthMinutes: 24,
    skyColor: new THREE.Color(),
    fogColor: new THREE.Color(),
    sunColor: new THREE.Color(),
    hemiSkyColor: new THREE.Color(),
    hemiGroundColor: new THREE.Color(),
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
    dirLight.color.copy(worldClock.sunColor);
    dirLight.intensity = 0.035 + daylight * 1.48;
    hemiLight.intensity = 0.16 + daylight * 0.82;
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
    const hourAngle = (worldClock.hours / 24) * Math.PI * 2 - Math.PI / 2;
    const solarElevation = Math.sin(hourAngle);
    const horizontal = Math.cos(hourAngle);
    const radius = 72;
    dirLight.position.set(
      focusPos.x + horizontal * radius,
      focusPos.y + solarElevation * radius,
      focusPos.z + Math.sin(hourAngle + Math.PI / 3) * radius
    );
    dirLight.target.position.copy(focusPos);
    dirLight.target.updateMatrixWorld();
  }

  updateDayNight(0);

  return {
    scene,
    camera,
    renderer,
    groundMeshes,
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
