// Player > Heroes > Soldiers. The player is never a minion or a roster rank.
export function initMinionManagement({ stage, minions, characterId, csrfToken, onSelect = () => {}, onRankChange = () => {} }) {
  const records = Array.isArray(minions) ? minions : [];
  let selectedId = null;
  let query = '';
  let saveTimer = 0;
  let saving = false;
  let dirty = false;
  let rosterRevision = 0;

  // Remove only the old player-title pseudo-record. A minion ID is never reserved.
  for (let i = records.length - 1; i >= 0; i -= 1) {
    if (String(records[i]?.name || '').trim().toLowerCase() === 'swarm commander') records.splice(i, 1);
  }

  const dock = document.createElement('aside');
  dock.className = 'sl-minion-dock';
  dock.innerHTML = `
    <div class="sl-minion-tools"><input type="search" data-search placeholder="Search all minions…" aria-label="Search minions"><button type="button" data-summon>Dismiss</button></div>
    <div class="sl-minion-count" data-count></div>
    <div class="sl-minion-list" data-list role="listbox" aria-label="Minion roster"></div>
    <section class="sl-minion-detail" data-detail></section>
    <div class="sl-minion-status" data-status>Acquired minions save automatically. Development test spawns are temporary.</div>`;
  stage.appendChild(dock);

  const $ = (selector) => dock.querySelector(selector);
  const list = $('[data-list]');
  const detail = $('[data-detail]');
  const status = $('[data-status]');
  const search = $('[data-search]');
  const summon = $('[data-summon]');
  const count = $('[data-count]');
  const byId = (id) => records.find((m) => m && m.id === id) || null;
  const rankLabel = (rank) => rank === 'hero' ? 'Hero' : 'Soldier';
  const childrenOf = (id) => records.filter((m) => m.leader_id === id);
  const isDismissed = () => records.length > 0 && records.every((m) => m.dismissed);
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  // Migrate the old third-rank label to Hero, and the old relationship field
  // to leader_id. Only Soldiers may report to Heroes.
  records.forEach((m, index) => {
    m.id = String(m.id || `minion_${index + 1}`);
    m.name = String(m.name || (m.rank === 'hero' ? `Hero ${index + 1}` : `Soldier ${index + 1}`));
    m.rank = m.rank === 'hero' || m.rank === 'commander' ? 'hero' : 'soldier';
    m.leader_id = m.leader_id ?? m.commander_id ?? null;
    delete m.commander_id;
    m.dismissed = Boolean(m.dismissed);
  });
  records.forEach((m) => {
    if (m.rank === 'hero') {
      m.leader_id = null;
      return;
    }
    const leader = m.leader_id ? byId(m.leader_id) : null;
    if (!leader || leader.rank !== 'hero' || leader.id === m.id) m.leader_id = null;
  });

  function healthState(m) {
    const hp = Math.max(0, Number(m.hp ?? 0));
    const maxHp = Math.max(0, Number(m.maxHp ?? 0));
    if (hp <= 0) return 'health-dead';
    const ratio = maxHp > 0 ? hp / maxHp : 1;
    if (ratio >= 0.999) return 'health-full';
    if (ratio >= 0.75) return 'health-orange';
    if (ratio >= 0.5) return 'health-yellow';
    return 'health-red';
  }

  function renderList() {
    const needle = query.trim().toLowerCase();
    const matches = (m) => !needle || m.name.toLowerCase().includes(needle)
      || m.id.toLowerCase().includes(needle) || m.rank.includes(needle);
    const heroes = records.filter((m) => m.rank === 'hero');
    const soldiers = records.filter((m) => m.rank === 'soldier');
    list.innerHTML = '';

    const makeSoldierTray = (members) => {
      if (!members.length) return;
      const tray = document.createElement('div');
      tray.className = 'sl-minion-soldier-tray';
      for (const m of members) {
        const row = document.createElement('div');
        row.className = 'sl-minion-row sl-minion-dot-row' + (m.id === selectedId ? ' is-selected' : '');
        row.dataset.id = m.id;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-label', `${m.name}, Soldier, ${Math.round(Math.max(0, Number(m.hp || 0)))}/${Math.round(Math.max(0, Number(m.maxHp || 0)))} health`);
        row.title = `${m.name} · ${Math.round(Math.max(0, Number(m.hp || 0)))}/${Math.round(Math.max(0, Number(m.maxHp || 0)))} HP`;
        row.innerHTML = `<span class="sl-minion-dot ${healthState(m)}${m.dismissed ? ' is-dismissed' : ''}" aria-hidden="true"></span>`;
        tray.appendChild(row);
      }
      list.appendChild(tray);
    };

    const makeHeroRow = (hero) => {
      const row = document.createElement('div');
      row.className = 'sl-minion-row' + (hero.id === selectedId ? ' is-selected' : '');
      row.dataset.id = hero.id;
      const hp = Math.max(0, Number(hero.hp || 0));
      const maxHp = Math.max(1, Number(hero.maxHp || 0));
      const pct = Math.max(0, Math.min(100, hp / maxHp * 100));
      const health = `<span class="sl-minion-health" title="${Math.round(hp)} / ${Math.round(maxHp)} HP"><i style="width:${pct}%;background:${hp <= 0 ? '#080808' : pct >= 99.9 ? '#36d66b' : pct >= 75 ? '#f28c28' : pct >= 50 ? '#f1d43b' : '#e53935'}"></i></span>`;
      row.innerHTML = `<span class="sl-minion-avatar">★</span><span class="sl-minion-row-main"><span class="sl-minion-row-name">${escapeHtml(hero.name)}</span>${health}</span>`;
      list.appendChild(row);
    };

    const placedSoldiers = new Set();
    for (const hero of heroes) {
      const members = soldiers.filter((m) => m.leader_id === hero.id && matches(m));
      if (!matches(hero) && !members.length) continue;
      makeHeroRow(hero);
      makeSoldierTray(members);
      members.forEach((m) => placedSoldiers.add(m.id));
    }
    makeSoldierTray(soldiers.filter((m) => !m.leader_id && matches(m)));
    if (needle) {
      // Search results for assigned Soldiers remain visible even when their Hero
      // does not match the search term.
      makeSoldierTray(soldiers.filter((m) => m.leader_id && !placedSoldiers.has(m.id) && matches(m)));
    }
    const active = records.filter((m) => !m.dismissed).length;
    count.textContent = `${active.toLocaleString()} active · ${records.length.toLocaleString()} total · ${heroes.length.toLocaleString()} Heroes · ${soldiers.length.toLocaleString()} Soldiers`;
  }

  function validParentOptions(m) {
    return m.rank === 'soldier' ? records.filter((candidate) => candidate.rank === 'hero') : [];
  }

  function renderDetail() {
    const m = byId(selectedId);
    if (!m) {
      detail.classList.remove('is-open');
      detail.innerHTML = '';
      onSelect(null);
      return;
    }
    detail.classList.add('is-open');
    const parent = byId(m.leader_id);
    const options = validParentOptions(m);
    const assignment = m.rank === 'hero'
      ? '<label>Reports to</label><select disabled><option selected>Player</option></select>'
      : `<label>Assigned to Hero</label><select data-parent><option value="">Player</option>${options.map((hero) =>
          `<option value="${escapeHtml(hero.id)}" ${hero.id === m.leader_id ? 'selected' : ''}>Hero · ${escapeHtml(hero.name)}</option>`
        ).join('')}</select>`;
    detail.innerHTML = `
      <h4>${escapeHtml(m.name)} <small>· ${rankLabel(m.rank)}</small></h4>
      <div class="sl-minion-detail-grid"><span>ID</span><strong>${escapeHtml(m.id)}</strong><span>Health</span><strong>${Math.round(m.hp || 0)} / ${Math.round(m.maxHp || 0)}</strong><span>Attack</span><strong>${Math.round(m.damage || 0)}</strong><span>Speed</span><strong>${Number(m.speed || 0).toFixed(1)}</strong><span>Assigned to</span><strong>${escapeHtml(parent?.name || 'Player')}</strong></div>
      <label>Name</label><input data-name maxlength="48" value="${escapeHtml(m.name)}">
      ${assignment}
      <div class="sl-minion-actions"><button type="button" data-promote ${m.rank === 'hero' ? 'disabled' : ''}>Promote to Hero</button><button type="button" data-demote ${m.rank === 'soldier' ? 'disabled' : ''}>Demote to Soldier</button><button type="button" data-dismiss>${m.dismissed ? 'Recall minion' : 'Dismiss minion'}</button><button type="button" data-clear>Close</button></div>`;
    onSelect(m);
    detail.querySelector('[data-name]').addEventListener('change', (event) => {
      m.name = event.target.value.trim() || m.name;
      changed();
      renderDetail();
    });
    detail.querySelector('[data-parent]')?.addEventListener('change', (event) => assign(m, event.target.value || null));
    detail.querySelector('[data-promote]').addEventListener('click', () => promote(m));
    detail.querySelector('[data-demote]').addEventListener('click', () => demote(m));
    detail.querySelector('[data-dismiss]').addEventListener('click', () => {
      m.dismissed = !m.dismissed;
      if (m.holder) m.holder.visible = !m.dismissed;
      changed();
      renderDetail();
    });
    detail.querySelector('[data-clear]').addEventListener('click', () => {
      selectedId = null;
      renderDetail();
      renderList();
    });
  }

  function assign(m, leaderId) {
    const leader = leaderId ? byId(leaderId) : null;
    if (m.rank !== 'soldier' || (leader && leader.rank !== 'hero')) {
      status.textContent = 'Only Soldiers can be assigned to a Hero.';
      renderDetail();
      return;
    }
    m.leader_id = leader?.id || null;
    changed();
    renderDetail();
  }

  function promote(m) {
    if (m.rank !== 'soldier') return;
    // A Hero reports directly to the player, never to another Hero.
    m.rank = 'hero';
    m.leader_id = null;
    onRankChange(m);
    changed();
    renderDetail();
  }

  function demote(m) {
    if (m.rank !== 'hero') return;
    // Soldiers formerly assigned to this Hero return to the player's command.
    childrenOf(m.id).forEach((child) => { child.leader_id = null; });
    m.rank = 'soldier';
    m.leader_id = null;
    onRankChange(m);
    changed();
    renderDetail();
  }

  function changed() {
    rosterRevision += 1;
    dirty = true;
    status.textContent = 'Unsaved changes…';
    summon.textContent = isDismissed() ? 'Summon' : 'Dismiss';
    renderList();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 450);
  }

  async function save() {
    if (!dirty || saving) return;
    const persistentRecords = records.filter((m) => !m.is_test_minion);
    if (persistentRecords.length === 0) {
      dirty = false;
      status.textContent = 'Test spawns are temporary; nothing to save.';
      return;
    }
    saving = true;
    const savedRevision = rosterRevision;
    status.textContent = 'Saving acquired minions…';
    try {
      const payload = persistentRecords.map((m) => ({
        id: m.id,
        name: m.name,
        rank: m.rank,
        leader_id: m.rank === 'soldier' ? (m.leader_id || null) : null,
        dismissed: Boolean(m.dismissed),
        hp: Number(m.hp || 0),
        max_hp: Number(m.maxHp || 0),
        damage: Number(m.damage || 0),
        speed: Number(m.speed || 0),
        // Persist the complete creature definition so rank changes never
        // replace its species, model source, grade, colors, or base attributes.
        spec: m.spec && typeof m.spec === 'object' ? m.spec : null,
      }));
      const response = await fetch('api/save_minion_roster.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ character_id: characterId, minions: payload }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'Roster save failed');
      if (rosterRevision === savedRevision) {
        dirty = false;
        status.textContent = 'Roster saved.';
      } else {
        dirty = true;
        status.textContent = 'Saving newer changes…';
      }
    } catch (error) {
      dirty = true;
      status.textContent = 'Save failed: ' + error.message;
    } finally {
      saving = false;
      if (dirty) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(save, 450);
      }
    }
  }

  list.addEventListener('click', (event) => {
    const row = event.target.closest('[data-id]');
    if (!row) return;
    selectedId = row.dataset.id;
    renderList();
    renderDetail();
  });
  search.addEventListener('input', () => {
    query = search.value;
    list.scrollTop = 0;
    renderList();
  });
  summon.addEventListener('click', () => {
    const dismiss = !isDismissed();
    records.forEach((m) => {
      m.dismissed = dismiss;
      if (m.holder) m.holder.visible = !dismiss;
    });
    summon.textContent = dismiss ? 'Summon' : 'Dismiss';
    changed();
  });

  summon.textContent = isDismissed() ? 'Summon' : 'Dismiss';
  renderList();
  return {
    save,
    refresh: () => { renderList(); if (selectedId) renderDetail(); },
    select: (id) => { selectedId = id; renderList(); renderDetail(); },
    getRecords: () => records,
    dispose: () => { clearTimeout(saveTimer); dock.remove(); },
  };
}
