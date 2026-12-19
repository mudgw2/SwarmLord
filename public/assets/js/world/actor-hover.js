import * as THREE from 'three';

/**
 * Development diagnostic for inspecting stable NPC/animal identity under the cursor.
 * Owns its raycast state, tooltip DOM, and pointer listeners independently of world bootstrap.
 */
export function initActorHover({ canvas, camera, village }) {
  if (!canvas || !camera || !village) return () => {};

  const tooltip = document.createElement('div');
  tooltip.className = 'swarm-actor-hover-tip';
  tooltip.hidden = true;
  document.body.appendChild(tooltip);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  function hideTooltip() {
    tooltip.hidden = true;
    canvas.style.cursor = '';
  }

  function updateActorHover(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      hideTooltip();
      return;
    }

    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(pointer, camera);

    const hits = raycaster.intersectObjects(village.pickTargets || [], true);
    let entityData = null;

    for (const hit of hits) {
      let node = hit.object;
      while (node && node !== village.root) {
        if (node.userData?.worldEntityId) {
          entityData = node.userData;
          break;
        }
        node = node.parent;
      }
      if (entityData) break;
    }

    if (!entityData) {
      hideTooltip();
      return;
    }

    tooltip.textContent = `${entityData.worldEntityId} · ${entityData.worldEntityLabel || entityData.worldEntityType}`;
    tooltip.style.left = `${event.clientX}px`;
    tooltip.style.top = `${event.clientY}px`;
    tooltip.hidden = false;
    canvas.style.cursor = 'help';
  }

  canvas.addEventListener('pointermove', updateActorHover);
  canvas.addEventListener('pointerleave', hideTooltip);

  return () => {
    canvas.removeEventListener('pointermove', updateActorHover);
    canvas.removeEventListener('pointerleave', hideTooltip);
    tooltip.remove();
    canvas.style.cursor = '';
  };
}
