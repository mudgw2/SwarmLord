// File: public/assets/js/world/swarm-sim.js
import * as THREE from 'three';
import { createAvatarInstance } from '../avatarFactory.js?v=20261219-universal-rig-adapter-1';
import { attachPlayerGear, updatePlayerGearSecondaryMotion } from '../avatarGear.js?v=20261218-hood-drape-mask-1';
import { createRallyAndCamera } from './rally-camera.js?v=20261218-showcase-input-toggle-1';
import { createTrainingDummy } from './combat.js';
import {
  applyMinionFlightMotion,
  createMinionMorphMesh,
  getFlightAltitudeOffset,
  gradeFromLevel,
  isFlyingMinionSpec,
} from '../minionMorphBuilder.js?v=20261218-anatomy4';

export const MAX_TEST_MINIONS = 5000;
const GRID_CELL_SIZE = 1.4;
const GRID_INV_CELL = 1 / GRID_CELL_SIZE;
const HASH_TABLE_SIZE = 16384;
const HASH_MASK = HASH_TABLE_SIZE - 1;

// Skeletal animation is more expensive than moving a minion's root transform.
// Keep nearby characters responsive, but reduce mixer work as they recede.
const MINION_ANIMATION_LOD = [
  { maxDistanceSq: 20 * 20, interval: 0 },
  { maxDistanceSq: 45 * 45, interval: 1 / 30 },
  { maxDistanceSq: 85 * 85, interval: 1 / 15 },
  { maxDistanceSq: 140 * 140, interval: 1 / 10 },
  { maxDistanceSq: Infinity, interval: 1 / 6 },
];

const SQUAD_FOUR_OFFSETS = [
  { x: -0.55, z: -0.55 },
  { x: 0.55, z: -0.55 },
  { x: -0.55, z: 0.55 },
  { x: 0.55, z: 0.55 },
];

export function createSwarmSimulation({
  scene,
  camera,
  canvas,
  groundMeshes,
  getStealthOccluders = null,
  collisionWorld = null,
  combatants = [],
  terrain,
  initialPos,
  minionCountInput,
  applyMinionCountBtn,
  add100MinionsBtn,
  rallyResetBtn,
  onMinionCountChange,
  onRallyChange,
  characterConfig = null,
  minionCatalog = null,
  modelsBaseUrl = './assets/models',
  glbUrl = './assets/models/core-humanoid.glb',
  minionGlbUrl = './assets/models/core-humanoid.glb',
  initialDisengagedTypes = [],
  enableInput = true,
  showTrainingDummy = true,
  externalPlayerMotion = false,
  minionCollisionWorld = null,
}) {
  characterConfig = characterConfig || {};
  if (!characterConfig.gear || typeof characterConfig.gear !== 'object') characterConfig.gear = {};
  const morality = Number(characterConfig?.morality ?? 0);
  const coatHex = String(characterConfig?.coat_hex || '#4b5563');
  const accentHex = String(characterConfig?.accent_hex || '#f59e0b');

  const catalogList = Array.isArray(minionCatalog)
    ? minionCatalog
    : minionCatalog && typeof minionCatalog === 'object'
      ? Object.values(minionCatalog)
      : [];

  const disengagedMinionTypes = new Set(
    Array.isArray(initialDisengagedTypes)
      ? initialDisengagedTypes.map((t) => String(t).toLowerCase().trim()).filter(Boolean)
      : []
  );

  const playerGroup = new THREE.Group();
  const fallbackMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 1.6, 7),
    new THREE.MeshStandardMaterial({
      color: coatHex,
      roughness: 0.45,
      flatShading: true,
    })
  );
  fallbackMesh.position.y = 0.8;
  fallbackMesh.castShadow = true;
  playerGroup.add(fallbackMesh);

  const startX = Number(initialPos?.x) || 0;
  const startZ = Number(initialPos?.z) || 0;
  playerGroup.position.set(startX, terrain.getGroundHeight(startX, startZ), startZ);
  scene.add(playerGroup);

  const trainingDummy = createTrainingDummy(scene, terrain, startX, startZ + 3.1);
  if (!showTrainingDummy && trainingDummy.root) trainingDummy.root.visible = false;
  const combatStatus = document.getElementById('hud-combat');
  const stealthStatus = document.getElementById('hud-stealth');
  let activeAttack = null;
  let attackCooldown = 0;
  let stealthUpdateAccumulator = 0;

  function setCombatStatus(message, isHit = false) {
    if (!combatStatus) return;
    combatStatus.textContent = message;
    combatStatus.style.color = isHit ? '#4ade80' : '#fbbf24';
  }

  function beginPlayerAttack() {
    if (attackCooldown > 0 || activeAttack) return;
    if (!playerAvatar) {
      setCombatStatus('Combat: avatar is still loading');
      return;
    }
    const weaponId = String(characterConfig?.gear?.weapon || '');
    const attack = playerAvatar.playAttackAnimation?.(weaponId);
    if (!attack) {
      setCombatStatus('Combat: no attack animation found in avatar GLB');
      return;
    }
    activeAttack = { ...attack, elapsed: 0, hitChecked: false };
    attackCooldown = 0.28;
    setCombatStatus(`Swing: ${attack.clipName} · Dummy ${trainingDummy.hp}/${trainingDummy.maxHp} HP`);
  }

  function onCombatKeyDown(event) {
    const tag = event.target?.tagName;
    if (event.code !== 'KeyF' || event.repeat || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    event.preventDefault();
    beginPlayerAttack();
  }

  function onCombatMouseDown(event) {
    if (event.button !== 0) return;
    // A normal Mouse 1 click is the swarm ground-command. Mouse 1 while
    // Mouse 2 is held remains the deliberate attack input.
    if ((event.buttons & 2) === 0) return;
    event.preventDefault();
    beginPlayerAttack();
  }

  if (enableInput) {
    window.addEventListener('keydown', onCombatKeyDown);
    canvas?.addEventListener('mousedown', onCombatMouseDown);
  }

  let playerAvatar = null;
  let showcaseMotion = null;
  let activePlayerFurnitureInteraction = null;
  let playerBuildToken = 0;
  let playerGearRefreshToken = 0;
  const playerCreationToken = playerBuildToken;
  const resolvePlayerGlbUrl = (config = characterConfig) =>
    String(config?.model_asset_url || config?.model_glb_url || config?.glb_url || config?.avatar_glb || glbUrl);
  let activePlayerGlbUrl = resolvePlayerGlbUrl();

  createAvatarInstance({
    glbUrl: activePlayerGlbUrl,
    archetype: characterConfig?.archetype || 'Broodbinder',
    morality,
    tintHex: coatHex,
    accentHex,
    idleClip: 'Idle_A',
    moveClip: 'Walk',
    castShadow: true,
    receiveShadow: true,
  })
    .then(async (inst) => {
      if (playerCreationToken !== playerBuildToken) {
        inst.dispose?.();
        return;
      }
      playerAvatar = inst;
      if (typeof playerAvatar.applyAppearance === 'function') {
        playerAvatar.applyAppearance({
          archetype: characterConfig?.archetype || 'Broodbinder',
          morality,
          tintHex: coatHex,
          accentHex,
          idleClip: 'Idle_A',
          moveClip: 'Walk',
        });
      }
      await attachPlayerGear(playerAvatar, characterConfig);
      playerGroup.remove(fallbackMesh);
      fallbackMesh.geometry.dispose();
      fallbackMesh.material.dispose();
      playerGroup.add(playerAvatar.root);
    })
    .catch((err) => {
      console.warn('Player GLB load failed, keeping fallback mesh:', err);
    });

  const rallyAndCamera = createRallyAndCamera({
    scene,
    camera,
    canvas,
    groundMeshes,
    terrain,
    playerGroup,
    collisionWorld,
    rallyResetBtn,
    onRallyChange,
    onJumpStart: () => {
      playerAvatar?.triggerJumpAnimation?.();
    },
    onFurnitureInteraction: (interaction) => {
      if (!playerAvatar) return false;
      activePlayerFurnitureInteraction = { ...interaction, elapsed: 0,
        armBaseX: playerAvatar.bones?.upperarm_r?.rotation.x || 0,
        armBaseZ: playerAvatar.bones?.upperarm_r?.rotation.z || 0,
        forearmBaseX: playerAvatar.bones?.lowerarm_r?.rotation.x || 0 };
      playerGroup.position.set(interaction.x, terrain.getGroundHeight(interaction.x, interaction.z), interaction.z);
      playerGroup.rotation.y = interaction.yaw;
      const names = playerAvatar.getAnimationNames?.() || [];
      const pattern = interaction.type === 'sleep'
        ? /sleep|lying|lie.?down|lay.?down|resting/i
        : /sit|sitting|chair/i;
      const candidates = names.filter(name => pattern.test(name));
      candidates.sort((a, b) => {
        const score = name => {
          let value = 0;
          if (interaction.type === 'sit' && /(idle|loop|hold|sitting)/i.test(name)) value += 5;
          if (/(down|start|transition)/i.test(name)) value -= 4;
          if (interaction.type === 'sleep' && /(sleep|rest|lying)/i.test(name)) value += 4;
          return value;
        };
        return score(b) - score(a);
      });
      const clip = candidates[0];
      if (clip) {
        // Keep the rig root at floor level. The previous +0.43m offset was
        // additive to the bed's own raised mattress and visibly lifted the
        // entire avatar above the sleeping surface.
        // These values are measured from the building's finished ground datum:
        // mattress top = 0.505m; hut stool top = 0.635m; hall bench top = 0.685m.
        // Keep the rig root at the furniture surface so authored sit/lie poses
        // do not hover above or sink through the mesh.
        playerAvatar.root.position.y = interaction.type === 'sleep'
          ? Number(interaction.bedSurfaceY ?? 0.505)
          : Number(interaction.seatHeight ?? 0.575);
        const loopingSleepIdle = interaction.type === 'sleep' && /(idle|loop|resting)/i.test(clip);
        playerAvatar.playAnimation(clip, {
          loop: loopingSleepIdle,
          fadeDuration: 0.22,
          restart: true
        });
      } else {
        console.warn('[PlayerInteraction] No matching authored pose animation found:', interaction.type, names);
      }
      if (interaction.type === 'sleep') {
        activePlayerFurnitureInteraction.blanket = collisionWorld?.createBedBlanket?.(interaction) || null;
      }
      return true;
    },
    enableInput,
    onFurnitureWake: () => {
      if (!activePlayerFurnitureInteraction) return;
      const interaction = activePlayerFurnitureInteraction;
      if (interaction.blanket?.mesh) {
        const blanketMesh = interaction.blanket.mesh;
        // A brief outward/upward flick reads as the blanket being tossed
        // aside; the bed-owned transient is then disposed rather than saved.
        blanketMesh.position.x += 0.38;
        blanketMesh.position.y += 0.18;
        blanketMesh.rotation.z = -0.58;
        setTimeout(() => collisionWorld?.removeBedBlanket?.(interaction.blanket), 380);
      }
      activePlayerFurnitureInteraction = null;
      if (playerAvatar) {
        playerAvatar.root.position.y = 0;
        playerAvatar.playAnimation('Idle_A', { loop: true, fadeDuration: 0.22, restart: true });
      }
    },
  });

  const pyramidFallbackGeo = new THREE.ConeGeometry(0.35, 0.85, 4);
  const pyramidFallbackMatCache = new Map();

  function getMinionTypeKey(spec) {
    return String(spec?.sub_type || spec?.subType || spec?.type || 'bug').toLowerCase().trim();
  }

  function findMatchingCatalogEntry(spec) {
    if (!spec || catalogList.length === 0) return null;
    const definitionId = String(
      spec.definition_id || spec.minion_definition_id || spec.spec_id || spec.id || ''
    ).trim();
    if (definitionId) {
      const byId = catalogList.find((m) => m && String(m.id || '').trim() === definitionId);
      if (byId) return byId;
    }

    const specType = String(spec.type || '').toLowerCase().trim();
    const specSub = String(spec.sub_type || spec.subType || '').toLowerCase().trim();
    if (!specType || !specSub) return null;

    // Legacy roster entries may not have a definition ID. Only map by visual
    // identity when the full model signature is unambiguous; never pick an
    // arbitrary first definition just because two minions share a species.
    const sameSpecies = catalogList.filter((m) =>
      m &&
      String(m.type || '').toLowerCase().trim() === specType &&
      String(m.sub_type || m.subType || '').toLowerCase().trim() === specSub
    );
    if (sameSpecies.length === 1) return sameSpecies[0];

    const signature = (entry) => [
      entry.role || 'attack',
      String(entry.source_mode || 'procedural').toLowerCase(),
      String(entry.glb_path || '').trim(),
      String(entry.coat_hex || '').toLowerCase(),
      String(entry.accent_hex || '').toLowerCase(),
    ].join('|');
    const wanted = signature(spec);
    const exact = sameSpecies.filter((entry) => signature(entry) === wanted);
    return exact.length === 1 ? exact[0] : null;
  }

  function isMinionDisengaged(spec) {
    if (!spec) return false;
    const typeKey = getMinionTypeKey(spec);
    if (disengagedMinionTypes.has(typeKey) || disengagedMinionTypes.has('all')) {
      return true;
    }
    if (spec.source_mode === 'glb' && disengagedMinionTypes.has('glb')) {
      return true;
    }
    const match = findMatchingCatalogEntry(spec);
    if (match) {
      return Boolean(match.disengage_model);
    }
    return Boolean(spec.disengage_model);
  }

  function getPyramidMaterial(hex) {
    const key = String(hex || coatHex).toLowerCase();
    let mat = pyramidFallbackMatCache.get(key);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color: key,
        roughness: 0.55,
        metalness: 0.1,
        flatShading: true,
      });
      pyramidFallbackMatCache.set(key, mat);
    }
    return mat;
  }

  function clearHolderChildren(holder) {
    if (!holder) return;
    while (holder.children.length > 0) {
      holder.remove(holder.children[0]);
    }
  }

  function releaseMinionInstances(rec) {
    if (!Array.isArray(rec?.instancedParts)) return;
    for (const part of rec.instancedParts) {
      part.mesh.setMatrixAt(part.index, hiddenInstanceMatrix);
      part.mesh.instanceMatrix.needsUpdate = true;
      // Return released slots to their geometry/material batch. Without reuse,
      // every Set/reduce cycle permanently consumes instance capacity until the
      // 5,000-slot batch fills, even when only one Soldier remains visible.
      if (part.batch) part.batch.freeIndices.push(part.index);
    }
    rec.instancedParts = null;
    rec._instanceTransformValid = false;
  }

  function getInstancedMaterial(sourceMaterial) {
    const key = [
      sourceMaterial.type,
      sourceMaterial.roughness,
      sourceMaterial.metalness,
      sourceMaterial.flatShading,
      sourceMaterial.side,
      sourceMaterial.transparent,
      sourceMaterial.opacity,
      sourceMaterial.depthWrite,
      sourceMaterial.depthTest,
      sourceMaterial.blending,
      sourceMaterial.alphaTest,
    ].join('|');
    let material = instancedMaterialCache.get(key);
    if (!material) {
      material = sourceMaterial.clone();
      // The original material color is carried by each instance's color
      // attribute, allowing differently colored Admin minions to batch.
      material.color.set(0xffffff);
      instancedMaterialCache.set(key, material);
    }
    return { key, material };
  }

  function updateMinionInstances(rec, dirtyMeshes = null) {
    if (!Array.isArray(rec?.instancedParts)) return;
    instancePosition.set(rec.pos.x, rec.pos.y, rec.pos.z);
    instanceQuaternion.setFromAxisAngle(instanceUpAxis, rec.yaw || 0);
    const visible = !rec.dismissed && rec.holder?.visible !== false;
    const scale = visible ? (rec.scaleFactor || 1) : 0;
    if (rec._instanceTransformValid
      && rec._instanceX === rec.pos.x
      && rec._instanceY === rec.pos.y
      && rec._instanceZ === rec.pos.z
      && rec._instanceYaw === (rec.yaw || 0)
      && rec._instanceScale === scale) return;

    instanceScale.setScalar(scale);
    instanceMatrix.compose(instancePosition, instanceQuaternion, instanceScale);
    for (const part of rec.instancedParts) {
      instancePartMatrix.copy(instanceMatrix).multiply(part.localMatrix);
      part.mesh.setMatrixAt(part.index, instancePartMatrix);
      if (dirtyMeshes) dirtyMeshes.add(part.mesh);
      else part.mesh.instanceMatrix.needsUpdate = true;
    }
    rec._instanceX = rec.pos.x;
    rec._instanceY = rec.pos.y;
    rec._instanceZ = rec.pos.z;
    rec._instanceYaw = rec.yaw || 0;
    rec._instanceScale = scale;
    rec._instanceTransformValid = true;
  }

  async function hydrateInstancedSoldier(rec, token) {
    releaseMinionInstances(rec);
    const spec = rec.spec || {};
    const templateKey = [
      spec.type, spec.sub_type || spec.subType, spec.role, spec.grade,
      spec.level, spec.coat_hex, spec.accent_hex, spec.source_mode,
    ].map((value) => String(value ?? '')).join('|');

    let templatePromise = instancedTemplatePromises.get(templateKey);
    if (!templatePromise) {
      templatePromise = createMinionMorphMesh(spec, {
        modelsBaseUrl,
        motionSeed: 1,
      });
      instancedTemplatePromises.set(templateKey, templatePromise);
    }

    const template = await templatePromise;
    if (token !== buildToken || !rec.holder?.parent || !template) return;
    template.updateMatrixWorld(true);
    const parts = [];
    template.traverse((child) => {
      if (!child.isMesh || !child.geometry || !child.material || Array.isArray(child.material)) return;
      const materialInfo = getInstancedMaterial(child.material);
      const batchKey = `${child.geometry.uuid}|${materialInfo.key}`;
      let batch = instancedBatches.get(batchKey);
      if (!batch) {
        const mesh = new THREE.InstancedMesh(child.geometry, materialInfo.material, MAX_TEST_MINIONS);
        mesh.name = 'SwarmSoldierInstanceBatch';
        mesh.count = 0;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false;
        minionGroup.add(mesh);
        batch = { mesh, nextIndex: 0, freeIndices: [] };
        instancedBatches.set(batchKey, batch);
      }
      const index = batch.freeIndices.length
        ? batch.freeIndices.pop()
        : batch.nextIndex < MAX_TEST_MINIONS
          ? batch.nextIndex++
          : -1;
      if (index < 0) return;
      batch.mesh.count = Math.max(batch.mesh.count, index + 1);
      // Set per-creature color once at allocation time. Transform updates do
      // not need to touch this attribute, keeping the hot frame loop lean.
      batch.mesh.setColorAt(index, child.material.color);
      if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
      parts.push({
        mesh: batch.mesh,
        batch,
        index,
        localMatrix: child.matrixWorld.clone(),
      });
    });
    rec.instancedParts = parts;
    updateMinionInstances(rec);
  }

  function resolveSwarmSpec(index, saved = null) {
    const starter = characterConfig?.starting_minion || {};
    const savedSpec = saved?.spec && typeof saved.spec === 'object' ? saved.spec : null;
    let baseEntry = null;

    if (saved) {
      // Admin definitions are the single source of truth for creature models.
      // Resolve the saved roster's definition ID against the current catalog
      // first, so edits to geometry source, species, grade, role and colors
      // immediately apply to existing minions on their next world load.
      if (savedSpec) baseEntry = findMatchingCatalogEntry(savedSpec);
      if (!baseEntry) {
        const definitionId = String(
          saved.definition_id || saved.minion_definition_id || saved.spec_id || saved.minion_id || ''
        ).trim();
        if (definitionId) {
          baseEntry = catalogList.find((entry) => String(entry?.id || '').trim() === definitionId) || null;
        }
      }

      // Older roster records have no definition ID. Preserve their own saved
      // spec if the catalog cannot identify one safely; only use legacy stat
      // matching when there is no saved spec at all.
      if (!baseEntry && !savedSpec) {
        const savedHp = Number(saved.max_hp ?? saved.maxHp ?? 0);
        const savedAttack = Number(saved.damage ?? 0);
        const savedSpeed = Number(saved.speed ?? 0);
        baseEntry = catalogList.find((entry) => {
          const stats = entry?.stats || {};
          return Number(stats.hp) === savedHp
            && Number(stats.attack) === savedAttack
            && Math.abs(Number(stats.speed) - savedSpeed) < 0.011;
        }) || null;
      }
      if (!baseEntry) baseEntry = savedSpec;
      if (!baseEntry) baseEntry = starter;
    } else {
      // Development-only test population retains deterministic catalog cycling.
      baseEntry = index === 0 || catalogList.length === 0
        ? starter
        : catalogList[index % catalogList.length];
    }

    const lv = Math.max(
      1,
      Number(baseEntry?.level ?? starter.level ?? characterConfig?.level ?? 1) || 1
    );

    return {
      ...(baseEntry || {}),
      id: baseEntry?.id || savedSpec?.id || `minion_${index + 1}`,
      type: baseEntry?.type || starter.type || 'vermin',
      sub_type: baseEntry?.sub_type || baseEntry?.subType || starter.sub_type || starter.subType || 'bug',
      // Creature combat role/type are independent from roster rank (Hero/Soldier).
      role: baseEntry?.role || 'attack',
      level: lv,
      grade: baseEntry?.grade || gradeFromLevel(lv),
      source_mode: baseEntry?.source_mode || starter.source_mode || 'procedural',
      glb_path: baseEntry?.glb_path || starter.glb_path || '',
      coat_hex: baseEntry?.coat_hex || starter.coat_hex || coatHex,
      accent_hex: baseEntry?.accent_hex || starter.accent_hex || accentHex,
      disengage_model: Boolean(baseEntry?.disengage_model ?? starter.disengage_model),
      stats: { ...(baseEntry?.stats || {}) },
    };
  }

  function computeMinionAltitude(rec, groundY, timeSec) {
    if (!rec.isFlying) return groundY;
    const baseLift = rec.flightLift || 0.95;
    const bob = Math.sin(timeSec * rec.bobFreq + rec.bobPhase) * rec.bobAmp;
    return groundY + baseLift + bob;
  }

  const minionGroup = new THREE.Group();
  scene.add(minionGroup);

  // Ordinary procedural soldiers share geometry/material batches. Heroes,
  // flying units, and authored GLB models retain their individual scene graphs.
  const instancedTemplatePromises = new Map();
  const instancedBatches = new Map();
  // Reuse the dirty-batch collection rather than allocating a Set every frame.
  const dirtyInstancedMeshes = new Set();
  // Instance colors let creatures with the same anatomy share a GPU batch
  // even when their Admin definitions use different coat/accent colors.
  const instancedMaterialCache = new Map();
  const instancePosition = new THREE.Vector3();
  const instanceQuaternion = new THREE.Quaternion();
  const instanceUpAxis = new THREE.Vector3(0, 1, 0);
  const instanceScale = new THREE.Vector3();
  const instanceMatrix = new THREE.Matrix4();
  const instancePartMatrix = new THREE.Matrix4();
  const hiddenInstanceMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  const minions = [];
  const savedMinionRoster = Array.isArray(characterConfig.minion_roster)
    ? characterConfig.minion_roster
        .filter((entry) => {
          if (!entry || typeof entry !== 'object') return false;
          // The player title is the only legacy pseudo-minion removed here.
          // Do not reserve a real minion ID: minion_hero_1 may be a valid roster ID.
          return String(entry.name || '').trim().toLowerCase() !== 'swarm commander';
        })
        .map((entry) => ({
          ...entry,
          rank: entry.rank === 'hero' || entry.rank === 'commander' ? 'hero' : 'soldier',
          leader_id: entry.leader_id ?? entry.commander_id ?? null,
        }))
        .map(({ commander_id, ...entry }) => entry)
    : [];
  const savedById = new Map(savedMinionRoster.map((entry) => [String(entry.id || ''), entry]));
  for (const entry of savedMinionRoster) {
    if (entry.rank === 'hero') {
      entry.leader_id = null;
      continue;
    }
    const leader = entry.leader_id ? savedById.get(String(entry.leader_id)) : null;
    if (!leader || leader.rank !== 'hero' || leader.id === entry.id) entry.leader_id = null;
  }
  // Keep persistence and management views in their original roster order.
  characterConfig.minion_roster = savedMinionRoster;

  // The live formation is ordered with available minions first. A dismissed
  // roster entry must not consume a low development Set count while hiding
  // the only minion the player expects to see (especially Set 1).
  // Dismissed entries remain in the roster and are still included when the
  // requested live count is large enough to include them.
  const simulationMinionRoster = [
    ...savedMinionRoster.filter((entry) => !Boolean(entry.dismissed)),
    ...savedMinionRoster.filter((entry) => Boolean(entry.dismissed)),
  ];
  // Set is an explicit development population override. In that mode every
  // rendered record is a fresh temporary test spawn, never a saved roster unit.
  let developmentTestPopulation = false;
  const squads = [];
  let activeMinionCount = 0;
  let buildToken = 0;
  let elapsedTimeSec = 0;
  let stepCounter = 0;

  const cellHead = new Int32Array(HASH_TABLE_SIZE).fill(-1);
  const cellNext = new Int32Array(MAX_TEST_MINIONS);
  const dirtyBuckets = new Int32Array(MAX_TEST_MINIONS);
  const followerOrderByIndex = new Int32Array(MAX_TEST_MINIONS);

  function hashCell(gx, gz) {
    return ((gx * 73856093) ^ (gz * 19349663)) & HASH_MASK;
  }

  function ensureSquad(squadIndex) {
    while (squads.length <= squadIndex) {
      const idx = squads.length;
      const ang = idx * 2.39996;
      const rad = 3.2 + Math.sqrt(idx + 1) * 1.15;
      const sx = playerGroup.position.x + Math.cos(ang) * rad;
      const sz = playerGroup.position.z + Math.sin(ang) * rad;
      const sy = terrain.getGroundHeight(sx, sz);
      squads.push({
        id: `squad_${idx + 1}`,
        index: idx,
        pos: new THREE.Vector3(sx, sy, sz),
        lastGroundX: sx,
        lastGroundZ: sz,
        vel: new THREE.Vector3(),
        yaw: ang,
        speed: 7.2,
      });
    }
    return squads[squadIndex];
  }

  function createMinionRecord(index) {
    const saved = developmentTestPopulation ? null : (simulationMinionRoster[index] || null);
    const spec = resolveSwarmSpec(index, saved);
    const isHero = saved?.rank === 'hero';
    const isFlying = isFlyingMinionSpec(spec);
    const seedVal = index * 13.7 + 3.14;
    const flightLift = getFlightAltitudeOffset(spec, seedVal);
    const bobPhase = (Math.sin(seedVal * 5.13) * 0.5 + 0.5) * Math.PI * 2;
    const bobFreq = 3.2 + (Math.sin(seedVal * 9.71) * 0.5 + 0.5) * 2.6;
    const bobAmp = 0.08 + (Math.sin(seedVal * 15.37) * 0.5 + 0.5) * 0.14;

    // Hierarchy relationships now determine formation anchors; no fixed-size squads are created.
    const squadIndex = -1;
    const squadSlot = -1;
    const squad = null;

    const ang = index * 2.39996;
    const spawnRadius = isHero ? 1.65 : 3.0 + Math.sqrt(index) * 0.22;
    const mx = playerGroup.position.x + Math.cos(ang) * spawnRadius;
    const mz = playerGroup.position.z + Math.sin(ang) * spawnRadius;
    const groundY = terrain.getGroundHeight(mx, mz);
    const my = isFlying ? groundY + flightLift : groundY;

    if (squad) {
      squad.speed = Number(spec.stats?.speed ?? squad.speed ?? 7.2);
    }

    const holder = new THREE.Group();
    holder.position.set(mx, my, mz);
    holder.rotation.y = ang;
    minionGroup.add(holder);

    holder.visible = !Boolean(saved?.dismissed);
    let stableId = String(saved?.id || `test_spawn_${index + 1}`);
    if (!saved) {
      const usedIds = new Set(savedMinionRoster.map((entry) => String(entry.id || '')));
      for (const existing of minions) usedIds.add(String(existing.id));
      const baseId = stableId;
      let suffix = 1;
      while (usedIds.has(stableId)) stableId = `${baseId}_${suffix++}`;
    }
    return {
      id: stableId,
      is_test_minion: !saved,
      name: String(saved?.name || (isHero ? `Hero ${index + 1}` : `Soldier ${index + 1}`)),
      rank: isHero ? 'hero' : 'soldier',
      leader_id: isHero ? null : (saved?.leader_id || null),
      dismissed: Boolean(saved?.dismissed),
      slot: index + 1,
      role: isHero ? 'hero' : 'squad',
      squadIndex,
      squadSlot,
      spec,
      isFlying,
      flightLift,
      bobPhase,
      bobFreq,
      bobAmp,
      groundY,
      hp: Number(saved?.hp ?? spec.stats?.hp ?? 26),
      maxHp: Number(saved?.max_hp ?? spec.stats?.hp ?? 26),
      damage: Number(saved?.damage ?? spec.stats?.attack ?? 7),
      speed: Number(saved?.speed ?? spec.stats?.speed ?? 7.2),
      pos: new THREE.Vector3(mx, my, mz),
      lastGroundX: mx,
      lastGroundZ: mz,
      vel: new THREE.Vector3(),
      yaw: ang,
      scaleFactor: 1.0,
      holder,
      morphRoot: null,
      glbAvatar: null,
      animationAccumulator: 0,
    };
  }

  async function hydrateMinionRecord(rec, index, token) {
    if (!rec || !rec.holder) return;
    const isHero = rec.rank === 'hero';
    // Promotion changes roster rank only; creature scale and morphology stay intact.
    const scaleMult = 1.0;

    if (rec.glbAvatar && typeof rec.glbAvatar.dispose === 'function') {
      rec.glbAvatar.dispose();
      rec.glbAvatar = null;
    }
    releaseMinionInstances(rec);
    rec.morphRoot = null;
    clearHolderChildren(rec.holder);

    if (
      minions.length > 1 &&
      !isHero &&
      !rec.isFlying &&
      String(rec.spec?.source_mode || 'procedural').toLowerCase() !== 'glb' &&
      !isMinionDisengaged(rec.spec)
    ) {
      try {
        await hydrateInstancedSoldier(rec, token);
        if (token !== buildToken || rec.instancedParts?.length) return;
      } catch (error) {
        console.warn('[Swarm] Instanced Soldier hydration failed; using visible fallback:', rec.id, error);
      }
    }

    if (isMinionDisengaged(rec.spec)) {
      const pyr = new THREE.Mesh(
        pyramidFallbackGeo,
        getPyramidMaterial(isHero ? rec.spec.accent_hex : rec.spec.coat_hex)
      );
      pyr.position.y = 0.425 * scaleMult;
      pyr.scale.setScalar(scaleMult);
      rec.holder.add(pyr);
      return;
    }

    // Heroes retain their original creature model. A Hero is a roster rank,
    // not a humanoid avatar conversion; authored GLB minion models are still
    // handled by createMinionMorphMesh from the creature's own source_mode.

    try {
      const morphMesh = await createMinionMorphMesh(rec.spec, {
        modelsBaseUrl,
        motionSeed: index + 1,
      });
      if (token !== buildToken || !rec.holder) return;
      if (morphMesh) {
        morphMesh.scale.multiplyScalar(scaleMult);
        rec.morphRoot = morphMesh;
        rec.holder.add(morphMesh);
        return;
      }
    } catch (error) {
      console.warn('[Swarm] Minion model hydration failed; using visible fallback:', rec.id, error);
    }

    // A failed/missing authored or procedural model must never turn a valid
    // roster entry into an invisible minion.
    if (token !== buildToken || !rec.holder) return;
    const fallback = new THREE.Mesh(
      pyramidFallbackGeo,
      getPyramidMaterial(isHero ? rec.spec.accent_hex : rec.spec.coat_hex)
    );
    fallback.position.y = 0.425 * scaleMult;
    fallback.scale.setScalar(scaleMult);
    rec.holder.add(fallback);
    rec.renderFallback = true;
  }

  async function rebuildMinionsToCount(targetCount, forceTestPopulation = developmentTestPopulation) {
    const token = ++buildToken;
    const requestedCount = Number(targetCount);
    // The count controls are an explicit development-only spawn tool.
    // Acquired minions remain the persistent roster; any additional records
    // created here are temporary test minions and are never saved to the roster.
    // The development Set control changes the live test population in either
    // direction. The saved roster remains untouched in characterConfig and is
    // restored on the next world load; reducing this live count is not a roster deletion.
    const clamped = Math.max(
      0,
      Math.min(MAX_TEST_MINIONS, Number.isFinite(requestedCount) ? Math.floor(requestedCount) : 0)
    );
    const populationModeChanged = developmentTestPopulation !== Boolean(forceTestPopulation);
    developmentTestPopulation = Boolean(forceTestPopulation);

    // Switching into development Set mode must replace acquired roster records,
    // not merely resize the array and accidentally reuse a dismissed saved unit.
    if (populationModeChanged) {
      while (minions.length > 0) {
        const removed = minions.pop();
        if (removed?.glbAvatar && typeof removed.glbAvatar.dispose === 'function') removed.glbAvatar.dispose();
        releaseMinionInstances(removed);
        if (removed?.holder?.parent) removed.holder.parent.remove(removed.holder);
      }
    }

    while (minions.length > clamped) {
      const removed = minions.pop();
      if (removed?.glbAvatar && typeof removed.glbAvatar.dispose === 'function') {
        removed.glbAvatar.dispose();
      }
      releaseMinionInstances(removed);
      if (removed?.holder && removed.holder.parent) {
        removed.holder.parent.remove(removed.holder);
      }
    }

    const newlyCreated = [];
    while (minions.length < clamped) {
      const idx = minions.length;
      const rec = createMinionRecord(idx);
      minions.push(rec);
      newlyCreated.push({ rec, idx });
    }

    activeMinionCount = minions.length;
    if (minionCountInput) {
      minionCountInput.value = String(activeMinionCount);
    }
    if (typeof onMinionCountChange === 'function') {
      onMinionCountChange(activeMinionCount);
    }

    for (const item of newlyCreated) {
      if (token !== buildToken) return;
      await hydrateMinionRecord(item.rec, item.idx, token);
    }
  }

  async function refreshMinionModels() {
    const token = ++buildToken;
    for (let i = 0; i < minions.length; i += 1) {
      if (token !== buildToken) return;
      await hydrateMinionRecord(minions[i], i, token);
    }
  }

  // Normal gameplay starts with acquired roster entries only. Additional
  // temporary test spawns happen only when the development count controls are used.
  // The saved roster is the sole source of the normal starting count.
  // Development test counts are changed only through the explicit count controls.
  const startMinionCount = Math.min(MAX_TEST_MINIONS, savedMinionRoster.length);
  activeMinionCount = startMinionCount;
  if (typeof onMinionCountChange === 'function') {
    onMinionCountChange(activeMinionCount);
  }
  rebuildMinionsToCount(startMinionCount);

  if (applyMinionCountBtn && minionCountInput) {
    applyMinionCountBtn.addEventListener('click', () => {
      rebuildMinionsToCount(minionCountInput.value, true);
    });
    minionCountInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        rebuildMinionsToCount(minionCountInput.value, true);
      }
    });
  }

  if (add100MinionsBtn) {
    add100MinionsBtn.addEventListener('click', () => {
      rebuildMinionsToCount(activeMinionCount + 100);
    });
  }

  // Apply the same structure/well collision rules used by the player to
  // minion movement. Try axis-separated motion when a diagonal move hits a wall
  // so followers can slide along the outside instead of getting stuck.
  function resolveMinionMove(fromX, fromZ, toX, toZ, actorRadius = 0.26) {
    const resolver = minionCollisionWorld || collisionWorld;
    if (!resolver?.resolvePosition) return { x: toX, z: toZ, blocked: false };
    const direct = resolver.resolvePosition(fromX, fromZ, toX, toZ, actorRadius);
    if (direct && !direct.blocked) return direct;

    // Look ahead and steer around the obstruction instead of repeatedly
    // walking into it. Try shallow arcs first so followers preserve formation.
    const dx = toX - fromX, dz = toZ - fromZ;
    const distance = Math.hypot(dx, dz);
    if (distance > 1e-4) {
      const length = Math.max(distance, Math.min(1.15, actorRadius * 3.5));
      const angle = Math.atan2(dx, dz);
      const offsets = [0.42, -0.42, 0.78, -0.78, 1.18, -1.18, Math.PI];
      let best = null, bestScore = -Infinity;
      for (const offset of offsets) {
        const heading = angle + offset;
        const candidate = resolver.resolvePosition(
          fromX, fromZ,
          fromX + Math.sin(heading) * length,
          fromZ + Math.cos(heading) * length,
          actorRadius
        );
        if (!candidate || candidate.blocked) continue;
        const movedX = candidate.x - fromX, movedZ = candidate.z - fromZ;
        const moved = Math.hypot(movedX, movedZ);
        if (moved < 0.04) continue;
        const alignment = (movedX * dx + movedZ * dz) / (moved * distance);
        const score = alignment * 2 + moved / length;
        if (score > bestScore) { best = candidate; bestScore = score; }
      }
      if (best) return best;
    }

    // Retain axis sliding as a final fallback for narrow corridors.
    const slideX = resolver.resolvePosition(fromX, fromZ, toX, fromZ, actorRadius);
    const slideZ = resolver.resolvePosition(fromX, fromZ, fromX, toZ, actorRadius);
    const xMoved = slideX && !slideX.blocked ? (slideX.x - fromX) ** 2 : 0;
    const zMoved = slideZ && !slideZ.blocked ? (slideZ.z - fromZ) ** 2 : 0;
    if (xMoved >= zMoved && xMoved > 0) return slideX;
    if (zMoved > 0) return slideZ;
    return { x: fromX, z: fromZ, blocked: true };
  }

  function stepSquadAnchors(dt, tick, target, explicitRally) {
    const squadCount = squads.length;
    if (squadCount === 0) return;

    const minSquadSep = 2.4;
    const minSquadSepSq = minSquadSep * minSquadSep;
    const maxNeighborChecks = squadCount > 300 ? 4 : 6;

    let dirtyCount = 0;
    for (let s = 0; s < squadCount; s += 1) {
      const sq = squads[s];
      const gx = Math.floor(sq.pos.x * GRID_INV_CELL);
      const gz = Math.floor(sq.pos.z * GRID_INV_CELL);
      const h = hashCell(gx, gz);
      if (cellHead[h] === -1) {
        dirtyBuckets[dirtyCount] = h;
        dirtyCount += 1;
      }
      cellNext[s] = cellHead[h];
      cellHead[h] = s;
    }

    for (let s = 0; s < squadCount; s += 1) {
      const sq = squads[s];
      const ang = s * 2.39996;
      const ringRad = (explicitRally ? 1.6 : 2.8) + Math.sqrt(s + 1) * 1.1;
      const goalX = target.x + Math.cos(ang) * ringRad;
      const goalZ = target.z + Math.sin(ang) * ringRad;

      let dirX = goalX - sq.pos.x;
      let dirZ = goalZ - sq.pos.z;
      const distSq = dirX * dirX + dirZ * dirZ;

      if (distSq > 0.09) {
        const invDist = 1 / Math.sqrt(distSq);
        dirX *= invDist;
        dirZ *= invDist;
      } else {
        dirX = 0;
        dirZ = 0;
      }

      const gx = Math.floor(sq.pos.x * GRID_INV_CELL);
      const gz = Math.floor(sq.pos.z * GRID_INV_CELL);
      let checked = 0;
      for (let ox = -1; ox <= 1 && checked < maxNeighborChecks; ox += 1) {
        for (let oz = -1; oz <= 1 && checked < maxNeighborChecks; oz += 1) {
          const h = hashCell(gx + ox, gz + oz);
          let j = cellHead[h];
          while (j !== -1 && checked < maxNeighborChecks) {
            if (j !== s) {
              checked += 1;
              const other = squads[j];
              const sx = sq.pos.x - other.pos.x;
              const sz = sq.pos.z - other.pos.z;
              const dSq = sx * sx + sz * sz;
              if (dSq > 0.0001 && dSq < minSquadSepSq) {
                const dLen = Math.sqrt(dSq);
                const push = (((minSquadSep - dLen) / minSquadSep) * 2.0) / dLen;
                dirX += sx * push;
                dirZ += sz * push;
              }
            }
            j = cellNext[j];
          }
        }
      }

      const steerLen = Math.hypot(dirX, dirZ);
      if (steerLen > 0.02) {
        const speedMult = distSq > 12 ? 1.35 : 1.0;
        const stepSpeed = Math.min(sq.speed * speedMult, steerLen * 4.2);
        sq.vel.x = (dirX / steerLen) * stepSpeed;
        sq.vel.z = (dirZ / steerLen) * stepSpeed;
        const next = resolveMinionMove(sq.pos.x, sq.pos.z,
          sq.pos.x + sq.vel.x * dt, sq.pos.z + sq.vel.z * dt, 0.34);
        sq.pos.x = next.x;
        sq.pos.z = next.z;
        if (next.blocked) { sq.vel.x = 0; sq.vel.z = 0; }
        if ((s + tick) % 2 === 0 || squadCount <= 250) {
          sq.yaw = Math.atan2(sq.vel.x, sq.vel.z);
        }
      } else {
        sq.vel.x *= 0.8;
        sq.vel.z *= 0.8;
      }

      const movedSq =
        (sq.pos.x - sq.lastGroundX) * (sq.pos.x - sq.lastGroundX) +
        (sq.pos.z - sq.lastGroundZ) * (sq.pos.z - sq.lastGroundZ);
      if (movedSq > 0.09 || (s + tick) % 10 === 0) {
        sq.pos.y = terrain.getGroundHeight(sq.pos.x, sq.pos.z);
        sq.lastGroundX = sq.pos.x;
        sq.lastGroundZ = sq.pos.z;
      }
    }

    for (let d = 0; d < dirtyCount; d += 1) {
      cellHead[dirtyBuckets[d]] = -1;
    }
  }

  function step(dt, externalTick = null) {
    const safeDt = Math.min(dt, 0.05);
    stepCounter = typeof externalTick === 'number' ? externalTick : stepCounter + 1;
    elapsedTimeSec += safeDt;

    const playerMove = externalPlayerMotion
      ? (showcaseMotion || { speed: 0, isGrounded: true, isJumping: false, isCrouching: false })
      : rallyAndCamera.stepPlayerAndCamera(safeDt);
    if (playerAvatar) {
      playerAvatar.setStealthDimmed?.(playerMove.isCrouching);
      if (!activePlayerFurnitureInteraction) playerAvatar.setWorldTransform(0, 0, 0, 0);
      playerAvatar.update(safeDt, {
        speed: playerMove.speed,
        isSleeping: activePlayerFurnitureInteraction?.type === 'sleep',
        isFurnitureInteracting: Boolean(activePlayerFurnitureInteraction),
        isGrounded: playerMove.isGrounded,
        isJumping: playerMove.isJumping,
        isCrouching: playerMove.isCrouching,
      });
      if (activePlayerFurnitureInteraction?.type === 'sleep') {
        const sleepState = activePlayerFurnitureInteraction;
        sleepState.elapsed += safeDt;
        const reach = THREE.MathUtils.smoothstep(sleepState.elapsed, 0.18, 1.05);
        // The outside arm reaches back, then draws the bed-owned blanket
        // forward over the torso. These offsets are applied after the
        // authored sleep clip has advanced, so locomotion cannot overwrite them.
        const arm = playerAvatar.bones?.upperarm_r;
        const forearm = playerAvatar.bones?.lowerarm_r;
        if (arm) {
          arm.rotation.x = sleepState.armBaseX - 0.72 * reach;
          arm.rotation.z = sleepState.armBaseZ + 0.34 * reach;
        }
        if (forearm) forearm.rotation.x = sleepState.forearmBaseX - 0.82 * reach;
        if (sleepState.blanket?.mesh) {
          const cover = THREE.MathUtils.smoothstep(sleepState.elapsed, 0.35, 1.25);
          sleepState.blanket.mesh.scale.set(1, 1, Math.max(0.015, cover));
        }
      }
      updatePlayerGearSecondaryMotion(playerAvatar, elapsedTimeSec, playerMove.speed, safeDt);
    }

    trainingDummy.update(safeDt);
    stealthUpdateAccumulator += safeDt;
    if (stealthUpdateAccumulator >= 0.12) {
      const awareness = trainingDummy.updateAwareness({
        playerPosition: playerGroup.position,
        crouching: playerMove.isCrouching,
        speed: playerMove.speed,
        occluders: typeof getStealthOccluders === 'function' ? getStealthOccluders() : [],
        dt: stealthUpdateAccumulator,
      });
      if (stealthStatus) {
        stealthStatus.textContent = awareness.visible
          ? `Exposure to dummy: ${Math.round(awareness.degrees)}°`
          : `Hidden from dummy · ${Math.round(awareness.degrees)}°`;
        stealthStatus.style.color = awareness.degrees >= 120
          ? '#f87171'
          : awareness.degrees >= 55 ? '#fbbf24' : '#4ade80';
      }
      for (const target of combatants) {
        target.updateAwareness?.({
          playerPosition: playerGroup.position,
          crouching: playerMove.isCrouching,
          speed: playerMove.speed,
          occluders: typeof getStealthOccluders === 'function' ? getStealthOccluders() : [],
          dt: stealthUpdateAccumulator,
        });
        target.update?.(stealthUpdateAccumulator);
      }
      if (!playerMove.isCrouching && stealthStatus) stealthStatus.textContent = '';
      stealthUpdateAccumulator = 0;
    }
    attackCooldown = Math.max(0, attackCooldown - safeDt);
    if (activeAttack) {
      activeAttack.elapsed += safeDt;
      const hitMoment = Math.max(0.12, activeAttack.duration * 0.42);
      if (!activeAttack.hitChecked && activeAttack.elapsed >= hitMoment) {
        activeAttack.hitChecked = true;
        const targets = [
          { target: trainingDummy, label: 'Training Dummy' },
          ...combatants.map((target) => ({ target, label: target.label || 'NPC' })),
        ];
        const forwardX = Math.sin(playerGroup.rotation.y);
        const forwardZ = Math.cos(playerGroup.rotation.y);
        let selected = null;
        let selectedDistance = Infinity;
        for (const entry of targets) {
          const target = entry.target;
          if (!target?.position || target.hp <= 0) continue;
          const dx = target.position.x - playerGroup.position.x;
          const dz = target.position.z - playerGroup.position.z;
          const distance = Math.hypot(dx, dz);
          const facingDot = distance > 0.0001 ? (forwardX * dx + forwardZ * dz) / distance : 1;
          if (distance <= 3.85 && facingDot >= 0.45 && distance < selectedDistance) {
            selected = entry; selectedDistance = distance;
          }
        }
        if (selected) {
          const catalog = Array.isArray(window.SWARMLORD_OBJECTS_CATALOG) ? window.SWARMLORD_OBJECTS_CATALOG : [];
          const weapon = catalog.find((item) => item && item.id === String(characterConfig?.gear?.weapon || ''));
          const damage = Math.max(1, 8 + Number(weapon?.stats?.attack || 0));
          const result = selected.target.receiveHit(damage);
          setCombatStatus(`HIT! ${activeAttack.clipName} · ${selected.label} · -${result.damage} · ${result.hp}/${result.maxHp} HP`, true);
        } else {
          setCombatStatus('MISS · no target in reach — face an NPC, animal, or dummy');
        }
      }
      if (activeAttack.elapsed >= activeAttack.duration) activeAttack = null;
    }

    const count = minions.length;
    if (count === 0) return;
    dirtyInstancedMeshes.clear();

    const target = rallyAndCamera.getTargetPosition();
    const minionById = new Map();
    for (const m of minions) minionById.set(m.id, m);

    // Formation order is only a per-step integer. Avoid allocating a Map entry
    // and a temporary follower array for every minion on every simulation tick.
    const followerCounts = new Map();
    for (let i = 0; i < count; i += 1) {
      const m = minions[i];
      if (m.dismissed) continue;
      const leader = m.leader_id ? minionById.get(m.leader_id) : null;
      const leaderKey = leader && !leader.dismissed ? leader.slot : 0;
      const order = followerCounts.get(leaderKey) || 0;
      followerOrderByIndex[i] = order;
      followerCounts.set(leaderKey, order + 1);
    }

    for (let i = 0; i < count; i += 1) {
      const m = minions[i];
      if (m.dismissed) {
        if (m.holder) m.holder.visible = false;
        updateMinionInstances(m, dirtyInstancedMeshes);
        continue;
      }
      if (m.holder) m.holder.visible = true;

      const leader = m.leader_id ? minionById.get(m.leader_id) : null;
      const followsLeader = Boolean(leader && !leader.dismissed);
      const anchorX = followsLeader ? leader.pos.x : target.x;
      const anchorZ = followsLeader ? leader.pos.z : target.z;
      const formationIndex = followerOrderByIndex[i] || 0;
      const angle = formationIndex * 2.39996;
      const radiusBase = m.rank === 'hero' ? 1.85 : 1.15;
      const radiusStep = m.rank === 'hero' ? 0.56 : 0.42;
      const ringRadius = radiusBase + Math.sqrt(formationIndex) * radiusStep;
      const goalX = anchorX + Math.cos(angle) * ringRadius;
      const goalZ = anchorZ + Math.sin(angle) * ringRadius;
      const dx = goalX - m.pos.x;
      const dz = goalZ - m.pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 0.12) {
        const stepSpeed = Math.min(m.speed * 1.12, dist * 4.5);
        m.vel.x = (dx / dist) * stepSpeed;
        m.vel.z = (dz / dist) * stepSpeed;
        const next = resolveMinionMove(m.pos.x, m.pos.z,
          m.pos.x + m.vel.x * safeDt, m.pos.z + m.vel.z * safeDt, m.rank === 'soldier' ? 0.22 : 0.28);
        m.pos.x = next.x;
        m.pos.z = next.z;
        if (next.blocked) { m.vel.x = 0; m.vel.z = 0; }
        m.yaw = Math.atan2(m.vel.x, m.vel.z);
      } else {
        m.vel.x *= 0.8;
        m.vel.z *= 0.8;
      }

      const movedSq = (m.pos.x - m.lastGroundX) ** 2 + (m.pos.z - m.lastGroundZ) ** 2;
      if (movedSq > (count > 1200 ? 0.25 : 0.08) || (i + stepCounter) % 16 === 0) {
        m.groundY = terrain.getGroundHeight(m.pos.x, m.pos.z);
        m.lastGroundX = m.pos.x;
        m.lastGroundZ = m.pos.z;
      }
      m.pos.y = computeMinionAltitude(m, m.groundY, elapsedTimeSec);
      // Instanced Soldiers render from their batch matrices, not their empty
      // holder groups. Keep the holder transform current only when it owns the
      // selected-minion ring; non-instanced models still use the holder as the
      // authoritative parent transform.
      const hasInstancedBody = Array.isArray(m.instancedParts) && m.instancedParts.length > 0;
      if (m.holder && (!hasInstancedBody || selectedMinionId === m.id)) {
        m.holder.position.copy(m.pos);
        m.holder.rotation.y = m.yaw;
      }
      updateMinionInstances(m, dirtyInstancedMeshes);
      const moveSpeed = Math.hypot(m.vel.x, m.vel.z);
      if (m.glbAvatar) {
        // holder.position/rotation already carry the complete world transform.
        // Do not apply the same world coordinates to the nested avatar root.

        // The transform and simulation remain current every step; only the
        // skeletal mixer/locomotion selection is distance-throttled.
        const cameraPosition = camera?.position;
        const dxCamera = cameraPosition ? m.pos.x - cameraPosition.x : 0;
        const dyCamera = cameraPosition ? m.pos.y - cameraPosition.y : 0;
        const dzCamera = cameraPosition ? m.pos.z - cameraPosition.z : 0;
        const cameraDistanceSq = cameraPosition
          ? dxCamera * dxCamera + dyCamera * dyCamera + dzCamera * dzCamera
          : 0;
        const animationTier = MINION_ANIMATION_LOD.find(
          (tier) => cameraDistanceSq <= tier.maxDistanceSq
        ) || MINION_ANIMATION_LOD[MINION_ANIMATION_LOD.length - 1];

        if (animationTier.interval === 0) {
          m.animationAccumulator = 0;
          m.glbAvatar.update?.(safeDt, { speed: moveSpeed, isGrounded: !m.isFlying });
        } else {
          m.animationAccumulator = Math.min(0.25, (m.animationAccumulator || 0) + safeDt);
          if (m.animationAccumulator >= animationTier.interval) {
            const animationDt = m.animationAccumulator;
            m.animationAccumulator = 0;
            m.glbAvatar.update?.(animationDt, { speed: moveSpeed, isGrounded: !m.isFlying });
          }
        }
      }
      if (m.morphRoot && m.isFlying) {
        applyMinionFlightMotion(m.morphRoot, elapsedTimeSec, moveSpeed, {
          flapStride: count > 3500 ? 3 : count > 1500 ? 2 : 1,
          stepTick: stepCounter + i,
        });
      }
    }
    for (const mesh of dirtyInstancedMeshes) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  const selectionRingGeometry = new THREE.RingGeometry(0.52, 0.68, 40);
  const selectionRingMaterial = new THREE.MeshBasicMaterial({
    color: 0xffdf55, transparent: true, opacity: 0.96, side: THREE.DoubleSide,
    depthWrite: false, toneMapped: false,
  });
  let selectedMinionId = null;
  let selectedRing = null;
  function selectMinion(id = null) {
    if (selectedRing?.parent) selectedRing.parent.remove(selectedRing);
    selectedRing = null;
    selectedMinionId = id ? String(id) : null;
    if (!selectedMinionId) return null;
    const target = minions.find((m) => m.id === selectedMinionId);
    if (!target?.holder) { selectedMinionId = null; return null; }
    if (Array.isArray(target.instancedParts) && target.instancedParts.length > 0) {
      target.holder.position.copy(target.pos);
      target.holder.rotation.y = target.yaw;
    }
    selectedRing = new THREE.Mesh(selectionRingGeometry, selectionRingMaterial);
    selectedRing.rotation.x = -Math.PI / 2;
    selectedRing.position.y = target.isFlying ? -Math.max(0.1, target.flightLift * 0.75) : 0.035;
    selectedRing.scale.setScalar(target.scaleFactor > 1 ? 1.25 : 1);
    selectedRing.renderOrder = 20;
    target.holder.add(selectedRing);
    return target;
  }

  return {
    playerGroup,
    setShowcaseMotion(speed = 0) {
      showcaseMotion = {
        speed: Math.max(0, Number(speed) || 0),
        isGrounded: true,
        isJumping: false,
        isCrouching: false,
      };
    },
    minions,
    squads,
    getActiveMinionCount: () => activeMinionCount,
    selectMinion,
    async refreshMinionModel(id) {
      const index = minions.findIndex((m) => m.id === String(id));
      if (index < 0) return false;
      const rec = minions[index];
      rec.scaleFactor = rec.rank === 'hero' ? 1.5 : 1.0;
      await hydrateMinionRecord(rec, index, buildToken);
      if (selectedMinionId === rec.id) selectMinion(rec.id);
      return true;
    },
    setMinionTypeDisengaged(typeKey, disengaged = true) {
      const normalized = String(typeKey || '').toLowerCase().trim();
      if (!normalized) return;
      if (disengaged) {
        disengagedMinionTypes.add(normalized);
      } else {
        disengagedMinionTypes.delete(normalized);
      }
      return refreshMinionModels();
    },
    getDisengagedMinionTypes: () => Array.from(disengagedMinionTypes),
    refreshMinionModels,
    async refreshPlayerGear(nextCharacterConfig = null) {
      if (nextCharacterConfig && typeof nextCharacterConfig === 'object') {
        // Admin edits and in-game edits must update this exact character object,
        // not create a second client-side copy with stale appearance or stats.
        Object.assign(characterConfig, nextCharacterConfig);
        if (nextCharacterConfig.gear && typeof nextCharacterConfig.gear === 'object') {
          characterConfig.gear = { ...nextCharacterConfig.gear };
        }
        if (Array.isArray(nextCharacterConfig.inventory)) {
          characterConfig.inventory = [...nextCharacterConfig.inventory];
        }
        if (Array.isArray(nextCharacterConfig.minion_roster)) {
          characterConfig.minion_roster = [...nextCharacterConfig.minion_roster];
        }
      }
      const refreshToken = ++playerGearRefreshToken;
      const requestedGlbUrl = resolvePlayerGlbUrl();
      if (requestedGlbUrl !== activePlayerGlbUrl) {
        // A model assignment is a geometry/rig replacement, not an appearance
        // tint update. Build the new adapter-backed avatar before removing the
        // working one so a failed GLB never leaves the player invisible.
        const nextAvatar = await createAvatarInstance({
          glbUrl: requestedGlbUrl,
          archetype: characterConfig.archetype || 'Broodbinder',
          morality: Number(characterConfig.morality ?? 0),
          tintHex: characterConfig.coat_hex || '#4b5563',
          accentHex: characterConfig.accent_hex || '#f59e0b',
          idleClip: 'Idle_A',
          moveClip: 'Walk',
          castShadow: true,
          receiveShadow: true,
        });
        if (refreshToken !== playerGearRefreshToken) {
          nextAvatar.dispose?.();
          return false;
        }
        await attachPlayerGear(nextAvatar, characterConfig);
        const previousAvatar = playerAvatar;
        if (previousAvatar?.root?.parent === playerGroup) playerGroup.remove(previousAvatar.root);
        playerAvatar = nextAvatar;
        playerGroup.add(nextAvatar.root);
        activePlayerGlbUrl = requestedGlbUrl;
        previousAvatar?.dispose?.();
      }
      if (!playerAvatar) return true; // initial build reads the latest shared config
      playerAvatar.applyAppearance?.({
        archetype: characterConfig.archetype || 'Broodbinder',
        morality: Number(characterConfig.morality ?? 0),
        tintHex: characterConfig.coat_hex || '#4b5563',
        accentHex: characterConfig.accent_hex || '#f59e0b',
        idleClip: 'Idle_A',
        moveClip: 'Walk',
      });
      await attachPlayerGear(playerAvatar, characterConfig);
      if (refreshToken !== playerGearRefreshToken) return false;
      playerAvatar.root.updateMatrixWorld(true);
      // Emit a deterministic event so other views can observe the exact state
      // that was applied to the live world rig.
      window.dispatchEvent(new CustomEvent('swarmlord:player-gear-updated', {
        detail: { gear: { ...(characterConfig.gear || {}) } },
      }));
      return true;
    },
    step,
    dispose() {
      buildToken += 1;
      playerBuildToken += 1;
      playerGearRefreshToken += 1;
      rallyAndCamera.dispose();
      window.removeEventListener('keydown', onCombatKeyDown);
      canvas?.removeEventListener('mousedown', onCombatMouseDown);
      trainingDummy.dispose();
      for (const target of combatants) target.dispose?.();
      activeAttack = null;
      squads.length = 0;
      if (playerAvatar && typeof playerAvatar.dispose === 'function') {
        playerAvatar.dispose();
        playerAvatar = null;
      }
      for (const m of minions) {
        if (m.glbAvatar && typeof m.glbAvatar.dispose === 'function') {
          m.glbAvatar.dispose();
        }
        releaseMinionInstances(m);
        if (m.holder && m.holder.parent) {
          m.holder.parent.remove(m.holder);
        }
      }
      if (playerGroup.parent) {
        playerGroup.parent.remove(playerGroup);
      }
      if (minionGroup.parent) {
        minionGroup.parent.remove(minionGroup);
      }
      instancedBatches.clear();
      instancedTemplatePromises.clear();
      for (const material of instancedMaterialCache.values()) material.dispose();
      instancedMaterialCache.clear();
      selectionRingGeometry.dispose();
      selectionRingMaterial.dispose();
      fallbackMesh.geometry?.dispose?.();
      fallbackMesh.material?.dispose?.();
      pyramidFallbackGeo.dispose();
      for (const mat of pyramidFallbackMatCache.values()) {
        mat.dispose();
      }
      pyramidFallbackMatCache.clear();
    },
  };
}