import { FILTERS, createFilterPipeline, loadFaceTracker } from './filters.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const ICONS = {
  mic: 'M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z',
  micOff: 'M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.33 3 2.99 3 .22 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z',
  cam: 'M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z',
  camOff: 'M21 6.5l-4 4V7c0-.55-.45-1-1-1H9.82L21 17.18V6.5zM3.27 2L2 3.27 4.73 6H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.21 0 .39-.08.54-.18L19.73 21 21 19.73 3.27 2z',
  face: 'M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z',
  people: 'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z',
  callEnd: 'M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08c-.18-.17-.29-.42-.29-.7 0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z',
  close: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
};
const svg = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

// Public STUN servers let browsers find a direct route to each other.
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };

const S = {
  ws: null, me: null, users: [], room: null,
  peers: new Map(),            // username -> { pc, tile, muted, camOff, hasVideo, chain, stopLevel }
  mic: null, cam: null, pipeline: null, out: new MediaStream(),
  muted: false, camOff: false, filter: 'none',
  audio: null, selfTile: null, mediaReady: false,
};

// ---------- helpers ----------

const send = msg => { if (S.ws?.readyState === 1) S.ws.send(JSON.stringify(msg)); };
const sendState = () => send({ type: 'state', muted: S.muted, camOff: S.camOff });
const hue = name => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

function show(id) {
  for (const s of $$('.screen')) s.classList.toggle('hidden', s.id !== id);
}

function avatar(name, cls = 'avatar-sm') {
  const el = document.createElement('span');
  el.className = cls;
  el.textContent = name[0].toUpperCase();
  el.style.setProperty('--hue', hue(name));
  return el;
}

function toast(text, ms = 3500) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}

// ---------- login ----------

$('#login-form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#username').value.trim();
  $('#login-error').textContent = '';
  S.audio ??= new (window.AudioContext || window.webkitAudioContext)();
  S.audio.resume?.();
  if (S.ws?.readyState === 1) return send({ type: 'login', username: name });

  $('#login-btn').disabled = true;
  const ws = new WebSocket(location.origin.replace(/^http/, 'ws'));
  S.ws = ws;
  let queue = Promise.resolve();   // handle server messages one at a time, in order
  ws.onopen = () => send({ type: 'login', username: name });
  ws.onmessage = e => {
    const msg = JSON.parse(e.data);
    queue = queue.then(() => handle(msg)).catch(err => console.error(err));
  };
  ws.onclose = () => {
    $('#login-btn').disabled = false;
    S.ws = null;
    if (S.me) {
      endCall();
      S.me = null;
      show('login');
      $('#login-error').textContent = 'Lost connection to the server. Enter your name again to reconnect.';
    } else {
      $('#login-error').textContent ||= "Couldn't reach the server.";
    }
  };
});

async function handle(msg) {
  switch (msg.type) {
    case 'login-ok':
      S.me = msg.username;
      $('#login-btn').disabled = false;
      await enterLobby();
      break;
    case 'login-error':
      $('#login-error').textContent = msg.error;
      $('#login-btn').disabled = false;
      break;
    case 'users': S.users = msg.users; renderUsers(); break;
    case 'notice': toast(msg.text); break;
    case 'invite': showInvite(msg); break;
    case 'room-joined': joinedRoom(msg); break;
    case 'peer-joined': addPeer(msg.name, false, msg); toast(`${msg.name} joined the call`); break;
    case 'peer-left': removePeer(msg.name); toast(`${msg.name} left the call`); break;
    case 'signal': onSignal(msg.from, msg.data); break;
    case 'peer-state': {
      const p = S.peers.get(msg.name);
      if (p) { p.muted = msg.muted; p.camOff = msg.camOff; paintPeer(p); renderPanel(); }
      break;
    }
  }
}

// ---------- camera, mic, filters ----------

async function enterLobby() {
  $('#me-name').textContent = S.me;
  $('#me-avatar').replaceWith(Object.assign(avatar(S.me), { id: 'me-avatar' }));
  show('lobby');
  if (!S.mediaReady) {
    await startMedia();
    S.selfTile = makeTile(S.me, true);
    S.selfTile.video.srcObject = S.out;
    if (S.mic) watchLevel(new MediaStream([S.mic]), S.selfTile.el);
    S.mediaReady = true;
  } else {
    S.selfTile.el.querySelector('.nm').textContent = `${S.me} (You)`;
  }
  $('#preview-slot').append(S.selfTile.el);
  renderFx(); updateControls(); renderUsers(); sendState();
}

async function startMedia() {
  if (!navigator.mediaDevices?.getUserMedia) {
    toast('Your browser blocked the camera and mic. Open this site over https:// (or on localhost).', 7000);
  } else {
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        toast('No camera available, so you\'re joining with audio only.', 5000);
      } catch {
        toast("Couldn't use your mic or camera. Allow them in your browser and reload.", 7000);
      }
    }
    S.mic = stream?.getAudioTracks()[0] || null;
    S.cam = stream?.getVideoTracks()[0] || null;
  }
  if (S.cam) S.pipeline = createFilterPipeline(S.cam);
  S.out = new MediaStream([S.mic, S.pipeline?.track].filter(Boolean));
  S.muted = !S.mic;
  S.camOff = !S.cam;
}

function toggleMic() {
  if (!S.mic) return;
  S.muted = !S.muted;
  S.mic.enabled = !S.muted;
  updateControls(); sendState(); renderPanel();
}

function toggleCam() {
  if (!S.cam) return;
  S.camOff = !S.camOff;
  S.cam.enabled = !S.camOff;
  S.pipeline.track.enabled = !S.camOff;
  updateControls(); sendState();
}

function renderFx() {
  for (const tray of $$('.fx-tray')) {
    tray.replaceChildren(...FILTERS.map(f => {
      const b = document.createElement('button');
      b.className = 'fx' + (f.id === S.filter ? ' sel' : '');
      b.textContent = f.emoji;
      b.title = f.label;
      b.setAttribute('aria-label', f.label);
      b.setAttribute('aria-pressed', f.id === S.filter);
      b.onclick = () => setFilter(f.id);
      return b;
    }));
  }
}

async function setFilter(id) {
  if (!S.pipeline) return toast('Turn on a camera to use face filters.');
  if (S.camOff && id !== 'none') toast('Your camera is off. Turn it on so people can see your filter.');
  S.filter = id;
  S.pipeline.setFilter(id);
  renderFx(); updateControls();
  if (id === 'none') return;
  const slow = setTimeout(() => toast('Loading the face tracker…'), 400);
  try {
    await loadFaceTracker();
  } catch (err) {
    console.error(err);
    toast("Couldn't load the face tracker. Check your connection and try again.", 5000);
    S.filter = 'none'; S.pipeline.setFilter('none'); renderFx(); updateControls();
  } finally {
    clearTimeout(slow);
  }
}

function updateControls() {
  for (const b of $$('[data-act="mic"]')) {
    b.innerHTML = svg(S.muted ? 'micOff' : 'mic');
    b.classList.toggle('off', S.muted);
    b.title = !S.mic ? 'No microphone' : S.muted ? 'Turn on microphone' : 'Turn off microphone';
    b.disabled = !S.mic;
  }
  for (const b of $$('[data-act="cam"]')) {
    b.innerHTML = svg(S.camOff ? 'camOff' : 'cam');
    b.classList.toggle('off', S.camOff);
    b.title = !S.cam ? 'No camera' : S.camOff ? 'Turn on camera' : 'Turn off camera';
    b.disabled = !S.cam;
  }
  for (const b of $$('.ctl[data-act="fx"]')) {
    b.innerHTML = svg('face');
    b.classList.toggle('active', !$('#fx-pop').classList.contains('hidden') || S.filter !== 'none');
    b.disabled = !S.cam;
  }
  for (const b of $$('.ctl[data-act="people"]')) {
    b.innerHTML = svg('people');
    b.classList.toggle('active', !$('#panel').classList.contains('hidden'));
  }
  for (const b of $$('[data-act="leave"]')) b.innerHTML = svg('callEnd');
  for (const b of $$('[data-act="close-panel"]')) b.innerHTML = svg('close');
  if (S.selfTile) {
    S.selfTile.el.classList.toggle('muted', S.muted);
    S.selfTile.el.classList.toggle('cam-off', S.camOff);
  }
}

function toggleFxPop(force) {
  const open = typeof force === 'boolean' ? force : $('#fx-pop').classList.contains('hidden');
  $('#fx-pop').classList.toggle('hidden', !open);
  updateControls();
}

function togglePanel(force) {
  const open = typeof force === 'boolean' ? force : $('#panel').classList.contains('hidden');
  $('#panel').classList.toggle('hidden', !open);
  if (open) toggleFxPop(false);
  updateControls();
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const actions = {
    mic: toggleMic, cam: toggleCam, fx: () => toggleFxPop(), people: () => togglePanel(),
    'close-panel': () => togglePanel(false), leave: leaveCall,
  };
  actions[b.dataset.act]?.();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { toggleFxPop(false); togglePanel(false); }
});

// ---------- people + invites ----------

for (const form of $$('.invite-form')) {
  form.addEventListener('submit', e => {
    e.preventDefault();
    const input = $('input', form);
    invite(input.value);
    input.value = '';
  });
}

function invite(name) {
  name = name.trim();
  if (!name) return;
  if (name.toLowerCase() === S.me.toLowerCase()) return toast("That's you! Pick someone else.");
  send({ type: 'invite', to: name });
}

function renderUsers() {
  const others = S.users.filter(u => u.name !== S.me);
  for (const list of $$('.user-list')) {
    const inCallPanel = list.dataset.mode === 'invite';
    const rows = others.filter(u => !(inCallPanel && S.peers.has(u.name)));
    list.replaceChildren();
    if (!rows.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = inCallPanel ? 'Nobody else is online right now.' : 'Nobody else is online yet. Send this link to a friend!';
      list.append(li);
    }
    for (const u of rows) {
      const li = document.createElement('li');
      const who = document.createElement('div');
      who.className = 'who';
      const b = document.createElement('b'); b.textContent = u.name;
      const small = document.createElement('small');
      small.textContent = u.inCall ? 'In a call' : 'Available';
      if (u.inCall) small.className = 'busy';
      who.append(b, small);
      const btn = document.createElement('button');
      btn.className = 'btn primary small';
      btn.textContent = inCallPanel ? 'Invite' : 'Call';
      btn.onclick = () => invite(u.name);
      li.append(avatar(u.name), who, btn);
      list.append(li);
    }
  }
  for (const el of $$('.online-count')) el.textContent = others.length;
}

function renderPanel() {
  const list = $('#in-call');
  const rows = [{ name: S.me, muted: S.muted, self: true }, ...S.peers.values()];
  list.replaceChildren(...rows.map(r => {
    const li = document.createElement('li');
    const who = document.createElement('div');
    who.className = 'who';
    const b = document.createElement('b');
    b.textContent = r.self ? `${r.name} (You)` : r.name;
    who.append(b);
    li.append(avatar(r.name), who);
    if (r.muted) li.insertAdjacentHTML('beforeend', svg('micOff'));
    return li;
  }));
  $('#in-call-count').textContent = rows.length;
}

let ringTimer = null;
function updateRing() {
  const ringing = $('#invites').children.length > 0;
  if (ringing && !ringTimer) { boing(); ringTimer = setInterval(boing, 2000); }
  if (!ringing && ringTimer) { clearInterval(ringTimer); ringTimer = null; }
}

function boing() {
  const ctx = S.audio;
  if (!ctx) return;
  const t = ctx.currentTime;
  [[0, 520, 900], [0.25, 620, 1100]].forEach(([d, from, to]) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(from, t + d);
    o.frequency.exponentialRampToValueAtTime(to, t + d + 0.18);
    g.gain.setValueAtTime(0.0001, t + d);
    g.gain.exponentialRampToValueAtTime(0.18, t + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.22);
    o.connect(g).connect(ctx.destination);
    o.start(t + d); o.stop(t + d + 0.25);
  });
}

function showInvite({ from, roomId, count }) {
  const card = document.createElement('div');
  card.className = 'invite';
  const text = document.createElement('div');
  text.className = 'invite-text';
  const strong = document.createElement('strong'); strong.textContent = from;
  const span = document.createElement('span');
  span.textContent = count > 1 ? `wants you to join a call with ${count} people` : 'is calling you';
  text.append(strong, span);
  const btns = document.createElement('div');
  btns.className = 'invite-btns';
  const decline = Object.assign(document.createElement('button'), { className: 'btn small decline', textContent: 'Decline' });
  const accept = Object.assign(document.createElement('button'), { className: 'btn small accept', textContent: 'Join' });
  btns.append(decline, accept);
  card.append(avatar(from), text, btns);

  const done = () => { clearTimeout(timer); card.remove(); updateRing(); };
  const timer = setTimeout(done, 30000);
  accept.onclick = () => { done(); S.audio?.resume?.(); send({ type: 'accept', roomId }); };
  decline.onclick = () => { done(); send({ type: 'decline', from }); };
  $('#invites').append(card);
  updateRing();
}

// ---------- the call ----------

function makeTile(name, self) {
  const el = document.createElement('div');
  el.className = 'tile' + (self ? ' self' : '');
  el.innerHTML = `<video autoplay playsinline></video><div class="avatar"></div><div class="status"></div>
    <div class="label"><span class="mic-off">${svg('micOff')}</span><span class="nm"></span></div>`;
  const video = $('video', el);
  if (self) video.muted = true;
  const av = $('.avatar', el);
  av.textContent = name[0].toUpperCase();
  av.style.setProperty('--hue', hue(name));
  $('.nm', el).textContent = self ? `${name} (You)` : name;
  return { el, video, name };
}

function watchLevel(stream, el) {
  if (!S.audio || !stream.getAudioTracks().length) return () => {};
  const src = S.audio.createMediaStreamSource(stream);
  const an = S.audio.createAnalyser();
  an.fftSize = 512;
  src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  const id = setInterval(() => {
    an.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) { const d = (v - 128) / 128; sum += d * d; }
    el.classList.toggle('speaking', Math.sqrt(sum / buf.length) > 0.04);
  }, 120);
  return () => { clearInterval(id); src.disconnect(); };
}

function joinedRoom({ roomId, peers }) {
  if (S.room && S.room !== roomId) teardownPeers();
  S.room = roomId;
  show('call');
  $('#grid').append(S.selfTile.el);
  for (const p of peers) addPeer(p.name, true, p);   // the newcomer calls everyone already here
  layout(); renderPanel(); renderUsers();
}

function addPeer(name, initiator, meta = {}) {
  if (S.peers.has(name)) return S.peers.get(name);
  const tile = makeTile(name, false);
  tile.el.classList.add('connecting');
  $('.status', tile.el).textContent = 'Connecting…';

  const pc = new RTCPeerConnection(ICE);
  const peer = { name, pc, tile, muted: !!meta.muted, camOff: !!meta.camOff, hasVideo: false, chain: Promise.resolve(), stopLevel: null };
  S.peers.set(name, peer);

  for (const t of S.out.getTracks()) pc.addTrack(t, S.out);
  if (initiator) {
    if (!S.mic) pc.addTransceiver('audio', { direction: 'recvonly' });
    if (!S.pipeline) pc.addTransceiver('video', { direction: 'recvonly' });
  }

  pc.onicecandidate = e => { if (e.candidate) send({ type: 'signal', to: name, data: { candidate: e.candidate } }); };
  pc.ontrack = e => {
    let stream = e.streams[0];
    if (!stream) { stream = peer.stream ??= new MediaStream(); stream.addTrack(e.track); }
    peer.stream = stream;
    if (tile.video.srcObject !== stream) tile.video.srcObject = stream;
    tile.video.play().catch(() => {});
    if (e.track.kind === 'video') peer.hasVideo = true;
    if (e.track.kind === 'audio' && !peer.stopLevel) peer.stopLevel = watchLevel(stream, tile.el);
    paintPeer(peer);
  };
  pc.onconnectionstatechange = () => {
    const st = pc.connectionState;
    tile.el.classList.toggle('connecting', st !== 'connected');
    $('.status', tile.el).textContent =
      st === 'failed' ? "Couldn't connect" : st === 'disconnected' ? 'Reconnecting…' : 'Connecting…';
  };

  if (initiator) {
    peer.chain = peer.chain.then(async () => {
      await pc.setLocalDescription(await pc.createOffer());
      send({ type: 'signal', to: name, data: { sdp: pc.localDescription } });
    }).catch(err => console.warn('offer failed', err));
  }

  $('#grid').append(tile.el);
  paintPeer(peer); layout(); renderPanel(); renderUsers();
  return peer;
}

function onSignal(from, data) {
  if (!S.room) return;
  const peer = S.peers.get(from) || addPeer(from, false);
  peer.chain = peer.chain.then(async () => {
    const { pc } = peer;
    if (data.sdp) {
      await pc.setRemoteDescription(data.sdp);
      if (data.sdp.type === 'offer') {
        await pc.setLocalDescription(await pc.createAnswer());
        send({ type: 'signal', to: from, data: { sdp: pc.localDescription } });
      }
    } else if (data.candidate) {
      await pc.addIceCandidate(data.candidate).catch(() => {});
    }
  }).catch(err => console.warn('signal failed', err));
}

function paintPeer(p) {
  p.tile.el.classList.toggle('muted', p.muted);
  p.tile.el.classList.toggle('cam-off', p.camOff || !p.hasVideo);
}

function removePeer(name) {
  const p = S.peers.get(name);
  if (!p) return;
  p.pc.close();
  p.stopLevel?.();
  p.tile.video.srcObject = null;
  p.tile.el.remove();
  S.peers.delete(name);
  layout(); renderPanel(); renderUsers();
}

function teardownPeers() {
  for (const name of [...S.peers.keys()]) removePeer(name);
}

function leaveCall() {
  send({ type: 'leave' });
  endCall();
  toast('You left the call');
}

function endCall() {
  teardownPeers();
  S.room = null;
  togglePanel(false);
  toggleFxPop(false);
  if (S.me && S.selfTile) {
    $('#preview-slot').append(S.selfTile.el);
    show('lobby');
  }
}

function layout() {
  const grid = $('#grid');
  const n = grid.children.length;
  const narrow = innerWidth < 700;
  const cols = narrow ? (n <= 2 ? 1 : 2) : n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  grid.style.setProperty('--cols', cols);
  grid.style.setProperty('--rows', Math.max(1, Math.ceil(n / cols)));
  grid.classList.toggle('solo', n === 1);
  $('#alone').classList.toggle('hidden', n !== 1);
  $('#call-count').textContent = `${n} in call`;
}
addEventListener('resize', layout);

const tick = () => { $('#clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
tick(); setInterval(tick, 10000);
updateControls();
