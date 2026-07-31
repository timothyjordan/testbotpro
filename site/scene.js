// Animated synthwave hero background. Canvas 2D, self-contained (CSP-safe, no library).
// The static webp (CSS background on .hero) is the backup: this only runs as an
// enhancement, and only when motion is allowed and the hero is on screen.
//
// Scene, per the brief:
//  - ground grid scrolls toward the viewer (driving forward)
//  - foreground palms move with the ground, sliding past to the left and right
//  - distant mountains (and the palms on them) stay fixed
//  - stars rotate very slowly, as if the planet is turning
//  - the striped moon is fixed on the horizon and casts a fixed pink glow on the
//    ground; the grid scrolls out of that cast because the glow is screen-fixed
(() => {
  const canvas = document.getElementById("scene");
  if (!canvas) return;
  const ctx = canvas.getContext("2d", { alpha: false });
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!ctx || reduce) return; // static webp backup stays

  // ---- tunables ----
  const HORIZON = 0.52; // fraction of height where the ground meets the sky
  const FOCAL_K = 0.62; // focal length as a fraction of width (perspective spread)
  const CAM_H = 1.0; // camera height in world units
  const CELL = 0.62; // grid depth per cell (world units)
  const CELLX = 0.62; // grid lateral spacing (world units)
  const LANES = 16; // longitudinal lines each side of center
  const Z_NEAR = 0.16;
  const SPEED = 0.72; // cells per second the ground flows toward the camera
  const ROAD_HALF = 3.0; // where the foreground palms live, just off the road
  const PALM_H = 3.4; // palm height in world units

  let W = 0, H = 0, DPR = 1, horizonY = 0, cx = 0, FOCAL = 0, groundH = 0;
  let palmSprite = null, palmSpriteH = 0;
  let stars = [], mountains = null, mountainPalms = [], palms = [];
  let running = false, last = 0, t = 0, raf = 0;

  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---------- palm sprite (drawn once to an offscreen canvas) ----------
  function buildPalmSprite() {
    const w = 260, h = 420;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    const baseX = w / 2, baseY = h - 6, crownX = baseX + 10, crownY = h * 0.30;
    // trunk: a gently curved taper
    g.beginPath();
    g.moveTo(baseX - 13, baseY);
    g.quadraticCurveTo(baseX - 6, h * 0.62, crownX - 5, crownY);
    g.lineTo(crownX + 5, crownY);
    g.quadraticCurveTo(baseX + 9, h * 0.62, baseX + 13, baseY);
    g.closePath();
    g.fillStyle = "#150a26";
    g.fill();

    // fronds: tapered leaves fanning up and drooping
    const fronds = 9;
    for (let i = 0; i < fronds; i++) {
      const a = (-Math.PI * 0.5) + (i / (fronds - 1) - 0.5) * Math.PI * 1.5;
      const len = rnd(96, 132);
      const tipX = crownX + Math.cos(a) * len;
      // droop grows with how horizontal the frond is
      const tipY = crownY + Math.sin(a) * len * 0.55 + Math.abs(Math.cos(a)) * 54;
      const midX = crownX + Math.cos(a) * len * 0.5;
      const midY = crownY + Math.sin(a) * len * 0.5 - 14;
      const nx = Math.cos(a + Math.PI / 2), ny = Math.sin(a + Math.PI / 2);
      const wdt = 11;
      g.beginPath();
      g.moveTo(crownX, crownY);
      g.quadraticCurveTo(midX + nx * wdt, midY + ny * wdt, tipX, tipY);
      g.quadraticCurveTo(midX - nx * wdt, midY - ny * wdt, crownX, crownY);
      g.closePath();
      g.fillStyle = "#180b2c";
      g.fill();
      // magenta rim on the upper edge
      g.beginPath();
      g.moveTo(crownX, crownY);
      g.quadraticCurveTo(midX + nx * wdt, midY + ny * wdt, tipX, tipY);
      g.strokeStyle = "rgba(255,46,154,0.8)";
      g.lineWidth = 2;
      g.stroke();
    }
    // coconuts + crown cap
    g.fillStyle = "#150a26";
    g.beginPath(); g.arc(crownX, crownY + 4, 7, 0, Math.PI * 2); g.fill();
    palmSprite = c; palmSpriteH = h;
  }

  // ---------- static field builders ----------
  function buildStars() {
    stars = [];
    const n = Math.round((W * H) / 9000);
    for (let i = 0; i < n; i++) {
      stars.push({
        x: rnd(0, W), y: rnd(0, horizonY * 0.98),
        r: rnd(0.4, 1.5), tw: rnd(0, Math.PI * 2), sp: rnd(0.6, 2.2),
        h: Math.random() < 0.5 ? 205 : 300, // cyan or violet stars
      });
    }
  }

  function buildMountains() {
    // one static ridgeline across the horizon, with a couple of far palms on it
    const pts = [];
    const step = W / 26;
    for (let x = -step; x <= W + step; x += step) {
      const base = horizonY;
      const hgt = (Math.sin(x * 0.017) * 0.5 + Math.sin(x * 0.041 + 1.3) * 0.5) * 0.5 + 0.5;
      pts.push({ x, y: base - hgt * groundH * 0.20 - 6 });
    }
    mountains = pts;
    mountainPalms = [
      { x: W * 0.24, h: groundH * 0.11 },
      { x: W * 0.72, h: groundH * 0.09 },
    ];
  }

  function buildPalms() {
    palms = [];
    // staggered depths on both sides
    const count = 3;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < count; i++) {
        palms.push(spawnPalm(side, Z_NEAR + rnd(0.5, 6.5) + i * 2.2));
      }
    }
  }
  function spawnPalm(side, z) {
    // z0 is the spawn depth, so we can fade the palm in over its first stretch of
    // travel instead of popping it in at full opacity.
    return { side, z, z0: z, xoff: rnd(-0.5, 0.6), scale: rnd(0.85, 1.2) };
  }

  // ---------- projection ----------
  // world (X lateral, ground plane) at depth Z -> screen
  const projY = (z) => horizonY + (FOCAL * CAM_H) / z;
  const projX = (x, z) => cx + (FOCAL * x) / z;

  // ---------- resize ----------
  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return; // not laid out yet; observer will refire
    W = Math.round(rect.width);
    H = Math.round(rect.height);
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    horizonY = Math.round(H * HORIZON);
    groundH = H - horizonY;
    cx = W / 2;
    FOCAL = W * FOCAL_K;
    buildStars();
    buildMountains();
    if (!palmSprite) buildPalmSprite();
    if (!palms.length) buildPalms();
  }

  // ---------- draw ----------
  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, horizonY + groundH * 0.1);
    g.addColorStop(0, "#150a28");
    g.addColorStop(0.55, "#3a1450");
    g.addColorStop(0.86, "#7a2a6a");
    g.addColorStop(1, "#c85a86");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, horizonY + 2);
    // ground base
    ctx.fillStyle = "#0d0720";
    ctx.fillRect(0, horizonY, W, groundH);
  }

  function drawStars() {
    // rotate the whole field slowly about a high pivot (planet rotation)
    const ang = t * 0.006;
    const px = W * 0.5, py = -H * 0.35;
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, horizonY); ctx.clip();
    for (const s of stars) {
      const dx = s.x - px, dy = s.y - py;
      const x = px + dx * cosA - dy * sinA;
      const y = py + dx * sinA + dy * cosA;
      if (y < -4 || y > horizonY) continue;
      const a = 0.35 + 0.5 * (0.5 + 0.5 * Math.sin(t * s.sp + s.tw));
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${s.h},100%,85%,${a})`;
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMoon() {
    const r = Math.min(W, H) * 0.24;
    const mx = cx, my = horizonY - r * 0.34;
    // halo
    const halo = ctx.createRadialGradient(mx, my, r * 0.6, mx, my, r * 2.1);
    halo.addColorStop(0, "rgba(255,90,150,0.42)");
    halo.addColorStop(1, "rgba(255,90,150,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(mx - r * 2.1, my - r * 2.1, r * 4.2, r * 4.2);
    // disc
    ctx.save();
    ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.clip();
    const g = ctx.createLinearGradient(0, my - r, 0, my + r);
    g.addColorStop(0, "#ffd36b");
    g.addColorStop(0.4, "#ff86c0");
    g.addColorStop(1, "#ff2e9a");
    ctx.fillStyle = g; ctx.fillRect(mx - r, my - r, r * 2, r * 2);
    // stripes (retro blinds), denser toward the bottom
    ctx.fillStyle = "#160d2c";
    for (let i = 0; i < 22; i++) {
      const f = i / 22;
      const y = my - r + f * f * r * 2;
      const hgt = 2 + f * 7;
      ctx.fillRect(mx - r, y, r * 2, hgt);
    }
    ctx.restore();
  }

  function drawMountains() {
    ctx.save();
    // filled silhouette
    ctx.beginPath();
    ctx.moveTo(-4, horizonY + 2);
    for (const p of mountains) ctx.lineTo(p.x, p.y);
    ctx.lineTo(W + 4, horizonY + 2);
    ctx.closePath();
    ctx.fillStyle = "#1a0e30";
    ctx.fill();
    // neon rim on the ridge
    ctx.beginPath();
    ctx.moveTo(mountains[0].x, mountains[0].y);
    for (const p of mountains) ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = "rgba(120,80,220,0.9)";
    ctx.lineWidth = 1.5;
    ctx.shadowColor = "rgba(154,92,246,0.9)";
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.restore();
    // static far palms sitting on the ridge
    for (const mp of mountainPalms) drawPalmAt(mp.x, horizonY - 2, mp.h / palmSpriteH, 1, 0.9);
  }

  function drawGrid() {
    ctx.save();
    ctx.beginPath(); ctx.rect(0, horizonY, W, groundH); ctx.clip();
    const phase = (t * SPEED * CELL) % CELL;

    // longitudinal lines converge to the vanishing point (fixed laterally)
    for (let k = -LANES; k <= LANES; k++) {
      const X = k * CELLX;
      const x1 = projX(X, Z_NEAR), y1 = projY(Z_NEAR);
      const x2 = projX(X, 60), y2 = projY(60);
      const centerish = Math.abs(k) <= 1;
      ctx.beginPath();
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.strokeStyle = centerish ? "rgba(255,60,170,0.55)" : "rgba(70,150,255,0.42)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // horizontal lines flow toward the camera
    for (let n = 0; n < 46; n++) {
      const z = n * CELL + CELL - phase;
      if (z < Z_NEAR) continue;
      const y = projY(z);
      if (y > H + 2) continue;
      const fade = Math.min(1, (z - Z_NEAR) / 1.2); // dim near the horizon far away
      const near = Math.max(0, 1 - (z - Z_NEAR) / 22);
      ctx.beginPath();
      ctx.moveTo(0, y); ctx.lineTo(W, y);
      ctx.strokeStyle = `rgba(80,200,255,${0.5 * near * (0.4 + 0.6 * fade)})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // horizon glow band
    const hb = ctx.createLinearGradient(0, horizonY - 8, 0, horizonY + 8);
    hb.addColorStop(0, "rgba(55,232,255,0)");
    hb.addColorStop(0.5, "rgba(90,240,255,0.9)");
    hb.addColorStop(1, "rgba(255,60,170,0)");
    ctx.fillStyle = hb; ctx.fillRect(0, horizonY - 8, W, 16);
    ctx.restore();
  }

  function drawMoonCast() {
    // fixed screen-space pink glow on the ground; the grid scrolls out of it
    ctx.save();
    ctx.beginPath(); ctx.rect(0, horizonY, W, groundH); ctx.clip();
    ctx.globalCompositeOperation = "lighter";
    const gx = cx, gy = horizonY + groundH * 0.12, gr = W * 0.34;
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    g.addColorStop(0, "rgba(255,80,150,0.42)");
    g.addColorStop(0.5, "rgba(255,80,150,0.14)");
    g.addColorStop(1, "rgba(255,80,150,0)");
    ctx.fillStyle = g;
    ctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
    ctx.restore();
  }

  function drawPalmAt(sx, sy, scale, flip, alpha) {
    if (!palmSprite) return;
    const w = palmSprite.width * scale, h = palmSprite.height * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(sx, sy);
    ctx.scale(flip, 1);
    ctx.drawImage(palmSprite, -w / 2, -h, w, h);
    ctx.restore();
  }

  function drawPalms() {
    // far to near so nearer palms draw on top
    const sorted = palms.slice().sort((a, b) => b.z - a.z);
    for (const p of sorted) {
      const X = p.side * (ROAD_HALF + p.xoff);
      const sx = projX(X, p.z);
      const sy = projY(p.z);
      const scale = ((FOCAL * PALM_H) / p.z / palmSpriteH) * p.scale;
      // fade in over the first ~2.4 world units after spawn (no pop-in)
      const fadeIn = Math.min(1, (p.z0 - p.z) / 2.4);
      // fade out as it slides off the screen edge
      const edge = Math.max(0, Math.min(1, (W * 1.18 - Math.abs(sx - cx)) / (W * 0.3)));
      const alpha = Math.max(0, Math.min(1, fadeIn * edge));
      if (alpha > 0.01 && sy > horizonY - 1) drawPalmAt(sx, sy, scale, -p.side, alpha);
    }
  }

  function update(dt) {
    for (const p of palms) {
      p.z -= SPEED * CELL * dt;
      const sx = projX(p.side * (ROAD_HALF + p.xoff), p.z);
      if (p.z < Z_NEAR || Math.abs(sx - cx) > W * 1.3) {
        // recycle to the far distance with fresh randomness
        const maxZ = Math.max(...palms.map((q) => q.z));
        Object.assign(p, spawnPalm(p.side, maxZ + rnd(1.6, 3.2)));
      }
    }
  }

  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now; t += dt;
    update(dt);
    drawSky();
    drawStars();
    drawMoon();
    drawMountains();
    drawGrid();
    drawMoonCast();
    drawPalms();
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (running) return;
    running = true; last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false; cancelAnimationFrame(raf);
  }

  // Only animate while the hero is visible and the tab is active.
  document.documentElement.classList.add("scene-live");
  resize();
  // Re-measure whenever the hero's real size changes (late CSS/font layout, window
  // resize, orientation). This is what keeps the scene filling the hero instead of
  // freezing at whatever size it had at first paint.
  if ("ResizeObserver" in window) {
    new ResizeObserver(() => resize()).observe(canvas);
  } else {
    window.addEventListener("resize", resize, { passive: true });
  }
  window.addEventListener("load", resize);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      (e) => (e[0].isIntersecting ? start() : stop()),
      { threshold: 0.01 },
    ).observe(canvas);
  } else {
    start();
  }
})();
