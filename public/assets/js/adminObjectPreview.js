import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createHybridGearMesh } from './gearBuilder.js';

export function initAdminObjectPreview(options = {}) {
  const canvas = options.canvas || document.getElementById('admin-object-preview-canvas');
  if (!canvas) return null;

  const titleEl = options.titleEl || document.getElementById('obj-preview-title');
  const badgeEl = options.badgeEl || document.getElementById('obj-preview-badge');
  const sourceEl = options.sourceEl || document.getElementById('obj-preview-source');
  const modelsBaseUrl = options.modelsBaseUrl || '../public/assets/models';

  const idInput = document.getElementById('obj_id');
  const nameInput = document.getElementById('obj_name');
  const slotInput = document.getElementById('obj_slot');
  const modelInput = document.getElementById('obj_model');
  const coatInput = document.getElementById('obj_coat');
  const accentInput = document.getElementById('obj_accent');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
  camera.position.set(0, 0.35, 1.45);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.05, 0);
  controls.enableDamping = true;
  controls.enablePan = false;

  scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.35));
  const keyLight = new THREE.DirectionalLight(0xfff1d0, 1.8);
  keyLight.position.set(1.8, 3.0, 2.4);
  scene.add(keyLight);

  const turntable = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.5, 0.04, 28),
    new THREE.MeshStandardMaterial({ color: 0x263244, roughness: 0.6, metalness: 0.15 })
  );
  turntable.position.y = -0.34;
  scene.add(turntable);

  const pivot = new THREE.Group();
  scene.add(pivot);

  let syncToken = 0;

  async function renderSelectedObject(spec) {
    const token = ++syncToken;
    const slot = String(spec.slot || 'weapon');
    const modelKey = String(spec.model_key || spec.id || 'staff_wood').trim();
    const coatHex = String(spec.coat_hex || '#3b5978');
    const accentHex = String(spec.accent_hex || '#38bdf8');
    const label = String(spec.name || '').trim() || modelKey;

    if (titleEl) titleEl.textContent = label;
    if (badgeEl) badgeEl.textContent = slot;
    if (sourceEl) sourceEl.textContent = `Model: ${modelKey}`;

    while (pivot.children.length > 0) {
      pivot.remove(pivot.children[0]);
    }

    const mesh = await createHybridGearMesh({
      slot,
      modelKey,
      coatHex,
      accentHex,
      modelsBaseUrl,
    });

    if (token !== syncToken || !mesh) return;

    const box = new THREE.Box3().setFromObject(mesh);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.1);
    const scaleFactor = 0.52 / maxDim;
    mesh.scale.multiplyScalar(scaleFactor);
    mesh.position.sub(center.multiplyScalar(scaleFactor));
    mesh.position.y += 0.05;

    pivot.add(mesh);
  }

  function currentFormSpec() {
    return {
      id: idInput ? idInput.value : '',
      name: nameInput ? nameInput.value : '',
      slot: slotInput ? slotInput.value : 'weapon',
      model_key: modelInput ? modelInput.value : '',
      coat_hex: coatInput ? coatInput.value : '#3b5978',
      accent_hex: accentInput ? accentInput.value : '#38bdf8',
    };
  }

  function populateFormFromRow(rowEl) {
    const rawJson = rowEl.getAttribute('data-obj');
    if (!rawJson) return;
    try {
      const data = JSON.parse(rawJson);
      if (idInput) idInput.value = data.id || '';
      if (nameInput) nameInput.value = data.name || '';
      if (slotInput) slotInput.value = data.slot || 'weapon';
      if (modelInput) modelInput.value = data.model_key || '';
      if (coatInput) coatInput.value = data.coat_hex || '#3b5978';
      if (accentInput) accentInput.value = data.accent_hex || '#38bdf8';

      document.querySelectorAll('.object-row').forEach((tr) => tr.classList.remove('is-selected'));
      rowEl.classList.add('is-selected');
      renderSelectedObject(data);
    } catch (_) {}
  }

  document.querySelectorAll('.object-row').forEach((tr) => {
    tr.addEventListener('click', (ev) => {
      if (ev.target.closest('a, button, form')) return;
      populateFormFromRow(tr);
    });
  });

  [idInput, nameInput, slotInput, modelInput, coatInput, accentInput].forEach((el) => {
    if (!el) return;
    el.addEventListener('input', () => renderSelectedObject(currentFormSpec()));
    el.addEventListener('change', () => renderSelectedObject(currentFormSpec()));
  });

  function resize() {
    const parent = canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  window.addEventListener('resize', resize);
  resize();

  const initialSpec = currentFormSpec();
  if (!initialSpec.model_key) {
    const firstRow = document.querySelector('.object-row');
    if (firstRow) {
      populateFormFromRow(firstRow);
    } else {
      renderSelectedObject({
        slot: 'weapon',
        model_key: 'staff_wood',
        coat_hex: '#6d4c41',
        accent_hex: '#38bdf8',
      });
    }
  } else {
    renderSelectedObject(initialSpec);
  }

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    pivot.rotation.y += dt * 0.45;
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  return { renderSelectedObject, currentFormSpec };
}