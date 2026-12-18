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
  let lastFrame = 0;
  let emission = 0;
  let running = true;

  function buildEmissionMap() {
    if (!logo.complete || !logo.naturalWidth || !sampleCtx) return;
    sample.width = logo.naturalWidth;
    sample.height = logo.naturalHeight;
    sampleCtx.clearRect(0, 0, sample.width, sample.height);
    try {
      sampleCtx.drawImage(logo, 0, 0);
      const pixels = sampleCtx.getImageData(0, 0, sample.width, sample.height).data;
      const points = [];
      const step = Math.max(2, Math.round(Math.max(sample.width, sample.height) / 260));
      for (let y = 1; y < sample.height - 1; y += step) {
        for (let x = 1; x < sample.width - 1; x += step) {
          const at = (y * sample.width + x) * 4;
          if (pixels[at + 3] < 105) continue;
          const neighbours = [
            ((y - 1) * sample.width + x) * 4 + 3,
            ((y + 1) * sample.width + x) * 4 + 3,
            (y * sample.width + x - 1) * 4 + 3,
            (y * sample.width + x + 1) * 4 + 3
          ];
          if (neighbours.some(index => pixels[index] < 65)) points.push({ x, y });
        }
      }
      edgePoints = points;
    } catch (_) {
      edgePoints = [];
    }
  }

  function resize() {
    const rect = brand.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildEmissionMap();
  }

  function spawn() {
    if (!edgePoints.length || particles.length > 210) return;
    const point = edgePoints[(Math.random() * edgePoints.length) | 0];
    const rect = logo.getBoundingClientRect();
    const brandRect = brand.getBoundingClientRect();
    const scale = Math.min(rect.width / logo.naturalWidth, rect.height / logo.naturalHeight);
    const drawWidth = logo.naturalWidth * scale;
    const drawHeight = logo.naturalHeight * scale;
    const left = rect.left - brandRect.left + (rect.width - drawWidth) / 2;
    const top = rect.top - brandRect.top + (rect.height - drawHeight) / 2;
    const x = left + point.x * scale;
    const y = top + point.y * scale;
    const centerX = left + drawWidth / 2;
    const centerY = top + drawHeight / 2;
    const angle = Math.atan2(y - centerY, x - centerX) + (Math.random() - .5) * 1.9;
    const speed = 8 + Math.random() * 22;
    const life = .85 + Math.random() * .85;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed + (Math.random() - .5) * 12,
      vy: Math.sin(angle) * speed - 3 - Math.random() * 12,
      age: 0, life,
      radius: 3 + Math.random() * 9,
      growth: 10 + Math.random() * 18,
      wobble: Math.random() * Math.PI * 2,
      alpha: .132 + Math.random() * .198
    });
  }

  function frame(now) {
    if (!running) return;
    const dt = Math.min(.04, lastFrame ? (now - lastFrame) / 1000 : .016);
    lastFrame = now;
    ctx.clearRect(0, 0, width, height);

    emission += dt * 46.2;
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
      const progress = p.age / p.life;
      p.x += (p.vx + Math.sin(p.wobble + p.age * 4) * 5) * dt;
      p.y += (p.vy + Math.cos(p.wobble + p.age * 3) * 3) * dt;
      p.vx *= 1 - dt * .34;
      p.vy *= 1 - dt * .22;
      const radius = p.radius + p.growth * progress;
      const alpha = p.alpha * Math.sin(Math.PI * progress) * (1 - progress * .35);
      const gradient = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
      gradient.addColorStop(0, `rgba(5,6,8,${alpha})`);
      gradient.addColorStop(.48, `rgba(10,12,15,${alpha * .72})`);
      gradient.addColorStop(1, 'rgba(12,14,17,0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fill();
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