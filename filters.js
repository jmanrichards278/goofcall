// Face filters: tracks faces with MediaPipe and draws goofy stuff on a canvas.
// The canvas becomes the video track we send to everyone in the call.

const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = new URL('models/face_landmarker.task', location.href).href;

export const FILTERS = [
  { id: 'none',   emoji: '🚫', label: 'No filter' },
  { id: 'googly', emoji: '👀', label: 'Googly eyes' },
  { id: 'puppy',  emoji: '🐶', label: 'Puppy (open your mouth!)' },
  { id: 'clown',  emoji: '🤡', label: 'Clown' },
  { id: 'shades', emoji: '😎', label: 'Deal with it' },
  { id: 'fancy',  emoji: '🎩', label: 'Fancy' },
  { id: 'party',  emoji: '🥳', label: 'Party (open your mouth!)' },
  { id: 'alien',  emoji: '👽', label: 'Alien' },
  { id: 'devil',  emoji: '😈', label: 'Devil' },
];

// MediaPipe face-mesh landmark indices
const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
  152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

let landmarker = null, loading = null;

export function loadFaceTracker() {
  if (landmarker) return Promise.resolve(landmarker);
  loading ??= (async () => {
    const { FilesetResolver, FaceLandmarker } = await import(`${VISION}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
    const opts = delegate => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO', numFaces: 3, outputFaceBlendshapes: true,
    });
    try { landmarker = await FaceLandmarker.createFromOptions(files, opts('GPU')); }
    catch { landmarker = await FaceLandmarker.createFromOptions(files, opts('CPU')); }
    return landmarker;
  })().catch(err => { loading = null; throw err; });
  return loading;
}

// A timer in a worker keeps frames flowing even when the tab is in the background.
function ticker(fps, fn) {
  const src = `setInterval(() => postMessage(0), ${Math.round(1000 / fps)});`;
  const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  worker.onmessage = fn;
  return () => worker.terminate();
}

export function createFilterPipeline(cameraTrack) {
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true;
  video.srcObject = new MediaStream([cameraTrack]);
  video.play().catch(() => {});

  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 480;
  const ctx = canvas.getContext('2d');
  const track = canvas.captureStream(30).getVideoTracks()[0];

  const fx = { filter: 'none', since: 0, eyes: new Map(), particles: [], frame: 0 };
  let lastTs = 0, lastRender = 0, lastDetect = 0, detectCost = 0, res = null;

  const render = () => {
    const now = performance.now();
    if (now - lastRender < 25) return;   // ticks queued up while we were busy: drop them
    lastRender = now;
    if (video.readyState < 2 || !video.videoWidth) return;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    }
    const W = canvas.width, H = canvas.height;
    fx.frame++;
    ctx.drawImage(video, 0, 0, W, H);

    if (fx.filter !== 'none' && landmarker) {
      // On slow machines, detect faces less often and reuse the last result in between.
      if (now - lastDetect >= Math.max(30, detectCost * 2)) {
        let ts = now;
        if (ts <= lastTs) ts = lastTs + 1;
        lastTs = ts;
        try { res = landmarker.detectForVideo(video, ts); } catch { res = null; }
        lastDetect = performance.now();
        detectCost = detectCost * 0.8 + (lastDetect - now) * 0.2;
      }
      res?.faceLandmarks?.forEach((lm, i) => {
        const g = geometry(lm, W, H, res.faceBlendshapes?.[i]?.categories);
        ctx.save();
        try { DRAW[fx.filter]?.(ctx, g, fx, i); } finally { ctx.restore(); }
      });
    }
    drawParticles(ctx, fx);
  };

  const stop = ticker(30, render);
  return {
    track,
    setFilter(id) { fx.filter = id; fx.since = performance.now(); fx.eyes.clear(); fx.particles = []; res = null; },
    stop() { stop(); track.stop(); },
  };
}

// ---------- geometry ----------

function geometry(lm, W, H, shapes) {
  const P = i => ({ x: lm[i].x * W, y: lm[i].y * H });
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const eyeA = mid(P(33), P(133));   // eye on the left of the image
  const eyeB = mid(P(263), P(362));  // eye on the right of the image
  const angle = Math.atan2(eyeB.y - eyeA.y, eyeB.x - eyeA.x);
  const l = P(234), r = P(454);
  const w = Math.hypot(r.x - l.x, r.y - l.y);
  const score = name => shapes?.find(c => c.categoryName === name)?.score ?? 0;
  return { P, mid, eyeA, eyeB, angle, w, s: w / 100, top: P(10), nose: P(4), chin: P(152), jaw: score('jawOpen') };
}

// Draw in a face-aligned space: origin at `pt`, rotated with the head, and 100 units = face width.
function local(ctx, g, pt, fn) {
  ctx.save();
  ctx.translate(pt.x, pt.y);
  ctx.rotate(g.angle);
  ctx.scale(g.s, g.s);
  fn();
  ctx.restore();
}

// Draw a shape on the left side, then mirror it to the right.
function mirrored(ctx, fn) {
  fn(-1);
  ctx.save(); ctx.scale(-1, 1); fn(1); ctx.restore();
}

function circle(ctx, x, y, r, fill) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
}

function tintFace(ctx, g, color) {
  ctx.beginPath();
  FACE_OVAL.forEach((i, k) => { const p = g.P(i); k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
  ctx.closePath();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

const CONFETTI = ['#ff4f81', '#ffd23f', '#3bceac', '#5e60ce', '#ff8c42', '#ffffff'];

function spawnConfetti(fx, g, at, n) {
  for (let k = 0; k < n; k++) {
    fx.particles.push({
      x: at.x, y: at.y, vx: (Math.random() - 0.5) * 9 * g.s, vy: -(2 + Math.random() * 6) * g.s,
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, size: (3 + Math.random() * 3) * g.s,
      color: CONFETTI[(Math.random() * CONFETTI.length) | 0], life: 70,
    });
  }
  if (fx.particles.length > 400) fx.particles.splice(0, fx.particles.length - 400);
}

function drawParticles(ctx, fx) {
  if (!fx.particles.length) return;
  for (const p of fx.particles) {
    p.vy += 0.35; p.vx *= 0.98; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life--;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.globalAlpha = Math.min(1, p.life / 20);
    ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    ctx.restore();
  }
  fx.particles = fx.particles.filter(p => p.life > 0);
}

// ---------- the filters ----------

const SHADES = [
  '#####################',
  '.#ww#####...#ww#####.',
  '.##w#####...##w#####.',
  '..######.....######..',
];

const DRAW = {
  googly(ctx, g, fx, face) {
    const R = 17 * g.s, r = 8 * g.s;
    [g.eyeA, g.eyeB].forEach((E, k) => {
      const key = face * 2 + k;
      let st = fx.eyes.get(key);
      if (!st || fx.frame - st.seen > 10) st = { ox: 0, oy: 0, vx: 0, vy: 0, lx: E.x, ly: E.y };
      st.seen = fx.frame;
      fx.eyes.set(key, st);
      // pupils lag behind head movement, fall with gravity and bounce off the rim
      st.vx -= (E.x - st.lx) * 0.9; st.vy -= (E.y - st.ly) * 0.9;
      st.lx = E.x; st.ly = E.y;
      st.vy += 0.9 * g.s;
      st.vx *= 0.92; st.vy *= 0.92;
      st.ox += st.vx; st.oy += st.vy;
      const max = R - r - g.s, d = Math.hypot(st.ox, st.oy);
      if (d > max) {
        const nx = st.ox / d, ny = st.oy / d;
        st.ox = nx * max; st.oy = ny * max;
        const dot = st.vx * nx + st.vy * ny;
        if (dot > 0) { st.vx -= 1.6 * dot * nx; st.vy -= 1.6 * dot * ny; }
      }
      ctx.beginPath(); ctx.arc(E.x, E.y, R, 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.lineWidth = 1.5 * g.s; ctx.strokeStyle = '#222'; ctx.stroke();
      circle(ctx, E.x + st.ox, E.y + st.oy, r, '#111');
      circle(ctx, E.x - R * 0.4, E.y - R * 0.45, R * 0.16, 'rgba(255,255,255,.9)');
    });
  },

  puppy(ctx, g, fx) {
    const t = performance.now() / 1000;
    local(ctx, g, g.top, () => mirrored(ctx, () => {
      ctx.save();
      ctx.translate(-30, 2);
      ctx.rotate(0.15 + Math.sin(t * 3) * 0.06);
      ctx.beginPath();
      ctx.moveTo(8, -12);
      ctx.bezierCurveTo(-25, -30, -50, 5, -42, 48);
      ctx.bezierCurveTo(-38, 64, -20, 64, -16, 46);
      ctx.bezierCurveTo(-12, 25, -4, 5, 12, -4);
      ctx.closePath();
      ctx.fillStyle = '#7a4a24'; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(2, -6);
      ctx.bezierCurveTo(-20, -18, -38, 8, -33, 40);
      ctx.bezierCurveTo(-30, 50, -22, 50, -20, 40);
      ctx.bezierCurveTo(-17, 22, -10, 6, 4, -2);
      ctx.closePath();
      ctx.fillStyle = '#c98b5b'; ctx.fill();
      ctx.restore();
    }));
    // tongue when the mouth opens
    if (g.jaw > 0.2) {
      const L = 16 + 46 * Math.min(1, (g.jaw - 0.2) / 0.5);
      local(ctx, g, g.P(14), () => {
        ctx.beginPath();
        ctx.moveTo(-12, -2); ctx.lineTo(-12, L - 12);
        ctx.arc(0, L - 12, 12, Math.PI, 0, true);
        ctx.lineTo(12, -2); ctx.closePath();
        ctx.fillStyle = '#ff6f91'; ctx.fill();
        ctx.strokeStyle = '#d94673'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, L - 10); ctx.stroke();
      });
    }
    local(ctx, g, g.nose, () => {
      ctx.beginPath(); ctx.ellipse(0, -2, 14, 10, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#1b1b1b'; ctx.fill();
      ctx.beginPath(); ctx.ellipse(-4, -6, 5, 3, -0.3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fill();
    });
  },

  clown(ctx, g) {
    for (const idx of [50, 280]) {
      const c = g.P(idx), R = 13 * g.s;
      const grad = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, R);
      grad.addColorStop(0, 'rgba(255,60,110,.55)'); grad.addColorStop(1, 'rgba(255,60,110,0)');
      circle(ctx, c.x, c.y, R, grad);
    }
    const colors = ['#ff3b3b', '#ffb000', '#3bd16f', '#2f8cff', '#b44bff', '#ff5fd2'];
    const puffs = [[-62, 32, 16], [-66, 10, 17], [-58, -12, 17], [-42, -30, 16], [-20, -38, 15], [0, -42, 15]];
    local(ctx, g, g.top, () => mirrored(ctx, side => {
      puffs.forEach(([x, y, r], k) => circle(ctx, x, y, r, colors[(k + (side > 0 ? 3 : 0)) % colors.length]));
    }));
    local(ctx, g, g.nose, () => {
      const grad = ctx.createRadialGradient(-4, -5, 2, 0, 0, 14);
      grad.addColorStop(0, '#ff7a7a'); grad.addColorStop(1, '#d40000');
      circle(ctx, 0, 0, 14, grad);
      circle(ctx, -5, -6, 4, 'rgba(255,255,255,.75)');
    });
  },

  shades(ctx, g, fx) {
    const u = 4.8, width = 21 * u;
    const p = Math.min(1, (performance.now() - fx.since) / 900);
    const ease = 1 - Math.pow(1 - p, 3);
    local(ctx, g, g.mid(g.eyeA, g.eyeB), () => {
      const y0 = -2 * u - (1 - ease) * 260;
      SHADES.forEach((row, r) => [...row].forEach((c, k) => {
        if (c === '.') return;
        ctx.fillStyle = c === 'w' ? '#fff' : '#000';
        ctx.fillRect(-width / 2 + k * u, y0 + r * u, u + 0.4, u + 0.4);
      }));
    });
  },

  fancy(ctx, g) {
    // top hat
    local(ctx, g, g.top, () => {
      ctx.fillStyle = '#141414';
      ctx.beginPath();
      ctx.moveTo(-34, -8); ctx.lineTo(-38, -86); ctx.lineTo(38, -86); ctx.lineTo(34, -8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#b3001b'; ctx.fillRect(-35, -26, 70, 12);
      ctx.beginPath(); ctx.ellipse(0, -6, 64, 11, 0, 0, Math.PI * 2); ctx.fillStyle = '#1d1d1d'; ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, -86, 38, 6, 0, 0, Math.PI * 2); ctx.fillStyle = '#2a2a2a'; ctx.fill();
    });
    // handlebar mustache
    local(ctx, g, g.mid(g.P(2), g.P(0)), () => mirrored(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.bezierCurveTo(-10, -10, -26, -7, -33, 2);
      ctx.bezierCurveTo(-39, 9, -48, 5, -46, -7);
      ctx.bezierCurveTo(-44, 5, -37, 15, -26, 11);
      ctx.bezierCurveTo(-16, 8, -8, 9, 0, 6);
      ctx.closePath();
      ctx.fillStyle = '#2b1a0e'; ctx.fill();
    }));
    // monocle
    local(ctx, g, g.eyeB, () => {
      circle(ctx, 0, 0, 17, 'rgba(210,235,255,.25)');
      ctx.lineWidth = 3.5; ctx.strokeStyle = '#d4af37';
      ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1.5; ctx.setLineDash([3, 2]);
      ctx.beginPath(); ctx.moveTo(12, 12); ctx.quadraticCurveTo(30, 50, 14, 90); ctx.stroke();
    });
  },

  party(ctx, g, fx) {
    local(ctx, g, g.top, () => {
      ctx.translate(18, -4); ctx.rotate(0.28);
      ctx.save();
      ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(0, -80); ctx.lineTo(26, 0);
      ctx.quadraticCurveTo(0, 8, -26, 0); ctx.closePath(); ctx.clip();
      ctx.fillStyle = '#ff4f81'; ctx.fillRect(-30, -85, 60, 95);
      ctx.fillStyle = '#ffd23f';
      for (let y = -78; y < 10; y += 18) ctx.fillRect(-30, y, 60, 7);
      for (let k = 0; k < 6; k++) circle(ctx, -14 + (k % 3) * 14, -12 - k * 11, 2.5, '#3bceac');
      ctx.restore();
      circle(ctx, 0, -80, 9, '#5e60ce');
      circle(ctx, -2, -83, 3, 'rgba(255,255,255,.7)');
    });
    if (g.jaw > 0.3) spawnConfetti(fx, g, g.mid(g.P(13), g.P(14)), 4);
  },

  alien(ctx, g) {
    tintFace(ctx, g, '#7dff6a');
    const t = performance.now() / 1000;
    [[g.eyeA, 0.45], [g.eyeB, -0.45]].forEach(([E, tilt]) => local(ctx, g, E, () => {
      ctx.beginPath(); ctx.ellipse(0, 0, 18, 11, tilt, 0, Math.PI * 2);
      ctx.fillStyle = '#0b0b0b'; ctx.fill();
      ctx.beginPath(); ctx.ellipse(-5, -4, 5, 3, tilt, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fill();
    }));
    local(ctx, g, g.top, () => mirrored(ctx, side => {
      const tipX = -30 + Math.sin(t * 4 + side) * 5, tipY = -58;
      ctx.strokeStyle = '#3b8f2e'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-14, 0); ctx.quadraticCurveTo(-18, -30, tipX, tipY); ctx.stroke();
      ctx.shadowColor = '#b6ff6a'; ctx.shadowBlur = 12;
      circle(ctx, tipX, tipY, 8, '#9dff6a');
      ctx.shadowBlur = 0;
    }));
  },

  devil(ctx, g) {
    tintFace(ctx, g, '#ff9a9a');
    local(ctx, g, g.top, () => mirrored(ctx, () => {
      const grad = ctx.createLinearGradient(-30, 6, -46, -50);
      grad.addColorStop(0, '#7a0000'); grad.addColorStop(1, '#ff2a2a');
      ctx.beginPath();
      ctx.moveTo(-42, 8);
      ctx.quadraticCurveTo(-60, -18, -48, -50);
      ctx.quadraticCurveTo(-38, -22, -18, 0);
      ctx.closePath();
      ctx.fillStyle = grad; ctx.fill();
      ctx.strokeStyle = '#3a0000'; ctx.lineWidth = 1.5; ctx.stroke();
    }));
    local(ctx, g, g.chin, () => {
      ctx.beginPath(); ctx.moveTo(-9, -8); ctx.lineTo(0, 18); ctx.lineTo(9, -8); ctx.closePath();
      ctx.fillStyle = '#1a0a0a'; ctx.fill();
    });
  },
};
