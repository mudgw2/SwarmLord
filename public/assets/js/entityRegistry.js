import * as THREE from 'three';
import { createAvatarInstance } from './avatarFactory.js';

/**
 * Central catalog of modular game object types.
 * Register or update a type definition here rather than scattering mesh &
 * behavior logic across scene files.
 */
const ENTITY_DEFINITIONS = new Map();

function createDefaultPropMesh(spec = {}) {
  const group = new THREE.Group();
  group.name = spec.id || 'PropEntity';

  const baseMat = new THREE.MeshStandardMaterial({
    color: spec.color || 0x64748b,
    flatShading: true,
    roughness: 0.85,
  });

  const body = new THREE.Mesh(
    new THREE.DodecahedronGeometry(spec.radius || 0.75, 0),
    baseMat
  );
  body.position.y = (spec.radius || 0.75) * 0.75;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  return {
    root: group,
    dispose() {
      body.geometry.dispose();
      baseMat.dispose();
    },
  };
}

function createMinionMesh(spec = {}) {
  const group = new THREE.Group();
  group.name = spec.id || 'MinionEntity';

  const mat = new THREE.MeshStandardMaterial({
    color: spec.color || 0x84cc16,
    flatShading: true,
    roughness: 0.7,
  });

  const body = new THREE.Mesh(
    new THREE.ConeGeometry(0.26, 0.65, 6),
    mat
  );
  body.position.y = 0.325;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  return {
    root: group,
    dispose() {
      body.geometry.dispose();
      mat.dispose();
    },
  };
}

/**
 * Registers a reusable entity definition.
 * A definition provides:
 *  - createVisual(spec, context): async or sync -> { root, updateVisual?, applyState?, dispose? }
 *  - createController(spec, visual, context): -> { update(dt, state, context)?, dispose? }
 */
export function registerEntityType(typeId, definition) {
  if (!typeId || typeof definition?.createVisual !== 'function') {
    throw new Error(`Invalid entity definition for type "${typeId}"`);
  }
  ENTITY_DEFINITIONS.set(typeId, definition);
}

export function getRegisteredEntityTypes() {
  return Array.from(ENTITY_DEFINITIONS.keys());
}

// Built-in core types
registerEntityType('player', {
  async createVisual(spec, context) {
    const avatar = await createAvatarInstance({
      glbUrl: spec.glbUrl || context?.glbUrl || './core-humanoid.glb',
      scale: spec.scale ?? 1.0,
      tintHex: spec.tintHex ?? null,
      morality: spec.morality ?? 0,
      idleClip: spec.idleClip || 'Idle_A',
      moveClip: spec.moveClip || 'Walk',
      castShadow: true,
      receiveShadow: true,
    });

    return {
      root: avatar.root,
      avatar,
      applyState(nextState) {
        avatar.applyAppearance(nextState);
      },
      updateVisual(dt, state) {
        avatar.update(dt, {
          speed: state.speed || 0,
          isGrounded: state.isGrounded ?? true,
        });
      },
      dispose() {
        avatar.dispose();
      },
    };
  },
  createController(spec) {
    return {
      update(_dt, state) {
        if (typeof state.vx === 'number' && typeof state.vz === 'number') {
          state.speed = Math.hypot(state.vx, state.vz);
        }
      },
    };
  },
});

registerEntityType('minion', {
  createVisual(spec) {
    const base = createMinionMesh(spec);
    return {
      ...base,
      applyState(nextState) {
        if (nextState.color && base.root.children[0]?.material?.color) {
          base.root.children[0].material.color.set(nextState.color);
        }
      },
    };
  },
  createController(spec) {
    const phase = Math.random() * Math.PI * 2;
    return {
      update(dt, state, context) {
        const rally = context?.rallyPoint;
        const targetPos = rally || state.followTarget;
        if (!targetPos) return;

        const dx = targetPos.x - state.x;
        const dz = targetPos.z - state.z;
        const dist = Math.hypot(dx, dz);
        const desiredRadius = rally ? 1.5 + (spec.slotRadius || 1.2) : 2.2 + (spec.slotRadius || 1.5);

        if (dist > desiredRadius) {
          const moveSpeed = (state.moveSpeed || 4.2) * dt;
          const step = Math.min(dist - desiredRadius, moveSpeed);
          const nx = dx / dist;
          const nz = dz / dist;
          state.x += nx * step + Math.cos(phase + performance.now() * 0.004) * 0.35 * dt;
          state.z += nz * step + Math.sin(phase + performance.now() * 0.004) * 0.35 * dt;
          state.yaw = Math.atan2(nx, nz);
        }
      },
    };
  },
});

registerEntityType('prop', {
  createVisual(spec) {
    return createDefaultPropMesh(spec);
  },
});

/**
 * Manages live entities in a Three.js scene and exposes a single update/save hook.
 */
export class EntityRegistry {
  constructor(scene, context = {}) {
    this.scene = scene;
    this.context = context;
    this.entities = new Map();
  }

  async spawn(spec) {
    const typeId = spec.type || 'prop';
    const def = ENTITY_DEFINITIONS.get(typeId);
    if (!def) {
      throw new Error(`Unknown entity type "${typeId}"`);
    }

    const id = spec.id || `${typeId}_${crypto.randomUUID?.() || Math.random().toString(36).slice(2, 9)}`;
    if (this.entities.has(id)) {
      this.despawn(id);
    }

    const state = {
      id,
      type: typeId,
      x: Number(spec.x ?? spec.pos_x ?? 0),
      y: Number(spec.y ?? spec.pos_y ?? 0),
      z: Number(spec.z ?? spec.pos_z ?? 0),
      yaw: Number(spec.yaw ?? 0),
      zone: spec.zone || this.context.zone || 'Ashen Hollow',
      ...spec,
    };

    const visual = await def.createVisual(state, this.context);
    const controller = def.createController ? def.createController(state, visual, this.context) : null;

    visual.root.position.set(state.x, state.y, state.z);
    visual.root.rotation.set(0, state.yaw, 0);
    this.scene.add(visual.root);

    const record = { id, type: typeId, state, visual, controller };
    this.entities.set(id, record);
    return record;
  }

  get(id) {
    return this.entities.get(id) || null;
  }

  setState(id, patch) {
    const record = this.entities.get(id);
    if (!record) return null;
    Object.assign(record.state, patch);
    if (record.visual.applyState) {
      record.visual.applyState(record.state);
    }
    return record;
  }

  despawn(id) {
    const record = this.entities.get(id);
    if (!record) return false;
    this.scene.remove(record.visual.root);
    if (record.controller?.dispose) record.controller.dispose();
    if (record.visual?.dispose) record.visual.dispose();
    this.entities.delete(id);
    return true;
  }

  clear() {
    for (const id of Array.from(this.entities.keys())) {
      this.despawn(id);
    }
  }

  update(dt, frameContext = {}) {
    const mergedContext = { ...this.context, ...frameContext };
    const snapHeight = mergedContext.getGroundY;

    for (const record of this.entities.values()) {
      if (record.controller?.update) {
        record.controller.update(dt, record.state, mergedContext);
      }

      if (typeof snapHeight === 'function') {
        const groundY = snapHeight(record.state.x, record.state.z);
        if (Number.isFinite(groundY)) {
          record.state.y = groundY;
        }
      }

      record.visual.root.position.set(record.state.x, record.state.y, record.state.z);
      record.visual.root.rotation.set(0, record.state.yaw || 0, 0);

      if (record.visual.updateVisual) {
        record.visual.updateVisual(dt, record.state, mergedContext);
      }
    }
  }

  /**
   * Builds a payload matching `api/save_character.php` for a character entity.
   */
  toSavePayload(entityId) {
    const record = this.entities.get(entityId);
    if (!record) return null;
    const { state } = record;
    return {
      id: state.id,
      pos_x: state.x,
      pos_y: state.y,
      pos_z: state.z,
      zone: state.zone || 'Ashen Hollow',
    };
  }
}