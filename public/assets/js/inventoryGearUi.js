// File: public/assets/js/inventoryGearUi.js

const STORAGE_KEY = 'swarmlord_inv_gear_layout_v1';

const DEFAULT_SLOTS = ['head', 'torso', 'legs', 'weapon'];

const SLOT_LABELS = {
  head: 'Head / Helm',
  torso: 'Torso / Armor',
  legs: 'Legs / Greaves',
  weapon: 'Weapon / Focus',
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function normalizeCatalog(rawCatalog) {
  const list = [];
  if (Array.isArray(rawCatalog)) {
    for (const item of rawCatalog) {
      if (item && typeof item === 'object' && item.id) {
        list.push(item);
      }
    }
  } else if (rawCatalog && typeof rawCatalog === 'object') {
    for (const [k, item] of Object.entries(rawCatalog)) {
      if (item && typeof item === 'object') {
        list.push({ id: item.id || k, ...item });
      }
    }
  }
  return list;
}

function defaultInventoryIds(catalog, charCfg) {
  if (Array.isArray(charCfg?.inventory)) {
    return charCfg.inventory
      .map((entry) => (typeof entry === 'string' ? entry : entry?.id))
      .filter(Boolean);
  }
  // Seed backpack with available catalog items so you can test swapping right away
  return catalog.map((item) => item.id);
}

function defaultEquippedGear(charCfg) {
  const g = charCfg?.gear && typeof charCfg.gear === 'object' ? charCfg.gear : {};
  return {
    head: g.head || 'none',
    torso: g.torso || 'none',
    legs: g.legs || 'none',
    weapon: g.weapon || 'none',
  };
}

function computeStats(charCfg, equipped, catalogMap) {
  const baseStats = charCfg?.stats && typeof charCfg.stats === 'object' ? charCfg.stats : {};
  const bonus = {
    attack: 0,
    defense: 0,
    max_hp: 0,
    speed: 0,
    swarm_cap: 0,
  };

  for (const slot of DEFAULT_SLOTS) {
    const itemId = equipped[slot];
    if (!itemId || itemId === 'none') continue;
    const item = catalogMap.get(itemId);
    const st = item?.stats && typeof item.stats === 'object' ? item.stats : {};
    bonus.attack += Number(st.attack || 0);
    bonus.defense += Number(st.defense || 0);
    bonus.max_hp += Number(st.max_hp || 0);
    bonus.speed += Number(st.speed || 0);
    bonus.swarm_cap += Number(st.swarm_cap || 0);
  }

  const baseMaxHp = Number(baseStats.max_hp ?? baseStats.hp ?? 100);
  const maxHp = Math.max(1, Math.round(baseMaxHp + bonus.max_hp));
  const hp = Math.min(maxHp, Number(baseStats.hp ?? maxHp));
  const attack = Math.max(0, Math.round(Number(baseStats.attack ?? 12) + bonus.attack));
  const defense = Math.max(0, Math.round(Number(baseStats.defense ?? 8) + bonus.defense));
  const speed = Number((Number(charCfg?.speed ?? 6.5) + bonus.speed).toFixed(2));
  const swarmCap = Math.max(1, Math.round(Number(charCfg?.swarm_cap ?? 24) + bonus.swarm_cap));

  const weaponItem =
    equipped.weapon && equipped.weapon !== 'none' ? catalogMap.get(equipped.weapon) : null;
  const minDmg = Math.max(1, Math.round(attack * 0.65));
  const maxDmg = Math.max(minDmg + 1, Math.round(attack * 1.15));

  return {
    weaponName: weaponItem ? weaponItem.name : 'Unarmed',
    weaponDamage: `${minDmg} - ${maxDmg}`,
    level: Number(charCfg?.level ?? 1),
    strength: Math.max(1, Math.round(8 + attack * 0.5)),
    dexterity: Math.max(1, Math.round(8 + speed * 1.2)),
    constitution: Math.max(1, Math.round(8 + defense * 0.6 + bonus.max_hp * 0.1)),
    intelligence: Math.max(1, Math.round(8 + swarmCap * 0.25)),
    hp,
    maxHp,
    stamina: 100,
    swarmCap,
    attack,
    defense,
    speed,
  };
}

export function initInventoryGearUI({
  characterConfig = null,
  catalog = null,
  onGearChange = null,
  totalGridSlots = 48,
} = {}) {
  const charCfg = characterConfig || window.SWARMLORD_WORLD_CONFIG || {};
  const rawCat =
    catalog ||
    charCfg.objectsCatalog ||
    charCfg.objects_catalog ||
    window.SWARMLORD_OBJECTS_CATALOG ||
    [];

  const catalogList = normalizeCatalog(rawCat);
  const catalogMap = new Map(catalogList.map((item) => [item.id, item]));

  let equipped = defaultEquippedGear(charCfg);
  let inventory = defaultInventoryIds(catalogList, charCfg);
  let activeFilter = 'all';
  let isOpen = false;
  let topZ = 1600;

  let savedLayout = {};
  try {
    savedLayout = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch (_) {
    savedLayout = {};
  }

  function persistLayout() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedLayout));
    } catch (_) {}
  }

  // Root overlay container
  const root = document.createElement('div');
  root.id = 'sl-inv-gear-overlay';
  root.className = 'sl-inv-overlay';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Player Inventory and Equipment');

  root.innerHTML = `
    <div class="sl-inv-window" data-panel-id="window">
      <div class="sl-inv-topbar" data-drag-handle="window">
        <div class="sl-inv-title-group">
          <span class="sl-inv-title">INVENTORY &amp; GEAR</span>
          <span class="sl-inv-subtitle">${escapeHtml(String(charCfg.name || 'Swarmlord'))} · ${escapeHtml(String(charCfg.archetype || 'Commander'))}</span>
        </div>
        <div class="sl-inv-top-actions">
          <button type="button" class="sl-inv-btn sl-inv-btn-subtle" data-action="reset-layout" title="Reset panel positions & sizes">Reset Layout</button>
          <button type="button" class="sl-inv-btn sl-inv-btn-close" data-action="close" title="Close (I or Esc)">✕</button>
        </div>
      </div>

      <div class="sl-inv-columns">
        <!-- LEFT: PLAYER STATS -->
        <section class="sl-panel sl-panel-player" data-panel-id="player">
          <div class="sl-panel-header" data-drag-handle="player">
            <span>PLAYER</span>
            <span class="sl-panel-hint">Drag · Resize</span>
          </div>
          <div class="sl-panel-body" data-role="player-stats"></div>
          <div class="sl-resize-handle" data-resize-target="player" title="Resize Player panel"></div>
        </section>

        <!-- CENTER: EQUIPMENT SLOTS & CHARACTER FOCUS -->
        <section class="sl-panel sl-panel-equipment" data-panel-id="equipment">
          <div class="sl-panel-header" data-drag-handle="equipment">
            <span>EQUIPMENT</span>
            <span class="sl-panel-hint">Click slot to unequip · Drop item here</span>
          </div>
          <div class="sl-panel-body sl-equip-layout">
            <div class="sl-equip-col sl-equip-left" data-role="equip-left"></div>
            <div class="sl-equip-center">
              <div class="sl-avatar-badge">
                <div class="sl-avatar-name">${escapeHtml(String(charCfg.name || 'Avatar'))}</div>
                <div class="sl-avatar-meta">Lv. <span data-role="char-level">${Number(charCfg.level ?? 1)}</span> · Swarm Cap <span data-role="char-swarm-cap">${Number(charCfg.swarm_cap ?? 24)}</span></div>
                <div class="sl-swatches">
                  <span class="sl-swatch" style="background:${escapeHtml(String(charCfg.coat_hex || '#3b5978'))}" title="Coat color"></span>
                  <span class="sl-swatch" style="background:${escapeHtml(String(charCfg.accent_hex || '#38bdf8'))}" title="Accent color"></span>
                </div>
                <div class="sl-equip-active-list" data-role="equipped-summary"></div>
              </div>
            </div>
            <div class="sl-equip-col sl-equip-right" data-role="equip-right"></div>
          </div>
          <div class="sl-resize-handle" data-resize-target="equipment" title="Resize Equipment panel"></div>
        </section>

        <!-- RIGHT: INVENTORY GRID -->
        <section class="sl-panel sl-panel-inventory" data-panel-id="inventory">
          <div class="sl-panel-header" data-drag-handle="inventory">
            <span>INVENTORY</span>
            <div class="sl-tabs" data-role="filter-tabs">
              <button type="button" class="sl-tab is-active" data-filter="all">All</button>
              <button type="button" class="sl-tab" data-filter="weapon">Weapons</button>
              <button type="button" class="sl-tab" data-filter="armor">Gear</button>
            </div>
          </div>
          <div class="sl-panel-body">
            <div class="sl-inv-grid" data-role="inventory-grid"></div>
          </div>
          <div class="sl-resize-handle" data-resize-target="inventory" title="Resize Inventory panel"></div>
        </section>
      </div>

      <div class="sl-tooltip" data-role="tooltip" hidden></div>
      <div class="sl-resize-handle sl-resize-handle-window" data-resize-target="window" title="Resize window"></div>
    </div>
  `;

  document.body.appendChild(root);

  const winEl = root.querySelector('.sl-inv-window');
  const playerStatsEl = root.querySelector('[data-role="player-stats"]');
  const equipLeftEl = root.querySelector('[data-role="equip-left"]');
  const equipRightEl = root.querySelector('[data-role="equip-right"]');
  const equipSummaryEl = root.querySelector('[data-role="equipped-summary"]');
  const invGridEl = root.querySelector('[data-role="inventory-grid"]');
  const tooltipEl = root.querySelector('[data-role="tooltip"]');

  function bringToFront(el) {
    topZ += 1;
    if (el && el.style) {
      el.style.zIndex = String(topZ);
    }
  }

  function applySavedPanelGeometry(el, panelId) {
    if (!el) return;
    const cfg = savedLayout[panelId];
    if (!cfg) {
      el.style.left = '';
      el.style.top = '';
      el.style.width = '';
      el.style.height = '';
      return;
    }
    if (typeof cfg.left === 'number') el.style.left = `${cfg.left}px`;
    if (typeof cfg.top === 'number') el.style.top = `${cfg.top}px`;
    if (typeof cfg.width === 'number') el.style.width = `${cfg.width}px`;
    if (typeof cfg.height === 'number') el.style.height = `${cfg.height}px`;
  }

  function applyAllSavedGeometry() {
    applySavedPanelGeometry(winEl, 'window');
    root.querySelectorAll('.sl-panel[data-panel-id]').forEach((panel) => {
      applySavedPanelGeometry(panel, panel.dataset.panelId);
    });
  }

  applyAllSavedGeometry();

  // Pointer drag for window and sub-panels
  root.addEventListener('pointerdown', (e) => {
    const panel = e.target.closest('[data-panel-id]');
    if (panel) {
      bringToFront(panel);
    }

    const handle = e.target.closest('[data-drag-handle]');
    if (!handle || e.button !== 0 || e.target.closest('button')) return;

    const targetId = handle.dataset.dragHandle;
    const targetEl =
      targetId === 'window'
        ? winEl
        : root.querySelector(`.sl-panel[data-panel-id="${targetId}"]`);
    if (!targetEl) return;

    const rect = targetEl.getBoundingClientRect();
    const parentRect =
      targetId === 'window'
        ? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
        : winEl.querySelector('.sl-inv-columns').getBoundingClientRect();

    if (targetId !== 'window') {
      // Switch sub-panel to free positioning inside columns container on drag
      targetEl.style.position = 'absolute';
      targetEl.style.left = `${rect.left - parentRect.left}px`;
      targetEl.style.top = `${rect.top - parentRect.top}px`;
      targetEl.style.width = `${rect.width}px`;
      targetEl.style.height = `${rect.height}px`;
      targetEl.style.flex = 'none';
    } else {
      targetEl.style.transform = 'none';
      targetEl.style.left = `${rect.left}px`;
      targetEl.style.top = `${rect.top}px`;
    }

    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = parseFloat(targetEl.style.left) || 0;
    const origTop = parseFloat(targetEl.style.top) || 0;

    handle.setPointerCapture(e.pointerId);

    const onMove = (moveEvt) => {
      const dx = moveEvt.clientX - startX;
      const dy = moveEvt.clientY - startY;
      const maxLeft = Math.max(0, parentRect.width - rect.width);
      const maxTop = Math.max(0, parentRect.height - rect.height);
      const nextLeft = clamp(origLeft + dx, 0, maxLeft);
      const nextTop = clamp(origTop + dy, 0, maxTop);
      targetEl.style.left = `${nextLeft}px`;
      targetEl.style.top = `${nextTop}px`;
    };

    const onUp = () => {
      handle.releasePointerCapture?.(e.pointerId);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      savedLayout[targetId] = {
        ...(savedLayout[targetId] || {}),
        left: parseFloat(targetEl.style.left) || 0,
        top: parseFloat(targetEl.style.top) || 0,
      };
      persistLayout();
    };

    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
  });

  // Pointer resize for window and sub-panels
  root.addEventListener('pointerdown', (e) => {
    const resizer = e.target.closest('[data-resize-target]');
    if (!resizer || e.button !== 0) return;
    e.stopPropagation();

    const targetId = resizer.dataset.resizeTarget;
    const targetEl =
      targetId === 'window'
        ? winEl
        : root.querySelector(`.sl-panel[data-panel-id="${targetId}"]`);
    if (!targetEl) return;

    const rect = targetEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const minW = targetId === 'window' ? 540 : 180;
    const minH = targetId === 'window' ? 320 : 160;

    if (targetId !== 'window') {
      const colsRect = winEl.querySelector('.sl-inv-columns').getBoundingClientRect();
      targetEl.style.position = 'absolute';
      targetEl.style.left = `${rect.left - colsRect.left}px`;
      targetEl.style.top = `${rect.top - colsRect.top}px`;
      targetEl.style.flex = 'none';
    }

    resizer.setPointerCapture(e.pointerId);

    const onMove = (moveEvt) => {
      const nextW = Math.max(minW, rect.width + (moveEvt.clientX - startX));
      const nextH = Math.max(minH, rect.height + (moveEvt.clientY - startY));
      targetEl.style.width = `${nextW}px`;
      targetEl.style.height = `${nextH}px`;
    };

    const onUp = () => {
      resizer.releasePointerCapture?.(e.pointerId);
      resizer.removeEventListener('pointermove', onMove);
      resizer.removeEventListener('pointerup', onUp);
      savedLayout[targetId] = {
        ...(savedLayout[targetId] || {}),
        width: parseFloat(targetEl.style.width) || rect.width,
        height: parseFloat(targetEl.style.height) || rect.height,
      };
      persistLayout();
    };

    resizer.addEventListener('pointermove', onMove);
    resizer.addEventListener('pointerup', onUp);
  });

  function showTooltip(item, clientX, clientY) {
    if (!item) {
      tooltipEl.hidden = true;
      return;
    }
    const st = item.stats || {};
    const statLines = [];
    if (st.attack) statLines.push(`ATK ${st.attack > 0 ? '+' : ''}${st.attack}`);
    if (st.defense) statLines.push(`DEF ${st.defense > 0 ? '+' : ''}${st.defense}`);
    if (st.max_hp) statLines.push(`HP ${st.max_hp > 0 ? '+' : ''}${st.max_hp}`);
    if (st.speed) statLines.push(`SPD ${st.speed > 0 ? '+' : ''}${st.speed}`);
    if (st.swarm_cap) statLines.push(`Swarm ${st.swarm_cap > 0 ? '+' : ''}${st.swarm_cap}`);

    tooltipEl.innerHTML = `
      <div class="sl-tt-title">${escapeHtml(String(item.name || item.id))}</div>
      <div class="sl-tt-slot">Slot: ${escapeHtml(String(item.slot || 'gear'))}${item.glb_url ? ' · GLB Model' : ''}</div>
      <div class="sl-tt-stats">${statLines.length ? escapeHtml(statLines.join(' · ')) : 'No stat modifiers'}</div>
    `;
    tooltipEl.hidden = false;
    tooltipEl.style.left = `${clamp(clientX + 14, 8, window.innerWidth - 240)}px`;
    tooltipEl.style.top = `${clamp(clientY + 14, 8, window.innerHeight - 110)}px`;
  }

  function hideTooltip() {
    tooltipEl.hidden = true;
  }

  function notifyGearChange() {
    const nextGear = { ...equipped };
    charCfg.gear = nextGear;
    charCfg.inventory = [...inventory];
    if (typeof onGearChange === 'function') {
      onGearChange({
        gear: nextGear,
        inventory: [...inventory],
        characterConfig: charCfg,
      });
    }
  }

  function equipItem(itemId) {
    const item = catalogMap.get(itemId);
    if (!item) return;
    const slot = DEFAULT_SLOTS.includes(item.slot) ? item.slot : 'weapon';
    const prevId = equipped[slot];

    equipped[slot] = item.id;
    const idx = inventory.indexOf(item.id);
    if (idx !== -1) {
      inventory.splice(idx, 1);
    }
    if (prevId && prevId !== 'none') {
      inventory.push(prevId);
    }

    renderAll();
    notifyGearChange();
  }

  function unequipSlot(slot) {
    if (!DEFAULT_SLOTS.includes(slot)) return;
    const prevId = equipped[slot];
    if (!prevId || prevId === 'none') return;

    equipped[slot] = 'none';
    inventory.push(prevId);
    renderAll();
    notifyGearChange();
  }

  function renderStats() {
    const s = computeStats(charCfg, equipped, catalogMap);
    playerStatsEl.innerHTML = `
      <div class="sl-stat-group">
        <div class="sl-stat-group-title">WEAPON</div>
        <div class="sl-stat-row"><span>Weapon Damage</span><strong>${escapeHtml(s.weaponDamage)}</strong></div>
        <div class="sl-stat-row"><span>${escapeHtml(s.weaponName)}</span><strong>Lvl. ${s.level}</strong></div>
      </div>

      <div class="sl-stat-group">
        <div class="sl-stat-group-title">ATTRIBUTES</div>
        <div class="sl-stat-row"><span>Strength</span><strong class="sl-val-good">${s.strength}</strong></div>
        <div class="sl-stat-row"><span>Dexterity</span><strong>${s.dexterity}</strong></div>
        <div class="sl-stat-row"><span>Constitution</span><strong>${s.constitution}</strong></div>
        <div class="sl-stat-row"><span>Intelligence</span><strong>${s.intelligence}</strong></div>
      </div>

      <div class="sl-stat-group">
        <div class="sl-stat-group-title">CORE STATS</div>
        <div class="sl-stat-row"><span class="sl-val-hp">Health</span><strong>${s.hp} / ${s.maxHp}</strong></div>
        <div class="sl-stat-row"><span class="sl-val-stam">Stamina</span><strong>${s.stamina}</strong></div>
        <div class="sl-stat-row"><span class="sl-val-cap">Swarm Cap</span><strong>${s.swarmCap}</strong></div>
        <div class="sl-stat-row"><span>Attack</span><strong>${s.attack}</strong></div>
        <div class="sl-stat-row"><span>Defense</span><strong>${s.defense}</strong></div>
        <div class="sl-stat-row"><span>Move Speed</span><strong>${s.speed}</strong></div>
      </div>
    `;
  }

  function renderEquipmentSlotHtml(slot) {
    const itemId = equipped[slot];
    const item = itemId && itemId !== 'none' ? catalogMap.get(itemId) : null;
    const label = SLOT_LABELS[slot] || slot;

    return `
      <button
        type="button"
        class="sl-equip-slot ${item ? 'is-equipped' : 'is-empty'}"
        data-equip-slot="${escapeHtml(slot)}"
        data-item-id="${item ? escapeHtml(item.id) : ''}"
        title="${escapeHtml(label)}${item ? ': ' + escapeHtml(item.name) + ' (click to unequip)' : ' (empty)'}"
      >
        <span class="sl-slot-tag">${escapeHtml(slot.toUpperCase())}</span>
        <span class="sl-slot-item-name">${item ? escapeHtml(item.name) : 'Empty'}</span>
      </button>
    `;
  }

  function renderEquipment() {
    equipLeftEl.innerHTML = ['head', 'torso'].map(renderEquipmentSlotHtml).join('');
    equipRightEl.innerHTML = ['legs', 'weapon'].map(renderEquipmentSlotHtml).join('');

    const activeLines = DEFAULT_SLOTS.map((slot) => {
      const id = equipped[slot];
      const item = id && id !== 'none' ? catalogMap.get(id) : null;
      return `<div class="sl-summary-line"><span>${escapeHtml(slot)}</span><strong>${escapeHtml(item ? item.name : 'None')}</strong></div>`;
    }).join('');
    equipSummaryEl.innerHTML = activeLines;
  }

  function renderInventoryGrid() {
    const filteredIds = inventory.filter((id) => {
      if (activeFilter === 'all') return true;
      const item = catalogMap.get(id);
      if (!item) return false;
      if (activeFilter === 'weapon') return item.slot === 'weapon';
      if (activeFilter === 'armor') return item.slot !== 'weapon';
      return true;
    });

    const cellCount = Math.max(totalGridSlots, filteredIds.length);
    const cells = [];

    for (let i = 0; i < cellCount; i += 1) {
      const itemId = filteredIds[i] || null;
      const item = itemId ? catalogMap.get(itemId) : null;
      if (item) {
        cells.push(`
          <button
            type="button"
            class="sl-inv-cell has-item"
            draggable="true"
            data-inv-item-id="${escapeHtml(item.id)}"
          >
            <span class="sl-cell-name">${escapeHtml(item.name)}</span>
            <span class="sl-cell-slot">${escapeHtml(item.slot || 'gear')}</span>
          </button>
        `);
      } else {
        cells.push(`<div class="sl-inv-cell is-empty" aria-hidden="true"></div>`);
      }
    }

    invGridEl.innerHTML = cells.join('');
  }

  function renderAll() {
    renderStats();
    renderEquipment();
    renderInventoryGrid();
  }

  // Click / drag interactions on Equipment & Inventory
  root.addEventListener('click', (e) => {
    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      if (actionBtn.dataset.action === 'close') {
        setOpen(false);
      } else if (actionBtn.dataset.action === 'reset-layout') {
        savedLayout = {};
        persistLayout();
        root.querySelectorAll('.sl-panel[data-panel-id]').forEach((panel) => {
          panel.style.position = '';
          panel.style.flex = '';
        });
        applyAllSavedGeometry();
      }
      return;
    }

    const filterBtn = e.target.closest('[data-filter]');
    if (filterBtn) {
      activeFilter = filterBtn.dataset.filter || 'all';
      root.querySelectorAll('[data-filter]').forEach((b) => {
        b.classList.toggle('is-active', b === filterBtn);
      });
      renderInventoryGrid();
      return;
    }

    const equipBtn = e.target.closest('[data-equip-slot]');
    if (equipBtn) {
      unequipSlot(equipBtn.dataset.equipSlot);
      return;
    }

    const invBtn = e.target.closest('[data-inv-item-id]');
    if (invBtn) {
      equipItem(invBtn.dataset.invItemId);
    }
  });

  // HTML5 drag-and-drop from inventory cell onto equipment slot
  root.addEventListener('dragstart', (e) => {
    const cell = e.target.closest('[data-inv-item-id]');
    if (!cell) return;
    e.dataTransfer.setData('text/plain', cell.dataset.invItemId);
    e.dataTransfer.effectAllowed = 'move';
  });

  root.addEventListener('dragover', (e) => {
    const slotEl = e.target.closest('[data-equip-slot]');
    if (slotEl) {
      e.preventDefault();
      slotEl.classList.add('is-drag-over');
    }
  });

  root.addEventListener('dragleave', (e) => {
    const slotEl = e.target.closest('[data-equip-slot]');
    if (slotEl) {
      slotEl.classList.remove('is-drag-over');
    }
  });

  root.addEventListener('drop', (e) => {
    const slotEl = e.target.closest('[data-equip-slot]');
    if (!slotEl) return;
    e.preventDefault();
    slotEl.classList.remove('is-drag-over');
    const itemId = e.dataTransfer.getData('text/plain');
    if (itemId) {
      equipItem(itemId);
    }
  });

  // Item hover tooltips
  root.addEventListener('pointermove', (e) => {
    const invBtn = e.target.closest('[data-inv-item-id]');
    const equipBtn = e.target.closest('[data-equip-slot][data-item-id]');
    const id = invBtn?.dataset.invItemId || equipBtn?.dataset.itemId || '';
    const item = id ? catalogMap.get(id) : null;
    if (item) {
      showTooltip(item, e.clientX, e.clientY);
    } else {
      hideTooltip();
    }
  });

  root.addEventListener('mouseleave', hideTooltip);

  function setOpen(nextOpen) {
    isOpen = Boolean(nextOpen);
    root.hidden = !isOpen;
    hideTooltip();
    if (isOpen) {
      bringToFront(winEl);
      renderAll();
    }
  }

  function toggle() {
    setOpen(!isOpen);
    return isOpen;
  }

  // Global "I" keybinding (and Esc to close)
  window.addEventListener('keydown', (e) => {
    const active = document.activeElement;
    const isTyping =
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable);
    if (isTyping) return;

    if (e.key === 'i' || e.key === 'I') {
      e.preventDefault();
      toggle();
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      setOpen(false);
    }
  });

  renderAll();

  return {
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle,
    isOpen: () => isOpen,
    refresh: renderAll,
    getEquipped: () => ({ ...equipped }),
    getInventory: () => [...inventory],
  };
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}