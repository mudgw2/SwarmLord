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

  const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
  const beaconGeo = new THREE.OctahedronGeometry(0.9, 0);

  const loadedChunks = new Map();
  const discoveredChunks = new Set(['0,0']);
  const groundMeshes = [];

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

    const rockCount = 5 + Math.floor(rng() * 6);
    for (let i = 0; i < rockCount; i++) {
      const rx = originX + 4 + rng() * (CHUNK_SIZE - 8);
      const rz = originZ + 4 + rng() * (CHUNK_SIZE - 8);
      if (Math.hypot(rx, rz) < 4.5) continue;
      const sy = 0.7 + rng() * 1.5;
      const rock = new THREE.Mesh(rockGeo, rockMat);
      rock.scale.set(0.9 + rng() * 0.5, sy, 0.9 + rng() * 0.5);
      rock.position.set(rx, terrain.getGroundHeight(rx, rz) + 0.5 * sy, rz);
      rock.castShadow = true;
      rock.receiveShadow = true;
      group.add(rock);
    }

    if (cx !== 0 || cz !== 0) {
      const bx = originX + CHUNK_SIZE * 0.5 + (rng() - 0.5) * 14;
      const bz = originZ + CHUNK_SIZE * 0.5 + (rng() - 0.5) * 14;
      const tier = terrain.getDangerTier(bx, bz);
      const beaconMat = new THREE.MeshStandardMaterial({
        color: tier >= 3 ? 0xf87171 : 0x38bdf8,
        emissive: tier >= 3 ? 0x7f1d1d : 0x0c4a6e,
        roughness: 0.35,
        flatShading: true
      });
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.set(bx, terrain.getGroundHeight(bx, bz) + 1.35, bz);
      beacon.castShadow = true;
      group.add(beacon);
    }

    scene.add(group);
    loadedChunks.set(key, { group, groundMesh, biome });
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
        loadedChunks.delete(key);
        const idx = groundMeshes.indexOf(entry.groundMesh);
        if (idx !== -1) groundMeshes.splice(idx, 1);
      }
    }

    if (changed && typeof onDiscoveryChange === 'function') {
      onDiscoveryChange();
    }
  }

  function updateSunTarget(focusPos) {
    dirLight.position.set(focusPos.x + 18, focusPos.y + 28, focusPos.z + 16);
    dirLight.target.position.copy(focusPos);
    dirLight.target.updateMatrixWorld();
  }

  return {
    scene,
    camera,
    renderer,
    groundMeshes,
    discoveredChunks,
    updateChunksAround,
    updateSunTarget
  };
}
