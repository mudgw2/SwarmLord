# SwarmLord Golden Rules

**Status: project-wide engineering constraints. Read this document before every code change, audit, refactor, or feature implementation.**

These rules exist to stop working features from silently disappearing during unrelated development. They are requirements, not suggestions.

## 1. Preserve Existing Features — No Regressions

1. Existing, user-approved behaviour is part of the product contract.
2. Do not remove, weaken, bypass, replace, or silently alter an existing feature while working on another feature.
3. A fix in one area must not break a previously working area. This applies even when the older implementation is inconvenient or poorly structured.
4. If a requested change genuinely requires changing an existing behaviour, explain the conflict and obtain approval before changing it.
5. When a regression is reported, inspect the history and the current implementation to determine how the working behaviour was lost. Do not simply patch the visible symptom.
6. Do not mark work complete based only on syntax checks or automated tests when the requirement is visual or interactive.

## 2. Mandatory Pre-change Workflow

Before editing code:

1. Read this document.
2. Inspect the current branch, latest commit, working tree/remote state, and the current implementation. Never assume a previous chat summary describes the current code accurately.
3. Trace the complete feature path: entry point, owning module, dependencies, state, rendering, input, persistence, and cleanup as applicable.
4. Identify existing behaviour that must remain unchanged and list the regression risks.
5. Prefer fixing the actual owner of the behaviour over adding another workaround, duplicate implementation, global override, or compatibility layer.
6. Keep changes scoped. Do not opportunistically rewrite unrelated systems.

After editing code:

1. Run the relevant syntax, import, data, and automated checks.
2. Review the diff for accidental deletions, duplicate logic, changed public interfaces, stale cache keys, and unrelated modifications.
3. Run or describe a focused regression checklist covering both the new behaviour and existing invariants.
4. State exactly what was tested. Clearly distinguish static validation from live browser/gameplay verification.
5. Push changes to the active development branch and provide the exact pull command. Never imply that the user's live server has been updated by a GitHub push.

## 3. Architecture and MVC

1. Keep responsibilities separated. PHP controllers handle request orchestration; models/services own domain rules and persistence; views render UI. JavaScript modules follow the same separation of responsibilities.
2. Do not continue growing monolithic files when a responsibility can be extracted cleanly into a cohesive module.
3. Do not split files merely to meet arbitrary line counts. Split by ownership, cohesion, and dependency direction.
4. Each subsystem must have a clear owner and documented public interface. Avoid competing sources of truth and duplicated implementations.
5. Shared rules (ground height, collision, entity identity, equipment attachment, etc.) must have one authoritative implementation.
6. Avoid circular dependencies, hidden globals, and unrelated modules reaching into another subsystem's private state.
7. Refactors must preserve existing external behaviour and interfaces unless a deliberate migration is approved and tested.

## 4. World, Terrain, and Placement Invariants

1. **Every ground-seated world object must contact the actual ground surface. Floating props are defects.**
2. Use the authoritative terrain surface query for placement; do not invent separate render-only or gameplay-only ground heights.
3. Placement must account for the object's actual footprint, pivot/origin, geometry bounds, scale, and orientation. A mesh's position is not necessarily its bottom contact point.
4. On uneven or sloped terrain, use a deliberate placement strategy (for example, terrain-normal alignment or a correctly fitted base). Do not lift an object to the highest nearby sample if that makes its downhill side float.
5. Terrain, paths, buildings, foundations, stairs, trees, rocks, bushes, and settlement clutter must be checked together where their placement or deformation overlaps.
6. Terrain must not develop holes or missing polygons as a side effect of structure placement or deformation.
7. Rendered paths and props must conform to the same ground surface used by terrain and gameplay.

## 5. Collision and Camera Invariants

1. **The camera must not pass through solid building walls, doors, or other designated structural occluders.**
2. Camera obstruction must be resolved before the camera position is committed; retain a safe offset from the obstruction and preserve ground clearance.
3. Do not remove or bypass structural camera collision to fix unrelated camera, movement, or rendering issues.
4. Player movement collision, minion movement collision, and camera obstruction are related but distinct responsibilities. Changes to one must not silently disable another.
5. **NPCs and animals must have physical collision against one another. They must never overlap, merge, pass through, or occupy the same body space while moving or idle.** Collision must be enforced by the authoritative movement resolver, not only by steering/avoidance forces or visual spacing.
6. NPCs and animals must also collide with designated solid world obstacles. When blocked, navigation may choose a valid route around the obstacle; it must never advance through the obstacle to preserve a schedule or destination.
7. Test camera obstruction from outside and inside structures, around corners, through doorways, and while zooming. Test actor-vs-actor contact while stationary, approaching, crossing paths, and converging on shared destinations.

## 6. Entity and Gameplay Invariants

1. The player character is the player, not a minion and not an NPC. Titles and UI labels do not create entities.
2. Only explicitly defined/acquired minions or explicit development test spawns may enter the minion roster. Ordinary NPCs and animals must never auto-enlist.
3. Preserve the established Player → Heroes → Soldiers command hierarchy and its promotion/demotion rules.
4. A minion's creature identity is independent of command rank. Promotion/demotion may change only Hero/Soldier status and hierarchy; preserve its type, subtype, model source, appearance, grade, and every stat. Never convert a promoted creature into a humanoid NPC.
4. Development-only controls and test spawning must remain clearly separated from normal gameplay.
5. Do not change entity identity, ownership, roster membership, or saved character data as an incidental side effect of rendering or UI work.

## 7. UI, Input, and Performance Invariants

1. Existing controls and keybindings must continue to work unless a change is explicitly requested.
2. UI changes must not introduce duplicate controls, fake entities, unnecessary borders, or regressions to existing panels and interactions.
3. Preserve the high-refresh-rate target; do not introduce an arbitrary 60 FPS cap.
4. Optimizations must preserve visible correctness and gameplay behaviour. A faster but invisible, floating, clipped, or incorrectly counted entity is not a successful optimization.
5. In-game UI must be borderless by default. Do not draw borders around panels, buttons, telemetry, maps, hotbars, or decorative UI; use smoked-glass surfaces, lighting, gradients, and depth instead. Borders are permitted only on form fields when they materially improve input clarity.

## 8. Regression Checklist

Select the applicable checks for every change. Add new checks when a new invariant is established.

- [ ] Existing feature still works before and after the change.
- [ ] No unrelated feature, control, state, or saved data was removed or altered.
- [ ] Ground-seated props touch the terrain on flat and sloped ground.
- [ ] Terrain has no holes, floating path sections, or unexplained gaps.
- [ ] Player movement remains blocked by structural walls.
- [ ] NPCs and animals cannot overlap, merge, pass through, or occupy the same body space.
- [ ] NPCs and animals remain blocked by solid world obstacles and navigate around them without clipping.
- [ ] Camera remains outside structural walls and doors while orbiting/zooming.
- [ ] Player is not counted or rendered as a minion.
- [ ] Only valid minion entities appear in the roster and world.
- [ ] Existing UI controls and keybindings still function.
- [ ] JavaScript/PHP syntax and relevant automated checks pass.
- [ ] Live visual/interactive checks are recorded separately from static checks.

## 9. Change Log for Golden Rules

Add a dated entry whenever the user establishes a new non-negotiable project rule. Keep the rule in the relevant section above as well.

- 2026-12-18 — Established no-regression policy, responsibility-based MVC/module boundaries, ground-seated object placement, no terrain holes, and structural camera collision as project-wide invariants.
- 2026-12-18 — Established mandatory physical separation for NPCs and animals: no body overlap/merging/clipping, with obstacle collision enforced by movement resolution.
- 2026-12-18 — Established that Hero/Soldier promotion changes roster status only; creature species, appearance, model source, and stats must remain unchanged.
- 2026-12-18 — Established a borderless in-game UI standard: decorative panel/control borders are prohibited; form-field borders are optional and only used for input clarity.
