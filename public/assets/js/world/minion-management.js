// Minion hierarchy and roster UI. The roster is virtualized so large swarms remain manageable.
export function initMinionManagement({ stage, minions, characterId, csrfToken, onSelect = () => {}, onRankChange = () => {} }) {
  const records = Array.isArray(minions) ? minions : [];
  let selectedId = null;
  let collapsed = false;
  let query = '';
  let saveTimer = 0;
  let saving = false;
  let dirty = false;
  const rowHeight = 42;
  const overscan = 5;

  const dock = document.createElement('aside');
  dock.className = 'sl-minion-dock';
  dock.innerHTML = `
    <header class="sl-minion-head"><span>SWARM COMMAND · <b data-total>0</b></span><button type="button" data-collapse aria-expanded="true">−</button></header>
    <div class="sl-minion-tools"><input type="search" data-search placeholder="Search all minions…" aria-label="Search minions"><button type="button" data-summon>Dismiss</button></div>
    <div class="sl-minion-count" data-count></div>
    <div class="sl-minion-list" data-list role="listbox" aria-label="Minion roster"></div>
    <section class="sl-minion-detail" data-detail></section>
    <div class="sl-minion-status" data-status>Changes save automatically.</div>`;
  stage.appendChild(dock);
  const $ = (s) => dock.querySelector(s);
  const list = $('[data-list]');
  const detail = $('[data-detail]');
  const status = $('[data-status]');
  const search = $('[data-search]');
  const summon = $('[data-summon]');
  const total = $('[data-total]');
  const count = $('[data-count]');
  const collapse = $('[data-collapse]');

  const byId = (id) => records.find((m) => m && m.id === id) || null;
  const rankLabel = (rank) => rank === 'commander' ? 'Commander' : rank === 'hero' ? 'Hero' : 'Soldier';
  const rankOrder = { commander: 0, hero: 1, soldier: 2 };
  const childrenOf = (id) => records.filter((m) => m.commander_id === id);
  const isDismissed = () => records.length > 0 && records.every((m) => m.dismissed);
  const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  // Repair legacy/missing metadata in memory without changing the visual catalog.
  records.forEach((m, i) => {
    m.id = String(m.id || `minion_${i + 1}`);
    m.name = String(m.name || (i === 0 ? 'Swarm Commander' : `Soldier ${i}`));
    if (!['soldier','hero','commander'].includes(m.rank)) m.rank = i === 0 ? 'commander' : 'soldier';
    if (m.rank === 'commander') m.commander_id = null;
    if (m.commander_id && !byId(m.commander_id)) m.commander_id = null;
    m.dismissed = Boolean(m.dismissed);
  });
  // Ensure the starter command node exists even when an old save had no rank metadata.
  if (records.length && !records.some((m) => m.rank === 'commander')) {
    records[0].rank = 'commander';
    records[0].commander_id = null;
  }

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

  function renderList() {
    const rows = flattened();
    total.textContent = String(records.length);
    count.textContent = `${rows.length} shown · ${records.filter(m => m.rank === 'commander').length} commanders · ${records.filter(m => m.rank === 'hero').length} heroes · ${records.filter(m => m.rank === 'soldier').length} soldiers`;
    const height = list.clientHeight || 220;
    const start = Math.max(0, Math.floor(list.scrollTop / rowHeight) - overscan);
    const end = Math.min(rows.length, Math.ceil((list.scrollTop + height) / rowHeight) + overscan);
    list.style.height = Math.min(260, Math.max(84, Math.min(rows.length, 6) * rowHeight)) + 'px';
    list.style.overflowY = 'auto';
    list.innerHTML = '';
    const spacerTop = document.createElement('div');
    spacerTop.style.height = (start * rowHeight) + 'px';
    list.appendChild(spacerTop);
    for (let i = start; i < end; i++) {
      const m = rows[i];
      const el = document.createElement('div');
      el.className = 'sl-minion-row' + (m.id === selectedId ? ' is-selected' : '');
      el.style.height = rowHeight + 'px';
      el.dataset.id = m.id;
      const hp = Math.max(0, Math.min(100, 100 * Number(m.hp || 0) / Math.max(1, Number(m.maxHp || m.hp || 1))));
      const indent = m.rank === 'soldier' ? 12 : m.rank === 'hero' ? 6 : 0;
      el.style.paddingLeft = (8 + indent) + 'px';
      el.innerHTML = `<span class="sl-minion-avatar">${m.rank === 'commander' ? '♛' : m.rank === 'hero' ? '⚔' : '•'}</span><span class="sl-minion-row-main"><span class="sl-minion-row-name">${escapeHtml(m.name)}</span><span class="sl-minion-row-meta">${rankLabel(m.rank)} · ${m.dismissed ? 'Dismissed' : 'Active'}</span><span class="sl-minion-health"><i style="width:${hp}%"></i></span></span><span class="sl-minion-row-meta">${Math.round(Number(m.hp || 0))}/${Math.round(Number(m.maxHp || 0))}</span>`;
      list.appendChild(el);
    }
    const spacerBottom = document.createElement('div');
    spacerBottom.style.height = (Math.max(0, rows.length - end) * rowHeight) + 'px';
    list.appendChild(spacerBottom);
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
    dirty = true;
    status.textContent = 'Unsaved changes…';
    summon.textContent = isDismissed() ? 'Summon' : 'Dismiss';
    renderList();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 450);
  }
  async function save() {
    if (!dirty || saving) return;
    saving = true;
    status.textContent = 'Saving roster…';
    try {
      const payload = records.map(m => ({ id:m.id, name:m.name, rank:m.rank, commander_id:m.commander_id || null, dismissed:Boolean(m.dismissed), hp:Number(m.hp||0), max_hp:Number(m.maxHp||0), damage:Number(m.damage||0), speed:Number(m.speed||0) }));
      const res = await fetch('api/save_minion_roster.php', { method:'POST', headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken}, body:JSON.stringify({ character_id:characterId, minions:payload }) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Roster save failed');
      dirty = false; status.textContent = 'Roster saved.';
    } catch (err) { status.textContent = 'Save failed: ' + err.message; }
    finally { saving = false; if (dirty) clearTimeout(saveTimer), saveTimer = setTimeout(save, 900); }
  }

  list.addEventListener('scroll', renderList, { passive:true });
  list.addEventListener('click', e => { const row = e.target.closest('[data-id]'); if (!row) return; selectedId = row.dataset.id; renderList(); renderDetail(); });
  search.addEventListener('input', () => { query = search.value; list.scrollTop = 0; renderList(); });
  collapse.addEventListener('click', () => { collapsed = !collapsed; dock.classList.toggle('is-collapsed', collapsed); collapse.textContent = collapsed ? '+' : '−'; collapse.setAttribute('aria-expanded', String(!collapsed)); });
  summon.addEventListener('click', () => {
    const dismiss = !isDismissed();
    records.forEach(m => { m.dismissed = dismiss; if (m.holder) m.holder.visible = !dismiss; });
    summon.textContent = dismiss ? 'Summon' : 'Dismiss';
    changed();
  });
  summon.textContent = isDismissed() ? 'Summon' : 'Dismiss';
  renderList();
  if (records.length) { selectedId = records[0].id; renderDetail(); }
  return { save, refresh: () => { renderList(); if (selectedId) renderDetail(); }, select: id => { selectedId = id; renderList(); renderDetail(); }, getRecords: () => records, dispose: () => { clearTimeout(saveTimer); dock.remove(); } };
}
