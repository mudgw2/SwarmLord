import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createAvatarInstance } from './avatarFactory.js';
import { createHybridGearMesh } from './gearBuilder.js';

const canvas = document.getElementById('preview-canvas');
const roster = Array.isArray(window.SWARMLORD_ROSTER) ? window.SWARMLORD_ROSTER : [];
const objectCatalog = Array.isArray(window.SWARMLORD_OBJECTS) ? window.SWARMLORD_OBJECTS : [];
const nameEl = document.getElementById('preview-name');
const metaEl = document.getElementById('preview-meta');
const hiddenIdInput = document.getElementById('enter-character-id');
const enterBtn = document.getElementById('enter-world-btn');

const GEAR_SLOTS = ['head', 'torso', 'legs', 'weapon'];

const objectById = new Map();
for (const obj of objectCatalog) {
  if (obj && obj.id) {
    objectById.set(String(obj.id), obj);
  }
}

function findRigBone(root, candidateNames) {
  if (!root || typeof root.getObjectByName !== 'function') return null;
  for (const name of candidateNames) {
    const exact = root.getObjectByName(name);
    if (exact) return exact;
  }
  const lowerTargets = candidateNames.map((n) => n.toLowerCase());
  let matched = null;
  root.traverse((obj) => {
    if (matched || !obj || !obj.name) return;
    const lower = obj.name.toLowerCase();
    if (lowerTargets.some((t) => lower === t || lower.includes(t))) {
      matched = obj;
    }
  });
  return matched;
}

if (canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x141b26);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 1.5, 3.6);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.95, 0);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 1.8;
  controls.maxDistance = 6.5;

  scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.25));
  const keyLight = new THREE.DirectionalLight(0xfff1d0, 1.7);
  keyLight.position.set(2.5, 4.5, 3.0);
  keyLight.castShadow = true;
  scene.add(keyLight);

  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 1.05, 0.12, 32),
    new THREE.MeshStandardMaterial({ color: 0x263042, roughness: 0.65 })
  );
  pedestal.position.y = -0.06;
  pedestal.receiveShadow = true;
  scene.add(pedestal);

  let avatar = null;
  let selectedChar = null;
  let gearSyncToken = 0;
  const slotAnchors = new Map();

  function rebuildSlotAnchors() {
    slotAnchors.clear();
    if (!avatar || !avatar.root) return;

    const headBone = findRigBone(avatar.root, ['head', 'Head', 'mixamorigHead']);
    const torsoBone = findRigBone(avatar.root, ['spine_03', 'spine_02', 'chest', 'Spine2', 'mixamorigSpine2']);
    const legsBone = findRigBone(avatar.root, ['pelvis', 'hips', 'Hips', 'mixamorigHips']);
    const weaponBone = findRigBone(avatar.root, ['hand_r', 'hand_R', 'RightHand', 'mixamorigRightHand']);

    const fallbackSpecs = [
      { slot: 'head', bone: headBone, fallbackPos: [0, 1.58, 0] },
      { slot: 'torso', bone: torsoBone, fallbackPos: [0, 1.22, 0] },
      { slot: 'legs', bone: legsBone, fallbackPos: [0, 0.88, 0] },
      { slot: 'weapon', bone: weaponBone, fallbackPos: [0.42, 1.05, 0.15] },
    ];

    for (const spec of fallbackSpecs) {
      const anchor = new THREE.Group();
      anchor.name = `gear_anchor_${spec.slot}`;
      if (spec.bone) {
        spec.bone.add(anchor);
      } else {
        anchor.position.set(...spec.fallbackPos);
        avatar.root.add(anchor);
      }
      slotAnchors.set(spec.slot, anchor);
    }
  }

  function clearAllGearAnchors() {
    for (const anchor of slotAnchors.values()) {
      while (anchor.children.length > 0) {
        anchor.remove(anchor.children[0]);
      }
    }
  }

  function resolveGearItem(slot, rawValue) {
    if (!rawValue || String(rawValue).toLowerCase() === 'none') {
      return null;
    }
    const strVal = String(rawValue);
    const catalogHit = objectById.get(strVal);
    if (catalogHit) {
      return {
        modelKey: catalogHit.model_key || catalogHit.id,
        coatHex: catalogHit.coat_hex || null,
        accentHex: catalogHit.accent_hex || null,
        glbUrl: catalogHit.glb_url || null,
      };
    }
    return {
      modelKey: strVal,
      coatHex: null,
      accentHex: null,
      glbUrl: null,
    };
  }

  async function applyGearToAvatar(charObj) {
    if (!avatar || !charObj) return;
    if (slotAnchors.size === 0) {
      rebuildSlotAnchors();
    }

    const token = ++gearSyncToken;
    clearAllGearAnchors();

    const gear = charObj.gear && typeof charObj.gear === 'object' ? charObj.gear : {};
    const charCoat = charObj.coat_hex || '#3b5978';
    const charAccent = charObj.accent_hex || '#38bdf8';

    for (const slot of GEAR_SLOTS) {
      const anchor = slotAnchors.get(slot);
      if (!anchor) continue;
      const itemSpec = resolveGearItem(slot, gear[slot]);
      if (!itemSpec) continue;

      const mesh = await createHybridGearMesh({
        slot,
        modelKey: itemSpec.modelKey,
        glbUrl: itemSpec.glbUrl,
        coatHex: itemSpec.coatHex || charCoat,
        accentHex: itemSpec.accentHex || charAccent,
        modelsBaseUrl: './assets/models',
      });

      if (token !== gearSyncToken) return;
      if (mesh) {
        anchor.add(mesh);
      }
    }
  }

  function applyCharToAvatar(charObj) {
    if (!avatar || !charObj) return;
    avatar.applyAppearance({
      archetype: charObj.archetype,
      morality: Number(charObj.morality ?? 0),
      tintHex: charObj.coat_hex || null,
      accentHex: charObj.accent_hex || null,
      idleClip: 'Idle_A',
      moveClip: 'Walk',
    });
    applyGearToAvatar(charObj);
    avatar.setWorldTransform(0, 0, 0, 0);
    avatar.triggerPreviewImpulse(1.0);
  }

  function formatMetaText(charObj) {
    const minionName = charObj.starting_minion && charObj.starting_minion.name
      ? charObj.starting_minion.name
      : 'First Thrall';
    return (
      `${charObj.archetype} · Lv. ${charObj.level} (${charObj.xp} XP) · ` +
      `Morality: ${charObj.morality} · Seed #${charObj.world_seed} · ` +
      `Minion: ${minionName} (${charObj.starting_minions ?? 1}/${charObj.swarm_cap})`
    );
  }

  function selectCharacterById(id) {
    const charObj = roster.find((c) => String(c.id) === String(id)) || roster[0];
    if (!charObj) {
      if (enterBtn) enterBtn.disabled = true;
      return;
    }

    selectedChar = charObj;
    if (enterBtn) enterBtn.disabled = false;
    if (hiddenIdInput) hiddenIdInput.value = charObj.id;
    if (nameEl) nameEl.textContent = charObj.name;
    if (metaEl) metaEl.textContent = formatMetaText(charObj);

    document.querySelectorAll('.char-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.charId === String(charObj.id));
    });

    applyCharToAvatar(charObj);
  }

  document.querySelectorAll('.char-item').forEach((btn) => {
    btn.addEventListener('click', () => selectCharacterById(btn.dataset.charId));
  });

  selectCharacterById(window.SWARMLORD_SELECTED_ID || (roster[0] && roster[0].id));

  const candidateUrls = [
    './assets/models/core-humanoid.glb',
    '../core-humanoid.glb',
    './core-humanoid.glb',
  ];

  async function loadAvatarFromCandidates() {
    let lastErr = null;
    for (const glbUrl of candidateUrls) {
      try {
        const inst = await createAvatarInstance({
          glbUrl,
          idleClip: 'Idle_A',
          moveClip: 'Walk',
          castShadow: true,
          receiveShadow: true,
        });
        return inst;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('Unable to load core-humanoid.glb');
  }

  loadAvatarFromCandidates()
    .then((inst) => {
      avatar = inst;
      scene.add(avatar.root);
      rebuildSlotAnchors();
      if (selectedChar) {
        applyCharToAvatar(selectedChar);
      }
    })
    .catch((err) => {
      console.error('Failed to load core-humanoid.glb in character preview:', err);
    });

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || canvas.clientWidth || 640;
    const h = rect.height || canvas.clientHeight || 360;
    if (w > 0 && h > 0) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }
  }
  window.addEventListener('resize', resize);
  resize();

  window.SwarmlordPreview = {
    setCharacter(charObj) {
      if (charObj && charObj.id !== undefined) {
        const idx = roster.findIndex((c) => String(c.id) === String(charObj.id));
        if (idx >= 0) {
          roster[idx] = { ...roster[idx], ...charObj };
        }
        selectCharacterById(charObj.id);
      } else if (charObj) {
        selectedChar = charObj;
        if (nameEl && charObj.name) nameEl.textContent = charObj.name;
        if (metaEl) metaEl.textContent = formatMetaText(charObj);
        applyCharToAvatar(charObj);
      }
    },
  };

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (avatar) {
      avatar.update(dt, { speed: 0, isGrounded: true });
    }
    controls.update();
    renderer.render(scene, camera);
  }
  animate();
}