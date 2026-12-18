import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { applyMinionFlightMotion, createMinionMorphMesh, gradeFromLevel } from './minionMorphBuilder.js?v=20261218-anatomy3';

export function initAdminMinionPreview(options = {}) {
  const canvas = options.canvas || document.getElementById('admin-minion-preview-canvas');
  if (!canvas) return null;

  const titleEl = options.titleEl || document.getElementById('minion-preview-title');
  const badgeEl = options.badgeEl || document.getElementById('minion-preview-badge');
  const metaEl = options.metaEl || document.getElementById('minion-preview-meta');
  const modelsBaseUrl = options.modelsBaseUrl || '../public/assets/models';

  const idInput = document.getElementById('minion_id');
  const nameInput = document.getElementById('minion_name');
  const typeInput = document.getElementById('minion_type');
  const subTypeInput = document.getElementById('minion_sub_type');
  const roleInput = document.getElementById('minion_role');
  const levelInput = document.getElementById('minion_level');
  const gradeInput = document.getElementById('minion_grade');
  const sourceModeInput = document.getElementById('minion_source_mode');
  const glbPathInput = document.getElementById('minion_glb_path');
  const coatInput = document.getElementById('minion_coat_hex');
  const accentInput = document.getElementById('minion_accent_hex');
  const hpInput = document.getElementById('minion_hp');
  const attackInput = document.getElementById('minion_attack');
  const defenseInput = document.getElementById('minion_defense');
  const speedInput = document.getElementById('minion_speed');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 50);
  camera.position.set(0.55, 0.55, 1.75);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.14, 0);
  controls.enableDamping = true;
  controls.enablePan = false;

  scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.35));
  const keyLight = new THREE.DirectionalLight(0xfff1d0, 1.85);
  keyLight.position.set(2.0, 3.2, 2.5);
  keyLight.castShadow = true;
  scene.add(keyLight);

  const turntable = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.62, 0.04, 28),
    new THREE.MeshStandardMaterial({ color: 0x263244, roughness: 0.6, metalness: 0.15 })
  );
  turntable.position.y = -0.34;
  turntable.receiveShadow = true;
  scene.add(turntable);

  const pivot = new THREE.Group();
  scene.add(pivot);

  let syncToken = 0;
  let previewMesh = null;

  async function renderMinion(spec) {
    const token = ++syncToken;
    const level = Math.max(1, Number(spec.level ?? 1) || 1);
    const grade = String(spec.grade || gradeFromLevel(level)).toUpperCase();
    const type = String(spec.type || 'vermin').toLowerCase();
    const subType = String(spec.sub_type || 'bug').toLowerCase();
    const role = String(spec.role || 'attack').toLowerCase();
    const sourceMode = String(spec.source_mode || 'procedural').toLowerCase();
    const label = String(spec.name || '').trim() || `${subType} (${grade})`;

    if (titleEl) titleEl.textContent = label;
    if (badgeEl) badgeEl.textContent = `${type.toUpperCase()} · ${subType} · ${role} · Grade ${grade}`;
    if (metaEl) {
      const hp = Number(spec.stats?.hp ?? spec.hp ?? 25);
      const atk = Number(spec.stats?.attack ?? spec.attack ?? 6);
      const def = Number(spec.stats?.defense ?? spec.defense ?? 3);
      const spd = Number(spec.stats?.speed ?? spec.speed ?? 7.2);
      metaEl.textContent = `Lv. ${level} (Grade ${grade}) · Mode: ${sourceMode} · HP ${hp} | ATK ${atk} | DEF ${def} | SPD ${spd}`;
    }

    previewMesh = null;
    while (pivot.children.length > 0) {
      pivot.remove(pivot.children[0]);
    }

    const mesh = await createMinionMorphMesh(
      {
        ...spec,
        level,
        grade,
        type,
        sub_type: subType,
        role,
        source_mode: sourceMode,
      },
      { modelsBaseUrl }
    );

    if (token !== syncToken || !mesh) return;

    const box = new THREE.Box3().setFromObject(mesh);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.1);
    const scaleFactor = 0.62 / maxDim;
    mesh.scale.multiplyScalar(scaleFactor);
    mesh.position.sub(center.multiplyScalar(scaleFactor));
    mesh.position.y += 0.08;

    pivot.add(mesh);
    previewMesh = mesh;
  }

  function currentSpec() {
    const lv = Math.max(1, Number(levelInput?.value ?? 1) || 1);
    return {
      id: idInput?.value || '',
      name: nameInput?.value || '',
      type: typeInput?.value || 'vermin',
      sub_type: subTypeInput?.value || 'bug',
      role: roleInput?.value || 'attack',
      level: lv,
      grade: gradeInput?.value || gradeFromLevel(lv),
      source_mode: sourceModeInput?.value || 'procedural',
      glb_path: glbPathInput?.value || '',
      coat_hex: coatInput?.value || '#4b5563',
      accent_hex: accentInput?.value || '#f59e0b',
      stats: {
        hp: Number(hpInput?.value ?? 25),
        attack: Number(attackInput?.value ?? 6),
        defense: Number(defenseInput?.value ?? 3),
        speed: Number(speedInput?.value ?? 7.2),
      },
    };
  }

  function applyGradePreset(targetGrade) {
    const g = String(targetGrade || 'I').toUpperCase();
    const sampleLevelByGrade = { I: 2, II: 6, III: 11, IV: 16 };
    if (gradeInput) gradeInput.value = g;
    if (levelInput && sampleLevelByGrade[g]) {
      levelInput.value = String(sampleLevelByGrade[g]);
    }
    renderMinion(currentSpec());
  }

  function populateFormFromRow(rowEl) {
    const raw = rowEl.getAttribute('data-minion');
    if (!raw) return;
    try {
      const data = JSON.parse(raw);
      if (idInput) idInput.value = data.id || '';
      if (nameInput) nameInput.value = data.name || '';
      if (typeInput) {
        typeInput.value = data.type || 'vermin';
        typeInput.dispatchEvent(new Event('change'));
      }
      if (subTypeInput) subTypeInput.value = data.sub_type || 'bug';
      if (roleInput) roleInput.value = data.role || 'attack';
      if (levelInput) levelInput.value = String(data.level ?? 1);
      if (gradeInput) gradeInput.value = String(data.grade || gradeFromLevel(data.level ?? 1));
      if (sourceModeInput) sourceModeInput.value = data.source_mode || 'procedural';
      if (glbPathInput) glbPathInput.value = data.glb_path || '';
      if (coatInput) coatInput.value = data.coat_hex || '#4b5563';
      if (accentInput) accentInput.value = data.accent_hex || '#f59e0b';
      if (hpInput) hpInput.value = String(data.stats?.hp ?? 25);
      if (attackInput) attackInput.value = String(data.stats?.attack ?? 6);
      if (defenseInput) defenseInput.value = String(data.stats?.defense ?? 3);
      if (speedInput) speedInput.value = String(data.stats?.speed ?? 7.2);

      document.querySelectorAll('.minion-row').forEach((tr) => tr.classList.remove('is-selected'));
      rowEl.classList.add('is-selected');
      renderMinion(data);
    } catch (_) {}
  }

  document.querySelectorAll('.minion-row').forEach((tr) => {
    tr.addEventListener('click', (ev) => {
      if (ev.target.closest('a, button, form')) return;
      populateFormFromRow(tr);
    });
  });

  document.querySelectorAll('[data-morph-grade]').forEach((btn) => {
    btn.addEventListener('click', () => applyGradePreset(btn.getAttribute('data-morph-grade')));
  });

  if (levelInput) {
    levelInput.addEventListener('input', () => {
      const lv = Math.max(1, Number(levelInput.value) || 1);
      if (gradeInput) gradeInput.value = gradeFromLevel(lv);
    });
  }

  [
    idInput, nameInput, typeInput, subTypeInput, roleInput, levelInput, gradeInput,
    sourceModeInput, glbPathInput, coatInput, accentInput, hpInput, attackInput, defenseInput, speedInput,
  ].forEach((el) => {
    if (!el) return;
    el.addEventListener('input', () => renderMinion(currentSpec()));
    el.addEventListener('change', () => renderMinion(currentSpec()));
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

  const firstRow = document.querySelector('.minion-row');
  if (firstRow) {
    populateFormFromRow(firstRow);
  } else {
    renderMinion(currentSpec());
  }

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    pivot.rotation.y += dt * 0.45;
    if (previewMesh) applyMinionFlightMotion(previewMesh, clock.elapsedTime, 1.15);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  return { renderMinion, currentSpec, applyGradePreset };
}