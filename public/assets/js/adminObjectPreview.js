// File: public/assets/js/adminObjectPreview.js
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createHybridGearMesh } from './gearBuilder.js';

const loader = new GLTFLoader();
const sceneCache = new Map();
const failedUrlCache = new Set();

function isValidGlbOrGltfBuffer(response, arrayBuffer) {
  if (!response || !response.ok || !arrayBuffer || arrayBuffer.byteLength < 4) {
    return false;
  }
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/json')) {
    return false;
  }
  const bytes = new Uint8Array(arrayBuffer);
  // Binary glTF (.glb) starts with ASCII "glTF"
  if (bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46) {
    return true;
  }
  // ASCII glTF (.gltf) starts with '{'
  const textHead = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 64)).trimStart();
  return textHead.startsWith('{');
}

function loadGlbSceneOnce(url) {
  const cleanUrl = String(url || '').trim().replace(/\\/g, '/');
  if (!cleanUrl || failedUrlCache.has(cleanUrl)) {
    return Promise.resolve(null);
  }
  if (!sceneCache.has(cleanUrl)) {
    const p = (async () => {
      try {
        const res = await fetch(cleanUrl, { method: 'GET', cache: 'no-store' });
        if (!res.ok) {
          failedUrlCache.add(cleanUrl);
          return null;
        }
        const buf = await res.arrayBuffer();
        if (!isValidGlbOrGltfBuffer(res, buf)) {
          failedUrlCache.add(cleanUrl);
          return null;
        }
        return await new Promise((resolve) => {
          loader.parse(
            buf,
            '',
            (gltf) => resolve(gltf && gltf.scene ? gltf.scene : null),
            () => resolve(null)
          );
        });
      } catch {
        failedUrlCache.add(cleanUrl);
        return null;
      }
    })();
    sceneCache.set(cleanUrl, p);
  }
  return sceneCache.get(cleanUrl);
}

export function initAdminObjectPreview(config = {}) {
  const canvasId = config.canvasId || 'obj-preview-canvas';
  const statusId = config.statusId || 'obj-preview-status';
  const sourceId = config.sourceId || 'obj-preview-source';

  const canvas = document.getElementById(canvasId);
  const statusEl = document.getElementById(statusId);
  const sourceEl = document.getElementById(sourceId);

  if (!canvas) {
    return {
      updatePreview: async () => {},
      dispose: () => {},
    };
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0f172a);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 100);
  camera.position.set(0, 0.35, 1.45);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.target.set(0, 0.05, 0);
  controls.update();

  scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 1.2));
  const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.6);
  keyLight.position.set(2.5, 4, 3);
  keyLight.castShadow = true;
  scene.add(keyLight);

  const grid = new THREE.GridHelper(2.4, 12, 0x334155, 0x1e293b);
  grid.position.y = -0.45;
  scene.add(grid);

  const subjectGroup = new THREE.Group();
  scene.add(subjectGroup);

  let currentMesh = null;
  let renderToken = 0;

  function setStatus(text, ok = true) {
    if (statusEl) {
      statusEl.textContent = text;
      statusEl.className = ok ? 'small text-success' : 'small text-warning';
    }
  }

  function setSource(text) {
    if (sourceEl) {
      sourceEl.textContent = text;
    }
  }

  function fitSubject(obj) {
    obj.position.set(0, 0, 0);
    obj.rotation.set(0, 0, 0);
    obj.scale.setScalar(1);
    obj.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(obj);
    if (!box.isEmpty()) {
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      const targetSize = 0.72;
      const scale = targetSize / maxDim;
      obj.scale.setScalar(scale);
      obj.position.sub(center.multiplyScalar(scale));
    }
  }

  async function updatePreview(item = {}) {
    const token = ++renderToken;
    setStatus('Updating preview...', true);

    const rawUrl = String(item.glb_url || item.glb_path || '').trim().replace(/\\/g, '/');
    const gltfScene = rawUrl ? await loadGlbSceneOnce(rawUrl) : null;

    if (token !== renderToken) return;

    const mesh = await createHybridGearMesh({
      slot: item.slot || 'weapon',
      modelKey: item.model_key || item.id || '',
      glbUrl: rawUrl || null,
      gltfScene,
      coatHex: item.coat_hex || '#3b5978',
      accentHex: item.accent_hex || '#38bdf8',
    });

    if (token !== renderToken) return;

    if (currentMesh && currentMesh.parent) {
      currentMesh.parent.remove(currentMesh);
    }
    currentMesh = mesh;
    fitSubject(currentMesh);
    subjectGroup.add(currentMesh);

    const src = currentMesh.userData?.gearSource === 'glb'
      ? `GLB (${currentMesh.userData.gearUrl || 'loaded'})`
      : 'Procedural Fallback';
    setSource(src);
    setStatus(`Preview ready: ${item.name || item.model_key || item.slot || 'Object'}`, true);
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  window.addEventListener('resize', resize);
  resize();

  let rafId = 0;
  function animate() {
    rafId = requestAnimationFrame(animate);
    subjectGroup.rotation.y += 0.008;
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  return {
    updatePreview,
    dispose() {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      controls.dispose();
      renderer.dispose();
    },
  };
}