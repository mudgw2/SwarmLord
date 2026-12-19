// Avatar animation discovery and weapon-aware attack selection.
export function resolveJumpClipName(animationsByName, preferredClip) {
  if (preferredClip && animationsByName.has(preferredClip)) return preferredClip;
  const candidates = ['Jump_air', 'Jump_Air', 'Jump_Loop', 'Jump', 'Jump_Start', 'jump_air', 'jump'];
  for (const name of candidates) if (animationsByName.has(name)) return name;
  for (const key of animationsByName.keys()) if (String(key).toLowerCase().includes('jump')) return key;
  return null;
}

export function classifyWeapon(weaponId = '') {
  const value = String(weaponId || '').toLowerCase();
  if (/(staff|wand|spear|polearm)/.test(value)) return 'staff';
  if (/(axe|hammer|mace|club)/.test(value)) return 'heavy';
  if (/(bow|crossbow)/.test(value)) return 'ranged';
  if (/(dagger|knife)/.test(value)) return 'dagger';
  return 'sword';
}

export function findAttackAnimation(animations, weaponId = '') {
  const category = classifyWeapon(weaponId);
  const attackPattern = /(attack|swing|slash|strike|melee|sword|axe|staff|club|punch|combat)/i;
  const locomotionPattern = /(idle|walk|run|sprint|jump|death|die|hurt|hit.?react|block|equip|unequip)/i;
  const categoryPatterns = {
    staff: /(staff|spear|polearm|thrust|cast|swing)/i,
    heavy: /(axe|hammer|mace|club|heavy|overhead|smash)/i,
    ranged: /(bow|crossbow|shoot|draw|release)/i,
    dagger: /(dagger|knife|stab|thrust|quick)/i,
    sword: /(sword|blade|slash|swing|1h|one.?hand)/i,
  };
  const candidates = animations
    .filter(clip => attackPattern.test(clip.name) && !locomotionPattern.test(clip.name))
    .map(clip => {
      let score = 0;
      if (categoryPatterns[category].test(clip.name)) score += 12;
      if (/(attack|swing|slash|strike|melee)/i.test(clip.name)) score += 8;
      if (/(combo|heavy|strong|power)/i.test(clip.name)) score += 2;
      if (clip.duration > 0 && clip.duration <= 2.2) score += 2;
      if (clip.duration > 3.5) score -= 3;
      return { name: clip.name, duration: clip.duration, score };
    })
    .sort((a, b) => b.score - a.score || a.duration - b.duration || a.name.localeCompare(b.name));
  return candidates[0] || null;
}

export function getCombatAnimationCatalog(animations) {
  const attackPattern = /(attack|swing|slash|strike|melee|sword|axe|staff|club|punch|combat)/i;
  const locomotionPattern = /(idle|walk|run|sprint|jump|death|die|hurt|hit.?react|block|equip|unequip)/i;
  return animations.filter(clip => attackPattern.test(clip.name) && !locomotionPattern.test(clip.name))
    .map(clip => ({ name: clip.name, duration: Number(clip.duration.toFixed(3)) }));
}
