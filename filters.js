// Face filters: tracks faces with MediaPipe and draws goofy stuff on a canvas.
// The canvas becomes the video track we send to everyone in the call.

const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = new URL('models/face_landmarker.task', location.href).href;

export const FILTERS = [
  { id: 'none',    emoji: '🚫', label: 'No filter' },
  { id: 'googly',  emoji: '👀', label: 'Googly eyes (try blinking!)' },
  { id: 'puppy',   emoji: '🐶', label: 'Puppy (open your mouth!)' },
  { id: 'cat',     emoji: '🐱', label: 'Kitty' },
  { id: 'bunny',   emoji: '🐰', label: 'Bunny' },
  { id: 'santa',   emoji: '🎅', label: 'Santa (ho ho ho!)' },
  { id: 'ogre',    emoji: '🧌', label: 'Swamp ogre' },
  { id: 'unicorn', emoji: '🦄', label: 'Unicorn (open your mouth!)' },
  { id: 'hearts',  emoji: '😍', label: 'Heart eyes' },
  { id: 'clown',   emoji: '🤡', label: 'Clown' },
  { id: 'shades',  emoji: '😎', label: 'Deal with it' },
  { id: 'royal',   emoji: '👑', label: 'Royalty' },
  { id: 'pirate',  emoji: '🏴‍☠️', label: 'Pirate' },
  { id: 'fancy',   emoji: '🎩', label: 'Fancy' },
  { id: 'party',   emoji: '🥳', label: 'Party (open your mouth!)' },
  { id: 'alien',   emoji: '👽', label: 'Alien' },
  { id: 'devil',   emoji: '😈', label: 'Devil (open your mouth!)' },
];

// MediaPipe face-mesh landmark indices
const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
  152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const JAW = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454];
const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const BROWS = [70, 63, 105, 66, 107, 9, 336, 296, 334, 293, 300];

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
  const smoothed = [];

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
      const faces = smooth(smoothed, res?.faceLandmarks || []);
      faces.forEach((lm, i) => {
        const g = geometry(lm, W, H, res.faceBlendshapes?.[i]?.categories);
        ctx.save();
        // soft drop shadow so props look like they sit on the face
        ctx.shadowColor = 'rgba(0,0,0,.3)';
        ctx.shadowBlur = 8 * g.s;
        ctx.shadowOffsetY = 3 * g.s;
        try { DRAW[fx.filter]?.(ctx, g, fx, i); } finally { ctx.restore(); }
      });
    }
    drawParticles(ctx, fx);
  };

  const stop = ticker(30, render);
  return {
    track,
    setFilter(id) {
      fx.filter = id; fx.since = performance.now(); fx.eyes.clear(); fx.particles = []; res = null; smoothed.length = 0;
    },
    stop() { stop(); track.stop(); },
  };
}

// Blend each new detection into the previous one: steady when still, snappy when moving.
function smooth(store, faces) {
  store.length = Math.min(store.length, faces.length);
  return faces.map((lm, i) => {
    let s = store[i];
    if (!s || s.length !== lm.length) {
      s = store[i] = lm.map(p => ({ x: p.x, y: p.y }));
      return s;
    }
    const move = Math.hypot(lm[4].x - s[4].x, lm[4].y - s[4].y);
    const a = Math.min(1, 0.3 + move * 30);
    for (let j = 0; j < lm.length; j++) {
      s[j].x += (lm[j].x - s[j].x) * a;
      s[j].y += (lm[j].y - s[j].y) * a;
    }
    return s;
  });
}

// ---------- geometry ----------

function geometry(lm, W, H, shapes) {
  const P = i => ({ x: lm[i].x * W, y: lm[i].y * H });
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const eyeA = mid(P(33), P(133));   // eye on the left of the image
  const eyeB = mid(P(263), P(362));  // eye on the right of the image
  const angle = Math.atan2(eyeB.y - eyeA.y, eyeB.x - eyeA.x);
  const l = P(234), r = P(454), top = P(10), chin = P(152);
  // Face width, kept steady when the head turns sideways.
  const w = Math.max(Math.hypot(r.x - l.x, r.y - l.y), Math.hypot(chin.x - top.x, chin.y - top.y) * 0.72);
  const score = name => shapes?.find(c => c.categoryName === name)?.score ?? 0;
  return {
    P, mid, eyeA, eyeB, angle, w, s: w / 100, top, chin, W, H,
    nose: P(4), mouth: mid(P(13), P(14)),
    down: { x: -Math.sin(angle), y: Math.cos(angle) },
    jaw: score('jawOpen'),
    blinkA: score('eyeBlinkRight'),   // MediaPipe names eyes from the person's own point of view
    blinkB: score('eyeBlinkLeft'),
  };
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

function ellipse(ctx, x, y, rx, ry, rot, fill) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
}

function heartPath(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.25, y + r * 0.1, x - r * 0.9, y - r * 0.95, x, y - r * 0.35);
  ctx.bezierCurveTo(x + r * 0.9, y - r * 0.95, x + r * 1.25, y + r * 0.1, x, y + r * 0.9);
  ctx.closePath();
}

function sparklePath(ctx, x, y, r) {
  ctx.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, rr = k % 2 ? r * 0.28 : r;
    ctx.lineTo(x + Math.sin(a) * rr, y - Math.cos(a) * rr);
  }
  ctx.closePath();
}

function smoothPath(ctx, pts, close) {
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let k = 1; k < pts.length - 1; k++) {
    const m = { x: (pts[k].x + pts[k + 1].x) / 2, y: (pts[k].y + pts[k + 1].y) / 2 };
    ctx.quadraticCurveTo(pts[k].x, pts[k].y, m.x, m.y);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  if (close) ctx.closePath();
}

function tintFace(ctx, g, color) {
  ctx.save();
  ctx.shadowColor = 'transparent';
  ctx.beginPath();
  FACE_OVAL.forEach((i, k) => { const p = g.P(i); k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
  ctx.closePath();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function blush(ctx, g, alpha = 0.5, points = [g.P(50), g.P(280)]) {
  for (const c of points) {
    const R = 13 * g.s;
    const grad = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, R);
    grad.addColorStop(0, `rgba(255,60,110,${alpha})`); grad.addColorStop(1, 'rgba(255,60,110,0)');
    circle(ctx, c.x, c.y, R, grad);
  }
}

// ---------- particles (confetti, snow, fire, hearts, sparkles) ----------

const CONFETTI = ['#ff4f81', '#ffd23f', '#3bceac', '#5e60ce', '#ff8c42', '#ffffff'];

function spawn(fx, p) {
  fx.particles.push({ vx: 0, vy: 0, gravity: 0.35, drag: 0.98, rot: 0, vr: 0, phase: Math.random() * 6, ...p, max: p.life });
  if (fx.particles.length > 500) fx.particles.splice(0, fx.particles.length - 500);
}

function drawParticles(ctx, fx) {
  if (!fx.particles.length) return;
  const t = performance.now() / 1000;
  for (const p of fx.particles) {
    p.vy += p.gravity; p.vx *= p.drag; p.vy *= p.drag;
    p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life--;
    const k = p.life / p.max;
    ctx.save();
    ctx.translate(p.x, p.y);
    switch (p.kind) {
      case 'snow':
        ctx.translate(Math.sin(t * 1.5 + p.phase) * p.size, 0);
        ctx.globalAlpha = 0.9 * Math.min(1, p.life / 30);
        circle(ctx, 0, 0, p.size, '#fff');
        break;
      case 'fire': {
        ctx.globalCompositeOperation = 'lighter';
        const r = p.size * (0.4 + k * 0.8);
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        grad.addColorStop(0, `hsla(${30 + 30 * k},100%,${55 + 20 * k}%,${0.9 * k})`);
        grad.addColorStop(1, 'hsla(0,100%,50%,0)');
        circle(ctx, 0, 0, r, grad);
        break;
      }
      case 'heart':
        ctx.globalAlpha = Math.min(1, p.life / 20);
        ctx.rotate(Math.sin(t * 3 + p.phase) * 0.25);
        heartPath(ctx, 0, 0, p.size); ctx.fillStyle = p.color; ctx.fill();
        break;
      case 'sparkle':
        ctx.globalAlpha = Math.sin(Math.PI * k);
        sparklePath(ctx, 0, 0, p.size * (0.6 + 0.4 * Math.sin(Math.PI * k)));
        ctx.fillStyle = p.color; ctx.fill();
        break;
      default:   // confetti
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.min(1, p.life / 20);
        ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    }
    ctx.restore();
  }
  fx.particles = fx.particles.filter(p => p.life > 0);
}

function sparkleAround(fx, g, color, chance = 0.25) {
  if (Math.random() > chance) return;
  const a = Math.random() * Math.PI * 2, d = (55 + Math.random() * 25) * g.s;
  const c = g.mid(g.top, g.nose);
  spawn(fx, { kind: 'sparkle', x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d * 1.1, gravity: 0, life: 30, size: (5 + Math.random() * 5) * g.s, color });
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
    [[g.eyeA, g.blinkA], [g.eyeB, g.blinkB]].forEach(([E, blink], k) => {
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
      ctx.save();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 1.5 * g.s; ctx.strokeStyle = '#222'; ctx.stroke();
      circle(ctx, E.x + st.ox, E.y + st.oy, r, '#111');
      circle(ctx, E.x - R * 0.4, E.y - R * 0.45, R * 0.16, 'rgba(255,255,255,.9)');
      // eyelid when you blink
      const lid = Math.min(1, Math.max(0, (blink - 0.3) / 0.35));
      if (lid > 0) {
        ctx.beginPath(); ctx.arc(E.x, E.y, R - 0.5 * g.s, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = '#e9b48f';
        ctx.fillRect(E.x - R, E.y - R, 2 * R, 2 * R * lid);
        ctx.fillStyle = '#5b3a29';
        ctx.fillRect(E.x - R, E.y - R + 2 * R * lid - 1.5 * g.s, 2 * R, 2 * g.s);
      }
      ctx.restore();
    });
  },

  puppy(ctx, g) {
    const t = performance.now() / 1000;
    local(ctx, g, g.top, () => mirrored(ctx, side => {
      ctx.save();
      ctx.translate(-30, 2);
      ctx.rotate(0.15 + Math.sin(t * 3 + side) * 0.06);
      ctx.beginPath();
      ctx.moveTo(8, -12);
      ctx.bezierCurveTo(-25, -30, -50, 5, -42, 48);
      ctx.bezierCurveTo(-38, 64, -20, 64, -16, 46);
      ctx.bezierCurveTo(-12, 25, -4, 5, 12, -4);
      ctx.closePath();
      ctx.fillStyle = '#7a4a24'; ctx.fill();
      ctx.shadowColor = 'transparent';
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
        const grad = ctx.createLinearGradient(0, 0, 0, L);
        grad.addColorStop(0, '#e84d7a'); grad.addColorStop(1, '#ff8fab');
        ctx.fillStyle = grad; ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = '#c93a63'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, L - 10); ctx.stroke();
      });
    }
    local(ctx, g, g.nose, () => {
      ellipse(ctx, 0, -2, 14, 10, 0, '#1b1b1b');
      ctx.shadowColor = 'transparent';
      ellipse(ctx, -4, -6, 5, 3, -0.3, 'rgba(255,255,255,.55)');
      // freckle dots on the muzzle
      mirrored(ctx, () => { for (const [x, y] of [[-14, 12], [-20, 9], [-17, 17]]) circle(ctx, x, y, 1.6, 'rgba(60,30,10,.7)'); });
    });
  },

  cat(ctx, g) {
    const t = performance.now() / 1000;
    local(ctx, g, g.top, () => mirrored(ctx, side => {
      ctx.save();
      ctx.translate(-34, 4);
      ctx.rotate(Math.max(0, Math.sin(t * 2.2 + side * 2)) * 0.12 - 0.05);   // little ear twitch
      ctx.beginPath(); ctx.moveTo(-20, 6); ctx.lineTo(-10, -46); ctx.lineTo(20, -10); ctx.closePath();
      ctx.fillStyle = '#6b6b6b'; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(-8, -32); ctx.lineTo(10, -10); ctx.closePath();
      ctx.fillStyle = '#ffb3c6'; ctx.fill();
      ctx.restore();
    }));
    local(ctx, g, g.nose, () => {
      ctx.beginPath(); ctx.moveTo(-8, -6); ctx.quadraticCurveTo(0, -9, 8, -6); ctx.lineTo(0, 4); ctx.closePath();
      ctx.fillStyle = '#ff8fab'; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      mirrored(ctx, () => {
        for (const [y0, y1] of [[4, -4], [8, 8], [12, 20]]) {
          ctx.beginPath(); ctx.moveTo(-16, y0); ctx.quadraticCurveTo(-38, y0 + (y1 - y0) * 0.4 - 2, -60, y1); ctx.stroke();
        }
        for (const [x, y] of [[-12, 8], [-16, 12], [-11, 14]]) circle(ctx, x, y, 1.4, 'rgba(40,40,40,.8)');
      });
    });
    blush(ctx, g, 0.3);
  },

  bunny(ctx, g) {
    const t = performance.now() / 1000;
    local(ctx, g, g.top, () => mirrored(ctx, side => {
      ctx.save();
      ctx.translate(-18, 2);
      ctx.rotate(-0.22 + Math.sin(t * 2.5 + side) * 0.07);
      ellipse(ctx, 0, -44, 13, 46, 0, '#f7f7f7');
      ctx.shadowColor = 'transparent';
      ellipse(ctx, 0, -42, 7, 36, 0, '#ffb3c6');
      ctx.restore();
    }));
    local(ctx, g, g.nose, () => {
      ellipse(ctx, 0, -2, 7, 5, 0, '#ff8fab');
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(90,50,50,.6)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, 3); ctx.lineTo(0, 8); ctx.stroke();
    });
    // buck teeth
    local(ctx, g, g.P(13), () => {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#bdbdbd'; ctx.lineWidth = 1;
      for (const x of [-7.5, 0.5]) {
        ctx.beginPath(); ctx.roundRect(x, -1, 7, 13, [0, 0, 3, 3]); ctx.fill(); ctx.stroke();
      }
    });
    blush(ctx, g, 0.35);
  },

  santa(ctx, g, fx, face) {
    // falling snow
    if (face === 0) {
      for (let k = 0; k < 2; k++) {
        if (Math.random() < 0.7) spawn(fx, {
          kind: 'snow', x: Math.random() * g.W, y: -10, vx: 0, vy: 1 + Math.random() * 1.5,
          gravity: 0, drag: 1, size: (1.5 + Math.random() * 2.5) * g.W / 640, life: Math.ceil(g.H / 1.6) + 40,
        });
      }
    }
    // beard: around the jaw, puffed out, with a hole for the mouth
    const C = g.mid(g.P(234), g.P(454));
    const jaw = JAW.map((idx, k) => {
      const p = g.P(idx), wgt = Math.sin(Math.PI * k / (JAW.length - 1));
      return {
        x: p.x + (p.x - C.x) * 0.12 + g.down.x * wgt * 30 * g.s,
        y: p.y + (p.y - C.y) * 0.12 + g.down.y * wgt * 30 * g.s,
      };
    });
    const under = { x: g.P(2).x + g.down.x * 3 * g.s, y: g.P(2).y + g.down.y * 3 * g.s };
    ctx.beginPath();
    smoothPath(ctx, [...jaw, g.P(280), under, g.P(50), jaw[0]], true);
    LIPS.forEach((i, k) => { const p = g.P(i); k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
    ctx.closePath();
    const grad = ctx.createRadialGradient(g.chin.x, g.chin.y, 0, g.chin.x, g.chin.y, 70 * g.s);
    grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#e4e4e4');
    ctx.fillStyle = grad;
    ctx.fill('evenodd');
    ctx.shadowColor = 'transparent';
    jaw.forEach((p, k) => {
      const wgt = Math.sin(Math.PI * k / (JAW.length - 1));
      circle(ctx, p.x, p.y, (6 + 7 * wgt) * g.s, k % 2 ? '#f4f4f4' : '#ffffff');
    });
    // mustache
    local(ctx, g, g.mid(g.P(2), g.P(0)), () => mirrored(ctx, () => {
      ellipse(ctx, -11, 2, 13, 7, -0.2, '#fafafa');
      ellipse(ctx, -24, 6, 10, 6, -0.6, '#f2f2f2');
    }));
    blush(ctx, g, 0.55, [g.mid(g.P(50), g.eyeA), g.mid(g.P(280), g.eyeB)]);
    // hat
    const t = performance.now() / 1000;
    local(ctx, g, g.top, () => {
      ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = 8;
      const sway = Math.sin(t * 2) * 4;
      ctx.beginPath();
      ctx.moveTo(-54, -2);
      ctx.bezierCurveTo(-44, -72, 26, -98, 68 + sway, -38);
      ctx.quadraticCurveTo(40, -58, 54, -2);
      ctx.closePath();
      const red = ctx.createLinearGradient(-50, -80, 50, 0);
      red.addColorStop(0, '#e53935'); red.addColorStop(1, '#b71c1c');
      ctx.fillStyle = red; ctx.fill();
      ctx.beginPath(); ctx.roundRect(-64, -16, 128, 24, 12); ctx.fillStyle = '#fafafa'; ctx.fill();
      ctx.shadowColor = 'transparent';
      for (let x = -58; x <= 58; x += 12) circle(ctx, x, -4 + (x % 24 ? 3 : -3), 7, '#ffffff');
      circle(ctx, 68 + sway, -38, 13, '#ffffff');
      circle(ctx, 64 + sway, -42, 5, '#f0f0f0');
    });
  },

  ogre(ctx, g) {
    tintFace(ctx, g, '#a5d65a');
    // pointy ears
    local(ctx, g, g.top, () => mirrored(ctx, () => {
      ctx.beginPath(); ctx.moveTo(-46, 26); ctx.quadraticCurveTo(-70, 8, -80, 2); ctx.quadraticCurveTo(-70, 32, -46, 52); ctx.closePath();
      ctx.fillStyle = '#86b84a'; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#5b8a2a'; ctx.lineWidth = 2; ctx.stroke();
    }));
    ctx.save();
    ctx.shadowColor = 'transparent';
    // big bushy unibrow
    ctx.beginPath();
    BROWS.forEach((i, k) => { const p = g.P(i); k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
    ctx.strokeStyle = '#3b2a14'; ctx.lineWidth = 8 * g.s; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = '#5a4120'; ctx.lineWidth = 3 * g.s; ctx.stroke();
    ctx.restore();
    // warts
    local(ctx, g, g.nose, () => { circle(ctx, 9, -7, 2.8, '#6d8b2f'); circle(ctx, 8.2, -7.8, 1, 'rgba(255,255,255,.4)'); });
    local(ctx, g, g.P(205), () => circle(ctx, 0, 0, 3.2, '#6d8b2f'));
    // tusks poking up from the lower lip
    local(ctx, g, g.P(14), () => mirrored(ctx, () => {
      ctx.beginPath(); ctx.moveTo(-17, 3); ctx.quadraticCurveTo(-21, -10, -14, -21); ctx.quadraticCurveTo(-11, -8, -9, 3); ctx.closePath();
      ctx.fillStyle = '#fff6d8'; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#c2a96e'; ctx.lineWidth = 1.2; ctx.stroke();
    }));
  },

  unicorn(ctx, g, fx) {
    const t = performance.now() / 1000;
    // rainbow pouring out of your mouth
    if (g.jaw > 0.22) {
      const a = Math.min(1, (g.jaw - 0.22) * 5);
      local(ctx, g, g.mouth, () => {
        ctx.shadowColor = 'transparent';
        ctx.globalAlpha = a;
        ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#007aff', '#af52de'].forEach((c, k) => {
          const x0 = (k - 2.5) * 5;
          ctx.beginPath(); ctx.moveTo(x0, 0);
          ctx.bezierCurveTo(x0 * 1.4 + Math.sin(t * 6) * 8, 60, x0 * 2.2 - Math.sin(t * 6 + 1) * 14, 150, x0 * 3 + Math.sin(t * 4) * 20, 700);
          ctx.strokeStyle = c; ctx.lineWidth = 6.5; ctx.stroke();
        });
      });
    }
    local(ctx, g, g.top, () => {
      ctx.translate(0, 4);
      ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(0, -78); ctx.lineTo(11, 0); ctx.quadraticCurveTo(0, 5, -11, 0); ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, 0, -78);
      grad.addColorStop(0, '#fff3b0'); grad.addColorStop(1, '#f7b7ff');
      ctx.fillStyle = grad; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(190,110,210,.65)'; ctx.lineWidth = 2;
      for (let k = 1; k <= 5; k++) {
        const y = -k * 13, w = 11 * (1 + y / 78);
        ctx.beginPath(); ctx.moveTo(-w, y + 4); ctx.lineTo(w, y - 4); ctx.stroke();
      }
      // flowers at the base
      for (const [x, c] of [[-22, '#ff8fab'], [20, '#9fd3ff'], [-36, '#ffe066'], [34, '#c3a6ff']]) {
        for (let p = 0; p < 5; p++) circle(ctx, x + Math.cos(p * 1.256) * 5, 2 + Math.sin(p * 1.256) * 5, 4, c);
        circle(ctx, x, 2, 3, '#fff');
      }
    });
    sparkleAround(fx, g, '#fff6a8', 0.2);
  },

  hearts(ctx, g, fx, face) {
    const t = performance.now() / 1000;
    for (const E of [g.eyeA, g.eyeB]) local(ctx, g, E, () => {
      const r = 20 * (1 + 0.12 * Math.sin(t * 9));
      heartPath(ctx, 0, -2, r);
      const grad = ctx.createLinearGradient(0, -r, 0, r);
      grad.addColorStop(0, '#ff5c8a'); grad.addColorStop(1, '#e0004d');
      ctx.fillStyle = grad; ctx.fill();
      ctx.shadowColor = 'transparent';
      ellipse(ctx, -r * 0.4, -r * 0.45, r * 0.18, r * 0.11, -0.6, 'rgba(255,255,255,.75)');
    });
    blush(ctx, g, 0.45);
    if (face === 0 && fx.frame % 5 === 0) {
      const c = g.mid(g.top, g.nose);
      spawn(fx, {
        kind: 'heart', x: c.x + (Math.random() - 0.5) * 130 * g.s, y: c.y + (Math.random() - 0.3) * 40 * g.s,
        vx: (Math.random() - 0.5) * g.s, vy: -(1.5 + Math.random()) * g.s, gravity: 0, drag: 1,
        size: (5 + Math.random() * 7) * g.s, life: 60, color: ['#ff4f81', '#ff8fab', '#e0004d'][(Math.random() * 3) | 0],
      });
    }
  },

  clown(ctx, g) {
    blush(ctx, g, 0.55);
    const colors = ['#ff3b3b', '#ffb000', '#3bd16f', '#2f8cff', '#b44bff', '#ff5fd2'];
    const puffs = [[-62, 32, 16], [-66, 10, 17], [-58, -12, 17], [-42, -30, 16], [-20, -38, 15], [0, -42, 15]];
    local(ctx, g, g.top, () => mirrored(ctx, side => {
      puffs.forEach(([x, y, r], k) => {
        const c = colors[(k + (side > 0 ? 3 : 0)) % colors.length];
        const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
        grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.25, c); grad.addColorStop(1, c);
        circle(ctx, x, y, r, grad);
      });
    }));
    local(ctx, g, g.nose, () => {
      const grad = ctx.createRadialGradient(-4, -5, 2, 0, 0, 14);
      grad.addColorStop(0, '#ff7a7a'); grad.addColorStop(1, '#d40000');
      circle(ctx, 0, 0, 14, grad);
      ctx.shadowColor = 'transparent';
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

  royal(ctx, g, fx) {
    local(ctx, g, g.top, () => {
      ctx.translate(0, -2);
      const gold = ctx.createLinearGradient(0, -52, 0, 0);
      gold.addColorStop(0, '#fff1a8'); gold.addColorStop(0.5, '#f4c430'); gold.addColorStop(1, '#c8961e');
      ctx.beginPath();
      ctx.moveTo(-40, 0); ctx.lineTo(-42, -44); ctx.lineTo(-21, -22); ctx.lineTo(0, -54);
      ctx.lineTo(21, -22); ctx.lineTo(42, -44); ctx.lineTo(40, 0); ctx.closePath();
      ctx.fillStyle = gold; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.beginPath(); ctx.roundRect(-42, -14, 84, 14, 3); ctx.fillStyle = '#d9a823'; ctx.fill();
      for (const [x, c] of [[-24, '#e53935'], [0, '#1e88e5'], [24, '#43a047']]) {
        circle(ctx, x, -7, 5, c); circle(ctx, x - 1.5, -8.5, 1.6, 'rgba(255,255,255,.7)');
      }
      for (const [x, y] of [[-42, -44], [0, -54], [42, -44]]) circle(ctx, x, y, 4.5, '#fff8dc');
    });
    sparkleAround(fx, g, '#fff1a8', 0.3);
  },

  pirate(ctx, g) {
    local(ctx, g, g.top, () => {
      ctx.translate(0, -2);
      ctx.beginPath();
      ctx.moveTo(-74, 2);
      ctx.quadraticCurveTo(-66, -34, -32, -54);
      ctx.quadraticCurveTo(0, -74, 32, -54);
      ctx.quadraticCurveTo(66, -34, 74, 2);
      ctx.quadraticCurveTo(0, -20, -74, 2);
      ctx.closePath();
      ctx.fillStyle = '#1c1c1c'; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-72, 0); ctx.quadraticCurveTo(0, -20, 72, 0); ctx.stroke();
      // skull and crossbones
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-12, -22); ctx.lineTo(12, -36); ctx.moveTo(12, -22); ctx.lineTo(-12, -36); ctx.stroke();
      circle(ctx, 0, -40, 9, '#fff');
      ctx.beginPath(); ctx.roundRect(-5, -34, 10, 7, 2); ctx.fill();
      circle(ctx, -3.5, -41, 2.4, '#1c1c1c'); circle(ctx, 3.5, -41, 2.4, '#1c1c1c');
    });
    // eye patch with its strap
    local(ctx, g, g.eyeA, () => {
      ctx.strokeStyle = '#111'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-13, -5); ctx.lineTo(-42, -18); ctx.moveTo(12, -9); ctx.lineTo(62, -48); ctx.stroke();
      ellipse(ctx, 0, 0, 16, 13, 0, '#141414');
      ctx.shadowColor = 'transparent';
      ellipse(ctx, -5, -5, 4, 2.4, -0.5, 'rgba(255,255,255,.18)');
    });
    // stubble
    local(ctx, g, g.chin, () => {
      ctx.shadowColor = 'transparent';
      for (let k = 0; k < 40; k++) {
        const a = (k * 2.39996) % (Math.PI * 2), d = 6 + (k * 7.3) % 24;
        circle(ctx, Math.cos(a) * d * 1.4, -12 + Math.sin(a) * d * 0.5, 0.9, 'rgba(40,30,20,.55)');
      }
    });
  },

  fancy(ctx, g) {
    // top hat
    local(ctx, g, g.top, () => {
      ctx.fillStyle = '#141414';
      ctx.beginPath();
      ctx.moveTo(-34, -8); ctx.lineTo(-38, -86); ctx.lineTo(38, -86); ctx.lineTo(34, -8); ctx.closePath(); ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#b3001b'; ctx.fillRect(-35, -26, 70, 12);
      ellipse(ctx, 0, -6, 64, 11, 0, '#1d1d1d');
      ellipse(ctx, 0, -86, 38, 6, 0, '#2a2a2a');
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
      ctx.shadowColor = 'transparent';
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
      ctx.quadraticCurveTo(0, 8, -26, 0); ctx.closePath();
      ctx.fillStyle = '#ff4f81'; ctx.fill();
      ctx.clip();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#ffd23f';
      for (let y = -78; y < 10; y += 18) ctx.fillRect(-30, y, 60, 7);
      for (let k = 0; k < 6; k++) circle(ctx, -14 + (k % 3) * 14, -12 - k * 11, 2.5, '#3bceac');
      ctx.restore();
      circle(ctx, 0, -80, 9, '#5e60ce');
      circle(ctx, -2, -83, 3, 'rgba(255,255,255,.7)');
    });
    if (g.jaw > 0.3) {
      for (let k = 0; k < 4; k++) spawn(fx, {
        x: g.mouth.x, y: g.mouth.y, vx: (Math.random() - 0.5) * 9 * g.s, vy: -(2 + Math.random() * 6) * g.s,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, size: (3 + Math.random() * 3) * g.s,
        color: CONFETTI[(Math.random() * CONFETTI.length) | 0], life: 70,
      });
    }
  },

  alien(ctx, g) {
    tintFace(ctx, g, '#7dff6a');
    const t = performance.now() / 1000;
    [[g.eyeA, 0.45], [g.eyeB, -0.45]].forEach(([E, tilt]) => local(ctx, g, E, () => {
      ellipse(ctx, 0, 0, 18, 11, tilt, '#0b0b0b');
      ctx.shadowColor = 'transparent';
      ellipse(ctx, -5, -4, 5, 3, tilt, 'rgba(255,255,255,.6)');
    }));
    local(ctx, g, g.top, () => mirrored(ctx, side => {
      const tipX = -30 + Math.sin(t * 4 + side) * 5, tipY = -58;
      ctx.strokeStyle = '#3b8f2e'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-14, 0); ctx.quadraticCurveTo(-18, -30, tipX, tipY); ctx.stroke();
      ctx.shadowColor = '#b6ff6a'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 0;
      circle(ctx, tipX, tipY, 8, '#9dff6a');
    }));
  },

  devil(ctx, g, fx) {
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
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#3a0000'; ctx.lineWidth = 1.5; ctx.stroke();
    }));
    local(ctx, g, g.chin, () => {
      ctx.beginPath(); ctx.moveTo(-9, -8); ctx.lineTo(0, 18); ctx.lineTo(9, -8); ctx.closePath();
      ctx.fillStyle = '#1a0a0a'; ctx.fill();
    });
    // breathe fire!
    if (g.jaw > 0.3) {
      for (let k = 0; k < 5; k++) {
        const speed = (5 + Math.random() * 5) * g.s, spread = (Math.random() - 0.5) * 4 * g.s;
        spawn(fx, {
          kind: 'fire', x: g.mouth.x, y: g.mouth.y,
          vx: g.down.x * speed - g.down.y * spread, vy: g.down.y * speed + g.down.x * spread,
          gravity: -0.12, drag: 0.95, size: (10 + Math.random() * 9) * g.s, life: 26,
        });
      }
    }
  },
};
