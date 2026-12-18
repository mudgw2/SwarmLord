// Minion hierarchy and roster UI. The roster is virtualized so large swarms remain manageable.
export function initMinionManagement({ stage, minions, characterId, csrfToken, onSelect = () => {}, onRankChange = () => {} }) {
  const records = Array.isArray(minions) ? minions : [];
  let selectedId = null;
  let query = '';
  let saveTimer = 0;
  let saving = false;
  let dirty = false;
  let rosterRevision = 0;

  const dock = document.createElement('aside');
  dock.className = 'sl-minion-dock';
  dock.innerHTML = `
    <div class="sl-minion-tools"><input type="search" data-search placeholder="Search all minions…" aria-label="Search minions"><button type="button" data-summon>Dismiss</button></div>
    <div class="sl-minion-count" data-count></div>
    <div class="sl-minion-list" data-list role="listbox" aria-label="Minion roster"></div>
    <section class="sl-minion-detail" data-detail></section>
    <div class="sl-minion-status" data-status>Acquired minions save automatically. Development test spawns are temporary.</div>`;
  stage.appendChild(dock);
  const $ = (s) => dock.querySelector(s);
  const list = $('[data-list]');
  const detail = $('[data-detail]');
  const status = $('[data-status]');
  const search = $('[data-search]');
  const summon = $('[data-summon]');
  const count = $('[data-count]');

  const byId = (id) => records.find((m) => m && m.id === id) || null;
  const rankLabel = (rank) => rank === 'commander' ? 'Commander' : rank === 'hero' ? 'Hero' : 'Soldier';
  const rankOrder = { commander: 0, hero: 1, soldier: 2 };
  const childrenOf = (id) => records.filter((m) => m.commander_id === id);
  const isDismissed = () => records.length > 0 && records.every((m) => m.dismissed);
  const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  // Repair legacy/missing metadata in memory without changing the visual catalog.
  records.forEach((m, i) => {
    m.id = String(m.id || `minion_${i + 1}`);
    m.name = String(m.name || (i === 0 ? 'Hero 1' : `Soldier ${i}`));
    // The player is supreme commander; the starter NPC defaults to Hero.
    if (!['soldier','hero','commander'].includes(m.rank)) m.rank = i === 0 ? 'hero' : 'soldier';
    // The player title is not a minion; legacy records are filtered before this UI is built.
    if (m.rank === 'commander') m.commander_id = null;
    if (m.commander_id && !byId(m.commander_id)) m.commander_id = null;
    m.dismissed = Boolean(m.dismissed);
  });

  function flattened() {
    const needle = query.trim().toLowerCase();
    const rows = [];
    for (const commander of records.filter(m => m.rank === 'commander')) {
      const direct = records.filter(m => m.commander_id === commander.id).sort((a,b) => rankOrder[a.rank]-rankOrder[b.rank] || a.name.localeCompare(b.name));
      const group = [commander];
      for (const child of direct) { group.push(child); if (child.rank === 'hero') group.push(...records.filter(m => m.commander_id === child.id).sort((a,b) => a.name.localeCompare(b.name))); }
      for (const m of group) {
        if (!needle || m.name.toLowerCase().includes(needle) || m.id.toLowerCase().includes(needle) || m.rank.includes(needle)) rows.push(m);
      }
    }
    const included = new Set(rows.map(m => m.id));
    for (const m of records) if (!included.has(m.id) && (!needle || m.name.toLowerCase().includes(needle) || m.id.toLowerCase().includes(needle))) rows.push(m);
    return rows;
  }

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
    const visible = records.filter(m => !needle || m.name.toLowerCase().includes(needle) || m.id.toLowerCase().includes(needle) || m.rank.includes(needle));
    const commanders = visible.filter(m => m.rank === 'commander');
    const heroes = visible.filter(m => m.rank === 'hero');
    const soldiers = visible.filter(m => m.rank === 'soldier');
    list.innerHTML = '';

    const makeSoldierTray = (members) => {
      if (!members.length) return;
      const tray = document.createElement('div');
      tray.className = 'sl-minion-soldier-tray';
      for (const m of members) {
        const el = document.createElement('div');
        el.className = 'sl-minion-row sl-minion-dot-row' + (m.id === selectedId ? ' is-selected' : '');
        el.dataset.id = m.id;
        el.setAttribute('role', 'option');
        el.setAttribute('aria-label', `${m.name}, Soldier, ${Math.round(Math.max(0, Number(m.hp || 0)))}/${Math.round(Math.max(0, Number(m.maxHp || 0)))} health`);
        el.title = `${m.name} · ${Math.round(Math.max(0, Number(m.hp || 0)))}/${Math.round(Math.max(0, Number(m.maxHp || 0)))} HP`;
        el.innerHTML = `<span class="sl-minion-dot ${healthState(m)}${m.dismissed ? ' is-dismissed' : ''}" aria-hidden="true"></span>`;
        tray.appendChild(el);
      }
      list.appendChild(tray);
    };
    const makeLeaderRow = (m) => {
      const el = document.createElement('div');
      el.className = 'sl-minion-row' + (m.id === selectedId ? ' is-selected' : '');
      el.dataset.id = m.id;
      const hp = Math.max(0, Number(m.hp || 0));
      const maxHp = Math.max(1, Number(m.maxHp || 0));
      const pct = Math.max(0, Math.min(100, hp / maxHp * 100));
      const health = m.rank === 'hero' ? `<span class="sl-minion-health" title="${Math.round(hp)} / ${Math.round(maxHp)} HP"><i style="width:${pct}%;background:${hp <= 0 ? '#080808' : pct >= 99.9 ? '#36d66b' : pct >= 75 ? '#f28c28' : pct >= 50 ? '#f1d43b' : '#e53935'}"></i></span>` : '';
      el.innerHTML = `<span class="sl-minion-avatar">${m.rank === 'commander' ? '♛' : '⚔'}</span><span class="sl-minion-row-main"><span class="sl-minion-row-name">${escapeHtml(m.name)}</span>${health}</span>`;
      list.appendChild(el);
    };

    for (const commander of commanders) {
      makeLeaderRow(commander);
      const directHeroes = heroes.filter(h => h.commander_id === commander.id);
      makeSoldierTray(soldiers.filter(s => s.commander_id === commander.id));
      for (const hero of directHeroes) {
        makeLeaderRow(hero);
        makeSoldierTray(soldiers.filter(s => s.commander_id === hero.id));
      }
    }
    const placed = new Set([
      ...commanders.map(m => m.id),
      ...heroes.filter(h => commanders.some(c => c.id === h.commander_id)).map(m => m.id),
      ...soldiers.filter(s => commanders.some(c => c.id === s.commander_id) || heroes.some(h => h.id === s.commander_id)).map(m => m.id)
    ]);
    const remainingHeroes = heroes.filter(m => !placed.has(m.id));
    for (const hero of remainingHeroes) {
      makeLeaderRow(hero);
      makeSoldierTray(soldiers.filter(s => s.commander_id === hero.id));
      placed.add(hero.id);
    }
    makeSoldierTray(soldiers.filter(m => !placed.has(m.id)));
  }

  function validParentOptions(m) {
    if (m.rank === 'commander') return [];
    return records.filter(p => p.id !== m.id && (p.rank === 'commander' || (m.rank === 'soldier' && p.rank === 'hero')));
  }
  function renderDetail() {
    const m = byId(selectedId);
    if (!m) { detail.classList.remove('is-open'); detail.innerHTML = ''; onSelect(null); return; }
    detail.classList.add('is-open');
    const parent = byId(m.commander_id);
    const options = validParentOptions(m);
    detail.innerHTML = `
      <h4>${escapeHtml(m.name)} <small>· ${rankLabel(m.rank)}</small></h4>
      <div class="sl-minion-detail-grid"><span>ID</span><strong>${escapeHtml(m.id)}</strong><span>Health</span><strong>${Math.round(m.hp || 0)} / ${Math.round(m.maxHp || 0)}</strong><span>Attack</span><strong>${Math.round(m.damage || 0)}</strong><span>Speed</span><strong>${Number(m.speed || 0).toFixed(1)}</strong><span>Assigned to</span><strong>${escapeHtml(parent?.name || 'Player')}</strong></div>
      <label>Name</label><input data-name maxlength="48" value="${escapeHtml(m.name)}">
      <label>Direct commander</label><select data-parent><option value="">Player</option>${options.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === m.commander_id ? 'selected' : ''}>${rankLabel(p.rank)} · ${escapeHtml(p.name)}</option>`).join('')}</select>
      <div class="sl-minion-actions"><button type="button" data-promote>Promote</button><button type="button" data-demote>Demote</button><button type="button" data-dismiss>${m.dismissed ? 'Recall minion' : 'Dismiss minion'}</button><button type="button" data-clear>Close</button></div>`;
    onSelect(m);
    detail.querySelector('[data-name]').addEventListener('change', e => { m.name = e.target.value.trim() || m.name; changed(); });
    detail.querySelector('[data-parent]').addEventListener('change', e => assign(m, e.target.value || null));
    detail.querySelector('[data-promote]').addEventListener('click', () => promote(m));
    detail.querySelector('[data-demote]').addEventListener('click', () => demote(m));
    detail.querySelector('[data-dismiss]').addEventListener('click', () => { m.dismissed = !m.dismissed; if (m.holder) m.holder.visible = !m.dismissed; changed(); renderDetail(); });
    detail.querySelector('[data-clear]').addEventListener('click', () => { selectedId = null; renderDetail(); renderList(); });
  }

  function assign(m, parentId) {
    const p = parentId ? byId(parentId) : null;
    if (p && !(p.rank === 'commander' || (m.rank === 'soldier' && p.rank === 'hero'))) {
      status.textContent = 'Invalid assignment: Heroes cannot command Heroes or Commanders.';
      renderDetail(); return;
    }
    if (p && p.id === m.id) return;
    m.commander_id = p?.id || null;
    changed(); renderDetail(); renderList();
  }
  function promote(m) {
    if (m.rank === 'soldier') { const parent = byId(m.commander_id); m.rank = 'hero'; if (parent?.rank === 'hero') m.commander_id = parent.commander_id || null; }
    else if (m.rank === 'hero') { m.rank = 'commander'; m.commander_id = null; }
    else { status.textContent = 'This minion is already the highest rank.'; return; }
    onRankChange(m); changed(); renderDetail(); renderList();
  }
  function demote(m) {
    if (m.rank === 'commander') {
      const oldParent = m.commander_id;
      childrenOf(m.id).forEach(child => { child.commander_id = oldParent || null; });
      m.rank = 'hero'; m.commander_id = null;
    } else if (m.rank === 'hero') {
      const parentId = m.commander_id;
      childrenOf(m.id).forEach(child => { child.commander_id = parentId || null; });
      m.rank = 'soldier';
    } else { status.textContent = 'Soldiers are the lowest rank.'; return; }
    onRankChange(m); changed(); renderDetail(); renderList();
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
    const persistentRecords = records.filter(m => !m.is_test_minion);
    if (persistentRecords.length === 0) {
      dirty = false;
      status.textContent = 'Test spawns are temporary; nothing to save.';
      return;
    }
    saving = true;
    const savedRevision = rosterRevision;
    status.textContent = 'Saving acquired minions…';
    try {
      // Temporary development spawns are deliberately excluded from persistence.
      // Serialize a stable snapshot of acquired minions only.
      const payload = persistentRecords.map(m => ({ id:m.id, name:m.name, rank:m.rank, commander_id:m.commander_id || null, dismissed:Boolean(m.dismissed), hp:Number(m.hp||0), max_hp:Number(m.maxHp||0), damage:Number(m.damage||0), speed:Number(m.speed||0) }));
      const res = await fetch('api/save_minion_roster.php', { method:'POST', headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken}, body:JSON.stringify({ character_id:characterId, minions:payload }) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Roster save failed');
      if (rosterRevision === savedRevision) {
        dirty = false;
        status.textContent = 'Roster saved.';
      } else {
        // A newer edit happened during the request; never mark it as saved.
        dirty = true;
        status.textContent = 'Saving newer changes…';
      }
    } catch (err) {
      dirty = true;
      status.textContent = 'Save failed: ' + err.message;
    } finally {
      saving = false;
      if (dirty) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(save, 450);
      }
    }
  }

  list.addEventListener('scroll', renderList, { passive:true });
  list.addEventListener('click', e => { const row = e.target.closest('[data-id]'); if (!row) return; selectedId = row.dataset.id; renderList(); renderDetail(); });
  search.addEventListener('input', () => { query = search.value; list.scrollTop = 0; renderList(); });
  summon.addEventListener('click', () => {
    const dismiss = !isDismissed();
    records.forEach(m => { m.dismissed = dismiss; if (m.holder) m.holder.visible = !dismiss; });
    summon.textContent = dismiss ? 'Summon' : 'Dismiss';
    changed();
  });
  summon.textContent = isDismissed() ? 'Summon' : 'Dismiss';
  renderList();
  return { save, refresh: () => { renderList(); if (selectedId) renderDetail(); }, select: id => { selectedId = id; renderList(); renderDetail(); }, getRecords: () => records, dispose: () => { clearTimeout(saveTimer); dock.remove(); } };
}
