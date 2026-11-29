// GoofCall — signaling server for browser-to-browser (WebRTC) calls.
// Serves the static site and relays usernames, invites and WebRTC handshakes.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const VENDOR = path.join(__dirname, 'node_modules', '@mediapipe', 'tasks-vision'); // face tracker library
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.task': 'application/octet-stream',
};

const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  const root = url.startsWith('/vendor/') ? VENDOR : PUBLIC;
  const rel = url.startsWith('/vendor/') ? url.slice('/vendor'.length) : (url === '/' ? '/index.html' : url);
  const file = path.join(root, rel);
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const users = new Map();   // username -> { ws, room, muted, camOff }
const rooms = new Map();   // roomId -> Set<username>

const findUser = name => [...users.keys()].find(n => n.toLowerCase() === String(name || '').trim().toLowerCase());

const send = (name, msg) => {
  const u = users.get(name);
  if (u && u.ws.readyState === 1) u.ws.send(JSON.stringify(msg));
};

function broadcastUsers() {
  const list = [...users.entries()].map(([name, u]) => ({ name, inCall: !!u.room }));
  for (const name of users.keys()) send(name, { type: 'users', users: list });
}

function joinRoom(name, roomId) {
  const u = users.get(name);
  if (u.room === roomId) return;
  if (u.room) leaveRoom(name);
  if (!rooms.has(roomId)) rooms.set(roomId, new Set());
  const room = rooms.get(roomId);
  const peers = [...room].map(p => ({ name: p, muted: users.get(p).muted, camOff: users.get(p).camOff }));
  room.add(name);
  u.room = roomId;
  send(name, { type: 'room-joined', roomId, peers });
  for (const p of room) if (p !== name) send(p, { type: 'peer-joined', name, muted: u.muted, camOff: u.camOff });
  broadcastUsers();
}

function leaveRoom(name) {
  const u = users.get(name);
  if (!u || !u.room) return;
  const room = rooms.get(u.room);
  if (room) {
    room.delete(name);
    for (const p of room) send(p, { type: 'peer-left', name });
    if (room.size === 0) rooms.delete(u.room);
  }
  u.room = null;
  broadcastUsers();
}

wss.on('connection', ws => {
  let me = null;

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'login') {
      const name = String(msg.username || '').trim();
      if (!/^[A-Za-z0-9_.-]{2,20}$/.test(name))
        return ws.send(JSON.stringify({ type: 'login-error', error: 'Use 2–20 letters, numbers, dots, dashes or underscores.' }));
      if ([...users.keys()].some(n => n.toLowerCase() === name.toLowerCase()))
        return ws.send(JSON.stringify({ type: 'login-error', error: 'That username is taken right now. Pick another.' }));
      me = name;
      users.set(me, { ws, room: null, muted: false, camOff: false });
      ws.send(JSON.stringify({ type: 'login-ok', username: me }));
      return broadcastUsers();
    }
    if (!me) return;
    const u = users.get(me);

    switch (msg.type) {
      case 'invite': {
        const to = findUser(msg.to);
        const target = to && users.get(to);
        if (!target) return send(me, { type: 'notice', text: `Nobody called "${String(msg.to).slice(0, 20)}" is online.` });
        if (to === me) return send(me, { type: 'notice', text: "That's you! Pick someone else." });
        if (!u.room) joinRoom(me, crypto.randomUUID());
        if (target.room === u.room) return send(me, { type: 'notice', text: `${to} is already in this call.` });
        send(to, { type: 'invite', from: me, roomId: u.room, count: rooms.get(u.room).size });
        send(me, { type: 'notice', text: `Calling ${to}…` });
        break;
      }
      case 'accept':
        if (rooms.has(msg.roomId)) joinRoom(me, msg.roomId);
        else send(me, { type: 'notice', text: 'That call has already ended.' });
        break;
      case 'decline':
        send(msg.from, { type: 'notice', text: `${me} declined your invite.` });
        break;
      case 'leave':
        leaveRoom(me);
        break;
      case 'signal': {
        const target = users.get(msg.to);
        if (target && target.room && target.room === u.room) send(msg.to, { type: 'signal', from: me, data: msg.data });
        break;
      }
      case 'state':
        u.muted = !!msg.muted; u.camOff = !!msg.camOff;
        if (u.room) for (const p of rooms.get(u.room)) if (p !== me)
          send(p, { type: 'peer-state', name: me, muted: u.muted, camOff: u.camOff });
        break;
    }
  });

  ws.on('close', () => {
    if (!me) return;
    leaveRoom(me);
    users.delete(me);
    broadcastUsers();
  });
});

server.listen(PORT, () => console.log(`GoofCall running at http://localhost:${PORT}`));
