import { FILTERS, createFilterPipeline, loadFaceTracker } from './filters.js';
import { PUSH_URL } from './config.js';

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
ICONS.chat = 'M20 2H4c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 9h12v2H6V9zm8 5H6v-2h8v2zm4-6H6V6h12v2z';
const svg = name =>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

// No server of our own: PeerJS's free public service introduces browsers to each other,
// then audio/video and messages go directly between them.
const PREFIX = 'goofcall-';
const NAME_RE = /^[A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)*$/;
const keyOf = name => String(name).trim().toLowerCase();
const peerIdOf = name => PREFIX + keyOf(name);
const keyOfPeerId = id => id.slice(PREFIX.length);

// ?peerhost=localhost:9000 points at a local PeerJS server (handy for testing).
function peerOptions() {
  const host = new URLSearchParams(location.search).get('peerhost');
  if (!host) return { debug: 0 };
  const [h, port] = host.split(':');
  return { host: h, port: Number(port) || 9000, path: '/', secure: false, debug: 0 };
}

const S = {
  peer: null, me: null, meKey: null,
  room: null, pendingJoin: null,
  members: new Map(),          // key -> { key, name, call, tile, muted, camOff, hasVideo, stopLevel }
  conns: new Map(),            // key -> open DataConnection
  mic: null, cam: null, pipeline: null, out: new MediaStream(),
  muted: false, camOff: false, filter: 'none',
  audio: null, selfTile: null, mediaReady: false,
  friends: [],                 // display names, saved on this device
  online: new Set(),           // keys of people we can currently reach
  chats: {},                   // key -> { name, msgs: [{ from, text, ts, me, failed }] }
  callChat: [],                // messages in the current call (not saved)
  chatOpen: null,              // 'call', a friend's key, or null
  unread: {},                  // key or 'call' -> count
};

// ---------- helpers ----------

const hue = name => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

function show(id) {
  for (const s of $$('.screen')) s.classList.toggle('hidden', s.id !== id);
}

function avatar(name, cls = 'avatar-sm') {
  const el = document.createElement('span');
  el.className = cls;
  el.textContent = name[0].toUpperCase();
  el.style.setProperty('--hue', hue(name.toLowerCase()));
  return el;
}

// action: optional { label, fn } shown as a button; clicking the toast runs it too.
function toast(text, ms = 3500, action = null) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  if (action) {
    el.classList.add('clickable');
    const b = Object.assign(document.createElement('button'), { className: 'toast-btn', textContent: action.label, type: 'button' });
    el.append(b);
    el.addEventListener('click', () => { action.fn(); el.remove(); });
  }
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}

function recent() {
  try { return JSON.parse(localStorage.getItem('goofcall-recent')) || []; } catch { return []; }
}
function addRecent(name) {
  const list = [name, ...recent().filter(n => keyOf(n) !== keyOf(name))].slice(0, 8);
  try { localStorage.setItem('goofcall-recent', JSON.stringify(list)); } catch {}
  renderUsers();
}

// ---------- login ----------

let savedName = '';
try { savedName = localStorage.getItem('goofcall-name') || ''; } catch {}
$('#username').value = savedName;
// Opening links from notifications: ?answer=<name>&room=<id> joins a call, ?chat=<name> opens messages.
const startLink = new URLSearchParams(location.search);
if (startLink.has('answer') || startLink.has('chat')) {
  history.replaceState(null, '', location.pathname + (startLink.has('peerhost') ? `?peerhost=${startLink.get('peerhost')}` : ''));
}
// The app remembers you: sign straight back in.
if (savedName && NAME_RE.test(savedName)) setTimeout(() => $('#login-form').requestSubmit(), 0);
// Sounds can only start after a tap.
document.addEventListener('pointerdown', () => S.audio?.resume?.(), { passive: true });

$('#login-form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#username').value.trim();
  $('#login-error').textContent = '';
  if (!NAME_RE.test(name) || name.length < 2) {
    $('#login-error').textContent = 'Use 2–20 letters or numbers (a - or _ in the middle is OK).';
    return;
  }
  if (typeof window.Peer !== 'function') {
    $('#login-error').textContent = "Couldn't load the calling library. Check your connection and reload.";
    return;
  }
  S.audio ??= new (window.AudioContext || window.webkitAudioContext)();
  S.audio.resume?.();
  $('#login-btn').disabled = true;
  $('#login-btn').textContent = 'Connecting…';

  const peer = new window.Peer(peerIdOf(name), peerOptions());
  const fail = text => {
    $('#login-error').textContent = text;
    $('#login-btn').disabled = false;
    $('#login-btn').textContent = "Let's go";
    peer.destroy();
  };
  const timer = setTimeout(() => !S.me && fail("Couldn't reach the calling service. Try again in a moment."), 15000);

  peer.on('open', () => {
    clearTimeout(timer);
    S.peer = peer; S.me = name; S.meKey = keyOf(name);
    try { localStorage.setItem('goofcall-name', name); } catch {}
    $('#login-btn').disabled = false;
    $('#login-btn').textContent = "Let's go";
    enterLobby().then(afterLogin);
  });
  peer.on('error', err => {
    if (!S.me) {
      clearTimeout(timer);
      return fail(err.type === 'unavailable-id'
        ? 'That username is in use right now. Pick another (or wait 30 seconds if it was you).'
        : "Couldn't reach the calling service. Try again in a moment.");
    }
    if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
      toast('Connection to the calling service dropped. Reconnecting…');
    }
  });
  peer.on('disconnected', () => {
    if (S.peer === peer && !peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 1500);
  });
  peer.on('connection', conn => conn.on('open', () => wireConn(conn)));
  peer.on('call', onIncomingCall);
});

$('#copy-link').addEventListener('click', async () => {
  const link = location.origin + location.pathname;
  try { await navigator.clipboard.writeText(link); toast('Link copied! Send it to a friend.'); }
  catch { toast(link, 8000); }
});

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
  }
  $('#preview-slot').append(S.selfTile.el);
  renderFx(); updateControls(); renderUsers();
  initFriends();
}

async function startMedia() {
  if (!navigator.mediaDevices?.getUserMedia) {
    toast('Your browser blocked the camera and mic. Open this site over https://.', 7000);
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
        toast("No camera available, so you're joining with audio only.", 5000);
      } catch {
        toast("Couldn't use your mic or camera. Allow them in your browser and reload.", 7000);
      }
    }
    S.mic = stream?.getAudioTracks()[0] || null;
    S.cam = stream?.getVideoTracks()[0] || null;
  }
  if (S.cam) S.pipeline = createFilterPipeline(S.cam);
  // Always send one audio and one video track so everyone can still receive both ways.
  const audioTrack = S.mic || S.audio.createMediaStreamDestination().stream.getAudioTracks()[0];
  const videoTrack = S.pipeline?.track || blankVideoTrack();
  S.out = new MediaStream([audioTrack, videoTrack]);
  S.muted = !S.mic;
  S.camOff = !S.cam;
}

function blankVideoTrack() {
  const c = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 320, 240);
  const track = c.captureStream(1).getVideoTracks()[0];
  setInterval(() => ctx.fillRect(0, 0, 1, 1), 1000);
  return track;
}

function sendState() {
  if (!S.room) return;
  for (const m of S.members.values()) sendTo(m.key, { type: 'state', room: S.room, muted: S.muted, camOff: S.camOff });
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
  const current = FILTERS.find(f => f.id === S.filter);
  for (const t of $$('.fx-title')) t.textContent = S.filter === 'none' ? 'Face filters' : `Face filters · ${current.label}`;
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
  for (const b of $$('[data-act="close-panel"], [data-act="close-chat"]')) b.innerHTML = svg('close');
  for (const b of $$('.ctl[data-act="chat"]')) {
    b.innerHTML = svg('chat');
    b.classList.toggle('active', S.chatOpen === 'call');
    const n = (S.unread?.call || 0) + (S.unread ? unreadDMs() : 0);
    if (n) b.insertAdjacentHTML('beforeend', `<span class="badge">${Math.min(n, 99)}</span>`);
  }
  for (const b of $$('.inbox-btn')) {
    const n = S.unread ? unreadDMs() : 0;
    $('.badge', b)?.remove();
    if (n) b.insertAdjacentHTML('beforeend', `<span class="badge">${Math.min(n, 99)}</span>`);
  }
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
    chat: () => (S.chatOpen === 'call' ? closeChat() : openChat('call')),
    'close-chat': () => closeChat(),
    inbox: () => (S.chatOpen === 'inbox' ? closeChat() : openChat('inbox')),
    'message-typed': () => {
      const input = $('#lobby .invite-form input');
      if (startDM(input.value)) input.value = '';
    },
  };
  actions[b.dataset.act]?.();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { toggleFxPop(false); togglePanel(false); closeChat(); }
});

// ---------- messages between browsers ----------

function wireConn(conn) {
  const key = keyOfPeerId(conn.peer);
  S.conns.set(key, conn);
  markOnline(key, true);
  conn.on('data', data => onData(key, data));
  conn.on('close', () => {
    if (S.conns.get(key) === conn) { S.conns.delete(key); markOnline(key, false); }
  });
}

function getConn(key) {
  const existing = S.conns.get(key);
  if (existing?.open) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const conn = S.peer.connect(PREFIX + key, { reliable: true });
    const onErr = err => {
      if (err.type === 'peer-unavailable' && String(err.message).includes(PREFIX + key)) { done(); reject(err); }
    };
    const done = () => { clearTimeout(timer); S.peer.off('error', onErr); };
    const timer = setTimeout(() => { done(); conn.close(); reject(new Error('timeout')); }, 12000);
    S.peer.on('error', onErr);
    conn.on('open', () => { done(); wireConn(conn); resolve(conn); });
  });
}

function sendTo(key, msg) {
  return getConn(key).then(c => c.send(msg)).catch(() => {});
}

function onData(key, d) {
  if (!d || typeof d !== 'object') return;
  markOnline(key, true);
  switch (d.type) {
    case 'hi':
      break;
    case 'friend-add':
      onFriendAdded(key, d.from);
      break;
    case 'msg':
      onMessage(key, d);
      break;
    case 'invite':
      if (d.room && d.room !== S.room && typeof d.from === 'string') showInvite({ from: d.from, key, room: d.room, count: d.count });
      break;
    case 'accept':
      if (d.room === S.room) {
        const names = [S.me, ...[...S.members.values()].map(m => m.name)];
        sendTo(key, { type: 'welcome', room: S.room, members: names });
      } else {
        sendTo(key, { type: 'gone', room: d.room });
      }
      break;
    case 'gone':
      if (d.room === S.pendingJoin) { S.pendingJoin = null; toast('That call has already ended.'); }
      break;
    case 'decline':
      stopRingback(key);
      toast(`${d.from || key} declined your invite.`);
      break;
    case 'welcome':
      if (d.room === S.pendingJoin && Array.isArray(d.members)) joinRoom(d.room, d.members);
      break;
    case 'state': {
      const m = S.members.get(key);
      if (m && d.room === S.room) { m.muted = !!d.muted; m.camOff = !!d.camOff; paintMember(m); renderPanel(); }
      break;
    }
    case 'bye':
      if (d.room === S.room && S.members.has(key)) { toast(`${S.members.get(key).name} left the call`); removeMember(key); }
      break;
  }
}

// ---------- people + invites ----------

for (const form of $$('.invite-form')) {
  form.addEventListener('submit', e => {
    e.preventDefault();
    const input = $('input', form);
    invite(input.value);
    input.value = '';
  });
}

async function invite(raw) {
  const name = String(raw).trim();
  if (!name) return;
  if (!NAME_RE.test(name)) return toast('Usernames are letters and numbers only.');
  const key = keyOf(name);
  if (key === S.meKey) return toast("That's you! Pick someone else.");
  if (S.members.has(key)) return toast(`${name} is already in this call.`);
  if (!S.room) startRoom();
  toast(`Calling ${name}…`);
  try {
    const conn = await getConn(key);
    conn.send({ type: 'invite', room: S.room, from: S.me, count: S.members.size + 1 });
    addRecent(name);
    startRingback(key, name);
  } catch {
    // Not online: ring their phone instead, if they've turned on notifications.
    const rang = await pushNotify(name, { kind: 'call', room: S.room });
    if (rang?.pushed) {
      addRecent(name);
      startRingback(key, name);
      toast(`${name} isn't in GoofCall right now, so we sent their phone a notification. Waiting for them to join…`, 7000);
    } else if (rang) {
      toast(`${name} isn't online right now. We'll tell them you called next time they open GoofCall.`, 6000);
    } else {
      toast(`${name} isn't online right now. They need to have GoofCall open (or turn on notifications).`, 6000);
    }
  }
}

function renderUsers() {
  const names = recent();
  for (const list of $$('.user-list[data-mode]')) {
    const inCallPanel = list.dataset.mode === 'invite';
    const rows = names.filter(n => !(inCallPanel && S.members.has(keyOf(n))));
    list.replaceChildren();
    if (!rows.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = inCallPanel
        ? 'Type a friend\'s username above to invite them.'
        : 'People you call will show up here.';
      list.append(li);
    }
    for (const name of rows) {
      const li = document.createElement('li');
      const who = document.createElement('div');
      who.className = 'who';
      const b = document.createElement('b'); b.textContent = name;
      who.append(b);
      const btn = document.createElement('button');
      btn.className = 'btn primary small';
      btn.textContent = inCallPanel ? 'Invite' : 'Call';
      btn.onclick = () => invite(name);
      li.append(avatar(name), who, btn);
      list.append(li);
    }
  }
}

function renderPanel() {
  const list = $('#in-call');
  const rows = [{ name: S.me, muted: S.muted, self: true }, ...S.members.values()];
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

// ---------- ringtones ----------

// One synthesized note. opts: type, vol, to (slide to this frequency), cutoff (low-pass filter).
function tone(ctx, at, freq, dur, { type = 'sine', vol = 0.22, to = null, cutoff = null } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  let out = o.connect(g);
  if (cutoff) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = cutoff;
    out = out.connect(f);
  }
  out.connect(ctx.destination);
  o.start(at); o.stop(at + dur + 0.02);
}

const RINGTONES = {
  classic: { label: '☎️ Classic', every: 3000, play(ctx, t) {
    for (const start of [0, 0.55]) for (let i = 0; i < 12; i++) tone(ctx, t + start + i * 0.035, i % 2 ? 1180 : 1420, 0.045, { type: 'triangle', vol: 0.16 });
  } },
  marimba: { label: '🎵 Marimba', every: 2600, play(ctx, t) {
    [1047, 1319, 1568, 2093, 1568, 1319, 1568, 2093].forEach((f, i) => tone(ctx, t + i * 0.13, f, 0.35, { vol: 0.25 }));
  } },
  boing: { label: '🌀 Boing', every: 2000, play(ctx, t) {
    [[0, 520, 900], [0.25, 620, 1100], [0.5, 440, 1200]].forEach(([d, f, to]) => tone(ctx, t + d, f, 0.22, { type: 'triangle', to }));
  } },
  duck: { label: '🦆 Duck', every: 2200, play(ctx, t) {
    for (const d of [0, 0.28, 0.56]) tone(ctx, t + d, 560, 0.2, { type: 'sawtooth', to: 360, vol: 0.18, cutoff: 1600 });
  } },
  robot: { label: '🤖 Robot', every: 2400, play(ctx, t) {
    [880, 660, 990, 523, 1175, 784].forEach((f, i) => tone(ctx, t + i * 0.15, f, 0.11, { type: 'square', vol: 0.09 }));
  } },
  disco: { label: '🪩 Disco', every: 2400, play(ctx, t) {
    for (let i = 0; i < 8; i++) {
      tone(ctx, t + i * 0.15, [523, 659, 784, 1047][i % 4] * (i > 3 ? 1.5 : 1), 0.13, { type: 'square', vol: 0.07 });
      if (i % 2 === 0) tone(ctx, t + i * 0.15, 140, 0.12, { to: 50, vol: 0.35 });   // kick drum
    }
  } },
};

function ringtoneId() {
  let id = 'classic';
  try { id = localStorage.getItem('goofcall-ringtone') || id; } catch {}
  return RINGTONES[id] ? id : 'classic';
}

function playRingtone(id = ringtoneId()) {
  const ctx = S.audio;
  if (!ctx || ctx.state !== 'running') return;
  RINGTONES[id].play(ctx, ctx.currentTime + 0.02);
}

// Incoming call: ring and buzz until it's answered, declined or times out.
let ringTimer = null;
function updateRing() {
  const ringing = $('#invites').children.length > 0;
  if (ringing && !ringTimer) {
    const ring = () => { playRingtone(); navigator.vibrate?.([400, 200, 400]); };
    ring();
    ringTimer = setInterval(ring, RINGTONES[ringtoneId()].every);
  }
  if (!ringing && ringTimer) { clearInterval(ringTimer); ringTimer = null; navigator.vibrate?.(0); }
}

// Outgoing call: a soft "ring… ring…" while we wait, with a time limit.
const outgoing = new Map();   // key -> timeout
let ringbackTimer = null;
function startRingback(key, name) {
  clearTimeout(outgoing.get(key));
  outgoing.set(key, setTimeout(() => { stopRingback(key); toast(`No answer from ${name}.`); }, 40000));
  updateRingback();
}
function stopRingback(key) {
  if (key == null) { for (const t of outgoing.values()) clearTimeout(t); outgoing.clear(); }
  else { clearTimeout(outgoing.get(key)); outgoing.delete(key); }
  updateRingback();
}
function updateRingback() {
  if (outgoing.size && !ringbackTimer) {
    const beep = () => {
      const ctx = S.audio;
      if (!ctx || ctx.state !== 'running') return;
      const t = ctx.currentTime + 0.02;
      tone(ctx, t, 440, 1.6, { vol: 0.05 }); tone(ctx, t, 480, 1.6, { vol: 0.05 });
    };
    beep();
    ringbackTimer = setInterval(beep, 3500);
  }
  if (!outgoing.size && ringbackTimer) { clearInterval(ringbackTimer); ringbackTimer = null; }
}

function renderRingtonePicker() {
  const sel = $('#ringtone');
  if (!sel || sel.options.length) return;
  for (const [id, r] of Object.entries(RINGTONES)) sel.append(new Option(r.label, id));
  sel.value = ringtoneId();
  sel.addEventListener('change', () => {
    try { localStorage.setItem('goofcall-ringtone', sel.value); } catch {}
    S.audio?.resume?.().then(() => playRingtone(sel.value));
  });
  $('#ring-preview').addEventListener('click', () => S.audio?.resume?.().then(() => playRingtone(sel.value)));
}

function showInvite({ from, key, room, count }) {
  for (const c of $$('.invite')) if (c.dataset.room === room) return;
  const card = document.createElement('div');
  card.className = 'invite';
  card.dataset.room = room;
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
  accept.onclick = () => {
    done();
    S.audio?.resume?.();
    S.pendingJoin = room;
    addRecent(from);
    sendTo(key, { type: 'accept', room });
  };
  decline.onclick = () => { done(); sendTo(key, { type: 'decline', from: S.me }); };
  $('#invites').append(card);
  updateRing();
  notifyLocal(`📞 ${from} is calling you`, 'Tap to join the call', `./?answer=${encodeURIComponent(from)}&room=${encodeURIComponent(room)}`, `call-${key}`, true);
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
  av.style.setProperty('--hue', hue(name.toLowerCase()));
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

function enterCallView() {
  show('call');
  document.body.classList.add('in-call');
  $('#grid').append(S.selfTile.el);
  layout(); renderPanel(); renderUsers();
}

function startRoom() {
  S.room = Math.random().toString(36).slice(2) + Date.now().toString(36);
  enterCallView();
}

function joinRoom(room, names) {
  if (S.room && S.room !== room) leaveRoom();
  S.room = room;
  S.pendingJoin = null;
  enterCallView();
  // The newcomer calls everyone already in the call.
  for (const name of names) {
    if (typeof name !== 'string' || keyOf(name) === S.meKey) continue;
    const m = ensureMember(name);
    const call = S.peer.call(PREFIX + m.key, S.out, {
      metadata: { room, name: S.me, muted: S.muted, camOff: S.camOff },
    });
    if (call) wireCall(m, call);
    else setStatus(m, "Couldn't connect");
    getConn(m.key).catch(() => {});
  }
}

function onIncomingCall(call) {
  const meta = call.metadata || {};
  const key = keyOfPeerId(call.peer);
  if (!S.room || meta.room !== S.room || key === S.meKey) { call.close(); return; }
  const m = ensureMember(typeof meta.name === 'string' && keyOf(meta.name) === key ? meta.name : key);
  m.muted = !!meta.muted; m.camOff = !!meta.camOff;
  call.answer(S.out);
  wireCall(m, call);
  toast(`${m.name} joined the call`);
}

function ensureMember(name) {
  const key = keyOf(name);
  let m = S.members.get(key);
  if (m) return m;
  stopRingback(key);
  const tile = makeTile(name, false);
  m = { key, name, call: null, tile, muted: false, camOff: false, hasVideo: false, stopLevel: null, lostTimer: null };
  S.members.set(key, m);
  setStatus(m, 'Connecting…');
  $('#grid').append(tile.el);
  paintMember(m); layout(); renderPanel(); renderUsers();
  return m;
}

function setStatus(m, text) {
  m.tile.el.classList.toggle('connecting', !!text);
  $('.status', m.tile.el).textContent = text || '';
}

function wireCall(m, call) {
  if (m.call && m.call !== call) m.call.close();
  m.call = call;
  call.on('stream', stream => {
    if (m.call !== call) return;
    if (m.tile.video.srcObject !== stream) m.tile.video.srcObject = stream;
    m.tile.video.play().catch(() => {});
    m.hasVideo = stream.getVideoTracks().length > 0;
    if (!m.stopLevel && stream.getAudioTracks().length) m.stopLevel = watchLevel(stream, m.tile.el);
    paintMember(m);
  });
  call.on('close', () => { if (m.call === call) removeMember(m.key); });
  call.on('error', () => setStatus(m, "Couldn't connect"));
  const watchPc = () => {
    const pc = call.peerConnection;
    if (!pc) return setTimeout(watchPc, 200);
    const update = () => {
      const st = pc.connectionState;
      clearTimeout(m.lostTimer);
      if (st === 'connected') setStatus(m, '');
      else if (st === 'failed') setStatus(m, "Couldn't connect");
      else if (st === 'disconnected') {
        setStatus(m, 'Reconnecting…');
        m.lostTimer = setTimeout(() => { if (pc.connectionState !== 'connected' && m.call === call) removeMember(m.key); }, 15000);
      } else if (st === 'closed') { if (m.call === call) removeMember(m.key); }
      else setStatus(m, 'Connecting…');
    };
    pc.addEventListener('connectionstatechange', update);
    update();
  };
  watchPc();
}

function paintMember(m) {
  m.tile.el.classList.toggle('muted', m.muted);
  m.tile.el.classList.toggle('cam-off', m.camOff || !m.hasVideo);
}

function removeMember(key) {
  const m = S.members.get(key);
  if (!m) return;
  S.members.delete(key);
  clearTimeout(m.lostTimer);
  const call = m.call; m.call = null;
  call?.close();
  m.stopLevel?.();
  m.tile.video.srcObject = null;
  m.tile.el.remove();
  layout(); renderPanel(); renderUsers();
}

function leaveRoom() {
  const room = S.room;
  stopRingback();
  for (const m of [...S.members.values()]) {
    const conn = S.conns.get(m.key);
    if (conn?.open) conn.send({ type: 'bye', room });
    removeMember(m.key);
  }
  S.room = null;
}

function leaveCall() {
  leaveRoom();
  togglePanel(false);
  toggleFxPop(false);
  document.body.classList.remove('in-call');
  if (S.chatOpen === 'call') closeChat();
  S.callChat = [];
  S.unread.call = 0;
  $('#preview-slot').append(S.selfTile.el);
  show('lobby');
  toast('You left the call');
}

addEventListener('pagehide', () => { if (S.room) leaveRoom(); S.peer?.destroy(); });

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

// ---------- friends ----------

const store = {
  get(name, fallback) {
    try { return JSON.parse(localStorage.getItem(`goofcall-${name}-${S.meKey}`)) ?? fallback; } catch { return fallback; }
  },
  set(name, value) {
    try { localStorage.setItem(`goofcall-${name}-${S.meKey}`, JSON.stringify(value)); } catch {}
  },
};

let friendsStarted = false;
function initFriends() {
  if (friendsStarted) return;
  friendsStarted = true;
  S.friends = store.get('friends', []).filter(n => typeof n === 'string' && NAME_RE.test(n));
  S.chats = store.get('chats', {});
  renderFriends();
  pingFriends();
  setInterval(pingFriends, 20000);
}

const isFriend = key => S.friends.some(n => keyOf(n) === key);
const displayName = key =>
  S.friends.find(n => keyOf(n) === key) || S.chats[key]?.name || S.members.get(key)?.name || key;

// Say hi to every friend: whoever answers is online (and now knows we are too).
function pingFriends() {
  for (const name of S.friends) {
    const key = keyOf(name);
    if (S.conns.get(key)?.open) continue;
    getConn(key).then(c => c.send({ type: 'hi', from: S.me })).catch(() => markOnline(key, false));
  }
}

function markOnline(key, on) {
  if (S.online.has(key) === on) return;
  on ? S.online.add(key) : S.online.delete(key);
  renderFriends();
  if (S.chatOpen === key) renderChatHeader();
}

$('#friend-form').addEventListener('submit', e => {
  e.preventDefault();
  const input = $('#friend-form input');
  addFriend(input.value);
  input.value = '';
});

function addFriend(raw, quiet = false) {
  const name = String(raw).trim();
  if (!name) return;
  if (!NAME_RE.test(name)) return toast('Usernames are letters and numbers only.');
  const key = keyOf(name);
  if (key === S.meKey) return toast("You can't add yourself, silly!");
  if (isFriend(key)) return quiet || toast(`${displayName(key)} is already your friend.`);
  S.friends.push(name);
  S.friends.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  store.set('friends', S.friends);
  renderFriends();
  if (!quiet) toast(`Added ${name} as a friend!`);
  getConn(key)
    .then(c => c.send({ type: 'friend-add', from: S.me }))
    .catch(() => markOnline(key, false));
}

function removeFriend(key) {
  const name = displayName(key);
  if (!confirm(`Remove ${name} from your friends?`)) return;
  S.friends = S.friends.filter(n => keyOf(n) !== key);
  store.set('friends', S.friends);
  renderFriends();
}

function onFriendAdded(key, from) {
  if (typeof from !== 'string' || keyOf(from) !== key || isFriend(key)) return;
  toast(`${from} added you as a friend!`, 8000, { label: 'Add back', fn: () => addFriend(from) });
}

function renderFriends() {
  const list = $('#friend-list');
  if (!list) return;
  // friends first, then anyone else you have messages with
  const keys = S.friends.map(keyOf);
  for (const k of Object.keys(S.chats)) if (!keys.includes(k) && S.chats[k].msgs?.length) keys.push(k);
  keys.sort((a, b) => (S.online.has(b) - S.online.has(a)) || (isFriend(b) - isFriend(a)));
  list.replaceChildren();
  if (!keys.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Add friends by their username to see when they\'re online and message them.';
    list.append(li);
  }
  for (const key of keys) {
    const name = displayName(key), on = S.online.has(key), friend = isFriend(key);
    const li = document.createElement('li');
    const wrap = document.createElement('span');
    wrap.className = 'avatar-wrap';
    wrap.append(avatar(name), Object.assign(document.createElement('span'), { className: 'dot' + (on ? ' on' : '') }));
    const who = document.createElement('div');
    who.className = 'who';
    const b = document.createElement('b'); b.textContent = name;
    const small = document.createElement('small');
    small.textContent = !friend ? 'Not in your friends' : on ? 'Online' : 'Offline';
    if (on) small.className = 'online';
    who.append(b, small);

    const btns = document.createElement('div');
    btns.className = 'row-btns';
    const msgBtn = Object.assign(document.createElement('button'), { className: 'icon-btn', type: 'button', title: `Message ${name}` });
    msgBtn.setAttribute('aria-label', `Message ${name}`);
    msgBtn.innerHTML = svg('chat');
    const n = S.unread[key] || 0;
    if (n) msgBtn.insertAdjacentHTML('beforeend', `<span class="badge">${Math.min(n, 99)}</span>`);
    msgBtn.onclick = () => openChat(key);
    btns.append(msgBtn);
    if (friend) {
      const call = Object.assign(document.createElement('button'), { className: 'btn primary small', type: 'button', textContent: 'Call' });
      call.onclick = () => invite(name);
      const rm = Object.assign(document.createElement('button'), { className: 'icon-btn', type: 'button', title: `Remove ${name}` });
      rm.setAttribute('aria-label', `Remove ${name} from friends`);
      rm.innerHTML = svg('close');
      rm.onclick = () => removeFriend(key);
      btns.append(call, rm);
    } else {
      const add = Object.assign(document.createElement('button'), { className: 'btn primary small', type: 'button', textContent: 'Add' });
      add.onclick = () => addFriend(name);
      btns.append(add);
    }
    li.append(wrap, who, btns);
    list.append(li);
  }
  const count = S.friends.filter(n => S.online.has(keyOf(n))).length;
  $('#friends-online').textContent = `${count} online`;
}

// ---------- messages ----------

function thread(key) {
  return (S.chats[key] ??= { name: displayName(key), msgs: [] });
}

function saveChats() {
  for (const t of Object.values(S.chats)) if (t.msgs.length > 200) t.msgs.splice(0, t.msgs.length - 200);
  store.set('chats', S.chats);
}

function openChat(target) {
  S.chatOpen = target;
  S.unread[target] = 0;
  togglePanel(false); toggleFxPop(false);
  $('#chat').classList.toggle('hidden', false);
  renderChatHeader(); renderChat(); renderFriends(); updateControls();
  if (matchMedia('(min-width: 821px)').matches) $('#chat-input').focus();
}
ICONS.back = 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z';
$('#chat-back').innerHTML = svg('back');
$('#chat-back').addEventListener('click', () => openChat('inbox'));

function closeChat() {
  if (!S.chatOpen) return;
  S.chatOpen = null;
  $('#chat').classList.toggle('hidden', true);
  updateControls();
}

function unreadDMs() {
  return Object.entries(S.unread).reduce((n, [k, v]) => n + (k === 'call' ? 0 : v || 0), 0);
}

function renderChatHeader() {
  const t = S.chatOpen;
  if (!t) return;
  $('#chat-back').classList.toggle('hidden', t === 'inbox');
  $('#chat-form').classList.toggle('inbox-mode', t === 'inbox');
  $('#chat-input').placeholder = t === 'inbox' ? 'Type a username to message' : 'Send a message';
  $('#chat-send').textContent = t === 'inbox' ? 'Open' : 'Send';
  if (t === 'inbox') {
    $('#chat-title').textContent = 'Messages';
    $('#chat-sub').textContent = 'Message anyone by their username';
  } else if (t === 'call') {
    $('#chat-title').textContent = 'In-call messages';
    $('#chat-sub').textContent = `${S.members.size + 1} people`;
  } else {
    $('#chat-title').textContent = displayName(t);
    $('#chat-sub').textContent = S.online.has(t) ? 'Online' : 'Offline';
  }
}

function renderChat() {
  const t = S.chatOpen;
  if (!t) return;
  const log = $('#chat-log');
  if (t === 'inbox') return renderInbox(log);
  const msgs = t === 'call' ? S.callChat : thread(t).msgs;
  const note = document.createElement('li');
  note.className = 'note';
  note.textContent = t === 'call'
    ? 'Messages go to everyone in the call and disappear when the call ends.'
    : PUSH_URL
      ? `If ${displayName(t)} is offline, messages wait for them (up to 3 days) and their phone gets a notification.`
      : `Messages only reach ${displayName(t)} while they have GoofCall open. They're saved on this device.`;
  log.replaceChildren(note, ...msgs.map(m => {
    const li = document.createElement('li');
    li.className = 'msg' + (m.me ? ' me' : '') + (m.failed ? ' failed' : '');
    if (t === 'call' && !m.me) li.append(Object.assign(document.createElement('span'), { className: 'from', textContent: m.from }));
    li.append(Object.assign(document.createElement('div'), { className: 'bubble', textContent: m.text }));
    const time = new Date(m.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    li.append(Object.assign(document.createElement('span'), {
      className: 'time',
      textContent: m.failed ? `Not delivered: ${displayName(t)} wasn't online`
        : m.queued ? `${time} · waiting for ${displayName(t)} to open GoofCall` : time,
    }));
    return li;
  }));
  log.scrollTop = log.scrollHeight;
}

$('#chat-form').addEventListener('submit', e => {
  e.preventDefault();
  const input = $('#chat-input');
  const text = input.value.trim();
  if (!text || !S.chatOpen) return;
  if (S.chatOpen === 'inbox') return startDM(text) && (input.value = '');
  input.value = '';
  sendMessage(S.chatOpen, text);
});

// Open a conversation with any username.
function startDM(raw) {
  const name = String(raw).trim();
  if (!NAME_RE.test(name)) { toast('Usernames are letters and numbers only.'); return false; }
  const key = keyOf(name);
  if (key === S.meKey) { toast("That's you! Pick someone else."); return false; }
  thread(key).name = displayName(key) === key ? name : displayName(key);
  openChat(key);
  if (!S.conns.get(key)?.open) getConn(key).catch(() => markOnline(key, false));   // find out if they're online
  return true;
}

// List of conversations, newest first.
function renderInbox(log) {
  const threads = Object.entries(S.chats)
    .filter(([, t]) => t.msgs?.length)
    .sort(([, a], [, b]) => b.msgs.at(-1).ts - a.msgs.at(-1).ts);
  const items = threads.map(([key, t]) => {
    const last = t.msgs.at(-1);
    const li = document.createElement('li');
    li.className = 'convo';
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'convo-btn' });
    const wrap = document.createElement('span');
    wrap.className = 'avatar-wrap';
    wrap.append(avatar(displayName(key)), Object.assign(document.createElement('span'), { className: 'dot' + (S.online.has(key) ? ' on' : '') }));
    const who = document.createElement('span');
    who.className = 'who';
    who.append(
      Object.assign(document.createElement('b'), { textContent: displayName(key) }),
      Object.assign(document.createElement('small'), { textContent: (last.me ? 'You: ' : '') + last.text }),
    );
    const when = Object.assign(document.createElement('span'), {
      className: 'when',
      textContent: new Date(last.ts).toDateString() === new Date().toDateString()
        ? new Date(last.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        : new Date(last.ts).toLocaleDateString([], { month: 'short', day: 'numeric' }),
    });
    btn.append(wrap, who, when);
    const n = S.unread[key] || 0;
    if (n) btn.insertAdjacentHTML('beforeend', `<span class="badge inline">${Math.min(n, 99)}</span>`);
    btn.onclick = () => openChat(key);
    li.append(btn);
    return li;
  });
  if (!items.length) {
    const li = document.createElement('li');
    li.className = 'note';
    li.textContent = 'No messages yet. Type someone\'s username below to start a conversation.';
    items.push(li);
  }
  if (S.room) {
    const li = document.createElement('li');
    li.className = 'convo';
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'convo-btn call-convo', textContent: '👥 Everyone in this call' });
    if (S.unread.call) btn.insertAdjacentHTML('beforeend', `<span class="badge inline">${S.unread.call}</span>`);
    btn.onclick = () => openChat('call');
    li.append(btn);
    items.unshift(li);
  }
  log.replaceChildren(...items);
  log.scrollTop = 0;
}

function sendMessage(target, text) {
  const ts = Date.now();
  if (target === 'call') {
    if (!S.room) return;
    S.callChat.push({ from: S.me, text, ts, me: true });
    for (const m of S.members.values()) sendTo(m.key, { type: 'msg', room: S.room, from: S.me, text, ts });
    renderChat();
    return;
  }
  const entry = { from: S.me, text, ts, me: true };
  thread(target).msgs.push(entry);
  saveChats(); renderChat();
  getConn(target)
    .then(c => c.send({ type: 'msg', from: S.me, text, ts }))
    .catch(async () => {
      markOnline(target, false);
      const queued = await pushNotify(displayName(target), { kind: 'msg', text });
      if (queued) entry.queued = true; else entry.failed = true;
      saveChats();
      if (S.chatOpen === target) renderChat();
    });
}

function onMessage(key, d) {
  if (typeof d.text !== 'string' || !d.text.trim()) return;
  const text = d.text.slice(0, 1000);
  const from = typeof d.from === 'string' && keyOf(d.from) === key ? d.from : displayName(key);
  const msg = { from, text, ts: Date.now(), me: false };
  const target = d.room ? (d.room === S.room ? 'call' : null) : key;
  if (!target) return;
  if (target === 'call') S.callChat.push(msg);
  else { const t = thread(key); t.name = from; t.msgs.push(msg); saveChats(); }

  if (S.chatOpen === target && !document.hidden) {
    renderChat();
  } else {
    S.unread[target] = (S.unread[target] || 0) + 1;
    if (S.chatOpen === target) renderChat();
    const short = text.length > 60 ? text.slice(0, 57) + '…' : text;
    toast(`💬 ${from}: ${short}`, 5000, { label: 'Reply', fn: () => openChat(target) });
    blip();
    if (target !== 'call') notifyLocal(`💬 ${from}`, short, `./?chat=${encodeURIComponent(from)}`, `msg-${key}`);
  }
  if (S.chatOpen === 'inbox') renderChat();
  renderFriends(); updateControls();
}

function blip() {
  const ctx = S.audio;
  if (!ctx) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(880, t);
  o.frequency.exponentialRampToValueAtTime(1320, t + 0.08);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + 0.16);
}

// ---------- notifications ----------

const canNotify = 'Notification' in window && 'serviceWorker' in navigator;
const canPush = canNotify && 'PushManager' in window && !!PUSH_URL;
S.pushOwner = false;

function pushToken() {
  const k = `goofcall-token-${S.meKey}`;
  let t = null;
  try { t = localStorage.getItem(k); } catch {}
  if (!t) {
    t = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    try { localStorage.setItem(k, t); } catch {}
  }
  return t;
}

async function api(path, data) {
  const res = await fetch(PUSH_URL.replace(/\/$/, '') + path, data
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }
    : {});
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || res.statusText), { status: res.status });
  return out;
}

async function afterLogin() {
  renderNotifyCard();
  renderRingtonePicker();
  // Browsers only allow sound after a tap; after an automatic sign-in we may not have had one yet.
  if (S.audio && S.audio.state !== 'running') {
    toast('🔈 Tap anywhere so GoofCall can play ringtones', 8000);
  }
  // things that happened while we were away, from the doorbell service
  if (PUSH_URL) {
    try {
      const { owner } = await api('/hello', { name: S.me, token: pushToken() });
      S.pushOwner = owner;
      if (owner) {
        await saveMetaForWorker();
        if (canPush && Notification.permission === 'granted') subscribePush().catch(() => {});
        const { items } = await api('/take', { name: S.me, token: pushToken() });
        deliverMailbox(items || []);
      }
    } catch (err) { console.warn('push service unavailable', err); }
  }
  // a notification link we were opened with
  if (startLink.get('answer') && startLink.get('room')) answerCall(startLink.get('answer'), startLink.get('room'));
  else if (startLink.get('chat')) openChatWith(startLink.get('chat'));
  renderNotifyCard();
}

function deliverMailbox(items) {
  let msgs = 0;
  const answering = startLink.get('room');
  for (const it of items) {
    if (typeof it?.from !== 'string' || !NAME_RE.test(it.from)) continue;
    const key = keyOf(it.from);
    if (it.kind === 'msg' && typeof it.text === 'string') {
      const t = thread(key); t.name = it.from;
      t.msgs.push({ from: it.from, text: it.text.slice(0, 1000), ts: it.ts || Date.now(), me: false });
      S.unread[key] = (S.unread[key] || 0) + 1;
      msgs++;
    } else if (it.kind === 'call' && it.room !== answering) {
      if (Date.now() - it.ts < 90000) showInvite({ from: it.from, key, room: it.room, count: 1 });
      else toast(`📞 Missed call from ${it.from}`, 6000, { label: 'Call back', fn: () => invite(it.from) });
    }
  }
  if (msgs) {
    saveChats(); renderFriends(); updateControls();
    if (S.chatOpen === 'inbox') renderChat();
    toast(`💬 You got ${msgs} message${msgs > 1 ? 's' : ''} while you were away`, 6000);
  }
}

function answerCall(from, room) {
  if (!NAME_RE.test(from)) return;
  for (const c of $$('.invite')) if (c.dataset.room === room) c.remove();
  updateRing();
  S.pendingJoin = room;
  addRecent(from);
  toast(`Joining ${from}'s call…`);
  sendTo(keyOf(from), { type: 'accept', room });
}

function openChatWith(name) {
  if (NAME_RE.test(name)) { thread(keyOf(name)).name ??= name; openChat(keyOf(name)); }
}

// Ask the doorbell service to ring someone who isn't online.
// Returns null if it couldn't, else { pushed } (pushed: their phone was actually notified).
async function pushNotify(name, data) {
  if (!PUSH_URL || !S.pushOwner) return null;
  try {
    return await api('/notify', { to: name, from: S.me, token: pushToken(), ...data });
  } catch { return null; }
}

// The service worker can't read localStorage, so it gets what it needs from a cache entry.
async function saveMetaForWorker() {
  try {
    const cache = await caches.open('goofcall-meta');
    await cache.put(new URL('__meta', location.href).href,
      new Response(JSON.stringify({ name: S.me, token: pushToken(), pushUrl: PUSH_URL })));
  } catch {}
}

function b64ToBytes(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - b64.length % 4) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}

async function subscribePush() {
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api('/key');
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    const current = sub.options?.applicationServerKey;
    const same = current && btoa(String.fromCharCode(...new Uint8Array(current))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === key;
    if (!same) { await sub.unsubscribe(); sub = null; }
  }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  await api('/subscribe', { name: S.me, token: pushToken(), subscription: sub.toJSON() });
  await saveMetaForWorker();
}

async function enableNotifications() {
  if (!canNotify) return;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    toast('Notifications are blocked. You can allow them in your browser or phone settings.', 6000);
  } else if (canPush && S.pushOwner) {
    try {
      await subscribePush();
      toast("🔔 You're all set! You'll get calls and messages even when GoofCall is closed.", 6000);
    } catch (err) {
      console.warn(err);
      toast(err.status === 409
        ? 'Notifications for this username are already set up on another device.'
        : "Couldn't turn on notifications right now. Try again later.", 6000);
    }
  } else {
    toast('🔔 Notifications are on while GoofCall is open in the background.', 5000);
  }
  renderNotifyCard();
}

function renderNotifyCard() {
  const card = $('#notify-card');
  if (!card) return;
  const needsSetup = canNotify && Notification.permission === 'default';
  const iosNotInstalled = isIOS && !standalone;
  card.classList.toggle('hidden', !(needsSetup || (iosNotInstalled && PUSH_URL)));
  $('#notify-text').textContent = iosNotInstalled
    ? 'To get calls and messages on iPhone, first add GoofCall to your Home Screen, then open it from there.'
    : canPush
      ? 'Get calls and messages even when GoofCall is closed.'
      : 'Get notified about calls and messages while GoofCall is in the background.';
  $('#notify-btn').classList.toggle('hidden', !needsSetup || iosNotInstalled);
}

$('#notify-btn').addEventListener('click', enableNotifications);

// Show a system notification, but only when GoofCall isn't on screen.
async function notifyLocal(title, body, url, tag, isCall = false) {
  if (!document.hidden || !canNotify || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(title, {
      body, tag, renotify: true, icon: 'icons/icon-192.png', badge: 'icons/favicon-64.png',
      data: { url }, requireInteraction: isCall, vibrate: isCall ? [300, 150, 300, 150, 300] : [100],
    });
  } catch {}
}

// Tapping a notification while the app is already open.
navigator.serviceWorker?.addEventListener('message', e => {
  if (e.data?.type !== 'open' || !S.me) return;
  const q = new URL(e.data.url, location.href).searchParams;
  if (q.get('answer') && q.get('room')) answerCall(q.get('answer'), q.get('room'));
  else if (q.get('chat')) openChatWith(q.get('chat'));
});

$('#signout').addEventListener('click', () => {
  if (!confirm(`Sign out of ${S.me}? You can pick a different username.`)) return;
  try { localStorage.removeItem('goofcall-name'); } catch {}
  location.reload();
});

// ---------- installable app ----------

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installPrompt = null;

function showInstall(on) {
  for (const b of $$('.install-btn')) b.classList.toggle('hidden', !on);
}

addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  showInstall(true);
});
addEventListener('appinstalled', () => { installPrompt = null; showInstall(false); toast('GoofCall is installed! 🎉'); });
if (isIOS && !standalone) showInstall(true);

for (const b of $$('.install-btn')) {
  b.addEventListener('click', async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === 'accepted') { installPrompt = null; showInstall(false); }
    } else if (isIOS) {
      $('#ios-help').classList.toggle('hidden', false);
    }
  });
}
const closeHelp = () => $('#ios-help').classList.toggle('hidden', true);
$('#ios-help-close').addEventListener('click', closeHelp);
$('#ios-help').addEventListener('click', e => { if (e.target.id === 'ios-help') closeHelp(); });

// Keep the screen on during calls.
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { /* not allowed right now */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.room) keepAwake(true); });
new MutationObserver(() => keepAwake(!$('#call').classList.contains('hidden')))
  .observe($('#call'), { attributes: true, attributeFilter: ['class'] });
