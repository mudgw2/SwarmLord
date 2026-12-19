import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';

// Shared inventory preview renderer. A single WebGL context serves all item
// thumbnails and the equipped-avatar preview to avoid exhausting browser limits.
export function createInventoryPreviewRenderer() {
  const gltfLoader = new GLTFLoader();
  const previewAssetCache = new Map();
  let previewRenderer = null;
  let previewScene = null;
  let previewCamera = null;
  
  function fitObjectToPreview(object) {
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    object.position.sub(center);
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    object.scale.multiplyScalar(1.55 / maxDim);
  }
  
  function ensurePreviewRenderer() {
    if (previewRenderer) return;
    // One shared WebGL context for every inventory thumbnail. Creating a renderer
    // for every item repeatedly exhausts the browser's WebGL context limit and
    // can cause the actual world renderer/background to be lost.
    const surface = document.createElement('canvas');
    previewRenderer = new THREE.WebGLRenderer({ canvas: surface, alpha: true, antialias: false, preserveDrawingBuffer: false });
    previewRenderer.setPixelRatio(1);
    previewRenderer.outputColorSpace = THREE.SRGBColorSpace;
    previewScene = new THREE.Scene();
    previewScene.add(new THREE.HemisphereLight(0xffffff, 0x303044, 2.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 4, 5);
    previewScene.add(key);
    previewCamera = new THREE.PerspectiveCamera(34, 1, 0.01, 100);
    previewCamera.position.set(2.4, 1.8, 3.2);
    previewCamera.lookAt(0, 0, 0);
  }
  
  async function getPreviewAsset(url, kind) {
    if (url) {
      if (!previewAssetCache.has(url)) {
        previewAssetCache.set(url, gltfLoader.loadAsync(url).then(g => g.scene).catch(() => null));
      }
      const model = await previewAssetCache.get(url);
      if (model) return model.clone(true);
    }
    return makeProceduralPreview(kind);
  }
  
  function drawObjectToCanvas(canvas, object) {
    ensurePreviewRenderer();
    const width = Number(canvas.width) || 112;
    const height = Number(canvas.height) || 92;
    previewRenderer.setSize(width, height, false);
    previewCamera.aspect = width / height;
    previewCamera.updateProjectionMatrix();
    // SkeletonUtils preserves skinned meshes and their bone bindings; Object3D.clone()
    // alone leaves cloned humanoid previews with broken skinning.
    const clone = skeletonClone(object);
    fitObjectToPreview(clone);
    while (previewScene.children.length > 2) previewScene.remove(previewScene.children[2]);
    previewScene.add(clone);
    previewRenderer.render(previewScene, previewCamera);
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.drawImage(previewRenderer.domElement, 0, 0, width, height);
    previewScene.remove(clone);
  }
  
  // Capture framing from the unequipped base rig once. Equipment can change the
  // rig's bounding box, but must never change the avatar's screen position/scale.
  function createAvatarPreviewFrame(avatarRoot) {
    avatarRoot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(avatarRoot);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const heightWorld = Math.max(size.y, 0.1);
    const fov = 30;
    const distance = (heightWorld * 0.5) / Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * 1.22;
    return {
      center: center.toArray(),
      heightWorld,
      distance,
    };
  }
  
  // Render the dedicated preview rig using immutable framing captured before
  // gear is attached. Only the clothing changes; the avatar/camera never shifts.
  function drawAvatarToCanvas(canvas, avatarRoot, frame) {
    ensurePreviewRenderer();
    const width = Number(canvas.width) || 220;
    const height = Number(canvas.height) || 300;
    previewRenderer.setSize(width, height, false);
    previewCamera.aspect = width / height;
    previewCamera.fov = 30;
    previewCamera.near = 0.01;
    previewCamera.far = 100;
    previewCamera.updateProjectionMatrix();
  
    while (previewScene.children.length > 2) previewScene.remove(previewScene.children[2]);
    avatarRoot.updateMatrixWorld(true);
    const center = new THREE.Vector3(...(frame?.center || [0, 0, 0]));
    const heightWorld = frame?.heightWorld || 1;
    const distance = frame?.distance || 3;
    previewCamera.position.set(center.x + heightWorld * 0.12, center.y + heightWorld * 0.08, center.z + distance);
    previewCamera.lookAt(center.x, center.y, center.z);
    previewScene.add(avatarRoot);
    previewRenderer.render(previewScene, previewCamera);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(previewRenderer.domElement, 0, 0, width, height);
    }
    previewScene.remove(avatarRoot);
    previewCamera.fov = 34;
    previewCamera.position.set(2.4, 1.8, 3.2);
    previewCamera.lookAt(0, 0, 0);
    previewCamera.updateProjectionMatrix();
  }
  
  async function renderModelPreview(canvas, modelUrl, fallbackKind = 'gear') {
    if (!canvas || canvas.dataset.previewStarted) return;
    canvas.dataset.previewStarted = '1';
    try {
      const object = await getPreviewAsset(modelUrl, fallbackKind);
      if (canvas.isConnected) drawObjectToCanvas(canvas, object);
    } catch (err) {
      canvas.classList.add('preview-unavailable');
      console.warn('[inventoryGearUi] Preview render failed:', err);
    }
  }
  
  function makeProceduralPreview(kind) {
    const group = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x9aa6b2, metalness: 0.72, roughness: 0.32 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x79543b, roughness: 0.8 });
    if (kind === 'weapon') {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.25, 0.035), metal); blade.position.y = 0.55; group.add(blade);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.42, 8), wood); grip.position.y = -0.28; group.add(grip);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.07, 0.09), metal); guard.position.y = -0.04; group.add(guard);
    } else {
      const shape = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.9, 0.28), metal); group.add(shape);
    }
    return group;
  }

  return { renderModelPreview, createAvatarPreviewFrame, drawAvatarToCanvas };
}
