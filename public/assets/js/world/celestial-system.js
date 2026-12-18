import * as THREE from 'three';
import { hashCoords, mulberry32 } from './seed-terrain.js';

const STAR_CLASSES = [
  { name: 'O', color: 0x9bbcff, glow: 0x719fff, radius: 9.2, intensity: 2.15, sky: 0x8baedc },
  { name: 'B', color: 0xaacbff, glow: 0x83aaff, radius: 8.1, intensity: 1.9, sky: 0x9bbce5 },
  { name: 'A', color: 0xe1eaff, glow: 0xc6d9ff, radius: 7.2, intensity: 1.72, sky: 0xb7cbe4 },
  { name: 'F', color: 0xfff2d5, glow: 0xffdfad, radius: 6.8, intensity: 1.58, sky: 0xc8d1df },
  { name: 'G', color: 0xffd58b, glow: 0xffb95e, radius: 6.4, intensity: 1.48, sky: 0x9fc0d8 },
  { name: 'K', color: 0xffa45d, glow: 0xff8247, radius: 5.8, intensity: 1.3, sky: 0xd0a17e },
  { name: 'M', color: 0xff684b, glow: 0xe94c38, radius: 5.1, intensity: 1.12, sky: 0xb87d70 },
];

// Keep visual celestial bodies beyond the distant terrain horizon so terrain depth
// naturally occludes them instead of allowing sun/moons to show through hills.
const CELESTIAL_DISTANCE_SCALE = 40;

const MOON_SURFACES = [
  { color: 0xc5cedd, glow: 0xb7c9e8, reflectance: 0.19 },
  { color: 0xb9c5d1, glow: 0xa4c4d8, reflectance: 0.16 },
  { color: 0xd2c2aa, glow: 0xe2c6a0, reflectance: 0.17 },
  { color: 0x9cabb8, glow: 0x9bb5d1, reflectance: 0.13 },
  { color: 0xb8a7a0, glow: 0xd2a99c, reflectance: 0.12 },
];

function seededRange(rng, min, max) {
  return min + rng() * (max - min);
}

export function createCelestialSystem({ scene, hemiLight, dirLight, terrainSeed }) {
  const seed = Math.floor(hashCoords(Number(terrainSeed) || 1337, 0x51a7, 0x0b17) * 2147483647);
  const rng = mulberry32(seed);
  const group = new THREE.Group();
  group.name = 'seeded-celestial-system';
  scene.add(group);

  const starClass = STAR_CLASSES[Math.floor(rng() * STAR_CLASSES.length)];
  const starMaterial = new THREE.MeshBasicMaterial({ color: starClass.color, fog: false });
  const star = new THREE.Mesh(
    new THREE.SphereGeometry(starClass.radius * CELESTIAL_DISTANCE_SCALE, 32, 20),
    starMaterial
  );
  star.name = `world-star-class-${starClass.name}`;
  group.add(star);

  const starGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    color: starClass.glow,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  }));
  starGlow.scale.set(starClass.radius * 5.4 * CELESTIAL_DISTANCE_SCALE, starClass.radius * 5.4 * CELESTIAL_DISTANCE_SCALE, 1);
  star.add(starGlow);

  const starHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    color: starClass.glow,
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  }));
  starHalo.scale.set(starClass.radius * 10 * CELESTIAL_DISTANCE_SCALE, starClass.radius * 10 * CELESTIAL_DISTANCE_SCALE, 1);
  star.add(starHalo);

  const starfieldPositions = new Float32Array(1200 * 3);
  for (let i = 0; i < 1200; i += 1) {
    const y = rng() * 0.94 + 0.06;
    const angle = rng() * Math.PI * 2;
    const radius = 190 * CELESTIAL_DISTANCE_SCALE + rng() * 10 * CELESTIAL_DISTANCE_SCALE;
    const horizontal = Math.sqrt(1 - y * y);
    starfieldPositions[i * 3] = Math.cos(angle) * horizontal * radius;
    starfieldPositions[i * 3 + 1] = y * radius;
    starfieldPositions[i * 3 + 2] = Math.sin(angle) * horizontal * radius;
  }
  const starfieldGeometry = new THREE.BufferGeometry();
  starfieldGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starfieldPositions, 3));
  const starfield = new THREE.Points(starfieldGeometry, new THREE.PointsMaterial({
    color: 0xdce8ff,
    size: 0.9,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    fog: false,
  }));
  starfield.name = 'seeded-starfield';
  group.add(starfield);

  const moonCount = Math.floor(rng() * 4);
  const moons = [];
  for (let index = 0; index < moonCount; index += 1) {
    const surface = MOON_SURFACES[Math.floor(rng() * MOON_SURFACES.length)];
    const radius = seededRange(rng, 2.0, 5.2) * CELESTIAL_DISTANCE_SCALE;
    const orbitRadius = seededRange(rng, 105, 139) * CELESTIAL_DISTANCE_SCALE;
    const periodHours = seededRange(rng, 22, 78);
    const inclination = seededRange(rng, -0.48, 0.48);
    const phase = rng() * Math.PI * 2;
    const direction = rng() < 0.5 ? -1 : 1;

    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 24, 16),
      new THREE.MeshStandardMaterial({
        color: surface.color,
        roughness: 1,
        metalness: 0,
        emissive: new THREE.Color(surface.color).multiplyScalar(0.025),
        fog: false,
      })
    );
    moon.name = `seeded-moon-${index + 1}`;
    moon.userData.celestial = { type: 'moon', index: index + 1, radius, periodHours };
    group.add(moon);

    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      color: surface.glow,
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }));
    glow.scale.set(radius * 4.2, radius * 4.2, 1);
    moon.add(glow);

    const moonLight = new THREE.DirectionalLight(surface.glow, 0);
    moonLight.name = `moon-albedo-light-${index + 1}`;
    moonLight.castShadow = true;
    moonLight.shadow.mapSize.set(256, 256);
    moonLight.shadow.camera.near = 2;
    moonLight.shadow.camera.far = 150;
    moonLight.shadow.camera.left = -32;
    moonLight.shadow.camera.right = 32;
    moonLight.shadow.camera.top = 32;
    moonLight.shadow.camera.bottom = -32;
    moonLight.shadow.bias = -0.00035;
    scene.add(moonLight);
    scene.add(moonLight.target);

    moons.push({
      mesh: moon,
      light: moonLight,
      surface,
      radius,
      orbitRadius,
      periodHours,
      inclination,
      phase,
      direction,
    });
  }

  const decorativePlanets = [];
  const planetPalette = [0xe6a06b, 0x9bb8d5, 0xb8a0d8, 0xd5c48c, 0x8bc4b4];
  const planetCount = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < planetCount; i += 1) {
    const radius = seededRange(rng, 0.8, 2.1) * CELESTIAL_DISTANCE_SCALE;
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 12, 8),
      new THREE.MeshBasicMaterial({
        color: planetPalette[Math.floor(rng() * planetPalette.length)],
        transparent: true,
        opacity: 0.78,
        fog: false,
      })
    );
    planet.name = `seeded-background-planet-${i + 1}`;
    group.add(planet);
    decorativePlanets.push({
      mesh: planet,
      radius: seededRange(rng, 155, 195) * CELESTIAL_DISTANCE_SCALE,
      phase: rng() * Math.PI * 2,
      speed: seededRange(rng, 0.025, 0.09) * (rng() < 0.5 ? -1 : 1),
      inclination: seededRange(rng, -0.35, 0.35),
    });
  }

  const clock = { orbitPhase: Math.PI / 2, dayLengthMinutes: 12, daylight: 1 };
  const moonAmbientSkyColor = new THREE.Color(0xc4d2e8);
  const moonAmbientGroundColor = new THREE.Color(0x344052);

  function currentHours() {
    return (((clock.orbitPhase / (Math.PI * 2)) * 24 + 6) % 24 + 24) % 24;
  }
  const sky = new THREE.Color();
  const fog = new THREE.Color();
  const hemiSky = new THREE.Color();
  const hemiGround = new THREE.Color();
  const starSky = new THREE.Color(starClass.sky);
  const nightSky = new THREE.Color(0x07101e);
  const nightFog = new THREE.Color(0x101827);
  const nightGround = new THREE.Color(0x111827);
  const dayGround = new THREE.Color(0x526044);
  const scratch = new THREE.Color();
  const starDirection = new THREE.Vector3();
  const moonDirection = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const starDistance = 132 * CELESTIAL_DISTANCE_SCALE;

  function getStarDirection(hours = currentHours(), target = starDirection) {
    const phase = ((hours - 6) / 24) * Math.PI * 2;
    const azimuth = ((hours - 12) / 24) * Math.PI * 2;
    const elevation = Math.sin(phase) * 0.72;
    const horizontal = Math.sqrt(Math.max(0.05, 1 - elevation * elevation));
    return target.set(
      Math.sin(azimuth) * horizontal,
      elevation,
      -Math.cos(azimuth) * horizontal
    ).normalize();
  }

  function getWorldTime() {
    const hours = currentHours();
    const hour = Math.floor(hours);
    const minute = Math.floor((hours - hour) * 60);
    return {
      hours,
      hour,
      minute,
      label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      dayLengthMinutes: clock.dayLengthMinutes,
      starClass: starClass.name,
      moonCount,
    };
  }

  function updateLighting() {
    getStarDirection(currentHours(), starDirection);
    const solarElevation = starDirection.y;
    const daylight = THREE.MathUtils.smoothstep(solarElevation, -0.12, 0.2);
    clock.daylight = daylight;

    const twilight = THREE.MathUtils.smoothstep(solarElevation, -0.24, 0.12);
    sky.copy(nightSky).lerp(starSky, twilight);
    scratch.setHex(starClass.color);
    sky.lerp(scratch, Math.max(0, 1 - Math.abs(solarElevation) * 3) * 0.22);
    fog.copy(nightFog).lerp(starSky, twilight * 0.72);
    scene.background.copy(sky);
    if (scene.fog) scene.fog.color.copy(fog);

    dirLight.color.setHex(starClass.color);
    dirLight.intensity = starClass.intensity * daylight;
    dirLight.visible = daylight > 0.001;
    hemiSky.copy(nightSky).lerp(starSky, twilight * 0.82);
    hemiGround.copy(nightGround).lerp(dayGround, daylight * 0.72);

    let totalMoonAmbient = 0;
    let brightestMoon = null;
    for (const moonData of moons) {
      const position = moonData.mesh.position;
      const elevation = position.y / moonData.orbitRadius;
      const phaseAngle = Math.acos(THREE.MathUtils.clamp(starDirection.dot(
        moonDirection.copy(position).normalize()
      ), -1, 1));
      const illuminated = (1 - Math.cos(phaseAngle)) * 0.5;
      const aboveHorizon = THREE.MathUtils.smoothstep(elevation, -0.16, 0.12);
      const darkness = 1 - daylight;
      const strength = moonData.surface.reflectance * illuminated * aboveHorizon * darkness;
      moonData.light.color.setHex(moonData.surface.glow);
      moonData.light.intensity = strength * 1.65;
      moonData.light.visible = strength > 0.002;
      moonData.light.position.copy(focus).addScaledVector(
        moonDirection.copy(position).normalize(), moonData.orbitRadius
      );
      moonData.light.target.position.copy(focus);
      moonData.light.target.updateMatrixWorld();
      totalMoonAmbient += strength;
      if (!brightestMoon || strength > brightestMoon.strength) {
        brightestMoon = { strength, moonData };
      }
    }

    const lunarAmbient = Math.min(0.22, totalMoonAmbient * 0.78);
    hemiLight.color.copy(hemiSky).lerp(moonAmbientSkyColor, Math.min(0.42, lunarAmbient * 1.8));
    hemiLight.groundColor.copy(hemiGround).lerp(moonAmbientGroundColor, Math.min(0.36, lunarAmbient * 1.4));
    hemiLight.intensity = 0.035 + daylight * 0.82 + lunarAmbient;

    // The primary moon remains a separate shadow-casting directional source;
    // every additional moon contributes its own albedo light and shadow map.
    if (brightestMoon && brightestMoon.strength > 0.002) {
      brightestMoon.moonData.light.intensity *= 1.12;
    }
  }

  function updateOrbits() {
    getStarDirection(currentHours(), starDirection);
    star.position.copy(starDirection).multiplyScalar(starDistance);
    star.visible = starDirection.y > -0.24;
    starGlow.material.opacity = 0.2 + clock.daylight * 0.28;
    starHalo.material.opacity = 0.05 + clock.daylight * 0.09;
    starfield.material.opacity = 0.82 * (1 - clock.daylight);

    for (const moonData of moons) {
      const angle = moonData.phase +
        currentHours() * (Math.PI * 2 / moonData.periodHours) * moonData.direction;
      const x = Math.cos(angle) * moonData.orbitRadius;
      const y = Math.sin(angle) * moonData.orbitRadius * moonData.inclination;
      const z = Math.sin(angle) * moonData.orbitRadius;
      moonData.mesh.position.set(x, y, z);
      moonData.mesh.visible = y > -moonData.orbitRadius * 0.28 || clock.daylight > 0.35;
      const moonLight = moonData.light;
      moonLight.position.copy(focus).add(moonData.mesh.position.clone().normalize().multiplyScalar(moonData.orbitRadius));
    }

    for (const planet of decorativePlanets) {
      const angle = planet.phase + currentHours() * planet.speed;
      planet.mesh.position.set(
        Math.cos(angle) * planet.radius,
        Math.sin(angle * 0.63 + planet.phase) * planet.radius * planet.inclination,
        Math.sin(angle) * planet.radius
      );
      planet.mesh.material.opacity = 0.18 + (1 - clock.daylight) * 0.72;
    }
  }

  function updateTarget(focusPosition) {
    if (focusPosition) focus.copy(focusPosition);
    group.position.copy(focus);
    updateOrbits();
    dirLight.position.copy(focus).addScaledVector(starDirection, starDistance);
    dirLight.target.position.copy(focus);
    dirLight.target.updateMatrixWorld();
    for (const moonData of moons) {
      moonData.light.target.position.copy(focus);
      moonData.light.target.updateMatrixWorld();
    }
    updateLighting();
  }

  function update(dt = 0) {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0;
    clock.orbitPhase = (clock.orbitPhase + safeDt * Math.PI * 2 / (clock.dayLengthMinutes * 60)) % (Math.PI * 2);
    updateOrbits();
    updateLighting();
    return getWorldTime();
  }

  function setWorldTime(hours) {
    const value = Number(hours);
    if (!Number.isFinite(value)) return getWorldTime();
    clock.orbitPhase = ((((value % 24) + 24) % 24 - 6) / 24) * Math.PI * 2;
    updateOrbits();
    updateLighting();
    return getWorldTime();
  }

  function setDayLengthMinutes(minutes) {
    const value = Number(minutes);
    if (!Number.isFinite(value)) return getWorldTime();
    clock.dayLengthMinutes = THREE.MathUtils.clamp(value, 1, 240);
    return getWorldTime();
  }

  updateOrbits();
  updateLighting();

  return {
    star,
    starClass,
    moons: moons.map((entry) => entry.mesh),
    update,
    updateTarget,
    getWorldTime,
    setWorldTime,
    setDayLengthMinutes,
  };
}
