(() => {
  'use strict';

  const canvas = document.getElementById('landing-logo-smoke');
  const brand = document.getElementById('landing-brand');
  const logo = brand?.querySelector('img');
  if (!canvas || !brand || !logo || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;
  const sample = document.createElement('canvas');
  const sampleCtx = sample.getContext('2d', { willReadFrequently: true });
  const particles = [];
  let edgePoints = [];
  let width = 0;
  let height = 0;
  let canvasLeft = 0;
  let canvasTop = 0;
  let lastFrame = 0;
  let emission = 0;
  let running = true;

  const MAX_PARTICLES = 460;
  const EMISSION_RATE = 112;

  function buildEmissionMap() {
    if (!logo.complete || !logo.naturalWidth || !sampleCtx) return;
    sample.width = logo.naturalWidth;
    sample.height = logo.naturalHeight;
    sampleCtx.clearRect(0, 0, sample.width, sample.height);
    try {
      sampleCtx.drawImage(logo, 0, 0);
      const pixels = sampleCtx.getImageData(0, 0, sample.width, sample.height).data;
      const points = [];
      const step = Math.max(1, Math.round(Math.max(sample.width, sample.height) / 340));
      for (let y = 1; y < sample.height - 1; y += step) {
        for (let x = 1; x < sample.width - 1; x += step) {
          const at = (y * sample.width + x) * 4;
          if (pixels[at + 3] < 90) continue;
          const neighbours = [
            ((y - 1) * sample.width + x) * 4 + 3,
            ((y + 1) * sample.width + x) * 4 + 3,
            (y * sample.width + x - 1) * 4 + 3,
            (y * sample.width + x + 1) * 4 + 3
          ];
          if (neighbours.some(index => pixels[index] < 70)) points.push({ x, y });
        }
      }
      edgePoints = points;
    } catch (_) {
      edgePoints = [];
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const brandRect = brand.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    width = rect.width;
    height = rect.height;
    canvasLeft = rect.left - brandRect.left;
    canvasTop = rect.top - brandRect.top;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildEmissionMap();
  }

  function spawn() {
    if (!edgePoints.length || particles.length >= MAX_PARTICLES) return;
    const point = edgePoints[(Math.random() * edgePoints.length) | 0];
    const rect = logo.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / logo.naturalWidth, rect.height / logo.naturalHeight);
    const drawWidth = logo.naturalWidth * scale;
    const drawHeight = logo.naturalHeight * scale;
    const left = rect.left - canvasRect.left + (rect.width - drawWidth) / 2;
    const top = rect.top - canvasRect.top + (rect.height - drawHeight) / 2;
    const x = left + point.x * scale;
    const y = top + point.y * scale;
    const centerX = left + drawWidth / 2;
    const centerY = top + drawHeight / 2;
    const outward = Math.atan2(y - centerY, x - centerX);
    const angle = outward * .58 + (-Math.PI / 2) * .42 + (Math.random() - .5) * 2.0;
    const speed = 10 + Math.random() * 30;
    const life = 1.25 + Math.random() * 1.15;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed + (Math.random() - .5) * 15,
      vy: Math.sin(angle) * speed - 5 - Math.random() * 15,
      age: 0, life,
      radius: 5 + Math.random() * 10,
      growth: 18 + Math.random() * 30,
      wobble: Math.random() * Math.PI * 2,
      alpha: .30 + Math.random() * .25,
      drift: 4 + Math.random() * 10
    });
  }

  function drawSmoke(p) {
    const progress = p.age / p.life;
    const fadeIn = Math.min(1, p.age / .12);
    const fadeOut = Math.pow(1 - progress, 1.25);
    const alpha = p.alpha * fadeIn * fadeOut;
    const radius = p.radius + p.growth * progress;
    if (alpha <= .005) return;

    // A soft silver-grey halo makes the dark plume read as glowing smoke,
    // while the denser charcoal centre keeps the logo legible.
    let gradient = ctx.createRadialGradient(p.x, p.y, radius * .04, p.x, p.y, radius * 1.32);
    gradient.addColorStop(0, `rgba(105,112,122,${alpha * .34})`);
    gradient.addColorStop(.38, `rgba(63,68,77,${alpha * .27})`);
    gradient.addColorStop(.76, `rgba(24,27,33,${alpha * .12})`);
    gradient.addColorStop(1, 'rgba(12,14,18,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius * 1.32, 0, Math.PI * 2);
    ctx.fill();

    gradient = ctx.createRadialGradient(
      p.x - radius * .12, p.y - radius * .14, 0,
      p.x, p.y, radius
    );
    gradient.addColorStop(0, `rgba(3,4,6,${alpha * .92})`);
    gradient.addColorStop(.42, `rgba(7,9,12,${alpha * .78})`);
    gradient.addColorStop(.78, `rgba(17,20,25,${alpha * .35})`);
    gradient.addColorStop(1, 'rgba(17,20,25,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function frame(now) {
    if (!running) return;
    const dt = Math.min(.04, lastFrame ? (now - lastFrame) / 1000 : .016);
    lastFrame = now;
    ctx.clearRect(0, 0, width, height);

    emission += dt * EMISSION_RATE;
    while (emission >= 1) {
      spawn();
      emission -= 1;
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }
      p.x += (p.vx + Math.sin(p.wobble + p.age * 3.2) * p.drift) * dt;
      p.y += (p.vy + Math.cos(p.wobble + p.age * 2.7) * p.drift * .45) * dt;
      p.vx *= 1 - dt * .25;
      p.vy *= 1 - dt * .16;
      drawSmoke(p);
    }
    requestAnimationFrame(frame);
  }

  logo.addEventListener('load', resize, { once: true });
  if (logo.complete) resize();
  const observer = new ResizeObserver(resize);
  observer.observe(brand);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      running = false;
    } else if (!running) {
      running = true;
      lastFrame = 0;
      requestAnimationFrame(frame);
    }
  });
  requestAnimationFrame(frame);
})();