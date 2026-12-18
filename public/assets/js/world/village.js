import * as THREE from 'three';
import { createAvatarInstance } from '../avatarFactory.js';
import { createWorldCombatant } from './combat.js';
import { hashCoords, mulberry32 } from './seed-terrain.js';

export function createVillage({ scene, terrain, glbUrl = './assets/models/core-humanoid.glb' }) {
  const root = new THREE.Group();
  root.name = 'seeded-starter-village';
  scene.add(root);
  const seed = Math.floor(hashCoords(terrain.seed, 0x71a11, 0x4492) * 2147483647);
  const rng = mulberry32(seed);
  const materials = {
    wall: new THREE.MeshStandardMaterial({ color: 0xb99a6d, roughness: 1, flatShading: true }),
    hall: new THREE.MeshStandardMaterial({ color: 0x98764f, roughness: 1, flatShading: true }),
    thatch: new THREE.MeshStandardMaterial({ color: 0x9a8048, roughness: 1, flatShading: true }),
    grass: new THREE.MeshStandardMaterial({ color: 0x667b45, roughness: 1, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ color: 0x60452f, roughness: 1, flatShading: true }),
    door: new THREE.MeshStandardMaterial({ color: 0x39291f, roughness: 1, flatShading: true }),
    stone: new THREE.MeshStandardMaterial({ color: 0x77766d, roughness: 1, flatShading: true }),
    path: new THREE.MeshStandardMaterial({ color: 0x9b896c, roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: 0x438eaa, roughness: 0.2, metalness: 0.1 }),
    crop: new THREE.MeshStandardMaterial({ color: 0x8b9b45, roughness: 1 }),
    cropAlt: new THREE.MeshStandardMaterial({ color: 0xb0a34c, roughness: 1 }),
  };
  const sharedGeometries = [];
  const addMesh = (geometry, material, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  const ground = (x, z) => terrain.getGroundHeight(x, z) + 0.035;
  const conform = (spec) => terrain.addGroundConformity?.(spec);

  // Warm village lights are kept inexpensive: no shadow maps, short ranges,
  // and a shared night factor driven by the same solar curve as the world.
  const villageLights = [];
  const flameMaterial = new THREE.MeshStandardMaterial({
    color: 0xffb34d, emissive: 0xff6a16, emissiveIntensity: 2.2,
    roughness: 0.55, transparent: true
  });
  const candleMaterial = new THREE.MeshStandardMaterial({ color: 0xe8d7a8, roughness: 1 });
  const innerFlameMaterial = new THREE.MeshBasicMaterial({ color: 0xffe6a0, transparent: true, opacity: 0.92 });
  const smokeMaterial = new THREE.MeshBasicMaterial({ color: 0x77736d, transparent: true, opacity: 0.22, depthWrite: false });
  const smokeGeometry = new THREE.SphereGeometry(0.035, 5, 4);
  function addFlameLight(parent, x, y, z, range = 7, intensity = 1.15, scale = 1, kind = 'torch') {
    const flame = new THREE.Group();
    flame.name = 'village-lamp-flame';
    flame.position.set(x, y, z);
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.078 * scale, 0.29 * scale, 7), flameMaterial);
    outer.position.y = 0.105 * scale;
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.038 * scale, 0.19 * scale, 6), innerFlameMaterial);
    inner.position.set(0, 0.085 * scale, 0.006 * scale);
    flame.add(outer, inner);
    parent.add(flame);
    const glow = new THREE.PointLight(0xffa34f, 0, range, 2);
    glow.position.set(x, y + 0.08 * scale, z);
    glow.castShadow = false;
    parent.add(glow);
    const smoke = [];
    if (kind === 'torch') {
      for (let i = 0; i < 4; i++) {
        const particle = new THREE.Mesh(smokeGeometry, smokeMaterial.clone());
        particle.position.set(x, y + 0.24 + i * 0.13, z);
        particle.visible = false;
        parent.add(particle);
        smoke.push({ mesh: particle, phase: i * 1.73, age: i * 0.23, life: 1.7 + i * 0.12 });
      }
    }
    villageLights.push({ flame, outer, inner, glow, smoke, kind, x, y, z, scale, intensity, phase: rng() * Math.PI * 2 });
    return { flame, glow };
  }
  function addCandle(parent, x, y, z, scale = 1) {
    const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.075 * scale, 0.09 * scale, 0.11 * scale, 8),
      new THREE.MeshStandardMaterial({ color: 0x796347, metalness: 0.35, roughness: 0.7 }));
    holder.position.set(x, y + 0.055 * scale, z);
    parent.add(holder);
    const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.045 * scale, 0.05 * scale, 0.2 * scale, 7), candleMaterial);
    wax.position.set(x, y + 0.19 * scale, z);
    parent.add(wax);
    addFlameLight(parent, x, y + 0.36 * scale, z, 4.8, 0.52, 0.55 * scale, 'candle');
  }
  function addWallTorch(x, z, radius, doorAngle, flatY, isHall) {
    // Right-hand jamb as viewed from outside the entrance.
    const rightX = Math.cos(doorAngle), rightZ = -Math.sin(doorAngle);
    // Mount well clear of the doorway and its approach. Project the
    // tangential offset back onto the outer wall so the bracket stays seated.
    const lateral = (isHall ? 2.2 : 1.75) * 0.5 + 0.82;
    const radial = Math.sqrt(Math.max(0.01, (radius + 0.10) ** 2 - lateral ** 2));
    const mountX = x + Math.sin(doorAngle) * radial + rightX * lateral;
    const mountZ = z + Math.cos(doorAngle) * radial + rightZ * lateral;
    const shaftTilt = -0.16;
    const shaftLength = 0.72;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, shaftLength, 9), materials.wood);
    shaft.position.set(mountX, flatY + 1.62, mountZ);
    shaft.rotation.z = shaftTilt;
    root.add(shaft);

    // A compact wooden/iron cup sits directly on the tilted shaft axis;
    // matching the stem's angle prevents the flame head looking detached.
    const headX = mountX + Math.sin(shaftTilt) * (shaftLength * 0.5);
    const headY = flatY + 1.62 + Math.cos(shaftTilt) * (shaftLength * 0.5);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.072, 0.075, 9),
      new THREE.MeshStandardMaterial({ color: 0x34312b, metalness: 0.62, roughness: 0.68 }));
    collar.position.set(headX, headY, mountZ);
    collar.rotation.z = shaftTilt;
    root.add(collar);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.072, 0.14, 9, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x493526, roughness: 0.88, side: THREE.DoubleSide }));
    cup.position.set(headX + Math.sin(shaftTilt) * 0.075, headY + Math.cos(shaftTilt) * 0.075, mountZ);
    cup.rotation.z = shaftTilt;
    root.add(cup);
    addFlameLight(root, headX + Math.sin(shaftTilt) * 0.15,
      headY + Math.cos(shaftTilt) * 0.15 + 0.07, mountZ, 10, 1.35, 1.15);
  }
  function addTikiTorch(x, z) {
    const y = terrain.getGroundHeight(x, z);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.11, 1.65, 7), materials.wood);
    shaft.position.set(x, y + 0.82, z);
    shaft.rotation.z = -0.045;
    root.add(shaft);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.14, 0.18, 7), materials.wood);
    collar.position.set(x, y + 1.65, z);
    root.add(collar);
    addFlameLight(root, x, y + 1.86, z, 12, 1.5, 1.25);
  }
  function updateVillageLighting(hour = 12, dt = 0.016) {
    const solarElevation = Math.sin(((hour - 6) / 24) * Math.PI * 2);
    const daylight = THREE.MathUtils.smoothstep(solarElevation, -0.12, 0.2);
    const night = 1 - daylight;
    const time = performance.now() * 0.001;
    for (const source of villageLights) {
      const flicker = 0.88
        + Math.sin(time * 17.3 + source.phase) * 0.075
        + Math.sin(time * 29.1 + source.phase * 1.91) * 0.045
        + Math.sin(time * 43.7 + source.phase * 0.73) * 0.025
        + Math.sin(time * 7.1 + source.phase * 2.3) * 0.025;
      const brightness = source.kind === 'torch' ? 2 : 1;
      source.glow.intensity = source.intensity * brightness * night * flicker;
      source.flame.visible = night > 0.035;
      const flutter = Math.sin(time * 11.5 + source.phase) * 0.16 + Math.sin(time * 19.7 + source.phase * 1.4) * 0.09;
      source.flame.scale.set(1 + flutter * 0.22, 0.82 + flicker * 0.22 + flutter, 1 + Math.sin(time * 15.2 + source.phase) * 0.12);
      source.flame.rotation.z = Math.sin(time * 8.7 + source.phase) * 0.13 + Math.sin(time * 21.3 + source.phase * 0.6) * 0.055;
      source.outer.rotation.z = Math.sin(time * 14.2 + source.phase) * 0.12;
      source.inner.rotation.z = -source.flame.rotation.z * 0.7;
      source.inner.material.opacity = 0.78 + Math.sin(time * 18.6 + source.phase) * 0.12;
      if (source.smoke?.length) {
        for (const particle of source.smoke) {
          particle.age += Math.max(0, Math.min(0.05, dt));
          if (particle.age >= particle.life) {
            particle.age = 0;
            particle.life = 1.45 + Math.random() * 1.1;
            particle.mesh.position.set(source.x + (Math.random() - 0.5) * 0.06, source.y + 0.22, source.z + (Math.random() - 0.5) * 0.06);
          }
          const t = particle.age / particle.life;
          particle.mesh.visible = night > 0.035 && t < 1;
          particle.mesh.position.y = source.y + 0.22 + t * 1.65;
          particle.mesh.position.x = source.x + Math.sin(time * 1.7 + particle.phase) * (0.05 + t * 0.2);
          particle.mesh.position.z = source.z + Math.cos(time * 1.35 + particle.phase) * (0.04 + t * 0.15);
          const size = (0.55 + t * 1.7) * (source.scale || 1);
          particle.mesh.scale.setScalar(size);
          particle.mesh.material.opacity = (1 - t) * 0.24;
        }
      }
    }
  }
  const center = new THREE.Vector3(0, ground(0, 0), 0);

  function addPath(points, width = 1.05) {
    // The deformation modifier and visible ribbon follow the same authored
    // polyline. Curved interpolation previously bowed the render mesh away
    // from its ground modifier and fixed tessellation bridged steep slopes.
    if (!Array.isArray(points) || points.length < 2) return;
    terrain.addNaturalExclusion?.({ type: 'path', points, width: width + 3.0 });
    conform({ type: 'path', points, width, feather: 1.15, id: `village-path-${Math.round(points[0][0] * 10)}-${Math.round(points[0][1] * 10)}-${Math.round(points[points.length - 1][0] * 10)}` });

    const positions = [];
    const indices = [];
    const maxSegmentLength = 0.35;
    const halfWidth = width * 0.5;
    const surfaceOffset = 0.02;
    let vertexRow = 0;

    // Shared miter offsets make adjacent segments meet cleanly at corners
    // without narrowing the path or leaving triangular holes at bends.
    const waypointSide = (index) => {
      const current = points[index];
      const previous = index > 0 ? points[index - 1] : null;
      const next = index < points.length - 1 ? points[index + 1] : null;
      let nx = 0, nz = 0;
      if (previous) {
        const dx = current[0] - previous[0], dz = current[1] - previous[1];
        const length = Math.hypot(dx, dz) || 1;
        nx += dz / length;
        nz += -dx / length;
      }
      if (next) {
        const dx = next[0] - current[0], dz = next[1] - current[1];
        const length = Math.hypot(dx, dz) || 1;
        nx += dz / length;
        nz += -dx / length;
      }
      const magnitude = Math.hypot(nx, nz);
      if (magnitude < 0.001) {
        const dx = next ? next[0] - current[0] : current[0] - previous[0];
        const dz = next ? next[1] - current[1] : current[1] - previous[1];
        const length = Math.hypot(dx, dz) || 1;
        return [dz / length * halfWidth, -dx / length * halfWidth];
      }
      nx /= magnitude;
      nz /= magnitude;
      const reference = next || previous;
      const dx = next ? reference[0] - current[0] : current[0] - reference[0];
      const dz = next ? reference[1] - current[1] : current[1] - reference[1];
      const length = Math.hypot(dx, dz) || 1;
      const referenceNX = dz / length;
      const referenceNZ = -dx / length;
      const denominator = Math.max(0.4, Math.abs(nx * referenceNX + nz * referenceNZ));
      const miterLength = Math.min(halfWidth * 2.25, halfWidth / denominator);
      return [nx * miterLength, nz * miterLength];
    };

    for (let segment = 0; segment < points.length - 1; segment++) {
      const [ax, az] = points[segment];
      const [bx, bz] = points[segment + 1];
      const dx = bx - ax, dz = bz - az;
      const length = Math.hypot(dx, dz);
      if (length < 0.001) continue;
      const steps = Math.max(1, Math.ceil(length / maxSegmentLength));
      const segmentSide = [dz / length * halfWidth, -dx / length * halfWidth];
      const startSide = waypointSide(segment);
      const endSide = waypointSide(segment + 1);

      for (let step = 0; step <= steps; step++) {
        const t = step / steps;
        const centerX = ax + dx * t;
        const centerZ = az + dz * t;
        const side = step === 0 ? startSide : step === steps ? endSide : segmentSide;
        const leftX = centerX + side[0], leftZ = centerZ + side[1];
        const rightX = centerX - side[0], rightZ = centerZ - side[1];
        positions.push(leftX, terrain.getGroundHeight(leftX, leftZ) + surfaceOffset, leftZ);
        positions.push(rightX, terrain.getGroundHeight(rightX, rightZ) + surfaceOffset, rightZ);
        if (step < steps) {
          const a = vertexRow * 2;
          indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
          vertexRow++;
        }
      }
      // The next segment begins with its own copy of the shared waypoint row.
      vertexRow++;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, materials.path);
    mesh.name = 'village-footpath';
    mesh.receiveShadow = true;
    mesh.material.side = THREE.DoubleSide;
    root.add(mesh);
  }
  const stairCollisionZones = [];

  function addRoundHouse(x, z, radius, isHall = false, roofType = 'thatch', doorAngle = 0) {
    // Every building gets a genuinely level construction pad. The terrain
    // is raised/cut to the highest natural point inside the footprint, then
    // feathered into the surrounding landscape beyond the foundation.
    const padRadius = radius * 1.12;
    terrain.addNaturalExclusion?.({ type: 'circle', x, z, radius: padRadius + 5.0 });
    const padId = terrain.addGroundConformity?.({
      type: 'circle', x, z, radius: padRadius,
      targetMode: 'max', feather: 2.4, priority: 20,
      id: `building-pad-${Math.round(x * 10)}-${Math.round(z * 10)}`
    });
    const flatGroundY = terrain.getGroundHeight(x, z);
    const y = flatGroundY;
    const interiorFloorY = flatGroundY + 0.06;
    // Keep the terrain mesh continuous beneath the structure. The level
    // construction pad places the interior floor slightly above this surface;
    // no render-only hole or terrain depression is needed.

    // Only build a terrain transition OUTSIDE the structure. The previous
    // square ground cap crossed the doorway and covered the room with a second
    // terrain surface, causing visible seams and the impression of ground
    // growing through the interior. The building pad itself is handled by the
    // terrain deformation system; this annulus simply resolves coarse chunk
    // interpolation around the exterior foundation.
    const transitionInner = radius * 1.035;
    const transitionOuter = padRadius + 2.4;
    const radialSegments = 12;
    const angularSegments = 96;
    const transitionPositions = [];
    const transitionIndices = [];
    for (let ring = 0; ring <= radialSegments; ring++) {
      const t = ring / radialSegments;
      const r = transitionInner + (transitionOuter - transitionInner) * t;
      for (let segment = 0; segment <= angularSegments; segment++) {
        const angle = (segment / angularSegments) * Math.PI * 2;
        const worldX = x + Math.cos(angle) * r;
        const worldZ = z + Math.sin(angle) * r;
        transitionPositions.push(worldX, terrain.getGroundHeight(worldX, worldZ) + 0.018, worldZ);
      }
    }
    for (let ring = 0; ring < radialSegments; ring++) {
      for (let segment = 0; segment < angularSegments; segment++) {
        const a = ring * (angularSegments + 1) + segment;
        const b = a + angularSegments + 1;
        transitionIndices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const transitionGeometry = new THREE.BufferGeometry();
    transitionGeometry.setAttribute('position', new THREE.Float32BufferAttribute(transitionPositions, 3));
    transitionGeometry.setIndex(transitionIndices);
    transitionGeometry.computeVertexNormals();
    const groundTransition = new THREE.Mesh(transitionGeometry, materials.grass);
    groundTransition.name = isHall ? 'town-hall-exterior-ground-transition' : 'hut-exterior-ground-transition';
    groundTransition.receiveShadow = true;
    groundTransition.material.side = THREE.DoubleSide;
    root.add(groundTransition);

    const height = isHall ? 5.2 : 3.15;
    const doorWidth = isHall ? 2.2 : 1.75;
    const wallMat = isHall ? materials.hall : materials.wall;
    // Leave a real doorway gap in the circular wall. The wall and roof are
    // open-ended shells, so the building has a visible, accessible interior.
    const doorwayHalfAngle = Math.asin(Math.min(0.8, (doorWidth * 0.5 + 0.07) / radius));
    const wallStart = doorAngle + doorwayHalfAngle;
    const wallLength = Math.PI * 2 - doorwayHalfAngle * 2;
    // Keep the wall plumb: tapering the bottom outward created visibly
    // leaning walls and made the foundation contact inconsistent. Sink the
    // lower edge slightly into the level pad so no daylight line remains.
    let wallShell;
    if (isHall) {
      // Three genuine wall openings are built into the curved shell. Each
      // opening has a lower wall panel, upper panel, transparent pane and
      // timber frame; there is no opaque wall surface behind the glazing.
      const windowBottom = 2.05;
      const windowHeight = 1.15;
      const windowWidth = 1.35;
      const windowHalfAngle = Math.asin((windowWidth * 0.5) / radius);
      const windowCenters = [0.24, 0.50, 0.76].map((fraction) => wallStart + wallLength * fraction);
      const cuts = windowCenters.map((angle) => ({
        start: angle - windowHalfAngle,
        end: angle + windowHalfAngle
      })).sort((a, b) => a.start - b.start);
      const addWallArc = (start, end, bottom, top, name) => {
        if (end - start < 0.015 || top - bottom < 0.04) return;
        const mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(radius, radius, top - bottom, Math.max(2, Math.ceil((end - start) * 18)), 1, true, start, end - start),
          wallMat.clone()
        );
        mesh.name = name;
        mesh.position.set(x, flatGroundY + (bottom + top) * 0.5, z);
        mesh.material.side = THREE.DoubleSide;
        mesh.receiveShadow = true;
        root.add(mesh);
        return mesh;
      };
      let cursor = wallStart;
      for (let index = 0; index < cuts.length; index++) {
        const cut = cuts[index];
        addWallArc(cursor, cut.start, 0, height + 0.12, 'town-hall-wall-section');
        addWallArc(cut.start, cut.end, 0, windowBottom, 'town-hall-window-lower-wall');
        addWallArc(cut.start, cut.end, windowBottom + windowHeight, height + 0.12, 'town-hall-window-upper-wall');

        const angle = (cut.start + cut.end) * 0.5;
        const wx = x + Math.sin(angle) * (radius - 0.015);
        const wz = z + Math.cos(angle) * (radius - 0.015);
        const glass = new THREE.Mesh(
          new THREE.PlaneGeometry(windowWidth - 0.12, windowHeight - 0.12),
          new THREE.MeshPhysicalMaterial({
            color: 0x9bc6d2, emissive: 0x263f48, emissiveIntensity: 0.16,
            transparent: true, opacity: 0.24, roughness: 0.12,
            metalness: 0.04, side: THREE.DoubleSide, depthWrite: false
          })
        );
        glass.name = 'town-hall-transparent-window-glass';
        glass.position.set(wx, flatGroundY + windowBottom + windowHeight * 0.5, wz);
        glass.rotation.y = angle;
        root.add(glass);

        const frameMaterial = materials.wood;
        const frame = new THREE.Group();
        frame.name = 'town-hall-window-frame';
        frame.position.set(x + Math.sin(angle) * (radius + 0.025),
          flatGroundY + windowBottom + windowHeight * 0.5,
          z + Math.cos(angle) * (radius + 0.025));
        frame.rotation.y = angle;
        const addFramePiece = (w, h, d, px, py) => {
          const piece = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMaterial);
          piece.position.set(px, py, 0);
          piece.castShadow = true;
          frame.add(piece);
        };
        addFramePiece(0.09, windowHeight + 0.08, 0.12, -windowWidth * 0.5, 0);
        addFramePiece(0.09, windowHeight + 0.08, 0.12, windowWidth * 0.5, 0);
        addFramePiece(windowWidth + 0.08, 0.09, 0.12, 0, -windowHeight * 0.5);
        addFramePiece(windowWidth + 0.08, 0.09, 0.12, 0, windowHeight * 0.5);
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.055, windowHeight, 0.10), frameMaterial);
        frame.add(mullion);
        root.add(frame);
        cursor = cut.end;
      }
      addWallArc(cursor, wallStart + wallLength, 0, height + 0.12, 'town-hall-wall-section');
    } else {
      wallShell = addMesh(new THREE.CylinderGeometry(radius, radius, height + 0.12, 64, 1, true, wallStart, wallLength),
        wallMat, x, flatGroundY + (height / 2) - 0.06, z);
      wallShell.material = wallMat.clone();
      wallShell.material.side = THREE.DoubleSide;
    }
    const roofMat = (roofType === 'grass' ? materials.grass : materials.thatch).clone();
    roofMat.side = THREE.DoubleSide;
    const roof = addMesh(new THREE.ConeGeometry(radius * (isHall ? 1.28 : 1.22), isHall ? 2.8 : 1.9, 40, 1, true),
      roofMat, x, y + height + (isHall ? 1.35 : 0.82), z);
    roof.name = isHall ? 'town-hall-roof-shell' : 'hut-roof-shell';
    // One level foundation slab runs beneath the wall ring and slightly
    // beyond it. This overlaps the wall base so no daylight gap is visible.
    // Its centre is also the finished interior floor elevation.
    // Use a deep foundation plinth rather than a thin floor disc. Its top
    // remains at the finished interior-floor datum, while the extended sides
    // run well below the terrain to conceal gaps on uneven ground.
    const foundationDepth = 1.8;
    const floorGeometry = new THREE.CylinderGeometry(radius * 1.105, radius * 1.105, foundationDepth, 64);
    const floor = new THREE.Mesh(floorGeometry, materials.path);
    floor.position.set(x, interiorFloorY - foundationDepth * 0.5, z);
    floor.name = isHall ? 'town-hall-level-foundation-floor' : 'hut-level-foundation-floor';
    floor.receiveShadow = true;
    floor.material.side = THREE.DoubleSide;
    root.add(floor);
    // Add a dedicated, opaque room floor slightly above the foundation cap.
    // This closes any residual gaps caused by coarse streamed terrain triangles;
    // the landscape mesh is not relied upon to provide the building interior.
    const interiorFloor = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 1.045, 64),
      materials.path.clone()
    );
    interiorFloor.name = isHall ? 'town-hall-interior-floor' : 'hut-interior-floor';
    interiorFloor.rotation.x = -Math.PI / 2;
    interiorFloor.position.set(x, interiorFloorY + 0.018, z);
    interiorFloor.receiveShadow = true;
    root.add(interiorFloor);

    // Build actual stairs: level horizontal treads with vertical risers.
    // The walkable terrain ramp follows the same run and deliberately has
    // higher priority than the building pad only along this doorway corridor.
    const stairMaterial = materials.stone.clone();
    const stairCount = 3;
    const stairWidth = doorWidth + 0.15;
    const stairInnerDistance = radius - 0.28;
    const stairOuterDistance = radius + 0.72;
    const stairRun = stairOuterDistance - stairInnerDistance;
    const stairDepth = stairRun / stairCount;
    const stairOuterX = x + Math.sin(doorAngle) * stairOuterDistance;
    const stairOuterZ = z + Math.cos(doorAngle) * stairOuterDistance;
    const stairInnerX = x + Math.sin(doorAngle) * stairInnerDistance;
    const stairInnerZ = z + Math.cos(doorAngle) * stairInnerDistance;
    const stairStartY = terrain.getGroundHeight(stairOuterX, stairOuterZ);
    const stairEndY = interiorFloorY;
    stairCollisionZones.push({
      x, z, doorAngle, width: stairWidth, outerDistance: stairOuterDistance,
      innerDistance: stairInnerDistance, startY: stairStartY, endY: stairEndY,
      stepCount: stairCount
    });
    terrain.addGroundConformity?.({
      type: 'path',
      points: [[stairOuterX, stairOuterZ], [stairInnerX, stairInnerZ]],
      width: stairWidth + 0.12,
      feather: 0.35,
      targetHeightStart: stairStartY,
      targetHeightEnd: stairEndY,
      priority: 21,
      id: `building-entry-ramp-${Math.round(x * 10)}-${Math.round(z * 10)}`
    });
    for (let step = 0; step < stairCount; step++) {
      const lowerProgress = step / stairCount;
      const upperProgress = (step + 1) / stairCount;
      const treadProgress = (lowerProgress + upperProgress) * 0.5;
      const lowerY = THREE.MathUtils.lerp(stairStartY, stairEndY, lowerProgress);
      const upperY = THREE.MathUtils.lerp(stairStartY, stairEndY, upperProgress);
      const treadY = upperY + 0.018;
      const distance = stairOuterDistance - (step + 0.5) * stairDepth;
      const stepX = x + Math.sin(doorAngle) * distance;
      const stepZ = z + Math.cos(doorAngle) * distance;
      const tread = addMesh(
        new THREE.BoxGeometry(stairWidth, 0.10, stairDepth + 0.025),
        stairMaterial,
        stepX, treadY - 0.05, stepZ
      );
      tread.name = isHall ? `town-hall-entry-tread-${step + 1}` : `hut-entry-tread-${step + 1}`;
      tread.rotation.y = doorAngle;
      tread.receiveShadow = true;
      {
        const riserDistance = stairOuterDistance - step * stairDepth;
        const riserX = x + Math.sin(doorAngle) * riserDistance;
        const riserZ = z + Math.cos(doorAngle) * riserDistance;
        const riserHeight = Math.max(0.08, upperY - lowerY);
        const riser = addMesh(
          new THREE.BoxGeometry(stairWidth, riserHeight, 0.12),
          stairMaterial,
          riserX, (upperY + lowerY) * 0.5, riserZ
        );
        riser.name = isHall ? `town-hall-entry-riser-${step}` : `hut-entry-riser-${step}`;
        riser.rotation.y = doorAngle;
        riser.castShadow = true;
        riser.receiveShadow = true;
      }
    }

    // Timber wall ring follows the same doorway opening.
    addMesh(new THREE.CylinderGeometry(radius * 1.025, radius * 1.025, 0.18, 40, 1, true, wallStart, wallLength),
      materials.wood, x, y + height * 0.76, z);
    // Restore the missing wall above the doorway. The main cylindrical wall
    // intentionally has a full-height entrance cut, so this curved header
    // segment bridges the opening from the top of the door to the roof line.

    const doorwayHeader = addMesh(
      new THREE.CylinderGeometry(radius, radius, Math.max(0.2, height - 2.15), 24, 1, true,
        doorAngle - doorwayHalfAngle, doorwayHalfAngle * 2),
      wallMat, x, flatGroundY + (height + 2.15) * 0.5, z
    );
    doorwayHeader.name = isHall ? 'town-hall-doorway-wall-header' : 'hut-doorway-wall-header';
    doorwayHeader.material = wallMat.clone();
    doorwayHeader.material.side = THREE.DoubleSide;
    const dx = Math.sin(doorAngle), dz = Math.cos(doorAngle);
    // Door frame: two upright jambs and a substantial lintel make the
    // entrance read as a built opening rather than a hole in the wall.
    const frameDepth = 0.28;
    const frameRadial = radius + 0.025;
    const jambHeight = 2.15;
    const jambCenterY = y + jambHeight * 0.5;
    const jambOffset = doorWidth * 0.5 + 0.015;
    const jambLeft = addMesh(new THREE.BoxGeometry(0.18, jambHeight, frameDepth), materials.wood,
      x + dx * frameRadial - Math.cos(doorAngle) * jambOffset, jambCenterY,
      z + dz * frameRadial + Math.sin(doorAngle) * jambOffset);
    jambLeft.rotation.y = doorAngle;
    const jambRight = addMesh(new THREE.BoxGeometry(0.18, jambHeight, frameDepth), materials.wood,
      x + dx * frameRadial + Math.cos(doorAngle) * jambOffset, jambCenterY,
      z + dz * frameRadial - Math.sin(doorAngle) * jambOffset);
    jambRight.rotation.y = doorAngle;
    const threshold = addMesh(new THREE.BoxGeometry(doorWidth, 0.12, 0.38), materials.wood,
      x + dx * (radius - 0.08), interiorFloorY - 0.042, z + dz * (radius - 0.08));
    threshold.rotation.y = doorAngle;
    // Hinge the door at its left edge (as viewed from outside), not its center.
    const doorPivot = new THREE.Group();
    doorPivot.position.set(
      x + dx * (radius + 0.035) - Math.cos(doorAngle) * (doorWidth * 0.5),
      y + 1.025,
      z + dz * (radius + 0.035) + Math.sin(doorAngle) * (doorWidth * 0.5)
    );
    doorPivot.rotation.y = doorAngle;
    root.add(doorPivot);
    const door = new THREE.Mesh(new THREE.BoxGeometry(doorWidth - 0.06, 2.05, 0.16), materials.door);
    door.position.x = (doorWidth - 0.06) * 0.5;
    door.castShadow = true;
    door.receiveShadow = true;
    doorPivot.add(door);
    // Small lintel makes the entrance legible at gameplay distance.
    const lintel = addMesh(new THREE.BoxGeometry(doorWidth + 0.22, 0.20, frameDepth), materials.wood,
      x + dx * (frameRadial + 0.01), y + jambHeight + 0.035, z + dz * (frameRadial + 0.01));
    lintel.rotation.y = doorAngle;
    addWallTorch(x, z, radius, doorAngle, flatGroundY, isHall);

    let furnitureRoot = null;
    if (!isHall) {
      // Interior furnishings are placed in a local doorway-facing coordinate
      // frame so every hut has a readable, furnished room when entered.
      const interior = new THREE.Group();
      furnitureRoot = interior;
      interior.position.set(x, interiorFloorY + 0.025, z);
      interior.rotation.y = doorAngle;
      root.add(interior);
      // A candle sits on the work table and another on the wall shelf.
      addCandle(interior, radius * 0.34, 0.91, -radius * 0.12, 0.9);
      addCandle(interior, radius * 0.25, 1.84, -radius * 0.72, 0.72);
      const insideBox = (name, geometry, material, px, py, pz) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = name;
        mesh.position.set(px, py, pz);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        interior.add(mesh);
        return mesh;
      };
      const timber = materials.wood;
      const linen = new THREE.MeshStandardMaterial({ color: isHall ? 0x8f7852 : 0x9b8064, roughness: 1 });
      const pale = new THREE.MeshStandardMaterial({ color: 0xc5b99b, roughness: 1 });
      const darkStone = new THREE.MeshStandardMaterial({ color: 0x514d45, roughness: 1 });
      // Bed / sleeping pallet against the rear-left wall.
      insideBox('interior-bed-frame', new THREE.BoxGeometry(1.25, 0.2, 1.75), timber, -radius * 0.34, 0.17, -radius * 0.34);
      insideBox('interior-bed-mattress', new THREE.BoxGeometry(1.12, 0.16, 1.58), linen, -radius * 0.34, 0.34, -radius * 0.34);
      insideBox('interior-bed-pillow', new THREE.BoxGeometry(0.72, 0.13, 0.38), pale, -radius * 0.34, 0.47, -radius * 0.82);
      // Work table and stools near the opposite wall.
      insideBox('interior-table-top', new THREE.BoxGeometry(1.25, 0.13, 0.82), timber, radius * 0.34, 0.82, -radius * 0.12);
      for (const [sx, sz] of [[-0.48,-0.27],[0.48,-0.27],[-0.48,0.27],[0.48,0.27]]) {
        insideBox('interior-table-leg', new THREE.BoxGeometry(0.12, 0.78, 0.12), timber,
          radius * 0.34 + sx, 0.39, -radius * 0.12 + sz);
      }
      insideBox('interior-stool-seat', new THREE.BoxGeometry(0.48, 0.14, 0.48), timber, radius * 0.28, 0.48, radius * 0.52);
      insideBox('interior-stool-leg-a', new THREE.BoxGeometry(0.09, 0.45, 0.09), timber, radius * 0.12, 0.225, radius * 0.38);
      insideBox('interior-stool-leg-b', new THREE.BoxGeometry(0.09, 0.45, 0.09), timber, radius * 0.44, 0.225, radius * 0.38);
      // Storage chest and wall shelf.
      insideBox('interior-storage-chest', new THREE.BoxGeometry(0.86, 0.62, 0.62), timber, -radius * 0.55, 0.34, radius * 0.18);
      insideBox('interior-chest-lid', new THREE.BoxGeometry(0.9, 0.12, 0.66), pale, -radius * 0.55, 0.7, radius * 0.18);
      insideBox('interior-wall-shelf', new THREE.BoxGeometry(1.1, 0.12, 0.3), timber, radius * 0.25, 1.72, -radius * 0.72);
      for (let i = 0; i < 3; i++) {
        insideBox('interior-shelf-pot', new THREE.CylinderGeometry(0.11, 0.14, 0.24, 7), pale,
          radius * 0.02 + i * 0.32, 1.9, -radius * 0.72);
      }
      // Stone hearth and a dark fire bed; no active flame/light is spawned.
      insideBox('interior-hearth', new THREE.CylinderGeometry(0.58, 0.68, 0.22, 8), darkStone,
        0, 0.12, -radius * 0.72);
      insideBox('interior-fire-bed', new THREE.CylinderGeometry(0.32, 0.32, 0.06, 8),
        new THREE.MeshStandardMaterial({ color: 0x282522, roughness: 1 }), 0, 0.25, -radius * 0.72);
      // Exposed roof rafters add visible structure from inside the room.
      for (let beam = -1; beam <= 1; beam++) {
        const rafter = insideBox('interior-roof-rafter',
          new THREE.BoxGeometry(0.12, height * 0.72, 0.14), timber,
          beam * radius * 0.48, height * 0.48, -radius * 0.12);
        rafter.rotation.z = beam * 0.13;
      }
  
      // Fine construction details turn the placeholder props into recognizable
      // furniture. Keep these pieces parented to the interior so the whole room
      // remains aligned with the doorway and terrain-following floor.
      const iron = new THREE.MeshStandardMaterial({ color: 0x34322e, metalness: 0.55, roughness: 0.72 });
      const brass = new THREE.MeshStandardMaterial({ color: 0x927342, metalness: 0.58, roughness: 0.58 });
      const blanket = new THREE.MeshStandardMaterial({ color: isHall ? 0x687b72 : 0x7d5140, roughness: 1 });
      const grain = new THREE.MeshStandardMaterial({ color: 0x806044, roughness: 1 });
      const pottery = new THREE.MeshStandardMaterial({ color: 0x9a6748, roughness: 0.9, flatShading: true });
      const detailBox = (name, size, px, py, pz, material = timber, rotation = null) => {
        const mesh = insideBox(name, new THREE.BoxGeometry(...size), material, px, py, pz);
        if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
        return mesh;
      };
      const detailCylinder = (name, radiusTop, radiusBottom, h, px, py, pz, material, segments = 8) =>
        insideBox(name, new THREE.CylinderGeometry(radiusTop, radiusBottom, h, segments), material, px, py, pz);
  
      // Bed: raised corner posts, side rails, folded blanket and stitched edging.
      const bedX = -radius * 0.34, bedZ = -radius * 0.34;
      for (const sx of [-0.55, 0.55]) for (const sz of [-0.78, 0.78]) {
        detailBox('bed-corner-post', [0.1, 0.48, 0.1], bedX + sx, 0.28, bedZ + sz);
        detailBox('bed-post-cap', [0.16, 0.08, 0.16], bedX + sx, 0.55, bedZ + sz, pale);
      }
      for (const sx of [-0.58, 0.58]) detailBox('bed-side-rail', [0.09, 0.16, 1.52], bedX + sx, 0.22, bedZ, grain);
      detailBox('bed-foot-rail', [1.12, 0.16, 0.09], bedX, 0.22, bedZ + 0.78, grain);
      detailBox('bed-folded-blanket', [1.08, 0.075, 0.78], bedX, 0.455, bedZ + 0.25, blanket);
      for (let stitch = -2; stitch <= 2; stitch++) {
        detailBox('bed-blanket-stitch', [0.018, 0.012, 0.66], bedX + stitch * 0.2, 0.499, bedZ + 0.25, pale);
      }
  
      // Table: individual plank seams, apron rails, pegged joints and a small
      // handmade bowl with a visible rim.
      const tableX = radius * 0.34, tableZ = -radius * 0.12;
      for (let plank = -1; plank <= 1; plank++) {
        detailBox('table-top-plank-seam', [1.19, 0.012, 0.012], tableX, 0.892, tableZ + plank * 0.22, grain);
      }
      for (const side of [-1, 1]) {
        detailBox('table-apron-rail', [0.1, 0.18, 0.68], tableX + side * 0.52, 0.67, tableZ, grain);
        detailBox('table-end-apron', [0.98, 0.18, 0.1], tableX, 0.67, tableZ + side * 0.32, grain);
      }
      detailCylinder('table-bowl', 0.2, 0.14, 0.13, tableX - 0.28, 0.96, tableZ, pottery, 9);
      insideBox('table-bowl-rim', new THREE.TorusGeometry(0.17, 0.025, 6, 12), pottery,
        tableX - 0.28, 1.03, tableZ).rotation.x = Math.PI / 2;
  
      // Stool gains four proper legs and a lower stretcher rather than floating
      // on two supports.
      const stoolX = radius * 0.28, stoolZ = radius * 0.52;
      for (const sx of [-0.17, 0.17]) for (const sz of [-0.17, 0.17]) {
        detailBox('stool-leg', [0.085, 0.43, 0.085], stoolX + sx, 0.22, stoolZ + sz, grain);
      }
      detailBox('stool-crossbar', [0.38, 0.07, 0.07], stoolX, 0.16, stoolZ, grain);
  
      // Chest: reinforced corners, dark iron straps, hinge plates and a front
      // latch make the lid and opening edge easy to read.
      const chestX = -radius * 0.55, chestZ = radius * 0.18;
      for (const sx of [-0.4, 0.4]) {
        detailBox('chest-front-iron-strap', [0.07, 0.55, 0.025], chestX + sx, 0.36, chestZ + 0.315, iron);
        detailBox('chest-lid-iron-strap', [0.07, 0.025, 0.62], chestX + sx, 0.765, chestZ, iron);
        detailBox('chest-foot', [0.13, 0.12, 0.13], chestX + sx, 0.06, chestZ - 0.25, grain);
        detailBox('chest-foot', [0.13, 0.12, 0.13], chestX + sx, 0.06, chestZ + 0.25, grain);
      }
      detailBox('chest-lock-plate', [0.18, 0.2, 0.035], chestX, 0.43, chestZ + 0.34, iron);
      detailBox('chest-lock-pin', [0.07, 0.08, 0.055], chestX, 0.42, chestZ + 0.37, brass);
      for (const sx of [-0.28, 0.28]) {
        detailBox('chest-hinge', [0.18, 0.06, 0.035], chestX + sx, 0.76, chestZ - 0.31, iron);
      }
  
      // Shelf brackets, pottery necks and handles.
      for (const sx of [-0.42, 0.42]) {
        detailBox('shelf-bracket', [0.08, 0.34, 0.08], radius * 0.25 + sx, 1.55, -radius * 0.72, grain);
        detailBox('shelf-bracket-diagonal', [0.07, 0.28, 0.07], radius * 0.25 + sx * 0.78, 1.59, -radius * 0.66, grain, [0, 0, -0.7]);
      }
      for (let i = 0; i < 3; i++) {
        const px = radius * 0.02 + i * 0.32, pz = -radius * 0.72;
        detailCylinder('pottery-neck', 0.09, 0.12, 0.12, px, 2.02, pz, pottery, 9);
        insideBox('pottery-rim', new THREE.TorusGeometry(0.095, 0.018, 5, 10), pottery,
          px, 2.085, pz).rotation.x = Math.PI / 2;
        insideBox('pottery-handle', new THREE.TorusGeometry(0.075, 0.018, 5, 10), pottery,
          px + 0.12, 1.94, pz).rotation.y = Math.PI / 2;
      }
  
      // Hearth: individually modelled fire stones, crossed logs and ash bed.
      for (let stoneIndex = 0; stoneIndex < 10; stoneIndex++) {
        const a = (stoneIndex / 10) * Math.PI * 2;
        const rock = insideBox('hearth-individual-stone',
          new THREE.DodecahedronGeometry(0.18, 0), darkStone,
          Math.cos(a) * 0.52, 0.2, -radius * 0.72 + Math.sin(a) * 0.52);
        rock.scale.set(1.25, 0.72, 0.9);
      }
      detailBox('hearth-firewood', [0.62, 0.09, 0.1], -0.04, 0.29, -radius * 0.72, grain, [0, 0.18, 0]);
      detailBox('hearth-firewood', [0.62, 0.09, 0.1], 0.04, 0.3, -radius * 0.72, grain, [0, -0.18, 0]);
  
    } else {
      // Purpose-built town hall interior: a communal council chamber, not a
      // scaled-up sleeping hut. Keep a clear central aisle from the entrance.
      const interior = new THREE.Group();
      furnitureRoot = interior;
      interior.name = 'town-hall-interior';
      interior.position.set(x, interiorFloorY + 0.025, z);
      interior.rotation.y = doorAngle;
      root.add(interior);
      addCandle(interior, -0.55, 1.12, -3.05, 1.0);
      addCandle(interior, 0.55, 1.12, -3.05, 1.0);
      addCandle(interior, 0, 1.15, -1.72, 0.82);
      const hallBox = (name, size, px, py, pz, material = materials.wood, rotation = null) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
        mesh.name = name;
        mesh.position.set(px, py, pz);
        if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
        mesh.castShadow = true; mesh.receiveShadow = true; interior.add(mesh); return mesh;
      };
      const hallCylinder = (name, rt, rb, h, px, py, pz, material, segments = 12) => {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segments), material);
        mesh.name = name; mesh.position.set(px, py, pz); mesh.castShadow = true;
        mesh.receiveShadow = true; interior.add(mesh); return mesh;
      };
      const timber = materials.wood;
      const darkWood = new THREE.MeshStandardMaterial({ color: 0x463326, roughness: 0.95 });
      const brass = new THREE.MeshStandardMaterial({ color: 0x9c7940, metalness: 0.5, roughness: 0.6 });
      const linen = new THREE.MeshStandardMaterial({ color: 0x66796f, roughness: 1 });
      const stone = new THREE.MeshStandardMaterial({ color: 0x5b574d, roughness: 1 });
      const parchment = new THREE.MeshStandardMaterial({ color: 0xc8b58e, roughness: 1 });

      // Raised speaking dais and a broad council table at the rear of the room.
      hallBox('town-hall-speakers-dais', [3.25, 0.22, 1.55], 0, 0.11, -3.05, stone);
      hallBox('town-hall-dais-front-trim', [3.28, 0.12, 0.12], 0, 0.2, -2.27, brass);
      hallBox('town-hall-council-table-top', [2.65, 0.18, 1.05], 0, 0.98, -3.05, darkWood);
      for (const px of [-1.12, 1.12]) for (const pz of [-0.38, 0.38]) {
        hallBox('town-hall-council-table-leg', [0.16, 0.82, 0.16], px, 0.53, -3.05 + pz, timber);
      }
      hallBox('town-hall-ledger', [0.52, 0.055, 0.38], -0.52, 1.105, -3.02, parchment, [0, -0.18, 0]);
      hallBox('town-hall-seal-plaque', [0.38, 0.12, 0.06], 0.58, 1.12, -2.5, brass);
      // A lectern faces the entrance; its top is angled toward visitors.
      hallBox('town-hall-lectern-pedestal', [0.34, 0.86, 0.34], 0, 0.54, -1.72, timber);
      hallBox('town-hall-lectern-top', [0.72, 0.12, 0.52], 0, 1.02, -1.72, darkWood, [-0.22, 0, 0]);
      hallBox('town-hall-lectern-book', [0.42, 0.045, 0.32], 0, 1.105, -1.72, parchment, [-0.22, 0, 0]);

      // Two banks of benches leave a 1.8m-wide unobstructed entrance aisle.
      for (const side of [-1, 1]) {
        for (let row = 0; row < 2; row++) {
          const bz = 0.45 - row * 1.35;
          const bx = side * 2.45;
          hallBox('town-hall-public-bench-seat', [1.55, 0.16, 0.48], bx, 0.52, bz, darkWood);
          for (const lx of [-0.62, 0.62]) for (const lz of [-0.16, 0.16]) {
            hallBox('town-hall-public-bench-leg', [0.12, 0.48, 0.12], bx + lx, 0.24, bz + lz, timber);
          }
          hallBox('town-hall-bench-back', [1.55, 0.55, 0.12], bx, 0.82, bz - side * 0.2, timber);
        }
      }
      // Wall-mounted notice boards and storage cupboards.
      for (const side of [-1, 1]) {
        const board = hallBox('town-hall-notice-board', [1.35, 1.05, 0.12], side * 3.9, 1.95, -0.55, darkWood);
        board.rotation.y = side * -0.18;
        hallBox('town-hall-notice-parchment', [1.08, 0.78, 0.035], side * 3.9, 1.98, -0.475, parchment);
        hallBox('town-hall-notice-crossbar', [1.12, 0.055, 0.045], side * 3.9, 2.0, -0.44, brass);
        hallBox('town-hall-storage-cupboard', [0.72, 1.55, 0.72], side * 4.05, 0.8, 2.0, timber);
        for (const yShelf of [0.45, 1.0, 1.45]) {
          hallBox('town-hall-cupboard-shelf', [0.76, 0.08, 0.76], side * 4.05, yShelf, 2.0, darkWood);
        }
      }
      // Four substantial timber posts carry the roof; radial braces and a
      // central king post make the roof structure legible from inside.
      for (const [px, pz] of [[-3.65,-2.0],[3.65,-2.0],[-3.65,2.0],[3.65,2.0]]) {
        hallBox('town-hall-roof-support-post', [0.28, height - 0.25, 0.28], px, (height - 0.25) * 0.5, pz, darkWood);
        hallBox('town-hall-post-capital', [0.48, 0.18, 0.48], px, height - 0.32, pz, brass);
      }
      hallBox('town-hall-central-king-post', [0.3, 1.45, 0.3], 0, height - 0.65, -0.15, darkWood);
      for (let beam = 0; beam < 8; beam++) {
        const angle = beam * Math.PI / 4;
        const length = radius * 1.08;
        const rafter = hallBox('town-hall-radial-roof-rafter', [0.16, 0.18, length],
          Math.sin(angle) * length * 0.38, height - 0.28, Math.cos(angle) * length * 0.38, timber);
        rafter.rotation.y = angle;
        rafter.rotation.x = -0.28;
      }
      // Two enclosed stone braziers provide readable civic-room fixtures.
      for (const side of [-1, 1]) {
        hallCylinder('town-hall-brazier-foot', 0.38, 0.46, 0.22, side * 3.45, 0.11, 0.15, stone, 8);
        hallCylinder('town-hall-brazier-column', 0.22, 0.28, 0.72, side * 3.45, 0.58, 0.15, darkWood, 8);
        hallCylinder('town-hall-brazier-bowl', 0.48, 0.3, 0.22, side * 3.45, 1.05, 0.15, brass, 8);
        hallCylinder('town-hall-brazier-ash', 0.28, 0.28, 0.05, side * 3.45, 1.19, 0.15, stone, 8);
      }
      // Decorative circular floor inlay anchors the chamber without blocking
      // movement through the central aisle.
      const inlay = new THREE.Mesh(new THREE.RingGeometry(1.55, 1.68, 48), brass);
      inlay.name = 'town-hall-floor-inlay'; inlay.rotation.x = -Math.PI / 2;
      inlay.position.set(0, 0.035, 0.15); inlay.receiveShadow = true; interior.add(inlay);
    }

    return {
      x, z, radius, flatGroundY, padRadius, padId, doorAngle, doorWidth, doorMesh: door, wallMesh: wallShell, doorPivot, doorOpen: false, furnitureRoot,
      isHall: Boolean(isHall),
      doorX: x + dx * (radius + 1.2), doorZ: z + dz * (radius + 1.2)
    };
  }

  // Town hall is the largest communal roundhouse, opposite the spawn-facing side.
  const hall = addRoundHouse(0, -24.5, 6.0, true, 'grass', Math.PI / 2);
  const huts = [];
  const hutCount = 7;
  for (let i = 0; i < hutCount; i++) {
    const angle = (i / hutCount) * Math.PI * 2 + 0.18;
    const radius = 14 + (i % 2) * 2.2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius + 1;
    const hut = addRoundHouse(x, z, 2.7 + rng() * 0.45, false, rng() < 0.55 ? 'thatch' : 'grass', Math.atan2(-x, -z));
    huts.push(hut);
  }

  // Main footpath loop and spokes connect the plaza to every doorway.
  const loop = [];
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    loop.push([Math.cos(a) * 10.4, Math.sin(a) * 10.4]);
  }
  addPath(loop, 0.92);
  for (const hut of huts) addPath([[0, 0], [hut.x * 0.42, hut.z * 0.42], [hut.doorX, hut.doorZ]], 0.82);
  addPath([[0, 0], [0, -8], [5.5, -13], [hall.doorX, hall.doorZ]], 1.15);

  // Tiki torches punctuate the village loop, its main approach, and each
  // cultivated area without crowding doorways or the walking surface.
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    addTikiTorch(Math.cos(angle) * 10.9, Math.sin(angle) * 10.9);
  }
  for (const cluster of [
    { x: -22, z: -15 }, { x: 22, z: -15 },
    { x: -23, z: 15 }, { x: 23, z: 15 },
  ]) {
    addTikiTorch(cluster.x - 2.5, cluster.z - 2.2);
    addTikiTorch(cluster.x + 2.5, cluster.z + 2.2);
  }

  // One stone well with a timber crossbeam and bucket.
  const wellX = -5.5, wellZ = -1.5, wellY = ground(wellX, wellZ);
  terrain.addNaturalExclusion?.({ type: 'circle', x: wellX, z: wellZ, radius: 4.5 });
  addMesh(new THREE.CylinderGeometry(1.05, 1.15, 1.05, 10), materials.stone, wellX, wellY + 0.52, wellZ);
  addMesh(new THREE.CylinderGeometry(0.78, 0.78, 0.12, 12), materials.water, wellX, wellY + 1.08, wellZ);
  for (const side of [-1, 1]) addMesh(new THREE.BoxGeometry(0.18, 2.1, 0.18), materials.wood, wellX + side * 0.9, wellY + 1.85, wellZ);
  addMesh(new THREE.BoxGeometry(2.2, 0.16, 0.16), materials.wood, wellX, wellY + 2.85, wellZ);
  addMesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), materials.wood, wellX, wellY + 2.3, wellZ);

  // A small amount of seeded settlement clutter makes the village feel lived in.
  // Keep props out of door approaches, the central loop, farm lanes and building footprints.
  const treeTrunkMaterial = new THREE.MeshStandardMaterial({ color: 0x59402b, roughness: 1 });
  const treeLeafMaterials = [
    new THREE.MeshStandardMaterial({ color: 0x405b35, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x536d3d, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x647647, roughness: 1 }),
  ];
  const bushMaterial = new THREE.MeshStandardMaterial({ color: 0x526d3c, roughness: 1 });
  const clutterMaterials = [
    new THREE.MeshStandardMaterial({ color: 0x765237, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x92734d, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x6b6252, roughness: 1 }),
  ];
  const buildings = [hall, ...huts];
  const clutterExclusions = [];
  function nearVillagePath(x, z) {
    if (Math.abs(Math.hypot(x, z) - 10.4) < 2.0) return true;
    // Keep the four cultivated areas clear of decorative trees and props.
    for (const farm of [{ x: -22, z: -15 }, { x: 22, z: -15 }, { x: -23, z: 15 }, { x: 23, z: 15 }]) {
      if (Math.hypot(x - farm.x, z - farm.z) < 8.5) return true;
    }
    for (const building of buildings) {
      const pathLengthSq = building.doorX * building.doorX + building.doorZ * building.doorZ;
      if (pathLengthSq > 0) {
        const t = THREE.MathUtils.clamp((x * building.doorX + z * building.doorZ) / pathLengthSq, 0, 1);
        if (Math.hypot(x - building.doorX * t, z - building.doorZ * t) < 1.65) return true;
      }
      const dx = x - building.x, dz = z - building.z;
      const distance = Math.hypot(dx, dz);
      if (distance < building.radius + 1.0) return true;
      const angle = Math.atan2(dx, dz);
      let delta = angle - building.doorAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      if (Math.abs(delta) < 0.32 && distance < building.radius + 5.5) return true;
    }
    if (Math.hypot(x - wellX, z - wellZ) < 5.0) return true;
    // The central spawn plaza and its connecting footpaths stay unobstructed.
    if (Math.hypot(x, z) < 4.2) return true;
    return false;
  }
  function getSeatedGroundHeight(x, z, radius = 0.35) {
    // Use the highest sampled point beneath an object's footprint. This lets
    // bases penetrate slightly on the downhill side rather than float above
    // uneven terrain on the uphill side.
    let height = terrain.getGroundHeight(x, z);
    for (const [dx, dz] of [[radius,0],[-radius,0],[0,radius],[0,-radius],
      [radius*0.707,radius*0.707],[-radius*0.707,radius*0.707],
      [radius*0.707,-radius*0.707],[-radius*0.707,-radius*0.707]]) {
      height = Math.max(height, terrain.getGroundHeight(x + dx, z + dz));
    }
    return height + 0.025;
  }

  function addSettlementTree(x, z, size = 1) {
    const y = getSeatedGroundHeight(x, z, 0.72 * size);
    terrain.addNaturalExclusion?.({ type: 'circle', x, z, radius: 1.45 * size });
    // The trunk terminates inside the upper crown. Its top is deliberately
    // below the foliage apex, including the small lean applied to the trunk.
    const trunkHeight = 4.05 * size;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * size, 0.2 * size, trunkHeight, 7), treeTrunkMaterial);
    trunk.position.set(x, y + trunkHeight * 0.5 - 0.04, z);
    trunk.rotation.z = (rng() - 0.5) * 0.12;
    trunk.castShadow = true; trunk.receiveShadow = true; root.add(trunk);
    const crownCount = 3;
    for (let i = 0; i < crownCount; i++) {
      const crown = new THREE.Mesh(new THREE.ConeGeometry((1.05 - i * 0.12) * size, 1.65 * size, 7), treeLeafMaterials[Math.floor(rng() * treeLeafMaterials.length)]);
      crown.position.set(x + (rng() - 0.5) * 0.24 * size, y + (1.9 + i * 0.78) * size, z + (rng() - 0.5) * 0.24 * size);
      crown.castShadow = true; crown.receiveShadow = true; root.add(crown);
    }
  }
  function addSettlementBush(x, z, size = 1) {
    const y = getSeatedGroundHeight(x, z, 0.42 * size);
    terrain.addNaturalExclusion?.({ type: 'circle', x, z, radius: 0.85 * size });
    for (let i = 0; i < 3; i++) {
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.48 * size, 1), bushMaterial);
      bush.position.set(x + (rng() - 0.5) * 0.55 * size, y + 0.32 * size + rng() * 0.18 * size, z + (rng() - 0.5) * 0.55 * size);
      bush.scale.set(1.15, 0.82 + rng() * 0.25, 0.95);
      bush.castShadow = true; bush.receiveShadow = true; root.add(bush);
    }
  }
  function addVillageClutter(x, z, kind) {
    // Props are built in a local group whose origin is the actual ground
    // contact point. Align the group's up-axis to the sampled terrain normal
    // instead of lifting the entire prop to the highest point under its radius.
    const sample = 0.2;
    const centerY = terrain.getGroundHeight(x, z);
    const slopeX = (terrain.getGroundHeight(x + sample, z) - terrain.getGroundHeight(x - sample, z)) / (sample * 2);
    const slopeZ = (terrain.getGroundHeight(x, z + sample) - terrain.getGroundHeight(x, z - sample)) / (sample * 2);
    const groundNormal = new THREE.Vector3(-slopeX, 1, -slopeZ).normalize();
    const prop = new THREE.Group();
    prop.name = `village-clutter-${kind}`;
    prop.position.set(x, centerY + 0.02, z);
    prop.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), groundNormal);
    prop.rotateY(rng() * Math.PI);
    terrain.addNaturalExclusion?.({ type: 'circle', x, z, radius: 0.9 });
    const material = clutterMaterials[Math.floor(rng() * clutterMaterials.length)];

    if (kind === 'crate') {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.72, 0.72), material);
      crate.position.set(0, 0.36, 0);
      crate.castShadow = true; crate.receiveShadow = true; prop.add(crate);
      for (let i = -1; i <= 1; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.76), materials.wood);
        slat.position.set(i * 0.25, 0.36, 0.01);
        prop.add(slat);
      }
    } else if (kind === 'barrel') {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.82, 9), material);
      barrel.position.set(0, 0.41, 0);
      barrel.castShadow = true; barrel.receiveShadow = true; prop.add(barrel);
      for (const yy of [0.18, 0.65]) {
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.025, 5, 10), materials.stone);
        hoop.rotation.x = Math.PI / 2; hoop.position.set(0, yy, 0); prop.add(hoop);
      }
    } else if (kind === 'woodpile') {
      for (let i = 0; i < 4; i++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.05 + rng() * 0.35, 7), treeTrunkMaterial);
        log.rotation.z = Math.PI / 2; log.rotation.y = (rng() - 0.5) * 0.2;
        log.position.set((rng() - 0.5) * 0.16, 0.13 + i * 0.12, (rng() - 0.5) * 0.38);
        log.castShadow = true; prop.add(log);
      }
    } else {
      const sack = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), clutterMaterials[1]);
      sack.scale.set(1.0, 0.78, 1.2); sack.position.set(0, 0.25, 0);
      sack.castShadow = true; prop.add(sack);
    }
    root.add(prop);
  }
  const clutterKinds = ['crate', 'barrel', 'woodpile', 'sack'];
  let placedClutter = 0;
  for (let attempt = 0; attempt < 180 && placedClutter < 18; attempt++) {
    const anchor = huts[attempt % huts.length];
    const angle = rng() * Math.PI * 2;
    const distance = anchor.radius + 1.35 + rng() * 2.0;
    const x = anchor.x + Math.cos(angle) * distance;
    const z = anchor.z + Math.sin(angle) * distance;
    if (nearVillagePath(x, z)) continue;
    if (clutterExclusions.some(p => Math.hypot(p.x - x, p.z - z) < 1.35)) continue;
    clutterExclusions.push({ x, z });
    addVillageClutter(x, z, clutterKinds[Math.floor(rng() * clutterKinds.length)]);
    placedClutter++;
  }
  // Dense woodland is generated as distinct seeded groves beyond the
  // settlement perimeter. Keep a broad village buffer around homes, farms,
  // paths, the plaza and the town hall so forest growth never crowds the town.
  const isForestSafe = (x, z) => {
    if (Math.hypot(x, z) < 46 || nearVillagePath(x, z)) return false;
    if (buildings.some(building =>
      Math.hypot(x - building.x, z - building.z) < building.radius + 12
    )) return false;
    return true;
  };
  let placedTrees = 0;
  const forestCount = 6;
  const treesPerForest = 24;
  for (let forest = 0; forest < forestCount; forest++) {
    const centerAngle = (forest / forestCount) * Math.PI * 2 + (rng() - 0.5) * 0.42;
    const centerDistance = 57 + rng() * 15;
    const forestX = Math.cos(centerAngle) * centerDistance;
    const forestZ = Math.sin(centerAngle) * centerDistance;
    const forestRadius = 11 + rng() * 6;
    let forestTrees = 0;
    for (let attempt = 0; attempt < 220 && forestTrees < treesPerForest; attempt++) {
      const angle = rng() * Math.PI * 2;
      const distance = Math.sqrt(rng()) * forestRadius;
      const x = forestX + Math.cos(angle) * distance;
      const z = forestZ + Math.sin(angle) * distance;
      if (!isForestSafe(x, z)) continue;
      if (clutterExclusions.some(p => Math.hypot(p.x - x, p.z - z) < 3.0)) continue;
      clutterExclusions.push({ x, z });
      addSettlementTree(x, z, 0.82 + rng() * 0.68);
      forestTrees++;
      placedTrees++;
    }
  }
  // Deterministic fallback attempts fill any groves that were clipped by the
  // village exclusion buffer or by the edge of the generated terrain.
  for (let attempt = 0; attempt < 500 && placedTrees < forestCount * treesPerForest; attempt++) {
    const angle = rng() * Math.PI * 2;
    const distance = 48 + rng() * 38;
    const x = Math.cos(angle) * distance, z = Math.sin(angle) * distance;
    if (!isForestSafe(x, z)) continue;
    if (clutterExclusions.some(p => Math.hypot(p.x - x, p.z - z) < 3.0)) continue;
    clutterExclusions.push({ x, z });
    addSettlementTree(x, z, 0.82 + rng() * 0.68);
    placedTrees++;
  }
  let placedBushes = 0;
  for (let attempt = 0; attempt < 180 && placedBushes < 24; attempt++) {
    const angle = rng() * Math.PI * 2;
    const distance = 13 + rng() * 20;
    const x = Math.cos(angle) * distance, z = Math.sin(angle) * distance;
    if (nearVillagePath(x, z)) continue;
    if (clutterExclusions.some(p => Math.hypot(p.x - x, p.z - z) < 1.8)) continue;
    clutterExclusions.push({ x, z });
    addSettlementBush(x, z, 0.75 + rng() * 0.55);
    placedBushes++;
  }

  // Solid-world collision: roundhouse walls are circular wall rings with
  // an operable doorway; the well is a solid cylinder.
  // Only include actual renderable meshes. Some structure variants may
  // intentionally omit a wall shell or door mesh; camera obstruction must
  // never assume every optional visual exists.
  const cameraStructureMeshes = buildings
    .flatMap((building) => [building.wallMesh, building.doorMesh])
    .filter((mesh) => mesh && typeof mesh.updateWorldMatrix === 'function' && mesh.isObject3D);
  const cameraStructureRay = new THREE.Raycaster();
  const collision = {
    isInsideStructure(x, z) {
      return buildings.some((building) => Math.hypot(x - building.x, z - building.z) < building.radius - 0.35);
    },
    getCameraObstruction(origin, direction, maxDistance) {
      cameraStructureRay.set(origin, direction);
      cameraStructureRay.near = 0.05;
      cameraStructureRay.far = maxDistance;
      for (const mesh of cameraStructureMeshes) {
        if (mesh.parent) mesh.updateWorldMatrix(true, false);
      }
      const hits = cameraStructureRay.intersectObjects(
        cameraStructureMeshes.filter((mesh) => mesh.parent), false
      );
      return hits.length ? hits[0].distance : null;
    },
    getStairHeight(x, z, fallbackY = terrain.getGroundHeight(x, z), actorRadius = 0.42) {
      for (const stair of stairCollisionZones) {
        const dx = x - stair.x, dz = z - stair.z;
        const outward = dx * Math.sin(stair.doorAngle) + dz * Math.cos(stair.doorAngle);
        const lateral = dx * Math.cos(stair.doorAngle) - dz * Math.sin(stair.doorAngle);
        if (Math.abs(lateral) > stair.width * 0.5 - Math.min(actorRadius, 0.18)) continue;
        if (outward < stair.innerDistance - 0.08 || outward > stair.outerDistance + 0.08) continue;
        const progress = THREE.MathUtils.clamp((stair.outerDistance - outward) /
          (stair.outerDistance - stair.innerDistance), 0, 0.999999);
        const step = Math.min(stair.stepCount - 1, Math.floor(progress * stair.stepCount));
        const treadTop = THREE.MathUtils.lerp(stair.startY, stair.endY, (step + 1) / stair.stepCount) + 0.018;
        return Math.max(fallbackY, treadTop);
      }
      return fallbackY;
    },
    resolvePosition(fromX, fromZ, toX, toZ, actorRadius = 0.42, allowOpenDoor = true, movingActor = null) {
      // Test the complete movement segment against each circular wall. The
      // previous endpoint-only radius test missed tangential/chord crossings:
      // both endpoints could be outside while the actor's body clipped the wall.
      const sx = toX - fromX, sz = toZ - fromZ;
      const segmentLengthSq = sx * sx + sz * sz;
      const closestPoint = (cx, cz) => {
        const t = segmentLengthSq > 1e-8
          ? THREE.MathUtils.clamp(((cx - fromX) * sx + (cz - fromZ) * sz) / segmentLengthSq, 0, 1)
          : 0;
        return { x: fromX + sx * t, z: fromZ + sz * t, t };
      };
      for (const building of buildings) {
        const wallRadius = building.radius * 1.025;
        const fromDx = fromX - building.x, fromDz = fromZ - building.z;
        const toDx = toX - building.x, toDz = toZ - building.z;
        const fromDistance = Math.hypot(fromDx, fromDz);
        const toDistance = Math.hypot(toDx, toDz);
        const closest = closestPoint(building.x, building.z);
        const closestDx = closest.x - building.x;
        const closestDz = closest.z - building.z;
        const closestDistance = Math.hypot(closestDx, closestDz);
        const clearanceRadius = wallRadius + actorRadius;

        // Actors already inside a building may navigate its interior, but may
        // only cross its wall boundary through an open doorway. This avoids
        // trapping an NPC that is legitimately inside while preventing an
        // outside NPC from silently entering through a wall.
        const startsInside = fromDistance < wallRadius - actorRadius * 0.35;
        const endsInside = toDistance < wallRadius - actorRadius * 0.35;
        const segmentTouchesWall = closestDistance < clearanceRadius &&
          (fromDistance >= wallRadius - actorRadius || toDistance >= wallRadius - actorRadius ||
            startsInside !== endsInside);
        if (!segmentTouchesWall) continue;

        // Use the closest point on the actual movement segment to determine
        // which part of the wall the actor is crossing, not merely its target.
        const qa = segmentLengthSq;
        const qb = 2 * (fromDx * sx + fromDz * sz);
        const qc = fromDx * fromDx + fromDz * fromDz - wallRadius * wallRadius;
        const discriminant = qb * qb - 4 * qa * qc;
        let boundaryT = closest.t;
        if (qa > 1e-8 && discriminant >= 0) {
          const root = Math.sqrt(discriminant);
          const tNear = (-qb - root) / (2 * qa);
          const tFar = (-qb + root) / (2 * qa);
          const candidates = [tNear, tFar].filter(t => t >= 0 && t <= 1);
          if (candidates.length) boundaryT = startsInside ? candidates[candidates.length - 1] : candidates[0];
        }
        const boundaryX = fromX + sx * boundaryT - building.x;
        const boundaryZ = fromZ + sz * boundaryT - building.z;
        const angle = Math.atan2(boundaryX, boundaryZ);
        const angularHalfWidth = Math.asin(Math.min(0.95,
          ((building.doorWidth || 1.24) * 0.5 + actorRadius) / wallRadius));
        let angleDelta = angle - building.doorAngle;
        while (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
        while (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
        const inDoorway = Math.abs(angleDelta) <= angularHalfWidth;
        const crossesBoundary = startsInside !== endsInside ||
          (fromDistance - wallRadius) * (toDistance - wallRadius) <= 0;
        if (inDoorway && building.doorOpen && allowOpenDoor && crossesBoundary) continue;

        // Permit movement wholly within the same side only when the segment
        // does not intrude into the actor-clearance ring. A segment that clips
        // the wall from outside is always rejected.
        if (startsInside && endsInside && closestDistance < wallRadius - actorRadius * 0.35) continue;
        return { x: fromX, z: fromZ, blocked: true };
      }

      // Interior furniture blocks movement through solid props. Coordinates
      // are evaluated in each hut's doorway-facing local frame so rotated huts
      // share the same reliable collision footprints.
      for (const building of buildings) {
        if (!building.furnitureRoot) continue;
        const c = Math.cos(building.doorAngle), s = Math.sin(building.doorAngle);
        const toLocal = (wx, wz) => ({
          x: (wx - building.x) * c - (wz - building.z) * s,
          z: (wx - building.x) * s + (wz - building.z) * c,
        });
        const fromLocal = toLocal(fromX, fromZ);
        const toLocalPos = toLocal(toX, toZ);
        const r = building.radius;
        const obstacles = building.isHall
          ? [
              { x: 0, z: -3.05, hx: 1.38, hz: 0.56 },
              { x: 0, z: -3.05, hx: 1.72, hz: 0.90 },
              ...[-1, 1].flatMap(side => [0, 1].map(row => ({
                x: side * 2.45, z: 0.45 - row * 1.35, hx: 0.82, hz: 0.30
              }))),
              { x: 0, z: -1.72, hx: 0.42, hz: 0.42 },
            ]
          : [
              { x: r * 0.34, z: -r * 0.12, hx: 0.72, hz: 0.49 },
              { x: -r * 0.34, z: -r * 0.34, hx: 0.64, hz: 0.84 },
              { x: r * 0.28, z: r * 0.52, hx: 0.30, hz: 0.30 },
              { x: -r * 0.55, z: r * 0.18, hx: 0.50, hz: 0.40 },
              { x: 0, z: -r * 0.72, hx: 0.70, hz: 0.70 },
            ];
        for (const obstacle of obstacles) {
          const hx = obstacle.hx + actorRadius;
          const hz = obstacle.hz + actorRadius;
          const insideTarget = Math.abs(toLocalPos.x - obstacle.x) < hx &&
            Math.abs(toLocalPos.z - obstacle.z) < hz;
          const insideStart = Math.abs(fromLocal.x - obstacle.x) < hx &&
            Math.abs(fromLocal.z - obstacle.z) < hz;
          if (insideTarget && !insideStart) return { x: fromX, z: fromZ, blocked: true };
        }
      }

      // Keep the well's full footprint solid for every NPC and animal.
      const wellRadius = 1.15 + actorRadius;
      const wellClosest = closestPoint(wellX, wellZ);
      if (Math.hypot(wellClosest.x - wellX, wellClosest.z - wellZ) < wellRadius) {
        const fromDistance = Math.hypot(fromX - wellX, fromZ - wellZ);
        if (fromDistance >= wellRadius) return { x: fromX, z: fromZ, blocked: true };
        const len = Math.hypot(toX - wellX, toZ - wellZ) || 1;
        return {
          x: wellX + (toX - wellX) / len * wellRadius,
          z: wellZ + (toZ - wellZ) / len * wellRadius,
          blocked: true
        };
      }
      // Swept actor-circle collision prevents NPCs/livestock from passing through
      // one another between frames. Existing overlaps may only resolve outward.
      if (movingActor) {
        for (const other of movingActors) {
          if (other === movingActor || !other?.owner) continue;
          const ox = other.owner.x, oz = other.owner.z;
          const minDistance = movingActor.radius + other.radius;
          const fromDistance = Math.hypot(fromX - ox, fromZ - oz);
          const toDistance = Math.hypot(toX - ox, toZ - oz);
          const t = segmentLengthSq > 1e-8
            ? THREE.MathUtils.clamp(((ox - fromX) * sx + (oz - fromZ) * sz) / segmentLengthSq, 0, 1) : 0;
          const closestDistance = Math.hypot(fromX + sx * t - ox, fromZ + sz * t - oz);
          if (fromDistance >= minDistance - 0.005) {
            if (closestDistance < minDistance - 0.005) {
              return { x: fromX, z: fromZ, blocked: true, blockedBy: other.owner.id };
            }
          } else if (toDistance <= fromDistance + 0.001 || t > 0.08) {
            return { x: fromX, z: fromZ, blocked: true, blockedBy: other.owner.id };
          }
        }
      }
      return { x: toX, z: toZ, blocked: false };
    },
    setDoorOpen(building, open) {
      if (!building) return false;
      building.doorOpen = Boolean(open);
      // Swing around the fixed left-side hinge, clearing the actual doorway.
      building.doorPivot.rotation.y = building.doorAngle + (building.doorOpen ? 1.2 : 0);
      return true;
    },
    findFurnitureInteraction(x, z) {
      let nearest = null;
      let nearestDistance = 1.35;
      for (const building of buildings) {
        if (!building.furnitureRoot) continue;
        const c = Math.cos(building.doorAngle), s = Math.sin(building.doorAngle);
        const toWorld = (lx, lz) => ({
          x: building.x + lx * c + lz * s,
          z: building.z - lx * s + lz * c,
        });
        const consider = (type, localX, localZ, approachX, approachZ, yaw, extra = {}) => {
          const approach = toWorld(approachX, approachZ);
          const distance = Math.hypot(x - approach.x, z - approach.z);
          if (distance >= nearestDistance) return;
          const seat = toWorld(localX, localZ);
          nearestDistance = distance;
          nearest = {
            type, x: seat.x, z: seat.z, y: building.flatGroundY,
            yaw: building.doorAngle + yaw, building, ...extra
          };
        };
        if (building.isHall) {
          // Match the four actual bench centers built in the council chamber.
          for (const side of [-1, 1]) for (let row = 0; row < 2; row++) {
            const bx = side * 2.45;
            const bz = 0.45 - row * 1.35;
            // Seat on the centre of the actual bench plank. Face inward
            // toward the council aisle rather than along the room's Z axis.
            consider('sit', bx, bz, bx - side * 0.95, bz,
              -side * Math.PI * 0.5,
              { seatHeight: 0.685, furniture: 'town-hall-public-bench' });
          }
        } else {
          const stoolX = building.radius * 0.48;
          const stoolZ = building.radius * 0.52;
          // The stool is kept against the right-hand perimeter; approach it
          // from the open central side and land on the centre of its seat.
          consider('sit', stoolX, stoolZ, stoolX - 0.9, stoolZ,
            -Math.PI * 0.5, { seatHeight: 0.635, furniture: 'interior-stool' });
          const bedX = -building.radius * 0.34;
          const bedZ = -building.radius * 0.34;
          consider('sleep', bedX, bedZ, bedX, bedZ + 1.05,
            Math.PI, { bedX, bedZ, bedSurfaceY: 0.505, furniture: 'interior-bed' });
        }
      }
      return nearest;
    },
    createBedBlanket(interaction) {
      const building = interaction?.building;
      if (!building?.furnitureRoot) return null;
      const material = new THREE.MeshStandardMaterial({ color: 0x7d5140, roughness: 1 });
      const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.055, 0.86), material);
      blanket.name = 'transient-bed-owned-sleep-blanket';
      blanket.position.set(interaction.bedX, 0.57, interaction.bedZ + 0.25);
      blanket.rotation.y = 0;
      blanket.castShadow = true;
      blanket.receiveShadow = true;
      building.furnitureRoot.add(blanket);
      return { mesh: blanket, building };
    },
    removeBedBlanket(blanketHandle) {
      const mesh = blanketHandle?.mesh;
      if (!mesh) return;
      mesh.parent?.remove(mesh);
      mesh.geometry?.dispose?.();
      mesh.material?.dispose?.();
    },
    interact(x, z) {
      const furniture = this.findFurnitureInteraction(x, z);
      if (furniture) return furniture;
      let nearest = null, nearestDistance = 2.8;
      for (const building of buildings) {
        const distance = Math.hypot(x - building.doorX, z - building.doorZ);
        if (distance < nearestDistance) { nearest = building; nearestDistance = distance; }
      }
      if (!nearest) return false;
      return this.setDoorOpen(nearest, !nearest.doorOpen);
    },
  };

  // Farmers each tend a small cluster of 3–6 separate plots. Plots are
  // simple ground-hugging crop beds: no raised terrace, fence frame, or slab.
  // Every vertex and crop is sampled from the unmodified terrain surface.
  const farmClusters = [
    { x: -22, z: -15 }, { x: 22, z: -15 },
    { x: -23, z: 15 }, { x: 23, z: 15 },
  ];
  const farmPlots = [];
  for (const cluster of farmClusters) {
    const count = 3 + Math.floor(rng() * 4);
    const cols = count > 3 ? 3 : count;
    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      farmPlots.push({
        x: cluster.x + (col - (cols - 1) / 2) * 4.0 + (rng() - 0.5) * 0.35,
        z: cluster.z + (row - (Math.ceil(count / cols) - 1) / 2) * 3.4 + (rng() - 0.5) * 0.35,
        w: 3.2 + rng() * 0.45,
        d: 2.5 + rng() * 0.4,
      });
    }
  }

  for (const plot of farmPlots) {
    terrain.addNaturalExclusion?.({
      type: 'rect', x: plot.x, z: plot.z,
      width: plot.w + 1.2, depth: plot.d + 1.2
    });
    const soilGeometry = new THREE.PlaneGeometry(plot.w, plot.d, 20, 16);
    soilGeometry.rotateX(-Math.PI / 2);
    const soilPositions = soilGeometry.attributes.position;
    for (let i = 0; i < soilPositions.count; i++) {
      const worldX = soilPositions.getX(i) + plot.x;
      const worldZ = soilPositions.getZ(i) + plot.z;
      soilPositions.setX(i, worldX);
      soilPositions.setZ(i, worldZ);
      soilPositions.setY(i, terrain.getGroundHeight(worldX, worldZ) + 0.018);
    }
    soilGeometry.computeVertexNormals();
    const soil = new THREE.Mesh(soilGeometry, materials.path);
    soil.name = `farm-soil-${plot.x.toFixed(1)}-${plot.z.toFixed(1)}`;
    soil.receiveShadow = true;
    root.add(soil);

    // Crops follow the exact sampled terrain height at their own positions.
    const rows = 3;
    const cols = 4;
    for (let row = 0; row < rows; row++) {
      const rz = plot.z + (row - (rows - 1) / 2) * 0.62;
      for (let col = 0; col < cols; col++) {
        const cx = plot.x + (col - (cols - 1) / 2) * 0.66;
        const crop = addMesh(
          new THREE.ConeGeometry(0.16, 0.42 + rng() * 0.2, 5),
          rng() < 0.5 ? materials.crop : materials.cropAlt,
          cx, terrain.getGroundHeight(cx, rz) + 0.22, rz
        );
        crop.rotation.z = (rng() - 0.5) * 0.18;
      }
    }
  }

  // Detailed, block-built livestock with Minecraft-inspired proportions.
  // The head points along local +X; awareness uses the same forward axis.
  const animals = [];
  const combatants = [];
  // Shared authoritative set for physical collision between all moving NPCs and livestock.
  const movingActors = [];
  const animalSpecs = [
    { kind: 'sheep', count: 2, color: 0xd8d1bd, speed: 1.0 },
    { kind: 'goat', count: 1, color: 0x8d765d, speed: 1.25 },
    { kind: 'chicken', count: 3, color: 0xe7dfc8, speed: 1.55 },
  ];

  function addAnimalBox(group, material, size, position, rotation = null) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material);
    mesh.position.set(position[0], position[1], position[2]);
    if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  for (const spec of animalSpecs) for (let i = 0; i < spec.count; i++) {
    const group = new THREE.Group();
    const coat = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 1, flatShading: true });
    const lightCoat = new THREE.MeshStandardMaterial({ color: spec.kind === 'goat' ? 0xb69a78 : 0xf0eade, roughness: 1, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: spec.kind === 'chicken' ? 0x9b4e35 : 0x51483d, roughness: 1, flatShading: true });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x171717, roughness: 0.65 });
    const noseMat = new THREE.MeshStandardMaterial({ color: spec.kind === 'goat' ? 0x342b25 : 0xb96c62, roughness: 1 });
    const legMat = spec.kind === 'chicken'
      ? new THREE.MeshStandardMaterial({ color: 0xc98235, roughness: 1 })
      : dark;

    const legPivots = [];
    const wingPivots = [];
    let animatedBody = null;

    if (spec.kind === 'sheep') {
      // Broad wool body, separate face, four short legs and visible wool locks.
      animatedBody = addAnimalBox(group, coat, [1.02, 0.78, 0.72], [-0.02, 0.83, 0]);
      for (const [x, z] of [[-0.35,-0.27],[-0.35,0.27],[0.28,-0.29],[0.28,0.29]]) {
        addAnimalBox(group, lightCoat, [0.34, 0.34, 0.34], [x, 1.03, z]);
      }
      addAnimalBox(group, lightCoat, [0.43, 0.48, 0.43], [0.57, 0.93, 0.02]);
      addAnimalBox(group, noseMat, [0.18, 0.2, 0.25], [0.82, 0.79, 0.02]);
      for (const side of [-1, 1]) {
        addAnimalBox(group, lightCoat, [0.28, 0.13, 0.16], [0.55, 1.14, side * 0.27], [0, 0, side * 0.18]);
        addAnimalBox(group, eyeMat, [0.045, 0.075, 0.055], [0.69, 1.02, side * 0.205]);
      }
      for (const x of [-0.36, 0.34]) for (const z of [-0.23, 0.23]) {
        const leg = new THREE.Group();
        leg.position.set(x, 0.5, z);
        group.add(leg);
        addAnimalBox(leg, dark, [0.19, 0.48, 0.19], [0, -0.23, 0]);
        legPivots.push(leg);
      }
      addAnimalBox(group, coat, [0.22, 0.25, 0.22], [-0.62, 1.05, 0]);
    } else if (spec.kind === 'goat') {
      // Narrower body, long muzzle, upright ears and paired swept horns.
      animatedBody = addAnimalBox(group, coat, [1.08, 0.72, 0.62], [-0.08, 0.78, 0]);
      addAnimalBox(group, lightCoat, [0.48, 0.57, 0.43], [0.55, 1.04, 0.02]);
      addAnimalBox(group, noseMat, [0.3, 0.25, 0.34], [0.86, 0.88, 0.02]);
      for (const side of [-1, 1]) {
        addAnimalBox(group, eyeMat, [0.05, 0.075, 0.055], [0.68, 1.16, side * 0.205]);
        addAnimalBox(group, lightCoat, [0.34, 0.12, 0.15], [0.47, 1.29, side * 0.27], [0, 0, side * 0.22]);
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.42, 5), dark);
        horn.position.set(0.43, 1.55, side * 0.16);
        horn.rotation.z = -0.22;
        horn.rotation.x = side * -0.2;
        horn.castShadow = true;
        group.add(horn);
      }
      for (const x of [-0.42, 0.32]) for (const z of [-0.2, 0.2]) {
        const leg = new THREE.Group();
        leg.position.set(x, 0.52, z);
        group.add(leg);
        addAnimalBox(leg, dark, [0.16, 0.52, 0.16], [0, -0.25, 0]);
        legPivots.push(leg);
      }
      addAnimalBox(group, dark, [0.13, 0.28, 0.13], [-0.68, 0.91, 0]);
      addAnimalBox(group, lightCoat, [0.2, 0.2, 0.2], [0.02, 1.12, 0]);
    } else {
      // Chicken silhouette: compact body, wings, upright head, beak, comb,
      // tail feathers, eyes and two orange legs.
      animatedBody = addAnimalBox(group, coat, [0.58, 0.52, 0.48], [-0.04, 0.49, 0]);
      addAnimalBox(group, lightCoat, [0.3, 0.34, 0.3], [0.35, 0.76, 0.02]);
      for (const side of [-1, 1]) {
        const wing = new THREE.Group();
        wing.position.set(-0.08, 0.52, side * 0.28);
        group.add(wing);
        addAnimalBox(wing, coat, [0.34, 0.28, 0.12], [0, 0, 0], [side * 0.12, 0, -0.12]);
        wingPivots.push({ pivot: wing, side });
        addAnimalBox(group, eyeMat, [0.045, 0.065, 0.045], [0.47, 0.81, side * 0.14]);
      }
      addAnimalBox(group, noseMat, [0.22, 0.13, 0.16], [0.58, 0.7, 0.02]);
      addAnimalBox(group, dark, [0.12, 0.16, 0.12], [0.3, 0.98, 0.02]);
      addAnimalBox(group, dark, [0.1, 0.1, 0.11], [0.19, 0.93, 0.02]);
      addAnimalBox(group, noseMat, [0.11, 0.16, 0.12], [0.39, 0.58, 0.02]);
      for (const side of [-1, 1]) {
        addAnimalBox(group, coat, [0.22, 0.2, 0.18], [-0.42, 0.68, side * 0.12], [side * 0.18, 0, -0.3]);
        addAnimalBox(group, coat, [0.22, 0.18, 0.16], [-0.38, 0.6, side * 0.1], [side * 0.15, 0, -0.48]);
        const leg = new THREE.Group();
        leg.position.set(-0.12, 0.32, side * 0.13);
        group.add(leg);
        addAnimalBox(leg, legMat, [0.075, 0.32, 0.075], [0, -0.16, 0]);
        addAnimalBox(leg, legMat, [0.22, 0.07, 0.12], [0.1, -0.285, 0]);
        legPivots.push(leg);
      }
      for (let feather = 0; feather < 3; feather++) {
        addAnimalBox(group, lightCoat, [0.28, 0.12, 0.12], [-0.43 - feather * 0.035, 0.72 + feather * 0.09, (feather - 1) * 0.13], [0, 0, -0.35]);
      }
    }

    // Chickens are deliberately much smaller than sheep/goats and close to
    // the regular minion's in-world scale.
    if (spec.kind === 'chicken') group.scale.setScalar(0.62);

    const actorRadius = spec.kind === 'chicken' ? 0.24 : spec.kind === 'goat' ? 0.52 : 0.56;
    let x = 30, z = 30;
    // Keep livestock clear of building footprints and already spawned actors.
    for (let attempt = 0; attempt < 64; attempt++) {
      const candidateX = (rng() - 0.5) * 54;
      const candidateZ = (rng() - 0.5) * 54;
      const blockedByBuilding = buildings.some(building =>
        Math.hypot(candidateX - building.x, candidateZ - building.z) < building.radius * 1.025 + 2.4
      );
      const blockedByActor = movingActors.some(actor =>
        Math.hypot(candidateX - actor.owner.x, candidateZ - actor.owner.z) < actorRadius + actor.radius + 0.08
      );
      if (!blockedByBuilding && !blockedByActor) { x = candidateX; z = candidateZ; break; }
    }
    group.position.set(x, terrain.getGroundHeight(x, z), z);
    root.add(group);
    const animal = {
      group, x, z, targetX: x, targetZ: z,
      wait: rng() * 3, speed: spec.speed * (0.75 + rng() * 0.5),
      phase: rng() * 6, walkPhase: rng() * Math.PI * 2,
      legPivots, wingPivots, animatedBody, isMoving: false
    };
    const animalIndex = animals.filter(entry => entry.kind === spec.kind).length + 1;
    animal.kind = spec.kind;
    animal.id = `${spec.kind}-${String(animalIndex).padStart(2, '0')}`;
    animal.collisionActor = { owner: animal, radius: actorRadius };
    group.userData.worldEntityId = animal.id;
    group.userData.worldEntityType = spec.kind;
    group.userData.worldEntityLabel = spec.kind.charAt(0).toUpperCase() + spec.kind.slice(1);
    movingActors.push(animal.collisionActor);
    const eyeHeight = spec.kind === 'chicken' ? 1.15 : spec.kind === 'goat' ? 1.58 : 1.35;
    animal.combatant = createWorldCombatant(group, { eyeHeight, maxHp: spec.kind === 'chicken' ? 12 : 35, forward: 'x' });
    animal.combatant.kind = spec.kind;
    animal.combatant.label = spec.kind;
    combatants.push(animal.combatant);
    animals.push(animal);
  }

  // NPCs use the same normalized humanoid avatar as the player. Their
  // destinations change by world-clock schedule; each stroll has a small
  // deterministic offset so villagers do not march in lockstep.
  const villagers = [];
  const routines = [
    { home: huts[0], day: { x: -20, z: -13 }, evening: { x: 0, z: -15 } },
    { home: huts[1], day: { x: 20, z: -13 }, evening: { x: -5.5, z: -1.5 } },
    { home: huts[2], day: { x: -22, z: 15 }, evening: { x: 0, z: -15 } },
    { home: huts[3], day: { x: 22, z: 15 }, evening: { x: -5.5, z: -1.5 } },
    { home: huts[4], day: hall, evening: huts[4] },
    { home: huts[5], day: hall, evening: huts[5] },
  ];
  let disposed = false;
  routines.forEach((routine, index) => {
    const start = routine.home;
    const villager = { group: new THREE.Group(), avatar: null, x: start.doorX, z: start.doorZ,
      targetX: start.doorX, targetZ: start.doorZ, speed: 1.45 + rng() * 0.35, wait: rng() * 2,
      routine, index, yaw: 0, sleepState: null, sleepClip: null };
    villager.id = `villager-${String(index + 1).padStart(2, '0')}`;
    villager.collisionActor = { owner: villager, radius: 0.42 };
    villager.group.userData.worldEntityId = villager.id;
    villager.group.userData.worldEntityType = 'villager';
    villager.group.userData.worldEntityLabel = `Villager ${index + 1}`;
    villager.group.position.set(villager.x, terrain.getGroundHeight(villager.x, villager.z), villager.z);
    root.add(villager.group);
    movingActors.push(villager.collisionActor);
    villager.combatant = createWorldCombatant(villager.group, { eyeHeight: 1.9, maxHp: 60, forward: 'z' });
    villager.combatant.kind = 'villager';
    villager.combatant.label = 'Villager';
    combatants.push(villager.combatant);
    villagers.push(villager);
    createAvatarInstance({ glbUrl, archetype: 'Broodbinder', tintHex: ['#b58b65','#758b73','#9a7d9e','#b3a16b','#6d849b','#a8785d'][index],
      accentHex: '#c9a76a', idleClip: 'Idle_A', moveClip: 'Walk', castShadow: true, receiveShadow: true })
      .then(avatar => {
        if (disposed) { avatar.dispose?.(); return; }
        villager.avatar = avatar;
        avatar.root.scale.setScalar(1.0);
        villager.sleepClip = avatar.getAnimationNames?.().find(name => /sleep|lying|lie.?down|lay.?down|resting/i.test(name)) || null;
        if (!villager.sleepClip) {
          console.warn('[Village] No authored sleep animation found for villager; available clips:', avatar.getAnimationNames?.());
        }
        villager.group.add(avatar.root);
      }).catch(error => console.warn('[Village] Villager avatar failed to load', error));
  });

  function chooseVillagerDestination(v, hour) {
    const routine = v.routine;
    const anchor = hour >= 6 && hour < 18 ? routine.day : routine.evening;
    // Building destinations must be a clear exterior waypoint, not a random
    // point on the wall/inside the footprint. This is especially important
    // for the communal hall, whose center was previously used as a day anchor.
    if (anchor && Number.isFinite(anchor.radius) && Number.isFinite(anchor.doorAngle)) {
      const outwardX = Math.sin(anchor.doorAngle);
      const outwardZ = Math.cos(anchor.doorAngle);
      const distance = anchor.radius + 2.0 + rng() * 0.45;
      return {
        x: anchor.x + outwardX * distance + (rng() - 0.5) * 0.45,
        z: anchor.z + outwardZ * distance + (rng() - 0.5) * 0.45,
      };
    }
    return { x: anchor.x + (rng() - 0.5) * 2.0, z: anchor.z + (rng() - 0.5) * 2.0 };
  }

  function getBedWorldPosition(building) {
    // Hut beds are authored in the same doorway-facing local frame as the
    // interior furniture. Convert that exact bed center into world space.
    const lx = -building.radius * 0.34;
    const lz = -building.radius * 0.34;
    const c = Math.cos(building.doorAngle), s = Math.sin(building.doorAngle);
    return {
      x: building.x + lx * c + lz * s,
      z: building.z - lx * s + lz * c,
    };
  }

  function findLocalNavigationDetour(v, targetX, targetZ, allowOpenDoor = true) {
    // When a direct route is blocked, search short, sampled routes around the
    // NPC's current side of the obstacle. This prevents an NPC from endlessly
    // retrying the same blocked vector.
    let best = null;
    let bestScore = Infinity;
    for (let ring = 0; ring < 3; ring++) {
      const radius = 2.0 + ring * 1.6;
      for (let spoke = 0; spoke < 20; spoke++) {
        const angle = (spoke / 20) * Math.PI * 2;
        const x = v.x + Math.cos(angle) * radius;
        const z = v.z + Math.sin(angle) * radius;
        if (buildings.some(building =>
          Math.hypot(x - building.x, z - building.z) < building.radius * 1.025 + 0.48
        )) continue;
        let clear = true;
        const samples = Math.max(2, Math.ceil(radius / 0.25));
        let fromX = v.x, fromZ = v.z;
        for (let sample = 1; sample <= samples; sample++) {
          const t = sample / samples;
          const nextX = v.x + (x - v.x) * t;
          const nextZ = v.z + (z - v.z) * t;
          const result = collision.resolvePosition(fromX, fromZ, nextX, nextZ, 0.30, allowOpenDoor, v.collisionActor);
          if (result.blocked) { clear = false; break; }
          fromX = nextX; fromZ = nextZ;
        }
        if (!clear) continue;
        const score = Math.hypot(x - targetX, z - targetZ) + radius * 0.12;
        if (score < bestScore) { bestScore = score; best = { x, z }; }
      }
    }
    return best;
  }

  function moveVillager(v, targetX, targetZ, dt, allowOpenDoor = true) {
    const dx = targetX - v.x, dz = targetZ - v.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.025) return 0;
    const step = Math.min(distance, v.speed * dt);
    const nextX = v.x + dx / distance * step;
    const nextZ = v.z + dz / distance * step;
    const resolved = collision.resolvePosition(v.x, v.z, nextX, nextZ, 0.30, allowOpenDoor, v.collisionActor);
    let px = resolved.x, pz = resolved.z;
    if (resolved.blocked) {
      // Axis-separated sliding prevents a blocked diagonal from freezing an
      // NPC against a curved wall or the corner of a nearby structure.
      const slideX = collision.resolvePosition(v.x, v.z, nextX, v.z, 0.30, allowOpenDoor, v.collisionActor);
      const slideZ = collision.resolvePosition(v.x, v.z, v.x, nextZ, 0.30, allowOpenDoor, v.collisionActor);
      const mx = slideX && !slideX.blocked ? (slideX.x - v.x) ** 2 : 0;
      const mz = slideZ && !slideZ.blocked ? (slideZ.z - v.z) ** 2 : 0;
      if (mx >= mz && mx > 0) { px = slideX.x; pz = slideX.z; }
      else if (mz > 0) { px = slideZ.x; pz = slideZ.z; }
      else return 0;
    }
    const moved = Math.hypot(px - v.x, pz - v.z);
    if (moved > 0.0001) {
      v.x = px; v.z = pz;
      v.yaw = Math.atan2(dx, dz);
      v.group.rotation.y = v.yaw;
      const groundY = terrain.getGroundHeight(v.x, v.z);
      const stairY = collision.getStairHeight(v.x, v.z, groundY, 0.30);
      v.group.position.set(v.x, stairY, v.z);
    }
    v.actualMoveSpeed = dt > 0 ? moved / dt : 0;
    return moved;
  }

  function update(dt, hour = 12) {
    if (disposed) return;
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    updateVillageLighting(hour, safeDt);
    const isNight = hour >= 21 || hour < 6;
    for (const v of villagers) {
      const home = v.routine.home;
      const doorX = home.doorX, doorZ = home.doorZ;
      const bed = v.bedPosition || (v.bedPosition = getBedWorldPosition(home));

      if (isNight) {
        if (!v.sleepState) v.sleepState = 'approach';
        if (v.sleepState === 'approach') {
          v.targetX = doorX; v.targetZ = doorZ;
          if (Math.hypot(v.x - doorX, v.z - doorZ) < 0.62) {
            collision.setDoorOpen(home, true);
            v.sleepState = 'enter';
          }
        } else if (v.sleepState === 'enter') {
          v.targetX = bed.x; v.targetZ = bed.z;
          if (Math.hypot(v.x - bed.x, v.z - bed.z) < 0.32) {
            v.sleepState = 'sleep';
            v.wait = 0;
            const sleepClip = v.sleepClip;
            if (v.avatar) {
              // Raise the rig onto the authored mattress surface before
              // starting the full-body lying/sleeping clip.
              v.avatar.root.position.y = 0.43;
              if (sleepClip) v.avatar.playAnimation(sleepClip, { loop: true, fadeDuration: 0.2, restart: true });
            }
          }
        } else if (v.sleepState === 'sleep') {
          v.targetX = bed.x; v.targetZ = bed.z;
        }
      } else if (v.sleepState) {
        if (v.sleepState === 'sleep' || v.sleepState === 'inside') {
          v.sleepState = 'exit';
          collision.setDoorOpen(home, true);
        }
        if (v.sleepState === 'exit') {
          v.targetX = doorX; v.targetZ = doorZ;
          if (Math.hypot(v.x - doorX, v.z - doorZ) < 0.62) {
            collision.setDoorOpen(home, false);
            v.sleepState = null;
            if (v.avatar) v.avatar.root.position.y = 0;
            v.wait = 1 + rng() * 2;
            const target = chooseVillagerDestination(v, hour);
            v.targetX = target.x; v.targetZ = target.z;
          }
        }
      }

      const sleeping = v.sleepState === 'sleep';
      if (!sleeping && v.wait > 0) v.wait = Math.max(0, v.wait - safeDt);
      if (!sleeping && v.wait <= 0) {
        let moveTargetX = v.targetX, moveTargetZ = v.targetZ;
        if (v.navigationDetour) {
          if (Math.hypot(v.x - v.navigationDetour.x, v.z - v.navigationDetour.z) < 0.38) {
            v.navigationDetour = null;
          } else {
            moveTargetX = v.navigationDetour.x;
            moveTargetZ = v.navigationDetour.z;
          }
        }
        const distance = Math.hypot(moveTargetX - v.x, moveTargetZ - v.z);
        if (distance < 0.42) {
          if (!isNight && !v.sleepState) {
            v.wait = 1.5 + rng() * 4.5;
            const target = chooseVillagerDestination(v, hour);
            v.targetX = target.x; v.targetZ = target.z;
            v.navigationDetour = null;
          }
          v.actualMoveSpeed = 0;
        } else {
          const moved = moveVillager(v, moveTargetX, moveTargetZ, safeDt);
          if (moved < 0.0005 && distance > 0.55) v.stuckTime = (v.stuckTime || 0) + safeDt;
          else v.stuckTime = 0;
          if (v.stuckTime > 0.65) {
            const detour = findLocalNavigationDetour(v, v.targetX, v.targetZ, true);
            if (detour) v.navigationDetour = detour;
            else if (!v.sleepState) {
              const replacement = chooseVillagerDestination(v, hour);
              v.targetX = replacement.x; v.targetZ = replacement.z;
            }
            v.stuckTime = 0;
          }
        }
      } else {
        v.actualMoveSpeed = 0;
      }
      if (v.avatar) {
        if (sleeping && v.sleepClip) {
          // Keep the mixer advancing without allowing locomotion to replace
          // the authored sleeping pose.
          v.avatar.update(safeDt, { speed: 0, isGrounded: true, isSleeping: true });
        } else {
          v.avatar.update(safeDt, { speed: v.actualMoveSpeed > 0.025 ? v.actualMoveSpeed : 0, isGrounded: true });
        }
      }
    }
    for (const animal of animals) {
      animal.wait -= safeDt;
      if (animal.wait <= 0) {
        const dx = animal.targetX - animal.x, dz = animal.targetZ - animal.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 0.3) {
          animal.wait = 1 + rng() * 4;
          let targetX = animal.x, targetZ = animal.z;
          for (let attempt = 0; attempt < 18; attempt++) {
            const candidateX = THREE.MathUtils.clamp(animal.x + (rng() - 0.5) * 9, -25, 25);
            const candidateZ = THREE.MathUtils.clamp(animal.z + (rng() - 0.5) * 9, -25, 25);
            const blocked = buildings.some(building =>
              Math.hypot(candidateX - building.x, candidateZ - building.z) < building.radius * 1.025 + 0.85
            );
            if (!blocked) { targetX = candidateX; targetZ = candidateZ; break; }
          }
          animal.targetX = targetX;
          animal.targetZ = targetZ;
        } else {
          const move = moveVillager(animal, animal.targetX, animal.targetZ, safeDt, false);
          // Livestock models face local +X. Rotate that axis onto the actual
          // resolved travel vector so collision sliding does not make them
          // appear to strafe or walk through building walls.
          if (move > 0.0005) animal.group.rotation.y = Math.atan2(-dz, dx);
          animal.isMoving = move > 0.0005;
        }
      } else {
        animal.isMoving = false;
      }

      // Simple procedural gait: alternating leg swings, body bounce and
      // gentle chicken wing motion. Idle animals settle instead of sliding.
      const gaitSpeed = animal.isMoving ? animal.speed * 7.5 : 1.4;
      animal.walkPhase += safeDt * gaitSpeed;
      const stride = animal.isMoving ? 0.48 : 0.035;
      for (let legIndex = 0; legIndex < animal.legPivots.length; legIndex++) {
        const pairOffset = legIndex % 2 === 0 ? 0 : Math.PI;
        animal.legPivots[legIndex].rotation.z = Math.sin(animal.walkPhase + pairOffset) * stride;
      }
      for (const wing of animal.wingPivots) {
        wing.pivot.rotation.x = Math.sin(animal.walkPhase * 1.7) * (animal.isMoving ? 0.12 : 0.025) * wing.side;
        wing.pivot.rotation.z = Math.sin(animal.walkPhase * 1.7) * (animal.isMoving ? 0.08 : 0.015);
      }
      const bob = animal.isMoving ? Math.abs(Math.sin(animal.walkPhase * 2)) * 0.035 : Math.sin(animal.walkPhase) * 0.008;
      animal.group.position.y = terrain.getGroundHeight(animal.x, animal.z) + bob;
    }
  }

  function dispose() {
    disposed = true;
    for (const v of villagers) { v.avatar?.dispose?.(); v.combatant?.dispose?.(); }
    for (const animal of animals) animal.combatant?.dispose?.();
    scene.remove(root);
  }
  updateVillageLighting(12);
  return { root, update, dispose, villagers, animals, combatants, collision,
    pickTargets: [...villagers, ...animals].map(actor => actor.group) };
}
